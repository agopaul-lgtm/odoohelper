import { useState } from 'react';
import { api, useApi } from '../../lib/api';
import { Badge, fmtTime, Table, useAction } from '../../lib/ui';
import { Crud } from './Crud';

function Attendance({ session, people, close }: { session: any; people: any[]; close: () => void }) {
  const q = useApi(`/admin/sessions/${session.id}/attendance`);
  const [changes, setChanges] = useState<Record<number, string>>({});
  const act = useAction();
  const saved = ((q.data as any)?.items ?? []) as any[];
  const ids = [...new Set<number>([...saved.map((r) => r.employee_id), ...Object.keys(changes).map(Number)])];
  return <section className="card">
    <h2>Attendance: {session.title}</h2>
    <label>Add an employee<select value="" onChange={(e) => e.target.value && setChanges({ ...changes, [Number(e.target.value)]: 'attended' })}>
      <option value="">Choose…</option>{people.filter((p) => p.active && !ids.includes(p.id)).map((p) => <option key={p.id} value={p.id}>{p.display_name}</option>)}</select></label>
    <Table head={['Employee', 'Status']} empty="Nobody is registered." rows={ids.map((id) => [people.find((p) => p.id === id)?.display_name ?? id,
      <select aria-label="Attendance status" value={changes[id] ?? saved.find((r) => r.employee_id === id)?.status} onChange={(e) => setChanges({ ...changes, [id]: e.target.value })}>
        {['registered', 'attended', 'absent', 'excused'].map((s) => <option key={s}>{s}</option>)}</select>])} />
    <p className="row"><button className="button" disabled={act.busy || !Object.keys(changes).length} onClick={() => act.run(async () => {
      await api(`/admin/sessions/${session.id}/attendance`, 'PUT', { records: Object.entries(changes).map(([id, status]) => ({ employee_id: Number(id), status })) });
      setChanges({}); q.reload();
    }, 'Attendance saved.')}>Save attendance</button><button className="button secondary" onClick={close}>Close</button></p>
    {act.note}
  </section>;
}

export function Sessions() {
  const courses = useApi('/admin/courses'), people = useApi('/admin/employees');
  const [open, setOpen] = useState<any>();
  const c = ((courses.data as any)?.items ?? []) as any[], p = ((people.data as any)?.items ?? []) as any[];
  return <>
    {open && <Attendance key={open.id} session={open} people={p} close={() => setOpen(undefined)} />}
    <Crud resource="sessions" fields={[{ name: 'title', required: true },
      { name: 'course_id', label: 'Course', type: 'select', choices: c.map((x) => [x.id, x.title]) },
      { name: 'trainer_id', label: 'Trainer', type: 'select', choices: p.filter((x) => x.role !== 'employee').map((x) => [x.id, x.display_name]) },
      { name: 'starts_at', label: 'Starts', type: 'datetime', required: true }, { name: 'ends_at', label: 'Ends', type: 'datetime', required: true },
      { name: 'location' }, { name: 'meeting_url', label: 'Teams or meeting link' }, { name: 'capacity', type: 'number' },
      { name: 'status', type: 'select', required: true, choices: [['scheduled', 'Scheduled'], ['completed', 'Completed'], ['cancelled', 'Cancelled']] }]}
      columns={[['Starts', (r) => fmtTime(r.starts_at)], ['Session', (r) => r.title], ['Location', (r) => r.location], ['Status', (r) => <Badge value={r.status} />]]}
      extra={(r) => <button className="link" onClick={() => { setOpen(r); window.scrollTo(0, 0); }}>Attendance</button>} />
  </>;
}
