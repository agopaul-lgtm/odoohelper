import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, describe, test } from 'node:test';
import { loadConfig } from '../src/config.js';
import { baseEnv, client, setup } from './helpers.js';

const sample = (f: string) => readFile(new URL(`../../content/samples/${f}`, import.meta.url), 'utf8');
const TYPES = ['courses', 'videos', 'lessons', 'articles', 'questions', 'assignments'];

describe('platform', () => {
  let ctx: Awaited<ReturnType<typeof setup>>;
  let admin: Awaited<ReturnType<typeof client>>, trainer: typeof admin, emp: typeof admin, other: typeof admin, anon: typeof admin;
  const calls: any[] = [];
  let reply: (params: any) => any;

  before(async () => {
    ctx = await setup({ ASSISTANT_DAILY_LIMIT: '3' }, { messages: { create: async (p) => { calls.push(p); return reply(p); } } });
    [admin, trainer, emp, other, anon] = await Promise.all([
      client(ctx.app, 'admin@example.test'), client(ctx.app, 'trainer@example.test'), client(ctx.app, 'emp@example.test'),
      client(ctx.app, 'other@example.test'), client(ctx.app)]);
  });
  after(() => ctx.close());

  test('access control', async () => {
    assert.equal((await anon('GET', '/api/dashboard')).status, 401);
    assert.equal((await emp('GET', '/api/admin/employees')).status, 403);
    assert.equal((await emp('GET', '/api/admin/reports/competency')).status, 403);
    assert.equal((await trainer('POST', '/api/admin/import/courses', { format: 'json', content: '[]' })).status, 403);
    assert.equal((await trainer('POST', '/api/admin/groups', { code: 'X1', name: 'xx' })).status, 403);
    // cross-site style request without the custom header
    const r = await ctx.app.inject({ method: 'POST', url: '/api/auth/dev-login', payload: { email: 'admin@example.test' } });
    assert.equal(r.statusCode, 403);
  });

  test('request limits are counted per user, not per office IP', async () => {
    const remaining = async (c: typeof emp) => Number((await c('GET', '/api/me')).res.headers['x-ratelimit-remaining']);
    const before = await remaining(emp);
    assert.equal(await remaining(emp), before - 1);
    assert.ok((await remaining(trainer)) > before - 1);
  });

  test('production refuses development sign-in', () => {
    assert.throws(() => loadConfig({ ...baseEnv, APP_ENV: 'production', APP_BASE_URL: 'https://x.example' }), /not allowed in production/);
  });

  test('JSON import: dry run writes nothing, commit works, repeat is idempotent', async () => {
    const run = async (type: string, dryRun: boolean) => admin.ok('POST', `/api/admin/import/${type}`, { format: 'json', content: await sample(`${type}.json`), dryRun });
    const dry = await run('courses', true);
    assert.deepEqual([dry.created, dry.committed], [2, false]);
    assert.equal((await ctx.db.query('SELECT count(*) FROM courses')).rows[0].count, 0);
    for (const t of TYPES) {
      const r = await run(t, false);
      assert.deepEqual(r.errors, [], t);
      assert.ok(r.committed && r.created > 0, t);
    }
    for (const t of TYPES) assert.equal((await run(t, false)).created, 0, `${t} repeated`);
    assert.equal((await run('articles', false)).unchanged, 2);
  });

  test('CSV templates import cleanly', async () => {
    for (const t of TYPES) {
      const r = await admin.ok('POST', `/api/admin/import/${t}`, { format: 'csv', content: await sample(`${t}.csv`), dryRun: true });
      assert.deepEqual(r.errors, [], t);
      assert.equal(r.created, 0, t);
      if (t === 'articles') assert.equal(r.unchanged, 2, 'CSV and JSON describe identical articles');
    }
  });

  test('re-import keeps the publication status unless the file sets one', async () => {
    const statusOf = async () => (await ctx.db.query(`SELECT status FROM courses WHERE code = 'SAMPLE-CRM'`)).rows[0].status;
    const content = JSON.stringify([{ code: 'SAMPLE-CRM', title: 'SAMPLE: CRM first steps', module: 'CRM' }]);
    const r = await admin.ok('POST', '/api/admin/import/courses', { format: 'json', content, dryRun: false });
    assert.equal(r.committed, true);
    assert.equal(await statusOf(), 'published');
  });

  test('bad import is all-or-nothing', async () => {
    const content = JSON.stringify([{ code: 'OK-1', title: 'Fine' }, { code: 'bad code', title: 'x' }]);
    const r = await admin.ok('POST', '/api/admin/import/courses', { format: 'json', content, dryRun: false });
    assert.equal(r.committed, false);
    assert.equal(r.errors[0].row, 2);
    assert.equal((await ctx.db.query(`SELECT 1 FROM courses WHERE code = 'OK-1'`)).rowCount, 0);
    assert.equal((await admin('POST', '/api/admin/import/courses', { format: 'json', content: '{', dryRun: true })).status, 400);
  });

  test('imported articles are invisible until reviewed and approved', async () => {
    assert.equal((await emp.ok('GET', '/api/knowledge?q=invoice')).articles.length, 0);
    for (const a of (await admin.ok('GET', '/api/admin/articles')).articles) {
      assert.equal(a.status, 'draft');
      assert.equal((await admin('POST', `/api/admin/revisions/${a.revision_id}/approve`, {})).status, 409);
      await trainer.ok('POST', `/api/admin/revisions/${a.revision_id}/submit`, {});
      assert.equal((await trainer('POST', `/api/admin/revisions/${a.revision_id}/approve`, {})).status, 403);
      await admin.ok('POST', `/api/admin/revisions/${a.revision_id}/approve`, {});
    }
    const found = await emp.ok('GET', '/api/knowledge?q=how do I confirm an invoice');
    assert.equal(found.articles[0].code, 'SAMPLE-KB-ACC-001');
    assert.equal((await emp.ok('GET', `/api/knowledge?q=${encodeURIComponent(`'); DROP TABLE x; -- | & !`)}`)).articles.length, 0);
  });

  test('editing keeps the approved revision live until the new one is approved', async () => {
    const [rev] = (await admin.ok('GET', '/api/admin/articles/SAMPLE-KB-CRM-001')).revisions;
    await trainer.ok('POST', '/api/admin/articles', { ...rev, code: 'SAMPLE-KB-CRM-001', title: 'Changed title', source: 'edit' });
    assert.match((await emp.ok('GET', '/api/knowledge/SAMPLE-KB-CRM-001')).article.title, /^SAMPLE:/);
    const [next, previous] = (await admin.ok('GET', '/api/admin/articles/SAMPLE-KB-CRM-001')).revisions;
    assert.equal(next.revision_no, 2);
    await admin.ok('POST', `/api/admin/revisions/${next.id}/submit`, {});
    await admin.ok('POST', `/api/admin/revisions/${next.id}/approve`, {});
    assert.equal((await emp.ok('GET', '/api/knowledge/SAMPLE-KB-CRM-001')).article.title, 'Changed title');
    assert.equal((await ctx.db.query('SELECT status FROM knowledge_revisions WHERE id=$1', [previous.id])).rows[0].status, 'superseded');
  });

  test('learning flow: groups, lessons, grading, competency, sign-off', async () => {
    for (const a of (await admin.ok('GET', '/api/admin/assessments')).items) await trainer.ok('PATCH', `/api/admin/assessments/${a.id}`, { status: 'published' });
    const empId = (await emp.ok('GET', '/api/me')).user.id;
    const groups = (await admin.ok('GET', '/api/admin/groups')).items;
    const ids = groups.filter((g: any) => ['TG02', 'TG06'].includes(g.code)).map((g: any) => g.id);
    await admin.ok('PUT', `/api/admin/employees/${empId}/groups`, { group_ids: ids });
    assert.equal((await emp.ok('GET', '/api/me')).groups.length, 2, 'multiple groups');
    let dash = await emp.ok('GET', '/api/dashboard');
    assert.equal(dash.courses.length, 2);
    assert.equal((await emp.ok('GET', '/api/pathways')).pathways.length, 2);

    const course = dash.courses.find((c: any) => c.code === 'SAMPLE-CRM');
    const detail = await emp.ok('GET', `/api/courses/${course.course_id}`);
    const lesson = await emp.ok('GET', `/api/lessons/${detail.lessons[0].id}`);
    assert.equal(lesson.resources[0].youtube_id, 'RpPKOl85kuc');
    assert.equal(lesson.resources[0].timestamps.length, 3);
    await emp.ok('POST', `/api/lessons/${detail.lessons[0].id}/complete`, { exercise_notes: 'done' });

    const aid = detail.assessments[0].id;
    const quiz = await emp.ok('GET', `/api/assessments/${aid}`);
    assert.ok(!JSON.stringify(quiz).includes('correct_option'), 'answers not sent to the browser');
    const [q1, q2] = quiz.questions;
    const fail = await emp.ok('POST', `/api/assessments/${aid}/attempts`, { answers: { [q1.id]: 'A', [q2.id]: 'A' } });
    assert.deepEqual([fail.passed, fail.score_percent], [false, 50]);
    assert.equal(fail.feedback[0].explanation, undefined);
    assert.equal((await emp('POST', `/api/assessments/${aid}/attempts`, { answers: { [q1.id]: 'A' } })).status, 400);
    const pass = await emp.ok('POST', `/api/assessments/${aid}/attempts`, { answers: { [q1.id]: 'A', [q2.id]: 'B' } });
    assert.equal(pass.passed, true);
    dash = await emp.ok('GET', '/api/dashboard');
    assert.equal(dash.courses.find((c: any) => c.code === 'SAMPLE-CRM').status, 'completed');

    // attempt limit
    await trainer.ok('PATCH', `/api/admin/assessments/${aid}`, { max_attempts: 2 });
    assert.equal((await emp('POST', `/api/assessments/${aid}/attempts`, { answers: { [q1.id]: 'A', [q2.id]: 'B' } })).status, 409);

    const pending = (await trainer.ok('GET', '/api/admin/exercises')).items;
    await trainer.ok('POST', '/api/admin/exercises/verify', { employee_id: empId, lesson_id: pending[0].lesson_id });
    const competency = (await trainer.ok('GET', '/api/admin/reports/competency')).items;
    assert.equal(competency.find((r: any) => r.course.includes('CRM') && r.email === 'emp@example.test').exercises_verified, 1);
  });

  test('reports and CSV export', async () => {
    for (const name of ['outstanding', 'readiness_department', 'readiness_group', 'attendance', 'competency'])
      assert.ok(Array.isArray((await trainer.ok('GET', `/api/admin/reports/${name}`)).items), name);
    await ctx.db.query(`UPDATE employees SET display_name = '=HYPERLINK("x")' WHERE email = 'emp@example.test'`);
    const csv = await trainer.ok('GET', '/api/admin/reports/competency?format=csv');
    assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`), 'formula injection neutralised');
    assert.equal((await trainer('GET', '/api/admin/reports/__proto__')).status, 404);
  });

  test('sessions: scheduling, capacity, registration, attendance', async () => {
    const starts = new Date(Date.now() + 86_400_000), ends = new Date(starts.getTime() + 3_600_000);
    const s = (await trainer.ok('POST', '/api/admin/sessions', { title: 'Intro', starts_at: starts.toISOString(), ends_at: ends.toISOString(), capacity: 1 })).item;
    await emp.ok('POST', `/api/sessions/${s.id}/register`);
    assert.equal((await other('POST', `/api/sessions/${s.id}/register`)).status, 409);
    const cal = await emp.ok('GET', `/api/calendar?from=${new Date().toISOString()}&to=${new Date(Date.now() + 7 * 86_400_000).toISOString()}`);
    assert.equal(cal.sessions[0].my_status, 'registered');
    const empId = (await emp.ok('GET', '/api/me')).user.id;
    await trainer.ok('PUT', `/api/admin/sessions/${s.id}/attendance`, { records: [{ employee_id: empId, status: 'attended' }] });
    assert.equal((await trainer.ok('GET', `/api/admin/sessions/${s.id}/attendance`)).items[0].status, 'attended');
    assert.equal((await trainer('POST', '/api/admin/sessions', { title: 'Bad', starts_at: ends.toISOString(), ends_at: starts.toISOString() })).status, 400);
  });

  test('content editing validates answers and links', async () => {
    const q = (await admin.ok('GET', '/api/admin/questions')).items[0];
    assert.equal((await trainer('PATCH', `/api/admin/questions/${q.id}`, { correct_option: 'Z' })).status, 400);
    assert.equal((await trainer('POST', '/api/admin/resources', { code: 'BAD', type: 'link', title: 'bad', url: 'javascript:alert(1)' })).status, 400);
    const patched = (await trainer.ok('PATCH', `/api/admin/questions/${q.id}`, { explanation: 'new' })).item;
    assert.equal(patched.position, q.position);
  });

  test('assistant: grounded answer, refusals, limits', async () => {
    const ask = (question: string) => emp('POST', '/api/assistant/ask', { question });
    // nothing relevant: the API is not called
    let r = await ask('What is the cafeteria menu on Friday?');
    assert.equal(r.body.status, 'no_verified_answer');
    assert.equal(calls.length, 0);

    reply = () => ({ stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify({ answered: true, answer: 'Click Confirm.', cited_article_codes: ['SAMPLE-KB-ACC-001', 'MADE-UP'] }) }], usage: { input_tokens: 500, output_tokens: 40 } });
    r = await ask('How do I confirm a customer invoice?');
    assert.equal(r.body.status, 'answered');
    assert.deepEqual(r.body.sources.map((s: any) => s.code), ['SAMPLE-KB-ACC-001']);
    assert.ok(r.body.sources[0].videos.length && r.body.sources[0].docs.length);
    assert.equal(calls[0].model, 'claude-haiku-5-5');
    assert.ok(calls[0].messages[0].content.includes('SAMPLE-KB-ACC-001'));

    // an answer with no valid citation is withheld
    reply = () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ answered: true, answer: 'Trust me.', cited_article_codes: ['MADE-UP'] }) }] , usage: { input_tokens: 1, output_tokens: 1 } });
    r = await ask('How do I confirm a customer invoice?');
    assert.equal(r.body.status, 'no_verified_answer');
    assert.ok(!r.text.includes('Trust me'));

    reply = () => { throw new Error('boom'); };
    assert.equal((await ask('How do I confirm a customer invoice?')).status, 502);
    reply = () => ({ stop_reason: 'refusal', content: [], usage: { input_tokens: 1, output_tokens: 0 } });
    assert.equal((await ask('How do I confirm a customer invoice?')).body.status, 'no_verified_answer');
    assert.equal((await ask('How do I confirm a customer invoice?')).status, 429);
  });

  test('assistant without an API key says so and returns search results only', async () => {
    const { buildApp } = await import('../src/app.js');
    const app = await buildApp(ctx.db, loadConfig({ ...baseEnv }));
    const c = await client(app, 'emp@example.test');
    const r = await c.ok('POST', '/api/assistant/ask', { question: 'How do I confirm a customer invoice?' });
    assert.equal(r.status, 'not_configured');
    assert.ok(r.sources.length);
    await app.close();
  });

  test('support requests, deactivation and audit trail', async () => {
    const s = await emp.ok('POST', '/api/support', { subject: 'Cannot post', description: 'Button missing' });
    await trainer.ok('PATCH', `/api/admin/support/${s.id}`, { status: 'resolved', resolution: 'Access fixed' });
    assert.equal((await emp.ok('GET', '/api/support')).requests[0].status, 'resolved');
    assert.equal((await other.ok('GET', '/api/support')).requests.length, 0);
    const otherId = (await other.ok('GET', '/api/me')).user.id;
    await admin.ok('PATCH', `/api/admin/employees/${otherId}`, { active: false });
    assert.equal((await other('GET', '/api/me')).status, 401);
    const actions = (await admin.ok('GET', '/api/admin/audit')).items.map((a: any) => a.action);
    for (const a of ['import', 'approve', 'export', 'verify_exercise', 'record_attendance']) assert.ok(actions.includes(a), a);
  });
});
