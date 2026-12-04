import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import type { Flight } from '../lib/types';
import FlightCard from '../components/FlightCard';
import { Lockup, StarCluster } from '../components/ui';

type Data = { client: { name: string; website: string | null }; flights: { title: string; slug: string; status: Flight['status']; kind: Flight['kind']; url: string | null; file_url: string | null; deadline: string | null; updated_at: string; paused: boolean; checks: number }[] };

// What a client sees from their client link: every flight in their folder, nothing else.
export default function ClientFolder() {
  const { slug = '' } = useParams();
  const [d, setD] = useState<Data | null>(null); const [bad, setBad] = useState(false);
  useEffect(() => { supabase.rpc('guest_get_client', { p_slug: slug }).then(({ data }) => data ? setD(data as Data) : setBad(true)); }, [slug]);
  const live = d?.flights.filter(f => f.status !== 'cleared') ?? []; const done = d?.flights.filter(f => f.status === 'cleared') ?? [];
  const card = (f: Data['flights'][number]) => <FlightCard key={f.slug} to={`/f/${f.slug}`}
    f={{ id: f.slug, client_id: '', title: f.title, kind: f.kind, url: f.url, file_url: f.file_url, file_type: f.file_url ? 'image' : null, status: f.status, deadline: f.deadline,
      version: 1, share_slug: f.slug, guests_paused: f.paused, created_at: f.updated_at, updated_at: f.updated_at, check_count: f.checks }} />;
  return (
    <div className="col" style={{ minHeight: '100vh', position: 'relative', overflow: 'hidden' }}>
      <div className="gradient-rule" />
      <StarCluster className="cluster" color="var(--plum)" />
      <div className="main-inner" style={{ maxWidth: 1180, margin: '0 auto', width: '100%', position: 'relative', zIndex: 1 }}>
        <Lockup />
        {bad ? <div className="col" style={{ gap: 12, paddingTop: 40 }}><h1>This link has expired or isn’t valid.</h1><span className="muted">Ask your Enchant contact for a fresh link.</span></div>
          : !d ? <span className="muted">Loading…</span> : <>
          <div className="col" style={{ gap: 8 }}>
            <span className="eyebrow">{d.client.name} · shared by Enchant</span>
            <h1 className="display">{d.client.name}.</h1>
            <span className="muted">{live.length ? <>Pick a flight to review. Click anything on the page to leave a check, and press <b>Finish review</b> when you’re done.</> : 'Nothing is waiting for your review right now.'}</span>
          </div>
          {live.length > 0 && <div className="grid">{live.map(card)}</div>}
          {done.length > 0 && <><span className="eyebrow">Cleared for launch</span><div className="grid">{done.map(card)}</div></>}
        </>}
      </div>
      <style>{`.cluster{position:absolute;right:-80px;top:60px;width:360px;opacity:.06}`}</style>
    </div>
  );
}
