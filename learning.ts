import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireRole } from '../auth.js';
import { one, rows, tx, type Db } from '../db.js';
import { HttpError, idParam, notFound, parse } from '../lib/http.js';

export async function learningRoutes(app: FastifyInstance, db: Db) {
  const signedIn = { preHandler: requireRole('employee') };

  const assigned = (employeeId: number) => rows(db,
    `SELECT s.*, c.title, c.code, c.module, c.level FROM assignment_status s JOIN courses c ON c.id = s.course_id
     WHERE s.employee_id = $1 ORDER BY s.due_date NULLS LAST, c.title`, [employeeId]);

  app.get('/api/dashboard', signedIn, async (req) => ({
    courses: await assigned(req.user!.id),
    upcoming: await rows(db, `SELECT s.id, s.title, s.starts_at, s.ends_at, s.location, a.status AS my_status
      FROM training_sessions s JOIN attendance a ON a.session_id = s.id AND a.employee_id = $1
      WHERE s.status = 'scheduled' AND s.ends_at > now() ORDER BY s.starts_at LIMIT 5`, [req.user!.id]),
    attempts: await rows(db, `SELECT a.title, t.score_percent, t.passed, t.submitted_at FROM assessment_attempts t
      JOIN assessments a ON a.id = t.assessment_id WHERE t.employee_id = $1 ORDER BY t.submitted_at DESC LIMIT 5`, [req.user!.id]),
  }));

  app.get('/api/pathways', signedIn, async (req) => {
    const list = await rows(db, `SELECT g.id AS group_id, g.code AS group_code, g.name AS group_name, a.sequence,
        c.id AS course_id, c.title, c.level, c.module, s.status, s.lessons_done, s.lessons_total
      FROM group_memberships m JOIN training_groups g ON g.id = m.group_id
      JOIN course_assignments a ON a.group_id = g.id JOIN courses c ON c.id = a.course_id AND c.status = 'published'
      LEFT JOIN assignment_status s ON s.course_id = c.id AND s.employee_id = m.employee_id
      WHERE m.employee_id = $1 ORDER BY g.code, a.sequence, c.title`, [req.user!.id]);
    return { pathways: list };
  });

  app.get('/api/courses', signedIn, async () => ({
    courses: await rows(db, `SELECT id, code, title, description, module, level FROM courses WHERE status = 'published' ORDER BY module, title`),
  }));

  app.get('/api/courses/:id', signedIn, async (req) => {
    const id = idParam(req);
    const course = await one(db, `SELECT * FROM courses WHERE id = $1 AND status = 'published'`, [id]);
    if (!course) throw notFound('Course');
    return {
      course,
      lessons: await rows(db, `SELECT l.id, l.title, l.position, l.required, p.completed_at, p.verified_at FROM lessons l
        LEFT JOIN lesson_progress p ON p.lesson_id = l.id AND p.employee_id = $2
        WHERE l.course_id = $1 AND l.status = 'published' ORDER BY l.position, l.id`, [id, req.user!.id]),
      assessments: await rows(db, `SELECT a.id, a.title, a.passing_percent, a.max_attempts,
          (SELECT max(score_percent) FROM assessment_attempts t WHERE t.assessment_id = a.id AND t.employee_id = $2) AS best,
          EXISTS (SELECT 1 FROM assessment_attempts t WHERE t.assessment_id = a.id AND t.employee_id = $2 AND t.passed) AS passed
        FROM assessments a WHERE a.course_id = $1 AND a.status = 'published' ORDER BY a.id`, [id, req.user!.id]),
    };
  });

  app.get('/api/lessons/:id', signedIn, async (req) => {
    const id = idParam(req);
    const lesson = await one(db, `SELECT l.*, c.title AS course_title FROM lessons l JOIN courses c ON c.id = l.course_id
      WHERE l.id = $1 AND l.status = 'published' AND c.status = 'published'`, [id]);
    if (!lesson) throw notFound('Lesson');
    return {
      lesson,
      resources: await rows(db, `SELECT r.id, r.type, r.title, r.url, r.youtube_id,
          coalesce((SELECT json_agg(json_build_object('seconds', t.seconds, 'label', t.label) ORDER BY t.seconds)
                    FROM video_timestamps t WHERE t.resource_id = r.id), '[]') AS timestamps
        FROM lesson_resources lr JOIN resources r ON r.id = lr.resource_id WHERE lr.lesson_id = $1 ORDER BY lr.position, r.id`, [id]),
      progress: (await one(db, 'SELECT * FROM lesson_progress WHERE lesson_id = $1 AND employee_id = $2', [id, req.user!.id])) ?? null,
    };
  });

  app.post('/api/lessons/:id/complete', signedIn, async (req) => {
    const id = idParam(req);
    const { exercise_notes } = parse(z.object({ exercise_notes: z.string().max(4000).default('') }), req.body);
    if (!await one(db, `SELECT 1 FROM lessons l JOIN courses c ON c.id = l.course_id
      WHERE l.id = $1 AND l.status = 'published' AND c.status = 'published'`, [id])) throw notFound('Lesson');
    await db.query(`INSERT INTO lesson_progress (employee_id, lesson_id, exercise_notes) VALUES ($1,$2,$3)
      ON CONFLICT (employee_id, lesson_id) DO UPDATE SET exercise_notes = EXCLUDED.exercise_notes,
        verified_by = CASE WHEN lesson_progress.exercise_notes = EXCLUDED.exercise_notes THEN lesson_progress.verified_by END,
        verified_at = CASE WHEN lesson_progress.exercise_notes = EXCLUDED.exercise_notes THEN lesson_progress.verified_at END`, [req.user!.id, id, exercise_notes]);
    return { ok: true };
  });

  const publishedAssessment = (id: number) => one(db, `SELECT a.id, a.title, a.passing_percent, a.max_attempts, a.course_id
    FROM assessments a JOIN courses c ON c.id = a.course_id WHERE a.id = $1 AND a.status = 'published' AND c.status = 'published'`, [id]);

  app.get('/api/assessments/:id', signedIn, async (req) => {
    const id = idParam(req);
    const assessment = await publishedAssessment(id);
    if (!assessment) throw notFound('Assessment');
    return {
      assessment,
      // never include correct_option or explanation before submission
      questions: await rows(db, 'SELECT id, prompt, options FROM questions WHERE assessment_id = $1 AND active ORDER BY position, id', [id]),
      attempts_used: (await one(db, 'SELECT count(*) AS n FROM assessment_attempts WHERE assessment_id = $1 AND employee_id = $2', [id, req.user!.id]))!.n,
    };
  });

  app.post('/api/assessments/:id/attempts', signedIn, async (req) => {
    const id = idParam(req);
    const { answers } = parse(z.object({ answers: z.record(z.string(), z.string()) }), req.body);
    const a = await publishedAssessment(id);
    if (!a) throw notFound('Assessment');
    return tx(db, async (c) => {
      // serialise attempts per employee so the attempt limit cannot be raced
      await c.query('SELECT pg_advisory_xact_lock($1, $2)', [id, req.user!.id]);
      const used = (await one(c, 'SELECT count(*) AS n FROM assessment_attempts WHERE assessment_id = $1 AND employee_id = $2', [id, req.user!.id]))!.n;
      if (a.max_attempts && used >= a.max_attempts) throw new HttpError(409, 'No attempts remaining. Ask your trainer.');
      const qs = await rows(c, 'SELECT id, correct_option, explanation FROM questions WHERE assessment_id = $1 AND active ORDER BY position, id', [id]);
      if (!qs.length) throw new HttpError(409, 'This assessment has no questions yet');
      if (qs.some((q) => !answers[q.id])) throw new HttpError(400, 'Answer every question before submitting');
      const correct = qs.filter((q) => answers[q.id] === q.correct_option).length;
      const score = Math.floor((correct * 100) / qs.length);
      const passed = score >= a.passing_percent;
      await c.query(`INSERT INTO assessment_attempts (assessment_id, employee_id, score_percent, pass_mark, passed, answers)
        VALUES ($1,$2,$3,$4,$5,$6)`, [id, req.user!.id, score, a.passing_percent, passed, JSON.stringify(answers)]);
      return {
        score_percent: score, passed, pass_mark: a.passing_percent,
        // reveal answers only once passed, so a retake still tests understanding
        feedback: qs.map((q) => ({ question_id: q.id, correct: answers[q.id] === q.correct_option, ...(passed ? { explanation: q.explanation } : {}) })),
      };
    });
  });

  app.get('/api/calendar', signedIn, async (req) => {
    const { from, to } = parse(z.object({ from: z.iso.datetime({ offset: true }), to: z.iso.datetime({ offset: true }) }), req.query);
    return { sessions: await rows(db, `SELECT s.id, s.title, s.starts_at, s.ends_at, s.location, s.meeting_url, s.capacity, s.status,
        e.display_name AS trainer, a.status AS my_status,
        (SELECT count(*) FROM attendance x WHERE x.session_id = s.id) AS registered
      FROM training_sessions s LEFT JOIN employees e ON e.id = s.trainer_id
      LEFT JOIN attendance a ON a.session_id = s.id AND a.employee_id = $3
      WHERE s.starts_at >= $1 AND s.starts_at < $2 ORDER BY s.starts_at`, [from, to, req.user!.id]) };
  });

  app.post('/api/sessions/:id/register', signedIn, async (req) => {
    const id = idParam(req);
    await tx(db, async (c) => {
      const s = await one(c, `SELECT capacity FROM training_sessions WHERE id = $1 AND status = 'scheduled' AND starts_at > now() FOR UPDATE`, [id]);
      if (!s) throw new HttpError(409, 'Registration is closed for this session');
      const n = (await one(c, 'SELECT count(*) AS n FROM attendance WHERE session_id = $1 AND employee_id <> $2', [id, req.user!.id]))!.n;
      if (s.capacity && n >= s.capacity) throw new HttpError(409, 'Session is full');
      await c.query('INSERT INTO attendance (session_id, employee_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [id, req.user!.id]);
    });
    return { ok: true };
  });

  app.delete('/api/sessions/:id/register', signedIn, async (req) => {
    await db.query(`DELETE FROM attendance WHERE session_id = $1 AND employee_id = $2 AND status = 'registered'`, [idParam(req), req.user!.id]);
    return { ok: true };
  });

  app.get('/api/support', signedIn, async (req) => ({
    requests: await rows(db, 'SELECT * FROM support_requests WHERE employee_id = $1 ORDER BY created_at DESC', [req.user!.id]),
  }));
  app.post('/api/support', signedIn, async (req) => {
    const b = parse(z.object({ subject: z.string().trim().min(3).max(200), description: z.string().trim().min(5).max(4000) }), req.body);
    return one(db, 'INSERT INTO support_requests (employee_id, subject, description) VALUES ($1,$2,$3) RETURNING id', [req.user!.id, b.subject, b.description]);
  });
}
