-- Commit reviewed stops, place metadata/pins and separate connections atomically.
begin;
create function public.ew_commit_plan_v2(p_trip uuid,p_rows jsonb,p_transports jsonb default '[]'::jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare r jsonb; leg jsonb; place uuid; entry uuid; item public.entries; previous public.places;
  pos integer; idx integer:=0; client text; ref text; place_ids jsonb:='{}'; entry_ids jsonb:='{}';
begin
  perform public.ew_require_member(p_trip);
  perform 1 from public.trips where id=p_trip for update;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 500 then raise exception 'Save between 1 and 500 preview rows at a time'; end if;
  if jsonb_typeof(p_transports) is distinct from 'array' or jsonb_array_length(p_transports)>500 then raise exception 'Use up to 500 transport connections'; end if;
  select coalesce(max(position),0) into pos from public.entries where trip_id=p_trip;
  for r in select value from jsonb_array_elements(p_rows) loop
    idx:=idx+1; client:=coalesce(nullif(r->>'client_id',''),'s'||idx); ref:=coalesce(nullif(r->>'place_ref',''),client);
    if client !~ '^[a-zA-Z0-9_-]{1,60}$' or ref !~ '^[a-zA-Z0-9_-]{1,60}$' or entry_ids ? client then raise exception 'Every preview visit needs a unique id'; end if;
    if jsonb_typeof(r->'tags') is distinct from 'array' or jsonb_array_length(r->'tags')>12
      or exists(select 1 from jsonb_array_elements(r->'tags') t where jsonb_typeof(t)<>'string' or length(t#>>'{}') not between 1 and 60)
      or length(array_to_string(array(select jsonb_array_elements_text(r->'tags')),', '))>300 then raise exception 'Invalid place tags'; end if;
    place:=nullif(place_ids->>ref,'')::uuid;
    if place is null then
      place:=nullif(r->>'place_id','')::uuid;
      if place is null then
        place:=public.ew_save_place(p_trip,jsonb_build_object('title',r->>'title','category',r->>'category','tags',r->'tags','lat',r->'lat','lng',r->'lng'));
      else
        select * into previous from public.places where id=place and trip_id=p_trip and not deleted for update;
        if not found then raise exception 'A saved place is no longer available'; end if;
        if r ? 'place_version' then
          if previous.version is distinct from (r->>'place_version')::integer then raise exception 'A saved place changed. Refresh the preview.' using errcode='40001'; end if;
          if to_jsonb(previous.tags) is distinct from r->'tags' or previous.lat is distinct from nullif(r->>'lat','')::double precision or previous.lng is distinct from nullif(r->>'lng','')::double precision then
            perform public.ew_save_place(p_trip,to_jsonb(previous)||jsonb_build_object('tags',r->'tags','lat',r->'lat','lng',r->'lng'),place,previous.version);
          end if;
        end if;
      end if;
      place_ids:=place_ids||jsonb_build_object(ref,place);
    end if;
    select * into item from public.entries e where trip_id=p_trip and place_id=place and date is null and not deleted
      and not exists(select 1 from jsonb_each_text(entry_ids) v where v.value=e.id::text)
      order by position,id limit 1 for update;
    if r->>'entry_id' is not null and (item.id is distinct from (r->>'entry_id')::uuid or item.version is distinct from (r->>'entry_version')::integer) then
      raise exception 'An unscheduled activity changed. Refresh the preview.' using errcode='40001';
    end if;
    pos:=pos+1;
    entry:=public.ew_save_entry(p_trip,r||jsonb_build_object('place_id',place,'position',pos,'visited',coalesce(item.visited,false)),item.id,item.version);
    entry_ids:=entry_ids||jsonb_build_object(client,entry);
  end loop;
  for leg in select value from jsonb_array_elements(p_transports) loop
    if not entry_ids ? (leg->>'from') or not entry_ids ? (leg->>'to') or leg->>'from'=leg->>'to' then raise exception 'Each connection must reference two different imported visits'; end if;
    perform public.ew_save_transport(p_trip,leg||jsonb_build_object('from_entry_id',entry_ids->>(leg->>'from'),'to_entry_id',entry_ids->>(leg->>'to')));
  end loop;
end $$;
revoke all on function public.ew_commit_plan_v2(uuid,jsonb,jsonb) from public,anon;
grant execute on function public.ew_commit_plan_v2(uuid,jsonb,jsonb) to authenticated;
-- Older clients keep using their existing signature without dropping new fields.
create or replace function public.ew_commit_plan(p_trip uuid,p_rows jsonb) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform public.ew_commit_plan_v2(p_trip,(select jsonb_agg(value||jsonb_build_object('tags',coalesce(value->'tags','[]'::jsonb))) from jsonb_array_elements(p_rows)),'[]'::jsonb);
end $$;
commit;
