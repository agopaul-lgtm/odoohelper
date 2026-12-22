import { useState, type ReactNode } from 'react';

export const fmtDate = (s?: string | null) => (s ? new Date(s.length === 10 ? `${s}T00:00` : s).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
export const fmtTime = (s: string) => new Date(s).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export const clock = (n: number) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
export const label = (s: string) => (s.charAt(0).toUpperCase() + s.slice(1)).replaceAll('_', ' ');

export const Badge = ({ value }: { value: string }) => <span className={`badge b-${value}`}>{label(value)}</span>;

export function Load<T>({ q, children }: { q: { data?: T; error: string }; children: (d: T) => ReactNode }) {
  if (q.error) return <p className="alert error" role="alert">{q.error}</p>;
  if (!q.data) return <p className="muted">Loading…</p>;
  return <>{children(q.data)}</>;
}

/** Run an action, showing its error or success message. */
export function useAction() {
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>();
  const [busy, setBusy] = useState(false);
  async function run(fn: () => Promise<unknown>, success = '') {
    setBusy(true); setMsg(undefined);
    try { await fn(); if (success) setMsg({ ok: true, text: success }); return true; }
    catch (e) { setMsg({ ok: false, text: (e as Error).message }); return false; }
    finally { setBusy(false); }
  }
  return { run, busy, note: msg && <p className={`alert ${msg.ok ? 'ok' : 'error'}`} role="status">{msg.text}</p> };
}

export function Table({ head, rows, empty = 'Nothing to show yet.' }: { head: string[]; rows: ReactNode[][]; empty?: string }) {
  if (!rows.length) return <p className="muted">{empty}</p>;
  return (
    <div className="scroll"><table>
      <thead><tr>{head.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
    </table></div>
  );
}

export function Video({ youtubeId, title, timestamps }: { youtubeId: string; title: string; timestamps: { seconds: number; label: string }[] }) {
  const [at, setAt] = useState<{ s: number; n: number }>();
  return (
    <figure className="video">
      <iframe key={at?.n ?? 0} title={title} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        src={`https://www.youtube-nocookie.com/embed/${youtubeId}?rel=0${at ? `&start=${at.s}&autoplay=1` : ''}`} />
      <figcaption>{title}</figcaption>
      {timestamps.length > 0 && <ul className="stamps">{timestamps.map((t, i) => (
        <li key={i}><button className="stamp" onClick={() => setAt({ s: t.seconds, n: (at?.n ?? 0) + 1 })}><b>{clock(t.seconds)}</b> {t.label || 'Play from here'}</button></li>
      ))}</ul>}
    </figure>
  );
}

export const youtubeId = (url: string) => url.match(/(?:youtu\.be\/|[?&]v=)([\w-]{11})/)?.[1];
