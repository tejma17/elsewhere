-- Safe repair for an absent/outdated move RPC, including installations that missed 008.
-- Retains all itinerary data and restores the exact browser argument names.
begin;
alter table public.entries add column if not exists unscheduled_schedule jsonb
  check (unscheduled_schedule is null or (jsonb_typeof(unscheduled_schedule)='object' and pg_column_size(unscheduled_schedule)<=1024));

-- PostgreSQL cannot rename input arguments with CREATE OR REPLACE. Remove
-- only this exact RPC if an older install used different argument names.
do $$ begin
  if exists(select 1 from pg_catalog.pg_proc
    where oid=to_regprocedure('public.ew_move_entry(uuid,uuid,integer,jsonb,uuid[],integer[])')
    and proargnames is distinct from array['p_trip','p_id','p_version','p_data','p_ids','p_versions']::text[]) then
    drop function public.ew_move_entry(uuid,uuid,integer,jsonb,uuid[],integer[]);
  end if;
end $$;
create or replace function public.ew_move_entry(p_trip uuid,p_id uuid,p_version integer,p_data jsonb,p_ids uuid[],p_versions integer[])
returns void language plpgsql security definer set search_path='' as $$
declare d date:=nullif(p_data->>'date','')::date; i integer; backup jsonb;
begin
  perform public.ew_require_member(p_trip);
  perform 1 from public.trips where id=p_trip for update;
  if cardinality(p_ids) is null or cardinality(p_ids) not between 1 and 1000
    or cardinality(p_ids) is distinct from cardinality(p_versions)
    or (select count(distinct v) from unnest(p_ids) v)<>cardinality(p_ids)
    or not p_id=any(p_ids) then raise exception 'Invalid destination order'; end if;
  -- Lock in a stable order; check all destination versions before writing.
  perform 1 from public.entries where trip_id=p_trip and id=any(p_ids) order by id for update;
  if not exists(select 1 from public.entries where id=p_id and trip_id=p_trip and not deleted and version=p_version)
    or exists(select 1 from unnest(p_ids,p_versions) x(id,version)
      left join public.entries e on e.id=x.id and e.trip_id=p_trip and not e.deleted
      where e.id is null or e.version is distinct from x.version or (e.id<>p_id and e.date is distinct from d))
    or (select count(*) from public.entries where trip_id=p_trip and not deleted and (date is not distinct from d or id=p_id))<>cardinality(p_ids)
    then raise exception 'The itinerary changed. Reload before moving this stop.' using errcode='40001'; end if;
  if p_data->'unscheduled_schedule' is not null and p_data->'unscheduled_schedule'<>'null'::jsonb then
    if d is not null then raise exception 'Saved draft dates only apply to Ideas'; end if;
    backup:=jsonb_build_object('date',(p_data->'unscheduled_schedule'->>'date')::date,
      'arrival_date',nullif(p_data->'unscheduled_schedule'->>'arrival_date','')::date,
      'arrival_time',nullif(p_data->'unscheduled_schedule'->>'arrival_time','')::time);
  end if;
  perform public.ew_save_entry(p_trip,p_data,p_id,p_version);
  update public.entries set unscheduled_schedule=backup where id=p_id and trip_id=p_trip;
  for i in 1..cardinality(p_ids) loop
    update public.entries set position=i,version=version+case when id=p_id then 0 else 1 end
      where trip_id=p_trip and id=p_ids[i] and version=p_versions[i]+case when id=p_id then 1 else 0 end;
    if not found then raise exception 'The itinerary changed. Reload before moving this stop.' using errcode='40001'; end if;
  end loop;
end $$;
revoke all on function public.ew_move_entry(uuid,uuid,integer,jsonb,uuid[],integer[]) from public,anon;
grant execute on function public.ew_move_entry(uuid,uuid,integer,jsonb,uuid[],integer[]) to authenticated;

-- Ask the Data API to discover the repaired function after commit.
NOTIFY pgrst, 'reload schema';
commit;
