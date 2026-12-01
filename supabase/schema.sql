-- Preflight by Enchant · database schema
-- Run once in Supabase → SQL Editor.

create extension if not exists pgcrypto;

-- Team = anyone signed in with an @enchant.digital email
create or replace function public.is_team() returns boolean
language sql stable as $$
  select coalesce(auth.jwt() ->> 'email', '') ilike '%@enchant.digital'
$$;

create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  website text,
  created_at timestamptz not null default now()
);

create table if not exists public.flights (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  title text not null,
  kind text not null default 'website' check (kind in ('website','upload')),
  url text,
  file_url text,
  file_type text,
  status text not null default 'in_review' check (status in ('in_review','changes','cleared')),
  deadline date,
  version int not null default 1,
  share_slug text not null unique default encode(gen_random_bytes(6),'hex'),
  guests_paused boolean not null default false,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.checks (
  id uuid primary key default gen_random_uuid(),
  flight_id uuid not null references public.flights(id) on delete cascade,
  number int not null,
  page_path text default '/',
  x numeric,             -- document x (px) when bridged, else % of viewport width
  y numeric,             -- document y (px) when bridged, else % of viewport height
  anchor text default 'doc' check (anchor in ('doc','viewport','image')),
  selector text,
  body text,
  status text not null default 'open' check (status in ('open','in_progress','in_review','cleared')),
  assignee text,
  author_name text not null,
  author_id uuid references auth.users(id),
  visibility text not null default 'everyone' check (visibility in ('everyone','team')),
  voice_url text,
  voice_seconds int,
  transcript text,
  attachment_url text,
  device text,
  viewport text,
  version int not null default 1,
  created_at timestamptz not null default now()
);

create table if not exists public.replies (
  id uuid primary key default gen_random_uuid(),
  check_id uuid not null references public.checks(id) on delete cascade,
  body text,
  voice_url text,
  transcript text,
  author_name text not null,
  author_id uuid references auth.users(id),
  visibility text not null default 'everyone',
  created_at timestamptz not null default now()
);

create table if not exists public.approvals (
  id uuid primary key default gen_random_uuid(),
  flight_id uuid not null references public.flights(id) on delete cascade,
  reviewer_name text not null,
  reviewer_email text,
  state text not null default 'waiting' check (state in ('waiting','go','nogo')),
  updated_at timestamptz not null default now(),
  unique (flight_id, reviewer_name)
);

-- Row level security: team has full access, guests go through RPCs below
alter table public.clients   enable row level security;
alter table public.flights   enable row level security;
alter table public.checks    enable row level security;
alter table public.replies   enable row level security;
alter table public.approvals enable row level security;

do $$ declare t text; begin
  foreach t in array array['clients','flights','checks','replies','approvals'] loop
    execute format('drop policy if exists team_all on public.%I', t);
    execute format('create policy team_all on public.%I for all to authenticated using (public.is_team()) with check (public.is_team())', t);
  end loop;
end $$;

-- Auto-number checks per flight
create or replace function public.next_check_number() returns trigger
language plpgsql as $$
begin
  if new.number is null then
    select coalesce(max(number),0)+1 into new.number from public.checks where flight_id = new.flight_id;
  end if;
  update public.flights set updated_at = now() where id = new.flight_id;
  return new;
end $$;
drop trigger if exists checks_number on public.checks;
create trigger checks_number before insert on public.checks for each row execute function public.next_check_number();

-- ───────── Guest access (share link) ─────────
create or replace function public.guest_get_flight(p_slug text) returns json
language sql security definer set search_path = public stable as $$
  select json_build_object(
    'flight', to_json(f),
    'client_name', c.name,
    'checks', coalesce((
      select json_agg(row_to_json(q) order by q.number) from (
        select k.*, coalesce((select json_agg(r order by r.created_at) from replies r where r.check_id = k.id and r.visibility = 'everyone'), '[]'::json) as replies
        from checks k where k.flight_id = f.id and k.visibility = 'everyone'
      ) q), '[]'::json),
    'approvals', coalesce((select json_agg(a) from approvals a where a.flight_id = f.id), '[]'::json)
  )
  from flights f join clients c on c.id = f.client_id
  where f.share_slug = p_slug
$$;

create or replace function public.guest_add_check(p_slug text, p jsonb) returns json
language plpgsql security definer set search_path = public as $$
declare f flights; k checks;
begin
  select * into f from flights where share_slug = p_slug;
  if f.id is null then raise exception 'Flight not found'; end if;
  if f.guests_paused then raise exception 'Checks are paused on this flight'; end if;
  insert into checks (flight_id, page_path, x, y, anchor, selector, body, author_name, voice_url, voice_seconds, transcript, attachment_url, device, viewport, version)
  values (f.id, p->>'page_path', (p->>'x')::numeric, (p->>'y')::numeric, coalesce(p->>'anchor','doc'), p->>'selector', p->>'body',
          coalesce(nullif(p->>'author_name',''),'Guest'), p->>'voice_url', (p->>'voice_seconds')::int, p->>'transcript', p->>'attachment_url', p->>'device', p->>'viewport', f.version)
  returning * into k;
  return to_json(k);
end $$;

create or replace function public.guest_add_reply(p_slug text, p_check uuid, p jsonb) returns json
language plpgsql security definer set search_path = public as $$
declare r replies;
begin
  if not exists (select 1 from checks k join flights f on f.id = k.flight_id where k.id = p_check and f.share_slug = p_slug) then
    raise exception 'Not allowed';
  end if;
  insert into replies (check_id, body, voice_url, transcript, author_name)
  values (p_check, p->>'body', p->>'voice_url', p->>'transcript', coalesce(nullif(p->>'author_name',''),'Guest'))
  returning * into r;
  return to_json(r);
end $$;

create or replace function public.guest_set_approval(p_slug text, p_name text, p_email text, p_state text) returns json
language plpgsql security definer set search_path = public as $$
declare f flights; a approvals;
begin
  select * into f from flights where share_slug = p_slug;
  if f.id is null then raise exception 'Flight not found'; end if;
  insert into approvals (flight_id, reviewer_name, reviewer_email, state, updated_at)
  values (f.id, p_name, p_email, p_state, now())
  on conflict (flight_id, reviewer_name) do update set state = excluded.state, reviewer_email = coalesce(excluded.reviewer_email, approvals.reviewer_email), updated_at = now()
  returning * into a;
  return to_json(a);
end $$;

grant execute on function public.guest_get_flight(text) to anon, authenticated;
grant execute on function public.guest_add_check(text, jsonb) to anon, authenticated;
grant execute on function public.guest_add_reply(text, uuid, jsonb) to anon, authenticated;
grant execute on function public.guest_set_approval(text, text, text, text) to anon, authenticated;

-- Storage for uploads, voice notes and attachments
insert into storage.buckets (id, name, public) values ('media','media', true) on conflict (id) do nothing;
drop policy if exists media_read on storage.objects;
drop policy if exists media_write on storage.objects;
create policy media_read on storage.objects for select using (bucket_id = 'media');
create policy media_write on storage.objects for insert to anon, authenticated with check (bucket_id = 'media');

-- Realtime for live checks
do $$ begin
  begin alter publication supabase_realtime add table public.checks; exception when others then null; end;
  begin alter publication supabase_realtime add table public.replies; exception when others then null; end;
  begin alter publication supabase_realtime add table public.approvals; exception when others then null; end;
end $$;
