'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, useEffect, useState } from 'react';
import { api, TOKEN_KEY } from '../lib/api';
import { ProjectActivity } from './project-activity';
import { ProjectTeam } from './project-team';
type Item = { id: string; name: string; role?: string };
export function ProjectWorkspace({ projectId }: { projectId?: string }) {
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [available, setAvailable] = useState(false);
  const [tab, setTab] = useState<'assets' | 'activity' | 'team'>('assets');
  const [role, setRole] = useState('VIEWER');
  const path = projectId ? `/projects/${projectId}/assets` : '/projects';
  useEffect(() => {
    const navigate = (event: Event) => {
      const next = event.type === 'popstate' ? new URLSearchParams(window.location.search).get('section') ?? 'assets' : (event as CustomEvent<string>).detail;
      if (next === 'assets' || next === 'activity' || next === 'team') setTab(next);
    };
    window.addEventListener('redline-navigate', navigate);
    window.addEventListener('popstate', navigate);
    return () => { window.removeEventListener('redline-navigate', navigate); window.removeEventListener('popstate', navigate); };
  }, []);
  useEffect(() => { window.dispatchEvent(new CustomEvent('redline-section', { detail: tab })); }, [tab]);
  useEffect(() => {
    const section = new URLSearchParams(window.location.search).get('section');
    if (section === 'team' || section === 'activity') setTab(section);
    if (!localStorage.getItem(TOKEN_KEY)) { router.replace('/login'); return; }
    let active = true;
    setLoading(true); setError(''); setAvailable(false);
    Promise.all([api<Item[]>(path), projectId ? api<{ role: string }>(`/projects/${projectId}`) : Promise.resolve({ role: 'OWNER' })]).then(([data, access]) => { if (active) { setItems(data); setRole(access.role); setAvailable(true); } })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : 'Unable to load.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [path, router]);
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('');
    const form = event.currentTarget;
    try {
      const item = await api<Item>(path, { method: 'POST', body: JSON.stringify({ name: new FormData(form).get('name') }) });
      setItems(previous => [item, ...previous]); form.reset();
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to create.'); }
    finally { setBusy(false); }
  }
  function logout() { localStorage.removeItem(TOKEN_KEY); router.replace('/login'); }
  return <main><nav><Link className="brand-mark" href="/projects">REDLINE</Link><button className="secondary" onClick={logout}>Log out</button></nav>
    {projectId && <Link href="/projects">← All projects</Link>}
    <div className="eyebrow">WORKSPACE / {projectId ? "PROJECT STUDIO" : "OVERVIEW"}</div><h1>{projectId ? tab === 'activity' ? 'Project activity' : tab === 'team' ? 'Project team' : 'Project assets' : 'Your projects'}</h1>
    <p className="page-intro">{projectId ? tab === 'activity' ? 'Every revision, conversation and decision. All in one place.' : tab === 'team' ? 'Good work happens together. Give everyone the right access.' : 'Your work, from the first draft to the final approval.' : 'A little space for your next great piece of work.'}</p>
    {available && (!projectId || tab === 'assets') && <div className="workspace-overview"><section className="metric-card" aria-label={projectId ? 'Asset overview' : 'Project overview'}><div><span className="metric-label">{projectId ? 'Assets' : 'Projects'}</span><strong className="metric-value">{String(items.length).padStart(2, '0')}</strong><small style={{ display: 'block', marginTop: 8 }}>{projectId ? 'Ready for your next review' : 'In your workspace'}</small></div><div className="metric-grid" aria-hidden="true" /></section><section className="metric-card"><div><span className="metric-label">{projectId ? 'Your access' : 'Shared with you'}</span><strong className="metric-value" style={projectId ? { fontSize: '2rem' } : undefined}>{projectId ? role.toLowerCase() : String(items.filter(item => item.role && item.role !== 'OWNER').length).padStart(2, '0')}</strong><small style={{ display: 'block', marginTop: 8 }}>{projectId ? 'Project permissions' : 'Room for collaboration'}</small></div><div className="metric-ring" aria-hidden="true">↗</div></section></div>}
    {projectId && available && <><small>Your role: {role.toLowerCase()}</small><nav className="project-tabs" aria-label="Project sections"><button className={tab === 'assets' ? '' : 'secondary'} aria-pressed={tab === 'assets'} onClick={() => setTab('assets')}>Assets</button><button className={tab === 'activity' ? '' : 'secondary'} aria-pressed={tab === 'activity'} onClick={() => setTab('activity')}>Activity</button><button className={tab === 'team' ? '' : 'secondary'} aria-pressed={tab === 'team'} onClick={() => setTab('team')}>Team</button></nav></>}
    {loading && <p role="status">Loading…</p>}
    {error && <p role="alert" className="error">{error}</p>}
    {available && projectId && tab === 'team' ? <ProjectTeam projectId={projectId} owner={role === 'OWNER'} /> : available && projectId && tab === 'activity' ? <ProjectActivity key={projectId} projectId={projectId} assets={items} /> : available && <>{(!projectId || role !== 'VIEWER') && <form className="create" onSubmit={create}>
      <label>{projectId ? 'New asset' : 'New project'}<input name="name" placeholder={projectId ? 'Asset name' : 'Project name'} required maxLength={200} pattern=".*\S.*" /></label>
      <button disabled={busy}>{busy ? 'Creating…' : projectId ? 'Add asset' : 'Create project'}</button>
    </form>}
    {items.length === 0 ? <p>{projectId ? 'No assets yet. Add the first asset above.' : 'No projects yet. Create your first project above.'}</p> :
      <ul className="items">{items.map(item => <li key={item.id}><Link href={projectId ? `/projects/${projectId}/assets/${item.id}` : `/projects/${item.id}`}>{item.name} <span>{!projectId && item.role ? item.role.toLowerCase() : '→'}</span></Link></li>)}</ul>}
    </>}
  </main>;
}
