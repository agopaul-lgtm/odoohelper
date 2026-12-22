/** node scripts/convert-assignment001.mjs <folder with the Assignment 001 files> <output folder>
 *  Turns the research handoff into import files. Everything stays in DRAFT. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'csv-parse/sync';

const [src, out] = process.argv.slice(2);
if (!src || !out) throw new Error('Usage: node scripts/convert-assignment001.mjs <source> <output>');
const read = (f) => readFileSync(path.join(src, f), 'utf8').replace(/^\ufeff/, '');
const json = (f) => JSON.parse(read(f));
const csv = (f) => parse(read(f), { columns: true, skip_empty_lines: true });

const kb = json('RSL_Odoo_Knowledge_Base.json').articles;
const bank = json('RSL_Assessment_Bank.json').questions;
const videos = csv('RSL_Video_Resource_Register.csv');
const matrix = csv('RSL_Training_Matrix.csv');

const secs = (t) => t.split(':').reduce((a, n) => a * 60 + Number(n), 0);
const courseCode = (module, level) => `CRS-${module.toUpperCase().replace(/[^A-Z0-9]+/g, '-')}-${level.slice(0, 3).toUpperCase()}`;

const courses = new Map();
for (const a of kb) {
  const code = courseCode(a.module, a.level);
  courses.set(code, { code, title: `${a.module}: ${a.level}`, module: a.module, level: a.level,
    description: 'Generic Odoo training converted from research. Review against the RSL configuration before publishing.' });
}

const videoRows = videos.map((v) => {
  const stamps = new Map();
  for (const part of v.timestamps ? v.timestamps.split(' | ') : []) {
    const [t, ...label] = part.split(' ');
    stamps.set(secs(t), label.join(' '));
  }
  return { code: v.video_id, title: v.title.slice(0, 300), url: v.url, duration_seconds: Number(v.duration_seconds),
    timestamps: [...stamps].map(([seconds, label]) => ({ seconds, label })) };
});

const position = new Map();
const lessons = kb.map((a) => {
  const course = courseCode(a.module, a.level);
  position.set(course, (position.get(course) ?? 0) + 1);
  return { code: `L-${a.article_id}`, course_code: course, title: a.topic, position: position.get(course),
    walkthrough: a.steps.map((s, i) => `${i + 1}. ${s}`).join('\n'), exercise: a.practical_exercise,
    video_codes: a.video_refs.map((v) => v.video_id) };
});

const articles = kb.map((a) => ({
  code: a.article_id, kind: a.module === 'Troubleshooting' ? 'troubleshooting' : 'odoo', module: a.module, title: a.topic,
  odoo_version: a.odoo_version.baseline, summary: a.learning_objective, prerequisites: a.prerequisites, steps: a.steps,
  troubleshooting: [...a.common_errors.map((e) => `Common error: ${e}`), ...a.troubleshooting],
  keywords: a.keywords, training_groups: a.training_groups,
  videos: a.video_refs.flatMap((v) => (v.timestamps.length ? v.timestamps.slice(0, 5).map((t) => ({ url: v.url, seconds: secs(t.start), label: t.label.slice(0, 200) }))
    : [{ url: v.url, seconds: 0, label: v.title.slice(0, 200) }])).slice(0, 40),
  docs: a.documentation_refs.map((d) => (typeof d === 'string' ? { url: d, title: 'Odoo documentation' } : { url: d.url, title: d.title ?? 'Odoo documentation' })),
  rsl_notes: [a.rsl_validation.required ? `Needs RSL confirmation:\n- ${a.rsl_validation.items.join('\n- ')}` : '',
    a.odoo_version.version_note].filter(Boolean).join('\n\n'),
  source: `Assignment 001; ${a.odoo_version.verification}`,
}));

const byId = new Map(kb.map((a) => [a.article_id, a]));
const questions = bank.map((q, i) => {
  const a = byId.get(q.article_id);
  const course = courseCode(a.module, a.level);
  return { code: q.question_id, course_code: course, assessment_code: `A-${course}`, assessment_title: `${a.module} (${a.level}) check`,
    prompt: q.question, options: q.options, correct_option: q.correct_option, explanation: q.explanation, position: i + 1 };
});

// The matrix sometimes lists an article at a lower level for a group (e.g. "optional" for Management),
// so courses are found through the row's article ids, not the row's level.
const byArticle = new Map(kb.map((a) => [a.article_id, courseCode(a.module, a.level)]));
const assignments = new Map();
for (const row of matrix) {
  for (const id of row.article_ids.split(';').filter(Boolean)) {
    const code = byArticle.get(id);
    if (!code) throw new Error(`Matrix refers to unknown article ${id}`);
    const key = `${row.training_group_id}/${code}`;
    if (!assignments.has(key)) assignments.set(key, { course_code: code, group_code: row.training_group_id, sequence: Number(row.sequence) });
  }
}

mkdirSync(out, { recursive: true });
for (const [name, items] of Object.entries({ courses: [...courses.values()], videos: videoRows, lessons, articles, questions, assignments: [...assignments.values()] })) {
  writeFileSync(path.join(out, `${name}.json`), JSON.stringify({ items }, null, 1));
  console.log(name, items.length);
}
const confirm = bank.filter((q) => q.needs_rsl_confirmation).map((q) => q.question_id);
writeFileSync(path.join(out, 'QUESTIONS_NEEDING_RSL_CONFIRMATION.txt'), confirm.join('\n') + '\n');
console.log('questions needing RSL confirmation:', confirm.length);
