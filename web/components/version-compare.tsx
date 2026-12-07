'use client';
import { PointerEvent, useEffect, useState } from 'react';
import { api } from '../lib/api';
type Image = { id: string; number: number; imageUrl: string; width: number | null; height: number | null };
type Comparison = { a: Image; b: Image; olderVersion: number; pinCounts: { open: number; resolved: number; total: number } };
export function VersionCompare({ assetId, versions }: { assetId: string; versions: { id: string; number: number }[] }) {
  const [a, setA] = useState(versions[1].number);
  const [b, setB] = useState(versions[0].number);
  const [data, setData] = useState<Comparison | null>(null);
  const [error, setError] = useState('');
  const [position, setPosition] = useState(50);
  const [loaded, setLoaded] = useState<string[]>([]);
  useEffect(() => {
    let active = true;
    setData(null); setError(''); setLoaded([]);
    api<Comparison>(`/assets/${assetId}/compare?a=${a}&b=${b}`).then(result => { if (active) setData(result); }).catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [assetId, a, b]);
  function move(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    setPosition(Math.max(0, Math.min(100, (event.clientX - bounds.left) / bounds.width * 100)));
  }
  return <section aria-label="Version comparison" className="version-comparison">
    <div className="version-controls">
      <label>First version<select value={a} onChange={event => setA(Number(event.target.value))}>{versions.map(v => <option key={v.id} value={v.number}>v{v.number}</option>)}</select></label>
      <label>Second version<select value={b} onChange={event => setB(Number(event.target.value))}>{versions.map(v => <option key={v.id} value={v.number}>v{v.number}</option>)}</select></label>
    </div>
    {error && <p role="alert" className="error">{error}</p>}
    {!data && !error && <p role="status">Loading comparison…</p>}
    {data && <>
      <p>{data.pinCounts.resolved} of {data.pinCounts.total} comments from v{data.olderVersion} resolved <small>({data.pinCounts.open} open)</small></p>
      <div className="compare-canvas" data-testid="compare-canvas" style={{ aspectRatio: `${data.a.width ?? 4} / ${data.a.height ?? 3}` }}
        onPointerDown={event => { if (event.button !== 0) return; event.currentTarget.setPointerCapture(event.pointerId); move(event); }}
        onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) move(event); }}
        onPointerUp={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }}>
        <img key={`b-${data.b.id}`} src={data.b.imageUrl} alt={`Version ${data.b.number} comparison`} draggable={false} onLoad={() => setLoaded(ids => [...ids, data.b.id])} onError={() => setError('Comparison image could not load. Try selecting the versions again.')} />
        <img key={`a-${data.a.id}`} className="compare-top" src={data.a.imageUrl} alt={`Version ${data.a.number} comparison`} draggable={false} style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }} onLoad={() => setLoaded(ids => [...ids, data.a.id])} onError={() => setError('Comparison image could not load. Try selecting the versions again.')} />
        <span className="compare-badge left">v{data.a.number}</span><span className="compare-badge right">v{data.b.number}</span>
        <div className="compare-divider" style={{ left: `${position}%` }}><span>↔</span></div>
        <input className="compare-range" type="range" aria-label="Comparison slider" min={0} max={100} value={position} onChange={event => setPosition(Number(event.target.value))} />
      </div>
      {loaded.length < 2 && !error && <p role="status">Loading images…</p>}
      <small>Drag to compare, or focus the slider and use the arrow keys. Images fit the same canvas; different proportions may leave empty space.</small>
    </>}
  </section>;
}
