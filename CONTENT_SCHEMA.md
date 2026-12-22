# Content import schema

Six types. Import in this order: **courses → videos → lessons → articles → questions → assignments**.
Templates with every field: `content/samples/<type>.json` and `.csv`.

## Rules
- JSON: `{"items":[...]}` or a bare array. CSV: UTF-8, header row, column names as below.
- `code`: your stable ID, 2-60 characters `A-Z a-z 0-9 . _ -`. Re-importing a code updates that record.
- A row **replaces** the record: an optional field you leave out goes back to its default. Exception: `status` is kept if omitted.
- Each file is all-or-nothing. Any bad row means nothing from that file is saved. Errors give the row number.
- Maximum 5,000 rows and about 5 MB per request.
- Courses and lessons start as `draft`; articles always arrive as a `draft` revision; new assessments start as `draft`.
- **Changes to already published courses, lessons, videos and questions go live immediately.** Only articles have a review step.
- Do not invent RSL procedures. Use `kind: rsl_procedure` only for procedures a department has actually provided.

In CSV, lists use `|` between items and `::` inside an item. Item text therefore cannot contain those separators; use JSON if it must.

## courses
| Field | Required | Notes |
|---|---|---|
| code, title | yes | |
| description | | |
| module | | default `General` |
| level | | `essential` (default), `optional`, `advanced` |
| status | | `draft`, `published`, `archived` |

## videos
| Field | Required | Notes |
|---|---|---|
| code, title | yes | |
| url | yes | YouTube `watch?v=` or `youtu.be` link |
| duration_seconds | | |
| timestamps | | JSON `[{"seconds":90,"label":"..."}]`; CSV `90::Label|200::Label`. Only add verified ones; seconds unique per video |

## lessons
| Field | Required | Notes |
|---|---|---|
| code, course_code, title | yes | |
| position | | default 1 |
| required | | default true |
| walkthrough, exercise | | plain text; line breaks kept |
| video_codes | | JSON array; CSV `VID-1|VID-2` |
| status | | |

## articles
| Field | Required | Notes |
|---|---|---|
| code, module, title | yes | |
| kind | | `odoo` (default), `troubleshooting`, `rsl_procedure` |
| odoo_version | | e.g. `"20.0"`; `null`/omitted = any version. Must equal the server's `ODOO_VERSION` to be used |
| summary | | max 2000 |
| prerequisites, steps, troubleshooting, keywords, training_groups | | string lists. `keywords` strongly affect search |
| videos | | JSON `[{"url","seconds","label"}]`; CSV `url::seconds::label|...` |
| docs | | JSON `[{"url","title"}]`; CSV `url::title|...` |
| rsl_notes | | shown to employees as a warning box and given to the assistant |
| source | | provenance |

Lists: up to 60 items of 2,000 characters.

## questions
| Field | Required | Notes |
|---|---|---|
| code, prompt | yes | |
| course_code, assessment_code, assessment_title | yes | a missing assessment is created (draft, pass mark 80%); existing ones are not altered |
| options | yes | JSON `[{"id":"A","text":"..."}]` (2-6); CSV columns `option_a` … `option_f` |
| correct_option | yes | an option id (CSV: `A`, `B`, …) |
| explanation | | shown after passing |
| position | | default 1 |

## assignments (departmental training)
| Field | Required | Notes |
|---|---|---|
| course_code, group_code | yes | groups `TG01`-`TG09` |
| sequence | | order in the pathway |
| due_date | | `YYYY-MM-DD` |

Individual assignments are made in the administration screen, not by import.

| Code | Group |
|---|---|
| TG01 | General staff |
| TG02 | Sales and CRM |
| TG03 | Purchasing |
| TG04 | Warehouse and inventory |
| TG05 | Manufacturing and production |
| TG06 | Accounting and finance |
| TG07 | Branch and POS staff |
| TG08 | Management |
| TG09 | IT and departmental super users |
