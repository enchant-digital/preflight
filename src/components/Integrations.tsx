import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { Flight } from '../lib/types';
import { ago, checkIntegration, deliveryStatus, integrationStatus, parseFigma, parseSlackChannel, saveIntegrationToken, testIntegration, waitForDeliveries,
  type Delivery, type IntegrationKind, type IntegrationStatus } from '../lib/api';
import { parseClickUp } from './ClickUpPanel';
import { Icon } from './ui';

const Logo = ({ kind }: { kind: IntegrationKind }) => kind === 'clickup'
  ? <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 16.5l3-2.3c1.6 2.1 3.2 3.1 5 3.1s3.4-1 5-3.1l3 2.3c-2.3 3-4.9 4.5-8 4.5s-5.7-1.5-8-4.5z" fill="#7B68EE" /><path d="M12 7.2l-5.4 4.6L4.2 9 12 2.4 19.8 9l-2.4 2.8z" fill="#49CCF9" /></svg>
  : kind === 'figma'
  ? <svg width="14" height="20" viewBox="0 0 38 57" aria-hidden="true"><path d="M19 28.5a9.5 9.5 0 1 1 19 0 9.5 9.5 0 0 1-19 0z" fill="#1ABCFE" /><path d="M0 47.5A9.5 9.5 0 0 1 9.5 38H19v9.5a9.5 9.5 0 1 1-19 0z" fill="#0ACF83" /><path d="M19 0v19h9.5a9.5 9.5 0 1 0 0-19H19z" fill="#FF7262" /><path d="M0 9.5A9.5 9.5 0 0 0 9.5 19H19V0H9.5A9.5 9.5 0 0 0 0 9.5z" fill="#F24E1E" /><path d="M0 28.5A9.5 9.5 0 0 0 9.5 38H19V19H9.5A9.5 9.5 0 0 0 0 28.5z" fill="#A259FF" /></svg>
  : <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 15a2 2 0 1 1-2-2h2v2zm1 0a2 2 0 1 1 4 0v5a2 2 0 1 1-4 0v-5z" fill="#E01E5A" /><path d="M9 5a2 2 0 1 1 2-2v2H9zm0 1a2 2 0 1 1 0 4H4a2 2 0 1 1 0-4h5z" fill="#36C5F0" /><path d="M19 9a2 2 0 1 1 2 2h-2V9zm-1 0a2 2 0 1 1-4 0V4a2 2 0 1 1 4 0v5z" fill="#2EB67D" /><path d="M15 19a2 2 0 1 1-2 2v-2h2zm0-1a2 2 0 1 1 0-4h5a2 2 0 1 1 0 4h-5z" fill="#ECB22E" /></svg>;

// One-click Slack app (created from a manifest in the user's Slack, then installed by them)
const SLACK_MANIFEST = {
  display_information: { name: 'Preflight', description: 'Website review and launch approvals by Enchant', background_color: '#160f2a' },
  features: { bot_user: { display_name: 'Preflight', always_online: true } },
  oauth_config: { scopes: { bot: ['chat:write', 'chat:write.public', 'channels:read', 'groups:read'] } },
  settings: { org_deploy_enabled: false, socket_mode_enabled: false, token_rotation_enabled: false },
};
const SLACK_APP_URL = 'https://api.slack.com/apps?new_app=1&manifest_json=' + encodeURIComponent(JSON.stringify(SLACK_MANIFEST));

export function StateChip({ d }: { d: Pick<Delivery, 'state' | 'detail'> }) {
  const map = { ok: ['Delivered', 'var(--status-resolved, #2E9E6B)'], error: ['Failed', '#C2385A'], pending: ['Sending…', 'var(--muted)'], skipped: ['Not connected', 'var(--muted)'] } as const;
  const [label, color] = map[d.state];
  return <span className="caption medium" style={{ color }}>{d.state === 'ok' ? '✓ ' : d.state === 'error' ? '✕ ' : ''}{label}</span>;
}

function explain(d: Delivery): string | null {
  if (d.state !== 'error' || !d.detail) return null;
  const x = d.detail;
  if (/Token invalid|OAUTH_0/i.test(x)) return 'ClickUp rejected the token. Replace it with the full pk_… token.';
  if (x === 'not_in_channel') return 'Invite the Preflight app to the channel: /invite @Preflight';
  if (x === 'channel_not_found') return 'Slack can’t find that channel. For a private channel, invite @Preflight first.';
  if (x === 'invalid_auth' || x === 'token_revoked') return 'Slack rejected the token. Reinstall the app and paste the new xoxb- token.';
  if (/Invalid token|403/.test(x)) return 'Figma rejected the token, or it can’t open the file.';
  return x.length > 140 ? x.slice(0, 140) + '…' : x;
}

