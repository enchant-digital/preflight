-- Guests can edit / delete their own checks and replies (matched by the name they review under)
create or replace function public.guest_edit_check(p_slug text, p_id uuid, p_name text, p_body text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update checks k set body = p_body from flights f
  where k.id = p_id and f.id = k.flight_id and f.share_slug = p_slug and k.author_name = p_name;
  if not found then raise exception 'You can only edit your own checks'; end if;
end $$;

create or replace function public.guest_delete_check(p_slug text, p_id uuid, p_name text) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from checks k using flights f
  where k.id = p_id and f.id = k.flight_id and f.share_slug = p_slug and k.author_name = p_name;
  if not found then raise exception 'You can only delete your own checks'; end if;
end $$;

create or replace function public.guest_edit_reply(p_slug text, p_id uuid, p_name text, p_body text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update replies r set body = p_body from checks k, flights f
  where r.id = p_id and k.id = r.check_id and f.id = k.flight_id and f.share_slug = p_slug and r.author_name = p_name;
  if not found then raise exception 'You can only edit your own replies'; end if;
end $$;

create or replace function public.guest_delete_reply(p_slug text, p_id uuid, p_name text) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from replies r using checks k, flights f
  where r.id = p_id and k.id = r.check_id and f.id = k.flight_id and f.share_slug = p_slug and r.author_name = p_name;
  if not found then raise exception 'You can only delete your own replies'; end if;
end $$;

grant execute on function public.guest_edit_check(text, uuid, text, text) to anon, authenticated;
grant execute on function public.guest_delete_check(text, uuid, text) to anon, authenticated;
grant execute on function public.guest_edit_reply(text, uuid, text, text) to anon, authenticated;
grant execute on function public.guest_delete_reply(text, uuid, text) to anon, authenticated;
