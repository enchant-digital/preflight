-- Preflight · open sign-up with private workspaces
-- Anyone can sign up. Each user gets (or is invited into) a workspace; data is only visible to its members.

create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create table if not exists public.workspace_members (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','member')),
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create table if not exists public.workspace_invites (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  email text not null,
  invited_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  primary key (workspace_id, email)
);
alter table public.clients add column if not exists workspace_id uuid references public.workspaces(id) on delete cascade;

create or replace function public.is_member(ws uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from workspace_members where workspace_id = ws and user_id = auth.uid())
$$;
create or replace function public.can_flight(fid uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from flights f join clients c on c.id = f.client_id
                 join workspace_members m on m.workspace_id = c.workspace_id
                 where f.id = fid and m.user_id = auth.uid())
$$;

alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.workspace_invites enable row level security;

do $$ declare t text; begin
  foreach t in array array['clients','flights','checks','replies','approvals'] loop
    execute format('drop policy if exists team_all on public.%I', t);
    execute format('drop policy if exists ws_all on public.%I', t);
  end loop;
end $$;
drop policy if exists ws_read on public.workspaces;
drop policy if exists ws_update on public.workspaces;
drop policy if exists wm_read on public.workspace_members;
drop policy if exists wi_read on public.workspace_invites;

create policy ws_all on public.clients   for all to authenticated using (public.is_member(workspace_id)) with check (public.is_member(workspace_id));
create policy ws_all on public.flights   for all to authenticated
  using (exists (select 1 from clients c where c.id = client_id and public.is_member(c.workspace_id)))
  with check (exists (select 1 from clients c where c.id = client_id and public.is_member(c.workspace_id)));
create policy ws_all on public.checks    for all to authenticated using (public.can_flight(flight_id)) with check (public.can_flight(flight_id));
create policy ws_all on public.approvals for all to authenticated using (public.can_flight(flight_id)) with check (public.can_flight(flight_id));
create policy ws_all on public.replies   for all to authenticated
  using (exists (select 1 from checks k where k.id = check_id and public.can_flight(k.flight_id)))
  with check (exists (select 1 from checks k where k.id = check_id and public.can_flight(k.flight_id)));
create policy ws_read on public.workspaces for select to authenticated using (public.is_member(id));
create policy ws_update on public.workspaces for update to authenticated using (public.is_member(id));
create policy wm_read on public.workspace_members for select to authenticated using (public.is_member(workspace_id));
create policy wi_read on public.workspace_invites for select to authenticated using (public.is_member(workspace_id));

-- Called after sign-in: accept pending invites, create a first workspace if needed, return my workspaces
create or replace function public.ensure_workspace(p_name text) returns json
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); em text := lower(coalesce(auth.jwt() ->> 'email', '')); ws uuid;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  insert into workspace_members (workspace_id, user_id, role)
    select workspace_id, uid, 'member' from workspace_invites where lower(email) = em
    on conflict do nothing;
  delete from workspace_invites where lower(email) = em;
  if not exists (select 1 from workspace_members where user_id = uid) then
    insert into workspaces (name, created_by) values (coalesce(nullif(p_name, ''), 'My workspace'), uid) returning id into ws;
    insert into workspace_members (workspace_id, user_id, role) values (ws, uid, 'owner');
  end if;
  return (select json_agg(json_build_object('id', w.id, 'name', w.name, 'role', m.role) order by w.created_at)
          from workspaces w join workspace_members m on m.workspace_id = w.id where m.user_id = uid);
end $$;

-- Invite by email: adds existing users straight away, otherwise they join when they sign up
create or replace function public.invite_member(p_ws uuid, p_email text) returns text
language plpgsql security definer set search_path = public as $$
declare target uuid;
begin
  if not public.is_member(p_ws) then raise exception 'Not allowed'; end if;
  select id into target from auth.users where lower(email) = lower(trim(p_email));
  if target is not null then
    insert into workspace_members (workspace_id, user_id) values (p_ws, target) on conflict do nothing;
    return 'added';
  end if;
  insert into workspace_invites (workspace_id, email, invited_by) values (p_ws, lower(trim(p_email)), auth.uid()) on conflict do nothing;
  return 'invited';
end $$;

create or replace function public.list_members(p_ws uuid) returns json
language plpgsql security definer set search_path = public stable as $$
begin
  if not public.is_member(p_ws) then raise exception 'Not allowed'; end if;
  return json_build_object(
    'members', (select coalesce(json_agg(json_build_object('email', u.email, 'name', coalesce(u.raw_user_meta_data ->> 'full_name', split_part(u.email, '@', 1)), 'role', m.role) order by m.created_at), '[]'::json)
                from workspace_members m join auth.users u on u.id = m.user_id where m.workspace_id = p_ws),
    'invites', (select coalesce(json_agg(i.email order by i.created_at), '[]'::json) from workspace_invites i where i.workspace_id = p_ws));
end $$;

create or replace function public.rename_workspace(p_ws uuid, p_name text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member(p_ws) then raise exception 'Not allowed'; end if;
  update workspaces set name = p_name where id = p_ws;
end $$;

grant execute on function public.ensure_workspace(text) to authenticated;
grant execute on function public.invite_member(uuid, text) to authenticated;
grant execute on function public.list_members(uuid) to authenticated;
grant execute on function public.rename_workspace(uuid, text) to authenticated;

-- Table privileges (newer Supabase projects don't grant these automatically)
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.clients, public.flights, public.checks, public.replies, public.approvals, public.workspaces, public.workspace_members, public.workspace_invites to authenticated;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
grant execute on all functions in schema public to authenticated;
