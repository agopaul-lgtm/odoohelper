import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useApi } from '../lib/api';
import { fmtDate, label, Load, Video, youtubeId } from '../lib/ui';

export function Knowledge() {
  const [params, setParams] = useSearchParams();
  const [text, setText] = useState(params.get('q') ?? '');
  const q = useApi(`/knowledge?${params}`);
  const [modules, setModules] = useState<string[]>([]);
  const found = q.data as any;
  if (found && found.modules.join() !== modules.join()) setModules(found.modules);
  const set = (key: string, value: string) => { const p = new URLSearchParams(params); value ? p.set(key, value) : p.delete(key); setParams(p); };
  return <>
    <h1>Knowledge base</h1>
    <form className="row" onSubmit={(e) => { e.preventDefault(); set('q', text.trim()); }}>
      <input type="search" aria-label="Search articles" placeholder="Search, for example: confirm a receipt" value={text} onChange={(e) => setText(e.target.value)} />
      <select aria-label="Module" value={params.get('module') ?? ''} onChange={(e) => set('module', e.target.value)}>
        <option value="">All modules</option>{modules.map((m) => <option key={m}>{m}</option>)}</select>
      <select aria-label="Type" value={params.get('kind') ?? ''} onChange={(e) => set('kind', e.target.value)}>
        <option value="">All types</option><option value="odoo">Odoo how-to</option><option value="troubleshooting">Troubleshooting</option><option value="rsl_procedure">RSL procedure</option></select>
      <button className="button">Search</button>
    </form>
    <Load q={q}>{(d: any) => <>
      {d.articles.length === 0 && <p className="muted">No approved article matches. <Link to="/assistant">Ask IT for help.</Link></p>}
      {d.articles.map((a: any) => <Link className="card tile" key={a.code} to={`/knowledge/${a.code}`}>
        <small>{a.module} · {label(a.kind)}{a.odoo_version && ` · Odoo ${a.odoo_version}`}</small><h2>{a.title}</h2><p>{a.summary}</p></Link>)}
    </>}</Load>
  </>;
}

export function Article() {
  const q = useApi(`/knowledge/${encodeURIComponent(useParams().code!)}`);
  return <Load q={q}>{({ article: a }: any) => {
    const videos = new Map<string, { seconds: number; label: string }[]>();
    for (const v of a.videos) { const id = youtubeId(v.url); if (id) videos.set(id, [...(videos.get(id) ?? []), v]); }
    const section = (title: string, items: string[], ordered = false) => items.length > 0 && <section className="card"><h2>{title}</h2>
      {ordered ? <ol>{items.map((x, i) => <li key={i}>{x}</li>)}</ol> : <ul>{items.map((x, i) => <li key={i}>{x}</li>)}</ul>}</section>;
    return <>
      <p><Link to="/knowledge">← Knowledge base</Link></p><h1>{a.title}</h1>
      <p className="muted">{a.code} · {a.module} · {label(a.kind)} · {a.odoo_version ? `Odoo ${a.odoo_version}` : 'Any version'} · Revision {a.revision_no}, approved {fmtDate(a.reviewed_at)}</p>
      {a.summary && <p>{a.summary}</p>}
      {a.rsl_notes && <p className="alert warn pre">{a.rsl_notes}</p>}
      {section('Before you start', a.prerequisites)}
      {section('Steps', a.steps, true)}
      {section('Troubleshooting', a.troubleshooting)}
      {[...videos].map(([id, stamps]) => <Video key={id} youtubeId={id} title="Related video" timestamps={stamps} />)}
      {a.docs.length > 0 && <section className="card"><h2>Documentation</h2><ul>{a.docs.map((x: any) => <li key={x.url}><a href={x.url} target="_blank" rel="noreferrer">{x.title || x.url} ↗</a></li>)}</ul></section>}
    </>;
  }}</Load>;
}
