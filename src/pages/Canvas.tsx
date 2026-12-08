import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import Integrations from '../components/Integrations';
import FinishReview from '../components/FinishReview';
import type { ReviewBatch } from '../lib/api';
import { supabase } from '../lib/supabase';
import { ago, tMinus, updateFlight, viewUrl, type FlightSession } from '../lib/api';
import { cleanPath } from '../components/Manage';
import type { Approval, Check, CheckStatus, Flight } from '../lib/types';
import { STATUS_LABEL } from '../lib/types';
import { setStardust, starBurst } from '../lib/stardust';
import { Avatar, Chip, Icon, Star, ThemeToggle, VoiceNote, useToast } from '../components/ui';
import { useTheme } from '../lib/theme';
import Composer, { type Draft } from '../components/Composer';
import { ConfirmModal, DotsMenu, useFlightActions } from '../components/Manage';
import { listClients } from '../lib/api';
import type { Client } from '../lib/types';

type Pick = { x: number; y: number; selector?: string; rect?: { x: number; y: number; w: number; h: number }; path?: string; anchor: Check['anchor']; voice?: boolean };
type View = { scrollX: number; scrollY: number; path: string };

export default function Canvas({ session }: { session: FlightSession }) {
  const team = session.mode === 'team';
  const nav = useNavigate();
  const [flight, setFlight] = useState<Flight | null>(null); const [clientName, setClientName] = useState('');
  const [checks, setChecks] = useState<Check[]>([]); const [approvals, setApprovals] = useState<Approval[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [mode, setMode] = useState<'browse' | 'check' | 'voice'>('check');
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [bridged, setBridged] = useState<boolean | null>(null);
  const [view, setView] = useState<View>({ scrollX: 0, scrollY: 0, path: '/' });
  const [loc, setLoc] = useState<Record<string, { x: number; y: number }>>({});
  const [pick, setPick] = useState<Pick | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [filter, setFilter] = useState<CheckStatus | 'all'>('all');
  const [side, setSide] = useState<'none' | 'launch' | 'share'>('none');
  const [sheet, setSheet] = useState(false);
  const [batched, setBatched] = useState<Set<string>>(new Set()); const [ask, setAsk] = useState<number | null>(null);
  const [finish, setFinish] = useState<{ batch?: ReviewBatch | null } | null>(null);
  const [editFor, setEditFor] = useState<string | null>(null); const [delCheck, setDelCheck] = useState<Check | null>(null);
  const frame = useRef<HTMLIFrameElement>(null); const wrap = useRef<HTMLDivElement>(null); const imgWrap = useRef<HTMLDivElement>(null);
  const { toast, node: toastNode } = useToast();
  const [params] = useSearchParams(); const deepCheck = params.get('check'); const deepBatch = params.get('batch');
  const { theme, toggle: toggleTheme } = useTheme();
  const [allClients, setAllClients] = useState<Client[]>([]);
  useEffect(() => { if (team) listClients().then(setAllClients).catch(() => {}); }, [team]);
  const flightActions = useFlightActions(allClients, async () => { await load(); }, { onDeleted: () => nav('/'), onSaved: f => setFlight(f) });

  const load = useCallback(async () => {
    try { const d = await session.load(); setFlight(d.flight); setClientName(d.clientName); setChecks(d.checks); setApprovals(d.approvals);
      session.batchedIds().then(ids => setBatched(new Set(ids))).catch(() => {}); }
    catch (e: any) { setErr(e.message ?? 'Could not load this flight.'); }
  }, [session]);
  useEffect(() => { load(); return session.subscribe(load); }, [load, session]);
  useEffect(() => { setStardust(false); return () => setStardust(true); }, []);
  const batchDone = useRef(false);
  useEffect(() => {
    if (!deepBatch || batchDone.current || !team || !checks.length) return; batchDone.current = true;
    supabase.from('review_batches').select('*').eq('id', deepBatch).single().then(({ data }) => { if (data) setFinish({ batch: data as ReviewBatch }); });
  }, [deepBatch, team, checks.length]);
  const deepDone = useRef(false);
  useEffect(() => { if (deepCheck && !deepDone.current && checks.some(c => c.id === deepCheck)) { deepDone.current = true; setSelected(deepCheck); setSheet(true); } }, [deepCheck, checks]);

  // ── Bridge with the Preflight snippet inside the page ──
  const post = useCallback((msg: any) => frame.current?.contentWindow?.postMessage({ pf: 1, ...msg }, '*'), []);
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || !e.data?.pf) return;
      const m = e.data;
      if (m.type === 'ready') { setBridged(true); setView({ scrollX: m.scrollX, scrollY: m.scrollY, path: m.path }); post({ type: 'mode', mode }); }
      if (m.type === 'scroll') setView(v => ({ ...v, scrollX: m.scrollX, scrollY: m.scrollY }));
      if (m.type === 'located') setLoc(m.pos || {});
      if (m.type === 'pick') { setPick({ x: m.x, y: m.y, selector: m.selector, rect: m.rect, path: m.path, anchor: 'doc', voice: m.voice }); setSelected(null); }
    };
    window.addEventListener('message', onMsg); return () => window.removeEventListener('message', onMsg);
  }, [post, mode]);
  useEffect(() => { post({ type: 'mode', mode: pick ? 'browse' : mode }); }, [mode, pick, post]);
  const onFrameLoad = () => { setBridged(b => b === true ? true : null); setTimeout(() => setBridged(b => b ?? false), 2500); };

  // ── Basic mode (no snippet): capture clicks on an overlay ──
  const overlayClick = (e: React.MouseEvent) => {
    const r = wrap.current!.getBoundingClientRect();
    setPick({ x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100, anchor: 'viewport', voice: mode === 'voice' }); setSelected(null);
  };
  const imageClick = (e: React.MouseEvent) => {
    if (mode === 'browse') return; const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setPick({ x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100, anchor: 'image', voice: mode === 'voice' }); setSelected(null);
  };

  async function submitCheck(d: Draft) {
    if (!pick) return;
    const c = await session.addCheck({ ...d, x: pick.x, y: pick.y, anchor: pick.anchor, selector: pick.selector ?? null, page_path: pick.path ?? view.path,
      device: device === 'mobile' ? 'Mobile' : 'Desktop', viewport: wrap.current ? `${Math.round(wrap.current.clientWidth)} × ${Math.round(wrap.current.clientHeight)}` : null,
      version: flight?.version } as any);
    setPick(null); setChecks(cs => [...cs, c]); setSelected(c.id); setAsk(c.number); load();
  }

  const visible = useMemo(() => checks.filter(c => filter === 'all' || c.status === filter), [checks, filter]);
  const onPage = checks.filter(c => c.anchor !== 'doc' || !bridged || cleanPath(c.page_path ?? '/') === cleanPath(view.path));
  const locKey = onPage.filter(c => c.anchor === 'doc' && c.selector).map(c => c.id + c.x + c.y).join('|');
  useEffect(() => {
    if (!bridged) return;
    const items = onPage.filter(c => c.anchor === 'doc' && c.selector && c.x != null && c.y != null).map(c => ({ id: c.id, selector: c.selector, x: Number(c.x), y: Number(c.y) }));
    post({ type: 'locate', items }); const t = setTimeout(() => post({ type: 'locate', items }), 1500); return () => clearTimeout(t);
  }, [bridged, view.path, locKey, post]); // eslint-disable-line react-hooks/exhaustive-deps
  const sel = checks.find(c => c.id === selected) ?? null;
  const unsent = checks.filter(c => c.author_name === session.me && !batched.has(c.id));

  function pinStyle(c: Check): React.CSSProperties | null {
    if (c.x == null || c.y == null) return null;
    if (c.anchor === 'image') return { left: `${c.x}%`, top: `${c.y}%` };
    if (c.anchor === 'viewport') return { left: `${c.x}%`, top: `${c.y}%` };
    if (!bridged) return null;
    const p = loc[c.id] ?? { x: Number(c.x), y: Number(c.y) };
    return { left: p.x - view.scrollX, top: p.y - view.scrollY };
  }
  function focusCheck(c: Check) {
    setSelected(c.id); setPick(null); setSheet(true);
    if (c.anchor === 'doc' && bridged) post({ type: 'scrollTo', y: Math.max(0, Number(c.y) - 200), selector: c.selector });
  }

  if (err) return <div className="col" style={{ height: '100vh', alignItems: 'center', justifyContent: 'center', gap: 16 }}><Star size={32} /><h2>{err}</h2>{team && <Link className="link" to="/">Back to mission control</Link>}</div>;
  if (!flight) return <div className="col" style={{ height: '100vh', alignItems: 'center', justifyContent: 'center' }}><span className="muted">Preparing for launch…</span></div>;

  const counts = (s: CheckStatus) => checks.filter(c => c.status === s).length;
  const composerPos = (): React.CSSProperties => {
    if (!pick || !wrap.current) return {};
    const W = wrap.current.clientWidth, H = wrap.current.clientHeight;
    let x: number, y: number;
    if (pick.anchor === 'doc') { x = pick.x - view.scrollX; y = pick.y - view.scrollY; } else { x = pick.x / 100 * W; y = pick.y / 100 * H; }
    return { left: Math.min(Math.max(8, x + 24), W - 410), top: Math.min(Math.max(8, y - 20), H - 300) };
  };
  const pickRect = pick?.rect && pick.anchor === 'doc' ? { left: pick.rect.x - view.scrollX, top: pick.rect.y - view.scrollY, width: pick.rect.w, height: pick.rect.h } : null;
  const isImage = flight.kind === 'upload' && flight.file_type?.startsWith('image');

  return (
    <div className="canvas">
      <div className="gradient-rule" style={{ height: 3 }} />
      <header className="topbar">
        <div className="row grow" style={{ gap: 12, minWidth: 0 }}>
          {team && flight.id !== 'demo' ? <>
            <Link to="/" className="icon-btn" title="Back to mission control" aria-label="Back"><Icon name="arrowLeft" size={18} /></Link>
            <Link to="/" className="row small muted hide-m crumb" style={{ gap: 6 }}><Star size={16} />Home</Link><span className="small muted hide-m">/</span>
            <Link to={`/clients/${flight.client_id}`} className="small muted hide-m crumb">{clientName}</Link><span className="small muted hide-m">/</span>
          </> : <><Star size={20} /><span className="small muted hide-m">{clientName}  /</span></>}
          <span className="small medium" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{flight.title}</span>
          <span className="caption hide-m" style={{ background: 'var(--ivory)', padding: '4px 10px', borderRadius: 999 }}>Version {flight.version}</span>
        </div>
        <div className="seg hide-m">
          <button className={mode === 'browse' ? 'on' : ''} onClick={() => { setMode('browse'); setPick(null); }}><Icon name="cursor" size={16} />Browse</button>
          <button className={mode === 'check' ? 'on' : ''} onClick={() => setMode('check')}><Icon name="comment" size={16} />Check</button>
          <button className={mode === 'voice' ? 'on' : ''} onClick={() => setMode('voice')} title="Pick a section, then talk"><Icon name="mic" size={16} />Talk</button>
        </div>
        {flight.kind === 'website' && <div className="seg light hide-m">
          <button className={device === 'desktop' ? 'on' : ''} onClick={() => setDevice('desktop')} aria-label="Desktop"><Icon name="desktop" size={16} /></button>
          <button className={device === 'mobile' ? 'on' : ''} onClick={() => setDevice('mobile')} aria-label="Mobile"><Icon name="mobile" size={16} /></button></div>}
        <div className="row grow" style={{ justifyContent: 'flex-end', gap: 10 }}>
          {unsent.length > 0 && <button className="btn primary sm m-icon finish-btn" onClick={() => { setAsk(null); setFinish({}); }} aria-label="Finish review"><Star size={14} color="#fff" /><span className="lbl-m">Finish review</span><span className="finish-n">{unsent.length}</span></button>}
          {team && flight.id !== 'demo' && <DotsMenu items={flightActions.items(flight)} />}
          {team && <span className="hide-m"><ThemeToggle theme={theme} onToggle={toggleTheme} /></span>}
          {team && <button className="btn secondary sm m-icon" onClick={() => setSide(side === 'share' ? 'none' : 'share')} aria-label="Share and ClickUp"><Icon name="users" size={16} /><span className="lbl-m">Share</span></button>}
          <button className="btn dark sm m-icon" onClick={() => setSide(side === 'launch' ? 'none' : 'launch')} aria-label="Launch checklist"><Icon name="check" size={16} /><span className="lbl-m">Launch checklist</span></button>
        </div>
      </header>

      <div className="canvas-body">
        {/* Checks panel */}
        <aside className={`panel ${sel ? 'white' : ''} ${sheet ? 'sheet-open' : ''}`} data-no-dust>
          {sel ? <Thread key={sel.id} check={sel} session={session} team={team} onBack={() => setSelected(null)} onChanged={load} startEdit={editFor === sel.id} onEditDone={() => setEditFor(null)} onDelete={() => setDelCheck(sel)} index={checks.indexOf(sel)} total={checks.length}
            onStep={d => { const n = checks[checks.indexOf(sel) + d]; if (n) focusCheck(n); }} onClose={() => setSheet(false)} /> : (
            <div className="scroll">
              <div className="row"><h3>Checks</h3><span className="small muted">{checks.length}</span><span className="spacer" />
                <button className="icon-btn mbar-close" onClick={() => setSheet(false)} style={{ display: sheet ? 'flex' : 'none' }}><Icon name="close" size={16} /></button></div>
              <div className="filters">
                <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>All <span className="n">{checks.length}</span></button>
                {(['open', 'in_progress', 'in_review', 'cleared'] as CheckStatus[]).map(s =>
                  <button key={s} className={filter === s ? 'on' : ''} onClick={() => setFilter(s)}>{STATUS_LABEL[s]} <span className="n">{counts(s)}</span></button>)}
              </div>
              {visible.length === 0 && <div className="col" style={{ gap: 8, padding: '24px 4px', alignItems: 'flex-start' }}>
                <Star size={22} /><span className="medium">No checks yet.</span><span className="small muted">Click anything on the page to leave the first one, or switch to Talk to record a voice note over a section.</span></div>}
              {visible.map(c => (
                <div key={c.id} className="ccard" role="button" tabIndex={0} onClick={() => focusCheck(c)} onKeyDown={e => { if (e.key === 'Enter') focusCheck(c); }}>
                  <div className="row"><span className={`mini-pin ${c.voice_url ? 'voice' : ''} ${c.status === 'cleared' ? 'cleared' : ''}`}>{c.voice_url ? <Icon name="mic" size={12} /> : c.number}</span>
                    <span className="small medium">{c.author_name}</span><span className="caption muted grow">{ago(c.created_at)}</span>
                    {c.visibility === 'team' && <Icon name="lock" size={14} />}<Icon name={c.device === 'Mobile' ? 'mobile' : 'desktop'} size={16} />
                    {(team || c.author_name === session.me) && <DotsMenu items={[
                      { label: 'Edit check', icon: 'settings', onClick: () => { focusCheck(c); setEditFor(c.id); } },
                      { label: 'Delete check', icon: 'close', danger: true, onClick: () => setDelCheck(c) }]} />}</div>
                  <span className="small" style={{ display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{c.body}</span>
                  {c.voice_url && <VoiceNote url={c.voice_url} seconds={c.voice_seconds} />}
                  <div className="row"><Chip status={c.status} /><span className="spacer" />
                    <span className="row caption muted" style={{ gap: 4 }}><Icon name="comment" size={14} />{c.replies?.length ?? 0}</span>
                    {c.assignee && <Avatar name={c.assignee} size="sm" />}</div>
                </div>))}
            </div>)}
        </aside>

        {/* Stage */}
        <div className="stage">
          <div className="frame-wrap" ref={wrap} style={{ width: device === 'mobile' ? 393 : '100%', marginTop: device === 'mobile' ? 16 : 0, height: device === 'mobile' ? 'calc(100% - 32px)' : '100%', borderRadius: device === 'mobile' ? 16 : 0, overflow: 'hidden' }}>
            {flight.kind === 'website' && flight.url && <iframe ref={frame} src={viewUrl(flight.url)} title={flight.title} onLoad={onFrameLoad} />}
            {flight.kind === 'upload' && flight.file_url && (isImage ? (
              <div style={{ height: '100%', overflow: 'auto', background: 'var(--hairline)', padding: 24 }}>
                <div ref={imgWrap} style={{ position: 'relative', maxWidth: 1100, margin: '0 auto', cursor: mode === 'browse' ? 'default' : 'crosshair' }} onClick={imageClick}>
                  <img src={flight.file_url} alt={flight.title} style={{ width: '100%', display: 'block', boxShadow: 'var(--shadow)' }} />
                  {checks.map(c => c.anchor === 'image' && <PinEl key={c.id} c={c} sel={c.id === selected} style={pinStyle(c)} onClick={() => focusCheck(c)} />)}
                  {pick && <div className="pin sel" style={{ left: `${pick.x}%`, top: `${pick.y}%` }}>+</div>}
                </div>
              </div>) : <iframe ref={frame} src={flight.file_url} title={flight.title} />)}
            {!isImage && <div className={`overlay ${bridged === false && mode !== 'browse' && !pick ? 'capture' : ''}`} onClick={overlayClick}>
              {onPage.map(c => c.anchor !== 'image' && <PinEl key={c.id} c={c} sel={c.id === selected} style={pinStyle(c)} onClick={() => focusCheck(c)} />)}
              {pickRect && <div className="hl" style={pickRect}>{pick?.selector && <span className="hl-tag" style={{ left: -2, top: -2 }}>{pick.selector.split(' ').pop()}</span>}</div>}
              {pick && <div className="pin sel" style={pick.anchor === 'doc' ? { left: pick.x - view.scrollX, top: pick.y - view.scrollY } : { left: `${pick.x}%`, top: `${pick.y}%` }}>{checks.length + 1}</div>}
            </div>}
            {pick && <Composer key={`${pick.x}-${pick.y}`} me={session.me} canTeam={team} autoRecord={pick.voice}
              label={pick.voice ? `on ${pick.selector?.split(' ').pop() ?? 'this section'}` : `New check${pick.selector ? ' on ' + pick.selector.split(' ').pop() : ''}`}
              style={{ position: 'absolute', ...composerPos() }} onCancel={() => setPick(null)} onSubmit={submitCheck} />}
          </div>
          {bridged === false && flight.kind === 'website' && <div className="banner"><Icon name="link" size={16} />
            <span>This page didn’t fully load in Preflight, so checks pin to the screen instead of the page. Scroll to the spot first, then click. <a className="link" href={flight.url ?? '#'} target="_blank" rel="noopener">Open the live site</a></span></div>}
          {mode !== 'browse' && !pick && <div className="hint"><Icon name={mode === 'voice' ? 'mic' : 'comment'} size={14} />{mode === 'voice' ? 'Click a section to start talking' : 'Click any element to add a check'}</div>}
        </div>

        {side === 'launch' && <Launch flight={flight} checks={checks} approvals={approvals} session={session} team={team} onClose={() => setSide('none')}
          onFlight={async (patch, ev) => { const f = flight.id === 'demo' ? { ...flight, ...patch } : await updateFlight(flight.id, patch); setFlight(f as Flight); if (patch.status === 'cleared' && ev) starBurst(ev.clientX, ev.clientY, 26); toast(patch.status === 'cleared' ? 'Cleared for launch' : 'Marked as changes needed'); }}
          onChanged={load} />}
        {side === 'share' && team && <Share flight={flight} onClose={() => setSide('none')} onFlight={async patch => setFlight(await updateFlight(flight.id, patch) as Flight)} toast={toast} />}
      </div>

      {/* Mobile toolbar */}
      <div className="mbar" data-no-dust>
        <div className="seg" style={{ background: 'var(--navy-surface)' }}>
          <button className={mode === 'browse' ? 'on' : ''} style={mode === 'browse' ? { background: 'var(--white)', color: 'var(--navy)' } : { color: '#fff' }} onClick={() => { setMode('browse'); setPick(null); }}><Icon name="cursor" size={16} />Browse</button>
          <button className={mode === 'check' ? 'on' : ''} style={mode === 'check' ? { background: 'var(--white)', color: 'var(--navy)' } : { color: '#fff' }} onClick={() => setMode('check')}><Icon name="comment" size={16} />Check</button></div>
        <button className="row small medium" style={{ color: '#fff', gap: 6, padding: '0 6px' }} onClick={() => setSheet(true)}><Icon name="comment" size={18} />{checks.length}</button>
        <button style={{ background: 'var(--pink)', color: '#fff', borderRadius: 999, padding: 12, display: 'flex' }} onClick={() => setMode('voice')} aria-label="Talk"><Icon name="mic" size={20} /></button>
      </div>
      {!team && <button className="caption muted" style={{ position: 'fixed', right: 16, bottom: 12, zIndex: 3 }} onClick={() => { localStorage.removeItem('pf-guest-name'); nav(0); }}>Not {session.me}?</button>}
      {flightActions.node}
      {delCheck && <ConfirmModal title={`Delete check ${delCheck.number}?`} confirmLabel="Delete check"
        body="This check and all of its replies and voice notes will be permanently deleted. This can’t be undone."
        onCancel={() => setDelCheck(null)} onConfirm={async () => { await session.deleteCheck(delCheck.id); if (selected === delCheck.id) setSelected(null); setDelCheck(null); toast('Check deleted'); await load(); }} />}
      {ask != null && !pick && <div className="ask-bar" role="status" data-no-dust>
        <Icon name="check" size={18} /><span className="small grow"><b>Check {ask} posted.</b> Add another check?</span>
        <button className="btn ghost sm" onClick={() => setAsk(null)}>Add another</button>
        <button className="btn primary sm" onClick={() => { setAsk(null); setFinish({}); }}>Finish review · {unsent.length}</button></div>}
      {finish && <FinishReview session={session} flight={flight} team={team} unsent={unsent} allChecks={checks} initialBatch={finish.batch ?? null}
        onClose={() => setFinish(null)} onFinished={() => { session.batchedIds().then(ids => setBatched(new Set(ids))).catch(() => {}); }} />}
      {toastNode}
    </div>
  );
}

function PinEl({ c, sel, style, onClick }: { c: Check; sel: boolean; style: React.CSSProperties | null; onClick: () => void }) {
  if (!style) return null;
  return <button className={`pin ${sel ? 'sel' : ''} ${c.voice_url ? 'voice' : ''} ${c.status === 'cleared' ? 'cleared' : ''}`} style={style} onClick={e => { e.stopPropagation(); onClick(); }} title={c.body ?? ''}>
    {c.voice_url ? <Icon name="mic" size={13} /> : c.number}</button>;
}

function EditBox({ initial, onSave, onCancel }: { initial: string; onSave: (v: string) => Promise<void>; onCancel: () => void }) {
  const [v, setV] = useState(initial); const [busy, setBusy] = useState(false);
  return <div className="col" style={{ gap: 8 }}>
    <textarea className="edit-box" value={v} onChange={e => setV(e.target.value)} autoFocus rows={3}
      onKeyDown={e => { if (e.key === 'Escape') onCancel(); if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { setBusy(true); onSave(v.trim()).finally(() => setBusy(false)); } }} />
    <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}><button className="btn ghost" onClick={onCancel}>Cancel</button>
      <button className="btn primary" disabled={busy || !v.trim()} onClick={async () => { setBusy(true); try { await onSave(v.trim()); } finally { setBusy(false); } }}>{busy ? 'Saving…' : 'Save'}</button></div>
  </div>;
}

