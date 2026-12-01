import { useEffect, useRef, useState } from 'react';
import { uploadFile } from '../lib/api';
import { fmt, useRecorder } from '../lib/voice';
import { Avatar, Icon, Wave } from './ui';

export type Draft = { body: string; voice_url?: string; voice_seconds?: number; transcript?: string; attachment_url?: string; visibility: 'everyone' | 'team' };

export default function Composer({ me, label, autoRecord, canTeam, style, onCancel, onSubmit, compact }:
  { me: string; label: string; autoRecord?: boolean; canTeam?: boolean; style?: React.CSSProperties; compact?: boolean;
    onCancel?: () => void; onSubmit: (d: Draft) => Promise<void> }) {
  const [body, setBody] = useState(''); const [file, setFile] = useState<File | null>(null);
  const [team, setTeam] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const r = useRecorder(); const fileRef = useRef<HTMLInputElement>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  useEffect(() => { if (autoRecord) r.start(); /* eslint-disable-next-line */ }, []);
  useEffect(() => { if (r.blob) { const u = URL.createObjectURL(r.blob); setAudioUrl(u); return () => URL.revokeObjectURL(u); } setAudioUrl(null); }, [r.blob]);

  async function post() {
    if (!body.trim() && !r.blob && !file) { setErr('Add a note, a voice note or a file.'); return; }
    setBusy(true); setErr(null);
    try {
      const d: Draft = { body: body.trim() || (r.blob ? 'Voice note' : ''), visibility: team ? 'team' : 'everyone' };
      if (r.blob) { d.voice_url = await uploadFile(r.blob, 'voice', r.blob.type.includes('mp4') ? 'm4a' : 'webm'); d.voice_seconds = r.seconds; d.transcript = r.transcript || undefined; }
      if (file) d.attachment_url = await uploadFile(file, 'attachments', file.name.split('.').pop() || 'bin');
      await onSubmit(d); setBody(''); setFile(null); r.reset();
    } catch (e: any) { setErr(e.message ?? 'Could not post.'); } finally { setBusy(false); }
  }

  if (r.recording) return (
    <div className={compact ? 'recorder' : 'composer recorder'} style={style} data-no-dust>
      <div className="row"><span className="rec-dot" /><span className="small medium grow">Recording {label}</span><span className="caption" style={{ color: 'var(--plum-300)' }}>{fmt(r.seconds)} / 2:00</span></div>
      <Wave levels={r.levels} />
      <div className="live"><div className="eyebrow" style={{ color: 'var(--plum-300)', marginBottom: 4 }}>Live transcript</div>{r.transcript || 'Listening…'}</div>
      <div className="row"><button className="btn sm" style={{ border: '1px solid var(--plum-300)', color: '#fff' }} onClick={() => { r.reset(); onCancel?.(); }}>Discard</button><span className="spacer" />
        <button className="btn sm" style={{ background: 'var(--white)', color: 'var(--navy)' }} onClick={r.stop}><Icon name="stop" size={14} />Stop and attach</button></div>
    </div>
  );

  return (
    <div className={compact ? 'col' : 'composer'} style={{ gap: 12, ...style }} data-no-dust>
      {!compact && <div className="row" style={{ gap: 10 }}><Avatar name={me} size="sm" /><span className="caption muted">{label}</span><span className="spacer" />
        {onCancel && <button className="icon-btn" onClick={onCancel} aria-label="Cancel"><Icon name="close" size={14} /></button>}</div>}
      <textarea autoFocus={!autoRecord} value={body} onChange={e => setBody(e.target.value)} placeholder={compact ? 'Reply, or record a voice note…' : 'Describe the change…'}
        onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) post(); }} style={compact ? { border: '1px solid var(--hairline)', borderRadius: 10, padding: 10, minHeight: 56, outline: 'none', resize: 'none' } : undefined} />
      {audioUrl && <div className="col" style={{ gap: 6 }}><audio src={audioUrl} controls style={{ width: '100%', height: 36 }} />{r.transcribing ? <span className="caption muted">Transcribing on your device…</span> : r.transcript && <span className="caption muted">“{r.transcript}”</span>}</div>}
      {r.error && <span className="caption" style={{ color: 'var(--plum)' }}>{r.error}</span>}
      {file && <div className="note" style={{ padding: '6px 10px' }}><Icon name="image" size={16} /><span className="caption grow">{file.name}</span><button className="icon-btn" onClick={() => setFile(null)}><Icon name="close" size={12} /></button></div>}
      {err && <span className="caption" style={{ color: 'var(--plum)' }}>{err}</span>}
      <div className="toolbar" style={compact ? { borderTop: 0, paddingTop: 0 } : undefined}>
        <button className="rec-btn" onClick={r.start} title="Record a voice note"><Icon name="mic" size={16} />{r.blob ? 'Re-record' : 'Record'}</button>
        <button className="icon-btn" onClick={() => fileRef.current?.click()} title="Attach a file"><Icon name="attach" size={18} /></button>
        <input ref={fileRef} type="file" hidden onChange={e => setFile(e.target.files?.[0] ?? null)} />
        {canTeam && <button className="row caption muted" style={{ gap: 4, padding: 6 }} onClick={() => setTeam(!team)} title="Who can see this"><Icon name={team ? 'lock' : 'eye'} size={14} />{team ? 'Team only' : 'Everyone'}</button>}
        <span className="spacer" />
        <button className="btn primary sm" onClick={post} disabled={busy || r.transcribing}>{busy ? 'Posting…' : compact ? 'Reply' : 'Post check'}</button>
      </div>
    </div>
  );
}
