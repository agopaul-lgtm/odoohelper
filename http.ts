import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { one, type Queryable } from '../db.js';

export class HttpError extends Error {
  constructor(public statusCode: number, message: string, public details?: unknown) { super(message); }
}
export const notFound = (what = 'Record') => new HttpError(404, `${what} not found`);

export function parse<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const r = schema.safeParse(value ?? {});
  if (!r.success) throw new HttpError(400, 'Invalid input', r.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })));
  return r.data;
}
export const idParam = (req: FastifyRequest) => parse(z.object({ id: z.coerce.number().int().positive() }), req.params).id;

export async function audit(db: Queryable, actorId: number | null, action: string, entity: string, entityId?: unknown, detail: object = {}) {
  await one(db, 'INSERT INTO audit_log (actor_id, action, entity, entity_id, detail) VALUES ($1,$2,$3,$4,$5)',
    [actorId, action, entity, entityId == null ? null : String(entityId), JSON.stringify(detail)]);
}

export function toCsv(data: Record<string, unknown>[]): string {
  if (!data.length) return '';
  const cols = Object.keys(data[0]);
  const cell = (v: unknown) => {
    let s = v == null ? '' : v instanceof Date ? v.toISOString() : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stop spreadsheet formula injection
    return `"${s.replaceAll('"', '""')}"`;
  };
  return '\ufeff' + [cols.join(','), ...data.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\r\n');
}

export const httpUrl = z.url({ protocol: /^https?$/ });
export function youtubeId(url: string): string | null {
  const u = new URL(url);
  const host = u.hostname.replace(/^www\./, '');
  const id = host === 'youtu.be' ? u.pathname.slice(1) : host === 'youtube.com' || host === 'm.youtube.com' ? u.searchParams.get('v') : null;
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}
