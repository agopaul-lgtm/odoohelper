import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { api } from './lib/api';
import './styles.css';
import { Admin } from './pages/Admin';
import { Assistant } from './pages/Assistant';
import { Calendar } from './pages/Calendar';
import { Article, Knowledge } from './pages/Knowledge';
import { AssessmentPage, Courses, CoursePage, Dashboard, LessonPage } from './pages/Learning';

export interface Me { user: { id: number; display_name: string; email: string; role: 'employee' | 'trainer' | 'admin' }; groups: { id: number; name: string }[] }

function Login() {
  const [cfg, setCfg] = useState<{ mode: string; devUsers: any[] }>();
  const [error, setError] = useState('');
  useEffect(() => { api('/auth/config').then(setCfg, (e) => setError(e.message)); }, []);
  return (
    <main className="login card">
      <h1>RSL Odoo Academy</h1>
      <p className="muted">Training and support for Odoo.</p>
      {error && <p className="alert error">{error}</p>}
      {cfg?.mode === 'entra' && <a className="button" href="/api/auth/login">Sign in with Microsoft</a>}
      {cfg?.mode === 'dev' && <>
        <p className="alert warn">Development sign-in. No password is checked. This mode cannot run in production.</p>
        {cfg.devUsers.map((u) => <button key={u.email} className="button secondary" onClick={() =>
          api('/auth/dev-login', 'POST', { email: u.email }).then(() => location.assign('/'), (e) => setError(e.message))}>
          {u.display_name} ({u.role})</button>)}
      </>}
    </main>
  );
}

function Shell({ me }: { me: Me }) {
  const [open, setOpen] = useState(false);
  const path = useLocation().pathname;
  useEffect(() => { setOpen(false); window.scrollTo(0, 0); }, [path]);
  const links: [string, string][] = [['/', 'My training'], ['/courses', 'Courses'], ['/calendar', 'Calendar'], ['/knowledge', 'Knowledge base'], ['/assistant', 'Help'],
    ...(me.user.role === 'employee' ? [] : [['/admin', me.user.role === 'admin' ? 'Administration' : 'Trainer tools'] as [string, string]])];
  return (
    <>
      <header>
        <strong>RSL Odoo Academy</strong>
        <button className="menu" aria-expanded={open} onClick={() => setOpen(!open)}>Menu</button>
        <nav className={open ? 'open' : ''}>{links.map(([to, t]) => <NavLink key={to} to={to} end={to === '/'}>{t}</NavLink>)}</nav>
        <span className="who">{me.user.display_name}
          <button className="link" onClick={() => api('/auth/logout', 'POST').then(() => location.assign('/'))}>Sign out</button></span>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Dashboard me={me} />} />
          <Route path="/courses" element={<Courses />} />
          <Route path="/courses/:id" element={<CoursePage />} />
          <Route path="/lessons/:id" element={<LessonPage />} />
          <Route path="/assessments/:id" element={<AssessmentPage />} />
          <Route path="/calendar" element={<Calendar />} />
          <Route path="/knowledge" element={<Knowledge />} />
          <Route path="/knowledge/:code" element={<Article />} />
          <Route path="/assistant" element={<Assistant />} />
          {me.user.role !== 'employee' && <Route path="/admin/:tab?" element={<Admin me={me} />} />}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </>
  );
}

function App() {
  const [me, setMe] = useState<Me | null>();
  useEffect(() => { api<Me>('/me').then(setMe, () => setMe(null)); }, []);
  if (me === undefined) return <p className="muted pad">Loading…</p>;
  return me ? <Shell me={me} /> : <Login />;
}

createRoot(document.getElementById('root')!).render(<StrictMode><BrowserRouter><App /></BrowserRouter></StrictMode>);
