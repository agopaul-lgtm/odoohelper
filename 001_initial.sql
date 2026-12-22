CREATE TABLE departments (
  id serial PRIMARY KEY, code text NOT NULL UNIQUE, name text NOT NULL);

CREATE TABLE employees (
  id serial PRIMARY KEY,
  entra_oid text UNIQUE,
  email text NOT NULL,
  display_name text NOT NULL,
  department_id int REFERENCES departments(id),
  role text NOT NULL DEFAULT 'employee' CHECK (role IN ('employee','trainer','admin')),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz);
CREATE UNIQUE INDEX employees_email_key ON employees (lower(email));

CREATE TABLE web_sessions (
  token_hash text PRIMARY KEY,
  employee_id int NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL);
CREATE TABLE login_states (
  state text PRIMARY KEY, code_verifier text NOT NULL, nonce text NOT NULL, expires_at timestamptz NOT NULL);

CREATE TABLE training_groups (
  id serial PRIMARY KEY, code text NOT NULL UNIQUE, name text NOT NULL, description text NOT NULL DEFAULT '');
CREATE TABLE group_memberships (
  group_id int NOT NULL REFERENCES training_groups(id) ON DELETE CASCADE,
  employee_id int NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  PRIMARY KEY (group_id, employee_id));

CREATE TABLE courses (
  id serial PRIMARY KEY, code text NOT NULL UNIQUE, title text NOT NULL,
  description text NOT NULL DEFAULT '', module text NOT NULL DEFAULT 'General',
  level text NOT NULL DEFAULT 'essential' CHECK (level IN ('essential','optional','advanced')),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE lessons (
  id serial PRIMARY KEY, code text NOT NULL UNIQUE,
  course_id int NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  title text NOT NULL, position int NOT NULL DEFAULT 1, required boolean NOT NULL DEFAULT true,
  walkthrough text NOT NULL DEFAULT '', exercise text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')));
CREATE INDEX ON lessons (course_id, position);

CREATE TABLE resources (
  id serial PRIMARY KEY, code text NOT NULL UNIQUE,
  type text NOT NULL CHECK (type IN ('video','document','link')),
  title text NOT NULL, url text NOT NULL, youtube_id text, duration_seconds int);
CREATE TABLE lesson_resources (
  lesson_id int NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  resource_id int NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
  position int NOT NULL DEFAULT 1, PRIMARY KEY (lesson_id, resource_id));
CREATE TABLE video_timestamps (
  id serial PRIMARY KEY,
  resource_id int NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
  seconds int NOT NULL CHECK (seconds >= 0), label text NOT NULL,
  UNIQUE (resource_id, seconds));

CREATE TABLE assessments (
  id serial PRIMARY KEY, code text NOT NULL UNIQUE,
  course_id int NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  title text NOT NULL,
  passing_percent int NOT NULL DEFAULT 80 CHECK (passing_percent BETWEEN 1 AND 100),
  max_attempts int CHECK (max_attempts > 0),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')));
CREATE TABLE questions (
  id serial PRIMARY KEY, code text NOT NULL UNIQUE,
  assessment_id int NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  prompt text NOT NULL, options jsonb NOT NULL, correct_option text NOT NULL,
  explanation text NOT NULL DEFAULT '', position int NOT NULL DEFAULT 1,
  active boolean NOT NULL DEFAULT true);
CREATE TABLE assessment_attempts (
  id serial PRIMARY KEY,
  assessment_id int NOT NULL REFERENCES assessments(id),
  employee_id int NOT NULL REFERENCES employees(id),
  score_percent int NOT NULL, pass_mark int NOT NULL, passed boolean NOT NULL,
  answers jsonb NOT NULL, submitted_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX ON assessment_attempts (employee_id, assessment_id);

CREATE TABLE lesson_progress (
  employee_id int NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  lesson_id int NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  exercise_notes text NOT NULL DEFAULT '',
  completed_at timestamptz NOT NULL DEFAULT now(),
  verified_by int REFERENCES employees(id), verified_at timestamptz,
  PRIMARY KEY (employee_id, lesson_id));

CREATE TABLE course_assignments (
  id serial PRIMARY KEY,
  course_id int NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  group_id int REFERENCES training_groups(id) ON DELETE CASCADE,
  employee_id int REFERENCES employees(id) ON DELETE CASCADE,
  sequence int NOT NULL DEFAULT 1, due_date date,
  CHECK ((group_id IS NULL) <> (employee_id IS NULL)));
CREATE UNIQUE INDEX ON course_assignments (course_id, group_id) WHERE group_id IS NOT NULL;
CREATE UNIQUE INDEX ON course_assignments (course_id, employee_id) WHERE employee_id IS NOT NULL;

CREATE TABLE training_sessions (
  id serial PRIMARY KEY, title text NOT NULL,
  course_id int REFERENCES courses(id) ON DELETE SET NULL,
  trainer_id int REFERENCES employees(id),
  starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL,
  location text NOT NULL DEFAULT '', meeting_url text NOT NULL DEFAULT '',
  capacity int CHECK (capacity > 0),
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','completed','cancelled')),
  CHECK (ends_at > starts_at));
CREATE TABLE attendance (
  session_id int NOT NULL REFERENCES training_sessions(id) ON DELETE CASCADE,
  employee_id int NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'registered' CHECK (status IN ('registered','attended','absent','excused')),
  recorded_by int REFERENCES employees(id), recorded_at timestamptz,
  PRIMARY KEY (session_id, employee_id));

CREATE TABLE knowledge_articles (
  id serial PRIMARY KEY, code text NOT NULL UNIQUE,
  approved_revision_id int, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE knowledge_revisions (
  id serial PRIMARY KEY,
  article_id int NOT NULL REFERENCES knowledge_articles(id) ON DELETE CASCADE,
  revision_no int NOT NULL,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','in_review','approved','rejected','superseded','retired')),
  kind text NOT NULL DEFAULT 'odoo' CHECK (kind IN ('odoo','troubleshooting','rsl_procedure')),
  module text NOT NULL, title text NOT NULL,
  odoo_version text,
  summary text NOT NULL DEFAULT '',
  prerequisites jsonb NOT NULL DEFAULT '[]', steps jsonb NOT NULL DEFAULT '[]',
  troubleshooting jsonb NOT NULL DEFAULT '[]', keywords jsonb NOT NULL DEFAULT '[]',
  training_groups jsonb NOT NULL DEFAULT '[]', videos jsonb NOT NULL DEFAULT '[]',
  docs jsonb NOT NULL DEFAULT '[]', rsl_notes text NOT NULL DEFAULT '', source text NOT NULL DEFAULT '',
  content_hash text NOT NULL,
  created_by int REFERENCES employees(id), created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by int REFERENCES employees(id), reviewed_at timestamptz, review_comment text,
  search tsvector,
  UNIQUE (article_id, revision_no));
ALTER TABLE knowledge_articles ADD FOREIGN KEY (approved_revision_id) REFERENCES knowledge_revisions(id);

CREATE FUNCTION knowledge_search_refresh() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.search :=
    setweight(to_tsvector('english', NEW.title), 'A') ||
    setweight(jsonb_to_tsvector('english', NEW.keywords, '["string"]'), 'A') ||
    setweight(to_tsvector('english', NEW.module || ' ' || NEW.summary), 'B') ||
    setweight(jsonb_to_tsvector('english', NEW.steps || NEW.troubleshooting, '["string"]'), 'C') ||
    setweight(to_tsvector('english', NEW.rsl_notes), 'C');
  RETURN NEW;
END $$;
CREATE TRIGGER knowledge_search BEFORE INSERT OR UPDATE ON knowledge_revisions
  FOR EACH ROW EXECUTE FUNCTION knowledge_search_refresh();
CREATE INDEX ON knowledge_revisions USING gin (search);

CREATE TABLE support_requests (
  id serial PRIMARY KEY,
  employee_id int NOT NULL REFERENCES employees(id),
  subject text NOT NULL, description text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','resolved')),
  resolution text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE assistant_queries (
  id serial PRIMARY KEY,
  employee_id int NOT NULL REFERENCES employees(id),
  question text NOT NULL, outcome text NOT NULL,
  article_codes jsonb NOT NULL DEFAULT '[]', model text,
  input_tokens int, output_tokens int, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX ON assistant_queries (employee_id, created_at);

CREATE TABLE audit_log (
  id bigserial PRIMARY KEY,
  actor_id int REFERENCES employees(id),
  action text NOT NULL, entity text NOT NULL, entity_id text,
  detail jsonb NOT NULL DEFAULT '{}', at timestamptz NOT NULL DEFAULT now());

-- One row per (employee, assigned published course) with completion status
CREATE VIEW assignment_status AS
WITH assigned AS (
  SELECT e.id AS employee_id, a.course_id, min(a.due_date) AS due_date
  FROM employees e
  JOIN course_assignments a ON a.employee_id = e.id
    OR a.group_id IN (SELECT m.group_id FROM group_memberships m WHERE m.employee_id = e.id)
  JOIN courses c ON c.id = a.course_id AND c.status = 'published'
  WHERE e.active
  GROUP BY e.id, a.course_id
), counts AS (
  SELECT s.*,
    (SELECT count(*) FROM lessons l WHERE l.course_id = s.course_id AND l.required AND l.status = 'published') AS lessons_total,
    (SELECT count(*) FROM lessons l JOIN lesson_progress p ON p.lesson_id = l.id AND p.employee_id = s.employee_id
       WHERE l.course_id = s.course_id AND l.required AND l.status = 'published') AS lessons_done,
    (SELECT count(*) FROM assessments x WHERE x.course_id = s.course_id AND x.status = 'published') AS assessments_total,
    (SELECT count(*) FROM assessments x WHERE x.course_id = s.course_id AND x.status = 'published'
       AND EXISTS (SELECT 1 FROM assessment_attempts t WHERE t.assessment_id = x.id AND t.employee_id = s.employee_id AND t.passed)) AS assessments_passed
  FROM assigned s
)
SELECT *,
  CASE
    WHEN lessons_total + assessments_total > 0 AND lessons_done = lessons_total AND assessments_passed = assessments_total THEN 'completed'
    WHEN due_date < current_date THEN 'overdue'
    WHEN lessons_done + assessments_passed > 0 THEN 'in_progress'
    ELSE 'not_started'
  END AS status
FROM counts;

INSERT INTO training_groups (code, name) VALUES
 ('TG01','General staff'), ('TG02','Sales and CRM'), ('TG03','Purchasing'),
 ('TG04','Warehouse and inventory'), ('TG05','Manufacturing and production'),
 ('TG06','Accounting and finance'), ('TG07','Branch and POS staff'),
 ('TG08','Management'), ('TG09','IT and departmental super users');
