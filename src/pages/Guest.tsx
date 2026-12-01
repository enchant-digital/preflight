import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { guestSession } from '../lib/api';
import { supabase } from '../lib/supabase';
import { Icon, Lockup, Star, StarCluster } from '../components/ui';
import Canvas from './Canvas';

export default function Guest() {
  const { slug = '' } = useParams();
  const [name, setName] = useState(() => { try { return localStorage.getItem('pf-guest-name') ?? ''; } catch { return ''; } });
  const [draft, setDraft] = useState(''); const [info, setInfo] = useState<{ title: string; client: string } | null>(null); const [bad, setBad] = useState(false);
  useEffect(() => { supabase.rpc('guest_get_flight', { p_slug: slug }).then(({ data }) => data ? setInfo({ title: (data as any).flight.title, client: (data as any).client_name }) : setBad(true)); }, [slug]);
  const session = useMemo(() => name ? guestSession(slug, name) : null, [slug, name]);
  if (session) return <Canvas session={session} />;
  return (
    <div className="col" data-dark="true" style={{ minHeight: '100vh', background: 'var(--navy)', color: '#fff', position: 'relative', overflow: 'hidden' }}>
      <div className="gradient-rule" />
      <StarCluster className="cluster" color="#fff" />
      <form className="col" style={{ maxWidth: 520, width: '100%', margin: 'auto', padding: '48px 24px', gap: 22, position: 'relative', zIndex: 1 }}
        onSubmit={e => { e.preventDefault(); if (!draft.trim()) return; try { localStorage.setItem('pf-guest-name', draft.trim()); } catch { /* private mode */ } setName(draft.trim()); }}>
        <Lockup dark />
        {bad ? <><h1>This link has expired or isn’t valid.</h1><span style={{ color: 'var(--dusty-pink)' }}>Ask your Enchant contact for a fresh invite.</span></> : <>
          <span className="eyebrow" style={{ color: 'var(--plum-300)' }}>{info ? `${info.client} · invited by Enchant` : 'Loading…'}</span>
          <h1 className="display" style={{ fontSize: 44 }}>{info?.title ?? '…'} is ready for your <span className="italic" style={{ color: 'var(--dusty-pink)' }}>preflight check</span>.</h1>
          <div className="col" style={{ gap: 10 }}>
            {[['cursor', 'Click anything to leave a check'], ['mic', 'Switch to Talk and walk us through a section'], ['check', 'Give us a Go when you’re happy']].map(([i, t]) =>
              <div key={t} className="row" style={{ gap: 10, color: '#fff' }}><span style={{ color: 'var(--plum-300)', display: 'flex' }}><Icon name={i} size={18} /></span><span className="small">{t}</span></div>)}
          </div>
          <div className="field"><label style={{ color: 'var(--plum-300)' }}>Your name</label>
            <input value={draft} onChange={e => setDraft(e.target.value)} placeholder="So the team knows who’s checking" style={{ color: '#fff', borderColor: '#fff' }} autoFocus /></div>
          <button className="btn primary block">Start reviewing</button>
          <span className="caption" style={{ color: 'var(--plum-300)', textAlign: 'center' }}>No account needed.</span></>}
        <Star size={0} />
      </form>
      <style>{`.cluster{position:absolute;right:-80px;top:80px;width:360px;opacity:.08}`}</style>
    </div>
  );
}
