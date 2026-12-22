import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireRole } from '../auth.js';
import { one, rows, tx, type Db } from '../db.js';
import { audit, HttpError, idParam, notFound, parse, toCsv } from '../lib/http.js';
import { importers, readRows, runImport, type ImportType } from '../services/import.js';
import { reports } from '../services/reports.js';

export async function adminRoutes(app: FastifyInstance, db: Db) {
  const trainer = { preHandler: requireRole('trainer') };
  const admin = { preHandler: requireRole('admin') };

  app.get('/api/admin/employees', trainer, async () => ({
    items: await rows(db, `SELECT e.id, e.email, e.display_name, e.role, e.active, e.department_id, e.last_login_at,
      coalesce((SELECT json_agg(group_id ORDER BY group_id) FROM group_memberships m WHERE m.employee_id = e.id), '[]') AS group_ids
      FROM employees e ORDER BY e.display_name`),
  }));
  const employee = z.object({ email: z.email(), display_name: z.string().min(2).max(120), department_id: z.number().int().nullable().default(null),
    role: z.enum(['employee', 'trainer', 'admin']).default('employee') });
  app.post('/api/admin/employees', admin, async (req) => {
    const v = parse(employee, req.body);
    const row = (await one(db, 'INSERT INTO employees (email, display_name, department_id, role) VALUES (lower($1),$2,$3,$4) RETURNING id',
      [v.email, v.display_name, v.department_id, v.role]))!;
    await audit(db, req.user!.id, 'create', 'employee', row.id, v);
    return row;
  });
  app.patch('/api/admin/employees/:id', admin, async (req) => {
    const id = idParam(req);
    const v = parse(z.object({ display_name: z.string().min(2).optional(), department_id: z.number().int().nullable().optional(),
      role: z.enum(['employee', 'trainer', 'admin']).optional(), active: z.boolean().optional() }).strict(), req.body);
    if (id === req.user!.id && (v.active === false || (v.role && v.role !== 'admin'))) throw new HttpError(409, 'You cannot remove your own administrator access');
    const cols = Object.keys(v);
    if (!cols.length) throw new HttpError(400, 'Nothing to update');
    const row = await one(db, `UPDATE employees SET ${cols.map((k, i) => `${k} = $${i + 2}`)} WHERE id = $1 RETURNING id`, [id, ...Object.values(v)]);
    if (!row) throw notFound('Employee');
    if (v.active === false) await db.query('DELETE FROM web_sessions WHERE employee_id = $1', [id]);
    await audit(db, req.user!.id, 'update', 'employee', id, v);
    return row;
  });
  app.put('/api/admin/employees/:id/groups', admin, async (req) => {
    const id = idParam(req);
    const { group_ids } = parse(z.object({ group_ids: z.array(z.number().int()).max(50) }), req.body);
    await tx(db, async (c) => {
      await c.query('DELETE FROM group_memberships WHERE employee_id = $1', [id]);
      for (const g of new Set(group_ids)) await c.query('INSERT INTO group_memberships (group_id, employee_id) VALUES ($1,$2)', [g, id]);
      await audit(c, req.user!.id, 'set_groups', 'employee', id, { group_ids });
    });
    return { ok: true };
  });

  // ---- attendance and practical sign-off ----
  app.get('/api/admin/sessions/:id/attendance', trainer, async (req) => ({
    items: await rows(db, `SELECT a.employee_id, e.display_name, a.status FROM attendance a JOIN employees e ON e.id = a.employee_id
      WHERE a.session_id = $1 ORDER BY e.display_name`, [idParam(req)]),
  }));
  app.put('/api/admin/sessions/:id/attendance', trainer, async (req) => {
    const id = idParam(req);
    const { records } = parse(z.object({ records: z.array(z.object({ employee_id: z.number().int(), status: z.enum(['registered', 'attended', 'absent', 'excused']) })).max(500) }), req.body);
    await tx(db, async (c) => {
      for (const r of records) await c.query(`INSERT INTO attendance VALUES ($1,$2,$3,$4,now())
        ON CONFLICT (session_id, employee_id) DO UPDATE SET status = $3, recorded_by = $4, recorded_at = now()`, [id, r.employee_id, r.status, req.user!.id]);
      await audit(c, req.user!.id, 'record_attendance', 'sessions', id, { records });
    });
    return { ok: true };
  });
  app.get('/api/admin/exercises', trainer, async () => ({
    items: await rows(db, `SELECT p.employee_id, p.lesson_id, e.display_name, l.title, l.exercise, p.exercise_notes, p.completed_at
      FROM lesson_progress p JOIN employees e ON e.id = p.employee_id JOIN lessons l ON l.id = p.lesson_id
      WHERE p.verified_at IS NULL AND l.exercise <> '' ORDER BY p.completed_at LIMIT 200`),
  }));
  app.post('/api/admin/exercises/verify', trainer, async (req) => {
    const v = parse(z.object({ employee_id: z.number().int(), lesson_id: z.number().int() }), req.body);
    if (v.employee_id === req.user!.id) throw new HttpError(409, 'You cannot sign off your own exercise');
    const r = await one(db, `UPDATE lesson_progress SET verified_by = $3, verified_at = now() WHERE employee_id = $1 AND lesson_id = $2 RETURNING 1`,
      [v.employee_id, v.lesson_id, req.user!.id]);
    if (!r) throw notFound('Exercise');
    await audit(db, req.user!.id, 'verify_exercise', 'lesson', v.lesson_id, v);
    return { ok: true };
  });

  // ---- reports ----
  app.get('/api/admin/reports/:name', trainer, async (req, reply) => {
    const { name } = parse(z.object({ name: z.string() }), req.params);
    const { format } = parse(z.object({ format: z.enum(['json', 'csv']).default('json') }), req.query);
    if (!Object.hasOwn(reports, name)) throw notFound('Report');
    const data = await reports[name](db);
    if (format === 'json') return { items: data };
    await audit(db, req.user!.id, 'export', 'report', name, { rows: data.length });
    reply.header('content-disposition', `attachment; filename="${name}.csv"`).type('text/csv; charset=utf-8');
    return toCsv(data);
  });

  // ---- import ----
  app.post('/api/admin/import/:type', admin, async (req) => {
    const { type } = parse(z.object({ type: z.enum(Object.keys(importers) as [ImportType, ...ImportType[]]) }), req.params);
    const b = parse(z.object({ format: z.enum(['json', 'csv']), content: z.string().min(1), dryRun: z.boolean().default(true) }), req.body);
    const result = await runImport(db, type, readRows(type, b.format, b.content), req.user!.id, b.dryRun);
    if (result.committed) await audit(db, req.user!.id, 'import', type, undefined, { created: result.created, updated: result.updated });
    return result;
  });

  // ---- support desk, assistant log, audit ----
  app.get('/api/admin/support', trainer, async () => ({
    items: await rows(db, `SELECT s.*, e.display_name, e.email FROM support_requests s JOIN employees e ON e.id = s.employee_id
      ORDER BY (s.status = 'resolved'), s.created_at DESC LIMIT 500`),
  }));
  app.patch('/api/admin/support/:id', trainer, async (req) => {
    const id = idParam(req);
    const v = parse(z.object({ status: z.enum(['open', 'in_progress', 'resolved']), resolution: z.string().max(4000).default('') }), req.body);
    const r = await one(db, 'UPDATE support_requests SET status = $2, resolution = $3, updated_at = now() WHERE id = $1 RETURNING id', [id, v.status, v.resolution]);
    if (!r) throw notFound('Request');
    await audit(db, req.user!.id, 'update', 'support_request', id, v);
    return r;
  });
  app.get('/api/admin/assistant-log', admin, async () => ({
    items: await rows(db, `SELECT q.created_at, q.question, q.outcome, q.article_codes, q.model, q.input_tokens, q.output_tokens
      FROM assistant_queries q ORDER BY q.id DESC LIMIT 200`),
  }));
  app.get('/api/admin/audit', admin, async () => ({
    items: await rows(db, `SELECT a.at, e.display_name AS actor, a.action, a.entity, a.entity_id, a.detail
      FROM audit_log a LEFT JOIN employees e ON e.id = a.actor_id ORDER BY a.id DESC LIMIT 300`),
  }));
}
