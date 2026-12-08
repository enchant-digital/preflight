// Preflight page proxy: loads a client's page from our own domain so it can be reviewed
// even when the site blocks embedding (X-Frame-Options / CSP frame-ancestors).
// GET /view?url=https://brand.com/page  →  the page's HTML with <base>, the Preflight snippet,
// and link handling injected. Assets still load from the original site via <base>.
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0 Safari/537.36 PreflightReview/1.0';

export default async (req) => {
  const u = new URL(req.url);
  const target = u.searchParams.get('url');
  let t;
  try { t = new URL(target); if (!/^https?:$/.test(t.protocol)) throw 0; } catch { return new Response('Missing or invalid ?url=', { status: 400 }); }
  if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(t.hostname)) return new Response('Blocked host', { status: 400 });

  // Follow redirects ourselves and keep cookies between hops. Shopify answers ?preview_theme_id=…
  // with a redirect that sets a preview cookie and drops the parameter; without the cookie the
  // next hop returns the live theme instead of the draft.
  const preview = t.searchParams.get('preview_theme_id');
  const jar = new Map();
  let res, cur = t;
  try {
    for (let hop = 0; hop < 8; hop++) {
      const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
      res = await fetch(cur, { redirect: 'manual', headers: { 'user-agent': UA, 'accept': 'text/html,application/xhtml+xml,*/*;q=0.8', 'accept-language': 'en-GB,en;q=0.9', ...(cookie ? { cookie } : {}) } });
      const set = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : (res.headers.get('set-cookie') ? [res.headers.get('set-cookie')] : []);
      for (const c of set) { const m = c.match(/^\s*([^=;\s]+)=([^;]*)/); if (m) jar.set(m[1], m[2]); }
      const loc = res.status >= 300 && res.status < 400 && res.headers.get('location');
      if (!loc) break;
      cur = new URL(loc, cur);
    }
  } catch (e) {
    return html(errorPage(t.href, 'We couldn’t reach this site from Preflight.'), 502);
  }
  const type = res.headers.get('content-type') || '';
  if (!type.includes('text/html')) return Response.redirect(t.href, 302);
  const finalUrl = cur.href;
  let body = await res.text();

  const origin = u.origin;
  const inject = `<base href="${escapeAttr(finalUrl)}">
<script>window.__pfRealUrl=${JSON.stringify(finalUrl)};window.__pfProxy=${JSON.stringify(origin + '/view?url=')};window.__pfPreview=${JSON.stringify(preview)};
(function(){var P=window.__pfProxy,R=window.__pfRealUrl,V=window.__pfPreview,host=new URL(R).host;function go(abs){if(V&&!abs.searchParams.has('preview_theme_id'))abs.searchParams.set('preview_theme_id',V);location.href=P+encodeURIComponent(abs.href);}
document.addEventListener('click',function(e){if(e.defaultPrevented)return;var a=e.target.closest&&e.target.closest('a[href]');if(!a)return;var h=a.getAttribute('href');if(!h||h[0]==='#'||/^(mailto|tel|javascript):/i.test(h))return;var abs;try{abs=new URL(h,R)}catch(_){return}if(abs.host!==host)return;e.preventDefault();go(abs);},false);
document.addEventListener('submit',function(e){var f=e.target;if((f.method||'get').toLowerCase()!=='get')return;var abs=new URL(f.getAttribute('action')||R,R);if(abs.host!==host)return;e.preventDefault();var q=new URLSearchParams(new FormData(f)).toString();abs.search=q;go(abs);},false);
})();</script>
<script src="${origin}/snippet.js" defer></script>`;
  // strip meta CSP that would block our injected scripts
  body = body.replace(/<meta[^>]+http-equiv=["']?content-security-policy["']?[^>]*>/gi, '');
  body = /<head[^>]*>/i.test(body) ? body.replace(/<head[^>]*>/i, m => m + inject) : inject + body;

  return html(body, res.status);
};

const html = (body, status = 200) => new Response(body, { status, headers: {
  'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex',
} });
const escapeAttr = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const errorPage = (url, msg) => `<!doctype html><meta charset=utf-8><body style="font-family:system-ui;background:#F1F6F0;color:#160F2A;display:grid;place-items:center;height:100vh;margin:0"><div style="text-align:center;max-width:420px"><h2 style="font-weight:400">${msg}</h2><p style="color:#5E5872">${escapeAttr(url)}</p></div>`;

export const config = { path: '/view' };
