import { parse as parseCsv } from 'csv-parse/sync';
import { z } from 'zod';
import { one, tx, type Db, type Queryable } from '../db.js';
import { HttpError, httpUrl, youtubeId } from '../lib/http.js';
import { articleSchema, saveRevision } from './articles.js';

const code = z.string().trim().regex(/^[A-Za-z0-9._-]{2,60}$/, 'letters, digits, . _ - (2-60 characters)');
const int = z.coerce.number().int();
const flag = z.preprocess((v) => (v === 'true' ? true : v === 'false' ? false : v), z.boolean());
// optional on purpose: new records start as draft (database default); re-imports keep the current status
const status = z.enum(['draft', 'published', 'archived']).optional();

async function idFor(c: Queryable, table: string, value: string) {
  const r = await one(c, `SELECT id FROM ${table} WHERE code = $1`, [value]);
  if (!r) throw new Error(`Unknown ${table.replace('training_groups', 'group').replace(/s$/, '')} code "${value}"`);
  return r.id as number;
}
type Result = 'created' | 'updated' | 'unchanged';
async function upsert(c: Queryable, table: string, data: Record<string, unknown>): Promise<Result> {
  const cols = Object.keys(data);
  const r = await one(c, `INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map((_, i) => `$${i + 1}`)})
    ON CONFLICT (code) DO UPDATE SET ${cols.filter((k) => k !== 'code').map((k) => `${k} = EXCLUDED.${k}`)}
    RETURNING (xmax = 0) AS inserted`, Object.values(data));
  return r!.inserted ? 'created' : 'updated';
}

interface Importer<T extends z.ZodType> {
  schema: T;
  /** turns flat CSV cells into the JSON shape */
  csv: (row: Record<string, string>) => unknown;
  save: (c: Queryable, v: z.infer<T>, userId: number | null) => Promise<Result>;
}
const def = <T extends z.ZodType>(i: Importer<T>) => i;

const clean = (row: Record<string, string>) => Object.fromEntries(Object.entries(row).filter(([, v]) => v !== ''));
const split = (v?: string) => (v ? v.split('|').map((s) => s.trim()).filter(Boolean) : undefined);
const triples = (v?: string) => split(v)?.map((s) => {
  const [url, seconds, ...label] = s.split('::');
  return { url, seconds: Number(seconds || 0), label: label.join('::') };
});

