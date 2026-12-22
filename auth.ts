import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import * as oidc from 'openid-client';
import { z } from 'zod';
import type { Config } from './config.js';
import { one, rows, type Db } from './db.js';
import { audit, HttpError, parse } from './lib/http.js';

export type Role = 'employee' | 'trainer' | 'admin';
export interface User { id: number; email: string; display_name: string; role: Role; department_id: number | null }
declare module 'fastify' { interface FastifyRequest { user: User | null } }

const COOKIE = 'academy_session';
const HOURS = 10;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const rank: Record<Role, number> = { employee: 1, trainer: 2, admin: 3 };

/** preHandler: require a signed-in user with at least the given role. */
export const requireRole = (min: Role) => async (req: FastifyRequest) => {
  if (!req.user) throw new HttpError(401, 'Sign in required');
  if (rank[req.user.role] < rank[min]) throw new HttpError(403, 'You do not have permission for this action');
};

export async function registerAuth(app: FastifyInstance, db: Db, cfg: Config) {
  const secure = cfg.APP_BASE_URL.startsWith('https://');
  const cookie = { path: '/', httpOnly: true, sameSite: 'lax' as const, secure };
  const bootstrap = new Set(cfg.BOOTSTRAP_ADMIN_EMAILS.toLowerCase().split(',').map((s) => s.trim()).filter(Boolean));

  app.decorateRequest('user', null);
  app.addHook('onRequest', async (req) => {
    const token = req.cookies[COOKIE];
    if (!token) return;
    req.user = (await one<User>(db,
      `SELECT e.id, e.email, e.display_name, e.role, e.department_id FROM web_sessions s
       JOIN employees e ON e.id = s.employee_id
       WHERE s.token_hash = $1 AND s.expires_at > now() AND e.active`, [sha(token)])) ?? null;
  });

  async function startSession(reply: FastifyReply, employeeId: number, method: string) {
    const token = randomBytes(32).toString('base64url');
    await db.query('DELETE FROM web_sessions WHERE expires_at < now()');
    await db.query(`INSERT INTO web_sessions VALUES ($1, $2, now() + interval '${HOURS} hours')`, [sha(token), employeeId]);
    await db.query('UPDATE employees SET last_login_at = now() WHERE id = $1', [employeeId]);
    await audit(db, employeeId, 'sign_in', 'employee', employeeId, { method });
    reply.setCookie(COOKIE, token, { ...cookie, maxAge: HOURS * 3600 });
  }

  app.get('/api/auth/config', async () => ({
    mode: cfg.AUTH_MODE,
    devUsers: cfg.AUTH_MODE === 'dev'
      ? await rows(db, 'SELECT email, display_name, role FROM employees WHERE active ORDER BY id LIMIT 20') : [],
  }));

  app.get('/api/me', { preHandler: requireRole('employee') }, async (req) => ({
    user: req.user,
    groups: await rows(db, `SELECT g.id, g.code, g.name FROM training_groups g
      JOIN group_memberships m ON m.group_id = g.id WHERE m.employee_id = $1 ORDER BY g.code`, [req.user!.id]),
  }));

  app.post('/api/auth/logout', async (req, reply) => {
    const token = req.cookies[COOKIE];
    if (token) await db.query('DELETE FROM web_sessions WHERE token_hash = $1', [sha(token)]);
    reply.clearCookie(COOKIE, cookie);
    return { ok: true };
  });

  if (cfg.AUTH_MODE === 'dev') {
    app.post('/api/auth/dev-login', async (req, reply) => {
      const { email } = parse(z.object({ email: z.email() }), req.body);
      const e = await one(db, 'SELECT id FROM employees WHERE lower(email) = lower($1) AND active', [email]);
      if (!e) throw new HttpError(401, 'Unknown development user');
      await startSession(reply, e.id, 'dev');
      return { ok: true };
    });
    return;
  }

  // ---- Microsoft Entra ID: authorization code flow with PKCE ----
  const issuer = new URL(cfg.ENTRA_ISSUER || `https://login.microsoftonline.com/${cfg.ENTRA_TENANT_ID}/v2.0`);
  const insecure = cfg.APP_ENV === 'test' && issuer.protocol === 'http:';
  let discovered: Promise<oidc.Configuration> | undefined;
  const provider = () => (discovered ??= oidc
    .discovery(issuer, cfg.ENTRA_CLIENT_ID, cfg.ENTRA_CLIENT_SECRET, undefined, insecure ? { execute: [oidc.allowInsecureRequests] } : undefined)
    .catch((e) => { discovered = undefined; throw e; }));
  const redirectUri = new URL('/api/auth/callback', cfg.APP_BASE_URL).href;

  app.get('/api/auth/login', async (_req, reply) => {
    const state = oidc.randomState(), nonce = oidc.randomNonce(), verifier = oidc.randomPKCECodeVerifier();
    await db.query('DELETE FROM login_states WHERE expires_at < now()');
    await db.query(`INSERT INTO login_states VALUES ($1,$2,$3, now() + interval '10 minutes')`, [state, verifier, nonce]);
    reply.setCookie('academy_state', state, { ...cookie, maxAge: 600 });
    return reply.redirect(oidc.buildAuthorizationUrl(await provider(), {
      redirect_uri: redirectUri, scope: 'openid profile email', state, nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier), code_challenge_method: 'S256',
    }).href);
  });

  app.get('/api/auth/callback', async (req, reply) => {
    const state = req.cookies.academy_state;
    const saved = state ? await one(db, 'DELETE FROM login_states WHERE state = $1 AND expires_at > now() RETURNING *', [state]) : undefined;
    reply.clearCookie('academy_state', cookie);
    if (!saved) throw new HttpError(400, 'Sign-in expired. Please try again.');
    let claims;
    try {
      const tokens = await oidc.authorizationCodeGrant(await provider(), new URL(req.url, cfg.APP_BASE_URL), {
        pkceCodeVerifier: saved.code_verifier, expectedState: saved.state, expectedNonce: saved.nonce, idTokenExpected: true,
      });
      claims = tokens.claims()!;
    } catch (e) {
      req.log.warn({ err: e }, 'Entra sign-in failed');
      throw new HttpError(401, 'Microsoft sign-in failed');
    }
    if (claims.tid !== cfg.ENTRA_TENANT_ID) throw new HttpError(403, 'Account is not from the permitted organisation');
    const oid = String(claims.oid ?? claims.sub);
    const email = String(claims.preferred_username ?? claims.email ?? '').toLowerCase();
    if (!email) throw new HttpError(403, 'Account has no email address');
    const name = String(claims.name ?? email);
    const tokenRoles = Array.isArray(claims.roles) ? claims.roles.map(String) : [];
    const mapped: Role = tokenRoles.includes('Academy.Admin') || bootstrap.has(email) ? 'admin'
      : tokenRoles.includes('Academy.Trainer') ? 'trainer' : 'employee';

    let e = await one(db, 'SELECT id, active FROM employees WHERE entra_oid = $1', [oid])
      // link a pre-created employee record on first sign-in only
      ?? await one(db, 'UPDATE employees SET entra_oid = $1 WHERE lower(email) = $2 AND entra_oid IS NULL RETURNING id, active', [oid, email]);
    if (!e) e = await one(db, 'INSERT INTO employees (entra_oid, email, display_name, role) VALUES ($1,$2,$3,$4) RETURNING id, active', [oid, email, name, mapped]);
    if (!e!.active) throw new HttpError(403, 'This account has been deactivated');
    if (cfg.ENTRA_ROLE_SYNC || bootstrap.has(email)) await db.query('UPDATE employees SET role = $2 WHERE id = $1', [e!.id, mapped]);
    await startSession(reply, e!.id, 'entra');
    return reply.redirect('/');
  });
}
