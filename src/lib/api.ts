import { supabase } from './supabase';
import type { Approval, Check, Client, Flight, Reply } from './types';

const must = <T,>(r: { data: T | null; error: any }): T => { if (r.error) throw r.error; return r.data as T; };

// ───── Team (signed in) ─────
export async function listClients(): Promise<Client[]> {
  return must(await supabase.from('clients').select('*').order('name'));
}
export async function createClient(name: string, website: string | undefined, workspaceId: string): Promise<Client> {
  return must(await supabase.from('clients').insert({ name, website: website || null, workspace_id: workspaceId }).select().single());
}
export async function listFlights(): Promise<Flight[]> {
  const flights: Flight[] = must(await supabase.from('flights').select('*').order('updated_at', { ascending: false }));
  const checks: { flight_id: string; status: string }[] = must(await supabase.from('checks').select('flight_id,status'));
  return flights.map(f => {
    const mine = checks.filter(c => c.flight_id === f.id);
    return { ...f, check_count: mine.length, open_count: mine.filter(c => c.status !== 'cleared').length };
  });
}
export async function getFlight(id: string): Promise<Flight> {
  return must(await supabase.from('flights').select('*').eq('id', id).single());
}
export async function createFlight(f: Partial<Flight>): Promise<Flight> {
  const { data: u } = await supabase.auth.getUser();
  return must(await supabase.from('flights').insert({ ...f, created_by: u.user?.id }).select().single());
}
export async function updateFlight(id: string, patch: Partial<Flight>): Promise<Flight> {
  return must<Flight>(await supabase.from('flights').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id).select().single());
}

// ───── Uploads ─────
export async function deleteFlight(id: string) { must(await supabase.from('flights').delete().eq('id', id)); }
export async function updateClient(id: string, patch: Partial<Client>): Promise<Client> {
  return must<Client>(await supabase.from('clients').update(patch).eq('id', id).select().single());
}
export async function deleteClient(id: string) { must(await supabase.from('clients').delete().eq('id', id)); }