export const importers = {
  courses: def({
    schema: z.object({ code, title: z.string().min(2), description: z.string().default(''), module: z.string().default('General'),
      level: z.enum(['essential', 'optional', 'advanced']).default('essential'), status }),
    csv: clean,
    save: (c, v) => upsert(c, 'courses', v),
  }),
  videos: def({
    schema: z.object({ code, title: z.string().min(2), url: httpUrl.refine((u) => youtubeId(u), 'must be a YouTube video URL'),
      duration_seconds: int.positive().optional(), timestamps: z.array(z.object({ seconds: int.min(0), label: z.string().min(1) })).default([]) }),
    csv: (r) => ({ ...clean(r), timestamps: split(r.timestamps)?.map((s) => ({ seconds: Number(s.split('::')[0]), label: s.split('::').slice(1).join('::') })) }),
    async save(c, v) {
      const { timestamps, ...res } = v;
      const out = await upsert(c, 'resources', { ...res, type: 'video', youtube_id: youtubeId(v.url), duration_seconds: v.duration_seconds ?? null });
      const rid = await idFor(c, 'resources', v.code);
      await c.query('DELETE FROM video_timestamps WHERE resource_id = $1', [rid]);
      for (const t of timestamps) await c.query('INSERT INTO video_timestamps (resource_id, seconds, label) VALUES ($1,$2,$3)', [rid, t.seconds, t.label]);
      return out;
    },
  }),
  lessons: def({
    schema: z.object({ code, course_code: code, title: z.string().min(2), position: int.default(1), required: flag.default(true),
      walkthrough: z.string().default(''), exercise: z.string().default(''), video_codes: z.array(code).default([]), status }),
    csv: (r) => ({ ...clean(r), video_codes: split(r.video_codes) }),
    async save(c, v) {
      const { course_code, video_codes, ...lesson } = v;
      const out = await upsert(c, 'lessons', { ...lesson, course_id: await idFor(c, 'courses', course_code) });
      const lid = await idFor(c, 'lessons', v.code);
      await c.query('DELETE FROM lesson_resources WHERE lesson_id = $1', [lid]);
      for (const [i, vc] of video_codes.entries())
        await c.query('INSERT INTO lesson_resources VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [lid, await idFor(c, 'resources', vc), i + 1]);
      return out;
    },
  }),
  articles: def({
    schema: articleSchema,
    csv: (r) => ({ ...clean(r), prerequisites: split(r.prerequisites), steps: split(r.steps), troubleshooting: split(r.troubleshooting),
      keywords: split(r.keywords), training_groups: split(r.training_groups), videos: triples(r.videos),
      docs: split(r.docs)?.map((s) => ({ url: s.split('::')[0], title: s.split('::').slice(1).join('::') })) }),
    save: (c, v, userId) => saveRevision(c, v, userId),
  }),
  questions: def({
    schema: z.object({ code, course_code: code, assessment_code: code, assessment_title: z.string().min(2), prompt: z.string().min(5),
      options: z.array(z.object({ id: z.string().min(1).max(5), text: z.string().min(1) })).min(2).max(6),
      correct_option: z.string(), explanation: z.string().default(''), position: int.default(1) })
      .refine((q) => q.options.some((o) => o.id === q.correct_option), { message: 'correct_option must match an option id', path: ['correct_option'] })
      .refine((q) => new Set(q.options.map((o) => o.id)).size === q.options.length, { message: 'option ids must be unique', path: ['options'] }),
    csv: (r) => ({ ...clean(r), options: ['a', 'b', 'c', 'd', 'e', 'f'].filter((k) => r[`option_${k}`]).map((k) => ({ id: k.toUpperCase(), text: r[`option_${k}`] })) }),
    async save(c, v) {
      const courseId = await idFor(c, 'courses', v.course_code);
      // creates the assessment as a draft; never changes an existing one (pass mark, status are admin decisions)
      await c.query('INSERT INTO assessments (code, course_id, title) VALUES ($1,$2,$3) ON CONFLICT (code) DO NOTHING', [v.assessment_code, courseId, v.assessment_title]);
      const a = (await one(c, 'SELECT id, course_id FROM assessments WHERE code = $1', [v.assessment_code]))!;
      if (a.course_id !== courseId) throw new Error(`Assessment "${v.assessment_code}" belongs to another course`);
      return upsert(c, 'questions', { code: v.code, assessment_id: a.id, prompt: v.prompt, options: JSON.stringify(v.options),
        correct_option: v.correct_option, explanation: v.explanation, position: v.position });
    },
  }),
  assignments: def({
    schema: z.object({ course_code: code, group_code: code, sequence: int.default(1), due_date: z.iso.date().nullable().default(null) }),
    csv: clean,
    async save(c, v) {
      const r = await one(c, `INSERT INTO course_assignments (course_id, group_id, sequence, due_date) VALUES ($1,$2,$3,$4)
        ON CONFLICT (course_id, group_id) WHERE group_id IS NOT NULL DO UPDATE SET sequence = EXCLUDED.sequence, due_date = EXCLUDED.due_date
        RETURNING (xmax = 0) AS inserted`, [await idFor(c, 'courses', v.course_code), await idFor(c, 'training_groups', v.group_code), v.sequence, v.due_date]);
      return r!.inserted ? 'created' : 'updated';
    },
  }),
};
export type ImportType = keyof typeof importers;

export function readRows(type: ImportType, format: 'json' | 'csv', content: string): unknown[] {
  try {
    if (format === 'csv') return (parseCsv(content, { columns: true, bom: true, skip_empty_lines: true, trim: true }) as Record<string, string>[]).map(importers[type].csv);
    const data = JSON.parse(content.replace(/^\ufeff/, ''));
    const list = Array.isArray(data) ? data : data.items;
    if (!Array.isArray(list)) throw new Error('expected an array or {"items": [...]}');
    return list;
  } catch (e) {
    throw new HttpError(400, `Could not read ${format.toUpperCase()}: ${(e as Error).message}`);
  }
}

class Rollback extends Error {}

/** All-or-nothing import. dryRun performs every check, then rolls back. */
export async function runImport(db: Db, type: ImportType, input: unknown[], userId: number | null, dryRun: boolean) {
  const importer = importers[type] as Importer<z.ZodType>;
  if (input.length > 5000) throw new HttpError(400, 'Import at most 5000 rows at a time');
  const summary = { type, dryRun, rows: input.length, created: 0, updated: 0, unchanged: 0, errors: [] as { row: number; message: string }[] };
  const seen = new Set<string>();
  try {
    await tx(db, async (c) => {
      for (const [i, raw] of input.entries()) {
        const parsed = importer.schema.safeParse(raw);
        if (!parsed.success) {
          summary.errors.push({ row: i + 1, message: parsed.error.issues.map((x) => `${x.path.join('.')}: ${x.message}`).join('; ') });
          continue;
        }
        const v = parsed.data as any;
        const key = v.code ?? `${v.course_code}/${v.group_code}`;
        if (seen.has(key)) { summary.errors.push({ row: i + 1, message: `Duplicate "${key}" in this file` }); continue; }
        seen.add(key);
        await c.query('SAVEPOINT row');
        try {
          summary[await importer.save(c, v, userId)]++;
        } catch (e) {
          await c.query('ROLLBACK TO SAVEPOINT row');
          summary.errors.push({ row: i + 1, message: (e as Error).message });
        }
      }
      if (dryRun || summary.errors.length) throw new Rollback();
    });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
  return { ...summary, committed: !dryRun && !summary.errors.length };
}
