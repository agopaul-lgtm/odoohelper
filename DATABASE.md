# Database schema

Source of truth: `server/migrations/001_initial.sql`. Add changes as new numbered files; never edit an applied one. `schema_migrations` records what ran.

The view `assignment_status` calculates per employee and assigned published course: lessons and assessments done, due date, and `not_started | in_progress | overdue | completed`.

## departments
Departments

Columns: id, code, name

## employees
Employees and role

Columns: id, entra_oid, email, display_name, department_id, role, active, created_at, last_login_at
References: department_id → departments

## web_sessions
Signed-in sessions (hashed token)

Columns: token_hash, employee_id, expires_at
References: employee_id → employees

## login_states
Short-lived Entra sign-in state

Columns: state, code_verifier, nonce, expires_at

## training_groups
Training groups (TG01-TG09 seeded)

Columns: id, code, name, description

## group_memberships
Many-to-many employee/group

Columns: group_id, employee_id
References: group_id → training_groups; employee_id → employees

## courses
Courses

Columns: id, code, title, description, module, level, status, updated_at

## lessons
Lessons: walkthrough and exercise

Columns: id, code, course_id, title, position, required, walkthrough, exercise, status
References: course_id → courses

## resources
Videos, documents, links

Columns: id, code, type, title, url, youtube_id, duration_seconds

## lesson_resources
Resources on a lesson

Columns: lesson_id, resource_id, position
References: lesson_id → lessons; resource_id → resources

## video_timestamps
Video timestamps

Columns: id, resource_id, seconds, label
References: resource_id → resources

## assessments
Assessments and passing grade

Columns: id, code, course_id, title, passing_percent, max_attempts, status
References: course_id → courses

## questions
Questions, options, correct answer

Columns: id, code, assessment_id, prompt, options, correct_option, explanation, position, active
References: assessment_id → assessments

## assessment_attempts
Attempts and scores (history kept)

Columns: id, assessment_id, employee_id, score_percent, pass_mark, passed, answers, submitted_at
References: assessment_id → assessments; employee_id → employees

## lesson_progress
Training progress and practical sign-off

Columns: employee_id, lesson_id, exercise_notes, completed_at, verified_by, verified_at
References: employee_id → employees; lesson_id → lessons; verified_by → employees

## course_assignments
Course to group or individual, with due date

Columns: id, course_id, group_id, employee_id, sequence, due_date
References: course_id → courses; group_id → training_groups; employee_id → employees

## training_sessions
Instructor-led sessions

Columns: id, title, course_id, trainer_id, starts_at, ends_at, location, meeting_url, capacity, status
References: course_id → courses; trainer_id → employees

## attendance
Registration and attendance

Columns: session_id, employee_id, status, recorded_by, recorded_at
References: session_id → training_sessions; employee_id → employees; recorded_by → employees

## knowledge_articles
Article identity and live revision

Columns: id, code, approved_revision_id, created_at

## knowledge_revisions
Content, approval and revision history

Columns: id, article_id, revision_no, status, kind, module, title, odoo_version, summary, prerequisites, steps, troubleshooting, keywords, training_groups, videos, docs, rsl_notes, source, content_hash, created_by, created_at, reviewed_by, reviewed_at, review_comment, search
References: article_id → knowledge_articles; created_by → employees; reviewed_by → employees

## support_requests
Requests to IT

Columns: id, employee_id, subject, description, status, resolution, created_at, updated_at
References: employee_id → employees

## assistant_queries
Assistant questions, outcome, tokens

Columns: id, employee_id, question, outcome, article_codes, model, input_tokens, output_tokens, created_at
References: employee_id → employees

## audit_log
Audit records

Columns: id, actor_id, action, entity, entity_id, detail, at
References: actor_id → employees
