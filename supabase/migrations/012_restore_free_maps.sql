begin;

-- Restore the free Geoapify/manual-pin writer. Safe with migrations 001–010,
-- and with the retired Google migration 011. No records/columns are dropped.
create or replace function public.ew_save_place(p_trip uuid,p_data jsonb,p_id uuid default null,p_version integer default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare i uuid:=coalesce(p_id,gen_random_uuid()); enabled boolean; previous public.places;
begin
  perform public.ew_require_member(p_trip);
  select maps_enabled into enabled from public.trips where id=p_trip for share;
  if p_id is not null then select * into previous from public.places where id=p_id and trip_id=p_trip; end if;
  if p_id is null then insert into public.places(id,trip_id,title) values(i,p_trip,trim(p_data->>'title')); end if;
  update public.places set title=trim(p_data->>'title'),category=p_data->>'category',
    address='',
    lat=case when enabled then nullif(p_data->>'lat','')::double precision else previous.lat end,
    lng=case when enabled then nullif(p_data->>'lng','')::double precision else previous.lng end,
    notes=coalesce(p_data->>'notes',''),link='',tags=array(select jsonb_array_elements_text(coalesce(p_data->'tags','[]'))),
    version=case when p_id is null then version else version+1 end
    where id=i and trip_id=p_trip and (p_id is null or version=p_version);
  if not found then raise exception 'This place changed. Reload and review your edit.' using errcode='40001'; end if;
  return i;
end $$;

-- A replaced Google pin becomes an ordinary free-map pin. Keeping the optional
-- historical identifier on untouched records preserves prior data.
create function public.ew_free_map_pin() returns trigger
language plpgsql set search_path='' as $$
begin
  if new.lat is not null and new.lng is not null then new.google_place_id:=null; end if;
  return new;
end $$;
revoke all on function public.ew_free_map_pin() from public,anon,authenticated;
do $$
begin
  if exists(select 1 from information_schema.columns where table_schema='public' and table_name='places' and column_name='google_place_id') then
    execute 'create trigger ew_free_map_pin before insert or update on public.places for each row execute function public.ew_free_map_pin()';
  end if;
  if to_regclass('elsewhere_private.google_maps_settings') is not null then
    execute 'update elsewhere_private.google_maps_settings set enabled=false where singleton';
  end if;
end $$;
commit;
