-- ============================================================
-- 006 · Finish review → ClickUp summary, Slack message, Figma comments
--        + integration tokens, connection tests and a delivery log
-- ============================================================
create extension if not exists pg_net with schema extensions;

alter table public.flights add column if not exists figma_url text;
alter table public.flights add column if not exists figma_file_key text;
alter table public.flights add column if not exists figma_node_desktop text;
alter table public.flights add column if not exists figma_node_mobile text;
alter table public.flights add column if not exists figma_url_mobile text;
alter table public.flights add column if not exists figma_w_desktop numeric;
alter table public.flights add column if not exists figma_w_mobile numeric;
alter table public.flights add column if not exists slack_channel text;
alter table public.clients add column if not exists slack_channel text;

-- ---------- Integration tokens (Vault, per workspace) ----------
create or replace function public.set_integration_token(p_ws uuid, p_kind text, p_token text) returns void
language plpgsql security definer set search_path = public, vault as $$
declare n text;
begin
  if not public.is_member(p_ws) then raise exception 'Not allowed'; end if;
  if p_kind not in ('clickup', 'figma', 'slack', 'slack_webhook') then raise exception 'Unknown integration'; end if;
  n := p_kind || '_token_' || p_ws;
  delete from vault.secrets where name = n;
  if coalesce(trim(p_token), '') <> '' then perform vault.create_secret(trim(p_token), n, 'Preflight ' || p_kind || ' token'); end if;
end $$;

create or replace function public.integration_status(p_ws uuid) returns json
language sql security definer stable set search_path = public, vault as $$
  select case when not public.is_member(p_ws) then null else json_build_object(
    'clickup', exists (select 1 from vault.secrets where name = 'clickup_token_' || p_ws),
    'figma', exists (select 1 from vault.secrets where name = 'figma_token_' || p_ws),
    'slack', exists (select 1 from vault.secrets where name = 'slack_token_' || p_ws),
    'slack_webhook', exists (select 1 from vault.secrets where name = 'slack_webhook_token_' || p_ws)) end
$$;
grant execute on function public.set_integration_token(uuid, text, text) to authenticated;
grant execute on function public.integration_status(uuid) to authenticated;

-- ---------- Delivery log ----------
create table if not exists public.pf_deliveries (
  id bigserial primary key,
  flight_id uuid references public.flights(id) on delete cascade,
  batch_id uuid,
  kind text not null,          -- clickup | slack | figma | figma_probe
  label text,
  request_id bigint,
  created_at timestamptz not null default now()
);
create index if not exists pf_deliveries_flight on public.pf_deliveries (flight_id, created_at desc);
alter table public.pf_deliveries enable row level security;
revoke all on public.pf_deliveries from anon, authenticated;

create or replace function public.pf_log(p_flight uuid, p_batch uuid, p_kind text, p_label text, p_req bigint) returns void
language sql security definer set search_path = public as $$
  insert into public.pf_deliveries (flight_id, batch_id, kind, label, request_id) values (p_flight, p_batch, p_kind, p_label, p_req)
$$;

