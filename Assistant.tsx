import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, useApi } from '../lib/api';
import { Badge, clock, fmtDate, Load, Table, useAction } from '../lib/ui';

export function Assistant() {
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<any>();
  const [ticket, setTicket] = useState({ subject: '', description: '' });
  const ask = useAction(), send = useAction();
  const mine = useApi('/support');
  return <>
    <h1>Help</h1>
    <section className="card">
      <h2>Ask a question</h2>
      <p className="muted">Answers come only from approved knowledge base articles. Do not include passwords or customer data.</p>
      <form className="row" onSubmit={(e) => { e.preventDefault(); setAnswer(undefined); ask.run(async () => setAnswer(await api('/assistant/ask', 'POST', { question }))); }}>
        <input aria-label="Your question" required minLength={5} maxLength={800} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="How do I …?" />
        <button className="button" disabled={ask.busy}>{ask.busy ? 'Checking…' : 'Ask'}</button>
      </form>
      {ask.note}
      {answer && <div aria-live="polite">
        <p className={`pre alert ${answer.status === 'answered' ? 'ok' : 'warn'}`}>{answer.message}</p>
        {answer.sources.length > 0 && <>
          <h3>{answer.status === 'answered' ? 'Sources' : 'Possibly related articles'}</h3>
          <ul>{answer.sources.map((s: any) => <li key={s.code}><Link to={`/knowledge/${s.code}`}>{s.title}</Link>
            <ul>{s.docs.map((d: any) => <li key={d.url}><a href={d.url} target="_blank" rel="noreferrer">{d.title || 'Documentation'} ↗</a></li>)}
              {s.videos.map((v: any, i: number) => <li key={i}><a href={`${v.url}${v.url.includes('?') ? '&' : '?'}t=${v.seconds}`} target="_blank" rel="noreferrer">Video at {clock(v.seconds)} {v.label} ↗</a></li>)}</ul></li>)}</ul>
        </>}
        {answer.status !== 'answered' && <button className="button secondary" onClick={() => setTicket({ subject: question.slice(0, 200), description: question })}>Raise this with IT</button>}
      </div>}
    </section>
    <section className="card">
      <h2>Contact IT</h2>
      <form onSubmit={(e) => { e.preventDefault(); send.run(async () => { await api('/support', 'POST', ticket); setTicket({ subject: '', description: '' }); mine.reload(); }, 'Sent to IT.'); }}>
        <label>Subject<input required minLength={3} maxLength={200} value={ticket.subject} onChange={(e) => setTicket({ ...ticket, subject: e.target.value })} /></label>
        <label>What happened?<textarea required minLength={5} maxLength={4000} rows={4} value={ticket.description} onChange={(e) => setTicket({ ...ticket, description: e.target.value })} /></label>
        <button className="button" disabled={send.busy}>Send request</button>
      </form>
      {send.note}
      <Load q={mine}>{(d: any) => <Table head={['Sent', 'Subject', 'Status', 'Reply']} empty="You have no requests." rows={d.requests.map((r: any) => [fmtDate(r.created_at), r.subject, <Badge value={r.status} />, r.resolution])} />}</Load>
    </section>
  </>;
}
