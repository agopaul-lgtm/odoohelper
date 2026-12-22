/** npm run import -- <directory> [--commit]   Imports courses, videos, lessons, articles, questions, assignments (.json or .csv). */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import 'dotenv/config';
import { createPool } from './db.js';
import { audit } from './lib/http.js';
import { readRows, runImport, type ImportType } from './services/import.js';

const dir = process.argv[2];
const commit = process.argv.includes('--commit');
if (!dir) throw new Error('Usage: npm run import -- <directory> [--commit]');
const db = createPool(process.env.DATABASE_URL!);

// Order matters: later files refer to codes created by earlier ones.
// A dry run of the whole set cannot see those references, so it validates only the files that stand alone.
for (const type of ['courses', 'videos', 'lessons', 'articles', 'questions', 'assignments'] as ImportType[]) {
  const file = ['json', 'csv'].map((f) => ({ f: f as 'json' | 'csv', p: path.join(dir, `${type}.${f}`) })).find((x) => existsSync(x.p));
  if (!file) continue;
  if (!commit && ['lessons', 'questions', 'assignments'].includes(type)) {
    console.log(`${type}: skipped in dry run (depends on earlier files)`);
    continue;
  }
  const r = await runImport(db, type, readRows(type, file.f, await readFile(file.p, 'utf8')), null, !commit);
  console.log(`${type}: ${r.rows} rows, ${r.created} new, ${r.updated} updated, ${r.unchanged} unchanged${r.committed ? '' : ' (not saved)'}`);
  if (r.errors.length) {
    for (const e of r.errors.slice(0, 20)) console.error(`  row ${e.row}: ${e.message}`);
    process.exitCode = 1;
    break;
  }
  if (r.committed) await audit(db, null, 'import', type, undefined, { via: 'cli', created: r.created, updated: r.updated });
}
await db.end();
