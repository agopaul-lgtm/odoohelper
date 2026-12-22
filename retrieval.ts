import { rows, type Db } from '../db.js';

/** Full-text retrieval over approved articles only. Any query word may match; ranking decides order. */
export async function search(db: Db, q: string, opts: { version: string; limit: number; module?: string; kind?: string; minTerms?: number }) {
  return rows(db, `
    WITH terms AS (SELECT DISTINCT unnest(tsvector_to_array(to_tsvector('english', $1))) AS t),
    query AS (SELECT to_tsquery('simple', string_agg(quote_literal(t), ' | ')) AS tsq, count(*) AS n FROM terms)
    SELECT a.code, r.kind, r.module, r.title, r.odoo_version, r.summary, r.prerequisites, r.steps, r.troubleshooting,
           r.videos, r.docs, r.rsl_notes, ts_rank(r.search, query.tsq) AS rank
    FROM knowledge_articles a
    JOIN knowledge_revisions r ON r.id = a.approved_revision_id
    CROSS JOIN query
    WHERE query.n > 0 AND r.search @@ query.tsq
      AND (r.odoo_version IS NULL OR r.odoo_version = $2)
      AND ($3::text IS NULL OR r.module = $3)
      AND ($4::text IS NULL OR r.kind = $4)
      AND (SELECT count(*) FROM terms WHERE r.search @@ to_tsquery('simple', quote_literal(terms.t))) >= least($5::int, query.n)
    ORDER BY rank DESC, a.code LIMIT $6`,
    [q, opts.version, opts.module ?? null, opts.kind ?? null, opts.minTerms ?? 1, opts.limit]);
}
