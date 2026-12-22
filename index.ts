import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createPool } from './db.js';

const cfg = loadConfig();
const db = createPool(cfg.DATABASE_URL);
const app = await buildApp(db, cfg);
await app.listen({ port: cfg.PORT, host: cfg.APP_ENV === 'production' ? '0.0.0.0' : '127.0.0.1' });
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, async () => { await app.close(); await db.end(); process.exit(0); });
