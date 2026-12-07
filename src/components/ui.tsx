import { useEffect, useMemo, useRef, useState } from 'react';
import { initials } from '../lib/api';
import { STATUS_LABEL } from '../lib/types';
import { fmt } from '../lib/voice';

const P = { stroke: 'currentColor', strokeWidth: 2.5, strokeLinecap: 'square' as const, fill: 'none' };
const ICONS: Record<string, JSX.Element> = {
  search: <><path d="M31 31L42 42" {...P} /><circle cx="21" cy="21" r="11.75" {...P} /></>,
  plus: <path d="M24 8V40M8 24H40" {...P} />, close: <path d="M10 10L38 38M38 10L10 38" {...P} />,
  check: <path d="M8 25L19 36L40 12" {...P} />, arrowRight: <path d="M6 24H42M30 36L42 24L30 12" {...P} />,
  arrowLeft: <path d="M42 24H6M18 36L6 24L18 12" {...P} />, chevron: <path d="M12 18L24 30L36 18" {...P} />,
  menu: <path d="M6 16H42M6 32H42" {...P} />,
  mic: <><rect x="18" y="6" width="12" height="22" rx="6" {...P} /><path d="M11 22C11 29.2 16.8 35 24 35C31.2 35 37 29.2 37 22M24 35V42M17 42H31" {...P} /></>,
  play: <path d="M16 10L38 24L16 38Z" fill="currentColor" />, pause: <path d="M16 10V38M32 10V38" {...P} />,
  stop: <rect x="12" y="12" width="24" height="24" fill="currentColor" />,
  attach: <path d="M36 22L23 35C19.7 38.3 14.3 38.3 11 35C7.7 31.7 7.7 26.3 11 23L25 9C27.2 6.8 30.8 6.8 33 9C35.2 11.2 35.2 14.8 33 17L19.5 30.5C18.4 31.6 16.6 31.6 15.5 30.5C14.4 29.4 14.4 27.6 15.5 26.5L27 15" {...P} />,
  comment: <path d="M8 10H40V32H22L13 40V32H8Z" {...P} />, desktop: <path d="M6 10H42V32H6ZM18 40H30M24 32V40" {...P} />,
  mobile: <path d="M15 6H33V42H15ZM22 36H26" {...P} />, bell: <path d="M12 34V22C12 15.4 17.4 10 24 10C30.6 10 36 15.4 36 22V34M8 34H40M20 40H28" {...P} />,
  folder: <path d="M6 12H20L24 16H42V38H6Z" {...P} />, upload: <path d="M24 32V8M14 18L24 8L34 18M8 30V40H40V30" {...P} />,
  users: <><circle cx="18" cy="17" r="7" {...P} /><path d="M6 40C6 33.4 11.4 28 18 28C24.6 28 30 33.4 30 40M32 11C35.3 11 38 13.7 38 17C38 20.3 35.3 23 32 23M36 28C39.6 29.6 42 33.4 42 40" {...P} /></>,
  home: <path d="M8 22L24 8L40 22V40H8Z" {...P} />, archive: <path d="M6 10H42V18H6ZM9 18V40H39V18M19 26H29" {...P} />,
  cursor: <path d="M12 8L36 24L25 26L31 38L27 40L21 28L12 35Z" {...P} />,
  more: <><circle cx="12" cy="24" r="3" fill="currentColor" /><circle cx="24" cy="24" r="3" fill="currentColor" /><circle cx="36" cy="24" r="3" fill="currentColor" /></>,
  eye: <><path d="M4 24C9 15 16 11 24 11C32 11 39 15 44 24C39 33 32 37 24 37C16 37 9 33 4 24Z" {...P} /><circle cx="24" cy="24" r="6" {...P} /></>,
  lock: <><rect x="10" y="22" width="28" height="20" {...P} /><path d="M16 22V15C16 10.6 19.6 7 24 7C28.4 7 32 10.6 32 15V22" {...P} /></>,
  send: <path d="M6 24L42 8L30 42L22 27ZM22 27L42 8" {...P} />,
  link: <path d="M20 28L28 20M22 14L26 10C29.3 6.7 34.7 6.7 38 10C41.3 13.3 41.3 18.7 38 22L34 26M14 22L10 26C6.7 29.3 6.7 34.7 10 38C13.3 41.3 18.7 41.3 22 38L26 34" {...P} />,
  settings: <><circle cx="24" cy="24" r="6" {...P} /><path d="M24 4V10M24 38V44M4 24H10M38 24H44M10 10L14 14M34 34L38 38M10 38L14 34M34 14L38 10" {...P} /></>,
  image: <><path d="M6 8H42V40H6ZM6 32L18 22L28 30L34 25L42 31" {...P} /><circle cx="31" cy="16" r="3" {...P} /></>,
  logout: <path d="M20 8H8V40H20M30 14L40 24L30 34M40 24H18" {...P} />,
};
export function Icon({ name, size = 20, className = '' }: { name: keyof typeof ICONS | string; size?: number; className?: string }) {
  return <svg width={size} height={size} viewBox="0 0 48 48" className={className} aria-hidden="true">{ICONS[name] ?? null}</svg>;
}

