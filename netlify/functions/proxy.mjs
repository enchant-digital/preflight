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

  let res;
  try {
    res = await fetch(t, { redirect: 'follow', headers: { 'user-agent': UA, 'accept': 'text/html,application/xhtml+xml,*/*;q=0.8', 'accept-language': 'en-GB,en;q=0.9' } });
  } catch (e) {
    return html(errorPage(t.href, 'We couldn’t reach this site from Preflight.'), 502);
  }
  const type = res.headers.get('content-type') || '';
  if (!type.includes('text/html')) return Response.redirect(t.href, 302);
  const finalUrl = res.url || t.href;
  let body = await res.text();

  const origin = u.origin;
  const inject = `<base href="${escapeAttr(finalUrl)}">
<script>window.__pfRealUrl=${JSON.stringify(finalUrl)};window.__pfProxy=${JSON.stringify(origin + '/view?url=')};
(function(){var P=window.__pfProxy,R=window.__pfRealUrl,host=new URL(R).host;
document.addEventListener('click',function(e){if(e.defaultPrevented)return;var a=e.target.closest&&e.target.closest('a[href]');if(!a)return;var h=a.getAttribute('href');if(!h||h[0]==='#'||/^(mailto|tel|javascript):/i.test(h))return;var abs;try{abs=new URL(h,R)}catch(_){return}if(abs.host!==host)return;e.preventDefault();location.href=P+encodeURIComponent(abs.href);},false);
document.addEventListener('submit',function(e){var f=e.target;if((f.method||'get').toLowerCase()!=='get')return;var abs=new URL(f.getAttribute('action')||R,R);if(abs.host!==host)return;e.preventDefault();var q=new URLSearchParams(new FormData(f)).toString();abs.search=q;location.href=P+encodeURIComponent(abs.href);},false);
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