export async function uploadFile(file: Blob, folder: string, ext: string): Promise<string> {
  const path = `${folder}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from('media').upload(path, file, { contentType: (file as File).type || undefined, upsert: false });
  if (error) throw error;
  return supabase.storage.from('media').getPublicUrl(path).data.publicUrl;
}

// ───── Flight session: same interface for team and guests ─────
export type NewCheck = Partial<Check> & { body?: string };
export interface FlightSession {
  mode: 'team' | 'guest';
  me: string;
  load(): Promise<{ flight: Flight; clientName: string; checks: Check[]; approvals: Approval[] }>;
  addCheck(c: NewCheck): Promise<Check>;
  addReply(checkId: string, r: Partial<Reply>): Promise<Reply>;
  updateCheck(id: string, patch: Partial<Check>): Promise<void>;
  editCheck(id: string, body: string): Promise<void>;
  deleteCheck(id: string): Promise<void>;
  editReply(id: string, body: string): Promise<void>;
  deleteReply(id: string): Promise<void>;
  setApproval(name: string, state: Approval['state'], email?: string): Promise<void>;
  subscribe(onChange: () => void): () => void;
  batchedIds(): Promise<string[]>;
  finishReview(note: string): Promise<ReviewBatch>;
}
export type ReviewBatch = { id: string; check_ids: string[]; created_at: string; reviewer_name?: string; note?: string | null };

export function teamSession(flightId: string, me: string): FlightSession {
  return {
    mode: 'team', me,
    async load() {
      const flight = await getFlight(flightId);
      const client: Client = must(await supabase.from('clients').select('*').eq('id', flight.client_id).single());
      const checks: Check[] = must(await supabase.from('checks').select('*, replies(*)').eq('flight_id', flightId).order('number'));
      checks.forEach(c => c.replies?.sort((a, b) => a.created_at.localeCompare(b.created_at)));
      const approvals: Approval[] = must(await supabase.from('approvals').select('*').eq('flight_id', flightId));
      return { flight, clientName: client.name, checks, approvals };
    },
    async addCheck(c) {
      const { data: u } = await supabase.auth.getUser();
      return must(await supabase.from('checks').insert({ ...c, flight_id: flightId, author_name: me, author_id: u.user?.id }).select().single());
    },
    async addReply(checkId, r) {
      const { data: u } = await supabase.auth.getUser();
      return must(await supabase.from('replies').insert({ ...r, check_id: checkId, author_name: me, author_id: u.user?.id }).select().single());
    },
    async updateCheck(id, patch) { must(await supabase.from('checks').update(patch).eq('id', id)); },
    async batchedIds() { const rows: { check_ids: string[] }[] = must(await supabase.from('review_batches').select('check_ids').eq('flight_id', flightId)); return rows.flatMap(r => r.check_ids); },
    async finishReview(note) { return must(await supabase.rpc('finish_review', { p_flight: flightId, p_name: me, p_note: note })); },
    async editCheck(id, body) { must(await supabase.from('checks').update({ body }).eq('id', id)); },
    async deleteCheck(id) { must(await supabase.from('checks').delete().eq('id', id)); },
    async editReply(id, body) { must(await supabase.from('replies').update({ body }).eq('id', id)); },
    async deleteReply(id) { must(await supabase.from('replies').delete().eq('id', id)); },
    async setApproval(name, state, email) {
      must(await supabase.from('approvals').upsert({ flight_id: flightId, reviewer_name: name, reviewer_email: email ?? null, state, updated_at: new Date().toISOString() }, { onConflict: 'flight_id,reviewer_name' }));
    },
    subscribe(onChange) {
      const ch = supabase.channel('flight-' + flightId)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'checks', filter: `flight_id=eq.${flightId}` }, onChange)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'replies' }, onChange)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'approvals', filter: `flight_id=eq.${flightId}` }, onChange)
        .subscribe();
      return () => { supabase.removeChannel(ch); };
    },
  };
}

export function guestSession(slug: string, me: string): FlightSession {
  return {
    mode: 'guest', me,
    async load() {
      const d: any = must(await supabase.rpc('guest_get_flight', { p_slug: slug }));
      if (!d) throw new Error('This flight link is not valid.');
      return { flight: d.flight, clientName: d.client_name, checks: d.checks, approvals: d.approvals };
    },
    async addCheck(c) { return must(await supabase.rpc('guest_add_check', { p_slug: slug, p: { ...c, author_name: me } })); },
    async addReply(checkId, r) { return must(await supabase.rpc('guest_add_reply', { p_slug: slug, p_check: checkId, p: { ...r, author_name: me } })); },
    async updateCheck() { throw new Error('Only the Enchant crew can change status.'); },
    async batchedIds() { return (must(await supabase.rpc('guest_batched_ids', { p_slug: slug })) as string[] | null) ?? []; },
    async finishReview(note) { return must(await supabase.rpc('guest_finish_review', { p_slug: slug, p_name: me, p_note: note })); },
    async editCheck(id, body) { must(await supabase.rpc('guest_edit_check', { p_slug: slug, p_id: id, p_name: me, p_body: body })); },
    async deleteCheck(id) { must(await supabase.rpc('guest_delete_check', { p_slug: slug, p_id: id, p_name: me })); },
    async editReply(id, body) { must(await supabase.rpc('guest_edit_reply', { p_slug: slug, p_id: id, p_name: me, p_body: body })); },
    async deleteReply(id) { must(await supabase.rpc('guest_delete_reply', { p_slug: slug, p_id: id, p_name: me })); },
    async setApproval(name, state, email) { must(await supabase.rpc('guest_set_approval', { p_slug: slug, p_name: name, p_email: email ?? null, p_state: state })); },
    subscribe(onChange) { const t = setInterval(onChange, 8000); return () => clearInterval(t); },
  };
}

export const initials = (name: string) => name.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map(s => s[0]!.toUpperCase()).join('') || '?';
export const ago = (iso: string) => {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'Just now'; if (s < 3600) return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago'; if (s < 172800) return 'Yesterday';
  return Math.floor(s / 86400) + ' days ago';
};
export const tMinus = (deadline: string | null) => {
  if (!deadline) return null;
  const d = Math.ceil((new Date(deadline + 'T17:00:00').getTime() - Date.now()) / 86400000);
  return d > 1 ? `T-${d} days` : d === 1 ? 'T-1 day' : d === 0 ? 'Launch day' : `${-d} days overdue`;
};

// ───── Demo session: in-memory, nothing is saved (used at /demo) ─────
export function demoSession(me = 'You'): FlightSession {
  const now = new Date().toISOString();
  const flight: Flight = { id: 'demo', client_id: 'demo', title: 'Homepage redesign', kind: 'website', url: '/demo/lumen.html', file_url: null, file_type: null,
    status: 'in_review', deadline: new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10), version: 2, share_slug: 'demo', guests_paused: false, created_at: now, updated_at: now };
  let checks: Check[] = [
    { id: 'd1', flight_id: 'demo', number: 1, page_path: '/demo/lumen.html', x: 330, y: 260, anchor: 'doc', selector: 'section.hero > div.copy > h1', body: 'Can we make the hero headline a touch larger on desktop? It feels lost next to the image.', status: 'open', assignee: 'Jack Nicholls', author_name: 'Hannah Price', visibility: 'everyone', voice_url: null, voice_seconds: null, transcript: null, attachment_url: null, device: 'Desktop', viewport: '1440 × 900', version: 2, created_at: new Date(Date.now() - 2 * 36e5).toISOString(), replies: [] },
    { id: 'd2', flight_id: 'demo', number: 2, page_path: '/demo/lumen.html', x: 700, y: 640, anchor: 'doc', selector: 'section.products', body: 'Spacing between the product cards feels tight.', status: 'in_progress', assignee: null, author_name: 'Max Ward', visibility: 'everyone', voice_url: null, voice_seconds: null, transcript: 'The gap between the product cards feels too tight. Can we go to 24px, and make the prices a bit bolder?', attachment_url: null, device: 'Desktop', viewport: '1440 × 900', version: 2, created_at: new Date(Date.now() - 3 * 36e5).toISOString(),
      replies: [{ id: 'r1', check_id: 'd2', body: 'On it. Grid gap is now 24px and prices use Medium weight.', voice_url: null, transcript: null, author_name: 'Jack Nicholls', visibility: 'everyone', created_at: new Date(Date.now() - 36e5).toISOString() }] },
  ];
  let approvals: Approval[] = [
    { id: 'a1', flight_id: 'demo', reviewer_name: 'Hannah Price', reviewer_email: null, state: 'nogo', updated_at: now },
    { id: 'a2', flight_id: 'demo', reviewer_name: 'Max Ward', reviewer_email: null, state: 'go', updated_at: now },
  ];
  const batched = new Set<string>(); let n = 3; const listeners = new Set<() => void>(); const ping = () => listeners.forEach(l => l());
  return {
    mode: 'team', me,
    async load() { return { flight, clientName: 'Lumen Skin (demo)', checks: structuredClone(checks), approvals: structuredClone(approvals) }; },
    async addCheck(c) { const k = { replies: [], status: 'open', visibility: 'everyone', assignee: null, version: 2, voice_url: null, voice_seconds: null, transcript: null, attachment_url: null, ...c, id: 'd' + n, number: n++, flight_id: 'demo', author_name: me, created_at: new Date().toISOString() } as Check; checks.push(k); ping(); return k; },
    async addReply(id, r) { const rep = { id: crypto.randomUUID(), check_id: id, body: null, voice_url: null, transcript: null, visibility: 'everyone', ...r, author_name: me, created_at: new Date().toISOString() } as Reply; checks.find(c => c.id === id)?.replies?.push(rep); ping(); return rep; },
    async updateCheck(id, patch) { checks = checks.map(c => c.id === id ? { ...c, ...patch } : c); ping(); },
    async editCheck(id, body) { checks = checks.map(c => c.id === id ? { ...c, body } : c); ping(); },
    async deleteCheck(id) { checks = checks.filter(c => c.id !== id); ping(); },
    async editReply(id, body) { checks.forEach(c => c.replies?.forEach(r => { if (r.id === id) r.body = body; })); ping(); },
    async deleteReply(id) { checks.forEach(c => { if (c.replies) c.replies = c.replies.filter(r => r.id !== id); }); ping(); },
    async setApproval(name, state) { const a = approvals.find(x => x.reviewer_name === name); if (a) a.state = state; else approvals.push({ id: crypto.randomUUID(), flight_id: 'demo', reviewer_name: name, reviewer_email: null, state, updated_at: now }); ping(); },
    subscribe(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    async batchedIds() { return [...batched]; },
    async finishReview(note) { const ids = checks.filter(c => c.author_name === me && !batched.has(c.id)).map(c => c.id); if (!ids.length) throw new Error('There are no new checks to send.'); ids.forEach(i => batched.add(i)); ping(); return { id: 'demo-' + Date.now(), check_ids: ids, created_at: new Date().toISOString(), reviewer_name: me, note }; },
  };
}

// Load client sites through Preflight's proxy so any site can be reviewed (no snippet needed)
export const viewUrl = (url: string | null) => !url ? '' : url.startsWith('/') ? url : `/view?url=${encodeURIComponent(url)}`;

// ───── Integrations: ClickUp, Figma, Slack ─────
export type IntegrationKind = 'clickup' | 'figma' | 'slack';
export type IntegrationStatus = { clickup: boolean; figma: boolean; slack: boolean; slack_webhook: boolean };
export type Delivery = { id: number; batch_id: string | null; kind: string; label: string | null; created_at: string; status_code: number | null; state: 'ok' | 'error' | 'pending' | 'skipped'; detail: string | null };

export async function integrationStatus(ws: string): Promise<IntegrationStatus> {
  return (must(await supabase.rpc('integration_status', { p_ws: ws })) as IntegrationStatus | null) ?? { clickup: false, figma: false, slack: false, slack_webhook: false };
}
export async function checkIntegration(kind: IntegrationKind, token: string, extra: Record<string, unknown> = {}): Promise<string> {
  const res = await fetch('/api/integration-check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind, token: token.trim(), ...extra }) });
  const d = await res.json().catch(() => ({ ok: false, error: 'Couldn’t reach the check service. Try again.' }));
  if (!d.ok) throw new Error(d.error || 'That token didn’t work.');
  return d.label ?? '';
}
export async function saveIntegrationToken(ws: string, kind: IntegrationKind | 'slack_webhook', token: string) {
  must(await supabase.rpc('set_integration_token', { p_ws: ws, p_kind: kind, p_token: token.trim() }));
}
export async function testIntegration(flightId: string, kind: IntegrationKind): Promise<number> {
  return must(await supabase.rpc('test_integration', { p_flight: flightId, p_kind: kind }));
}
export async function deliveryStatus(flightId: string, limit = 20): Promise<Delivery[]> {
  return (must(await supabase.rpc('delivery_status', { p_flight: flightId, p_limit: limit })) as Delivery[] | null) ?? [];
}
/** Wait for pg_net to come back with the result of the newest deliveries (it sends a moment after the insert). */
export async function waitForDeliveries(flightId: string, match: (d: Delivery) => boolean, timeoutMs = 15000): Promise<Delivery[]> {
  const start = Date.now(); let last: Delivery[] = [];
  while (Date.now() - start < timeoutMs) {
    last = (await deliveryStatus(flightId, 40)).filter(match);
    if (last.length && last.every(d => d.state !== 'pending')) return last;
    await new Promise(r => setTimeout(r, 1200));
  }
  return last;
}
export function parseFigma(url: string): { fileKey: string; nodeId: string | null } | null {
  const m = url.trim().match(/figma\.com\/(?:design|file|proto)\/([A-Za-z0-9]+)(?:\/branch\/([A-Za-z0-9]+))?/);
  if (!m) return null;
  const node = url.match(/[?&]node-id=([0-9]+[-:][0-9]+)/);
  return { fileKey: m[2] ?? m[1], nodeId: node ? node[1].replace('-', ':') : null };
}
export function parseSlackChannel(v: string): string | null {
  const t = v.trim(); if (!t) return null;
  const a = t.match(/\/archives\/([A-Z0-9]+)/); if (a) return a[1];
  if (/^[CGD][A-Z0-9]{6,}$/.test(t)) return t;
  if (/^#?[a-z0-9._-]+$/i.test(t)) return t.startsWith('#') ? t : '#' + t;
  return null;
}
