-- Send a flight's existing checks to its linked ClickUp task (used after connecting or fixing the token)
create or replace function public.pf_check_text(k public.checks) returns text
language sql stable as $$
  select '🛫 Preflight check #' || k.number || ' from ' || k.author_name
      || case when k.page_path is not null then ' on ' || k.page_path else '' end || E'\n'
      || coalesce(k.body, '')
      || case when k.voice_url is not null then E'\n🎙 Voice note' || coalesce(' (' || (k.voice_seconds/60) || ':' || lpad((k.voice_seconds%60)::text,2,'0') || ')','') || ': ' || k.voice_url else '' end
      || case when k.transcript is not null then E'\nTranscript: “' || k.transcript || '”' else '' end
      || case when k.attachment_url is not null then E'\n📎 ' || k.attachment_url else '' end
      || E'\nhttps://preflight.enchant.digital/flights/' || k.flight_id || '?check=' || k.id
$$;

create or replace function public.pf_clickup_backfill(p_flight uuid) returns int
language plpgsql security definer set search_path = public, extensions as $$
declare k public.checks; n int := 0;
begin
  if not public.can_flight(p_flight) then raise exception 'Not allowed'; end if;
  for k in select * from public.checks where flight_id = p_flight and visibility = 'everyone' order by number loop
    perform public.pf_clickup_comment(p_flight, public.pf_check_text(k)); n := n + 1;
  end loop;
  return n;
end $$;
grant execute on function public.pf_clickup_backfill(uuid) to authenticated;
