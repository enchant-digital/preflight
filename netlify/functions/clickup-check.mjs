// Checks a ClickUp API token (and optionally a task) before Preflight saves it.
// POST /api/clickup-check  { token, taskId?, teamId? }  →  { ok, user?, task?, error? }
// The token is only forwarded to api.clickup.com; nothing is stored here.
export default async (req) => {
  if (req.method !== 'POST') return json({ ok: false, error: 'POST only' }, 405);
  let body; try { body = await req.json(); } catch { return json({ ok: false, error: 'Bad request' }, 400); }
  const token = String(body.token || '').trim();
  if (!token) return json({ ok: false, error: 'Paste your ClickUp API token.' }, 400);
  const h = { Authorization: token };
  const u = await fetch('https://api.clickup.com/api/v2/user', { headers: h });
  if (!u.ok) return json({ ok: false, error: u.status === 401 ? 'ClickUp rejected this token. Copy the whole pk_… value again (it’s about 45 characters).' : `ClickUp error ${u.status}` });
  const user = (await u.json()).user?.username ?? null;
  let task = null;
  if (body.taskId) {
    const q = body.teamId ? `?custom_task_ids=true&team_id=${encodeURIComponent(body.teamId)}` : '';
    const t = await fetch(`https://api.clickup.com/api/v2/task/${encodeURIComponent(body.taskId)}${q}`, { headers: h });
    if (!t.ok) return json({ ok: false, user, error: t.status === 404 || t.status === 401 ? 'The token works, but it can’t see that task. Check the link, or use a token from someone in that workspace.' : `ClickUp error ${t.status} loading the task` });
    task = (await t.json()).name ?? null;
  }
  return json({ ok: true, user, task });
};
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json' } });
export const config = { path: '/api/clickup-check' };
