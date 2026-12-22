import { Link, useParams } from 'react-router-dom';
import type { Me } from '../main';
import { ArticlesAdmin } from './admin/Articles';
import { Content } from './admin/Content';
import { ImportPage } from './admin/Import';
import { People } from './admin/People';
import { Audit, Readiness, Reports, Support } from './admin/Reports';
import { Sessions } from './admin/Sessions';

export function Admin({ me }: { me: Me }) {
  const isAdmin = me.user.role === 'admin';
  const tabs: Record<string, [string, () => React.ReactNode, boolean?]> = {
    readiness: ['Readiness', () => <Readiness />],
    people: ['People & groups', () => <People />, true],
    content: ['Courses & assessments', () => <Content isAdmin={isAdmin} />],
    articles: ['Knowledge review', () => <ArticlesAdmin isAdmin={isAdmin} />],
    sessions: ['Sessions & attendance', () => <Sessions />],
    support: ['Support & sign-off', () => <Support />],
    reports: ['Reports', () => <Reports />],
    import: ['Import', () => <ImportPage />, true],
    audit: ['Audit', () => <Audit />, true],
  };
  const tab = useParams().tab ?? 'readiness';
  const current = tabs[tab] && (!tabs[tab][2] || isAdmin) ? tab : 'readiness';
  return <>
    <h1>{isAdmin ? 'Administration' : 'Trainer tools'}</h1>
    <nav className="tabs">{Object.entries(tabs).filter(([, t]) => !t[2] || isAdmin).map(([k, t]) => <Link key={k} className={k === current ? 'active' : ''} to={`/admin/${k}`}>{t[0]}</Link>)}</nav>
    {tabs[current][1]()}
  </>;
}
