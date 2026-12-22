import { useState } from 'react';
import { api, useApi } from '../../lib/api';
import { label, Load, Table, useAction } from '../../lib/ui';

export interface Field {
  name: string; label?: string; required?: boolean;
  type?: 'text' | 'textarea' | 'number' | 'date' | 'datetime' | 'select' | 'checkbox' | 'options';
  choices?: [string | number, string][];
}

const localInput = (iso?: string) => (iso ? new Date(new Date(iso).getTime() - new Date(iso).getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : '');

function toForm(f: Field, v: any): any {
  if (f.type === 'checkbox') return v ?? true;
  if (f.type === 'datetime') return localInput(v);
  if (f.type === 'options') return (v ?? []).map((o: any) => `${o.id}: ${o.text}`).join('\n');
  return v ?? '';
}
function fromForm(f: Field, v: any): unknown {
  if (f.type === 'checkbox') return v;
  if (f.type === 'datetime') return v ? new Date(v).toISOString() : undefined;
  if (f.type === 'options') return String(v).split('\n').filter((l) => l.trim()).map((l) => { const i = l.indexOf(':'); return { id: l.slice(0, i).trim(), text: l.slice(i + 1).trim() }; });
  if (f.type === 'number' || (f.type === 'select' && typeof f.choices?.[0]?.[0] === 'number')) return v === '' ? null : Number(v);
  if (f.type === 'date' || f.type === 'select') return v === '' ? null : v;
  return v;
}

/** List + create/edit form for one resource, driven by a field list. */
export function Crud({ resource, fields, columns, canWrite = true, canDelete = false, extra, onChange }: {
  resource: string; fields: Field[]; columns: [string, (row: any) => React.ReactNode][];
  canWrite?: boolean; canDelete?: boolean; extra?: (row: any) => React.ReactNode; onChange?: () => void;
}) {
  const q = useApi(`/admin/${resource}`);
  const [edit, setEdit] = useState<{ id?: number; values: Record<string, any> }>();
  const act = useAction();
  const open = (row?: any) => setEdit({ id: row?.id, values: Object.fromEntries(fields.map((f) => [f.name, toForm(f, row?.[f.name])])) });
  const done = () => { setEdit(undefined); q.reload(); onChange?.(); };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const body = Object.fromEntries(fields.map((f) => [f.name, fromForm(f, edit!.values[f.name])])
      // leave blank optional values out on create so database defaults apply
      .filter(([, v]) => edit!.id || (v !== '' && v !== null)));
    act.run(async () => { await api(`/admin/${resource}${edit!.id ? `/${edit!.id}` : ''}`, edit!.id ? 'PATCH' : 'POST', body); done(); }, 'Saved.');
  };
  return <section className="card">
    {canWrite && !edit && <button className="button small" onClick={() => open()}>Add new</button>}
    {act.note}
    {edit && <form className="editor" onSubmit={save}>
      {fields.map((f) => {
        const v = edit.values[f.name];
        const set = (x: unknown) => setEdit({ ...edit, values: { ...edit.values, [f.name]: x } });
        const common = { required: f.required, value: v, onChange: (e: any) => set(e.target.value) };
        return <label key={f.name} className={f.type === 'checkbox' ? 'choice' : ''}>
          {f.type === 'checkbox' && <input type="checkbox" checked={v} onChange={(e) => set(e.target.checked)} />}
          {f.label ?? label(f.name)}
          {f.type === 'textarea' || f.type === 'options' ? <textarea rows={f.type === 'options' ? 4 : 6} {...common} placeholder={f.type === 'options' ? 'One per line, e.g.\nA: First answer\nB: Second answer' : ''} />
            : f.type === 'select' ? <select {...common}><option value="">{f.required ? 'Choose…' : '—'}</option>{f.choices!.map(([c, t]) => <option key={c} value={c}>{t}</option>)}</select>
              : f.type === 'checkbox' ? null : <input type={f.type === 'datetime' ? 'datetime-local' : f.type ?? 'text'} {...common} />}
        </label>;
      })}
      <p className="row"><button className="button" disabled={act.busy}>Save</button><button type="button" className="button secondary" onClick={() => setEdit(undefined)}>Cancel</button></p>
    </form>}
    <Load q={q}>{(d: any) => <Table head={[...columns.map((c) => c[0]), '']} rows={d.items.map((row: any) => [
      ...columns.map((c) => c[1](row)),
      <span className="actions">
        {canWrite && <button className="link" onClick={() => open(row)}>Edit</button>}
        {canDelete && <button className="link danger" onClick={() => confirm('Delete this record?') && act.run(async () => { await api(`/admin/${resource}/${row.id}`, 'DELETE'); done(); })}>Delete</button>}
        {extra?.(row)}
      </span>])} />}</Load>
  </section>;
}
