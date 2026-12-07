'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
type Event = { id: string; actor: { name: string; type: 'user' | 'client' }; action: string; description: string; target: { assetId: string | null; assetName: string | null; versionNumber: number | null; pinNumber: number | null }; time: string };
function relativeTime(time: string, now: number) {
  const seconds = Math.max(0, Math.floor((now - new Date(time).getTime()) / 1000));
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}
export function ProjectActivity({ projectId, assets }: { projectId: string; assets: { id: string; name: string }[] }) {
  const [events, setEvents] = useState<Event[]>([]);
  const [assetId, setAssetId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    setEvents([]); setLoading(true); setError('');
    async function load() {
      try {
        const result = await api<Event[]>(`/projects/${projectId}/activity${assetId ? `?assetId=${assetId}` : ''}`);
        if (active) { setEvents(result); setError(''); setNow(Date.now()); }
      } catch (e) { if (active) setError(e instanceof Error ? e.message : 'Could not load activity.'); }
      finally { if (active) { setLoading(false); timer = setTimeout(load, 5000); } }
    }
    void load();
    return () => { active = false; clearTimeout(timer); };
  }, [projectId, assetId]);
  return <section aria-label="Project activity">
    <div className="version-controls"><label>Filter by asset<select value={assetId} onChange={event => setAssetId(event.target.value)}><option value="">All assets</option>{assets.map(asset => <option key={asset.id} value={asset.id}>{asset.name}</option>)}</select></label><small>Newest first · Updates automatically</small></div>
    {loading && <p role="status">Loading activity…</p>}
    {error && <p role="alert" className="error">{error} Retrying automatically.</p>}
    {!loading && !error && !events.length && <p>No activity yet{assetId ? ' for this asset' : ''}.</p>}
    <ol className="activity-timeline">{events.map(event => <li key={event.id} data-action={event.action}>
      <p><strong>{event.actor.name}{event.actor.type === 'client' ? ' (client)' : ''}</strong> {event.description}</p>
      <div className="activity-detail">{event.target.assetId && <Link href={`/projects/${projectId}/assets/${event.target.assetId}`}>{event.target.assetName}</Link>}<time dateTime={event.time} title={new Date(event.time).toLocaleString()}>{relativeTime(event.time, now)}</time></div>
    </li>)}</ol>
  </section>;
}
