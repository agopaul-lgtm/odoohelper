import { useState } from 'react';
import { api, useApi } from '../../lib/api';
import { Badge, fmtDate, label, Load, Table, useAction } from '../../lib/ui';

const TEMPLATE = { code: 'KB-NEW-001', kind: 'odoo', module: '', title: '', odoo_version: '20.0', summary: '', prerequisites: [], steps: [], troubleshooting: [], keywords: [], training_groups: [], videos: [], docs: [], rsl_notes: '', source: '' };

export function ArticlesAdmin({ isAdmin }: { isAdmin: boolean }) {
  const q = useApi('/admin/articles');
  const [code, setCode] = useState<string>();
  const history = useApi(code ? `/admin/articles/${encodeURIComponent(code)}` : null);
  const [draft, setDraft] = useState<string>();
  const [status, setStatus] = useState('');
  const act = useAction();
  const reload = () => { q.reload(); history.reload(); };
  const move = (id: number, action: string) => {
    const comment = action === 'reject' ? prompt('Reason for rejecting') : '';
    if (comment === null) return;
    act.run(async () => { await api(`/admin/revisions/${id}/${action}`, 'POST', { comment }); reload(); });
  };
  const edit = (r: any) => setDraft(JSON.stringify(Object.fromEntries(Object.keys(TEMPLATE).map((k) => [k, r[k]])), null, 2));
  return <>
    <p className="muted">Employees and the assistant see approved revisions only. Editing creates a new draft; the approved text stays live until the draft is approved.</p>
    {act.note}
    {draft !== undefined && <form className="card editor" onSubmit={(e) => {
      e.preventDefault();
      act.run(async () => { const a = JSON.parse(draft); await api('/admin/articles', 'POST', a); setDraft(undefined); setCode(a.code); reload(); }, 'Saved as draft.');
    }}>
      <label>Article (JSON, see CONTENT_SCHEMA.md)<textarea className="code" rows={22} value={draft} onChange={(e) => setDraft(e.target.value)} /></label>
      <p className="row"><button className="button">Save draft</button><button type="button" className="button secondary" onClick={() => setDraft(undefined)}>Cancel</button></p>
    </form>}
    {code && <section className="card">
      <p className="row"><h2>{code}</h2><button className="button secondary small" onClick={() => setCode(undefined)}>Close</button></p>
      <Load q={history}>{(d: any) => <>{d.revisions.map((r: any, i: number) => <details key={r.id} open={i === 0}>
        <summary>Revision {r.revision_no}: {r.title} <Badge value={r.status} /></summary>
        <p className="muted">{label(r.kind)} · {r.module} · Odoo {r.odoo_version ?? 'any'} · by {r.author ?? 'import'} on {fmtDate(r.created_at)}{r.reviewer && ` · reviewed by ${r.reviewer}`}{r.review_comment && ` · “${r.review_comment}”`}</p>
        <p>{r.summary}</p>
        {r.rsl_notes && <p className="alert warn pre">{r.rsl_notes}</p>}
        {r.prerequisites.length > 0 && <><h3>Prerequisites</h3><ul>{r.prerequisites.map((s: string, j: number) => <li key={j}>{s}</li>)}</ul></>}
        <h3>Steps</h3><ol>{r.steps.map((s: string, j: number) => <li key={j}>{s}</li>)}</ol>
        {r.troubleshooting.length > 0 && <><h3>Troubleshooting</h3><ul>{r.troubleshooting.map((s: string, j: number) => <li key={j}>{s}</li>)}</ul></>}
        <ul>{[...r.docs, ...r.videos].map((x: any, j: number) => <li key={j}><a href={x.url} target="_blank" rel="noreferrer">{x.title || x.label || x.url}</a></li>)}</ul>
        <p className="row">
          {['draft', 'rejected'].includes(r.status) && <button className="button small" onClick={() => move(r.id, 'submit')}>Submit for review</button>}
          {isAdmin && r.status === 'in_review' && <><button className="button small" onClick={() => move(r.id, 'approve')}>Approve</button><button className="button secondary small" onClick={() => move(r.id, 'reject')}>Reject</button></>}
          {isAdmin && r.status === 'approved' && <button className="button secondary small" onClick={() => move(r.id, 'retire')}>Retire</button>}
          {i === 0 && <button className="button secondary small" onClick={() => edit({ ...r, code })}>Edit</button>}
        </p>
      </details>)}</>}</Load>
    </section>}
    <section className="card">
      <p className="row"><button className="button small" onClick={() => setDraft(JSON.stringify(TEMPLATE, null, 2))}>New article</button>
        <select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>{['draft', 'in_review', 'approved', 'rejected', 'retired'].map((s) => <option key={s} value={s}>{label(s)}</option>)}</select></p>
      <Load q={q}>{(d: any) => <Table head={['Code', 'Title', 'Module', 'Latest revision', 'Live']} rows={d.articles.filter((a: any) => !status || a.status === status).map((a: any) => [
        <button className="link" onClick={() => { setCode(a.code); window.scrollTo(0, 0); }}>{a.code}</button>, a.title, a.module, <Badge value={a.status} />, a.live ? 'Yes' : 'No'])} />}</Load>
    </section>
  </>;
}
