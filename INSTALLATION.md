# Installation and configuration

## Environment variables
See `.env.example`. Never commit `.env`. In Azure, store secrets in Key Vault and reference them from App Service settings.

| Variable | Notes |
|---|---|
| `APP_ENV` | `production` enforces Entra sign-in and https |
| `APP_BASE_URL` | Public address; used for the sign-in redirect |
| `DATABASE_URL` | For Azure add `?sslmode=require` |
| `AUTH_MODE` | `entra` or `dev` |
| `ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET` | From the app registration |
| `ENTRA_ROLE_SYNC` | `true`: Entra app roles decide the role at each sign-in |
| `BOOTSTRAP_ADMIN_EMAILS` | First administrator(s); clear after setup |
| `ANTHROPIC_API_KEY` | Empty = assistant off (search results only) |
| `ASSISTANT_MODEL`, `ASSISTANT_EFFORT`, `ASSISTANT_DAILY_LIMIT` | Cost and quality. Test before changing model |
| `ODOO_VERSION` | Must match the version on articles |

## Microsoft Entra ID (needs RSL authorisation before doing this)

1. Entra admin centre → App registrations → New. Single tenant.
2. Redirect URI (Web): `https://<your-host>/api/auth/callback`.
3. Create a client secret; record its expiry date.
4. Token configuration: add the optional `email` claim to the ID token.
5. App roles (for users/groups): values `Academy.Admin` and `Academy.Trainer`.
6. Enterprise application → Properties → **Assignment required = Yes**, then assign the staff group and the role holders. This keeps guests and unintended accounts out.
7. Only `openid profile email` is requested. No Microsoft Graph permissions.

An employee record created in advance is linked at first sign-in by sign-in name (UPN), falling back to email.

## Azure (proposed)

1. Azure Database for PostgreSQL Flexible Server 16, private access, automated backups.
2. App Service (Linux), either the container built from `Dockerfile`, or Node 22 running `npm ci && npm run build`, start command `node dist/migrate.js && node dist/index.js`.
3. HTTPS only; health check path `/api/health`.
4. Run a single instance (request limits are held in memory).
5. Outbound access to `login.microsoftonline.com` and `api.anthropic.com`.
6. Separate test and production resources.

## First production setup
1. Deploy; migrations run at start and create the nine training groups.
2. Set `BOOTSTRAP_ADMIN_EMAILS`, sign in, then remove it (keep your Entra Admin role assignment).
3. Add departments, import content, review and approve articles, publish courses and assessments, assign groups.

Do **not** run `npm run seed` in production.

## Before enabling the assistant
Get approval for sending employee questions and article text to the Anthropic API, create a dedicated key with a spend limit, and test with real questions. The question log is visible to administrators; set a retention period.
