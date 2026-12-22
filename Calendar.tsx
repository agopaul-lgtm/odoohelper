import { useState } from 'react';
import { api, useApi } from '../lib/api';
import { Load, useAction } from '../lib/ui';

export function Calendar() {
  const [offset, setOffset] = useState(0);
  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const next = new Date(first.getFullYear(), first.getMonth() + 1, 1);
  const q = useApi(`/calendar?from=${first.toISOString()}&to=${next.toISOString()}`);
  const act = useAction();
  const lead = (first.getDay() + 6) % 7; // Monday first
  const days = new Date(next.getTime() - 1).getDate();
  const change = (id: number, method: string) => act.run(async () => { await api(`/sessions/${id}/register`, method, method === 'POST' ? {} : undefined); q.reload(); });
  return <>
    <h1>Training calendar</h1>
    <p className="row"><button className="button secondary small" onClick={() => setOffset(offset - 1)}>← Previous</button>
      <strong>{first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</strong>
      <button className="button secondary small" onClick={() => setOffset(offset + 1)}>Next →</button></p>
    {act.note}
    <Load q={q}>{(d: any) => <>
      <div className="month" aria-hidden>
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((x) => <b key={x}>{x}</b>)}
        {Array.from({ length: lead }, (_, i) => <span key={`x${i}`} />)}
        {Array.from({ length: days }, (_, i) => {
          const on = d.sessions.filter((s: any) => new Date(s.starts_at).getDate() === i + 1);
          return <span key={i} className={on.length ? 'has' : ''}><i>{i + 1}</i>{on.map((s: any) => <small key={s.id}>{s.title}</small>)}</span>;
        })}
      </div>
      {d.sessions.length === 0 && <p className="muted">No sessions this month.</p>}
      {d.sessions.map((s: any) => {
        const future = new Date(s.starts_at) > new Date() && s.status === 'scheduled';
        return <article className="card" key={s.id}>
          <h2>{s.title} {s.status === 'cancelled' && <span className="badge b-overdue">Cancelled</span>}</h2>
          <p>{new Date(s.starts_at).toLocaleString()} to {new Date(s.ends_at).toLocaleTimeString()}{s.location && ` · ${s.location}`}{s.trainer && ` · Trainer: ${s.trainer}`}</p>
          <p className="muted">{s.registered} registered{s.capacity && ` of ${s.capacity}`}</p>
          {s.my_status && s.meeting_url && <p><a href={s.meeting_url} target="_blank" rel="noreferrer">Join online ↗</a></p>}
          {future && (s.my_status
            ? <button className="button secondary" onClick={() => change(s.id, 'DELETE')}>Cancel my place</button>
            : <button className="button" disabled={s.capacity && s.registered >= s.capacity} onClick={() => change(s.id, 'POST')}>Register</button>)}
          {!future && s.my_status && <p>Your record: {s.my_status}</p>}
        </article>;
      })}
    </>}</Load>
  </>;
}
