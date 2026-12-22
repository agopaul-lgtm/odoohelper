import { createHash } from 'node:crypto';
import { z } from 'zod';
import { one, type Queryable } from '../db.js';
import { httpUrl } from '../lib/http.js';

const list = z.array(z.string().trim().min(1).max(2000)).max(60).default([]);
export const articleSchema = z.object({
  code: z.string().trim().regex(/^[A-Za-z0-9._-]{2,60}$/),
  kind: z.enum(['odoo', 'troubleshooting', 'rsl_procedure']).default('odoo'),
  module: z.string().trim().min(1).max(80),
  title: z.string().trim().min(3).max(200),
  odoo_version: z.string().trim().max(20).nullable().default(null),
  summary: z.string().max(2000).default(''),
  prerequisites: list, steps: list, troubleshooting: list, keywords: list, training_groups: list,
  videos: z.array(z.object({ url: httpUrl, seconds: z.number().int().min(0).default(0), label: z.string().max(200).default('') })).max(40).default([]),
  docs: z.array(z.object({ url: httpUrl, title: z.string().max(200).default('') })).max(20).default([]),
  rsl_notes: z.string().max(4000).default(''),
  source: z.string().max(300).default(''),
});
export type ArticleInput = z.infer<typeof articleSchema>;

/** Save content as a new draft revision. The approved revision stays live until another is approved. */
export async function saveRevision(c: Queryable, a: ArticleInput, userId: number | null): Promise<'created' | 'updated' | 'unchanged'> {
  const { code, ...content } = a;
  const hash = createHash('sha256').update(JSON.stringify(content)).digest('hex');
  await c.query('INSERT INTO knowledge_articles (code) VALUES ($1) ON CONFLICT (code) DO NOTHING', [code]);
  const art = (await one(c, 'SELECT id FROM knowledge_articles WHERE code = $1 FOR UPDATE', [code]))!;
  const last = await one(c, 'SELECT revision_no, content_hash FROM knowledge_revisions WHERE article_id = $1 ORDER BY revision_no DESC LIMIT 1', [art.id]);
  if (last?.content_hash === hash) return 'unchanged';
  const json = JSON.stringify;
  await c.query(`INSERT INTO knowledge_revisions (article_id, revision_no, kind, module, title, odoo_version, summary,
      prerequisites, steps, troubleshooting, keywords, training_groups, videos, docs, rsl_notes, source, content_hash, created_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
    [art.id, (last?.revision_no ?? 0) + 1, a.kind, a.module, a.title, a.odoo_version, a.summary, json(a.prerequisites), json(a.steps),
      json(a.troubleshooting), json(a.keywords), json(a.training_groups), json(a.videos), json(a.docs), a.rsl_notes, a.source, hash, userId]);
  return last ? 'updated' : 'created';
}
