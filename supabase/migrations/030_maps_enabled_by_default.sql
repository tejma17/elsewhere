begin;
alter table public.trips alter column maps_enabled set default true;
-- Turn on the route view for existing trips as well as newly created ones.
update public.trips set maps_enabled=true,version=version+1 where not maps_enabled;

-- Keep the existing creation flow while defaulting omitted/null map settings on.
alter function public.ew_create_trip(jsonb) rename to ew_create_trip_before_map_defaults;
revoke all on function public.ew_create_trip_before_map_defaults(jsonb) from public,anon,authenticated;
create function public.ew_create_trip(p_data jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
begin
  return public.ew_create_trip_before_map_defaults(p_data||jsonb_build_object('maps_enabled',coalesce((p_data->>'maps_enabled')::boolean,true)));
end $$;
revoke all on function public.ew_create_trip(jsonb) from public,anon;
grant execute on function public.ew_create_trip(jsonb) to authenticated;

-- AI imports enable maps before saving, inside the same guarded transaction.
create or replace function public.ew_commit_plan_replacement(p_trip uuid,p_rows jsonb,p_transports jsonb default '[]',p_dates jsonb default null,p_checklist jsonb default '[]',p_version integer default null,p_content_version bigint default null)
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
  if not t.maps_enabled then
    update public.trips set maps_enabled=true,version=version+1 where id=p_trip;
    select * into t from public.trips where id=p_trip;
  end if;
  if exists(select 1 from public.entries where trip_id=p_trip and not deleted)
    or exists(select 1 from public.transports where trip_id=p_trip and not deleted)
    or exists(select 1 from public.days where trip_id=p_trip and trim(notes)<>'') then
    perform public.ew_reset_trip(p_trip,'itinerary',t.version::text||':'||t.content_version::text);
  end if;
  if dates is not null and dates<>'null'::jsonb then
    dates:=dates||jsonb_build_object('version',(select version from public.trips where id=p_trip));
  end if;
  perform public.ew_commit_plan_v3(p_trip,cleaned,p_transports,dates);
  if jsonb_array_length(p_checklist)>0 then perform public.ew_append_checklist(p_trip,p_checklist);end if;
end $$;
notify pgrst,'reload schema';
commit;
