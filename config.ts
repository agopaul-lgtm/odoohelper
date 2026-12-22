import 'dotenv/config';
import { z } from 'zod';

const bool = z.enum(['true', 'false']).transform((v) => v === 'true');
const schema = z.object({
  APP_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(3000),
  APP_BASE_URL: z.url().default('http://localhost:3000'),
  DATABASE_URL: z.string().min(1),
  AUTH_MODE: z.enum(['entra', 'dev']).default('entra'),
  ENTRA_TENANT_ID: z.string().default(''),
  ENTRA_CLIENT_ID: z.string().default(''),
  ENTRA_CLIENT_SECRET: z.string().default(''),
  ENTRA_ISSUER: z.string().default(''), // override for tests only
  ENTRA_ROLE_SYNC: bool.default(true),
  BOOTSTRAP_ADMIN_EMAILS: z.string().default(''),
  ANTHROPIC_API_KEY: z.string().default(''),
  ASSISTANT_MODEL: z.string().default('claude-haiku-5-5'),
  ASSISTANT_EFFORT: z.enum(['', 'low', 'medium', 'high']).default('low'),
  ASSISTANT_DAILY_LIMIT: z.coerce.number().int().positive().default(40),
  ODOO_VERSION: z.string().default('20.0'),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const c = schema.parse(env);
  if (c.APP_ENV === 'production') {
    if (c.AUTH_MODE !== 'entra') throw new Error('AUTH_MODE=dev is not allowed in production');
    if (!c.APP_BASE_URL.startsWith('https://')) throw new Error('APP_BASE_URL must use https in production');
    if (c.ENTRA_ISSUER) throw new Error('ENTRA_ISSUER override is not allowed in production');
  }
  if (c.AUTH_MODE === 'entra' && !(c.ENTRA_TENANT_ID && c.ENTRA_CLIENT_ID && c.ENTRA_CLIENT_SECRET))
    throw new Error('AUTH_MODE=entra needs ENTRA_TENANT_ID, ENTRA_CLIENT_ID and ENTRA_CLIENT_SECRET');
  return c;
}
