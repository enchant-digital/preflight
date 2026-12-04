-- 007 · Client folder links + per-person access
-- Owners choose what each teammate sees: every client, or only chosen clients / flights.
-- Clients (guests) get one link per client folder that lists all of that client's flights.

-- ───────── Client folder share link ─────────
alter table public.clients add column if not exists share_slug text;
update public.clients set share_slug = encode(gen_random_bytes(6), 'hex') where share_slug is null;
alter table public.clients alter column share_slug set default encode(gen_random_bytes(6), 'hex');
alter table public.clients alter column share_slug set not null;
create unique index if not exists clients_share_slug on public.clients (share_slug);

-- ───────── Access model ─────────
alter table public.workspace_members add column if not exists access text not null default 'all';
alter table public.workspace_invites add column if not exists access text not null default 'all';
alter table public.workspace_invites add column if not exists role text not null default 'member';
alter table public.workspace_invites add column if not exists client_ids uuid[] not null default '{}';
alter table public.workspace_invites add column if not exists flight_ids uuid[] not null default '{}';

create table if not exists public.member_access (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  client_id uuid references public.clients(id) on delete cascade,
  flight_id uuid references public.flights(id) on delete cascade,
  check ((client_id is null) <> (flight_id is null))
);
create unique index if not exists member_access_u on public.member_access (user_id, coalesce(client_id, flight_id));
alter table public.member_access enable row level security;
drop policy if exists ma_read on public.member_access;
create policy ma_read on public.member_access for select to authenticated using (public.is_member(workspace_id));
grant select on public.member_access to authenticated;

-- Enchant staff (@enchant.digital) are admins: they see everything and manage people
create or replace function public.pf_is_staff() returns boolean
language sql stable as $$ select coalesce(auth.jwt() ->> 'email', '') ilike '%@enchant.digital' $$;
create or replace function public.is_owner(ws uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from workspace_members where workspace_id = ws and user_id = auth.uid() and (role = 'owner' or public.pf_is_staff()))
$$;
-- Sees every client in the workspace
create or replace function public.has_full(ws uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from workspace_members where workspace_id = ws and user_id = auth.uid() and (access = 'all' or role = 'owner' or public.pf_is_staff()))
$$;
-- Can see the client folder (full access, the whole client, or at least one of its flights)
create or replace function public.can_client(cid uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from clients c join workspace_members m on m.workspace_id = c.workspace_id and m.user_id = auth.uid()
    where c.id = cid and (m.access = 'all' or m.role = 'owner' or public.pf_is_staff() or exists (
      select 1 from member_access a where a.user_id = m.user_id and a.workspace_id = c.workspace_id
        and (a.client_id = c.id or a.flight_id in (select f.id from flights f where f.client_id = c.id)))))
$$;
-- Can add / move flights into the client (full access or the whole client)
create or replace function public.can_edit_client(cid uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from clients c join workspace_members m on m.workspace_id = c.workspace_id and m.user_id = auth.uid()
    where c.id = cid and (m.access = 'all' or m.role = 'owner' or public.pf_is_staff() or exists (
      select 1 from member_access a where a.user_id = m.user_id and a.client_id = c.id)))
$$;
-- Can open the flight (full access, its client, or the flight itself). Used by checks, replies, approvals, batches.
create or replace function public.can_flight(fid uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from flights f join clients c on c.id = f.client_id
    join workspace_members m on m.workspace_id = c.workspace_id and m.user_id = auth.uid()
    where f.id = fid and (m.access = 'all' or m.role = 'owner' or public.pf_is_staff() or exists (
      select 1 from member_access a where a.user_id = m.user_id and (a.client_id = c.id or a.flight_id = f.id))))
$$;

drop policy if exists ws_all on public.clients;
drop policy if exists cl_read on public.clients;
drop policy if exists cl_insert on public.clients;
drop policy if exists cl_update on public.clients;
drop policy if exists cl_delete on public.clients;
create policy cl_read   on public.clients for select to authenticated using (public.can_client(id));
create policy cl_insert on public.clients for insert to authenticated with check (public.has_full(workspace_id));
create policy cl_update on public.clients for update to authenticated using (public.can_edit_client(id)) with check (public.can_edit_client(id));
create policy cl_delete on public.clients for delete to authenticated using (public.has_full(workspace_id));

