import { useEffect, useRef, useState } from 'react';
import { deleteClient, deleteFlight, parseFigma, updateClient, updateFlight } from '../lib/api';
import { supabase } from '../lib/supabase';
import type { Client, Flight } from '../lib/types';
import { Icon, useToast } from './ui';
import { parseClickUp } from './ClickUpPanel';
import FolderAccess from './FolderAccess';
import { useAuth } from '../lib/auth';

// Figma frame links → the fields Finish review uses to pin comments
export function figmaFields(desktop: string, mobile: string): Partial<Flight> {
  const d = desktop.trim() ? parseFigma(desktop) : null; const m = mobile.trim() ? parseFigma(mobile) : null;
  if (desktop.trim() && !d) throw new Error('The desktop Figma link isn’t a Figma design link (figma.com/design/…).');
  if (mobile.trim() && !m) throw new Error('The mobile Figma link isn’t a Figma design link (figma.com/design/…).');
  if (d && m && d.fileKey !== m.fileKey) throw new Error('Desktop and mobile frames need to be in the same Figma file.');
  if ((d && !d.nodeId) || (m && !m.nodeId)) throw new Error('Link to a frame, not the whole file: in Figma, right-click the frame → Copy link to selection.');
  return { figma_url: desktop.trim() || null, figma_url_mobile: mobile.trim() || null, figma_file_key: (d ?? m)?.fileKey ?? null,
    figma_node_desktop: d?.nodeId ?? null, figma_node_mobile: m?.nodeId ?? null };
}
export function FigmaFields({ desktop, mobile, setDesktop, setMobile }: { desktop: string; mobile: string; setDesktop: (v: string) => void; setMobile: (v: string) => void }) {
  return <div className="col" style={{ gap: 8 }}>
    <div className="row" style={{ gap: 24, alignItems: 'flex-start' }}>
      <div className="field grow"><label>Figma frame · desktop (optional)</label><input value={desktop} onChange={e => setDesktop(e.target.value)} placeholder="https://www.figma.com/design/…?node-id=…" /></div>
      <div className="field grow"><label>Figma frame · mobile (optional)</label><input value={mobile} onChange={e => setMobile(e.target.value)} placeholder="https://www.figma.com/design/…?node-id=…" /></div>
    </div>
    <span className="caption muted">In Figma, right-click the frame → <b>Copy link to selection</b>. When the review is finished, each check is pinned to the same spot on the matching frame.</span>
  </div>;
}

// Same page key the snippet uses: path + meaningful query, without preview / tracking parameters
export function cleanPath(p: string): string {
  let u: URL; try { u = new URL(p, 'https://x.invalid'); } catch { return p; }
  ['preview_theme_id', '_pos', '_sid', '_ss', '_psq', '_v', 'fbclid', 'gclid', 'variant'].forEach(k => u.searchParams.delete(k));
  [...u.searchParams.keys()].forEach(k => { if (/^utm_/.test(k)) u.searchParams.delete(k); });
  const q = u.searchParams.toString(); return (u.pathname.replace(/\/+$/, '') || '/') + (q ? '?' + q : '');
}
const startPath = (url: string | null) => { try { return url ? cleanPath(new URL(url).pathname + new URL(url).search) : null; } catch { return null; } };

export const isStaff = (email: string) => /@enchant\.digital$/i.test(email.trim());
export const clientLink = (c: Client) => `${location.origin}/c/${c.share_slug}`;
export async function copyText(t: string) { try { await navigator.clipboard.writeText(t); return true; } catch { return false; } }

// ⋯ menu
export function DotsMenu({ items, light }: { items: { label: string; icon: string; danger?: boolean; onClick: () => void }[]; light?: boolean }) {
  const [open, setOpen] = useState(false); const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!open) return; const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); }; document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h); }, [open]);
  return (
    <div className={`dots${open ? ' open' : ''}`} ref={ref} onClick={e => { e.preventDefault(); e.stopPropagation(); }} data-no-dust>
      <button className={`dots-btn ${light ? 'light' : ''}`} aria-label="More actions" onClick={() => setOpen(!open)}><Icon name="more" size={18} /></button>
      {open && <div className="menu" role="menu">
        {items.map(i => <button key={i.label} role="menuitem" className={i.danger ? 'danger' : ''} onClick={() => { setOpen(false); i.onClick(); }}><Icon name={i.icon} size={16} />{i.label}</button>)}
      </div>}
    </div>
  );
}