function Thread({ check: c, session, team, onBack, onChanged, startEdit, onEditDone, onDelete, index, total, onStep, onClose }:
  { check: Check; session: FlightSession; team: boolean; onBack: () => void; onChanged: () => void; startEdit: boolean; onEditDone: () => void; onDelete: () => void; index: number; total: number; onStep: (d: number) => void; onClose: () => void }) {
  const [editing, setEditing] = useState(false); const [editReply, setEditReply] = useState<string | null>(null); const [delReply, setDelReply] = useState<string | null>(null);
  useEffect(() => { if (startEdit) { setEditing(true); onEditDone(); } }, [startEdit, onEditDone]);
  const mine = (name: string) => team || name === session.me;
  const [assignee, setAssignee] = useState(c.assignee ?? '');
  useEffect(() => setAssignee(c.assignee ?? ''), [c.id, c.assignee]);
  const set = async (patch: Partial<Check>) => { await session.updateCheck(c.id, patch); onChanged(); };
  return (
    <div className="scroll" style={{ gap: 16 }}>
      <div className="row"><button className="row small medium" style={{ gap: 4 }} onClick={onBack}><Icon name="arrowLeft" size={16} />All checks</button><span className="spacer" />
        <button className="icon-btn" disabled={index <= 0} onClick={() => onStep(-1)}><Icon name="arrowLeft" size={14} /></button>
        <span className="caption muted">{index + 1} of {total}</span>
        <button className="icon-btn" disabled={index >= total - 1} onClick={() => onStep(1)}><Icon name="arrowRight" size={14} /></button>
        <button className="icon-btn" onClick={onClose}><Icon name="close" size={14} /></button></div>
      <div className="row" style={{ gap: 10 }}><span className={`mini-pin ${c.voice_url ? 'voice' : ''}`}>{c.voice_url ? <Icon name="mic" size={12} /> : c.number}</span>
        <Avatar name={c.author_name} /><div className="col grow"><span className="small medium">{c.author_name}</span><span className="caption muted">{ago(c.created_at)}{c.visibility === 'team' ? ' · Team only' : ''}</span></div>
        {mine(c.author_name) && <DotsMenu items={[{ label: c.body ? 'Edit check' : 'Add text', icon: 'settings', onClick: () => setEditing(true) }, { label: 'Delete check', icon: 'close', danger: true, onClick: onDelete }]} />}</div>
      {editing ? <EditBox initial={c.body ?? ''} onCancel={() => setEditing(false)} onSave={async v => { await session.editCheck(c.id, v); setEditing(false); onChanged(); }} />
        : c.body && <p style={{ margin: 0 }}>{c.body}</p>}
      {c.voice_url && <VoiceNote url={c.voice_url} seconds={c.voice_seconds} />}
      {c.transcript && <div className="transcript"><span className="row eyebrow" style={{ color: 'var(--plum)', gap: 6 }}><Icon name="mic" size={14} />Transcript</span>“{c.transcript}”</div>}
      {c.attachment_url && (/\.(png|jpe?g|webp|gif)$/i.test(c.attachment_url) ? <a href={c.attachment_url} target="_blank" rel="noopener"><img src={c.attachment_url} alt="Attachment" style={{ width: '100%', borderRadius: 8 }} /></a>
        : <a className="note link" href={c.attachment_url} target="_blank" rel="noopener"><Icon name="attach" size={16} />Open attachment</a>)}
      {team ? <div className="row" style={{ gap: 12, alignItems: 'flex-start' }}>
        <div className="field grow"><label>Status</label><select value={c.status} onChange={e => set({ status: e.target.value as CheckStatus })}>
          {(['open', 'in_progress', 'in_review', 'cleared'] as CheckStatus[]).map(s => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select></div>
        <div className="field grow"><label>Assignee</label><input value={assignee} onChange={e => setAssignee(e.target.value)} onBlur={() => assignee !== (c.assignee ?? '') && set({ assignee: assignee || null })} placeholder="Unassigned" /></div>
      </div> : <div><Chip status={c.status} /></div>}
      <div className="note" style={{ background: 'var(--white)', border: '1px solid var(--hairline)', alignItems: 'flex-start' }}><Icon name={c.device === 'Mobile' ? 'mobile' : 'desktop'} size={18} />
        <div className="col caption"><span>{c.page_path ?? '/'}{c.selector ? '  ·  ' + c.selector.split(' ').slice(-2).join(' ') : ''}</span><span className="muted">{c.device} · {c.viewport} · Version {c.version}</span></div></div>
      <span className="eyebrow">Replies</span>
      {(c.replies ?? []).length === 0 && <span className="small muted">No replies yet.</span>}
      {(c.replies ?? []).map(r => (
        <div key={r.id} className="row" style={{ gap: 10, alignItems: 'flex-start' }}><Avatar name={r.author_name} size="sm" />
          <div className="col grow" style={{ gap: 4 }}><div className="row" style={{ gap: 6 }}><span className="caption muted grow">{r.author_name} · {ago(r.created_at)}{r.visibility === 'team' ? ' · Team only' : ''}</span>
              {mine(r.author_name) && <DotsMenu items={[{ label: r.body ? 'Edit reply' : 'Add text', icon: 'settings', onClick: () => setEditReply(r.id) }, { label: 'Delete reply', icon: 'close', danger: true, onClick: () => setDelReply(r.id) }]} />}</div>
            {editReply === r.id ? <EditBox initial={r.body ?? ''} onCancel={() => setEditReply(null)} onSave={async v => { await session.editReply(r.id, v); setEditReply(null); onChanged(); }} />
              : r.body && <span className="small">{r.body}</span>}{r.voice_url && <VoiceNote url={r.voice_url} />}{r.transcript && <span className="caption muted">“{r.transcript}”</span>}</div></div>))}
      <div className="spacer" />
      {delReply && <ConfirmModal title="Delete this reply?" confirmLabel="Delete reply" body="This reply will be permanently deleted. This can’t be undone."
        onCancel={() => setDelReply(null)} onConfirm={async () => { await session.deleteReply(delReply); setDelReply(null); onChanged(); }} />}
      <Composer compact me={session.me} canTeam={team} label="reply" onSubmit={async d => { await session.addReply(c.id, { body: d.body, voice_url: d.voice_url, transcript: d.transcript, visibility: d.visibility } as any); onChanged(); }} />
    </div>
  );
}

function Launch({ flight, checks, approvals, session, team, onClose, onFlight, onChanged }:
  { flight: Flight; checks: Check[]; approvals: Approval[]; session: FlightSession; team: boolean; onClose: () => void;
    onFlight: (p: Partial<Flight>, ev?: React.MouseEvent) => Promise<void>; onChanged: () => void }) {
  const [newName, setNewName] = useState('');
  const resolved = checks.filter(c => c.status === 'cleared').length;
  const voice = checks.filter(c => c.voice_url); const voiceDone = voice.filter(c => c.status === 'cleared').length;
  const go = approvals.filter(a => a.state === 'go').length;
  const mine = approvals.find(a => a.reviewer_name === session.me);
  const systems: [string, string, boolean][] = [['Checks resolved', `${resolved} of ${checks.length}`, resolved === checks.length], ['Voice notes actioned', `${voiceDone} of ${voice.length}`, voiceDone === voice.length], ['Crew go', `${go} of ${approvals.length}`, approvals.length > 0 && go === approvals.length]];
  const setState = async (name: string, state: Approval['state']) => { await session.setApproval(name, state); onChanged(); };
  return (
    <aside className="side" data-no-dust>
      <div className="row"><h3 className="grow">Launch checklist</h3><button className="icon-btn" onClick={onClose}><Icon name="close" size={18} /></button></div>
      <div className="countdown">
        <div className="row"><span className="eyebrow" style={{ color: 'var(--dusty-pink)' }}>{flight.status === 'cleared' ? 'Cleared for launch' : 'Launch window'}</span><span className="spacer" /><Star size={16} color="#fff" /></div>
        <span className="big">{flight.status === 'cleared' ? 'All clear.' : tMinus(flight.deadline) ?? 'No date set'}</span>
        <span className="small" style={{ color: 'var(--dusty-pink)' }}>{flight.deadline ? new Date(flight.deadline).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }) : 'Set a launch window'} · {go} of {approvals.length || 0} crew are go</span>
        <div className="segbar">{(approvals.length ? approvals : [null]).map((a, i) => <i key={i} className={a?.state === 'go' ? 'on' : ''} />)}</div>
      </div>
      <span className="eyebrow">Systems check</span>
      {systems.map(([l, v, ok]) => <div key={l} className="row" style={{ gap: 10 }}>
        <span style={{ width: 22, height: 22, borderRadius: 11, background: ok ? 'var(--st-cleared)' : 'var(--st-progress)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon name={ok ? 'check' : 'more'} size={12} /></span>
        <span className="small grow">{l}</span><span className="small medium" style={{ color: ok ? 'var(--st-cleared)' : 'var(--st-progress)' }}>{v}</span></div>)}
      <span className="eyebrow">Crew</span>
      {approvals.map(a => <div key={a.id} className="row" style={{ gap: 10 }}><Avatar name={a.reviewer_name} /><span className="small medium grow">{a.reviewer_name}</span>
        <span className={`state ${a.state}`}>{a.state === 'go' ? 'Go' : a.state === 'nogo' ? 'No-go' : 'Waiting'}</span></div>)}
      {approvals.length === 0 && <span className="small muted">No reviewers yet.</span>}
      {team && <div className="pill-input"><input value={newName} onChange={e => setNewName(e.target.value)} placeholder="Add a reviewer by name" onKeyDown={e => { if (e.key === 'Enter' && newName.trim()) { setState(newName.trim(), 'waiting'); setNewName(''); } }} />
        <button className="caption medium" style={{ color: 'var(--plum)' }} onClick={() => { if (newName.trim()) { setState(newName.trim(), 'waiting'); setNewName(''); } }}>Add</button></div>}
      {!team && <div className="col" style={{ gap: 10 }}><span className="small">Your call, {session.me}:</span>
        <div className="row" style={{ gap: 10 }}><button className={`btn ${mine?.state === 'nogo' ? 'dark' : 'secondary'} grow`} onClick={() => setState(session.me, 'nogo')}>No-go</button>
          <button className={`btn ${mine?.state === 'go' ? 'dark' : 'primary'} grow`} onClick={e => { setState(session.me, 'go'); starBurst(e.clientX, e.clientY); }}>Go for launch</button></div></div>}
      <div className="spacer" />
      {team && <><div className="col" style={{ gap: 10 }}>
        <button className="btn primary block" onClick={e => onFlight({ status: 'cleared' }, e)}>Clear for launch</button>
        <button className="btn secondary block" onClick={() => onFlight({ status: 'changes' })}>Changes needed</button></div>
        <span className="caption muted">Clearing marks this version as approved. Start a new version to collect another round of checks.</span>
        <button className="link small" style={{ alignSelf: 'flex-start' }} onClick={() => onFlight({ version: flight.version + 1, status: 'in_review' })}>Start version {flight.version + 1}</button></>}
    </aside>
  );
}

function Share({ flight, onClose, onFlight, toast }: { flight: Flight; onClose: () => void; onFlight: (p: Partial<Flight>) => Promise<void>; toast: (m: string) => void }) {
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  useEffect(() => { supabase.from('clients').select('workspace_id').eq('id', flight.client_id).single().then(({ data }) => setWorkspaceId((data as any)?.workspace_id ?? null)); }, [flight.client_id]);
  const link = `${window.location.origin}/f/${flight.share_slug}`;
  const copy = async (t: string, m: string) => { await navigator.clipboard.writeText(t); toast(m); };
  return (
    <aside className="side" data-no-dust>
      <div className="row"><h3 className="grow">Invite your crew.</h3><button className="icon-btn" onClick={onClose}><Icon name="close" size={18} /></button></div>
      <span className="small muted">Anyone with this link can review without an account. Send it to your client.</span>
      <div className="note"><Icon name="link" size={18} /><span className="small grow" style={{ wordBreak: 'break-all' }}>{link}</span><button className="small medium" style={{ color: 'var(--plum)' }} onClick={() => copy(link, 'Link copied')}>Copy</button></div>
      <div className="row" style={{ gap: 12 }}><Icon name="comment" size={18} /><div className="col grow"><span className="small medium">Pause guest checks</span><span className="caption muted">Your crew can still add checks and replies</span></div>
        <button className={`switch ${flight.guests_paused ? 'on' : ''}`} onClick={() => onFlight({ guests_paused: !flight.guests_paused })} aria-label="Pause guest checks" /></div>
      <div className="field"><label>Launch window</label><input type="date" value={flight.deadline ?? ''} onChange={e => onFlight({ deadline: e.target.value || null })} /></div>
      <div style={{ height: 1, background: 'var(--hairline)' }} />
      <Integrations flight={flight} workspaceId={workspaceId} onFlight={onFlight} toast={toast} />
    </aside>
  );
}