export const STAR_PATH = 'M28 14C14.8941 14.4943 14.4943 14.8941 14 28C13.5057 14.8941 13.1059 14.4943 0 14C13.1059 13.5057 13.5057 13.1059 14 0C14.4943 13.1059 14.8941 13.5057 28 14Z';
export const Star = ({ size = 22, color = 'var(--accent)' }: { size?: number; color?: string }) =>
  <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true"><path d={STAR_PATH} style={{ fill: color }} /></svg>;
export const StarCluster = ({ className = '', color = '#fff' }: { className?: string; color?: string }) => (
  <svg className={className} viewBox="0 0 133 168" aria-hidden="true"><g fill={color}>
    <path d="M122.29 106.855C65.0498 109.014 63.3036 110.76 61.1449 168C58.9861 110.76 57.24 109.014 0 106.855C57.24 104.696 58.9861 102.95 61.1449 45.7102C63.3036 102.95 65.0498 104.696 122.29 106.855Z" />
    <path d="M132.975 62.629C103.244 63.7503 102.337 64.6572 101.216 94.3887C100.094 64.6572 99.1873 63.7503 69.4558 62.629C99.1873 61.5077 100.094 60.6007 101.216 30.8693C102.337 60.6007 103.244 61.5077 132.975 62.629Z" />
    <path d="M69.4558 26.417C44.7259 27.3496 43.9715 28.104 43.0388 52.8339C42.1062 28.104 41.3518 27.3496 16.6219 26.417C41.3518 25.4843 42.1062 24.7299 43.0388 0C43.9715 24.7299 44.7259 25.4843 69.4558 26.417Z" /></g></svg>
);

export function Lockup({ dark = false }: { dark?: boolean }) {
  return (
    <span className="lockup">
      <Star size={22} />
      <span className="wm" style={{ color: dark ? '#fff' : undefined }}>Preflight</span>
      <a className="by" href="https://enchant.digital" target="_blank" rel="noopener" style={{ color: dark ? 'var(--plum-300)' : undefined }}>by Enchant</a>
    </span>
  );
}

const AV_COLOURS = ['#5D2E91', '#160F2A', '#3A3150', '#5E5770'];
export function Avatar({ name, size = '' }: { name: string; size?: '' | 'sm' | 'lg' }) {
  const c = AV_COLOURS[[...name].reduce((a, ch) => a + ch.charCodeAt(0), 0) % AV_COLOURS.length];
  return <span className={`avatar ${size}`} style={{ background: c }} title={name}>{initials(name)}</span>;
}
export const Chip = ({ status }: { status: string }) => <span className={`chip ${status}`}><span className="dot" /><span>{STATUS_LABEL[status] ?? status}</span></span>;

