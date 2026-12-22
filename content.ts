import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireRole, type Role } from '../auth.js';
import { one, rows, tx, type Db } from '../db.js';
import { audit, HttpError, httpUrl, idParam, notFound, parse, youtubeId } from '../lib/http.js';

const code = z.string().trim().regex(/^[A-Za-z0-9._-]{2,60}$/);
const status = z.enum(['draft', 'published', 'archived']);
const id = z.coerce.number().int().positive();
const optId = id.nullable().optional();

interface Entity {
  table: string; schema: z.ZodObject<any>; order: string;
  read: Role; write: Role; deletable?: boolean;
  prepare?: (v: Record<string, any>) => Record<string, any>;
}

// Column names come only from these schemas (zod strips unknown keys), never from the client.
const entities: Record<string, Entity> = {
  courses: { table: 'courses', order: 'module, title', read: 'trainer', write: 'trainer', schema: z.object({
    code, title: z.string().min(2).max(200), description: z.string().max(4000).optional(), module: z.string().max(80).optional(),
    level: z.enum(['essential', 'optional', 'advanced']).optional(), status: status.optional() }) },
  lessons: { table: 'lessons', order: 'course_id, position, id', read: 'trainer', write: 'trainer', schema: z.object({
    code, course_id: id, title: z.string().min(2).max(200), position: z.coerce.number().int().optional(), required: z.boolean().optional(),
    walkthrough: z.string().max(20000).optional(), exercise: z.string().max(4000).optional(), status: status.optional() }) },
  resources: { table: 'resources', order: 'code', read: 'trainer', write: 'trainer', schema: z.object({
    code, type: z.enum(['video', 'document', 'link']), title: z.string().min(2).max(300), url: httpUrl,
    duration_seconds: z.coerce.number().int().positive().nullable().optional() }),
    prepare: (v) => (v.url === undefined ? v : { ...v, youtube_id: youtubeId(v.url) }) },
  assessments: { table: 'assessments', order: 'course_id, id', read: 'trainer', write: 'trainer', schema: z.object({
    code, course_id: id, title: z.string().min(2).max(200), passing_percent: z.coerce.number().int().min(1).max(100).optional(),
    max_attempts: z.coerce.number().int().positive().nullable().optional(), status: status.optional() }) },
  questions: { table: 'questions', order: 'assessment_id, position, id', read: 'trainer', write: 'trainer', schema: z.object({
    code, assessment_id: id, prompt: z.string().min(5).max(2000),
    options: z.array(z.object({ id: z.string().min(1).max(5), text: z.string().min(1).max(500) })).min(2).max(6),
    correct_option: z.string(), explanation: z.string().max(2000).optional(), position: z.coerce.number().int().optional(), active: z.boolean().optional() }) },
  departments: { table: 'departments', order: 'name', read: 'trainer', write: 'admin', deletable: true, schema: z.object({ code, name: z.string().min(2).max(120) }) },
  groups: { table: 'training_groups', order: 'code', read: 'trainer', write: 'admin', deletable: true, schema: z.object({
    code, name: z.string().min(2).max(120), description: z.string().max(1000).optional() }) },
  assignments: { table: 'course_assignments', order: 'group_id, sequence, id', read: 'trainer', write: 'admin', deletable: true, schema: z.object({
    course_id: id, group_id: optId, employee_id: optId, sequence: z.coerce.number().int().optional(), due_date: z.iso.date().nullable().optional() }) },
  sessions: { table: 'training_sessions', order: 'starts_at DESC', read: 'trainer', write: 'trainer', schema: z.object({
    title: z.string().min(2).max(200), course_id: optId, trainer_id: optId,
    starts_at: z.iso.datetime({ offset: true }), ends_at: z.iso.datetime({ offset: true }), location: z.string().max(200).optional(),
    meeting_url: z.union([httpUrl, z.literal('')]).optional(), capacity: z.coerce.number().int().positive().nullable().optional(),
    status: z.enum(['scheduled', 'completed', 'cancelled']).optional() }) },
};

