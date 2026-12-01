-- Preflight · email notifications (Resend) + ClickUp task sync
-- Secrets live in Supabase Vault:
--   resend_api_key              → Resend API key (sending access)
--   clickup_token_<workspace>   → ClickUp personal API token, set from the app

create extension if not exists pg_net with schema extensions;

alter table public.flights add column if not exists clickup_task_id text;
alter table public.flights add column if not exists clickup_team_id text;
alter table public.flights add column if not exists clickup_task_url text;

-- read a Vault secret (server side only)
create or replace function public.pf_secret(p_name text) returns text
language sql security definer stable set search_path = public, vault as $$
  select decrypted_secret from vault.decrypted_secrets where name = p_name limit 1
$$;
revoke all on function public.pf_secret(text) from public, anon, authenticated;

-- ClickUp token per workspace (members only)
create or replace function public.set_clickup_token(p_ws uuid, p_token text) returns void
language plpgsql security definer set search_path = public, vault as $$
declare n text := 'clickup_token_' || p_ws;
begin
  if not public.is_member(p_ws) then raise exception 'Not allowed'; end if;
  delete from vault.secrets where name = n;
  if coalesce(trim(p_token), '') <> '' then perform vault.create_secret(trim(p_token), n, 'ClickUp token for Preflight workspace'); end if;
end $$;
create or replace function public.has_clickup(p_ws uuid) returns boolean
language sql security definer stable set search_path = public, vault as $$
  select public.is_member(p_ws) and exists (select 1 from vault.secrets where name = 'clickup_token_' || p_ws)
$$;
grant execute on function public.set_clickup_token(uuid, text) to authenticated;
grant execute on function public.has_clickup(uuid) to authenticated;

-- Helpers
create or replace function public.pf_flight_ctx(p_flight uuid)
returns table (flight_id uuid, title text, url text, workspace_id uuid, client_name text, task_id text, team_id text)
language sql security definer stable set search_path = public as $$
  select f.id, f.title, f.url, c.workspace_id, c.name, f.clickup_task_id, f.clickup_team_id
  from flights f join clients c on c.id = f.client_id where f.id = p_flight
$$;