export function ConfirmModal({ title, body, confirmLabel, typeToConfirm, onCancel, onConfirm }:
  { title: string; body: string; confirmLabel: string; typeToConfirm?: string; onCancel: () => void; onConfirm: () => Promise<void> }) {
  const [typed, setTyped] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const ok = !typeToConfirm || typed.trim().toLowerCase() === typeToConfirm.trim().toLowerCase();
  return (
    <div className="scrim" onMouseDown={e => e.target === e.currentTarget && onCancel()}>
      <div className="modal" style={{ width: 460 }} data-no-dust>
        <h2>{title}</h2>
        <span className="muted">{body}</span>
        {typeToConfirm && <div className="field"><label>Type “{typeToConfirm}” to confirm</label><input value={typed} onChange={e => setTyped(e.target.value)} autoFocus /></div>}
        {err && <span className="small" style={{ color: 'var(--plum)' }}>{err}</span>}
        <div className="row" style={{ gap: 12 }}><span className="spacer" />
          <button className="btn ghost" onClick={onCancel}>Cancel</button>
          <button className="btn danger" disabled={!ok || busy} onClick={async () => { setBusy(true); try { await onConfirm(); } catch (e: any) { setErr(e.message); setBusy(false); } }}>{busy ? 'Deleting…' : confirmLabel}</button></div>
      </div>
    </div>
  );
}

