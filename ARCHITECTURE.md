# Architecture

## Stack and why

| Layer | Choice | Reason |
|---|---|---|
| Language | TypeScript throughout | One language for a small IT team |
| API | Node.js 22, Fastify | Small, fast, explicit |
| UI | React, Vite, React Router, plain CSS | Common skills; no UI framework lock-in |
| Database | PostgreSQL 16, SQL migrations, `pg` | Relational reporting and built-in full-text search |
| Sign-in | Microsoft Entra ID (OpenID Connect) | Existing RSL Microsoft 365 accounts |
| AI | Claude API, server side only | Key never reaches the browser |
| Hosting (proposed) | Azure App Service, Azure Database for PostgreSQL, Key Vault | Same tenant and administration as Microsoft 365 |

## Shape

```
Browser (React)  ──HTTPS, session cookie──►  Fastify API ──► PostgreSQL
                                               │  ├──► Entra ID (sign-in)
                                               │  └──► Claude API (assistant)
                                               └─ also serves the built UI
YouTube (nocookie embed) is loaded directly by the browser.
Odoo: no connection of any kind.
```

```
server/src/
  app.ts, config.ts, auth.ts, db.ts, migrate.ts, seed.ts, import-cli.ts
  routes/    learning (employee), knowledge (KB + assistant), content (admin CRUD), admin (people, reports, import)
  services/  retrieval, assistant, articles (revisions), import, reports
server/migrations/   server/test/
web/src/     main.tsx, lib/, pages/, pages/admin/
```

## Security

- Sessions: random token in an httpOnly, SameSite=Lax cookie (Secure on https); only its hash is stored; 10 hour lifetime.
- State-changing requests need a custom header, which cross-site forms cannot send.
- Roles checked on the server for every route. `employee` < `trainer` < `admin`.
- Trainers: content, sessions, attendance, sign-off, support, reports (all employees). Admins also: people, groups, roles, assignments, article approval, import, audit.
- All SQL is parameterised. Table and column names come only from server-side schemas.
- Quiz answers are graded on the server and not sent to the browser beforehand.
- CSV exports neutralise spreadsheet formulas. Content security policy limits frames to YouTube.
- Production start is refused with development sign-in or a non-https base URL.

## Knowledge and approval

Each article has numbered revisions: `draft → in_review → approved` (or `rejected`), then `superseded` or `retired`. Employees, search and the assistant read only the approved revision. Import and editing only ever create drafts.

## Assistant (retrieval-augmented generation)

1. PostgreSQL full-text search over approved articles for the configured `ODOO_VERSION` (or version-independent). At least two query words must match (one for one-word questions).
2. Nothing found: reply "no verified information, contact IT". **No API call.**
3. Otherwise send at most 4 articles (each capped at 6,000 characters) with a fixed instruction to answer only from them, using a JSON schema.
4. The answer is shown only if the model says it answered **and** cites at least one article that was actually retrieved. Video and documentation links come from the database, not from the model.
5. API failure, refusal or unreadable output never produces an answer.

These checks reduce invented answers; they cannot prove every sentence is supported. Review the assistant log.

Cost controls: no call without sources, no chat history, small model by default (`claude-haiku-5-5`, low effort), per-user daily limit, token counts logged.

Keyword search needs no embedding service. If testing shows missed questions, first improve article `keywords`; consider `pgvector` later.

## Environments

`APP_ENV=development | test | production`, each with its own database, Entra app registration and API key. Sample data refuses to load in production.

## Competency definition

A course is complete when all published required lessons are marked complete and all published assessments are passed. Lesson completion is self-declared. Practical exercises can be signed off by a trainer; sign-off is **reported** but not required for completion. Publishing new required content reopens completed courses.
