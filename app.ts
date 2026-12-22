import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fstatic from '@fastify/static';
import Fastify from 'fastify';
import Anthropic from '@anthropic-ai/sdk';
import { registerAuth } from './auth.js';
import type { Config } from './config.js';
import type { Db } from './db.js';
import { HttpError } from './lib/http.js';
import { adminRoutes } from './routes/admin.js';
import { contentRoutes } from './routes/content.js';
import { knowledgeRoutes } from './routes/knowledge.js';
import { learningRoutes } from './routes/learning.js';
import type { MessagesClient } from './services/assistant.js';

export async function buildApp(db: Db, cfg: Config, opts: { anthropic?: MessagesClient } = {}) {
  const app = Fastify({
    // log the path only: query strings can carry sign-in codes and search terms
    logger: cfg.APP_ENV === 'test' ? false : { serializers: { req: (r: any) => ({ method: r.method, url: r.url.split('?')[0] }) } },
    bodyLimit: 5 * 1024 * 1024,
    // trust exactly one reverse proxy (App Service front end, which is the only route to the app)
    trustProxy: cfg.APP_ENV === 'production' ? (_address: string, hop: number) => hop === 0 : false,
  });
  await app.register(helmet, {
    contentSecurityPolicy: { directives: {
      defaultSrc: ["'self'"], frameSrc: ['https://www.youtube-nocookie.com'], imgSrc: ["'self'", 'data:'],
      upgradeInsecureRequests: cfg.APP_BASE_URL.startsWith('https://') ? [] : null,
    } },
    // YouTube embeds need a referrer to play
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  });
  await app.register(cookie);
  // Count per signed-in user (a whole office can share one IP address), otherwise per IP.
  // App Service appends a port to IPv4 addresses, which is stripped.
  await app.register(rateLimit, { max: 600, timeWindow: '1 minute',
    keyGenerator: (req) => (req.user ? `u${req.user.id}` : req.ip.replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, '$1')) });

  // CSRF defence: state-changing API calls must carry a header that cross-site forms cannot set
  app.addHook('onRequest', async (req) => {
    if (req.url.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers['x-requested-with'] !== 'academy')
      throw new HttpError(403, 'Missing request header');
  });

  app.setErrorHandler((err: any, req, reply) => {
    const pg: Record<string, [number, string]> = {
      '23505': [409, 'A record with that code or combination already exists'],
      '23503': [409, 'The record refers to, or is used by, another record'],
      '23514': [400, 'A value is outside the permitted range'],
    };
    const [status, message] = pg[err.code] ?? [err.statusCode ?? 500, err.message];
    if (status >= 500) req.log.error(err);
    reply.status(status).send({ error: status >= 500 ? 'Unexpected server error' : message, details: err.details });
  });

  await registerAuth(app, db, cfg);
  const anthropic = opts.anthropic ?? (cfg.ANTHROPIC_API_KEY
    ? new Anthropic({ apiKey: cfg.ANTHROPIC_API_KEY, timeout: 45_000, maxRetries: 1 }) as unknown as MessagesClient : undefined);

  app.get('/api/health', async () => { await db.query('SELECT 1'); return { ok: true }; });
  await learningRoutes(app, db);
  await knowledgeRoutes(app, db, cfg, anthropic);
  await contentRoutes(app, db);
  await adminRoutes(app, db);

  const root = fileURLToPath(new URL('../../web/dist', import.meta.url));
  const distRoot = fileURLToPath(new URL('../web/dist', import.meta.url)); // when running from dist/
  const web = [root, distRoot].find((p) => existsSync(p));
  if (web) await app.register(fstatic, { root: web });
  app.setNotFoundHandler((req, reply) => {
    if (web && req.method === 'GET' && !req.url.startsWith('/api/')) return reply.sendFile('index.html');
    reply.status(404).send({ error: 'Not found' });
  });
  return app;
}