export async function contentRoutes(app: FastifyInstance, db: Db) {
  const guard = (role: Role) => ({ preHandler: requireRole(role) });

  async function checkQuestion(table: string, row: any) {
    if (table !== 'questions') return;
    if (!row.options.some((o: any) => o.id === row.correct_option)) throw new HttpError(400, 'correct_option must match one of the option ids');
    if (new Set(row.options.map((o: any) => o.id)).size !== row.options.length) throw new HttpError(400, 'Option ids must be unique');
  }

  for (const [name, e] of Object.entries(entities)) {
    const values = (v: Record<string, any>) => Object.values(v).map((x) => (Array.isArray(x) ? JSON.stringify(x) : x));

    app.get(`/api/admin/${name}`, guard(e.read), async () => ({ items: await rows(db, `SELECT * FROM ${e.table} ORDER BY ${e.order}`) }));

    app.post(`/api/admin/${name}`, guard(e.write), async (req) => {
      let v: Record<string, any> = parse(e.schema, req.body);
      v = e.prepare?.(v) ?? v;
      const cols = Object.keys(v);
      return tx(db, async (c) => {
        const row = (await one(c, `INSERT INTO ${e.table} (${cols.join(',')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`, values(v)))!;
        await checkQuestion(e.table, row);
        await audit(c, req.user!.id, 'create', name, row.id, v);
        return { item: row };
      });
    });

    app.patch(`/api/admin/${name}/:id`, guard(e.write), async (req) => {
      const rowId = idParam(req);
      let v: Record<string, any> = parse(e.schema.partial(), req.body);
      // ignore keys the client did not send
      v = Object.fromEntries(Object.entries(v).filter(([k]) => k in (req.body as object)));
      v = e.prepare?.(v) ?? v;
      const cols = Object.keys(v);
      if (!cols.length) throw new HttpError(400, 'Nothing to update');
      return tx(db, async (c) => {
        const row = await one(c, `UPDATE ${e.table} SET ${cols.map((k, i) => `${k} = $${i + 2}`).join(',')}${e.table === 'courses' ? ', updated_at = now()' : ''}
          WHERE id = $1 RETURNING *`, [rowId, ...values(v)]);
        if (!row) throw notFound();
        await checkQuestion(e.table, row);
        await audit(c, req.user!.id, 'update', name, rowId, v);
        return { item: row };
      });
    });

    if (e.deletable) app.delete(`/api/admin/${name}/:id`, guard(e.write), async (req) => {
      const rowId = idParam(req);
      const row = await one(db, `DELETE FROM ${e.table} WHERE id = $1 RETURNING *`, [rowId]);
      if (!row) throw notFound();
      await audit(db, req.user!.id, 'delete', name, rowId, row);
      return { ok: true };
    });
  }

  // videos and timestamps attached to lessons
  app.put('/api/admin/lessons/:id/resources', guard('trainer'), async (req) => {
    const lessonId = idParam(req);
    const { resource_ids } = parse(z.object({ resource_ids: z.array(id).max(20) }), req.body);
    await tx(db, async (c) => {
      await c.query('DELETE FROM lesson_resources WHERE lesson_id = $1', [lessonId]);
      for (const [i, r] of resource_ids.entries()) await c.query('INSERT INTO lesson_resources VALUES ($1,$2,$3)', [lessonId, r, i + 1]);
      await audit(c, req.user!.id, 'set_resources', 'lessons', lessonId, { resource_ids });
    });
    return { ok: true };
  });
  app.get('/api/admin/lessons/:id/resources', guard('trainer'), async (req) => ({
    resource_ids: (await rows(db, 'SELECT resource_id FROM lesson_resources WHERE lesson_id = $1 ORDER BY position', [idParam(req)])).map((r) => r.resource_id),
  }));
  app.put('/api/admin/resources/:id/timestamps', guard('trainer'), async (req) => {
    const resourceId = idParam(req);
    const { timestamps } = parse(z.object({ timestamps: z.array(z.object({ seconds: z.number().int().min(0), label: z.string().min(1).max(200) })).max(100) }), req.body);
    await tx(db, async (c) => {
      await c.query('DELETE FROM video_timestamps WHERE resource_id = $1', [resourceId]);
      for (const t of timestamps) await c.query('INSERT INTO video_timestamps (resource_id, seconds, label) VALUES ($1,$2,$3)', [resourceId, t.seconds, t.label]);
      await audit(c, req.user!.id, 'set_timestamps', 'resources', resourceId);
    });
    return { ok: true };
  });
  app.get('/api/admin/resources/:id/timestamps', guard('trainer'), async (req) => ({
    timestamps: await rows(db, 'SELECT seconds, label FROM video_timestamps WHERE resource_id = $1 ORDER BY seconds', [idParam(req)]),
  }));
}
