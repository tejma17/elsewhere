-- Private checklist items remain owned by their creator. Existing tasks stay shared.
-- Covers direct reads/Realtime RLS, snapshots/MCP, writes, ordering, reset and reminders.
begin;
set local lock_timeout='2s';
set local statement_timeout='20s';
alter table public.checklist_items add column private boolean not null default false;
drop policy ew_checklist_read on public.checklist_items;
create policy ew_checklist_read on public.checklist_items for select to authenticated
 using(public.ew_is_member(trip_id) and (not private or created_by=(select auth.uid())));
create or replace function public.ew_prepare_checklist() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' and row(new.created_by,new.trip_id) is distinct from row(old.created_by,old.trip_id) then raise exception 'Checklist ownership cannot be changed.' using errcode='42501';end if;
  perform public.ew_check_timezone(new.timezone);
  new.due_at:=case when new.due_date is not null and new.due_time is not null then (new.due_date+new.due_time) at time zone new.timezone end;
  if new.due_at is not null and (new.due_at at time zone new.timezone) is distinct from new.due_date+new.due_time then
    raise exception 'That local time does not exist because the clocks change. Choose another time.';
  end if;
  new.remind_at:=case when new.remind_before_minutes is not null then new.due_at-make_interval(mins=>new.remind_before_minutes) end;
  if tg_op='UPDATE' then
    if row(new.due_at,new.remind_before_minutes,new.completed,new.deleted,new.private) is distinct from row(old.due_at,old.remind_before_minutes,old.completed,old.deleted,old.private) then new.reminder_revision:=gen_random_uuid(); end if;
    new.updated_at:=clock_timestamp(); new.updated_by:=coalesce(auth.uid(),old.updated_by);
  end if;
  return new;
end $$;

create or replace function elsewhere_private.ew_trip_write_roles() returns trigger language plpgsql security definer set search_path='' as $$
declare previous jsonb; nextrow jsonb; t uuid;
begin
  if tg_op<>'INSERT' then previous:=to_jsonb(old);end if;
  if tg_op<>'DELETE' then nextrow:=to_jsonb(new);end if;
  t:=(coalesce(nextrow,previous)->>'trip_id')::uuid;
  perform 1 from public.trips where id=t for update;
  perform public.ew_require_member(t);
  if tg_table_name='checklist_items' and (coalesce((nextrow->>'private')::boolean,false) or coalesce((previous->>'private')::boolean,false)) then
    if (coalesce(previous,nextrow)->>'created_by')::uuid is distinct from auth.uid() then raise exception 'This checklist item is no longer available.' using errcode='42501'; end if;
    if tg_op='DELETE' then return old;end if;return new;
  end if;
  if tg_op='DELETE' or (tg_op='INSERT' and coalesce((nextrow->>'deleted')::boolean,false))
    or (tg_op='UPDATE' and nextrow->'deleted' is distinct from previous->'deleted') then perform public.ew_require_admin(t);end if;
  if tg_op='DELETE' then return old;end if;
  return new;
end $$;