create or replace function public.pf_clickup_comment(p_flight uuid, p_text text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare ctx record; tok text; endpoint text;
begin
  select * into ctx from public.pf_flight_ctx(p_flight);
  if ctx.task_id is null then return; end if;
  tok := public.pf_secret('clickup_token_' || ctx.workspace_id);
  if tok is null then return; end if;
  endpoint := 'https://api.clickup.com/api/v2/task/' || ctx.task_id || '/comment'
    || case when ctx.team_id is not null then '?custom_task_ids=true&team_id=' || ctx.team_id else '' end;
  perform net.http_post(endpoint, jsonb_build_object('comment_text', p_text, 'notify_all', false),
    '{}'::jsonb, jsonb_build_object('Authorization', tok, 'Content-Type', 'application/json'));
end $$;

create or replace function public.pf_email_crew(p_flight uuid, p_subject text, p_headline text, p_body text, p_link text, p_exclude uuid) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare ctx record; key text; recips text[];
begin
  key := public.pf_secret('resend_api_key');
  if key is null then return; end if;
  select * into ctx from public.pf_flight_ctx(p_flight);
  select array_agg(u.email) into recips from workspace_members m join auth.users u on u.id = m.user_id
    where m.workspace_id = ctx.workspace_id and (p_exclude is null or m.user_id <> p_exclude);
  if recips is null then return; end if;
  perform net.http_post('https://api.resend.com/emails', jsonb_build_object(
      'from', 'Preflight by Enchant <preflight@enchant.digital>', 'to', to_jsonb(recips), 'subject', p_subject,
      'html', '<div style="background:#F1F6F0;padding:28px 12px;font-family:Helvetica,Arial,sans-serif"><table role="presentation" width="100%" style="max-width:560px;margin:0 auto;background:#fff;border-radius:14px;overflow:hidden"><tr><td style="height:5px;background:#543CA2"></td></tr><tr><td style="background:#160F2A;padding:24px 32px"><div style="font-size:11px;letter-spacing:1px;text-transform:uppercase;color:#A080BE">' || replace(ctx.client_name,'<','&lt;') || ' · ' || replace(ctx.title,'<','&lt;') || '</div><div style="font-family:Georgia,serif;font-size:26px;color:#fff;margin-top:8px">' || p_headline || '</div></td></tr><tr><td style="padding:24px 32px;font-size:15px;line-height:1.6;color:#160F2A">' || p_body || '</td></tr><tr><td style="padding:0 32px 28px"><a href="' || p_link || '" style="display:inline-block;background:#CF57F2;color:#fff;text-decoration:none;padding:12px 24px;border-radius:999px;font-weight:500">Open in Preflight</a></td></tr></table><p style="text-align:center;font-size:12px;color:#5E5872">Preflight by Enchant · preflight.enchant.digital</p></div>'),
    '{}'::jsonb, jsonb_build_object('Authorization', 'Bearer ' || key, 'Content-Type', 'application/json'));
end $$;

create or replace function public.pf_esc(t text) returns text language sql immutable as $$
  select replace(replace(replace(coalesce(t,''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;')
$$;

-- Triggers
create or replace function public.pf_on_check() returns trigger
language plpgsql security definer set search_path = public as $$
declare link text := 'https://preflight.enchant.digital/flights/' || new.flight_id || '?check=' || new.id; txt text;
begin
  txt := '🛫 Preflight check #' || new.number || ' from ' || new.author_name
      || case when new.page_path is not null then ' on ' || new.page_path else '' end || E'\n'
      || coalesce(new.body, '')
      || case when new.voice_url is not null then E'\n🎙 Voice note' || coalesce(' (' || (new.voice_seconds/60) || ':' || lpad((new.voice_seconds%60)::text,2,'0') || ')','') || ': ' || new.voice_url else '' end
      || case when new.transcript is not null then E'\nTranscript: “' || new.transcript || '”' else '' end
      || case when new.attachment_url is not null then E'\n📎 ' || new.attachment_url else '' end
      || E'\n' || link;
  perform public.pf_clickup_comment(new.flight_id, txt);
  if new.author_id is null then
    perform public.pf_email_crew(new.flight_id, new.author_name || ' left check #' || new.number,
      pf_esc(new.author_name) || ' left a check.',
      '<p style="margin:0 0 12px">' || pf_esc(new.body) || '</p>'
      || case when new.transcript is not null then '<p style="margin:0;padding:12px 14px;background:#F1F6F0;border-radius:8px;font-size:14px">🎙 “' || pf_esc(new.transcript) || '”</p>' else '' end,
      link, null);
  end if;
  return new;
end $$;
drop trigger if exists pf_check_notify on public.checks;
create trigger pf_check_notify after insert on public.checks for each row execute function public.pf_on_check();

create or replace function public.pf_on_reply() returns trigger
language plpgsql security definer set search_path = public as $$
declare k checks; link text;
begin
  select * into k from checks where id = new.check_id;
  link := 'https://preflight.enchant.digital/flights/' || k.flight_id || '?check=' || k.id;
  perform public.pf_clickup_comment(k.flight_id, '↳ ' || new.author_name || ' replied to check #' || k.number || E':\n' || coalesce(new.body,'')
    || case when new.voice_url is not null then E'\n🎙 Voice note: ' || new.voice_url else '' end
    || case when new.transcript is not null then E'\nTranscript: “' || new.transcript || '”' else '' end || E'\n' || link);
  if new.author_id is null then
    perform public.pf_email_crew(k.flight_id, new.author_name || ' replied on check #' || k.number,
      pf_esc(new.author_name) || ' replied.', '<p style="margin:0">' || pf_esc(new.body) || '</p>', link, null);
  end if;
  return new;
end $$;
drop trigger if exists pf_reply_notify on public.replies;
create trigger pf_reply_notify after insert on public.replies for each row execute function public.pf_on_reply();

create or replace function public.pf_on_approval() returns trigger
language plpgsql security definer set search_path = public as $$
declare link text := 'https://preflight.enchant.digital/flights/' || new.flight_id; label text;
begin
  if new.state = 'waiting' or (tg_op = 'UPDATE' and old.state = new.state) then return new; end if;
  label := case new.state when 'go' then 'Go for launch ✅' else 'No-go ⛔' end;
  perform public.pf_clickup_comment(new.flight_id, '🚀 ' || new.reviewer_name || ' marked this flight: ' || label || E'\n' || link);
  perform public.pf_email_crew(new.flight_id, new.reviewer_name || ': ' || label,
    pf_esc(new.reviewer_name) || ' says ' || case new.state when 'go' then 'go.' else 'no-go.' end,
    '<p style="margin:0">' || case new.state when 'go' then 'They’re happy for this to launch.' else 'They need more changes before launch. Check the open items in Preflight.' end || '</p>', link, null);
  return new;
end $$;
drop trigger if exists pf_approval_notify on public.approvals;
create trigger pf_approval_notify after insert or update on public.approvals for each row execute function public.pf_on_approval();

create or replace function public.pf_on_flight() returns trigger
language plpgsql security definer set search_path = public as $$
declare link text := 'https://preflight.enchant.digital/flights/' || new.id;
begin
  if new.clickup_task_id is not null and (tg_op = 'INSERT' or new.clickup_task_id is distinct from old.clickup_task_id) then
    perform public.pf_clickup_comment(new.id, '🛫 Connected to Preflight: ' || new.title || E'\nReview it here: ' || link
      || E'\nClient link: https://preflight.enchant.digital/f/' || new.share_slug
      || E'\nNew checks, voice notes, replies and approvals will appear in this activity.');
  end if;
  if tg_op = 'UPDATE' and new.status is distinct from old.status and new.status in ('cleared','changes') then
    perform public.pf_clickup_comment(new.id, case new.status when 'cleared' then '✅ Cleared for launch in Preflight (version ' || new.version || ').' else '🔁 Marked as changes needed in Preflight.' end || E'\n' || link);
  end if;
  return new;
end $$;
drop trigger if exists pf_flight_notify on public.flights;
create trigger pf_flight_notify after insert or update on public.flights for each row execute function public.pf_on_flight();
