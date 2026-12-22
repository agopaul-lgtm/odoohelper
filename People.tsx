import { useState } from 'react';
import { api, useApi } from '../../lib/api';
import { Load, Table, useAction } from '../../lib/ui';
import { Crud } from './Crud';

export function People() {
  const q = useApi('/admin/employees'), groups = useApi('/admin/groups'), depts = useApi('/admin/departments');
  const [edit, setEdit] = useState<any>();
  const [filter, setFilter] = useState('');
  const act = useAction();
  const g = ((groups.data as any)?.items ?? []) as any[], d = ((depts.data as any)?.items ?? []) as any[];
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    act.run(async () => {
      const body = { display_name: edit.display_name, department_id: edit.department_id ? Number(edit.department_id) : null, role: edit.role };
      const id = edit.id ?? (await api('/admin/employees', 'POST', { ...body, email: edit.email })).id;
      if (edit.id) await api(`/admin/employees/${id}`, 'PATCH', { ...body, active: edit.active });
      await api(`/admin/employees/${id}/groups`, 'PUT', { group_ids: edit.group_ids });
      setEdit(undefined); q.reload();
    }, 'Saved.');
  };
  return <>
    <section className="card">
      <h2>Employees</h2>
      <p className="row"><input type="search" placeholder="Filter by name or email" aria-label="Filter employees" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <button className="button small" onClick={() => setEdit({ email: '', display_name: '', role: 'employee', department_id: '', group_ids: [], active: true })}>Add employee</button></p>
      {act.note}
      {edit && <form className="editor" onSubmit={save}>
        <label>Email<input type="email" required disabled={!!edit.id} value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></label>
        <label>Name<input required value={edit.display_name} onChange={(e) => setEdit({ ...edit, display_name: e.target.value })} /></label>
        <label>Department<select value={edit.department_id ?? ''} onChange={(e) => setEdit({ ...edit, department_id: e.target.value })}><option value="">—</option>{d.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        <label>Role<select value={edit.role} onChange={(e) => setEdit({ ...edit, role: e.target.value })}><option value="employee">Employee</option><option value="trainer">Trainer</option><option value="admin">Administrator</option></select></label>
        <fieldset><legend>Training groups (any number)</legend>{g.map((x) => <label className="choice" key={x.id}><input type="checkbox" checked={edit.group_ids.includes(x.id)}
          onChange={(e) => setEdit({ ...edit, group_ids: e.target.checked ? [...edit.group_ids, x.id] : edit.group_ids.filter((i: number) => i !== x.id) })} /> {x.name}</label>)}</fieldset>
        {edit.id && <label className="choice"><input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> Account active</label>}
        <p className="muted">With Entra role sync on, Microsoft app roles replace the role at each sign-in.</p>
        <p className="row"><button className="button" disabled={act.busy}>Save</button><button type="button" className="button secondary" onClick={() => setEdit(undefined)}>Cancel</button></p>
      </form>}
      <Load q={q}>{(data: any) => <Table head={['Name', 'Email', 'Role', 'Department', 'Groups', '']} rows={data.items
        .filter((e: any) => `${e.display_name} ${e.email}`.toLowerCase().includes(filter.toLowerCase()))
        .map((e: any) => [<>{e.display_name}{!e.active && ' (inactive)'}</>, e.email, e.role, d.find((x) => x.id === e.department_id)?.name ?? '—',
          e.group_ids.map((i: number) => g.find((x) => x.id === i)?.name).join(', '), <button className="link" onClick={() => setEdit({ ...e })}>Edit</button>])} />}</Load>
    </section>
    <h2>Training groups</h2>
    <Crud resource="groups" canDelete onChange={groups.reload} fields={[{ name: 'code', required: true }, { name: 'name', required: true }, { name: 'description', type: 'textarea' }]}
      columns={[['Code', (r) => r.code], ['Name', (r) => r.name]]} />
    <h2>Departments</h2>
    <Crud resource="departments" canDelete onChange={depts.reload} fields={[{ name: 'code', required: true }, { name: 'name', required: true }]}
      columns={[['Code', (r) => r.code], ['Name', (r) => r.name]]} />
  </>;
}
