import { useEffect, useRef, useState } from 'react';
import { createClient, createFlight, uploadFile } from '../lib/api';
import type { Client, Flight } from '../lib/types';
import { Icon } from './ui';
import { checkClickUp, parseClickUp } from './ClickUpPanel';
import { supabase } from '../lib/supabase';
import { FigmaFields, figmaFields } from './Manage';

export default function NewFlightModal({ clients, defaultClient, workspaceId, onClose, onCreated }:
  { clients: Client[]; defaultClient?: string; workspaceId: string; onClose: () => void; onCreated: (f: Flight) => void }) {
  const [kind, setKind] = useState<'website' | 'upload'>('website');
  const [url, setUrl] = useState(''); const [title, setTitle] = useState('');
  const [clientId, setClientId] = useState(defaultClient ?? clients[0]?.id ?? '__new');
  const [newClient, setNewClient] = useState(''); const [file, setFile] = useState<File | null>(null);
  const [deadline, setDeadline] = useState(() => { const d = new Date(Date.now() + 3 * 86400000); return d.toISOString().slice(0, 10); });
  const [cuUrl, setCuUrl] = useState(''); const [cuToken, setCuToken] = useState(''); const [hasCu, setHasCu] = useState<boolean | null>(null);
  useEffect(() => { supabase.rpc('has_clickup', { p_ws: workspaceId }).then(({ data }) => setHasCu(!!data)); }, [workspaceId]);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [fd, setFd] = useState(''); const [fm, setFm] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(null); setBusy(true);
    try {
      let cid = clientId;
      if (cid === '__new') { if (!newClient.trim()) throw new Error('Name the client.'); cid = (await createClient(newClient.trim(), kind === 'website' ? url : undefined, workspaceId)).id; }
      let fileUrl: string | null = null;
      if (kind === 'upload') { if (!file) throw new Error('Choose a file to upload.'); fileUrl = await uploadFile(file, 'uploads', file.name.split('.').pop() || 'bin'); }
      let u = url.trim(); if (kind === 'website') { if (!u) throw new Error('Add the site URL.'); if (!/^https?:\/\//.test(u)) u = 'https://' + u; }
      const fig = figmaFields(fd, fm);
      const cu = cuUrl.trim() ? parseClickUp(cuUrl) : null;
      if (cuUrl.trim() && !cu) throw new Error('That doesn’t look like a ClickUp task link.');
      if (cu && !hasCu) { if (!cuToken.trim()) throw new Error('Add your ClickUp API token to link the task.'); await checkClickUp(cuToken, cu); const { error } = await supabase.rpc('set_clickup_token', { p_ws: workspaceId, p_token: cuToken.trim() }); if (error) throw error; }
      const f = await createFlight({ client_id: cid, kind, title: title.trim() || (kind === 'website' ? new URL(u).hostname : file!.name), url: kind === 'website' ? u : null, file_url: fileUrl, file_type: file?.type ?? null, deadline,
        ...(fig.figma_file_key ? fig : {}), ...(cu ? { clickup_task_id: cu.id, clickup_team_id: cu.team, clickup_task_url: cuUrl.trim() } : {}) });
      onCreated(f);
    } catch (e: any) { setErr(e.message ?? 'Could not start the flight.'); } finally { setBusy(false); }
  }

  return (
    <div className="scrim" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <form className="modal" onSubmit={submit}>
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <div className="col grow" style={{ gap: 6 }}><span className="eyebrow">New flight</span><h2>Start a new flight.</h2></div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
        </div>
        <div className="row" style={{ gap: 12, alignItems: 'stretch' }}>
          <button type="button" className={`choice ${kind === 'website' ? 'on' : ''}`} onClick={() => setKind('website')}>
            <Icon name="desktop" size={22} /><span className="medium">Website</span><span className="caption muted">Check a live site, staging or Shopify draft theme</span></button>
          <button type="button" className={`choice ${kind === 'upload' ? 'on' : ''}`} onClick={() => setKind('upload')}>
            <Icon name="upload" size={22} /><span className="medium">Upload</span><span className="caption muted">Images, PDFs or design exports for static review</span></button>
        </div>
        {kind === 'website'
          ? <div className="field"><label>Site URL</label><input value={url} onChange={e => setUrl(e.target.value)} placeholder="https://brand.com/?preview_theme_id=…" autoFocus /></div>
          : <div className="dropzone" onClick={() => fileRef.current?.click()} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) setFile(f); }}>
              <Icon name="upload" size={24} /><span className="medium">{file ? file.name : 'Drop a file or click to choose'}</span><span className="caption muted">PNG, JPG, WEBP or PDF</span>
              <input ref={fileRef} type="file" hidden accept="image/*,application/pdf" onChange={e => setFile(e.target.files?.[0] ?? null)} />
            </div>}
        <div className="row" style={{ gap: 24, alignItems: 'flex-start' }}>
          <div className="field grow"><label>Client</label>
            <select value={clientId} onChange={e => setClientId(e.target.value)}>
              {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}<option value="__new">+ New client…</option>
            </select>
            {clientId === '__new' && <input value={newClient} onChange={e => setNewClient(e.target.value)} placeholder="Client name" style={{ marginTop: 8 }} />}
          </div>
          <div className="field grow"><label>Flight name</label><input value={title} onChange={e => setTitle(e.target.value)} placeholder="Homepage redesign" /></div>
        </div>
        <div className="row" style={{ gap: 24, alignItems: 'flex-start' }}>
          <div className="field grow"><label>Launch window</label><input type="date" value={deadline} onChange={e => setDeadline(e.target.value)} /></div>
          <div className="field grow"><label>ClickUp task (optional)</label><input value={cuUrl} onChange={e => setCuUrl(e.target.value)} placeholder="https://app.clickup.com/t/…" /></div>
        </div>
        <FigmaFields desktop={fd} mobile={fm} setDesktop={setFd} setMobile={setFm} />
        {cuUrl.trim() && hasCu === false && <div className="field"><label>ClickUp API token</label>
          <input type="password" value={cuToken} onChange={e => setCuToken(e.target.value)} placeholder="pk_…" autoComplete="off" />
          <span className="caption muted">One-time setup for your workspace. In ClickUp: avatar → Settings → Apps → API Token. Stored encrypted.</span></div>}
        <div className="note" style={{ alignItems: 'flex-start' }}><Icon name="check" size={18} />
          <div className="col grow" style={{ gap: 6 }}>
            <span className="small medium">{cuUrl.trim() ? 'This flight will report to ClickUp.' : 'Why add a ClickUp task?'}</span>
            <span className="caption muted">Each flight links to its own task, so the team never has to chase feedback. The flight link, every client check, voice note (with its transcript), reply and Go / No-go is posted straight into the task’s activity.</span>
            {kind === 'website' && <span className="caption muted">Works with any site, including Shopify draft themes. Nothing to install.</span>}
          </div></div>
        {err && <span className="small" style={{ color: 'var(--plum)' }}>{err}</span>}
        <div className="row" style={{ gap: 12 }}><span className="spacer" />
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy}>{busy ? 'Launching…' : 'Start flight'}</button></div>
      </form>
    </div>
  );
}
