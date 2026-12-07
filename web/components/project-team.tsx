'use client';
import { FormEvent, useEffect, useState } from 'react';
import { Avatar } from './avatar';
import { api } from '../lib/api';
type Member = { id: string; name: string; email: string; avatarUrl?: string | null; role: 'OWNER' | 'EDITOR' | 'VIEWER' };
export function ProjectTeam({ projectId, owner }: { projectId: string; owner: boolean }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState('');
  useEffect(() => {
    let active = true;
    api<Member[]>(`/projects/${projectId}/members`).then(result => { if (active) setMembers(result); }).catch(e => { if (active) setError(e.message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [projectId]);
  async function mutate(method: string, suffix: string, body?: object) {
    setBusy(true); setError(''); setStatus('');
    try {
      await api(`/projects/${projectId}/members${suffix}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
      setMembers(await api<Member[]>(`/projects/${projectId}/members`));
      window.dispatchEvent(new Event('redline-team-updated'));
      setStatus('Team updated.');
      return true;
    } catch (e) { setError((e as Error).message); return false; }
    finally { setBusy(false); }
  }
  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const values = new FormData(form);
    if (await mutate('POST', '', { email: values.get('email'), role: values.get('role') })) form.reset();
  }
  return <section aria-label="Project team">
    <p>Editors upload images, create assets and manage feedback. Viewers can view assets, versions, comparisons and activity. Only the owner manages the team and client share links.</p>
    {owner && <form className="create" onSubmit={add}><label>Teammate email<input name="email" type="email" required maxLength={254} disabled={busy} /></label><label>Role<select aria-label="Role" name="role" defaultValue="EDITOR" disabled={busy}><option value="EDITOR">Editor</option><option value="VIEWER">Viewer</option></select></label><small>Your teammate must register an account first. Access is granted immediately; no invitation email is sent.</small><button disabled={busy}>Add team member</button></form>}
    {loading && <p role="status">Loading team…</p>}
    {error && <p role="alert" className="error">{error}</p>}
    {status && <p role="status">{status}</p>}
    <ul className="team-list">{members.map(member => <li key={member.id}><div className="member-identity"><Avatar name={member.name} src={member.avatarUrl} size={48} /><div><strong>{member.name}</strong><small>{member.email}</small></div></div>
      {owner && member.role !== 'OWNER' ? <div className="team-actions"><label>Role for {member.name}<select aria-label={`Role for ${member.name}`} value={member.role} disabled={busy} onChange={event => void mutate('PATCH', `/${member.id}`, { role: event.target.value })}><option value="EDITOR">Editor</option><option value="VIEWER">Viewer</option></select></label><button className="secondary" disabled={busy} onClick={() => void mutate('DELETE', `/${member.id}`)} aria-label={`Remove ${member.name}`}>Remove</button></div> : <span>{member.role.toLowerCase()}</span>}
    </li>)}</ul>
  </section>;
}