export function VoiceNote({ url, seconds }: { url: string; seconds?: number | null }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false); const [pos, setPos] = useState(0); const [dur, setDur] = useState(seconds || 0);
  const bars = useMemo(() => Array.from({ length: 28 }, (_, i) => 6 + Math.abs(Math.sin(i * 1.7 + url.length)) * 18), [url]);
  useEffect(() => { const a = audio.current; if (!a) return;
    const u = () => setPos(a.currentTime); const e = () => { setPlaying(false); setPos(0); }; const m = () => isFinite(a.duration) && setDur(a.duration);
    a.addEventListener('timeupdate', u); a.addEventListener('ended', e); a.addEventListener('loadedmetadata', m);
    return () => { a.removeEventListener('timeupdate', u); a.removeEventListener('ended', e); a.removeEventListener('loadedmetadata', m); }; }, []);
  const toggle = (ev: React.MouseEvent) => { ev.stopPropagation(); const a = audio.current!; if (playing) { a.pause(); setPlaying(false); } else { a.play(); setPlaying(true); } };
  const pct = dur ? pos / dur : 0;
  return (
    <div className="vnote" onClick={e => e.stopPropagation()}>
      <audio ref={audio} src={url} preload="metadata" />
      <button className="play" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'} style={{ color: '#fff' }}><Icon name={playing ? 'pause' : 'play'} size={14} /></button>
      <div className="bars">{bars.map((h, i) => <i key={i} className={i / bars.length < pct ? 'on' : ''} style={{ height: h }} />)}</div>
      <span className="caption muted">{fmt(playing ? pos : dur)}</span>
    </div>
  );
}

export function Wave({ levels }: { levels: number[] }) {
  const pad = Array.from({ length: Math.max(0, 46 - levels.length) }, () => 0);
  return <div className="wave">{[...levels, ...pad].map((l, i) => <i key={i} style={{ height: 4 + l * 36, opacity: i < levels.length ? 1 : .35, background: i < levels.length ? 'var(--pink)' : 'var(--plum-300)' }} />)}</div>;
}

export function useToast() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(null), 2600); return () => clearTimeout(t); }, [msg]);
  return { toast: setMsg, node: msg ? <div className="toast">{msg}</div> : null };
}

// Dark side / light side of the Force toggle
const Moon = () => <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true"><path d="M38 30C35.5 31.3 32.7 32 29.7 32C20.4 32 12.8 24.4 12.8 15C12.8 12 13.5 9.2 14.8 6.8C8.5 9.6 4 15.9 4 23.3C4 33.6 12.4 42 22.7 42C30.1 42 36.4 37.5 38 30Z" fill="none" stroke="currentColor" strokeWidth="2.5" /><path d="M34 6C34.3 10 35 10.7 39 11C35 11.3 34.3 12 34 16C33.7 12 33 11.3 29 11C33 10.7 33.7 10 34 6Z" style={{ fill: 'var(--accent)' }} /></svg>;
const Sun = () => <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="8" fill="none" stroke="currentColor" strokeWidth="2.5" /><path d="M24 4V10M24 38V44M4 24H10M38 24H44M10 10L14 14M34 34L38 38M10 38L14 34M34 14L38 10" stroke="currentColor" strokeWidth="2.5" strokeLinecap="square" /></svg>;
export function ThemeToggle({ theme, onToggle }: { theme: 'light' | 'dark'; onToggle: () => void }) {
  const dark = theme === 'dark';
  return (
    <button className="theme-toggle" onClick={onToggle} data-no-dust
      title={dark ? 'Return to the light side. It’s brighter here.' : 'Come to the dark side. We have cookies.'}
      aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}>
      <span className="knob" style={{ color: 'var(--accent)' }}>{dark ? <Sun /> : <Moon />}</span>
      <span className="lbl">{dark ? 'Return to the light side' : 'Join the dark side'}</span>
    </button>
  );
}
