# Implementation status (v0.1, 22 December 2026)

## Built and tested here
- Employee portal, knowledge base with approval and revisions, administration screens, reports with CSV export
- Database migration on PostgreSQL 16
- JSON and CSV import (samples and the converted Assignment 001 content)
- 20 automated API tests, including role checks, grading, import, approval and assistant refusal cases
- Browser walkthrough at desktop and phone widths

## Built, not tested against the real service
| Item | Tested with | Still needed |
|---|---|---|
| Entra ID sign-in | a local stand-in identity provider | app registration and a real sign-in (RSL authorisation) |
| Claude assistant | a stub client; request fields checked against Anthropic docs | real key, answer-quality and cost testing |
| YouTube playback and timestamp jumps | embed address checked; player blocked in the build sandbox | click through in a normal browser |
| Dockerfile, docker-compose | not built or run | build and run |
| Azure deployment | none | provision a test environment |

## Unfinished (suggested order)
1. Confirm Odoo version and edition; review the converted content; department sign-off for accounting, tax and approval items
2. RSL procedures (none exist in the system yet)
3. Email or Teams reminders for assignments, due dates and sessions; calendar invitations or .ics
4. Bulk publish and bulk review; bulk employee import or Entra group sync (memberships are manual, one person at a time)
5. Option to require trainer sign-off for competency
6. Rich text, images and file attachments in lessons and articles (plain text only today)
7. Paging for large lists; better editors than JSON for articles
8. UI tests in the repository, CI pipeline, accessibility review, penetration test
9. Data retention for assistant questions, audit and support records; backup and restore drill

## Known issues and limitations
- Only articles are reviewed before going live; edits to published courses, lessons and questions apply at once.
- Trainers see all employees' records; there is no per-department restriction, and managers have no own view.
- Assignments have no "optional" flag. The converted content assigns some courses to Management that the research marked optional for them.
- Removing someone from a group hides that training from their status; attempts and progress are kept.
- Editing a question does not regrade past attempts.
- Knowledge search is English keyword search; differently worded questions can be missed.
- The assistant's citation check does not verify each sentence.
- The assistant daily limit can be slightly exceeded by simultaneous requests.
- Request limits are in memory, so run one instance.
- Sessions last 10 hours; disabling a Microsoft account does not end an existing session (deactivate the employee here too).
- Converted content: 6 assessment questions need RSL confirmation (listed in `content/from-assignment001/`); nothing was tried in an Odoo database; videos were not watched.

## Questions for RSL
1. Which Odoo version and hosting (Online, Odoo.sh, own server)?
2. Is Azure approved for hosting, and who creates the Entra app registration?
3. May questions and article text be sent to the Anthropic API?
4. Who approves articles for each department?
5. Should practical sign-off be mandatory?

## Notes for the next contributor (ChatGPT)
Read CONTENT_SCHEMA.md and ARCHITECTURE.md. Run `npm test` before and after changes. Add schema changes as `server/migrations/002_*.sql`. Keep quiz answers server-side and the assistant limited to approved articles.
