import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { Client } from '../lib/types';
import { Avatar, Icon } from './ui';
import { clientLink, copyText } from './Manage';

type P = { key: string; email: string; name: string; staff: boolean; all: boolean; on: boolean; some_flights: number; invited?: boolean };

// ⋯ → Manage access on a client folder: who can see this folder, invite client users into it, copy the client link
export default function FolderAccess({ client, onClose }: { client: Client; onClose: () => void }) {
  const [people, setPeople] = useState<P[]>([]); const [email, setEmail] = useState('');
  const [msg, setMsg] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [loaded, setLoaded] = useState(false);
  const load = async () => {
    const { data, error } = await supabase.rpc('folder_people', { p_client: client.id });
    if (error) { setMsg(error.message); setLoaded(true); return; }
    const d = data as any; setPeople([...d.members, ...d.invites.map((i: P) => ({ ...i, invited: true }))]); setLoaded(true);
  };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function toggle(p: P) {
    setPeople(ps => ps.map(x => x.key === p.key ? { ...x, on: !x.on } : x));
    const { error } = await supabase.rpc('set_folder_access', { p_client: client.id, p_key: p.key, p_on: !p.on });
    if (error) { setMsg(error.message); load(); }
  }
  async function add(e: React.FormEvent) {
    e.preventDefault(); if (!email.includes('@')) return; setBusy(true); setMsg(null);
    const { data, error } = await supabase.rpc('add_to_folder', { p_client: client.id, p_email: email });
    setBusy(false); if (error) { setMsg(error.message); return; }
    setMsg(data === 'added' ? `${email} can now see ${client.name}.` : `Invite saved. When ${email} signs up at ${location.host}, they’ll see only ${client.name}.`);
    setEmail(''); load();
  }

  const staff = people.filter(p => p.staff || p.all); const rest = people.filter(p => !p.staff && !p.all);
  return (
    <div className="scrim" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={{ width: 560 }} data-no-dust>
        <div className="row"><div className="col grow" style={{ gap: 6 }}><span className="eyebrow">Folder access</span><h2>Who can see {client.name}.</h2></div>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" /></button></div>

        <form className="row" style={{ gap: 10 }} onSubmit={add}>
          <div className="pill-input grow"><Icon name="send" size={16} /><input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder={`someone@${(client.website ?? 'client.com').replace(/^https?:\/\/(www\.)?/, '').replace(/\/.*$/, '')}`} /></div>
          <button className="btn dark" disabled={busy}>Give access</button>
        </form>
        <span className="caption muted">They sign in with this email and only see the {client.name} folder.</span>
        {msg && <div className="note small">{msg}</div>}

        <span className="eyebrow">Can see this folder</span>
        <div className="col" style={{ gap: 4 }}>
          {!loaded && <span className="caption muted">Loading…</span>}
          {rest.map(p => <label key={p.key} className="row person" style={{ gap: 12, cursor: 'pointer' }}>
            {p.invited ? <span className="avatar" style={{ background: 'var(--hairline)', color: 'var(--muted)' }}>?</span> : <Avatar name={p.name} />}
            <div className="col grow" style={{ minWidth: 0 }}><span className="small medium">{p.invited ? p.email : p.name}</span>
              <span className="caption muted">{p.invited ? 'Invited · joins when they sign up' : p.email}{!p.on && p.some_flights ? ` · ${p.some_flights} flight${p.some_flights === 1 ? '' : 's'} only` : ''}</span></div>
            <input type="checkbox" className="switch" checked={p.on} onChange={() => toggle(p)} />
          </label>)}
          {loaded && rest.length === 0 && <span className="caption muted">No client users yet. Add someone above.</span>}
          {staff.length > 0 && <div className="row" style={{ gap: 8, flexWrap: 'wrap', paddingTop: 8 }}>
            <span className="caption muted">Always see every folder:</span>
            {staff.map(p => <span key={p.key} className="caption access-chip" style={{ cursor: 'default' }}>{p.invited ? p.email : p.name}</span>)}</div>}
        </div>

        {client.share_slug && <div className="note small col" style={{ gap: 6 }}>
          <span className="medium">No account needed? Send the client link instead.</span>
          <div className="row" style={{ gap: 10 }}><span className="caption muted grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{clientLink(client)}</span>
            <button className="link-btn small" onClick={async () => { await copyText(clientLink(client)); setMsg('Client link copied.'); }}>Copy</button></div>
          <span className="caption muted">Anyone with the link can review {client.name}’s flights, and nothing else.</span>
        </div>}
      </div>
    </div>
  );
}
