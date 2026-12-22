import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createPool } from '../src/db.js';
import { migrate } from '../src/migrate.js';
import type { MessagesClient } from '../src/services/assistant.js';

export const DB_URL = process.env.TEST_DATABASE_URL ?? 'postgres://academy:academy@localhost:5432/academy_test';
export const baseEnv = { APP_ENV: 'test', DATABASE_URL: DB_URL, AUTH_MODE: 'dev', ODOO_VERSION: '20.0' };

/** Fresh schema each time. Refuses any database whose name does not end in _test. */
export async function setup(env: Record<string, string> = {}, anthropic?: MessagesClient) {
  if (!new URL(DB_URL).pathname.endsWith('_test')) throw new Error('TEST_DATABASE_URL must end in _test');
  const db = createPool(DB_URL);
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  await migrate(db);
  await db.query(`INSERT INTO employees (email, display_name, role) VALUES
    ('admin@example.test','Admin','admin'), ('trainer@example.test','Trainer','trainer'),
    ('emp@example.test','Emp','employee'), ('other@example.test','Other','employee')`);
  const app = await buildApp(db, loadConfig({ ...baseEnv, ...env }), { anthropic });
  return { app, db, async close() { await app.close(); await db.end(); } };
}

export async function client(app: FastifyInstance, email?: string) {
  let cookie = '';
  const call = async (method: string, url: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await app.inject({ method: method as any, url, payload: body as any, headers: { 'x-requested-with': 'academy', cookie, ...headers } });
    const json = res.headers['content-type']?.toString().includes('json') ? res.json() : undefined;
    return { status: res.statusCode, body: json, text: res.body, res };
  };
  if (email) {
    const r = await call('POST', '/api/auth/dev-login', { email });
    assert.equal(r.status, 200, r.text);
    cookie = `academy_session=${r.res.cookies.find((c) => c.name === 'academy_session')!.value}`;
  }
  return Object.assign(call, {
    async ok(method: string, url: string, body?: unknown) {
      const r = await call(method, url, body);
      assert.equal(r.status, 200, `${method} ${url} -> ${r.status} ${r.text}`);
      return r.body ?? r.text;
    },
  });
}
