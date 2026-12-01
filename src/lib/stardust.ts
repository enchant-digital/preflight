// Cursor star dust, matching the effect on enchant.digital.
// Four-point Enchant stars pop in, drift 20–45px and fade over 0.5–1s.
const STAR = 'M28 14C14.8941 14.4943 14.4943 14.8941 14 28C13.5057 14.8941 13.1059 14.4943 0 14C13.1059 13.5057 13.5057 13.1059 14 0C14.4943 13.1059 14.8941 13.5057 28 14Z';
let enabled = true;
export const setStardust = (on: boolean) => { enabled = on; };

export function startStardust() {
  if (typeof window === 'undefined') return () => {};
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {};
  if (window.matchMedia('(pointer: coarse)').matches) return () => {};
  let last = { x: 0, y: 0 }; let live = 0; let n = 0;
  const onMove = (e: PointerEvent) => {
    if (!enabled) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest?.('[data-no-dust]')) return;
    const dx = e.clientX - last.x, dy = e.clientY - last.y;
    if (dx * dx + dy * dy < 256 || live > 24) return; // every ~16px, max 24 on screen
    last = { x: e.clientX, y: e.clientY };
    const bg = getComputedStyle(document.elementFromPoint(e.clientX, e.clientY) || document.body);
    const dark = isDark(target);
    const size = 10 + Math.random() * 14;
    const colour = dark ? (Math.random() < .7 ? '#FFFFFF' : '#CF57F2') : (Math.random() < .75 ? '#CF57F2' : '#A080BE');
    void bg;
    const el = document.createElement('div');
    el.className = 'stardust';
    el.style.left = e.clientX + 'px'; el.style.top = e.clientY + 'px';
    el.style.width = el.style.height = size + 'px';
    el.style.filter = `drop-shadow(0 0 ${4 + Math.random() * 4}px ${dark ? '#fff' : 'rgba(207,87,242,.8)'})`;
    el.innerHTML = `<svg viewBox="0 0 28 28"><path d="${STAR}" fill="${colour}"/></svg>`;
    document.body.appendChild(el); live++;
    const ang = Math.random() * Math.PI * 2, dist = 20 + Math.random() * 25;
    const anim = el.animate([
      { opacity: 0, transform: 'translate(-50%,-50%) scale(.4)' },
      { opacity: 1, transform: 'translate(-50%,-50%) scale(1)', offset: .15 },
      { opacity: 0, transform: `translate(calc(-50% + ${Math.cos(ang) * dist}px), calc(-50% + ${Math.sin(ang) * dist}px)) scale(.15)` },
    ], { duration: 500 + Math.random() * 500, delay: Math.random() * 70, easing: 'ease-out', fill: 'forwards' });
    anim.onfinish = () => { el.remove(); live--; };
    if (++n > 1e9) n = 0;
  };
  window.addEventListener('pointermove', onMove, { passive: true });
  return () => window.removeEventListener('pointermove', onMove);
}

function isDark(el: HTMLElement | null): boolean {
  while (el && el !== document.documentElement) {
    if (el.dataset?.dark === 'true') return true;
    const c = getComputedStyle(el).backgroundColor;
    const m = c.match(/rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?/);
    if (m && (m[4] === undefined || parseFloat(m[4]) > .5)) {
      const l = (0.299 * +m[1] + 0.587 * +m[2] + 0.114 * +m[3]) / 255;
      return l < 0.45;
    }
    el = el.parentElement;
  }
  return false;
}

// One-off burst, used when a flight is cleared for launch
export function starBurst(x: number, y: number, count = 18) {
  for (let i = 0; i < count; i++) {
    const el = document.createElement('div'); el.className = 'stardust';
    const size = 10 + Math.random() * 18; el.style.left = x + 'px'; el.style.top = y + 'px'; el.style.width = el.style.height = size + 'px';
    el.style.filter = 'drop-shadow(0 0 6px rgba(207,87,242,.9))';
    el.innerHTML = `<svg viewBox="0 0 28 28"><path d="${STAR}" fill="${i % 3 ? '#CF57F2' : '#5D2E91'}"/></svg>`;
    document.body.appendChild(el);
    const ang = (i / count) * Math.PI * 2, dist = 60 + Math.random() * 90;
    el.animate([
      { opacity: 0, transform: 'translate(-50%,-50%) scale(.3)' },
      { opacity: 1, transform: 'translate(-50%,-50%) scale(1)', offset: .15 },
      { opacity: 0, transform: `translate(calc(-50% + ${Math.cos(ang) * dist}px), calc(-50% + ${Math.sin(ang) * dist - 40}px)) scale(.2)` },
    ], { duration: 900 + Math.random() * 500, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'forwards' }).onfinish = () => el.remove();
  }
}
