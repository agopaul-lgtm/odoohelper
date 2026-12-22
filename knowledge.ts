import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireRole } from '../auth.js';
import type { Config } from '../config.js';
import { one, rows, tx, type Db } from '../db.js';
import { audit, HttpError, idParam, notFound, parse } from '../lib/http.js';
import { articleSchema, saveRevision } from '../services/articles.js';
import { ask, type MessagesClient } from '../services/assistant.js';
import { search } from '../services/retrieval.js';

export async function knowledgeRoutes(app: FastifyInstance, db: Db, cfg: Config, anthropic?: MessagesClient) {
  const signedIn = { preHandler: requireRole('employee') };
  const trainer = { preHandler: requireRole('trainer') };
  const admin = { preHandler: requireRole('admin') };
  const approved = 'FROM knowledge_articles a JOIN knowledge_revisions r ON r.id = a.approved_revision_id';

  app.get('/api/knowledge', signedIn, async (req) => {
    const f = parse(z.object({ q: z.string().max(300).optional(), module: z.string().optional(), kind: z.string().optional() }), req.query);
    const articles = f.q?.trim()
      ? await search(db, f.q, { version: cfg.ODOO_VERSION, limit: 30, module: f.module || undefined, kind: f.kind || undefined })
      : await rows(db, `SELECT a.code, r.kind, r.module, r.title, r.odoo_version, r.summary ${approved}
          WHERE ($1::text IS NULL OR r.module = $1) AND ($2::text IS NULL OR r.kind = $2) ORDER BY r.module, r.title LIMIT 500`, [f.module || null, f.kind || null]);
    return {
      articles: articles.map((a) => ({ code: a.code, title: a.title, module: a.module, kind: a.kind, odoo_version: a.odoo_version, summary: a.summary })),
      modules: (await rows(db, `SELECT DISTINCT r.module ${approved} ORDER BY 1`)).map((r) => r.module),
      version: cfg.ODOO_VERSION,
    };
  });

  app.get('/api/knowledge/:code', signedIn, async (req) => {
    const { code } = parse(z.object({ code: z.string() }), req.params);
    const article = await one(db, `SELECT a.code, r.revision_no, r.kind, r.module, r.title, r.odoo_version, r.summary, r.prerequisites,
      r.steps, r.troubleshooting, r.videos, r.docs, r.rsl_notes, r.reviewed_at ${approved} WHERE a.code = $1`, [code]);
    if (!article) throw notFound('Article');
    return { article };
  });

  app.post('/api/assistant/ask', { ...signedIn, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const { question } = parse(z.object({ question: z.string().trim().min(5).max(800) }), req.body);
    return ask(db, cfg, anthropic, req.user!.id, question);
  });

  // ---- authoring and approval ----
  app.get('/api/admin/articles', trainer, async () => ({
    articles: await rows(db, `SELECT a.code, r.id AS revision_id, r.revision_no, r.status, r.title, r.module, r.kind, r.odoo_version,
        a.approved_revision_id IS NOT NULL AS live
      FROM knowledge_articles a JOIN LATERAL (SELECT * FROM knowledge_revisions x WHERE x.article_id = a.id ORDER BY revision_no DESC LIMIT 1) r ON true
      ORDER BY a.code`),
  }));

  app.get('/api/admin/articles/:code', trainer, async (req) => {
    const { code } = parse(z.object({ code: z.string() }), req.params);
    const revisions = await rows(db, `SELECT r.*, a.code, c.display_name AS author, v.display_name AS reviewer FROM knowledge_revisions r
      JOIN knowledge_articles a ON a.id = r.article_id LEFT JOIN employees c ON c.id = r.created_by LEFT JOIN employees v ON v.id = r.reviewed_by
      WHERE a.code = $1 ORDER BY revision_no DESC`, [code]);
    if (!revisions.length) throw notFound('Article');
    return { revisions: revisions.map(({ search: _s, content_hash: _h, ...r }) => r) };
  });

  app.post('/api/admin/articles', trainer, async (req) => {
    const a = parse(articleSchema, req.body);
    return tx(db, async (c) => {
      const result = await saveRevision(c, a, req.user!.id);
      await audit(c, req.user!.id, result, 'knowledge_article', a.code);
      return { result };
    });
  });

  const transition = (action: string, from: string[], to: string, pre: typeof trainer) =>
    app.post(`/api/admin/revisions/:id/${action}`, pre, async (req) => {
      const id = idParam(req);
      const { comment } = parse(z.object({ comment: z.string().max(1000).default('') }), req.body);
      return tx(db, async (c) => {
        const r = await one(c, 'SELECT * FROM knowledge_revisions WHERE id = $1 FOR UPDATE', [id]);
        if (!r) throw notFound('Revision');
        if (!from.includes(r.status)) throw new HttpError(409, `Cannot ${action} a revision that is ${r.status}`);
        if (to === 'approved') {
          await c.query(`UPDATE knowledge_revisions SET status = 'superseded' WHERE article_id = $1 AND status = 'approved'`, [r.article_id]);
          await c.query('UPDATE knowledge_articles SET approved_revision_id = $2 WHERE id = $1', [r.article_id, id]);
        }
        if (to === 'retired') await c.query('UPDATE knowledge_articles SET approved_revision_id = NULL WHERE id = $1', [r.article_id]);
        const reviewing = to !== 'in_review';
        await c.query(`UPDATE knowledge_revisions SET status = $2, review_comment = $3,
          reviewed_by = CASE WHEN $4 THEN $5::int ELSE reviewed_by END, reviewed_at = CASE WHEN $4 THEN now() ELSE reviewed_at END
          WHERE id = $1`, [id, to, comment, reviewing, req.user!.id]);
        await audit(c, req.user!.id, action, 'knowledge_revision', id, { comment });
        return { status: to };
      });
    });
  transition('submit', ['draft', 'rejected'], 'in_review', trainer);
  transition('approve', ['in_review'], 'approved', admin);
  transition('reject', ['in_review'], 'rejected', admin);
  transition('retire', ['approved'], 'retired', admin);
}
