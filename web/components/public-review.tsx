'use client';
import { FormEvent, MouseEvent, useEffect, useRef, useState } from 'react';
type Comment = { id: string; body: string; clientName: string | null; author: { name: string } | null };
type Pin = { id: string; x: number; y: number; resolvedAt: string | null; comments: Comment[] };
type Version = { id: string; number: number; status: string; thumbnailUrl: string | null; imageUrl: string | null; approvedByName: string | null; pins: Pin[] };
type Review = { asset: { id: string; name: string }; versions: Version[] };
export function PublicReview({ token }: { token: string }) {
  const [data, setData] = useState<Review | null>(null);
  const [name, setName] = useState('');
  const [nameDraft, setNameDraft] = useState('');
  const [versionId, setVersionId] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [draft, setDraft] = useState<{ x: number; y: number; body: string } | null>(null);
  const [reply, setReply] = useState('');
  const [error, setError] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [imageReady, setImageReady] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);
  const version = data?.versions.find(item => item.id === versionId) ?? data?.versions[0];
  const selected = version?.pins.find(pin => pin.id === selectedId);
  const locked = version?.status === 'APPROVED';
  const writable = !!version && ['READY', 'IN_REVIEW'].includes(version.status);
  async function request<T>(suffix = '', body?: unknown): Promise<T> {
    const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3002'}/review/${encodeURIComponent(token)}${suffix}`, {
      method: body ? 'POST' : 'GET', cache: 'no-store', referrerPolicy: 'no-referrer', headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      if (response.status === 404 && !suffix) setInvalid(true);
      throw new Error(Array.isArray(result?.message) ? result.message.join('. ') : result?.message ?? 'Could not load review. Please try again.');
    }
    return result;
  }
  async function refresh() { const result = await request<Review>(); setData(result); return result; }
  useEffect(() => {
    try { setName(localStorage.getItem(`review-name:${token}`) ?? ''); } catch {}
  }, [token]);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try { const result = await request<Review>(); if (active) { setData(result); setError(''); } }
      catch (e) { if (active) setError((e as Error).message); }
      if (active) timer = setTimeout(load, 3000);
    }
    if (!busy && !invalid) void load();
    return () => { active = false; clearTimeout(timer); };
  }, [token, busy, invalid]);
  useEffect(() => {
    const image = wrapper.current?.querySelector('img');
    setDraft(null); setReply(''); setSelectedId(''); setImageReady(!!image?.complete && image.naturalWidth > 0);
  }, [version?.id]);
  useEffect(() => { if (locked) setDraft(null); }, [locked]);
  function identify(event: FormEvent) {
    event.preventDefault();
    const value = nameDraft.trim();
    if (!value) return;
    try { localStorage.setItem(`review-name:${token}`, value); } catch {}
    setName(value);
  }
  function clickImage(event: MouseEvent<HTMLDivElement>) {
    if (!writable || busy || !imageReady) return;
    const rect = event.currentTarget.getBoundingClientRect();
    setDraft({ x: Math.max(0, Math.min(100, (event.clientX - rect.left) / rect.width * 100)), y: Math.max(0, Math.min(100, (event.clientY - rect.top) / rect.height * 100)), body: '' });
  }
  async function write(suffix: string, body: object) {
    setBusy(true); setError('');
    try { await request(suffix, { ...body, clientName: name }); await refresh(); setDraft(null); setReply(''); }
    catch (e) { setError((e as Error).message); try { await refresh(); } catch {} }
    finally { setBusy(false); }
  }
  if (invalid) return <main className="auth"><h1>Review unavailable</h1><p role="alert">This review link is invalid or expired. Ask the designer for a new link.</p></main>;
  if (!data) return <main>{error ? <p role="alert" className="error">{error}</p> : <p role="status">Loading review…</p>}</main>;
  if (!name) return <main className="auth"><h1>Review {data.asset.name}</h1><p>Enter your name so the designer knows who left feedback.</p><form onSubmit={identify}><label>Your name<input required maxLength={100} value={nameDraft} onChange={event => setNameDraft(event.target.value)} autoComplete="name" /></label><button disabled={!nameDraft.trim()}>Start review</button></form></main>;
  return <main className="review-page"><nav><span className="brand-mark">REDLINE / Client review</span><span>Reviewing as {name} <button className="secondary" disabled={busy} onClick={() => { setNameDraft(name); setName(''); }}>Change name</button></span></nav>
    <h1>{data.asset.name}</h1>
    {error && <p className="error" role="alert">{error}</p>}
    {version ? <>
      <div className="version-controls"><label>Version<select disabled={busy} value={version.id} onChange={event => setVersionId(event.target.value)}>{data.versions.map(item => <option value={item.id} key={item.id}>v{item.number} — {item.status.toLowerCase()}</option>)}</select></label>
        <button disabled={busy || !writable} onClick={() => void write('/approve', { versionId: version.id })}>Approve this version</button>
      </div>
      {locked && <p className="approved-badge" role="status">Approved by {version.approvedByName ?? 'reviewer'} · This version is locked</p>}
      {!writable && !locked && <p role="status">{version.status === 'PROCESSING' ? 'Processing image… This page updates automatically.' : 'This image is unavailable. Please contact the designer.'}</p>}
      {['READY', 'IN_REVIEW', 'APPROVED'].includes(version.status) && <div className="review-grid" key={version.id}><section aria-label="Image review">
        <div ref={wrapper} className="image-wrapper" data-testid="image-wrapper" onClick={clickImage}>
          {(version.thumbnailUrl ?? version.imageUrl) && <img src={(version.thumbnailUrl ?? version.imageUrl)!} alt={data.asset.name} draggable={false} onLoad={() => setImageReady(true)} onError={() => { setImageReady(false); setError('Image could not load. Reload to retry.'); }} />}
          {imageReady && version.pins.map((pin, index) => <button className={`image-pin ${pin.resolvedAt ? 'resolved' : ''}`} key={pin.id} aria-label={`Pin ${index + 1}`} aria-pressed={selectedId === pin.id} style={{ left: `${pin.x}%`, top: `${pin.y}%`, transform: 'translate(-50%, -50%)' }} onClick={event => { event.stopPropagation(); setSelectedId(pin.id); setDraft(null); setReply(''); }}>{index + 1}</button>)}
          {imageReady && draft && writable && <span className="image-pin draft-pin" style={{ left: `${draft.x}%`, top: `${draft.y}%`, transform: 'translate(-50%, -50%)' }}>{version.pins.length + 1}</span>}
        </div>
        <button className="secondary keyboard-pin" disabled={busy || !writable || !imageReady} onClick={() => setDraft({ x: 50, y: 50, body: '' })}>Add pin at center</button>
        {draft && writable && <form className="create" onSubmit={event => { event.preventDefault(); void write('/pins', { ...draft, versionId: version.id }); }}><label>Comment<textarea autoFocus required maxLength={5000} value={draft.body} onChange={event => setDraft({ ...draft, body: event.target.value })} /></label><div className="actions"><button disabled={busy || !draft.body.trim()}>Post comment</button><button className="secondary" type="button" disabled={busy} onClick={() => setDraft(null)}>Cancel</button></div></form>}
      </section><aside className="pin-panel" aria-label="Feedback"><h2>Feedback <small>({version.pins.length})</small></h2>
        {!version.pins.length && <p>No feedback yet. Click the image to add a pin.</p>}
        <ol className="pin-list">{version.pins.map((pin, index) => <li key={pin.id}><button disabled={busy} className={selectedId === pin.id ? 'selected' : ''} onClick={() => { setSelectedId(pin.id); setDraft(null); setReply(''); }}><strong>Pin {index + 1} · {pin.resolvedAt ? 'Resolved' : 'Open'}</strong><span>{pin.comments[0]?.body}</span></button></li>)}</ol>
        {selected && <section className="thread" aria-label="Pin thread">{selected.comments.map(comment => <article key={comment.id}><strong>{comment.clientName ?? comment.author?.name ?? 'Reviewer'}</strong><p>{comment.body}</p></article>)}<form onSubmit={event => { event.preventDefault(); void write('/comments', { pinId: selected.id, body: reply }); }}><label>Reply<textarea disabled={busy || !writable} required maxLength={5000} value={reply} onChange={event => setReply(event.target.value)} /></label><button disabled={busy || !writable || !reply.trim()}>Add reply</button></form></section>}
      </aside></div>}
    </> : <p>The designer has not uploaded an image yet.</p>}
  </main>;
}
