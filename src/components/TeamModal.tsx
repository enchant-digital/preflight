import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { Avatar, Icon } from './ui';

type Member = { email: string; name: string; role: string };
export default function TeamModal({ workspace, onClose, onRenamed }: { workspace: { id: string; name: string }; onClose: () => void; onRenamed: (n: string) => void }) {
  const [members, setMembers] = useState<Member[]>([]); const [invites, setInvites] = useState<string[]>([]);
  const [email, setEmail] = useState(''); const [name, setName] = useState(workspace.name);
  const [msg, setMsg] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const load = async () => { const { data } = await supabase.rpc('list_members', { p_ws: workspace.id }); if (data) { setMembers((data as any).members); setInvites((data as any).invites); } };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function invite(e: React.FormEvent) {
    e.preventDefault(); if (!email.includes('@')) return; setBusy(true); setMsg(null);
    const { data, error } = await supabase.rpc('invite_member', { p_ws: workspace.id, p_email: email });
    setBusy(false);
    if (error) { setMsg(error.message); return; }
    setMsg(data === 'added' ? `${email} has been added to ${name}.` : `Invite saved. When ${email} signs up at ${window.location.host}, they'll join ${name} automatically.`);
    setEmail(''); load();
  }
  async function rename() { if (name.trim() && name !== workspace.name) { await supabase.rpc('rename_workspace', { p_ws: workspace.id, p_name: name.trim() }); onRenamed(name.trim()); } }

  return (
    <div className="scrim" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={{ width: 520 }}>
        <div className="row"><div className="col grow" style={{ gap: 6 }}><span className="eyebrow">Workspace</span><h2>Invite your crew.</h2></div>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" /></button></div>
        <div className="field"><label>Workspace name</label><input value={name} onChange={e => setName(e.target.value)} onBlur={rename} /></div>
        <form className="row" style={{ gap: 10 }} onSubmit={invite}>
          <div className="pill-input grow"><Icon name="send" size={16} /><input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="teammate@company.com" /></div>
          <button className="btn dark" disabled={busy}>Invite</button>
        </form>
        {msg && <div className="note small">{msg}</div>}
        <span className="eyebrow">Members</span>
        {members.map(m => <div key={m.email} className="row" style={{ gap: 12 }}><Avatar name={m.name} /><div className="col grow"><span className="small medium">{m.name}</span><span className="caption muted">{m.email}</span></div><span className="caption muted">{m.role === 'owner' ? 'Owner' : 'Member'}</span></div>)}
        {invites.map(i => <div key={i} className="row" style={{ gap: 12 }}><span className="avatar" style={{ background: 'var(--hairline)', color: 'var(--muted)' }}>?</span><span className="small grow">{i}</span><span className="caption muted">Invited</span></div>)}
        <span className="caption muted">Clients don’t need an account. Share a flight’s link from the canvas instead.</span>
      </div>
    </div>
  );
}
