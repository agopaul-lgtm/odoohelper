import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, useApi } from '../lib/api';
import { Badge, fmtDate, fmtTime, Load, Table, useAction, Video } from '../lib/ui';
import type { Me } from '../main';

export function Dashboard({ me }: { me: Me }) {
  const dash = useApi('/dashboard');
  const paths = useApi('/pathways');
  return (
    <>
      <h1>Welcome, {me.user.display_name}</h1>
      <p className="muted">{me.groups.length ? `Your training groups: ${me.groups.map((g) => g.name).join(', ')}` : 'You are not in a training group yet. Ask your administrator.'}</p>
      <Load q={dash}>{(d: any) => {
        const done = d.courses.filter((c: any) => c.status === 'completed').length;
        return <>
          <div className="stats">
            <div className="card"><b>{done}/{d.courses.length}</b>courses completed</div>
            <div className="card"><b>{d.courses.filter((c: any) => c.status === 'overdue').length}</b>overdue</div>
            <div className="card"><b>{d.upcoming.length}</b>upcoming sessions</div>
          </div>
          <section className="card"><h2>Assigned training</h2>
            <Table head={['Course', 'Progress', 'Due', 'Status']} empty="No courses assigned yet." rows={d.courses.map((c: any) => [
              <Link to={`/courses/${c.course_id}`}>{c.title}</Link>,
              <><progress max={c.lessons_total + c.assessments_total || 1} value={c.lessons_done + c.assessments_passed} /> {c.lessons_done}/{c.lessons_total} lessons, {c.assessments_passed}/{c.assessments_total} tests</>,
              fmtDate(c.due_date), <Badge value={c.status} />])} />
          </section>
          {d.upcoming.length > 0 && <section className="card"><h2>Your sessions</h2>
            <ul>{d.upcoming.map((s: any) => <li key={s.id}>{fmtTime(s.starts_at)}: {s.title}{s.location && `, ${s.location}`}</li>)}</ul></section>}
        </>;
      }}</Load>
      <Load q={paths}>{(d: any) => <>{[...new Set<string>(d.pathways.map((p: any) => p.group_name))].map((g) => (
        <section className="card" key={g}><h2>Pathway: {g}</h2>
          <ol>{d.pathways.filter((p: any) => p.group_name === g).map((p: any) => (
            <li key={p.course_id}><Link to={`/courses/${p.course_id}`}>{p.title}</Link> <Badge value={p.status ?? 'not_started'} /></li>))}</ol>
        </section>))}</>}</Load>
    </>
  );
}

export function Courses() {
  const q = useApi('/courses');
  return <><h1>Courses</h1><Load q={q}>{(d: any) => d.courses.length ? <div className="grid">{d.courses.map((c: any) => (
    <Link className="card tile" key={c.id} to={`/courses/${c.id}`}><small>{c.module} · {c.level}</small><h2>{c.title}</h2><p>{c.description}</p></Link>
  ))}</div> : <p className="muted">No courses have been published.</p>}</Load></>;
}

export function CoursePage() {
  const q = useApi(`/courses/${useParams().id}`);
  return <Load q={q}>{(d: any) => <>
    <p><Link to="/courses">← Courses</Link></p><h1>{d.course.title}</h1><p>{d.course.description}</p>
    <section className="card"><h2>Lessons</h2>
      <ol>{d.lessons.map((l: any) => <li key={l.id}><Link to={`/lessons/${l.id}`}>{l.title}</Link>{!l.required && ' (optional)'}{' '}
        {l.completed_at && <Badge value="completed" />} {l.verified_at && <span className="badge b-completed">Practical signed off</span>}</li>)}</ol>
    </section>
    <section className="card"><h2>Assessments</h2>
      <Table head={['Assessment', 'Pass mark', 'Your best', '']} empty="No assessment for this course." rows={d.assessments.map((a: any) => [
        a.title, `${a.passing_percent}%`, a.best == null ? '—' : <>{a.best}% {a.passed && <span className="badge b-completed">Passed</span>}</>,
        <Link className="button small" to={`/assessments/${a.id}`}>{a.best == null ? 'Start' : 'Retake'}</Link>])} />
    </section>
  </>}</Load>;
}

