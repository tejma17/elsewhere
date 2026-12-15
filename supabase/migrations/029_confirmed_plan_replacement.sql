-- Replacement and import are one transaction; a failed draft keeps the old plan.
begin;
create function public.ew_commit_plan_replacement(p_trip uuid,p_rows jsonb,p_transports jsonb default '[]',p_dates jsonb default null,p_checklist jsonb default '[]',p_version integer default null,p_content_version bigint default null)
returns void language plpgsql security definer set search_path='' as $$
declare t public.trips; cleaned jsonb; dates jsonb:=p_dates;
begin
  perform public.ew_require_member(p_trip);
  select * into t from public.trips where id=p_trip for update;
  if t.version is distinct from p_version or t.content_version is distinct from p_content_version then
    raise exception 'This trip changed while you were reviewing. Reopen the AI import and review the latest itinerary before replacing it.' using errcode='40001';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 500 then
    raise exception 'Save between 1 and 500 reviewed stops.';
  end if;
  if jsonb_typeof(p_checklist) is distinct from 'array' then raise exception 'Provide a checklist array.';end if;
  select jsonb_agg(value-'entry_id'-'entry_version' order by ordinal) into cleaned from jsonb_array_elements(p_rows) with ordinality r(value,ordinal);
  if exists(select 1 from public.entries where trip_id=p_trip and not deleted)
    or exists(select 1 from public.transports where trip_id=p_trip and not deleted)
    or exists(select 1 from public.days where trip_id=p_trip and trim(notes)<>'') then
    perform public.ew_reset_trip(p_trip,'itinerary',t.version::text||':'||t.content_version::text);
    if dates is not null and dates<>'null'::jsonb then
      dates:=dates||jsonb_build_object('version',(select version from public.trips where id=p_trip));
    end if;
  end if;
  perform public.ew_commit_plan_v3(p_trip,cleaned,p_transports,dates);
  if jsonb_array_length(p_checklist)>0 then perform public.ew_append_checklist(p_trip,p_checklist);end if;
end $$;
revoke all on function public.ew_commit_plan_replacement(uuid,jsonb,jsonb,jsonb,jsonb,integer,bigint) from public,anon;
grant execute on function public.ew_commit_plan_replacement(uuid,jsonb,jsonb,jsonb,jsonb,integer,bigint) to authenticated;
notify pgrst,'reload schema';
commit;
