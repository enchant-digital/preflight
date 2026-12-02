import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { Flight } from '../lib/types';
import { Icon } from './ui';

// Parse ClickUp task links: app.clickup.com/t/86abc123  or  app.clickup.com/t/<teamId>/<CUSTOM-ID>
export function parseClickUp(url: string): { id: string; team: string | null } | null {
  const m = url.trim().match(/clickup\.com\/t\/(?:(\d+)\/)?([A-Za-z0-9_-]+)/);
  if (!m) return /^[a-z0-9]{6,}$/i.test(url.trim()) ? { id: url.trim(), team: null } : null;
  // Custom task IDs look like ENCH-123 and need the workspace (team) id; normal IDs don't.
  const custom = /^[A-Za-z]+-\d+$/.test(m[2]);
  return { id: m[2], team: custom ? (m[1] ?? null) : null };
}

// Ask ClickUp (via our Netlify function) whether a token works, and that it can see the task.
export async function checkClickUp(token: string, task?: { id: string; team: string | null } | null): Promise<{ user: string | null; task: string | null }> {
  const t = token.trim();
  if (!/^pk_\d+_[A-Za-z0-9]{20,}$/.test(t)) throw new Error('That token looks incomplete. In ClickUp copy the whole pk_… value (about 45 characters).');
  const res = await fetch('/api/clickup-check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: t, taskId: task?.id, teamId: task?.team }) });
  const d = await res.json().catch(() => ({ ok: false, error: 'Couldn’t reach ClickUp. Try again.' }));
  if (!d.ok) throw new Error(d.error || 'ClickUp didn’t accept that token.');
  return { user: d.user ?? null, task: d.task ?? null };
}

const ClickUpMark = () => <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 16.5l3-2.3c1.6 2.1 3.2 3.1 5 3.1s3.4-1 5-3.1l3 2.3c-2.3 3-4.9 4.5-8 4.5s-5.7-1.5-8-4.5z" fill="#7B68EE" /><path d="M12 7.2l-5.4 4.6L4.2 9 12 2.4 19.8 9l-2.4 2.8z" fill="#49CCF9" /></svg>;

export default function ClickUpPanel({ flight, workspaceId, onFlight, toast }:
  { flight: Flight & { clickup_task_url?: string | null; clickup_task_id?: string | null }; workspaceId: string | null; onFlight: (p: any) => Promise<void>; toast: (m: string) => void }) {
  const [hasToken, setHasToken] = useState<boolean | null>(null);
  const [replace, setReplace] = useState(false);
  const [token, setToken] = useState(''); const [url, setUrl] = useState(''); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  useEffect(() => { if (workspaceId) supabase.rpc('has_clickup', { p_ws: workspaceId }).then(({ data }) => setHasToken(!!data)); }, [workspaceId]);

  async function saveToken() {
    if (!workspaceId || !token.trim()) return; setBusy(true); setErr(null);
    try {
      const ok = await checkClickUp(token, flight.clickup_task_id ? { id: flight.clickup_task_id, team: (flight as any).clickup_team_id ?? null } : null);
      const { error } = await supabase.rpc('set_clickup_token', { p_ws: workspaceId, p_token: token.trim() }); if (error) throw error;
      setToken(''); setHasToken(true); setReplace(false);
      toast(ok.task ? `ClickUp connected · posting to “${ok.task}”` : `ClickUp connected${ok.user ? ' as ' + ok.user : ''}`);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  async function link() {
    const p = parseClickUp(url); if (!p) { setErr('Paste a ClickUp task link, like app.clickup.com/t/86abc123'); return; }
    setBusy(true); setErr(null);
    try { await onFlight({ clickup_task_id: p.id, clickup_team_id: p.team, clickup_task_url: url.trim() }); setUrl(''); toast('Linked to ClickUp task'); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }

  return (
    <div className="col" style={{ gap: 12 }}>
      <span className="row eyebrow" style={{ gap: 8 }}><ClickUpMark />ClickUp</span>
      {flight.clickup_task_id ? <>
        <div className="note" style={{ alignItems: 'flex-start' }}><Icon name="check" size={18} />
          <div className="col grow" style={{ gap: 4 }}><span className="small medium">Linked to a ClickUp task</span>
            <a className="caption link" href={flight.clickup_task_url ?? '#'} target="_blank" rel="noopener" style={{ wordBreak: 'break-all' }}>{flight.clickup_task_url ?? flight.clickup_task_id}</a>
            <span className="caption muted">Checks, voice notes with transcripts, replies, approvals and launch status are posted to the task’s activity.</span></div></div>
        <div className="row" style={{ gap: 16, flexWrap: 'wrap' }}>
          {hasToken && <button className="link small" disabled={busy} onClick={async () => { setBusy(true); setErr(null); const { data, error } = await supabase.rpc('pf_clickup_backfill', { p_flight: flight.id }); setBusy(false); if (error) setErr(error.message); else toast(`Sent ${data} check${data === 1 ? '' : 's'} to ClickUp`); }}>Send existing checks to ClickUp</button>}
          <button className="link small" onClick={() => onFlight({ clickup_task_id: null, clickup_team_id: null, clickup_task_url: null })}>Unlink task</button></div>
      </> : <>
        <div className="pill-input"><Icon name="link" size={16} /><input value={url} onChange={e => setUrl(e.target.value)} placeholder="Paste a ClickUp task link" onKeyDown={e => e.key === 'Enter' && link()} />
          <button className="caption medium" style={{ color: 'var(--plum)' }} onClick={link} disabled={busy}>Link</button></div>
        <span className="caption muted">The flight link is added to the task, and every new check, voice note and approval appears in its activity.</span>
      </>}
      {hasToken && !replace && <button className="link caption" style={{ alignSelf: 'flex-start' }} onClick={() => setReplace(true)}>Replace ClickUp token</button>}
      {(hasToken === false || replace) && <div className="col" style={{ gap: 8, padding: 12, borderRadius: 10, border: '1px dashed var(--plum-300)' }}>
        <span className="small medium">{replace ? 'Replace your ClickUp token' : 'Connect your ClickUp workspace'}</span>
        <span className="caption muted">In ClickUp: avatar → Settings → Apps → API Token → Generate, then paste it here. It’s stored encrypted and only used to post to linked tasks.</span>
        <div className="pill-input"><Icon name="lock" size={16} /><input type="password" value={token} onChange={e => setToken(e.target.value)} placeholder="pk_…" autoComplete="off" />
          <button className="caption medium" style={{ color: 'var(--plum)' }} onClick={saveToken} disabled={busy}>Save</button></div>
      </div>}
      {err && <span className="caption" style={{ color: 'var(--plum)' }}>{err}</span>}
    </div>
  );
}
