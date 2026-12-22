# RSL Odoo Academy

Internal Odoo training and support platform for RSL Group. Target Odoo go-live: 1 March 2027.

**Status: application foundation (v0.1).** It runs and is tested with sample data. It is not deployed, has not been connected to RSL's Microsoft 365 or Odoo, and the AI assistant has not been run against the live Claude API. See [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md).

## Quick start (local)

Needs Node.js 22+ and PostgreSQL 16 (or Docker).

```bash
npm ci
docker compose up -d          # or use your own PostgreSQL
cp .env.example .env          # defaults work with docker compose
npm run seed                  # creates tables and SAMPLE data
npm run build && npm start    # http://localhost:3000
```

Sign in as the sample employee, trainer or administrator (development mode only, no password).

For live reload: `npm run dev` in one terminal, `npm run dev:web` in another, then open http://localhost:5173 (set `APP_BASE_URL=http://localhost:5173`).

## Commands

| Command | Purpose |
|---|---|
| `npm test` | API tests. Uses `TEST_DATABASE_URL`, which must end in `_test`; **its contents are erased** |
| `npm run typecheck` | Server, test and web type checks |
| `npm run migrate` | Apply database migrations |
| `npm run import -- <dir> [--commit]` | Import content files (dry run without `--commit`) |
| `node scripts/convert-assignment001.mjs <src> <out>` | Convert the Assignment 001 research files |

## Documents

- [docs/INSTALLATION.md](docs/INSTALLATION.md): configuration, Entra ID, Azure hosting
- [ARCHITECTURE.md](ARCHITECTURE.md) · [docs/DATABASE.md](docs/DATABASE.md)
- [CONTENT_SCHEMA.md](CONTENT_SCHEMA.md): import formats (start here if you prepare content)
- [API_DOCUMENTATION.md](API_DOCUMENTATION.md)
- [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md): what is done, unfinished, and known issues

## Content folders

- `content/samples/`: small JSON and CSV templates, clearly marked SAMPLE
- `content/from-assignment001/`: the research knowledge base converted for import. Generic Odoo, **unreviewed, imports as draft**, Odoo 20.0 assumed
