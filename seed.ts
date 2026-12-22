/** Development sample data. Refuses to run in production. */
import { readFile } from 'node:fs/promises';
import { loadConfig } from './config.js';
import { createPool, one } from './db.js';
import { migrate } from './migrate.js';
import { readRows, runImport, type ImportType } from './services/import.js';

const cfg = loadConfig();
if (cfg.APP_ENV === 'production') throw new Error('Sample data must not be loaded into production');
const db = createPool(cfg.DATABASE_URL);
await migrate(db);

await db.query(`INSERT INTO departments (code, name) VALUES ('SAMPLE-SALES','Sample: Sales'), ('SAMPLE-OPS','Sample: Operations') ON CONFLICT DO NOTHING`);
const users: [string, string, string, string, string[]][] = [
  ['admin@example.test', 'Sample Administrator', 'admin', 'SAMPLE-OPS', ['TG09']],
  ['trainer@example.test', 'Sample Trainer', 'trainer', 'SAMPLE-OPS', ['TG01']],
  ['employee@example.test', 'Sample Employee', 'employee', 'SAMPLE-SALES', ['TG01', 'TG02']],
];
for (const [email, name, role, dept, groups] of users) {
  await db.query(`INSERT INTO employees (email, display_name, role, department_id)
    VALUES ($1,$2,$3,(SELECT id FROM departments WHERE code=$4)) ON CONFLICT ((lower(email))) DO NOTHING`, [email, name, role, dept]);
  await db.query(`INSERT INTO group_memberships SELECT g.id, e.id FROM training_groups g, employees e
    WHERE g.code = ANY($2) AND e.email = $1 ON CONFLICT DO NOTHING`, [email, groups]);
}

for (const type of ['courses', 'videos', 'lessons', 'articles', 'questions', 'assignments'] as ImportType[]) {
  const content = await readFile(new URL(`../../content/samples/${type}.json`, import.meta.url), 'utf8');
  const r = await runImport(db, type, readRows(type, 'json', content), null, false);
  if (r.errors.length) throw new Error(`${type}: ${JSON.stringify(r.errors)}`);
  console.log(type, 'created', r.created, 'updated', r.updated, 'unchanged', r.unchanged);
}
// Publish and approve the SAMPLE records only, so the portal has something to show
await db.query(`UPDATE assessments SET status='published' WHERE code LIKE 'SAMPLE-%'`);
const admin = (await one(db, `SELECT id FROM employees WHERE email='admin@example.test'`))!.id;
await db.query(`UPDATE knowledge_revisions r SET status='approved', reviewed_by=$1, reviewed_at=now()
  FROM knowledge_articles a WHERE a.id=r.article_id AND a.code LIKE 'SAMPLE-%' AND r.status='draft'
  AND r.revision_no = (SELECT max(revision_no) FROM knowledge_revisions x WHERE x.article_id=a.id)
  AND a.approved_revision_id IS NULL`, [admin]);
await db.query(`UPDATE knowledge_articles a SET approved_revision_id = r.id FROM knowledge_revisions r
  WHERE r.article_id=a.id AND r.status='approved' AND a.code LIKE 'SAMPLE-%'`);
await db.query(`INSERT INTO training_sessions (title, course_id, trainer_id, starts_at, ends_at, location, capacity)
  SELECT 'SAMPLE: CRM walkthrough', (SELECT id FROM courses WHERE code='SAMPLE-CRM'), (SELECT id FROM employees WHERE email='trainer@example.test'),
  date_trunc('day', now()) + interval '8 days 14 hours', date_trunc('day', now()) + interval '8 days 15 hours', 'Sample room', 12
  WHERE NOT EXISTS (SELECT 1 FROM training_sessions WHERE title LIKE 'SAMPLE:%')`);
console.log('Sample users: admin@example.test, trainer@example.test, employee@example.test (AUTH_MODE=dev)');
await db.end();