create or replace function public.ew_save_checklist(p_trip uuid,p_data jsonb,p_id uuid default null,p_version integer default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare old public.checklist_items; item_id uuid; pos integer; zone text;
begin
  perform public.ew_require_member(p_trip);
  perform 1 from public.trips where id=p_trip for update;
  perform public.ew_require_member(p_trip);
  if jsonb_typeof(p_data) is distinct from 'object' then raise exception 'Provide a checklist item.'; end if;
  select timezone into zone from public.trips where id=p_trip;
  if p_id is not null then
    select * into old from public.checklist_items where id=p_id and trip_id=p_trip and (not private or created_by=auth.uid()) for update;
    if not found then raise exception 'This checklist item is no longer available.' using errcode='42501'; end if;
    if p_version is distinct from old.version then raise exception 'This checklist item changed. Reload it before saving.' using errcode='PT409'; end if;
    p_data:=to_jsonb(old)||p_data;
  else
    if (select count(*) from public.checklist_items where trip_id=p_trip and not deleted and (not private or created_by=auth.uid()))>=500 then raise exception 'Keep up to 500 checklist items in a trip.'; end if;
    select coalesce(max(position),-1)+1 into pos from public.checklist_items where trip_id=p_trip;
  end if;
  if p_data ? 'private' and jsonb_typeof(p_data->'private') is distinct from 'boolean' then raise exception 'Choose who can see this checklist item.'; end if;
  if length(trim(coalesce(p_data->>'title',''))) not between 1 and 200 or length(coalesce(p_data->>'notes',''))>2000 then raise exception 'Give the item a name under 200 characters and notes under 2,000.'; end if;
  if coalesce(p_data->>'priority','normal') not in ('high','normal','low') then raise exception 'Choose High, Normal or Low priority.'; end if;
  if nullif(p_data->>'due_date','') is not null and p_data->>'due_date' !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Choose a valid checklist date.'; end if;
  if nullif(p_data->>'due_time','') is not null and p_data->>'due_time' !~ '^([01]\d|2[0-3]):[0-5]\d(:00)?$' then raise exception 'Choose a valid checklist time.'; end if;
  if p_id is null then
    insert into public.checklist_items(trip_id,title,notes,priority,position,completed,due_date,due_time,timezone,remind_before_minutes,created_by,updated_by,private)
      values(p_trip,trim(p_data->>'title'),coalesce(p_data->>'notes',''),coalesce(p_data->>'priority','normal'),pos,coalesce((p_data->>'completed')::boolean,false),
        nullif(p_data->>'due_date','')::date,nullif(p_data->>'due_time','')::time,coalesce(nullif(p_data->>'timezone',''),zone),nullif(p_data->>'remind_before_minutes','')::integer,auth.uid(),auth.uid(),coalesce((p_data->>'private')::boolean,false)) returning id into item_id;
  else
    update public.checklist_items set title=trim(p_data->>'title'),notes=coalesce(p_data->>'notes',''),priority=p_data->>'priority',completed=(p_data->>'completed')::boolean,
      private=coalesce((p_data->>'private')::boolean,false),deleted=(p_data->>'deleted')::boolean,due_date=nullif(p_data->>'due_date','')::date,due_time=nullif(p_data->>'due_time','')::time,timezone=coalesce(nullif(p_data->>'timezone',''),zone),
      remind_before_minutes=nullif(p_data->>'remind_before_minutes','')::integer,version=version+1 where id=p_id returning id into item_id;
  end if;
  return item_id;
end $$;

create or replace function public.ew_reorder_checklist(p_trip uuid,p_ids uuid[],p_versions integer[])
returns void language plpgsql security definer set search_path='' as $$
declare i integer; item public.checklist_items;
begin
  perform public.ew_require_member(p_trip);
  perform 1 from public.trips where id=p_trip for update;
  perform public.ew_require_member(p_trip);
  if coalesce(cardinality(p_ids),0)=0 or cardinality(p_ids)<>cardinality(p_versions)
    or cardinality(p_ids)<>(select count(*) from public.checklist_items where trip_id=p_trip and not deleted and (not private or created_by=auth.uid()))
    or cardinality(p_ids)<>(select count(distinct value) from unnest(p_ids) value) then raise exception 'This checklist changed. Reload it before reordering.' using errcode='PT409'; end if;
  for i in 1..cardinality(p_ids) loop
    select * into item from public.checklist_items where id=p_ids[i] and trip_id=p_trip and not deleted and (not private or created_by=auth.uid()) for update;
    if not found or item.version is distinct from p_versions[i] then raise exception 'This checklist changed. Reload it before reordering.' using errcode='PT409'; end if;
    update public.checklist_items set position=i-1,version=version+1 where id=item.id;
  end loop;
end $$;

create or replace function public.ew_preview_trip_reset_before_roles(p_trip uuid,p_scope text) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  result:=public.ew_preview_trip_reset_before_checklist(p_trip,p_scope);
  return jsonb_set(result,'{counts}',(result->'counts')||jsonb_build_object('checklist',(select count(*) from public.checklist_items where trip_id=p_trip and not deleted and (not private or created_by=auth.uid()))));
end $$;

create or replace function public.ew_reset_trip_before_roles(p_trip uuid,p_scope text,p_token text) returns void language plpgsql security definer set search_path='' as $$
begin
  perform public.ew_reset_trip_before_checklist(p_trip,p_scope,p_token);
  if p_scope='all' then update public.checklist_items set deleted=true,version=version+1 where trip_id=p_trip and not deleted and (not private or created_by=auth.uid()); end if;
end $$;

create or replace function public.ew_claim_checklist_reminders() returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  insert into elsewhere_private.checklist_deliveries(item_id,revision,device_id)
    select c.id,c.reminder_revision,d.id from public.checklist_items c
    join public.trips trip on trip.id=c.trip_id and trip.deleted_at is null and not trip.archived
    join elsewhere_private.checklist_push_trips t on t.trip_id=c.trip_id and c.remind_at>=t.enabled_at
    join elsewhere_private.checklist_push_devices d on d.id=t.device_id
    join public.participants p on p.trip_id=c.trip_id and p.user_id=d.user_id and p.active
    where (not c.private or c.created_by=d.user_id) and not c.deleted and not c.completed and c.remind_at<=now() and c.remind_at>now()-interval '24 hours'
      and not exists(select 1 from elsewhere_private.checklist_deliveries old where old.item_id=c.id and old.revision=c.reminder_revision and old.device_id=d.id)
    order by c.remind_at,c.id,d.id limit 100 on conflict do nothing;
  with ready as (
    select delivery.id from elsewhere_private.checklist_deliveries delivery
    join public.checklist_items c on c.id=delivery.item_id and c.reminder_revision=delivery.revision and not c.deleted and not c.completed
    join public.trips trip on trip.id=c.trip_id and trip.deleted_at is null and not trip.archived
    join elsewhere_private.checklist_push_devices d on d.id=delivery.device_id
    join elsewhere_private.checklist_push_trips t on t.device_id=d.id and t.trip_id=c.trip_id
    join public.participants p on p.trip_id=c.trip_id and p.user_id=d.user_id and p.active
    where (not c.private or c.created_by=d.user_id) and delivery.delivered_at is null and delivery.attempts<5 and delivery.retry_at<=now()
      and c.remind_at<=now() and c.remind_at>now()-interval '24 hours'
    order by c.remind_at,delivery.id for update of delivery skip locked limit 100
  ), claimed as (
    update elsewhere_private.checklist_deliveries set attempts=attempts+1,retry_at=now()+interval '5 minutes' where id in (select id from ready) returning *
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',j.id,'item_id',c.id,'revision',c.reminder_revision,'trip_id',c.trip_id,'trip_name',trip.name,'title',c.title,
    'subscription',jsonb_build_object('endpoint',d.endpoint,'keys',jsonb_build_object('p256dh',d.p256dh,'auth',d.auth)))),'[]') into result
    from claimed j join public.checklist_items c on c.id=j.item_id join public.trips trip on trip.id=c.trip_id join elsewhere_private.checklist_push_devices d on d.id=j.device_id;
  -- Retain a short audit window, not an ever-growing delivery log.
  delete from elsewhere_private.checklist_deliveries where retry_at<now()-interval '30 days';
  return result;
