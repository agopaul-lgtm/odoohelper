import { rows, type Db } from '../db.js';

const base = `FROM assignment_status s JOIN employees e ON e.id = s.employee_id
  JOIN courses c ON c.id = s.course_id LEFT JOIN departments d ON d.id = e.department_id`;

export const reports: Record<string, (db: Db) => Promise<Record<string, unknown>[]>> = {
  competency: (db) => rows(db, `SELECT e.display_name AS employee, e.email, d.name AS department, c.title AS course, s.status,
    s.lessons_done, s.lessons_total, s.assessments_passed, s.assessments_total, s.due_date,
    (SELECT count(*) FROM lesson_progress p JOIN lessons l ON l.id = p.lesson_id
      WHERE p.employee_id = e.id AND l.course_id = c.id AND p.verified_at IS NOT NULL) AS exercises_verified
    ${base} ORDER BY e.display_name, c.title`),
  outstanding: (db) => rows(db, `SELECT e.display_name AS employee, e.email, d.name AS department, c.title AS course, s.status, s.due_date
    ${base} WHERE s.status <> 'completed' ORDER BY (s.status = 'overdue') DESC, s.due_date NULLS LAST, e.display_name`),
  // Readiness = completed assigned courses / all assigned courses
  readiness_department: (db) => rows(db, `SELECT coalesce(d.name, 'No department') AS department, count(DISTINCT e.id) AS employees,
    count(*) AS assigned, count(*) FILTER (WHERE s.status = 'completed') AS completed,
    count(*) FILTER (WHERE s.status = 'overdue') AS overdue,
    round(100.0 * count(*) FILTER (WHERE s.status = 'completed') / count(*))::int AS percent ${base} GROUP BY 1 ORDER BY 1`),
  readiness_group: (db) => rows(db, `SELECT g.name AS training_group, count(DISTINCT m.employee_id) AS members,
    count(s.course_id) AS assigned, count(*) FILTER (WHERE s.status = 'completed') AS completed,
    CASE WHEN count(s.course_id) = 0 THEN NULL ELSE round(100.0 * count(*) FILTER (WHERE s.status = 'completed') / count(s.course_id))::int END AS percent
    FROM training_groups g
    LEFT JOIN group_memberships m ON m.group_id = g.id AND m.employee_id IN (SELECT id FROM employees WHERE active)
    LEFT JOIN course_assignments a ON a.group_id = g.id
    LEFT JOIN assignment_status s ON s.employee_id = m.employee_id AND s.course_id = a.course_id
    GROUP BY g.code, g.name ORDER BY g.code`),
  attendance: (db) => rows(db, `SELECT s.title AS session, s.starts_at, e.display_name AS employee, e.email, a.status
    FROM attendance a JOIN training_sessions s ON s.id = a.session_id JOIN employees e ON e.id = a.employee_id ORDER BY s.starts_at DESC, e.display_name`),
};