-- ClickUp comment now logs its request
create or replace function public.pf_clickup_comment(p_flight uuid, p_text text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin perform public.pf_clickup_send(p_flight, p_text, null, 'Check'); end $$;

create or replace function public.pf_clickup_send(p_flight uuid, p_text text, p_batch uuid, p_label text) returns bigint
language plpgsql security definer set search_path = public, extensions as $$
declare ctx record; tok text; endpoint text; rid bigint;
begin
  select * into ctx from public.pf_flight_ctx(p_flight);
  if ctx.task_id is null then return null; end if;
  tok := public.pf_secret('clickup_token_' || ctx.workspace_id);
  if tok is null then return null; end if;
  endpoint := 'https://api.clickup.com/api/v2/task/' || ctx.task_id || '/comment'
    || case when ctx.team_id is not null then '?custom_task_ids=true&team_id=' || ctx.team_id else '' end;
  select net.http_post(endpoint, jsonb_build_object('comment_text', p_text, 'notify_all', false), '{}'::jsonb,
    jsonb_build_object('Authorization', tok, 'Content-Type', 'application/json')) into rid;
  perform public.pf_log(p_flight, p_batch, 'clickup', p_label, rid);
  return rid;
end $$;

-- Slack: bot token + channel (preferred) or an incoming webhook
create or replace function public.pf_slack_send(p_flight uuid, p_text text, p_blocks jsonb, p_batch uuid, p_label text) returns bigint
language plpgsql security definer set search_path = public, extensions as $$
declare ws uuid; chan text; tok text; hook text; rid bigint;
begin
  select c.workspace_id, coalesce(nullif(f.slack_channel, ''), nullif(c.slack_channel, '')) into ws, chan
    from flights f join clients c on c.id = f.client_id where f.id = p_flight;
  tok := public.pf_secret('slack_token_' || ws);
  hook := public.pf_secret('slack_webhook_token_' || ws);
  if tok is not null and chan is not null then
    select net.http_post('https://slack.com/api/chat.postMessage',
      jsonb_build_object('channel', ltrim(chan, '#'), 'text', p_text, 'blocks', p_blocks, 'unfurl_links', false), '{}'::jsonb,
      jsonb_build_object('Authorization', 'Bearer ' || tok, 'Content-Type', 'application/json; charset=utf-8')) into rid;
  elsif hook is not null then
    select net.http_post(hook, jsonb_build_object('text', p_text, 'blocks', p_blocks), '{}'::jsonb,
      jsonb_build_object('Content-Type', 'application/json')) into rid;
  else
    return null;
  end if;
  perform public.pf_log(p_flight, p_batch, 'slack', coalesce(p_label, chan), rid);
  return rid;
end $$;

-- Figma: one comment pinned to the matching frame
create or replace function public.pf_figma_comment(k public.checks, p_batch uuid) returns bigint
language plpgsql security definer set search_path = public, extensions as $$
declare f record; ws uuid; tok text; node text; fw numeric; vw numeric; vh numeric; ox numeric; oy numeric; meta jsonb; msg text; rid bigint;
begin
  select fl.*, c.workspace_id as ws into f from flights fl join clients c on c.id = fl.client_id where fl.id = k.flight_id;
  if f.figma_file_key is null then return null; end if;
  tok := public.pf_secret('figma_token_' || f.ws);
  if tok is null then return null; end if;
  if k.device = 'Mobile' then node := coalesce(f.figma_node_mobile, f.figma_node_desktop); fw := coalesce(f.figma_w_mobile, f.figma_w_desktop);
  else node := coalesce(f.figma_node_desktop, f.figma_node_mobile); fw := coalesce(f.figma_w_desktop, f.figma_w_mobile); end if;
  vw := nullif(split_part(coalesce(k.viewport, ''), ' ', 1), '')::numeric;
  vh := nullif(split_part(coalesce(k.viewport, ''), ' ', 3), '')::numeric;
  if node is not null and k.x is not null and k.y is not null then
    if k.anchor = 'doc' then
      ox := k.x * coalesce(fw / nullif(vw, 0), 1); oy := k.y * coalesce(fw / nullif(vw, 0), 1);
    else
      ox := k.x / 100 * coalesce(fw, vw, 1440); oy := k.y / 100 * coalesce(fw, vw, 1440) * coalesce(vh / nullif(vw, 0), 0.6);
    end if;
    meta := jsonb_build_object('node_id', node, 'node_offset', jsonb_build_object('x', round(ox), 'y', round(oy)));
  end if;
  msg := 'Preflight #' || k.number || ' · ' || k.author_name || E'\n' || coalesce(k.body, '')
    || case when k.transcript is not null then E'\n🎙 “' || k.transcript || '”' else '' end
    || E'\n' || coalesce(k.page_path, '/') || coalesce('  ·  ' || k.selector, '')
    || E'\nhttps://preflight.enchant.digital/flights/' || k.flight_id || '?check=' || k.id;
  select net.http_post('https://api.figma.com/v1/files/' || f.figma_file_key || '/comments',
    jsonb_strip_nulls(jsonb_build_object('message', msg, 'client_meta', meta)), '{}'::jsonb,
    jsonb_build_object('X-Figma-Token', tok, 'Content-Type', 'application/json')) into rid;
  perform public.pf_log(k.flight_id, p_batch, 'figma', '#' || k.number, rid);
  return rid;
end $$;

revoke all on function public.pf_log(uuid, uuid, text, text, bigint) from public, anon, authenticated;
revoke all on function public.pf_clickup_send(uuid, text, uuid, text) from public, anon, authenticated;
revoke all on function public.pf_slack_send(uuid, text, jsonb, uuid, text) from public, anon, authenticated;
revoke all on function public.pf_figma_comment(public.checks, uuid) from public, anon, authenticated;

-- ---------- Review batches ("Finish review") ----------
create table if not exists public.review_batches (
  id uuid primary key default gen_random_uuid(),
  flight_id uuid not null references public.flights(id) on delete cascade,
  reviewer_name text not null,
  author_id uuid,
  check_ids uuid[] not null,
  note text,
  created_at timestamptz not null default now()
);
alter table public.review_batches enable row level security;
drop policy if exists ws_all on public.review_batches;
create policy ws_all on public.review_batches for all to authenticated using (public.can_flight(flight_id)) with check (public.can_flight(flight_id));
grant select, insert, update, delete on public.review_batches to authenticated;

create or replace function public.pf_on_batch() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare f record; base text; link text; lines text := ''; blocks jsonb; btns jsonb; k public.checks; n int; txt text;
begin
  select fl.*, c.name as client_name into f from flights fl join clients c on c.id = fl.client_id where fl.id = new.flight_id;
  base := 'https://preflight.enchant.digital/flights/' || new.flight_id;
  link := base || '?batch=' || new.id;
  n := coalesce(array_length(new.check_ids, 1), 0);
  for k in select * from checks where id = any(new.check_ids) order by number limit 12 loop
    lines := lines || '• #' || k.number || ' ' || left(regexp_replace(coalesce(nullif(k.body, ''), k.transcript, '(voice note)'), '\s+', ' ', 'g'), 140)
      || case when k.voice_url is not null then ' 🎙' else '' end || E'\n';
  end loop;
  if n > 12 then lines := lines || '…and ' || (n - 12) || ' more' || E'\n'; end if;

  -- ClickUp: one summary comment
  txt := '🏁 ' || new.reviewer_name || ' finished reviewing “' || f.title || '” · ' || n || ' check' || case when n = 1 then '' else 's' end || E'\n'
    || coalesce('Note: ' || new.note || E'\n', '') || lines || E'\nOpen in Preflight: ' || link
    || case when f.figma_url is not null then E'\nFigma: ' || f.figma_url else '' end;
  perform public.pf_clickup_send(new.flight_id, txt, new.id, 'Review summary');

  -- Slack
  btns := jsonb_build_array(jsonb_build_object('type', 'button', 'style', 'primary', 'text', jsonb_build_object('type', 'plain_text', 'text', 'Open in Preflight'), 'url', link));
  if f.clickup_task_url is not null then btns := btns || jsonb_build_object('type', 'button', 'text', jsonb_build_object('type', 'plain_text', 'text', 'ClickUp task'), 'url', f.clickup_task_url); end if;
  if f.figma_url is not null then
    btns := btns || jsonb_build_object('type', 'button', 'text', jsonb_build_object('type', 'plain_text', 'text', 'Figma file'), 'url', f.figma_url);
    btns := btns || jsonb_build_object('type', 'button', 'text', jsonb_build_object('type', 'plain_text', 'text', 'Apply in Figma with Claude'), 'url', link || '&apply=1');
  end if;
  blocks := jsonb_build_array(
    jsonb_build_object('type', 'section', 'text', jsonb_build_object('type', 'mrkdwn', 'text',
      '🏁 *' || new.reviewer_name || '* finished reviewing *' || f.title || '* for ' || f.client_name || ' · ' || n || ' check' || case when n = 1 then '' else 's' end
      || coalesce(E'\n> ' || new.note, ''))),
    jsonb_build_object('type', 'section', 'text', jsonb_build_object('type', 'mrkdwn', 'text', left(coalesce(nullif(lines, ''), '_No checks_'), 2900))),
    jsonb_build_object('type', 'actions', 'elements', btns));
  perform public.pf_slack_send(new.flight_id, new.reviewer_name || ' finished reviewing ' || f.title || ' (' || n || ' checks)', blocks, new.id, null);

  -- Figma: one comment per check
  for k in select * from checks where id = any(new.check_ids) order by number loop
    perform public.pf_figma_comment(k, new.id);
  end loop;
  return new;
end $$;
drop trigger if exists pf_batch_deliver on public.review_batches;
create trigger pf_batch_deliver after insert on public.review_batches for each row execute function public.pf_on_batch();

-- Team: finish my unsent checks
create or replace function public.finish_review(p_flight uuid, p_name text, p_note text) returns json
language plpgsql security definer set search_path = public as $$
declare ids uuid[]; b public.review_batches;
begin
  if not public.can_flight(p_flight) then raise exception 'Not allowed'; end if;
  select array_agg(k.id order by k.number) into ids from checks k
   where k.flight_id = p_flight and k.author_id = auth.uid()
     and not exists (select 1 from review_batches r where r.flight_id = p_flight and k.id = any(r.check_ids));
  if ids is null then raise exception 'There are no new checks to send.'; end if;
  insert into review_batches (flight_id, reviewer_name, author_id, check_ids, note)
  values (p_flight, coalesce(nullif(trim(p_name), ''), 'Enchant crew'), auth.uid(), ids, nullif(trim(p_note), '')) returning * into b;
  return to_json(b);
end $$;
grant execute on function public.finish_review(uuid, text, text) to authenticated;

-- Guest: finish the checks posted under my reviewer name
create or replace function public.guest_finish_review(p_slug text, p_name text, p_note text) returns json
language plpgsql security definer set search_path = public as $$
declare f flights; ids uuid[]; b public.review_batches;
begin
  select * into f from flights where share_slug = p_slug;
  if f.id is null then raise exception 'Flight not found'; end if;
  select array_agg(k.id order by k.number) into ids from checks k
   where k.flight_id = f.id and k.author_id is null and k.author_name = p_name
     and not exists (select 1 from review_batches r where r.flight_id = f.id and k.id = any(r.check_ids));
  if ids is null then raise exception 'There are no new checks to send.'; end if;
  insert into review_batches (flight_id, reviewer_name, check_ids, note)
  values (f.id, p_name, ids, nullif(trim(p_note), '')) returning * into b;
  return json_build_object('id', b.id, 'check_ids', b.check_ids, 'created_at', b.created_at);
end $$;

create or replace function public.guest_batched_ids(p_slug text) returns uuid[]
language sql security definer stable set search_path = public as $$
  select coalesce(array_agg(x), '{}') from review_batches r join flights f on f.id = r.flight_id, unnest(r.check_ids) x where f.share_slug = p_slug
$$;
grant execute on function public.guest_finish_review(text, text, text) to anon, authenticated;
grant execute on function public.guest_batched_ids(text) to anon, authenticated;

-- ---------- Connection tests + status ----------
create or replace function public.test_integration(p_flight uuid, p_kind text) returns bigint
language plpgsql security definer set search_path = public, extensions as $$
declare f record; tok text; rid bigint; ids text;
begin
  if not public.can_flight(p_flight) then raise exception 'Not allowed'; end if;
  select fl.*, c.name as client_name, c.workspace_id as ws into f from flights fl join clients c on c.id = fl.client_id where fl.id = p_flight;
  if p_kind = 'clickup' then
    if f.clickup_task_id is null then raise exception 'Link a ClickUp task first.'; end if;
    if public.pf_secret('clickup_token_' || f.ws) is null then raise exception 'Add your ClickUp token first.'; end if;
    return public.pf_clickup_send(p_flight, '✅ Preflight is connected to this task. Checks, voice notes, replies and finished reviews for “' || f.title || '” will appear here.', null, 'Connection test');
  elsif p_kind = 'slack' then
    rid := public.pf_slack_send(p_flight, '✅ Preflight is connected', jsonb_build_array(jsonb_build_object('type', 'section', 'text', jsonb_build_object('type', 'mrkdwn',
      'text', '✅ *Preflight is connected.* Finished reviews for *' || f.title || '* (' || f.client_name || ') will be posted here.'))), null, 'Connection test');
    if rid is null then raise exception 'Connect Slack and set a channel first.'; end if;
    return rid;
  elsif p_kind = 'figma' then
    if f.figma_file_key is null then raise exception 'Add the Figma link first.'; end if;
    tok := public.pf_secret('figma_token_' || f.ws);
    if tok is null then raise exception 'Add your Figma token first.'; end if;
    ids := array_to_string(array_remove(array[f.figma_node_desktop, f.figma_node_mobile], null), ',');
    select net.http_get('https://api.figma.com/v1/files/' || f.figma_file_key || case when ids <> '' then '/nodes?depth=1&ids=' || ids else '?depth=1' end,
      '{}'::jsonb, jsonb_build_object('X-Figma-Token', tok)) into rid;
    perform public.pf_log(p_flight, null, 'figma_probe', 'Connection test', rid);
    return rid;
  end if;
  raise exception 'Unknown integration';
end $$;
grant execute on function public.test_integration(uuid, text) to authenticated;

-- Results of recent deliveries for a flight (also records Figma frame widths from a probe)
create or replace function public.delivery_status(p_flight uuid, p_limit int default 20) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare out json; r record; body json; f record;
begin
  if not public.can_flight(p_flight) then raise exception 'Not allowed'; end if;
  select * into f from flights where id = p_flight;
  for r in select d.*, h.status_code, h.content from pf_deliveries d left join net._http_response h on h.id = d.request_id
           where d.flight_id = p_flight and d.kind = 'figma_probe' and h.status_code = 200 order by d.id desc limit 1 loop
    begin
      body := r.content::json;
      update flights set
        figma_w_desktop = coalesce((body->'nodes'->f.figma_node_desktop->'document'->'absoluteBoundingBox'->>'width')::numeric, figma_w_desktop),
        figma_w_mobile = coalesce((body->'nodes'->f.figma_node_mobile->'document'->'absoluteBoundingBox'->>'width')::numeric, figma_w_mobile)
      where id = p_flight;
    exception when others then null; end;
  end loop;
  select json_agg(x) into out from (
    select d.id, d.batch_id, d.kind, d.label, d.created_at, h.status_code,
      case
        when d.request_id is null then 'skipped'
        when h.id is null then 'pending'
        when h.error_msg is not null then 'error'
        when d.kind = 'slack' and h.content like '{%' and (h.content::json->>'ok') = 'false' then 'error'
        when h.status_code between 200 and 299 then 'ok'
        else 'error' end as state,
      case
        when h.error_msg is not null then h.error_msg
        when d.kind = 'slack' and h.content like '{%' then h.content::json->>'error'
        when h.status_code >= 300 then left(coalesce(h.content, ''), 200)
        else null end as detail
    from pf_deliveries d left join net._http_response h on h.id = d.request_id
    where d.flight_id = p_flight order by d.id desc limit p_limit) x;
  return coalesce(out, '[]'::json);
end $$;
grant execute on function public.delivery_status(uuid, int) to authenticated;
