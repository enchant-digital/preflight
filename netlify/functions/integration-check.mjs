// Checks an integration token before Preflight saves it. Nothing is stored here.
// POST /api/integration-check  { kind: 'clickup'|'figma'|'slack', token, taskId?, teamId?, fileKey?, channel? }
// → { ok, label?, error? }
export default async (req) => {
  if (req.method !== 'POST') return json({ ok: false, error: 'POST only' }, 405);
  let b; try { b = await req.json(); } catch { return json({ ok: false, error: 'Bad request' }, 400); }
  const token = String(b.token || '').trim();
  if (!token) return json({ ok: false, error: 'Paste the token first.' }, 400);
  try {
    if (b.kind === 'clickup') {
      const h = { Authorization: token };
      const u = await fetch('https://api.clickup.com/api/v2/user', { headers: h });
      if (!u.ok) return json({ ok: false, error: u.status === 401 ? 'ClickUp rejected this token. Use the Copy button in ClickUp → Settings → Apps → API Token (it’s about 45 characters).' : `ClickUp error ${u.status}` });
      const user = (await u.json()).user?.username;
      if (b.taskId) {
        const q = b.teamId ? `?custom_task_ids=true&team_id=${encodeURIComponent(b.teamId)}` : '';
        const t = await fetch(`https://api.clickup.com/api/v2/task/${encodeURIComponent(b.taskId)}${q}`, { headers: h });
        if (!t.ok) return json({ ok: false, error: 'The token works, but it can’t open the linked task. Check the task link, or use a token from someone in that workspace.' });
        return json({ ok: true, label: `posting to “${(await t.json()).name}”` });
      }
      return json({ ok: true, label: user ? `as ${user}` : '' });
    }
    if (b.kind === 'figma') {
      const h = { 'X-Figma-Token': token };
      const u = await fetch('https://api.figma.com/v1/me', { headers: h });
      if (!u.ok) return json({ ok: false, error: u.status === 403 || u.status === 401 ? 'Figma rejected this token. Create one in Figma → Settings → Security → Personal access tokens with File content (read) and Comments (write).' : `Figma error ${u.status}` });
      const me = await u.json();
      if (b.fileKey) {
        const f = await fetch(`https://api.figma.com/v1/files/${encodeURIComponent(b.fileKey)}?depth=1`, { headers: h });
        if (!f.ok) return json({ ok: false, error: 'The token works, but it can’t open that Figma file. Make sure the token’s owner has access to it.' });
        return json({ ok: true, label: `as ${me.handle} · “${(await f.json()).name}”` });
      }
      return json({ ok: true, label: `as ${me.handle}` });
    }
    if (b.kind === 'slack') {
      if (/^https:\/\/hooks\.slack\.com\//.test(token)) return json({ ok: true, label: 'webhook' });
      if (!/^xox[bp]-/.test(token)) return json({ ok: false, error: 'Paste the Bot User OAuth Token (starts with xoxb-) from your Slack app’s OAuth & Permissions page.' });
      const r = await fetch('https://slack.com/api/auth.test', { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
      const d = await r.json();
      if (!d.ok) return json({ ok: false, error: `Slack rejected this token (${d.error}).` });
      const scopes = r.headers.get('x-oauth-scopes') || '';
      if (scopes && !scopes.split(',').includes('chat:write')) return json({ ok: false, error: 'This Slack app is missing the chat:write scope. Add it under OAuth & Permissions, reinstall, then paste the new token.' });
      if (b.channel) {
        const c = await fetch(`https://slack.com/api/conversations.info?channel=${encodeURIComponent(String(b.channel).replace(/^#/, ''))}`, { headers: { Authorization: `Bearer ${token}` } });
        const cd = await c.json();
        if (cd.ok && cd.channel && cd.channel.is_member === false) return json({ ok: true, label: `${d.team} · invite the app to #${cd.channel.name} (/invite @${d.user})` });
        if (cd.ok) return json({ ok: true, label: `${d.team} · #${cd.channel.name}` });
      }
      return json({ ok: true, label: `${d.team} as @${d.user}` });
    }
    return json({ ok: false, error: 'Unknown integration' }, 400);
  } catch (e) {
    return json({ ok: false, error: 'Couldn’t reach the service. Try again.' }, 502);
  }
};
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json' } });
export const config = { path: '/api/integration-check' };
