# API

Base path `/api`. JSON in and out. Authentication is the `academy_session` cookie.
Every `POST`, `PUT`, `PATCH`, `DELETE` must send header `X-Requested-With: academy`.
Errors: `{"error": "...", "details": [{"field","message"}]}` with 400, 401, 403, 404, 409, 429, 502 or 500.
Limits: 600 requests/minute per user; assistant 10/minute plus a daily limit.

Role column: E = any signed-in user, T = trainer or admin, A = admin.

## Sign-in
| Method and path | Role | Notes |
|---|---|---|
| GET `/health` | none | |
| GET `/auth/config` | none | mode, and sample users in dev mode |
| GET `/auth/login`, `/auth/callback` | none | Entra flow |
| POST `/auth/dev-login` `{email}` | none | dev mode only |
| POST `/auth/logout` | any | |
| GET `/me` | E | user and groups |

## Employee
| Method and path | Role | Notes |
|---|---|---|
| GET `/dashboard` | E | assigned courses, sessions, attempts |
| GET `/pathways` | E | courses per group |
| GET `/courses`, `/courses/:id` | E | published only |
| GET `/lessons/:id` | E | with videos and timestamps |
| POST `/lessons/:id/complete` `{exercise_notes}` | E | |
| GET `/assessments/:id` | E | no answers included |
| POST `/assessments/:id/attempts` `{answers:{questionId:optionId}}` | E | returns score, pass, feedback |
| GET `/calendar?from=ISO&to=ISO` | E | |
| POST / DELETE `/sessions/:id/register` | E | |
| GET / POST `/support` `{subject,description}` | E | own requests |
| GET `/knowledge?q=&module=&kind=` | E | approved only |
| GET `/knowledge/:code` | E | |
| POST `/assistant/ask` `{question}` | E | see below |

`/assistant/ask` returns `{status, message, sources:[{code,title,module,kind,odoo_version,docs,videos}]}` with status
`answered`, `no_verified_answer`, or `not_configured` (no API key; sources are search results, not an AI answer).

## Administration (all under `/admin`)
| Method and path | Role |
|---|---|
| GET, POST, PATCH `/:id` on `courses`, `lessons`, `resources`, `assessments`, `questions` | T |
| GET `departments`, `groups`, `assignments` | T |
| POST, PATCH, DELETE `departments`, `groups`, `assignments` | A |
| GET, POST, PATCH `sessions` | T |
| GET, PUT `lessons/:id/resources` `{resource_ids}` | T |
| GET, PUT `resources/:id/timestamps` `{timestamps}` | T |
| GET `employees` | T |
| POST `employees`; PATCH `employees/:id`; PUT `employees/:id/groups` `{group_ids}` | A |
| GET, PUT `sessions/:id/attendance` `{records:[{employee_id,status}]}` | T |
| GET `exercises`; POST `exercises/verify` `{employee_id,lesson_id}` | T |
| GET `articles`, `articles/:code`; POST `articles` (saves a draft) | T |
| POST `revisions/:id/submit` | T |
| POST `revisions/:id/approve`, `/reject`, `/retire` `{comment}` | A |
| GET `reports/:name?format=json\|csv` | T |
| POST `import/:type` `{format:"json"\|"csv", content, dryRun}` | A |
| GET `support`; PATCH `support/:id` `{status,resolution}` | T |
| GET `assistant-log`, `audit` | A |

Reports: `competency`, `outstanding`, `readiness_department`, `readiness_group`, `attendance`.
Import response: `{type,dryRun,committed,rows,created,updated,unchanged,errors:[{row,message}]}`.
