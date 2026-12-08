import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import { Categories } from './Categories';
import { MediaLibrary } from './MediaLibrary';
import { HomeSettings } from './HomeSettings';
const Contents = React.lazy(() => import('./Contents').then(module => ({ default: module.Contents })));
const Questions = React.lazy(() => import('./Questions').then(module => ({ default: module.Questions })));
const Competitions = React.lazy(() => import('./Competitions').then(module => ({ default: module.Competitions })));
const Results = React.lazy(() => import('./Results').then(module => ({ default: module.Results })));

type Admin = { id: string; nickname: string; roles: string[]; csrfToken: string };
type Dashboard = { contentCount?: number; competitionCount?: number; attemptCount?: number };
type Page = 'dashboard' | 'categories' | 'contents' | 'media' | 'home' | 'questions' | 'competitions' | 'results';
type IconName = 'dashboard' | 'categories' | 'contents' | 'media' | 'home' | 'questions' | 'competitions' | 'menu' | 'logout' | 'chart' | 'users' | 'chevron';
const roleNames: Record<string, string> = { SUPER_ADMIN: '超级管理员', CONTENT_ADMIN: '内容管理员', QUIZ_ADMIN: '竞赛管理员' };
const icons: Record<IconName, React.ReactNode> = {
  dashboard: <><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></>,
  categories: <><path d="M4 5h7l2 2h7v12H4z"/><path d="M4 9h16"/></>,
  contents: <><path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 12h7M9 16h7"/></>,
  media: <><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9" r="1.5"/><path d="m4 17 5-5 3 3 3-3 5 5"/></>,
  home: <><path d="m3 10 9-7 9 7"/><path d="M5 9v11h14V9M9 20v-6h6v6"/></>,
  questions: <><path d="M5 4h14v16H5zM9 9h6M9 13h6M9 17h3"/></>,
  competitions: <><path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H4v2a4 4 0 0 0 4 4M16 6h4v2a4 4 0 0 1-4 4M12 13v4M8 20h8M9 17h6"/></>,
  menu: <path d="M4 6h16M4 12h16M4 18h16"/>,
  logout: <><path d="M10 4H5v16h5M14 8l4 4-4 4M8 12h10"/></>,
  chart: <><path d="M4 20h16M6 16V9M11 16V5M16 16v-4"/></>,
  users: <><circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6M18 14a5 5 0 0 1 3 5v1"/></>,
  chevron: <path d="m9 18 6-6-6-6"/>,
};
function Icon({ name, size = 18 }: { name: IconName; size?: number }) { return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{icons[name]}</svg>; }
const navigation: { label: string; items: { key: Page; text: string; icon: IconName; roles?: string[] }[] }[] = [
  { label: '概览', items: [{ key: 'dashboard', text: '工作台', icon: 'dashboard' }] },
  { label: '内容管理', items: [
    { key: 'home', text: '首页配置', icon: 'home', roles: ['SUPER_ADMIN', 'CONTENT_ADMIN'] },
    { key: 'contents', text: '文旅内容', icon: 'contents', roles: ['SUPER_ADMIN', 'CONTENT_ADMIN'] },
    { key: 'categories', text: '内容分类', icon: 'categories', roles: ['SUPER_ADMIN', 'CONTENT_ADMIN'] },
    { key: 'media', text: '素材管理', icon: 'media', roles: ['SUPER_ADMIN', 'CONTENT_ADMIN'] },
  ] },
  { label: '竞赛管理', items: [
    { key: 'questions', text: '题目管理', icon: 'questions', roles: ['SUPER_ADMIN', 'QUIZ_ADMIN'] },
    { key: 'competitions', text: '竞赛活动', icon: 'competitions', roles: ['SUPER_ADMIN', 'QUIZ_ADMIN'] },
    { key: 'results', text: '成绩管理', icon: 'chart', roles: ['SUPER_ADMIN', 'QUIZ_ADMIN'] },
  ] },
];
const pageNames: Record<Page, string> = { dashboard: '工作台', categories: '内容分类', contents: '文旅内容', media: '素材管理', home: '首页配置', questions: '题目管理', competitions: '竞赛活动', results: '成绩管理' };
async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/v1/auth${path}`, { ...init, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', ...init?.headers } });
  const data = await response.json();
  if (!response.ok) throw new Error(response.status === 429 ? '尝试次数过多，请稍后再试' : response.status === 401 ? '账号或密码错误，或登录已过期' : '请求失败，请稍后重试');
  return data as T;
}
function App() {
  const [user, setUser] = useState<Admin | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [dashboardError, setDashboardError] = useState('');
  const [page, setPage] = useState<Page>('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  useEffect(() => { api<Admin>('/me').then(setUser).catch(() => {}).finally(() => setLoading(false)); }, []);
  useEffect(() => {
    if (!user) { setDashboard(null); setDashboardError(''); return; }
    let active = true;
    fetch('/api/v1/admin/dashboard', { credentials: 'same-origin' }).then(async response => { if (!response.ok) throw new Error('工作台数据加载失败'); return response.json() as Promise<Dashboard>; }).then(data => { if (active) { setDashboard(data); setDashboardError(''); } }).catch(() => { if (active) setDashboardError('工作台数据加载失败，请刷新后重试。'); });
    return () => { active = false; };
  }, [user]);
  async function login(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try { setUser(await api<Admin>('/login', { method: 'POST', body: JSON.stringify({ username, password }) })); setPassword(''); }
    catch (e) { setError(e instanceof Error ? e.message : '登录失败'); }
    finally { setBusy(false); }
  }
  async function logout() {
    if (!user) return;
    setBusy(true); setError('');
    try { await api('/logout', { method: 'POST', headers: { 'x-csrf-token': user.csrfToken } }); setUser(null); setPage('dashboard'); setSidebarOpen(false); }
    catch (e) { setError(e instanceof Error ? e.message : '退出失败'); }
    finally { setBusy(false); }
  }
  if (loading) return <main className="center"><div className="loading">正在加载登录状态…</div></main>;
  if (!user) return <main className="login-page"><div className="login-wrap"><div className="brand"><span className="logo">山</span><span>山海福建 <i /> 管理平台</span></div><section className="login-card"><h1>登录管理平台</h1><p>输入管理员账号和密码，继续管理平台内容。</p><form onSubmit={login}><label>管理员账号<input autoComplete="username" value={username} onChange={e => setUsername(e.target.value)} required maxLength={64} placeholder="请输入管理员账号" /></label><label>密码<input autoComplete="current-password" type="password" value={password} onChange={e => setPassword(e.target.value)} required maxLength={128} placeholder="请输入密码" /></label>{error && <div className="error" role="alert">{error}</div>}<button disabled={busy}>{busy ? '登录中…' : '登录'}</button></form></section><p className="foot">福建文旅展示与知识竞赛平台</p></div></main>;
  const visibleGroups = navigation.map(group => ({ ...group, items: group.items.filter(item => !item.roles || item.roles.some(role => user.roles.includes(role))) })).filter(group => group.items.length);
  return <div className="shell">
    {sidebarOpen && <button className="sidebar-backdrop" aria-label="关闭导航" onClick={() => setSidebarOpen(false)} />}
    <aside className={sidebarOpen ? 'sidebar sidebar-open' : 'sidebar'} id="admin-sidebar">
      <div className="side-brand"><span className="logo">山</span><div><strong>山海福建</strong><small>内容与竞赛管理</small></div></div>
      <nav aria-label="后台导航">{visibleGroups.map(group => <div className="nav-group" key={group.label}><div className="nav-label">{group.label}</div>{group.items.map(item => <button key={item.key} type="button" className={page === item.key ? 'nav-button nav-active' : 'nav-button'} aria-current={page === item.key ? 'page' : undefined} onClick={() => { setPage(item.key); setSidebarOpen(false); }}><Icon name={item.icon} /><span>{item.text}</span></button>)}</div>)}</nav>
      <div className="side-footer"><span className="avatar">{user.nickname.slice(0, 1)}</span><div><strong>{user.nickname}</strong><small>{user.roles.map(r => roleNames[r] ?? r).join('、') || '未分配角色'}</small></div></div>
    </aside>
    <div className="main"><header className="topbar"><div className="breadcrumb"><button type="button" className="mobile-menu" aria-label="打开导航" aria-controls="admin-sidebar" aria-expanded={sidebarOpen} onClick={() => setSidebarOpen(true)}><Icon name="menu" /></button><span className="breadcrumb-root">管理平台</span><Icon name="chevron" size={14} /><span className="breadcrumb-current">{pageNames[page]}</span></div><div className="header-actions"><span className="header-user">{user.nickname}</span><button className="logout" disabled={busy} onClick={logout}><Icon name="logout" size={15} />退出登录</button></div></header>
      <main className="content">{error && <div className="error global-error" role="alert">{error}</div>}{page === 'results' ? <React.Suspense fallback={<p>正在加载成绩…</p>}><Results csrfToken={user.csrfToken} /></React.Suspense> : page === 'competitions' ? <React.Suspense fallback={<p>正在加载活动…</p>}><Competitions csrfToken={user.csrfToken} /></React.Suspense> : page === 'questions' ? <React.Suspense fallback={<p>正在加载题目…</p>}><Questions csrfToken={user.csrfToken} /></React.Suspense> : page === 'categories' ? <Categories csrfToken={user.csrfToken} /> : page === 'contents' ? <React.Suspense fallback={<p>正在加载内容…</p>}><Contents csrfToken={user.csrfToken} /></React.Suspense> : page === 'media' ? <MediaLibrary csrfToken={user.csrfToken} /> : page === 'home' ? <HomeSettings csrfToken={user.csrfToken} /> : <><div className="page-heading"><div><h1>工作台</h1><p>欢迎回来，{user.nickname}。在这里查看和管理平台内容。</p></div></div>{dashboardError && <div className="error" role="alert">{dashboardError}</div>}<div className="grid">
        {dashboard?.contentCount !== undefined && <section><div className="stat-heading"><span>已发布内容</span><Icon name="contents" size={17}/></div><strong>{dashboard.contentCount}</strong><p>当前公开展示的文旅内容</p></section>}
        {dashboard?.competitionCount !== undefined && <section><div className="stat-heading"><span>竞赛活动</span><Icon name="competitions" size={17}/></div><strong>{dashboard.competitionCount}</strong><p>平台中的活动总数</p></section>}
        {dashboard?.attemptCount !== undefined && <section><div className="stat-heading"><span>参与人次</span><Icon name="users" size={17}/></div><strong>{dashboard.attemptCount}</strong><p>累计产生的答卷数量</p></section>}
        <section><div className="stat-heading"><span>当前角色</span><Icon name="chart" size={17}/></div><strong className="role-value">{user.roles.map(r => roleNames[r] ?? r).join('、') || '未分配角色'}</strong><p>您的后台管理权限</p></section>
      </div><section className="panel quick-panel"><div className="panel-title">快捷入口</div><p>选择需要管理的模块，继续您的工作。</p><div className="quick-links">{visibleGroups.flatMap(g => g.items).filter(i => i.key !== 'dashboard').map(item => <button key={item.key} type="button" onClick={() => setPage(item.key)}><Icon name={item.icon} /><span>{item.text}</span><Icon name="chevron" size={15}/></button>)}</div></section></>}
      </main></div></div>;
}
createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
