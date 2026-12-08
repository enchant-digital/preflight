/* Preflight by Enchant · review snippet
 * Add to a site (e.g. a Shopify draft theme, before </head>):
 *   <script src="https://preflight.enchant.digital/snippet.js" defer></script>
 * It does nothing unless the page is opened inside Preflight. Then it lets reviewers
 * pin checks to real elements, keeps pins in place while scrolling, and works across pages.
 */
(function () {
  if (window.parent === window || window.__preflight) return;
  window.__preflight = true;
  var mode = 'browse', hl = null, tag = null;
  var send = function (m) { m.pf = 1; window.parent.postMessage(m, '*'); };
  // Page key for pins: path + meaningful query (?view=…), without preview / tracking parameters
  var cleanPath = function (u) { var q = new URLSearchParams(u.search); ['preview_theme_id', '_pos', '_sid', '_ss', '_psq', '_v', 'fbclid', 'gclid', 'variant'].forEach(function (k) { q.delete(k); });
    Array.from(q.keys()).forEach(function (k) { if (/^utm_/.test(k)) q.delete(k); }); var s = q.toString(); var p = u.pathname.replace(/\/+$/, '') || '/'; return p + (s ? '?' + s : ''); };
  var realPath = function () { try { if (window.__pfRealUrl) return cleanPath(new URL(window.__pfRealUrl)); } catch (_) {} return cleanPath(location); };
  var state = function () { return { path: realPath(), scrollX: window.scrollX, scrollY: window.scrollY, w: innerWidth, h: document.documentElement.scrollHeight }; };

  function selector(el) {
    if (!el || el.nodeType !== 1) return '';
    var parts = [];
    while (el && el.nodeType === 1 && parts.length < 5 && el !== document.body) {
      if (el.id && !/\d{3,}/.test(el.id)) { parts.unshift('#' + CSS.escape(el.id)); break; }
      var s = el.tagName.toLowerCase();
      var cls = [].slice.call(el.classList).filter(function (c) { return !/^(is-|has-|js-)|\d{3,}|active|hover|open/.test(c); }).slice(0, 2);
      if (cls.length) s += '.' + cls.map(CSS.escape).join('.');
      var p = el.parentElement;
      if (p) { var sib = [].filter.call(p.children, function (c) { return c.tagName === el.tagName; }); if (sib.length > 1) s += ':nth-of-type(' + (sib.indexOf(el) + 1) + ')'; }
      parts.unshift(s); el = p;
    }
    return parts.join(' > ');
  }
  function section(el) {
    var n = el;
    while (n && n !== document.body) {
      if (/^(SECTION|HEADER|FOOTER|NAV|ASIDE)$/.test(n.tagName) || /shopify-section|section/.test(n.className || '')) return n;
      if (n.getBoundingClientRect().height > 260 && n.parentElement === document.body) return n;
      n = n.parentElement;
    }
    return el;
  }
  function ensureHl() {
    if (hl) return;
    hl = document.createElement('div'); tag = document.createElement('div');
    hl.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483646;border:2px dashed #CF57F2;background:rgba(207,87,242,.08);transition:all .06s;display:none';
    tag.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483647;background:#CF57F2;color:#160F2A;font:500 11px/1.4 system-ui,sans-serif;padding:2px 6px;display:none';
    document.documentElement.appendChild(hl); document.documentElement.appendChild(tag);
  }
  function target(e) { var t = e.target; return mode === 'voice' ? section(t) : t; }
  function show(el) {
    ensureHl(); var r = el.getBoundingClientRect();
    hl.style.display = tag.style.display = 'block';
    hl.style.left = r.left + 'px'; hl.style.top = r.top + 'px'; hl.style.width = r.width + 'px'; hl.style.height = r.height + 'px';
    var label = el.tagName.toLowerCase() + (el.classList[0] ? '.' + el.classList[0] : '');
    tag.textContent = mode === 'voice' ? '🎙 ' + label : label;
    tag.style.left = r.left + 'px'; tag.style.top = Math.max(0, r.top - 18) + 'px';
  }
  function hide() { if (hl) hl.style.display = tag.style.display = 'none'; }

  document.addEventListener('mousemove', function (e) { if (mode === 'browse') return; show(target(e)); }, true);
  document.addEventListener('mouseleave', hide, true);
  document.addEventListener('click', function (e) {
    if (mode === 'browse') return;
    e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
    var el = target(e), r = el.getBoundingClientRect();
    send({ type: 'pick', voice: mode === 'voice', x: e.pageX, y: e.pageY, selector: selector(el), path: realPath(),
      rect: { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height } });
    hide();
  }, true);
  ['mousedown', 'mouseup', 'submit'].forEach(function (t) { document.addEventListener(t, function (e) { if (mode !== 'browse') { e.preventDefault(); e.stopPropagation(); } }, true); });

  var ticking = false;
  window.addEventListener('scroll', function () { if (ticking) return; ticking = true; requestAnimationFrame(function () { ticking = false; var s = state(); s.type = 'scroll'; send(s); }); }, { passive: true });
  window.addEventListener('resize', function () { var s = state(); s.type = 'scroll'; send(s); });
  window.addEventListener('message', function (e) {
    var m = e.data; if (!m || !m.pf) return;
    if (m.type === 'mode') { mode = m.mode; if (mode === 'browse') hide(); document.documentElement.style.cursor = mode === 'browse' ? '' : 'crosshair'; }
    if (m.type === 'scrollTo') {
      var el = null; try { el = m.selector && document.querySelector(m.selector); } catch (_) {}
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' }); else window.scrollTo({ top: m.y, behavior: 'smooth' });
    }
    if (m.type === 'locate') { items = m.items || []; locate(); }
  });
  // Keep each pin on the element it was left on, even if the layout or theme changed:
  // the saved point is clamped inside that element's current box.
  var items = [];
  function locate() {
    if (!items.length) return; var pos = {};
    items.forEach(function (it) {
      var el = null; try { el = it.selector && document.querySelector(it.selector); } catch (_) {}
      if (!el) return; var r = el.getBoundingClientRect(); if (!r.width && !r.height) return;
      var L = r.left + window.scrollX, T = r.top + window.scrollY;
      pos[it.id] = { x: Math.min(Math.max(it.x, L + 6), L + Math.max(r.width - 6, 6)), y: Math.min(Math.max(it.y, T + 6), T + Math.max(r.height - 6, 6)) };
    });
    send({ type: 'located', pos: pos });
  }
  window.addEventListener('resize', locate); window.addEventListener('load', function () { setTimeout(locate, 300); setTimeout(locate, 2000); });
  function ready() { var s = state(); s.type = 'ready'; send(s); }
  if (document.readyState === 'complete' || document.readyState === 'interactive') ready(); else document.addEventListener('DOMContentLoaded', ready);
  window.addEventListener('load', ready);
})();
