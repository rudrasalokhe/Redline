'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, MouseEvent, useEffect, useRef, useState } from 'react';
import { api, TOKEN_KEY } from '../lib/api';
import { uploadFile } from '../lib/upload';
import { VersionCompare } from './version-compare';
type Comment = { id: string; body: string; author: { name: string } | null; clientName?: string | null; createdAt: string };
type Pin = { id: string; x: number; y: number; resolvedAt: string | null; comments: Comment[]; pending?: boolean };
type Version = { id: string; number: number; imageUrl: string | null; thumbnailUrl: string | null; status: 'PROCESSING' | 'READY' | 'FAILED' | 'IN_REVIEW' | 'APPROVED'; processingError: string | null };
type Asset = { role: 'OWNER' | 'EDITOR' | 'VIEWER'; id: string; name: string; projectId: string; versions: Version[] };
type Draft = { x: number; y: number; body: string };
export function AssetReview({ projectId, assetId }: { projectId: string; assetId: string }) {
  const router = useRouter();
  const [asset, setAsset] = useState<Asset | null>(null);
  const [version, setVersion] = useState<Version | null>(null);
  const [versions, setVersions] = useState<Version[]>([]);
  const [comparing, setComparing] = useState(false);
  const [pinsLoading, setPinsLoading] = useState(false);
  const selectionRequest = useRef(0);
  const [pins, setPins] = useState<Pin[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [reply, setReply] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [imageReady, setImageReady] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [uploadStage, setUploadStage] = useState('');
  const [progress, setProgress] = useState(0);
  const [pollError, setPollError] = useState('');
  const [shareUrl, setShareUrl] = useState('');
  const [shareStatus, setShareStatus] = useState('');
  const uploadAbort = useRef<AbortController | null>(null);
  const uploaded = useRef<{ file: File; fileKey: string } | null>(null);
  const wrapper = useRef<HTMLDivElement>(null);
  const selected = pins.find(pin => pin.id === selectedId);
  const displayedImage = version?.thumbnailUrl ?? version?.imageUrl;
  const locked = version?.status === 'APPROVED';
  const readOnly = locked || asset?.role === 'VIEWER';
  useEffect(() => () => { uploadAbort.current?.abort(); }, []);
  useEffect(() => {
    if (!localStorage.getItem(TOKEN_KEY)) { router.replace('/login'); return; }
    let active = true;
    (async () => {
      try {
        const [data, all] = await Promise.all([api<Asset>(`/assets/${assetId}`), api<Version[]>(`/assets/${assetId}/versions`)]);
        if (data.projectId !== projectId) throw new Error('Asset not found in this project.');
        const latest = all[0] ?? null;
        if (active) { setAsset(data); setVersions(all); setVersion(latest); }
      } catch (e) { if (active) setError(message(e)); }
      finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, [assetId, projectId, router]);
  useEffect(() => {
    const request = ++selectionRequest.current;
    const image = wrapper.current?.querySelector('img');
    setPins([]); setSelectedId(null); setDraft(null); setReply(''); setImageReady(!!image?.complete && image.naturalWidth > 0); setImageError(false);
    if (!version) return;
    setPinsLoading(true);
    api<Pin[]>(`/versions/${version.id}/pins`).then(loaded => {
      if (request === selectionRequest.current) { setPins(loaded); setSelectedId(loaded[0]?.id ?? null); }
    }).catch(e => { if (request === selectionRequest.current) setError(message(e)); })
      .finally(() => { if (request === selectionRequest.current) setPinsLoading(false); });
    return () => { selectionRequest.current++; };
  }, [version?.id]);
  useEffect(() => {
    if (!asset || busy) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const [all, access, feedback] = await Promise.all([
          api<Version[]>(`/assets/${assetId}/versions`),
          api<{ role: Asset['role'] }>(`/projects/${projectId}`),
          version ? api<Pin[]>(`/versions/${version.id}/pins`) : Promise.resolve([] as Pin[]),
        ]);
        if (active) {
          setVersions(all);
          setAsset(previous => previous ? { ...previous, role: access.role } : previous);
          if (access.role === 'VIEWER') setDraft(null);
          const latest = all.find(item => item.id === version?.id);
          if (latest) setVersion(latest);
          setPins(feedback);
          if (latest?.status === 'APPROVED') setDraft(null);
          setPollError('');
        }
      } catch { if (active) setPollError('Could not check processing status. Retrying…'); }
      if (active) timer = setTimeout(poll, 2000);
    }
    timer = setTimeout(poll, 2000);
    return () => { active = false; clearTimeout(timer); };
  }, [assetId, version?.id, !!asset, busy]);
  async function share() {
    setBusy(true); setError(''); setShareStatus('');
    try {
      const result = await api<{ url: string }>(`/assets/${assetId}/share`, { method: 'POST' });
      setShareUrl(result.url);
      try { await navigator.clipboard.writeText(result.url); setShareStatus('Link copied. Expires in 7 days.'); }
      catch { setShareStatus('Copy the link below. Expires in 7 days.'); }
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  function message(e: unknown) { return e instanceof Error ? e.message : 'Something went wrong. Please try again.'; }
  async function addVersion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const file = new FormData(form).get('image');
    if (!(file instanceof File) || !file.size) { setError('Choose an image first.'); return; }
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.type)) { setError('Choose a JPEG, PNG, WebP or AVIF image.'); return; }
    if (file.size > 20 * 1024 * 1024) { setError('Choose an image smaller than 20 MB.'); return; }
    setBusy(true); setError(''); setProgress(0);
    uploadAbort.current = new AbortController();
    try {
      let fileKey = uploaded.current?.file === file ? uploaded.current.fileKey : undefined;
      if (!fileKey) {
        setUploadStage('Preparing upload…');
        const signed = await api<{ uploadUrl: string; fileKey: string; headers: Record<string, string> }>('/versions/upload-url', { method: 'POST', body: JSON.stringify({ assetId, fileName: file.name, contentType: file.type, sizeBytes: file.size }), signal: uploadAbort.current.signal });
        setUploadStage('Uploading image…');
        await uploadFile(signed.uploadUrl, file, signed.headers, setProgress, uploadAbort.current.signal);
        fileKey = signed.fileKey; uploaded.current = { file, fileKey };
      }
      setUploadStage('Starting image processing…');
      const next = await api<Version>(`/assets/${assetId}/versions`, { method: 'POST', body: JSON.stringify({ fileKey }), signal: uploadAbort.current.signal });
      setVersions(previous => [next, ...previous.filter(item => item.id !== next.id)]); setComparing(false);
      setVersion(next); setPins([]); setSelectedId(null); setDraft(null); setReply(''); setImageReady(false); setImageError(false); form.reset();
      uploaded.current = null;
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); setUploadStage(''); }
  }
  function imageClick(event: MouseEvent<HTMLDivElement>) {
    if (!imageReady || busy || pinsLoading || readOnly || !wrapper.current) return;
    const rect = wrapper.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.max(0, Math.min(100, ((event.clientX - rect.left) / rect.width) * 100));
    const y = Math.max(0, Math.min(100, ((event.clientY - rect.top) / rect.height) * 100));
    setDraft({ x, y, body: '' }); setError('');
  }
  async function savePin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || !version || busy || readOnly) return;
    const snapshot = draft;
    const tempId = `pending-${crypto.randomUUID()}`;
    const optimistic: Pin = { id: tempId, x: snapshot.x, y: snapshot.y, resolvedAt: null, pending: true,
      comments: [{ id: tempId, body: snapshot.body.trim(), author: { name: 'You' }, createdAt: new Date().toISOString() }] };
    setPins(previous => [...previous, optimistic]); setSelectedId(tempId); setDraft(null); setBusy(true); setError('');
    try {
      const saved = await api<Pin>(`/versions/${version.id}/pins`, { method: 'POST', body: JSON.stringify(snapshot) });
      setPins(previous => previous.map(pin => pin.id === tempId ? saved : pin)); setSelectedId(saved.id);
    } catch (e) {
      setPins(previous => previous.filter(pin => pin.id !== tempId)); setSelectedId(null); setDraft(snapshot); setError(message(e));
    } finally { setBusy(false); }
  }
  async function addReply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selected || busy || readOnly) return;
    setBusy(true); setError('');
    try {
      const comment = await api<Comment>(`/pins/${selected.id}/comments`, { method: 'POST', body: JSON.stringify({ body: reply }) });
      setPins(previous => previous.map(pin => pin.id === selected.id ? { ...pin, comments: [...pin.comments, comment] } : pin)); setReply('');
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  async function toggle() {
    if (!selected || busy || readOnly) return;
    setBusy(true); setError('');
    try {
      const updated = await api<Pin>(`/pins/${selected.id}`, { method: 'PATCH', body: JSON.stringify({ resolved: !selected.resolvedAt }) });
      setPins(previous => previous.map(pin => pin.id === updated.id ? updated : pin));
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  function select(pin: Pin) { if (busy) return; setSelectedId(pin.id); setReply(''); setDraft(null); }
  return <main className="review-page"><nav><Link href={`/projects/${projectId}`}>← Project assets</Link><Link href="/projects">All projects</Link></nav>
    {loading ? <p role="status">Loading review…</p> : <>
      <h1>{asset?.name ?? 'Asset review'}</h1>
      {asset?.role === 'OWNER' && <button className="secondary" disabled={busy} onClick={share}>Share with client</button>}
      {shareUrl && <div className="share-link"><p role="status">{shareStatus}</p><label>Client review link<input readOnly value={shareUrl} onFocus={event => event.target.select()} /></label></div>}
      {locked && <p className="approved-badge" role="status">Approved · This version is locked</p>}
      {error && <p role="alert" className="error">{error}</p>}
      {asset && <>{asset.role !== 'VIEWER' && <form className="version-form" onSubmit={addVersion}>
        <label>{version ? 'New version image' : 'Image file'}<input name="image" type="file" accept="image/jpeg,image/png,image/webp,image/avif" required disabled={busy} /></label>
        <button disabled={busy}>{uploadStage ? 'Uploading…' : busy ? 'Saving…' : version ? 'Upload version' : 'Upload image'}</button>
      </form>}
      {asset.role === 'VIEWER' && <p>Viewer access ? You can view feedback and compare versions.</p>}
      <small>JPEG, PNG, WebP or AVIF · Up to 20 MB, 40 megapixels.</small>
      {!!versions.length && <div className="version-controls">
        <label>Version<select aria-label="Version" value={version?.id ?? ''} disabled={busy} onChange={event => { setError(''); setComparing(false); setVersion(versions.find(item => item.id === event.target.value) ?? null); }}>
          {versions.map(item => <option key={item.id} value={item.id}>v{item.number} — {item.status.toLowerCase()}</option>)}
        </select></label>
        <button className="secondary" disabled={busy || versions.filter(item => !['PROCESSING', 'FAILED'].includes(item.status)).length < 2} onClick={() => { setComparing(value => !value); setDraft(null); }}>{comparing ? 'Back to review' : 'Compare versions'}</button>
      </div>}
      {comparing && <VersionCompare assetId={assetId} versions={versions.filter(item => !['PROCESSING', 'FAILED'].includes(item.status))} />}
      {uploadStage && <div role="status" className="processing-state"><p>{uploadStage} {uploadStage === 'Uploading image…' ? `${progress}%` : ''}</p><progress aria-label="Upload progress" max={100} value={progress} /></div>}
      {version?.status === 'PROCESSING' && <div role="status" className="processing-state"><h2>Processing image…</h2><p>Creating your preview. This page updates automatically.</p>{pollError && <p>{pollError}</p>}</div>}
      {version?.status === 'FAILED' && <p role="alert" className="error">{version.processingError ?? 'Image processing failed. Please upload the image again.'}</p>}
      {!comparing && version && version.status !== 'PROCESSING' && version.status !== 'FAILED' ? <><p>Version {version.number} · Click the image to leave feedback.</p><div className="review-grid" key={version.id}><section aria-label="Image review">
        {displayedImage ? <div ref={wrapper} className="image-wrapper" data-testid="image-wrapper" onClick={imageClick}>
          {/* A plain image preserves the external URL and exact displayed image bounds. */}
          <img key={version.id} src={displayedImage} alt={asset.name} draggable={false} onLoad={() => { setImageReady(true); setImageError(false); }} onError={() => { setImageReady(false); setImageError(true); }} />
          {imageReady && pins.map((pin, index) => <button key={pin.id} type="button" aria-label={`Pin ${index + 1}${pin.resolvedAt ? ', resolved' : ''}`} aria-pressed={selectedId === pin.id}
            className={`image-pin ${pin.resolvedAt ? 'resolved' : ''} ${pin.pending ? 'pending' : ''}`} style={{ left: `${pin.x}%`, top: `${pin.y}%`, transform: 'translate(-50%, -50%)' }}
            onClick={event => { event.stopPropagation(); select(pin); }}>{index + 1}</button>)}
          {imageReady && draft && <><span className="image-pin draft-pin" style={{ left: `${draft.x}%`, top: `${draft.y}%`, transform: 'translate(-50%, -50%)' }}>{pins.length + 1}</span>
            <form className="pin-composer" style={{ left: `${draft.x}%`, top: `${draft.y}%`, transform: `translate(${draft.x > 50 ? '-100%' : '0'}, ${draft.y > 50 ? '-100%' : '0'})` }} onClick={event => event.stopPropagation()} onSubmit={savePin}>
              <label>Comment<textarea autoFocus required maxLength={5000} value={draft.body} onChange={event => setDraft({ ...draft, body: event.target.value })} /></label>
              <div className="actions"><button disabled={busy || !draft.body.trim()}>Post comment</button><button type="button" className="secondary" onClick={() => setDraft(null)}>Cancel</button></div>
            </form></>}
        </div> : <p>This version has no image URL. Add a new version above.</p>}
        {imageError && <p role="alert">Image could not load. Check that the URL points to an accessible image.</p>}
        {imageReady && <button className="secondary keyboard-pin" disabled={busy || pinsLoading || readOnly} onClick={() => setDraft({ x: 50, y: 50, body: '' })}>Add pin at center</button>}
      </section><aside className="pin-panel" aria-label="Feedback">
        <h2>Feedback <small>({pins.length})</small></h2>
        {pinsLoading ? <p role="status">Loading feedback…</p> : !pins.length && <p>No feedback yet. Click a spot on the image to start.</p>}
        <ol className="pin-list">{pins.map((pin, index) => <li key={pin.id}><button type="button" className={selectedId === pin.id ? 'selected' : ''} disabled={busy} onClick={() => select(pin)}>
          <strong>Pin {index + 1} · {pin.pending ? 'Saving…' : pin.resolvedAt ? 'Resolved' : 'Open'}</strong><span>{pin.comments[0]?.body}</span>
        </button></li>)}</ol>
        {selected && <section className="thread" aria-label="Pin thread"><h3>Pin {pins.findIndex(pin => pin.id === selected.id) + 1} · {selected.resolvedAt ? 'Resolved' : 'Open'}</h3>
          {selected.comments.map(comment => <article key={comment.id}><strong>{comment.clientName ?? comment.author?.name ?? 'Reviewer'}</strong><p>{comment.body}</p></article>)}
          <button className="secondary" disabled={busy || selected.pending || readOnly} onClick={toggle}>{selected.resolvedAt ? 'Reopen' : 'Resolve'}</button>
          <form onSubmit={addReply}><label>Reply<textarea disabled={readOnly} required maxLength={5000} value={reply} onChange={event => setReply(event.target.value)} /></label><button disabled={busy || selected.pending || readOnly || !reply.trim()}>Add reply</button></form>
        </section>}
      </aside></div></> : !version ? <p>Upload an image to start reviewing this asset.</p> : null}
      </>}
    </>}
  </main>;
}
