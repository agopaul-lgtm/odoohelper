import { useEffect, useState } from 'react';
import { api, useApi } from '../../lib/api';
import { Badge, clock, useAction } from '../../lib/ui';
import { Crud, type Field } from './Crud';

const status: Field = { name: 'status', type: 'select', required: true, choices: [['draft', 'Draft'], ['published', 'Published'], ['archived', 'Archived']] };
const level: Field = { name: 'level', type: 'select', required: true, choices: [['essential', 'Essential'], ['optional', 'Optional'], ['advanced', 'Advanced']] };
const code: Field = { name: 'code', required: true };
const title: Field = { name: 'title', required: true };

function LessonVideos({ lesson, resources }: { lesson: any; resources: any[] }) {
  const [ids, setIds] = useState<number[]>();
  const act = useAction();
  if (!ids) return <button className="link" onClick={() => act.run(async () => setIds((await api(`/admin/lessons/${lesson.id}/resources`)).resource_ids))}>Videos</button>;
  return <span className="stack">
    <select multiple size={6} aria-label="Resources for this lesson" value={ids.map(String)} onChange={(e) => setIds([...e.target.selectedOptions].map((o) => Number(o.value)))}>
      {resources.map((r) => <option key={r.id} value={r.id}>{r.code}: {r.title}</option>)}</select>
    <button className="link" onClick={() => act.run(async () => { await api(`/admin/lessons/${lesson.id}/resources`, 'PUT', { resource_ids: ids }); setIds(undefined); })}>Save</button>
    {act.note}
  </span>;
}

function Stamps({ resource }: { resource: any }) {
  const [text, setText] = useState<string>();
  const act = useAction();
  if (text === undefined) return <button className="link" onClick={() => act.run(async () =>
    setText((await api(`/admin/resources/${resource.id}/timestamps`)).timestamps.map((t: any) => `${clock(t.seconds)} ${t.label}`).join('\n')))}>Timestamps</button>;
  const save = () => act.run(async () => {
    const timestamps = text.split('\n').filter((l) => l.trim()).map((l) => {
      const m = l.trim().match(/^(\d+):([0-5]\d)\s+(.+)$/);
      if (!m) throw new Error(`Use "m:ss Label". Could not read: ${l}`);
      return { seconds: Number(m[1]) * 60 + Number(m[2]), label: m[3] };
    });
    await api(`/admin/resources/${resource.id}/timestamps`, 'PUT', { timestamps });
    setText(undefined);
  });
  return <span className="stack"><textarea rows={6} aria-label="Timestamps, one per line as m:ss Label" value={text} onChange={(e) => setText(e.target.value)} placeholder="1:30 Create a quotation" />
    <button className="link" onClick={save}>Save</button>{act.note}</span>;
}