export function LessonPage() {
  const id = useParams().id;
  const q = useApi(`/lessons/${id}`);
  const [notes, setNotes] = useState('');
  const act = useAction();
  useEffect(() => { setNotes((q.data as any)?.progress?.exercise_notes ?? ''); }, [q.data]);
  return <Load q={q}>{(d: any) => <>
    <p><Link to={`/courses/${d.lesson.course_id}`}>← {d.lesson.course_title}</Link></p><h1>{d.lesson.title}</h1>
    {d.resources.map((r: any) => r.youtube_id
      ? <Video key={r.id} youtubeId={r.youtube_id} title={r.title} timestamps={r.timestamps} />
      : <p key={r.id}><a href={r.url} target="_blank" rel="noreferrer">{r.title} ↗</a></p>)}
    {d.lesson.walkthrough && <section className="card"><h2>Walkthrough</h2><p className="pre">{d.lesson.walkthrough}</p></section>}
    <section className="card">
      {d.lesson.exercise && <><h2>Practical exercise</h2><p className="pre">{d.lesson.exercise}</p>
        <p className="muted">Use a training database, never the live system.</p>
        <label>What you did (your trainer reviews this)<textarea rows={4} maxLength={4000} value={notes} onChange={(e) => setNotes(e.target.value)} /></label></>}
      <button className="button" disabled={act.busy || (!!d.lesson.exercise && !notes.trim())}
        onClick={() => act.run(async () => { await api(`/lessons/${id}/complete`, 'POST', { exercise_notes: notes }); q.reload(); }, 'Lesson recorded as complete.')}>
        {d.progress ? 'Update' : 'Mark lesson complete'}</button>
      {act.note}
    </section>
  </>}</Load>;
}

export function AssessmentPage() {
  const id = useParams().id;
  const q = useApi(`/assessments/${id}`);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [result, setResult] = useState<any>();
  const act = useAction();
  return <Load q={q}>{(d: any) => <>
    <p><Link to={`/courses/${d.assessment.course_id}`}>← Course</Link></p><h1>{d.assessment.title}</h1>
    <p className="muted">Pass mark {d.assessment.passing_percent}%.{d.assessment.max_attempts && ` Attempts used: ${d.attempts_used} of ${d.assessment.max_attempts}.`}</p>
    <form onSubmit={(e) => { e.preventDefault(); act.run(async () => setResult(await api(`/assessments/${id}/attempts`, 'POST', { answers }))); }}>
      {d.questions.map((x: any, i: number) => {
        const f = result?.feedback.find((r: any) => r.question_id === x.id);
        return <fieldset className="card" key={x.id} disabled={!!result}><legend>{i + 1}. {x.prompt}</legend>
          {x.options.map((o: any) => <label className="choice" key={o.id}>
            <input type="radio" name={`q${x.id}`} required checked={answers[x.id] === o.id} onChange={() => setAnswers({ ...answers, [x.id]: o.id })} /> {o.text}</label>)}
          {f && <p className={`alert ${f.correct ? 'ok' : 'error'}`}>{f.correct ? 'Correct.' : 'Not correct.'} {f.explanation}</p>}
        </fieldset>;
      })}
      {!result && <button className="button" disabled={act.busy || !d.questions.length}>Submit answers</button>}
    </form>
    {act.note}
    {result && <p className={`alert ${result.passed ? 'ok' : 'warn'}`}>You scored {result.score_percent}%. {result.passed ? 'Passed.' : `You need ${result.pass_mark}%.`}{' '}
      {!result.passed && <button className="link" onClick={() => { setResult(undefined); setAnswers({}); q.reload(); }}>Try again</button>}</p>}
  </>}</Load>;
}
