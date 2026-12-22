import { useState } from 'react';
import { api, useApi } from '../../lib/api';
import { Badge, fmtDate, fmtTime, label, Load, Table, useAction } from '../../lib/ui';

const REPORTS: [string, string][] = [['readiness_department', 'Readiness by department'], ['readiness_group', 'Readiness by training group'],
  ['competency', 'Employee competency'], ['outstanding', 'Outstanding training'], ['attendance', 'Attendance']];

function Report({ name }: { name: string }) {
  const q = useApi(`/admin/reports/${name}`);
  return <Load q={q}>{(d: any) => <Table head={Object.keys(d.items[0] ?? {}).map(label)} rows={d.items.map((r: any) => Object.entries(r).map(([k, v]: [string, any]) =>
    k === 'status' ? <Badge value={v} /> : k === 'percent' ? (v == null ? '—' : <><progress max={100} value={v} /> {v}%</>)
      : k === 'due_date' ? fmtDate(v) : k === 'starts_at' ? fmtTime(v) : v ?? '—'))} />}</Load>;
}

export const Readiness = () => <>
  <p className="muted">Readiness is the share of assigned courses that are completed. It measures training, not whether Odoo configuration or data are ready for go-live.</p>
  {REPORTS.slice(0, 2).map(([k, t]) => <section className="card" key={k}><h2>{t}</h2><Report name={k} /></section>)}
</>;

export function Reports() {
  const [name, setName] = useState('competency');
  return <section className="card">
    <p className="row"><select aria-label="Report" value={name} onChange={(e) => setName(e.target.value)}>{REPORTS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
      <a className="button secondary" href={`/api/admin/reports/${name}?format=csv`}>Export CSV</a></p>
    <Report key={name} name={name} />
  </section>;
}

export function Support() {
  const tickets = useApi('/admin/support'), exercises = useApi('/admin/exercises');
  const act = useAction();
  const update = (r: any, status: string) => {
    const resolution = status === 'resolved' ? prompt('Reply to the employee', r.resolution) : r.resolution;
    if (resolution === null) return;
    act.run(async () => { await api(`/admin/support/${r.id}`, 'PATCH', { status, resolution }); tickets.reload(); });
  };
  return <>
    {act.note}
    <section className="card"><h2>Support requests</h2>
      <Load q={tickets}>{(d: any) => <Table head={['Date', 'From', 'Request', 'Status']} rows={d.items.map((r: any) => [fmtDate(r.created_at), r.display_name,
        <><b>{r.subject}</b><br />{r.description}{r.resolution && <><br /><i>Reply: {r.resolution}</i></>}</>,
        <select aria-label="Status" value={r.status} onChange={(e) => update(r, e.target.value)}><option value="open">Open</option><option value="in_progress">In progress</option><option value="resolved">Resolved</option></select>])} />}</Load>
    </section>
    <section className="card"><h2>Practical exercises awaiting sign-off</h2>
      <Load q={exercises}>{(d: any) => <Table head={['Employee', 'Lesson and task', 'What they did', '']} empty="Nothing waiting." rows={d.items.map((r: any) => [r.display_name,
        <><b>{r.title}</b><br />{r.exercise}</>, r.exercise_notes,
        <button className="button small" onClick={() => act.run(async () => { await api('/admin/exercises/verify', 'POST', { employee_id: r.employee_id, lesson_id: r.lesson_id }); exercises.reload(); })}>Sign off</button>])} />}</Load>
    </section>
  </>;
}

export function Audit() {
  const log = useApi('/admin/audit'), ai = useApi('/admin/assistant-log');
  return <>
    <section className="card"><h2>Assistant questions</h2><p className="muted">Unanswered questions show which articles are missing.</p>
      <Load q={ai}>{(d: any) => <Table head={['When', 'Question', 'Outcome', 'Sources', 'Tokens in/out']} rows={d.items.map((r: any) => [fmtTime(r.created_at), r.question, label(r.outcome), r.article_codes.join(', '), r.input_tokens == null ? '—' : `${r.input_tokens}/${r.output_tokens}`])} />}</Load></section>
    <section className="card"><h2>Audit records</h2>
      <Load q={log}>{(d: any) => <Table head={['When', 'Who', 'Action', 'Record']} rows={d.items.map((r: any) => [fmtTime(r.at), r.actor ?? 'system', label(r.action), `${r.entity} ${r.entity_id ?? ''}`])} />}</Load></section>
  </>;
}
