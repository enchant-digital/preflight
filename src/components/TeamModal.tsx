import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { Client, Flight } from '../lib/types';
import { Avatar, Icon } from './ui';

type Access = { role: 'owner' | 'member'; access: 'all' | 'some'; client_ids: string[]; flight_ids: string[] };
type Member = Access & { user_id: string; email: string; name: string; staff?: boolean };
type Invite = Access & { email: string };
const FULL: Access = { role: 'member', access: 'all', client_ids: [], flight_ids: [] };

export function accessSummary(a: Access, clients: Client[], flights: Flight[]) {
  if (a.role === 'owner') return 'Owner · everything';
  if (a.access === 'all') return 'All clients';
  const c = a.client_ids.map(id => clients.find(x => x.id === id)?.name).filter(Boolean) as string[];
  const f = a.flight_ids.filter(id => flights.some(x => x.id === id)).length;
  const parts = [c.length ? (c.length <= 2 ? c.join(', ') : `${c.length} clients`) : '', f ? `${f} flight${f === 1 ? '' : 's'}` : ''].filter(Boolean);
  return parts.length ? parts.join(' + ') : 'No access yet';
}

// Pick role + which client folders / individual flights someone can open
function AccessPicker({ value, onChange, clients, flights }: { value: Access; onChange: (a: Access) => void; clients: Client[]; flights: Flight[] }) {
  const [openC, setOpenC] = useState<string | null>(null);
  const toggle = (k: 'client_ids' | 'flight_ids', id: string) => onChange({ ...value, [k]: value[k].includes(id) ? value[k].filter(x => x !== id) : [...value[k], id] });
  return (
    <div className="col access-box">
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {([['owner', 'Owner', 'Sees everything and manages people'], ['all', 'All clients', 'Sees every client and flight'], ['some', 'Only selected', 'Sees just the folders or flights you tick']] as const).map(([k, l, d]) => {
          const on = k === 'owner' ? value.role === 'owner' : value.role !== 'owner' && value.access === k;
          return <button type="button" key={k} className={`seg ${on ? 'on' : ''}`} title={d}
            onClick={() => onChange(k === 'owner' ? { ...value, role: 'owner', access: 'all' } : { ...value, role: 'member', access: k })}>{l}</button>;
        })}
      </div>
      {value.role !== 'owner' && value.access === 'some' && <div className="col access-list">
        {clients.length === 0 && <span className="caption muted">No clients yet.</span>}
        {clients.map(c => {
          const fl = flights.filter(f => f.client_id === c.id); const whole = value.client_ids.includes(c.id);
          const picked = fl.filter(f => value.flight_ids.includes(f.id)).length;
          return <div key={c.id} className="col" style={{ gap: 4 }}>
            <div className="row" style={{ gap: 10 }}>
              <label className="row grow" style={{ gap: 10, cursor: 'pointer' }}><input type="checkbox" checked={whole} onChange={() => toggle('client_ids', c.id)} />
                <Icon name="folder" size={16} /><span className="small medium">{c.name}</span>
                <span className="caption muted">{whole ? 'whole folder' : picked ? `${picked} of ${fl.length} flights` : `${fl.length} flight${fl.length === 1 ? '' : 's'}`}</span></label>
              {!whole && fl.length > 0 && <button type="button" className="link-btn caption" onClick={() => setOpenC(openC === c.id ? null : c.id)}>{openC === c.id ? 'Hide flights' : 'Pick flights'}</button>}
            </div>
            {!whole && openC === c.id && fl.map(f => <label key={f.id} className="row" style={{ gap: 10, paddingLeft: 28, cursor: 'pointer' }}>
              <input type="checkbox" checked={value.flight_ids.includes(f.id)} onChange={() => toggle('flight_ids', f.id)} /><span className="small">{f.title}</span></label>)}
          </div>;
        })}
      </div>}
    </div>
  );
}

