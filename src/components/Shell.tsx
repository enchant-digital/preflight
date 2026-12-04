import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { listClients, listFlights } from '../lib/api';
import type { Client, Flight } from '../lib/types';
import { useAuth } from '../lib/auth';
import { Avatar, Icon, Lockup, ThemeToggle } from './ui';
import { useTheme } from '../lib/theme';
import NewFlightModal from './NewFlightModal';
import TeamModal from './TeamModal';
import { DotsMenu, isStaff, useClientActions } from './Manage';
import { supabase } from '../lib/supabase';

type Workspace = { id: string; name: string; role: string; access?: string };
type WS = { clients: Client[]; flights: Flight[]; loading: boolean; refresh: () => Promise<void>; openNew: (clientId?: string) => void; workspace: Workspace | null };
const Ctx = createContext<WS>({ clients: [], flights: [], loading: true, refresh: async () => {}, openNew: () => {}, workspace: null });
export const useWorkspace = () => useContext(Ctx);

export default function Shell({ children }: { children: React.ReactNode }) {
  const { name, email, signOut } = useAuth();
  const { theme, toggle } = useTheme();
  const nav = useNavigate();
  const [clients, setClients] = useState<Client[]>([]); const [flights, setFlights] = useState<Flight[]>([]);
  const [loading, setLoading] = useState(true); const [newFor, setNewFor] = useState<string | null | undefined>(undefined);
  const [workspace, setWorkspace] = useState<Workspace | null>(null); const [team, setTeam] = useState(false);
  const refresh = useCallback(async () => { const [c, f] = await Promise.all([listClients(), listFlights()]); setClients(c); setFlights(f); setLoading(false); }, []);
  useEffect(() => { (async () => {
    const { data } = await supabase.rpc('ensure_workspace', { p_name: name ? `${name.split(' ')[0]}’s workspace` : 'My workspace' });
    const list = (data as Workspace[] | null) ?? []; const saved = (() => { try { return localStorage.getItem('pf-ws'); } catch { return null; } })();
    setWorkspace(list.find(w => w.id === saved) ?? list[0] ?? null);
    await refresh();
  })().catch(() => setLoading(false)); }, [refresh]); // eslint-disable-line react-hooks/exhaustive-deps
  const clientActions = useClientActions(refresh, () => nav('/'));
  const openChecks = flights.reduce((a, f) => a + (f.open_count ?? 0), 0);

  return (
    <Ctx.Provider value={{ clients, flights, loading, refresh, workspace, openNew: (id) => setNewFor(id ?? null) }}>
      <div className="gradient-rule" />
      <div className="theme-float"><ThemeToggle theme={theme} onToggle={toggle} /></div>
      <div className="app">
        <aside className="sidebar">
          <div style={{ padding: '0 8px 20px' }}><Link to="/" style={{ textDecoration: 'none' }}><Lockup /></Link></div>
          <button className="btn primary block" onClick={() => setNewFor(null)}><Icon name="plus" size={18} />New flight</button>
          <div style={{ height: 16 }} />
          <NavLink end to="/" className="nav-item"><Icon name="home" size={18} />Mission control</NavLink>
          <NavLink to="/activity" className="nav-item"><Icon name="bell" size={18} />Open checks<span className="count">{openChecks}</span></NavLink>
          <NavLink to="/archive" className="nav-item"><Icon name="archive" size={18} />Cleared</NavLink>
          <div className="row" style={{ padding: '24px 8px 8px 12px' }}>
            <span className="eyebrow grow">Clients</span>
            <button className="icon-btn" title="New client" onClick={() => setNewFor(null)}><Icon name="plus" size={16} /></button>
          </div>
          {clients.map(c => (
            <div key={c.id} className="nav-row">
              <NavLink to={`/clients/${c.id}`} className="nav-item"><Icon name="folder" size={18} />{c.name}
                <span className="count">{flights.filter(f => f.client_id === c.id && f.status !== 'cleared').length}</span></NavLink>
              <DotsMenu items={clientActions.items(c, flights.filter(f => f.client_id === c.id).length)} />
            </div>
          ))}
          {!loading && clients.length === 0 && <span className="small muted" style={{ padding: '4px 12px' }}>No clients yet.</span>}
          <div className="spacer" />
          {isStaff(email) && <button className="nav-item" onClick={() => setTeam(true)} style={{ textAlign: 'left' }}><Icon name="settings" size={18} />Settings<span className="count">People & access</span></button>}
          <div className="row" style={{ padding: '12px 8px 0', gap: 10 }}>
            <Avatar name={name || email} />
            <div className="col grow"><span className="small medium">{name}</span><span className="caption muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{email}</span></div>
            <button className="icon-btn" title="Sign out" onClick={async () => { await signOut(); nav('/signin'); }}><Icon name="logout" size={18} /></button>
          </div>
        </aside>
        <main className="main">{children}</main>
      </div>
      <nav className="tabbar">
        <NavLink end to="/" className={({ isActive }) => isActive ? 'on' : ''}><Icon name="home" size={22} />Home</NavLink>
        <NavLink to="/activity" className={({ isActive }) => isActive ? 'on' : ''}><Icon name="bell" size={22} />Checks</NavLink>
        <button className="new" onClick={() => setNewFor(null)} aria-label="New flight" style={{ color: '#fff' }}><Icon name="plus" size={22} /></button>
        <NavLink to="/archive" className={({ isActive }) => isActive ? 'on' : ''}><Icon name="check" size={22} />Cleared</NavLink>
        <button onClick={async () => { await signOut(); nav('/signin'); }}><Icon name="logout" size={22} />Sign out</button>
      </nav>
      {clientActions.node}
      {team && workspace && <TeamModal workspace={workspace} clients={clients} flights={flights} onClose={() => setTeam(false)} onRenamed={n => setWorkspace({ ...workspace, name: n })} />}
      {newFor !== undefined && workspace && <NewFlightModal clients={clients} workspaceId={workspace.id} defaultClient={newFor ?? undefined} onClose={() => setNewFor(undefined)}
        onCreated={async (f) => { setNewFor(undefined); await refresh(); nav(`/flights/${f.id}`); }} />}
    </Ctx.Provider>
  );
}
