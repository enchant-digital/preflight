import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Flight } from '../lib/types';
import { ago, viewUrl } from '../lib/api';
import { Chip, Icon } from './ui';
import { DotsMenu } from './Manage';

// Card thumbnail is a live, scaled-down preview of the page (lazy-loaded when visible).
export default function FlightCard({ f, menu, to }: { f: Flight; menu?: { label: string; icon: string; danger?: boolean; onClick: () => void }[]; to?: string }) {
  const ref = useRef<HTMLDivElement>(null); const [visible, setVisible] = useState(false); const [scale, setScale] = useState(0.26);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setVisible(true), { rootMargin: '200px' }); io.observe(el);
    const ro = new ResizeObserver(() => setScale(el.clientWidth / 1280)); ro.observe(el);
    return () => { io.disconnect(); ro.disconnect(); };
  }, []);
  const label = f.kind === 'website' ? (f.url ?? '').replace(/^https?:\/\//, '').replace(/\/$/, '') : 'Upload';
  const status = f.status === 'cleared' ? 'cleared' : f.status === 'changes' ? 'changes' : 'in_review';
  return (
    <Link to={to ?? `/flights/${f.id}`} className="fcard">
      {menu && <div className="card-dots"><DotsMenu items={menu} light /></div>}
      <div className="thumb" ref={ref}>
        {f.kind === 'website' && visible && f.url && <iframe src={viewUrl(f.url)} title="" loading="lazy" tabIndex={-1} sandbox="allow-same-origin allow-scripts" style={{ transform: `scale(${scale})` }} />}
        {f.kind === 'upload' && f.file_url && (f.file_type?.startsWith('image') ? <img src={f.file_url} alt="" /> :
          <div className="row" style={{ height: '100%', justifyContent: 'center', color: 'var(--plum)' }}><Icon name="image" size={40} /></div>)}
        <div className="shade" /><span className="url">{label}</span>
      </div>
      <div className="info">
        <div className="row"><span className="medium grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.title}</span><Chip status={status} /></div>
        <span className="caption muted">{f.kind === 'website' ? 'Website' : 'Upload'} · Updated {ago(f.updated_at)} · {f.check_count ?? 0} checks</span>
      </div>
    </Link>
  );
}