function TokenBox({ kind, connected, label, placeholder, help, onSave }: { kind: IntegrationKind; connected: boolean; label: string; placeholder: string; help: React.ReactNode; onSave: (t: string) => Promise<string> }) {
  const [open, setOpen] = useState(false); const [v, setV] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const [ok, setOk] = useState<string | null>(null);
  if (connected && !open) return <div className="row caption" style={{ gap: 10 }}><span style={{ color: 'var(--status-resolved, #2E9E6B)' }}>● Connected</span>{ok && <span className="muted">{ok}</span>}<span className="spacer" />
    <button className="link caption" onClick={() => { setOpen(true); setOk(null); }}>Replace {label}</button></div>;
  return <div className="col" style={{ gap: 8, padding: 12, borderRadius: 10, border: '1px dashed var(--plum-300)' }}>
    <span className="small medium">{connected ? `Replace your ${label}` : `Connect ${kind === 'clickup' ? 'ClickUp' : kind === 'figma' ? 'Figma' : 'Slack'}`}</span>
    <span className="caption muted">{help}</span>
    <div className="pill-input"><Icon name="lock" size={16} /><input type="password" value={v} onChange={e => setV(e.target.value)} placeholder={placeholder} autoComplete="off" />
      <button className="caption medium" style={{ color: 'var(--plum)' }} disabled={busy || !v.trim()} onClick={async () => {
        setBusy(true); setErr(null);
        try { const l = await onSave(v); setOk(l); setV(''); setOpen(false); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
      }}>{busy ? 'Checking…' : 'Save'}</button></div>
    {err && <span className="caption" style={{ color: '#C2385A' }}>{err}</span>}
    {connected && <button className="link caption" style={{ alignSelf: 'flex-start' }} onClick={() => setOpen(false)}>Cancel</button>}
  </div>;
}

export default function Integrations({ flight, workspaceId, onFlight, toast }:
  { flight: Flight; workspaceId: string | null; onFlight: (p: Partial<Flight>) => Promise<void>; toast: (m: string) => void }) {
  const [st, setSt] = useState<IntegrationStatus | null>(null);
  const [channel, setChannel] = useState(''); const [savedChannel, setSavedChannel] = useState<string | null>(null);
  const [cu, setCu] = useState(flight.clickup_task_url ?? ''); const [fd, setFd] = useState(flight.figma_url ?? ''); const [fm, setFm] = useState(flight.figma_url_mobile ?? '');
  const [log, setLog] = useState<Delivery[]>([]); const [testing, setTesting] = useState<IntegrationKind | null>(null);
  const [result, setResult] = useState<Partial<Record<IntegrationKind, Delivery>>>({}); const [err, setErr] = useState<Partial<Record<string, string>>>({});

  const refresh = useCallback(async () => {
    if (!workspaceId) return;
    setSt(await integrationStatus(workspaceId).catch(() => null));
    setLog(await deliveryStatus(flight.id, 10).catch(() => []));
  }, [workspaceId, flight.id]);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => { supabase.from('clients').select('slack_channel').eq('id', flight.client_id).single().then(({ data }) => { const c = (data as any)?.slack_channel ?? null; setSavedChannel(c); setChannel(c ?? ''); }); }, [flight.client_id]);
  useEffect(() => { setCu(flight.clickup_task_url ?? ''); setFd(flight.figma_url ?? ''); setFm(flight.figma_url_mobile ?? ''); }, [flight.clickup_task_url, flight.figma_url, flight.figma_url_mobile]);

  async function test(kind: IntegrationKind) {
    setTesting(kind); setErr(e => ({ ...e, [kind]: undefined })); setResult(r => ({ ...r, [kind]: undefined }));
    try {
      const rid = await testIntegration(flight.id, kind);
      const res = await waitForDeliveries(flight.id, d => d.label === 'Connection test' && (kind === 'figma' ? d.kind === 'figma_probe' : d.kind === kind), 15000);
      const d = res.find(x => x.id >= 0) ?? null; void rid;
      if (d) setResult(r => ({ ...r, [kind]: d }));
      if (d?.state === 'ok') toast(kind === 'figma' ? 'Figma file reachable' : `Test message sent to ${kind === 'slack' ? 'Slack' : 'ClickUp'}`);
    } catch (e: any) { setErr(x => ({ ...x, [kind]: e.message })); } finally { setTesting(null); refresh(); }
  }

  async function saveTask() {
    setErr(e => ({ ...e, clickupLink: undefined }));
    if (!cu.trim()) { await onFlight({ clickup_task_id: null, clickup_team_id: null, clickup_task_url: null }); toast('ClickUp task unlinked'); return; }
    const p = parseClickUp(cu); if (!p) { setErr(e => ({ ...e, clickupLink: 'Paste a ClickUp task link, like app.clickup.com/t/9015777318/1243w4qe412' })); return; }
    await onFlight({ clickup_task_id: p.id, clickup_team_id: p.team, clickup_task_url: cu.trim() }); toast('ClickUp task linked');
  }
  async function saveFigma() {
    setErr(e => ({ ...e, figmaLink: undefined }));
    const d = fd.trim() ? parseFigma(fd) : null; const m = fm.trim() ? parseFigma(fm) : null;
    if (fd.trim() && !d) { setErr(e => ({ ...e, figmaLink: 'Paste a Figma design link (figma.com/design/…).' })); return; }
    if (fm.trim() && !m) { setErr(e => ({ ...e, figmaLink: 'The mobile link isn’t a Figma design link.' })); return; }
    if (d && m && d.fileKey !== m.fileKey) { setErr(e => ({ ...e, figmaLink: 'Desktop and mobile frames need to be in the same Figma file.' })); return; }
    await onFlight({ figma_url: fd.trim() || null, figma_url_mobile: fm.trim() || null, figma_file_key: (d ?? m)?.fileKey ?? null,
      figma_node_desktop: d?.nodeId ?? null, figma_node_mobile: m?.nodeId ?? null } as any);
    toast(d || m ? 'Figma frames linked' : 'Figma unlinked');
  }
  async function saveChannel() {
    setErr(e => ({ ...e, slackChannel: undefined }));
    const c = channel.trim() ? parseSlackChannel(channel) : null;
    if (channel.trim() && !c) { setErr(e => ({ ...e, slackChannel: 'Paste the channel link (Copy link in Slack), its ID, or #channel-name.' })); return; }
    const { error } = await supabase.from('clients').update({ slack_channel: c }).eq('id', flight.client_id);
    if (error) { setErr(e => ({ ...e, slackChannel: error.message })); return; }
    setSavedChannel(c); setChannel(c ?? ''); toast(c ? 'Slack channel saved for this client' : 'Slack channel removed');
  }
  const cuParsed = flight.clickup_task_id ? { taskId: flight.clickup_task_id, teamId: flight.clickup_team_id } : {};

  if (!workspaceId) return null;
  return (
    <div className="col" style={{ gap: 18 }}>
      <div className="col" style={{ gap: 4 }}><span className="eyebrow">Integrations</span>
        <span className="caption muted">When a reviewer clicks Finish review, Preflight posts a summary to ClickUp and Slack, and pins every check as a comment in Figma.</span></div>

      {/* ClickUp */}
      <section className="intg">
        <div className="row" style={{ gap: 8 }}><Logo kind="clickup" /><span className="small medium grow">ClickUp</span>
          {st?.clickup && flight.clickup_task_id && <button className="btn ghost sm" disabled={testing === 'clickup'} onClick={() => test('clickup')}>{testing === 'clickup' ? 'Testing…' : 'Send test'}</button>}</div>
        <div className="pill-input"><Icon name="link" size={16} /><input value={cu} onChange={e => setCu(e.target.value)} placeholder="ClickUp task link for this flight" onKeyDown={e => e.key === 'Enter' && saveTask()} />
          <button className="caption medium" style={{ color: 'var(--plum)' }} onClick={saveTask}>Save</button></div>
        {err.clickupLink && <span className="caption" style={{ color: '#C2385A' }}>{err.clickupLink}</span>}
        <TokenBox kind="clickup" connected={!!st?.clickup} label="ClickUp token" placeholder="pk_…"
          help={<>In ClickUp: avatar → Settings → Apps → API Token → <b>Copy</b>. One token covers the whole workspace.</>}
          onSave={async t => { const l = await checkIntegration('clickup', t, cuParsed); await saveIntegrationToken(workspaceId, 'clickup', t); await refresh(); toast('ClickUp connected'); return l; }} />
        {result.clickup && <div className="row" style={{ gap: 8 }}><StateChip d={result.clickup} /><span className="caption muted">{explain(result.clickup) ?? 'Check the task’s activity in ClickUp.'}</span></div>}
        {err.clickup && <span className="caption" style={{ color: '#C2385A' }}>{err.clickup}</span>}
      </section>

      {/* Slack */}
      <section className="intg">
        <div className="row" style={{ gap: 8 }}><Logo kind="slack" /><span className="small medium grow">Slack</span>
          {(st?.slack || st?.slack_webhook) && (savedChannel || st?.slack_webhook) && <button className="btn ghost sm" disabled={testing === 'slack'} onClick={() => test('slack')}>{testing === 'slack' ? 'Testing…' : 'Send test'}</button>}</div>
        <div className="pill-input"><span className="caption muted" style={{ fontWeight: 600 }}>#</span><input value={channel} onChange={e => setChannel(e.target.value)} placeholder="Client channel link, ID or #name" onKeyDown={e => e.key === 'Enter' && saveChannel()} />
          <button className="caption medium" style={{ color: 'var(--plum)' }} onClick={saveChannel}>Save</button></div>
        <span className="caption muted">Saved for the whole client, so every flight for this client posts to the same channel.</span>
        {err.slackChannel && <span className="caption" style={{ color: '#C2385A' }}>{err.slackChannel}</span>}
        <TokenBox kind="slack" connected={!!(st?.slack || st?.slack_webhook)} label="Slack token" placeholder="xoxb-…"
          help={<>1. <a className="link" href={SLACK_APP_URL} target="_blank" rel="noopener">Create the Preflight Slack app</a> (pre-filled, pick your workspace). 2. Install it to the workspace. 3. Copy the <b>Bot User OAuth Token</b> from OAuth &amp; Permissions and paste it here.</>}
          onSave={async t => { const l = await checkIntegration('slack', t, { channel: savedChannel }); await saveIntegrationToken(workspaceId, /^https:/.test(t.trim()) ? 'slack_webhook' : 'slack', t); await refresh(); toast('Slack connected'); return l; }} />
        {result.slack && <div className="row" style={{ gap: 8 }}><StateChip d={result.slack} /><span className="caption muted">{explain(result.slack) ?? 'Check the channel in Slack.'}</span></div>}
        {err.slack && <span className="caption" style={{ color: '#C2385A' }}>{err.slack}</span>}
      </section>

      {/* Figma */}
      <section className="intg">
        <div className="row" style={{ gap: 8 }}><Logo kind="figma" /><span className="small medium grow">Figma</span>
          {st?.figma && flight.figma_file_key && <button className="btn ghost sm" disabled={testing === 'figma'} onClick={() => test('figma')}>{testing === 'figma' ? 'Testing…' : 'Test'}</button>}</div>
        <div className="pill-input"><Icon name="desktop" size={16} /><input value={fd} onChange={e => setFd(e.target.value)} placeholder="Desktop frame link (Copy link to selection)" /></div>
        <div className="pill-input"><Icon name="mobile" size={16} /><input value={fm} onChange={e => setFm(e.target.value)} placeholder="Mobile frame link (optional)" />
          <button className="caption medium" style={{ color: 'var(--plum)' }} onClick={saveFigma}>Save</button></div>
        <span className="caption muted">Each check is pinned to the matching frame, at the same spot, as a Figma comment.</span>
        {err.figmaLink && <span className="caption" style={{ color: '#C2385A' }}>{err.figmaLink}</span>}
        <TokenBox kind="figma" connected={!!st?.figma} label="Figma token" placeholder="figd_…"
          help={<>In Figma: Settings → Security → Personal access tokens → Generate. Give it <b>File content: Read</b> and <b>Comments: Write</b>.</>}
          onSave={async t => { const l = await checkIntegration('figma', t, { fileKey: flight.figma_file_key }); await saveIntegrationToken(workspaceId, 'figma', t); await refresh(); toast('Figma connected'); return l; }} />
        {result.figma && <div className="row" style={{ gap: 8 }}><StateChip d={result.figma} /><span className="caption muted">{explain(result.figma) ?? 'Frames found. Comments will pin to them.'}</span></div>}
        {err.figma && <span className="caption" style={{ color: '#C2385A' }}>{err.figma}</span>}
      </section>

      {log.length > 0 && <section className="col" style={{ gap: 8 }}>
        <div className="row"><span className="eyebrow grow">Recent deliveries</span><button className="link caption" onClick={refresh}>Refresh</button></div>
        {log.slice(0, 8).map(d => <div key={d.id} className="row caption" style={{ gap: 8, alignItems: 'flex-start' }}>
          <span style={{ width: 54, textTransform: 'capitalize' }} className="medium">{d.kind === 'figma_probe' ? 'Figma' : d.kind}</span>
          <span className="grow muted">{d.label}{explain(d) ? ` · ${explain(d)}` : ''}</span><StateChip d={d} /><span className="muted" style={{ whiteSpace: 'nowrap' }}>{ago(d.created_at)}</span></div>)}
      </section>}
    </div>
  );
}