drop policy if exists ws_all on public.flights;
drop policy if exists fl_read on public.flights;
drop policy if exists fl_insert on public.flights;
drop policy if exists fl_update on public.flights;
drop policy if exists fl_delete on public.flights;
create policy fl_read   on public.flights for select to authenticated using (public.can_flight(id));
create policy fl_insert on public.flights for insert to authenticated with check (public.can_edit_client(client_id));
create policy fl_update on public.flights for update to authenticated using (public.can_flight(id)) with check (public.can_client(client_id));
create policy fl_delete on public.flights for delete to authenticated using (public.can_edit_client(client_id));

-- ───────── People: list / invite / change access / remove (owners only) ─────────
create or replace function public.list_members(p_ws uuid) returns json
language plpgsql security definer set search_path = public stable as $$
begin
  if not public.is_member(p_ws) then raise exception 'Not allowed'; end if;
  return json_build_object(
    'me', auth.uid(),
    'is_owner', public.is_owner(p_ws),
    'members', (select coalesce(json_agg(json_build_object(
        'user_id', m.user_id, 'email', u.email,
        'name', coalesce(u.raw_user_meta_data ->> 'full_name', split_part(u.email, '@', 1)),
        'role', m.role, 'access', case when m.role = 'owner' then 'all' else m.access end, 'staff', u.email ilike '%@enchant.digital',
        'client_ids', coalesce((select array_agg(a.client_id) from member_access a where a.workspace_id = p_ws and a.user_id = m.user_id and a.client_id is not null), '{}'),
        'flight_ids', coalesce((select array_agg(a.flight_id) from member_access a where a.workspace_id = p_ws and a.user_id = m.user_id and a.flight_id is not null), '{}')
      ) order by m.created_at), '[]'::json)
      from workspace_members m join auth.users u on u.id = m.user_id where m.workspace_id = p_ws),
    'invites', (select coalesce(json_agg(json_build_object('email', i.email, 'role', i.role, 'access', i.access,
        'client_ids', i.client_ids, 'flight_ids', i.flight_ids) order by i.created_at), '[]'::json)
      from workspace_invites i where i.workspace_id = p_ws));
end $$;

