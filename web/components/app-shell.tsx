'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { Avatar } from './avatar';
import { ProfilePanel, type Profile } from './profile-panel';
import { api, TOKEN_KEY } from '../lib/api';

function Icon({ type }: { type: 'grid' | 'folder' | 'team' | 'activity' | 'exit' }) {
  const paths = { grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z', folder: 'M3 7V5a1 1 0 0 1 1-1h5l2 3h9a1 1 0 0 1 1 1v11H3z', team: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M16 4a4 4 0 0 1 0 8 M22 21v-2a4 4 0 0 0-3-3.87 M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0', activity: 'M3 12h4l3-8 4 16 3-8h4', exit: 'M9 21H3V3h6 M14 8l5 4-5 4 M8 12h11' };
  return <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[type]} /></svg>;
}
export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [teamRevision, setTeamRevision] = useState(0);
  useEffect(() => { const refresh = () => setTeamRevision(value => value + 1); window.addEventListener('redline-team-updated', refresh); return () => window.removeEventListener('redline-team-updated', refresh); }, []);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [members, setMembers] = useState<Profile[]>([]);
  const [editing, setEditing] = useState(false);
  useEffect(() => { if (pathname.startsWith('/projects')) { api<Profile>('/auth/me').then(setProfile).catch(() => {}); const id = pathname.split('/')[2]; if (id) api<Profile[]>(`/projects/${id}/members`).then(setMembers).catch(() => setMembers([])); else setMembers([]); } }, [pathname, teamRevision]);
  const [section, setSection] = useState('assets');
  useEffect(() => {
    setSection(new URLSearchParams(window.location.search).get('section') ?? 'assets');
    const change = (event: Event) => setSection((event as CustomEvent<string>).detail);
    window.addEventListener('redline-section', change);
    return () => window.removeEventListener('redline-section', change);
  }, [pathname]);
  if (!pathname.startsWith('/projects')) return <>{children}</>;
  const projectId = pathname.split('/')[2];
  function openSection(event: React.MouseEvent<HTMLAnchorElement>, next: string) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0 || pathname !== `/projects/${projectId}`) return;
    event.preventDefault();
    window.history.pushState(null, '', next === 'assets' ? pathname : `${pathname}?section=${next}`);
    window.dispatchEvent(new CustomEvent('redline-navigate', { detail: next }));
    setSection(next);
  }
  return <div className="app-shell"><aside className="icon-rail" aria-label="Quick navigation"><Link className="rail-logo" href="/projects" aria-label="Redline projects">&#9889;</Link><Link href="/projects" aria-label="All projects"><Icon type="grid" /></Link>{projectId && <><Link href={`/projects/${projectId}`} aria-label="Assets" onClick={event => openSection(event, 'assets')}><Icon type="folder" /></Link><Link href={`/projects/${projectId}?section=team`} aria-label="Team" onClick={event => openSection(event, 'team')}><Icon type="team" /></Link></>}<button className="rail-profile" onClick={() => setEditing(true)} aria-label="Edit your profile"><Avatar name={profile?.name || "You"} src={profile?.avatarUrl} size={29} /></button></aside><aside className="workspace-sidebar">
    <Link className="sidebar-brand" href="/projects"><span className="redline-symbol" aria-hidden="true">✣</span>Redline<span className="workspace-avatar" aria-hidden="true">R</span></Link>
    <div className="sidebar-switch"><span>Navigation</span><span>Studio</span></div><div className="sidebar-label">YOUR CREATIVE SPACE</div>
    <nav className="sidebar-nav" aria-label="Workspace navigation">
      <Link href="/projects" aria-current={!projectId ? 'page' : undefined}><Icon type="grid" />All projects</Link>
      {projectId && <><Link href={`/projects/${projectId}`} onClick={event => openSection(event, 'assets')} aria-current={section === 'assets' ? 'page' : undefined}><Icon type="folder" />Project assets</Link><Link href={`/projects/${projectId}?section=activity`} onClick={event => openSection(event, 'activity')} aria-current={section === 'activity' ? 'page' : undefined}><Icon type="activity" />Activity</Link><Link href={`/projects/${projectId}?section=team`} onClick={event => openSection(event, 'team')} aria-current={section === 'team' ? 'page' : undefined}><Icon type="team" />Team members</Link></>}
    </nav>
    <div className="sidebar-note"><span className="note-art" aria-hidden="true">&#10035;</span><strong>A little more in sync.</strong><p>Every version. Every voice.<br />One shared direction.</p><Link href="/projects">Explore your projects &#8599;</Link></div>
    <button className="sidebar-logout" onClick={() => { localStorage.removeItem(TOKEN_KEY); router.replace('/login'); }}><Icon type="exit" />Log out</button>
    <small className="sidebar-footer">REDLINE / DESIGN WORKSPACE</small>
  </aside><div className="workspace-content"><div className="workspace-topbar"><span>Workspace <span className="breadcrumb-divider">/</span> {projectId ? 'Project' : 'All projects'}</span><div className="topbar-people"><div className="avatar-stack">{members.slice(0,4).map(member => <Avatar key={member.id} name={member.name} src={member.avatarUrl} size={30} />)}</div>{projectId && <Link className="people-add" onClick={event => openSection(event, 'team')} href={`/projects/${projectId}?section=team`} aria-label="Manage project team">+</Link>}<button className="profile-trigger" onClick={() => setEditing(true)}><Avatar name={profile?.name || 'You'} src={profile?.avatarUrl} size={30} /><span>{profile?.name || 'Your profile'}</span></button></div></div>{children}</div>{editing && <ProfilePanel close={() => setEditing(false)} saved={next => { setProfile(next); setMembers(current => current.map(member => member.id === next.id ? { ...member, ...next } : member)); }} />}</div>;
}