end $$;
alter function public.ew_snapshot(uuid) rename to ew_snapshot_before_private_checklist;
revoke all on function public.ew_snapshot_before_private_checklist(uuid) from public,anon,authenticated;
create function public.ew_snapshot(p_trip uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 result:=public.ew_snapshot_before_private_checklist(p_trip);
 return result||jsonb_build_object('checklist',coalesce((select jsonb_agg(c order by c.position,c.id) from public.checklist_items c
   where c.trip_id=p_trip and not c.deleted and (not c.private or c.created_by=auth.uid())),'[]'::jsonb));
end $$;
revoke all on function public.ew_snapshot(uuid) from public,anon;
grant execute on function public.ew_snapshot(uuid) to authenticated;

do $privacy$
declare definition text; updated text;
begin
 select pg_get_functiondef('public.ew_mcp_write_before_roles(uuid,text,uuid,jsonb,uuid,integer)'::regprocedure) into definition;
 updated:=replace(definition,'select * into task from public.checklist_items where id=p_id and trip_id=p_trip for update;',
   'select * into task from public.checklist_items where id=p_id and trip_id=p_trip and (not private or created_by=auth.uid()) for update;');
 if updated=definition then raise exception 'Review the checklist MCP removal reader before installing privacy.';end if;
 execute updated;
end $privacy$;

notify pgrst,'reload schema';
commit;