export function EditFlightModal({ flight, clients, onClose, onSaved }: { flight: Flight; clients: Client[]; onClose: () => void; onSaved: (f: Flight) => void }) {
  const [title, setTitle] = useState(flight.title); const [url, setUrl] = useState(flight.url ?? '');
  const [clientId, setClientId] = useState(flight.client_id); const [deadline, setDeadline] = useState(flight.deadline ?? '');
  const [cu, setCu] = useState(flight.clickup_task_url ?? ''); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [fd, setFd] = useState(flight.figma_url ?? ''); const [fm, setFm] = useState(flight.figma_url_mobile ?? '');
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      const patch: Partial<Flight> = { title: title.trim() || flight.title, client_id: clientId, deadline: deadline || null };
      if (flight.kind === 'website') { let u = url.trim(); if (!u) throw new Error('Add the site URL.'); if (!/^https?:\/\//.test(u)) u = 'https://' + u; patch.url = u; }
      if (cu.trim() !== (flight.clickup_task_url ?? '')) {
        if (!cu.trim()) Object.assign(patch, { clickup_task_id: null, clickup_team_id: null, clickup_task_url: null });
        else { const p = parseClickUp(cu); if (!p) throw new Error('That doesn’t look like a ClickUp task link.'); Object.assign(patch, { clickup_task_id: p.id, clickup_team_id: p.team, clickup_task_url: cu.trim() }); }
      }
      if (fd.trim() !== (flight.figma_url ?? '') || fm.trim() !== (flight.figma_url_mobile ?? '')) Object.assign(patch, figmaFields(fd, fm));
      const saved = await updateFlight(flight.id, patch);
      // New link opens a different start page (e.g. a new draft theme with a new page handle):
      // move the checks left on the old start page so their pins follow.
      const from = startPath(flight.url), to = startPath(patch.url ?? flight.url);
      if (from && to && from !== to) {
        const { data } = await supabase.from('checks').select('id, page_path').eq('flight_id', flight.id);
        const ids = (data ?? []).filter((c: any) => cleanPath(c.page_path ?? '/') === from).map((c: any) => c.id);
        if (ids.length) await supabase.from('checks').update({ page_path: to }).in('id', ids);
      }
      onSaved(saved);
    } catch (e: any) { setErr(e.message); setBusy(false); }
  }
  return (
    <div className="scrim" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <form className="modal" onSubmit={save} data-no-dust>
        <div className="row"><div className="col grow" style={{ gap: 6 }}><span className="eyebrow">Edit flight</span><h2>{flight.title}</h2></div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" /></button></div>
        <div className="field"><label>Flight name</label><input value={title} onChange={e => setTitle(e.target.value)} /></div>
        {flight.kind === 'website' && <div className="field"><label>Site URL</label><input value={url} onChange={e => setUrl(e.target.value)} placeholder="https://…" />
          <span className="caption muted">Changing the URL keeps all checks. Pins stay on the same page paths, so use this for a new draft theme or staging link.</span></div>}
        <div className="row" style={{ gap: 24, alignItems: 'flex-start' }}>
          <div className="field grow"><label>Client</label><select value={clientId} onChange={e => setClientId(e.target.value)}>{clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
          <div className="field grow"><label>Launch window</label><input type="date" value={deadline} onChange={e => setDeadline(e.target.value)} /></div>
        </div>
        <div className="field"><label>ClickUp task</label><input value={cu} onChange={e => setCu(e.target.value)} placeholder="https://app.clickup.com/t/…" /></div>
        <FigmaFields desktop={fd} mobile={fm} setDesktop={setFd} setMobile={setFm} />
        {err && <span className="small" style={{ color: 'var(--plum)' }}>{err}</span>}
        <div className="row" style={{ gap: 12 }}><span className="spacer" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button></div>
      </form>
    </div>
  );
}

export function EditClientModal({ client, onClose, onSaved }: { client: Client; onClose: () => void; onSaved: (c: Client) => void }) {
  const [name, setName] = useState(client.name); const [website, setWebsite] = useState(client.website ?? ''); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [slug, setSlug] = useState(client.share_slug ?? ''); const [note, setNote] = useState<string | null>(null);
  return (
    <div className="scrim" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <form className="modal" style={{ width: 480 }} data-no-dust onSubmit={async e => { e.preventDefault(); if (!name.trim()) return; setBusy(true);
        try { onSaved(await updateClient(client.id, { name: name.trim(), website: website.trim() || null })); } catch (e: any) { setErr(e.message); setBusy(false); } }}>
        <div className="row"><h2 className="grow">Edit client.</h2><button type="button" className="icon-btn" onClick={onClose}><Icon name="close" /></button></div>
        <div className="field"><label>Client name</label><input value={name} onChange={e => setName(e.target.value)} autoFocus /></div>
        <div className="field"><label>Website</label><input value={website} onChange={e => setWebsite(e.target.value)} placeholder="https://…" /></div>
        {slug && <div className="field"><label>Client link</label>
          <div className="pill-input"><Icon name="link" size={16} /><input readOnly value={`${location.origin}/c/${slug}`} onFocus={e => e.target.select()} />
            <button type="button" className="small medium" style={{ color: 'var(--plum)' }} onClick={async () => { await copyText(`${location.origin}/c/${slug}`); setNote('Client link copied.'); }}>Copy</button></div>
          <span className="caption muted">Anyone with this link can see and review every {client.name} flight, without an account. {' '}
            <button type="button" className="link-btn" onClick={async () => { const { data, error } = await supabase.rpc('reset_client_link', { p_client: client.id }); if (error) setErr(error.message); else { setSlug(data as string); setNote('New link created. The old one no longer works.'); } }}>Reset link</button></span>
          {note && <span className="caption" style={{ color: 'var(--plum)' }}>{note}</span>}</div>}
        {err && <span className="small" style={{ color: 'var(--plum)' }}>{err}</span>}
        <div className="row" style={{ gap: 12 }}><span className="spacer" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>Save</button></div>
      </form>
    </div>
  );
}

// Shared hooks for flight / client actions
export function useFlightActions(clients: Client[], refresh: () => Promise<void>, after?: { onDeleted?: () => void; onSaved?: (f: Flight) => void }) {
  const [editing, setEditing] = useState<Flight | null>(null); const [deleting, setDeleting] = useState<Flight | null>(null);
  const { toast, node: toastNode } = useToast();
  const node = <>{toastNode}
    {editing && <EditFlightModal flight={editing} clients={clients} onClose={() => setEditing(null)} onSaved={async f => { setEditing(null); after?.onSaved?.(f); await refresh(); }} />}
    {deleting && <ConfirmModal title="Delete this flight?" confirmLabel="Delete flight"
      body={`“${deleting.title}” and all of its checks, voice notes, replies and approvals will be permanently deleted. This can’t be undone.`}
      onCancel={() => setDeleting(null)} onConfirm={async () => { await deleteFlight(deleting.id); setDeleting(null); await refresh(); after?.onDeleted?.(); }} />}
  </>;
  const items = (f: Flight) => [
    { label: 'Copy flight link', icon: 'link', onClick: async () => { const u = `${location.origin}/f/${f.share_slug}`; toast(await copyText(u) ? `Link to “${f.title}” copied. Only this flight opens.` : u); } },
    { label: 'Edit flight', icon: 'settings', onClick: () => setEditing(f) },
    ...(f.url ? [{ label: 'Open live site', icon: 'arrowRight', onClick: () => window.open(f.url!, '_blank', 'noopener') }] : []),
    { label: 'Delete flight', icon: 'close', danger: true, onClick: () => setDeleting(f) },
  ];
  return { items, node };
}

export function useClientActions(refresh: () => Promise<void>, onDeleted?: () => void) {
  const [editing, setEditing] = useState<Client | null>(null); const [deleting, setDeleting] = useState<{ c: Client; n: number } | null>(null);
  const { toast, node: toastNode } = useToast(); const [access, setAccess] = useState<Client | null>(null);
  const staff = isStaff(useAuth().email);
  const node = <>{toastNode}
    {access && <FolderAccess client={access} onClose={() => setAccess(null)} />}
    {editing && <EditClientModal client={editing} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await refresh(); }} />}
    {deleting && <ConfirmModal title={`Delete ${deleting.c.name}?`} confirmLabel="Delete client" typeToConfirm={deleting.c.name}
      body={`This permanently deletes the ${deleting.c.name} folder${deleting.n ? ` and its ${deleting.n} flight${deleting.n === 1 ? '' : 's'}, with every check, voice note and approval` : ''}. This can’t be undone.`}
      onCancel={() => setDeleting(null)} onConfirm={async () => { await deleteClient(deleting.c.id); setDeleting(null); await refresh(); onDeleted?.(); }} />}
  </>;
  const copy = async (c: Client) => toast(await copyText(clientLink(c)) ? `Client link copied. It opens every ${c.name} flight.` : clientLink(c));
  const items = (c: Client, flightCount: number) => [
    ...(c.share_slug ? [{ label: 'Copy client link', icon: 'link', onClick: () => copy(c) }] : []),
    ...(staff ? [{ label: 'Manage access', icon: 'users', onClick: () => setAccess(c) }] : []),
    { label: 'Edit client', icon: 'settings', onClick: () => setEditing(c) },
    { label: 'Delete client', icon: 'close', danger: true, onClick: () => setDeleting({ c, n: flightCount }) },
  ];
  return { items, node, copy };
}