export function Content({ isAdmin }: { isAdmin: boolean }) {
  const [tab, setTab] = useState('courses');
  const courses = useApi('/admin/courses'), assessments = useApi('/admin/assessments'), resources = useApi('/admin/resources');
  const reload = () => { courses.reload(); assessments.reload(); resources.reload(); };
  useEffect(reload, [tab]);
  const items = (q: any) => (q.data?.items ?? []) as any[];
  const courseChoices: [number, string][] = items(courses).map((c) => [c.id, c.title]);
  const name = (list: any[], id: number) => list.find((x) => x.id === id)?.title ?? id;
  const tabs = ['courses', 'lessons', 'resources', 'assessments', 'questions', 'assignments'];
  return <>
    <nav className="tabs sub">{tabs.map((t) => <button key={t} className={t === tab ? 'active' : ''} onClick={() => setTab(t)}>{t === 'resources' ? 'videos & links' : t}</button>)}</nav>
    {tab === 'courses' && <Crud key={tab} resource={tab} onChange={reload}
      fields={[code, title, { name: 'description', type: 'textarea' }, { name: 'module', required: true }, level, status]}
      columns={[['Code', (r) => r.code], ['Title', (r) => r.title], ['Module', (r) => r.module], ['Status', (r) => <Badge value={r.status} />]]} />}
    {tab === 'lessons' && <Crud key={tab} resource={tab}
      fields={[code, { name: 'course_id', label: 'Course', type: 'select', required: true, choices: courseChoices }, title, { name: 'position', type: 'number', required: true },
        { name: 'required', label: 'Required for completion', type: 'checkbox' }, { name: 'walkthrough', type: 'textarea' }, { name: 'exercise', label: 'Practical exercise', type: 'textarea' }, status]}
      columns={[['Course', (r) => name(items(courses), r.course_id)], ['#', (r) => r.position], ['Lesson', (r) => r.title], ['Status', (r) => <Badge value={r.status} />]]}
      extra={(r) => <LessonVideos lesson={r} resources={items(resources)} />} />}
    {tab === 'resources' && <Crud key={tab} resource={tab} onChange={reload}
      fields={[code, { name: 'type', type: 'select', required: true, choices: [['video', 'Video'], ['document', 'Document'], ['link', 'Link']] }, title, { name: 'url', label: 'URL', required: true }, { name: 'duration_seconds', type: 'number' }]}
      columns={[['Code', (r) => r.code], ['Title', (r) => <a href={r.url} target="_blank" rel="noreferrer">{r.title}</a>], ['Type', (r) => r.type]]}
      extra={(r) => r.type === 'video' && <Stamps resource={r} />} />}
    {tab === 'assessments' && <Crud key={tab} resource={tab} onChange={reload}
      fields={[code, { name: 'course_id', label: 'Course', type: 'select', required: true, choices: courseChoices }, title,
        { name: 'passing_percent', label: 'Passing grade (%)', type: 'number', required: true }, { name: 'max_attempts', label: 'Maximum attempts (blank = unlimited)', type: 'number' }, status]}
      columns={[['Title', (r) => r.title], ['Course', (r) => name(items(courses), r.course_id)], ['Pass', (r) => `${r.passing_percent}%`], ['Status', (r) => <Badge value={r.status} />]]} />}
    {tab === 'questions' && <Crud key={tab} resource={tab}
      fields={[code, { name: 'assessment_id', label: 'Assessment', type: 'select', required: true, choices: items(assessments).map((a) => [a.id, a.title]) },
        { name: 'prompt', type: 'textarea', required: true }, { name: 'options', type: 'options', required: true }, { name: 'correct_option', label: 'Correct option id (e.g. B)', required: true },
        { name: 'explanation', type: 'textarea' }, { name: 'position', type: 'number', required: true }, { name: 'active', type: 'checkbox' }]}
      columns={[['Assessment', (r) => name(items(assessments), r.assessment_id)], ['Question', (r) => r.prompt], ['Active', (r) => (r.active ? 'Yes' : 'No')]]} />}
    {tab === 'assignments' && <Assignments courses={items(courses)} isAdmin={isAdmin} />}
  </>;
}

function Assignments({ courses, isAdmin }: { courses: any[]; isAdmin: boolean }) {
  const groups = useApi('/admin/groups'), people = useApi('/admin/employees');
  const g = ((groups.data as any)?.items ?? []) as any[], p = ((people.data as any)?.items ?? []) as any[];
  return <>
    <p className="muted">Assign each course to one training group or one employee.</p>
    <Crud resource="assignments" canWrite={isAdmin} canDelete={isAdmin}
      fields={[{ name: 'course_id', label: 'Course', type: 'select', required: true, choices: courses.map((c) => [c.id, c.title]) },
        { name: 'group_id', label: 'Training group', type: 'select', choices: g.map((x) => [x.id, x.name]) },
        { name: 'employee_id', label: 'or employee', type: 'select', choices: p.map((x) => [x.id, x.display_name]) },
        { name: 'sequence', label: 'Order in pathway', type: 'number', required: true }, { name: 'due_date', type: 'date' }]}
      columns={[['Course', (r) => courses.find((c) => c.id === r.course_id)?.title], ['Assigned to', (r) => (r.group_id ? g.find((x) => x.id === r.group_id)?.name : p.find((x) => x.id === r.employee_id)?.display_name)],
        ['Order', (r) => r.sequence], ['Due', (r) => r.due_date ?? '—']]} />
  </>;
}
