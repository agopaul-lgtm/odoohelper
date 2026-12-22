import { useState } from 'react';
import { api } from '../../lib/api';
import { label, Table, useAction } from '../../lib/ui';

export function ImportPage() {
  const [type, setType] = useState('courses');
  const [file, setFile] = useState<{ name: string; content: string }>();
  const [result, setResult] = useState<any>();
  const act = useAction();
  const run = (dryRun: boolean) => act.run(async () => setResult(await api(`/admin/import/${type}`, 'POST',
    { format: file!.name.toLowerCase().endsWith('.csv') ? 'csv' : 'json', content: file!.content, dryRun })));
  return <section className="card">
    <h2>Import content</h2>
    <p className="muted">Import in this order: courses, videos, lessons, articles, questions, assignments. Check first, then import. If any row is wrong, nothing is saved. Imported articles arrive as drafts.</p>
    <label>Content type<select value={type} onChange={(e) => { setType(e.target.value); setResult(undefined); }}>{['courses', 'videos', 'lessons', 'articles', 'questions', 'assignments'].map((t) => <option key={t} value={t}>{label(t)}</option>)}</select></label>
    <label>JSON or CSV file<input type="file" accept=".json,.csv" onChange={async (e) => { const f = e.target.files?.[0]; setResult(undefined); setFile(f && { name: f.name, content: await f.text() }); }} /></label>
    <p className="row"><button className="button secondary" disabled={!file || act.busy} onClick={() => run(true)}>Check file</button>
      <button className="button" disabled={!file || act.busy || !result?.dryRun || result.errors.length > 0 || result.type !== type} onClick={() => run(false)}>Import</button></p>
    {act.note}
    {result && <>
      <p className={`alert ${result.errors.length ? 'error' : 'ok'}`}>{result.errors.length ? `${result.errors.length} problem(s). Nothing was saved.` : result.committed ? 'Imported.' : 'Check passed. Nothing saved yet.'}{' '}
        {result.rows} rows: {result.created} new, {result.updated} updated, {result.unchanged} unchanged.</p>
      {result.errors.length > 0 && <Table head={['Row', 'Problem']} rows={result.errors.map((e: any) => [e.row, e.message])} />}
    </>}
  </section>;
}
