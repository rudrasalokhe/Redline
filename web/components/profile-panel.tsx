'use client';
import { useEffect, useState, useRef, type FormEvent } from 'react';
import { api } from '../lib/api';
import { Avatar } from './avatar';
export type Profile = { id: string; name: string; email: string; avatarUrl?: string | null };
export function ProfilePanel({ close, saved }: { close: () => void; saved: (profile: Profile) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<Profile>('/auth/me').then(setProfile).catch(e => setError(e.message)); }, []);
  async function photo(file?: File) {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) { setError('Choose a JPEG, PNG or WebP photo under 10 MB.'); return; }
    try {
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 160;
      const context = canvas.getContext('2d')!; const side = Math.min(bitmap.width, bitmap.height);
      context.drawImage(bitmap, (bitmap.width-side)/2, (bitmap.height-side)/2, side, side, 0, 0, 160, 160); bitmap.close();
      setProfile(p => p ? { ...p, avatarUrl: canvas.toDataURL('image/webp', .8) } : p); setError('');
    } catch { setError('Unable to read this image. Try another photo.'); }
  }
  async function submit(event: FormEvent) {
    event.preventDefault(); if (!profile) return; setBusy(true); setError('');
    try { const result = await api<Profile>('/auth/me', { method: 'PATCH', body: JSON.stringify({ name: profile.name, avatarUrl: profile.avatarUrl || '' }) }); saved(result); close(); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return <dialog ref={dialog} className="profile-dialog" onCancel={close} aria-labelledby="profile-title"><div className="dialog-heading"><h2 id="profile-title">Your profile</h2><button className="secondary" onClick={close} aria-label="Close profile">Close</button></div><p>A familiar face makes teamwork feel closer.</p>{profile && <form onSubmit={submit}><div className="profile-photo"><Avatar name={profile.name} src={profile.avatarUrl} size={80} /><label>Profile picture<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => void photo(e.target.files?.[0])} /></label></div><button type="button" className="secondary" onClick={() => setProfile({ ...profile, avatarUrl: '' })}>Remove photo</button><label>Display name<input required maxLength={100} value={profile.name} onChange={e => setProfile({ ...profile, name: e.target.value })} /></label><label>Email<input value={profile.email} readOnly /></label><button disabled={busy}>{busy ? 'Saving...' : 'Save profile'}</button></form>}{error && <p className="error" role="alert">{error}</p>}</dialog>;
}
