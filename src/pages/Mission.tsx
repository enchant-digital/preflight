import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { DotsMenu, useClientActions, useFlightActions } from '../components/Manage';
import { useWorkspace } from '../components/Shell';
import FlightCard from '../components/FlightCard';
import { Icon } from '../components/ui';
import { useAuth } from '../lib/auth';

export default function Mission({ view = 'home' }: { view?: 'home' | 'client' | 'activity' | 'archive' }) {
  const { clients, flights, loading, openNew, refresh } = useWorkspace();
  const nav = useNavigate();
  const fa = useFlightActions(clients, refresh);
  const ca = useClientActions(refresh, () => nav('/'));
  const { name } = useAuth(); const { clientId } = useParams();
  const [tab, setTab] = useState<'all' | 'in_review' | 'changes' | 'cleared'>(view === 'archive' ? 'cleared' : 'all');
  const [q, setQ] = useState('');
  const client = clients.find(c => c.id === clientId);
  let list = flights.filter(f => (tab === 'all' ? (view === 'archive' || f.status !== 'cleared') : f.status === tab));
  if (view === 'client') list = flights.filter(f => f.client_id === clientId && (tab === 'all' ? true : f.status === tab));
  if (view === 'activity') list = flights.filter(f => (f.open_count ?? 0) > 0);
  if (q) list = list.filter(f => (f.title + ' ' + (f.url ?? '')).toLowerCase().includes(q.toLowerCase()));
  const open = flights.reduce((a, f) => a + (f.open_count ?? 0), 0);
  const awaiting = flights.filter(f => f.status === 'in_review').length;
  const cleared = flights.filter(f => f.status === 'cleared' && Date.now() - new Date(f.updated_at).getTime() < 7 * 864e5).length;
  const hour = new Date().getHours(); const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const groups = view === 'client' ? (client ? [client] : []) : clients.filter(c => list.some(f => f.client_id === c.id));

  return (
    <div className="main-inner">
      <div className="row" style={{ alignItems: 'flex-end', gap: 16, flexWrap: 'wrap' }}>
        <div className="col grow" style={{ gap: 8 }}>
          {view === 'client' ? <>
            <span className="eyebrow">Clients / {client?.name}</span>
            <h1 className="display">{client?.name ?? '…'}.</h1>
            {client?.website && <a className="small muted" href={client.website} target="_blank" rel="noopener">{client.website}</a>}
          </> : <>
            <span className="eyebrow">{new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</span>
            <h1>{view === 'archive' ? <>Cleared for <span className="italic">launch</span>.</> : view === 'activity' ? <>Flights with <span className="italic">open checks</span>.</> :
              <>{greet}, {name.split(' ')[0]}. {awaiting === 0 ? <>All clear <span className="italic">for now.</span></> : <>{awaiting} {awaiting === 1 ? 'flight is' : 'flights are'} <span className="italic">awaiting clearance.</span></>}</>}</h1>
          </>}
        </div>
        {view === 'client' ? <div className="row" style={{ gap: 8 }}>{client?.share_slug && <button className="btn secondary" onClick={() => ca.copy(client)}><Icon name="link" size={16} />Copy client link</button>}<button className="btn primary" onClick={() => openNew(clientId)}>New flight for {client?.name}</button>{client && <DotsMenu items={ca.items(client, flights.filter(f => f.client_id === client.id).length)} />}</div> :
          <label className="row" style={{ borderBottom: '1px solid var(--navy)', paddingBottom: 10, width: 280 }}><Icon name="search" size={18} />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search flights" style={{ border: 0, outline: 'none', background: 'transparent', flex: 1, fontSize: 13 }} /></label>}
      </div>
      {view === 'home' && <div className="stats">
        <div className="stat hero" data-dark="true"><div className="n">{open}</div><span className="small muted">Open checks</span></div>
        <div className="stat"><div className="n">{awaiting}</div><span className="small muted">Awaiting clearance</span></div>
        <div className="stat"><div className="n">{cleared}</div><span className="small muted">Cleared this week</span></div>
        <div className="stat"><div className="n">{clients.length}</div><span className="small muted">Clients in orbit</span></div>
      </div>}
      {view !== 'activity' && view !== 'archive' && <div className="tabs">
        {([['all', view === 'client' ? 'All flights' : 'In flight'], ['in_review', 'In review'], ['changes', 'Changes needed'], ['cleared', 'Cleared for launch']] as const).map(([k, l]) =>
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
      </div>}
      {loading ? <span className="muted">Loading your flights…</span> : groups.length === 0 && view !== 'client' ? (
        <div className="new-tile" style={{ minHeight: 320 }} onClick={() => openNew()} role="button">
          <span style={{ background: 'var(--ivory)', borderRadius: 999, padding: 12, display: 'flex' }}><Icon name="plus" size={22} /></span>
          <h3>{flights.length ? 'Nothing here yet.' : 'Ready for your first flight.'}</h3>
          <span className="small muted">Paste a site URL or drop a design to start collecting checks.</span>
        </div>
      ) : groups.map(c => {
        const fl = list.filter(f => f.client_id === c.id);
        return (
          <section key={c.id} className="col" style={{ gap: 16 }}>
            {view !== 'client' && <div className="row" style={{ gap: 12 }}>
              <span style={{ color: 'var(--plum)', display: 'flex' }}><Icon name="folder" size={20} /></span><h3>{c.name}</h3>
              <span className="small muted grow">{fl.length} {fl.length === 1 ? 'flight' : 'flights'}</span>
              <Link to={`/clients/${c.id}`} className="row small medium" style={{ color: 'var(--plum)', textDecoration: 'none', gap: 6 }}>View all <Icon name="arrowRight" size={16} /></Link>
            </div>}
            <div className="grid">
              {fl.map(f => <FlightCard key={f.id} f={f} menu={fa.items(f)} />)}
              {view === 'client' && <button className="new-tile" onClick={() => openNew(c.id)}>
                <span style={{ background: 'var(--ivory)', borderRadius: 999, padding: 12, display: 'flex' }}><Icon name="plus" size={22} /></span>
                <span className="medium">New flight</span><span className="caption muted">Paste a URL or drop a file</span></button>}
            </div>
          </section>
        );
      })}
      {fa.node}{ca.node}
    </div>
  );
}