export default function TeamModal({ workspace, clients, flights, onClose, onRenamed }:
  { workspace: { id: string; name: string }; clients: Client[]; flights: Flight[]; onClose: () => void; onRenamed: (n: string) => void }) {
  const [members, setMembers] = useState<Member[]>([]); const [invites, setInvites] = useState<Invite[]>([]);
  const [owner, setOwner] = useState(false); const [me, setMe] = useState('');
  const [email, setEmail] = useState(''); const [inv, setInv] = useState<Access>(FULL); const [showInv, setShowInv] = useState(false);
  const [name, setName] = useState(workspace.name); const [msg, setMsg] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<{ key: string; a: Access } | null>(null);
  const load = async () => {
    const { data, error } = await supabase.rpc('list_members', { p_ws: workspace.id });
    if (error) { setMsg(error.message); return; }
    const d = data as any; setMembers(d.members); setInvites(d.invites); setOwner(!!d.is_owner); setMe(d.me);
  };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function invite(e: React.FormEvent) {
    e.preventDefault(); if (!email.includes('@')) return; setBusy(true); setMsg(null);
    const { data, error } = await supabase.rpc('invite_member', { p_ws: workspace.id, p_email: email, p_role: inv.role, p_access: inv.access, p_clients: inv.client_ids, p_flights: inv.flight_ids });
    setBusy(false);
    if (error) { setMsg(error.message); return; }
    setMsg(data === 'added' ? `${email} has been added (${accessSummary(inv, clients, flights)}).` : `Invite saved. When ${email} signs up at ${location.host}, they’ll get: ${accessSummary(inv, clients, flights)}.`);
    setEmail(''); setInv(FULL); setShowInv(false); load();
  }
  async function saveEdit() {
    if (!edit) return; setBusy(true); setMsg(null);
    const m = members.find(x => x.user_id === edit.key);
    const { error } = m
      ? await supabase.rpc('set_member_access', { p_ws: workspace.id, p_user: m.user_id, p_role: edit.a.role, p_access: edit.a.access, p_clients: edit.a.client_ids, p_flights: edit.a.flight_ids })
      : await supabase.rpc('update_invite', { p_ws: workspace.id, p_email: edit.key, p_role: edit.a.role, p_access: edit.a.access, p_clients: edit.a.client_ids, p_flights: edit.a.flight_ids });
    setBusy(false); if (error) { setMsg(error.message); return; }
    setEdit(null); load();
  }
  async function remove(key: string, isMember: boolean) {
    setMsg(null);
    const { error } = isMember ? await supabase.rpc('remove_member', { p_ws: workspace.id, p_user: key }) : await supabase.rpc('revoke_invite', { p_ws: workspace.id, p_email: key });
    if (error) setMsg(error.message); else { setEdit(null); load(); }
  }
  async function rename() { if (owner && name.trim() && name !== workspace.name) { await supabase.rpc('rename_workspace', { p_ws: workspace.id, p_name: name.trim() }); onRenamed(name.trim()); } }

  const row = (key: string, title: string, sub: string, a: Access, isMember: boolean, avatar: React.ReactNode) => {
    const open = edit?.key === key;
    return <div key={key} className="col person">
      <div className="row" style={{ gap: 12 }}>{avatar}
        <div className="col grow" style={{ minWidth: 0 }}><span className="small medium">{title}</span><span className="caption muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{sub}</span></div>
        {(a as Member).staff ? <span className="caption muted">Enchant admin · everything</span> : owner ? <button className="access-chip" onClick={() => setEdit(open ? null : { key, a: { ...a } })}>{accessSummary(a, clients, flights)}<Icon name="settings" size={14} /></button>
          : <span className="caption muted">{accessSummary(a, clients, flights)}</span>}
      </div>
      {open && edit && <div className="col" style={{ gap: 10, paddingLeft: 44 }}>
        <AccessPicker value={edit.a} onChange={a => setEdit({ key, a })} clients={clients} flights={flights} />
        <div className="row" style={{ gap: 10 }}>
          {key !== me && <button className="link-btn small danger-text" onClick={() => remove(key, isMember)}>{isMember ? 'Remove from workspace' : 'Cancel invite'}</button>}
          <span className="spacer" /><button className="btn ghost" onClick={() => setEdit(null)}>Cancel</button>
          <button className="btn primary" disabled={busy} onClick={saveEdit}>Save access</button></div>
      </div>}
    </div>;
  };

  return (
    <div className="scrim" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={{ width: 600 }} data-no-dust>
        <div className="row"><div className="col grow" style={{ gap: 6 }}><span className="eyebrow">People & access</span><h2>Who can see what.</h2></div>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" /></button></div>
        <div className="field"><label>Workspace name</label><input value={name} onChange={e => setName(e.target.value)} onBlur={rename} disabled={!owner} /></div>

        {owner ? <form className="col" style={{ gap: 10 }} onSubmit={invite}>
          <div className="row" style={{ gap: 10 }}>
            <div className="pill-input grow"><Icon name="send" size={16} /><input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="teammate@company.com" /></div>
            <button type="button" className="access-chip" onClick={() => setShowInv(!showInv)}>{accessSummary(inv, clients, flights)}<Icon name="settings" size={14} /></button>
            <button className="btn dark" disabled={busy}>Invite</button>
          </div>
          {showInv && <AccessPicker value={inv} onChange={setInv} clients={clients} flights={flights} />}
        </form> : <span className="caption muted">Only workspace owners can invite people or change access.</span>}
        {msg && <div className="note small">{msg}</div>}

        <span className="eyebrow">Team</span>
        <div className="col" style={{ gap: 4 }}>
          {members.map(m => row(m.user_id, m.name + (m.user_id === me ? ' (you)' : ''), m.email, m, true, <Avatar name={m.name} />))}
          {invites.map(i => row(i.email, i.email, 'Invited · joins when they sign up', i, false, <span className="avatar" style={{ background: 'var(--hairline)', color: 'var(--muted)' }}>?</span>))}
        </div>

        <div className="note small col" style={{ gap: 4 }}>
          <span className="medium">Clients don’t need an account.</span>
          <span className="muted">Send a client their folder with <b>⋯ → Copy client link</b> on the client. They only see that client’s flights. For a single flight, use <b>⋯ → Copy flight link</b> on the flight card.</span>
        </div>
      </div>
    </div>
  );
}