create or replace function public.pf_grant(p_ws uuid, p_user uuid, p_access text, p_clients uuid[], p_flights uuid[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  update workspace_members set access = case when p_access = 'some' then 'some' else 'all' end where workspace_id = p_ws and user_id = p_user;
  delete from member_access where workspace_id = p_ws and user_id = p_user;
  if p_access = 'some' then
    insert into member_access (workspace_id, user_id, client_id)
      select p_ws, p_user, c.id from clients c where c.id = any(coalesce(p_clients, '{}')) and c.workspace_id = p_ws on conflict do nothing;
    insert into member_access (workspace_id, user_id, flight_id)
      select p_ws, p_user, f.id from flights f join clients c on c.id = f.client_id
      where f.id = any(coalesce(p_flights, '{}')) and c.workspace_id = p_ws
        and not (f.client_id = any(coalesce(p_clients, '{}'))) on conflict do nothing;
  end if;
end $$;
revoke all on function public.pf_grant(uuid, uuid, text, uuid[], uuid[]) from public, anon, authenticated;

drop function if exists public.invite_member(uuid, text);
create or replace function public.invite_member(p_ws uuid, p_email text, p_role text default 'member', p_access text default 'all',
  p_clients uuid[] default '{}', p_flights uuid[] default '{}') returns text
language plpgsql security definer set search_path = public as $$
declare target uuid; em text := lower(trim(p_email)); r text := case when p_role = 'owner' then 'owner' else 'member' end;
begin
  if not public.is_owner(p_ws) then raise exception 'Only workspace owners can invite people.'; end if;
  select id into target from auth.users where lower(email) = em;
  if target is not null then
    insert into workspace_members (workspace_id, user_id, role) values (p_ws, target, r)
      on conflict (workspace_id, user_id) do update set role = excluded.role;
    perform public.pf_grant(p_ws, target, p_access, p_clients, p_flights);
    return 'added';
  end if;
  insert into workspace_invites (workspace_id, email, invited_by, role, access, client_ids, flight_ids)
    values (p_ws, em, auth.uid(), r, case when p_access = 'some' then 'some' else 'all' end, coalesce(p_clients, '{}'), coalesce(p_flights, '{}'))
    on conflict (workspace_id, email) do update set role = excluded.role, access = excluded.access, client_ids = excluded.client_ids, flight_ids = excluded.flight_ids;
  return 'invited';
end $$;

create or replace function public.set_member_access(p_ws uuid, p_user uuid, p_role text, p_access text, p_clients uuid[], p_flights uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare r text := case when p_role = 'owner' then 'owner' else 'member' end;
begin
  if not public.is_owner(p_ws) then raise exception 'Only workspace owners can change access.'; end if;
  if r = 'member' and (select count(*) from workspace_members where workspace_id = p_ws and role = 'owner' and user_id <> p_user) = 0 then
    raise exception 'The workspace needs at least one owner.';
  end if;
  update workspace_members set role = r where workspace_id = p_ws and user_id = p_user;
  perform public.pf_grant(p_ws, p_user, case when r = 'owner' then 'all' else p_access end, p_clients, p_flights);
end $$;

create or replace function public.update_invite(p_ws uuid, p_email text, p_role text, p_access text, p_clients uuid[], p_flights uuid[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner(p_ws) then raise exception 'Only workspace owners can change access.'; end if;
  update workspace_invites set role = case when p_role = 'owner' then 'owner' else 'member' end,
    access = case when p_access = 'some' then 'some' else 'all' end, client_ids = coalesce(p_clients, '{}'), flight_ids = coalesce(p_flights, '{}')
    where workspace_id = p_ws and email = lower(trim(p_email));
end $$;

create or replace function public.remove_member(p_ws uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner(p_ws) then raise exception 'Only workspace owners can remove people.'; end if;
  if (select count(*) from workspace_members where workspace_id = p_ws and role = 'owner' and user_id <> p_user) = 0 then
    raise exception 'The workspace needs at least one owner.';
  end if;
  delete from member_access where workspace_id = p_ws and user_id = p_user;
  delete from workspace_members where workspace_id = p_ws and user_id = p_user;
end $$;

create or replace function public.revoke_invite(p_ws uuid, p_email text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner(p_ws) then raise exception 'Only workspace owners can cancel invites.'; end if;
  delete from workspace_invites where workspace_id = p_ws and email = lower(trim(p_email));
end $$;

-- Per-folder: let one person (member user_id or invite email) see / not see a client folder
create or replace function public.folder_people(p_client uuid) returns json
language plpgsql security definer set search_path = public stable as $$
declare ws uuid;
begin
  select workspace_id into ws from clients where id = p_client;
  if not public.is_owner(ws) then raise exception 'Only Enchant admins can manage folder access.'; end if;
  return json_build_object(
    'members', (select coalesce(json_agg(json_build_object('key', m.user_id, 'email', u.email,
        'name', coalesce(u.raw_user_meta_data ->> 'full_name', split_part(u.email, '@', 1)),
        'staff', u.email ilike '%@enchant.digital' or m.role = 'owner', 'all', m.access = 'all',
        'on', exists (select 1 from member_access a where a.user_id = m.user_id and a.client_id = p_client),
        'some_flights', (select count(*) from member_access a join flights f on f.id = a.flight_id where a.user_id = m.user_id and f.client_id = p_client)
      ) order by u.email), '[]'::json) from workspace_members m join auth.users u on u.id = m.user_id where m.workspace_id = ws),
    'invites', (select coalesce(json_agg(json_build_object('key', i.email, 'email', i.email, 'name', i.email,
        'staff', i.email ilike '%@enchant.digital' or i.role = 'owner', 'all', i.access = 'all', 'on', p_client = any(i.client_ids), 'some_flights', 0)
      order by i.email), '[]'::json) from workspace_invites i where i.workspace_id = ws));
end $$;

create or replace function public.set_folder_access(p_client uuid, p_key text, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare ws uuid; uid uuid;
begin
  select workspace_id into ws from clients where id = p_client;
  if not public.is_owner(ws) then raise exception 'Only Enchant admins can manage folder access.'; end if;
  if p_key ~ '^[0-9a-f-]{36}$' then
    uid := p_key::uuid;
    if p_on then
      insert into member_access (workspace_id, user_id, client_id) values (ws, uid, p_client) on conflict do nothing;
    else
      delete from member_access where workspace_id = ws and user_id = uid and client_id = p_client;
    end if;
  else
    update workspace_invites set client_ids = case when p_on then array(select distinct unnest(client_ids || p_client)) else array_remove(client_ids, p_client) end,
      access = 'some'
      where workspace_id = ws and email = lower(trim(p_key)) and access = 'some';
  end if;
end $$;

-- Per-folder invite: give one email access to this folder, keeping anything they already have
create or replace function public.add_to_folder(p_client uuid, p_email text) returns text
language plpgsql security definer set search_path = public as $$
declare ws uuid; uid uuid; em text := lower(trim(p_email));
begin
  select workspace_id into ws from clients where id = p_client;
  if not public.is_owner(ws) then raise exception 'Only Enchant admins can manage folder access.'; end if;
  select id into uid from auth.users where lower(email) = em;
  if uid is not null then
    insert into workspace_members (workspace_id, user_id, role, access) values (ws, uid, 'member', 'some') on conflict do nothing;
    insert into member_access (workspace_id, user_id, client_id) values (ws, uid, p_client) on conflict do nothing;
    return 'added';
  end if;
  insert into workspace_invites (workspace_id, email, invited_by, role, access, client_ids)
    values (ws, em, auth.uid(), 'member', 'some', array[p_client])
    on conflict (workspace_id, email) do update set client_ids = array(select distinct unnest(workspace_invites.client_ids || p_client));
  return 'invited';
end $$;

-- Accept invites with their access, create a first workspace if needed
create or replace function public.ensure_workspace(p_name text) returns json
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); em text := lower(coalesce(auth.jwt() ->> 'email', '')); ws uuid; i record;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  for i in select * from workspace_invites where lower(email) = em loop
    insert into workspace_members (workspace_id, user_id, role) values (i.workspace_id, uid, i.role) on conflict do nothing;
    perform public.pf_grant(i.workspace_id, uid, i.access, i.client_ids, i.flight_ids);
  end loop;
  delete from workspace_invites where lower(email) = em;
  if not exists (select 1 from workspace_members where user_id = uid) then
    insert into workspaces (name, created_by) values (coalesce(nullif(p_name, ''), 'My workspace'), uid) returning id into ws;
    insert into workspace_members (workspace_id, user_id, role) values (ws, uid, 'owner');
  end if;
  return (select json_agg(json_build_object('id', w.id, 'name', w.name, 'role', m.role,
            'access', case when m.role = 'owner' then 'all' else m.access end) order by w.created_at)
          from workspaces w join workspace_members m on m.workspace_id = w.id where m.user_id = uid);
end $$;

-- ───────── Guest: client folder ─────────
create or replace function public.guest_get_client(p_slug text) returns json
language sql security definer set search_path = public stable as $$
  select json_build_object('client', json_build_object('name', c.name, 'website', c.website),
    'flights', coalesce((select json_agg(json_build_object('title', f.title, 'slug', f.share_slug, 'status', f.status, 'kind', f.kind,
        'url', f.url, 'file_url', f.file_url, 'deadline', f.deadline, 'updated_at', f.updated_at, 'paused', f.guests_paused,
        'checks', (select count(*) from checks k where k.flight_id = f.id and k.visibility = 'everyone'))
      order by (f.status = 'cleared'), f.updated_at desc) from flights f where f.client_id = c.id), '[]'::json))
  from clients c where c.share_slug = p_slug
$$;

create or replace function public.reset_client_link(p_client uuid) returns text
language plpgsql security definer set search_path = public as $$
declare s text := encode(gen_random_bytes(6), 'hex');
begin
  if not public.can_edit_client(p_client) then raise exception 'Not allowed'; end if;
  update clients set share_slug = s where id = p_client;
  return s;
end $$;

grant execute on function public.guest_get_client(text) to anon, authenticated;
grant execute on function public.list_members(uuid) to authenticated;
grant execute on function public.invite_member(uuid, text, text, text, uuid[], uuid[]) to authenticated;
grant execute on function public.set_member_access(uuid, uuid, text, text, uuid[], uuid[]) to authenticated;
grant execute on function public.update_invite(uuid, text, text, text, uuid[], uuid[]) to authenticated;
grant execute on function public.remove_member(uuid, uuid) to authenticated;
grant execute on function public.revoke_invite(uuid, text) to authenticated;
grant execute on function public.reset_client_link(uuid) to authenticated;
grant execute on function public.ensure_workspace(text) to authenticated;
grant execute on function public.folder_people(uuid) to authenticated;
grant execute on function public.add_to_folder(uuid, text) to authenticated;
grant execute on function public.set_folder_access(uuid, text, boolean) to authenticated;
