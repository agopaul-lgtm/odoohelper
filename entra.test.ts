/** Exercises the real sign-in code against a local stand-in for Entra ID. No Microsoft service is contacted. */
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { after, before, describe, test } from 'node:test';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { setup } from './helpers.js';

const TENANT = '11111111-1111-1111-1111-111111111111';

describe('Entra ID sign-in', () => {
  let server: Server, issuer: string, ctx: Awaited<ReturnType<typeof setup>>;
  let claims: Record<string, unknown> = {};
  let nonce = '';

  before(async () => {
    const { privateKey, publicKey } = await generateKeyPair('RS256');
    const jwk = { ...(await exportJWK(publicKey)), kid: 'k', alg: 'RS256', use: 'sig' };
    server = createServer(async (req, res) => {
      const send = (b: unknown) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(b)); };
      if (req.url!.endsWith('/.well-known/openid-configuration'))
        return send({ issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/keys`,
          response_types_supported: ['code'], id_token_signing_alg_values_supported: ['RS256'] });
      if (req.url!.endsWith('/keys')) return send({ keys: [jwk] });
      const id_token = await new SignJWT({ nonce, tid: TENANT, ...claims }).setProtectedHeader({ alg: 'RS256', kid: 'k' })
        .setIssuer(issuer).setAudience('client').setSubject('sub').setIssuedAt().setExpirationTime('5m').sign(privateKey);
      send({ access_token: 'x', token_type: 'Bearer', id_token });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    issuer = `http://127.0.0.1:${(server.address() as any).port}/${TENANT}/v2.0`;
    ctx = await setup({ AUTH_MODE: 'entra', ENTRA_TENANT_ID: TENANT, ENTRA_CLIENT_ID: 'client', ENTRA_CLIENT_SECRET: 'secret', ENTRA_ISSUER: issuer });
  });
  after(async () => { await ctx.close(); server.close(); });

  async function signIn(extra: Record<string, unknown>, tamperState = false) {
    claims = extra;
    const start = await ctx.app.inject('/api/auth/login');
    assert.equal(start.statusCode, 302, start.body);
    const url = new URL(start.headers.location as string);
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    nonce = url.searchParams.get('nonce')!;
    const state = url.searchParams.get('state')!;
    const res = await ctx.app.inject({ url: `/api/auth/callback?code=abc&state=${tamperState ? 'nope' : state}`, cookies: { academy_state: state } });
    const session = res.cookies.find((c) => c.name === 'academy_session')?.value;
    const me = session ? (await ctx.app.inject({ url: '/api/me', cookies: { academy_session: session } })).json().user : undefined;
    return { res, me };
  }

  test('dev sign-in does not exist in Entra mode', async () => {
    const r = await ctx.app.inject({ method: 'POST', url: '/api/auth/dev-login', headers: { 'x-requested-with': 'academy' }, payload: { email: 'admin@example.test' } });
    assert.equal(r.statusCode, 404);
  });
  test('new account is provisioned as employee; app roles are applied and removed', async () => {
    const a = await signIn({ oid: 'o1', preferred_username: 'New.Person@example.test', name: 'New Person' });
    assert.equal(a.res.statusCode, 302, a.res.body);
    assert.equal(a.me.role, 'employee');
    assert.equal((await signIn({ oid: 'o1', preferred_username: 'new.person@example.test', roles: ['Academy.Trainer'] })).me.role, 'trainer');
    assert.equal((await signIn({ oid: 'o1', preferred_username: 'new.person@example.test' })).me.role, 'employee');
  });
  test('pre-created record is linked once; a second identity cannot take it over', async () => {
    assert.equal((await signIn({ oid: 'o2', preferred_username: 'emp@example.test' })).me.email, 'emp@example.test');
    const b = await signIn({ oid: 'o3', preferred_username: 'emp@example.test' });
    assert.equal(b.res.statusCode, 409);
    assert.equal(b.me, undefined);
  });
  test('wrong tenant and wrong state are rejected', async () => {
    assert.equal((await signIn({ oid: 'o4', preferred_username: 'x@example.test', tid: 'other' })).res.statusCode, 403);
    assert.equal((await signIn({ oid: 'o5', preferred_username: 'y@example.test' }, true)).res.statusCode, 401);
  });
});
