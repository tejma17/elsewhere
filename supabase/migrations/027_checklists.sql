-- Shared trip tasks. All writes are membership-checked and versioned.
begin;
create table public.checklist_items (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips on delete cascade,
  title text not null check(length(trim(title)) between 1 and 200),
  notes text not null default '' check(length(notes)<=2000),
  priority text not null default 'normal' check(priority in ('high','normal','low')),
  position integer not null default 0 check(position>=0),
  completed boolean not null default false,
  deleted boolean not null default false,
  due_date date, due_time time, timezone text not null,
  due_at timestamptz, remind_before_minutes integer,
  remind_at timestamptz, reminder_revision uuid not null default gen_random_uuid(),
  created_by uuid not null references auth.users,
  updated_by uuid not null references auth.users,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  version integer not null default 1,
  check(due_time is null or due_date is not null),
  check(remind_before_minutes is null or (due_date is not null and due_time is not null and remind_before_minutes between 0 and 525600))
);
create index ew_checklist_trip on public.checklist_items(trip_id,position,id);
create index ew_checklist_due on public.checklist_items(remind_at) where not deleted and not completed and remind_at is not null;
alter table public.checklist_items enable row level security;
revoke all on public.checklist_items from public,anon,authenticated;
grant select on public.checklist_items to authenticated;
create policy ew_checklist_read on public.checklist_items for select to authenticated using(public.ew_is_member(trip_id));

create function public.ew_prepare_checklist() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform public.ew_check_timezone(new.timezone);
  new.due_at:=case when new.due_date is not null and new.due_time is not null then (new.due_date+new.due_time) at time zone new.timezone end;
  if new.due_at is not null and (new.due_at at time zone new.timezone) is distinct from new.due_date+new.due_time then
    raise exception 'That local time does not exist because the clocks change. Choose another time.';
  end if;
  new.remind_at:=case when new.remind_before_minutes is not null then new.due_at-make_interval(mins=>new.remind_before_minutes) end;
  if tg_op='UPDATE' then
    if row(new.due_at,new.remind_before_minutes,new.completed,new.deleted) is distinct from row(old.due_at,old.remind_before_minutes,old.completed,old.deleted) then new.reminder_revision:=gen_random_uuid(); end if;
    new.updated_at:=clock_timestamp(); new.updated_by:=coalesce(auth.uid(),old.updated_by);
  end if;
  return new;
end $$;
create trigger ew_prepare_checklist before insert or update on public.checklist_items for each row execute function public.ew_prepare_checklist();
create trigger ew_checklist_content after insert or update or delete on public.checklist_items for each row execute function public.ew_content_changed();
revoke all on function public.ew_prepare_checklist() from public,anon,authenticated;

create function public.ew_save_checklist(p_trip uuid,p_data jsonb,p_id uuid default null,p_version integer default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare old public.checklist_items; item_id uuid; pos integer; zone text;
begin
  perform public.ew_require_member(p_trip);
  perform 1 from public.trips where id=p_trip for update;
  perform public.ew_require_member(p_trip);
  if jsonb_typeof(p_data) is distinct from 'object' then raise exception 'Provide a checklist item.'; end if;
  select timezone into zone from public.trips where id=p_trip;
  if p_id is not null then
    select * into old from public.checklist_items where id=p_id and trip_id=p_trip for update;
    if not found then raise exception 'This checklist item is no longer available.' using errcode='42501'; end if;
    if p_version is distinct from old.version then raise exception 'This checklist item changed. Reload it before saving.' using errcode='40001'; end if;
    p_data:=to_jsonb(old)||p_data;
  else
    if (select count(*) from public.checklist_items where trip_id=p_trip and not deleted)>=500 then raise exception 'Keep up to 500 checklist items in a trip.'; end if;
    select coalesce(max(position),-1)+1 into pos from public.checklist_items where trip_id=p_trip;
  end if;
  if length(trim(coalesce(p_data->>'title',''))) not between 1 and 200 or length(coalesce(p_data->>'notes',''))>2000 then raise exception 'Give the item a name under 200 characters and notes under 2,000.'; end if;
  if coalesce(p_data->>'priority','normal') not in ('high','normal','low') then raise exception 'Choose High, Normal or Low priority.'; end if;
  if nullif(p_data->>'due_date','') is not null and p_data->>'due_date' !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Choose a valid checklist date.'; end if;
  if nullif(p_data->>'due_time','') is not null and p_data->>'due_time' !~ '^([01]\d|2[0-3]):[0-5]\d(:00)?$' then raise exception 'Choose a valid checklist time.'; end if;
  if p_id is null then
    insert into public.checklist_items(trip_id,title,notes,priority,position,completed,due_date,due_time,timezone,remind_before_minutes,created_by,updated_by)
      values(p_trip,trim(p_data->>'title'),coalesce(p_data->>'notes',''),coalesce(p_data->>'priority','normal'),pos,coalesce((p_data->>'completed')::boolean,false),
        nullif(p_data->>'due_date','')::date,nullif(p_data->>'due_time','')::time,coalesce(nullif(p_data->>'timezone',''),zone),nullif(p_data->>'remind_before_minutes','')::integer,auth.uid(),auth.uid()) returning id into item_id;
  else
    update public.checklist_items set title=trim(p_data->>'title'),notes=coalesce(p_data->>'notes',''),priority=p_data->>'priority',completed=(p_data->>'completed')::boolean,
      deleted=(p_data->>'deleted')::boolean,due_date=nullif(p_data->>'due_date','')::date,due_time=nullif(p_data->>'due_time','')::time,timezone=coalesce(nullif(p_data->>'timezone',''),zone),
      remind_before_minutes=nullif(p_data->>'remind_before_minutes','')::integer,version=version+1 where id=p_id returning id into item_id;
  end if;
  return item_id;
end $$;

create function public.ew_reorder_checklist(p_trip uuid,p_ids uuid[],p_versions integer[])
returns void language plpgsql security definer set search_path='' as $$
declare i integer; item public.checklist_items;
begin
  perform public.ew_require_member(p_trip);
  perform 1 from public.trips where id=p_trip for update;
  perform public.ew_require_member(p_trip);
  if coalesce(cardinality(p_ids),0)=0 or cardinality(p_ids)<>cardinality(p_versions)
    or cardinality(p_ids)<>(select count(*) from public.checklist_items where trip_id=p_trip and not deleted)
    or cardinality(p_ids)<>(select count(distinct value) from unnest(p_ids) value) then raise exception 'This checklist changed. Reload it before reordering.' using errcode='40001'; end if;
  for i in 1..cardinality(p_ids) loop
    select * into item from public.checklist_items where id=p_ids[i] and trip_id=p_trip and not deleted for update;
    if not found or item.version is distinct from p_versions[i] then raise exception 'This checklist changed. Reload it before reordering.' using errcode='40001'; end if;
    update public.checklist_items set position=i-1,version=version+1 where id=item.id;
  end loop;
end $$;
create function public.ew_append_checklist(p_trip uuid,p_items jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare item jsonb;
begin
  perform public.ew_require_member(p_trip);
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items)>200 then raise exception 'Include up to 200 checklist items in an import.'; end if;
  for item in select value from jsonb_array_elements(p_items) loop perform public.ew_save_checklist(p_trip,item); end loop;
end $$;
revoke all on function public.ew_save_checklist(uuid,jsonb,uuid,integer),public.ew_reorder_checklist(uuid,uuid[],integer[]) from public,anon;
grant execute on function public.ew_save_checklist(uuid,jsonb,uuid,integer),public.ew_reorder_checklist(uuid,uuid[],integer[]) to authenticated;
revoke all on function public.ew_append_checklist(uuid,jsonb) from public,anon,authenticated;

alter function public.ew_snapshot(uuid) rename to ew_snapshot_before_checklist;
revoke all on function public.ew_snapshot_before_checklist(uuid) from public,anon,authenticated;
create function public.ew_snapshot(p_trip uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  result:=public.ew_snapshot_before_checklist(p_trip);
  return result||jsonb_build_object('checklist',coalesce((select jsonb_agg(c order by c.position,c.id) from public.checklist_items c where trip_id=p_trip and not deleted),'[]'::jsonb));
end $$;
revoke all on function public.ew_snapshot(uuid) from public,anon;
grant execute on function public.ew_snapshot(uuid) to authenticated;

create function public.ew_commit_plan_v4(p_trip uuid,p_rows jsonb,p_transports jsonb default '[]',p_dates jsonb default null,p_checklist jsonb default '[]')
returns void language plpgsql security definer set search_path='' as $$
begin
  perform public.ew_commit_plan_v3(p_trip,p_rows,p_transports,p_dates);
  perform public.ew_append_checklist(p_trip,p_checklist);
end $$;
revoke all on function public.ew_commit_plan_v4(uuid,jsonb,jsonb,jsonb,jsonb) from public,anon;
grant execute on function public.ew_commit_plan_v4(uuid,jsonb,jsonb,jsonb,jsonb) to authenticated;

-- Wrap existing receipts instead of bypassing idempotency or any review gate.
alter function public.ew_mcp_write(uuid,text,uuid,jsonb,uuid,integer) rename to ew_mcp_write_before_checklist;
revoke all on function public.ew_mcp_write_before_checklist(uuid,text,uuid,jsonb,uuid,integer) from public,anon,authenticated;
create function public.ew_mcp_write(p_operation uuid,p_action text,p_trip uuid,p_data jsonb,p_id uuid default null,p_version integer default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare existed boolean; result jsonb; fingerprint bytea; receipt elsewhere_private.mcp_receipts; item uuid;
begin
  if p_action not in ('save_checklist','reorder_checklist','import_itinerary') then return public.ew_mcp_write_before_checklist(p_operation,p_action,p_trip,p_data,p_id,p_version); end if;
  if auth.uid() is null then raise exception 'Sign in to connect your account.' using errcode='42501'; end if;
  if p_operation is null or jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>300000 then raise exception 'Provide a valid operation and supported details.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||':'||p_operation::text,0));
  if p_action='import_itinerary' then
    select exists(select 1 from elsewhere_private.mcp_receipts where user_id=auth.uid() and operation_id=p_operation) into existed;
    result:=public.ew_mcp_write_before_checklist(p_operation,p_action,p_trip,p_data,p_id,p_version);
    if not existed then perform public.ew_append_checklist(p_trip,coalesce(p_data->'checklist','[]')); end if;
    return result;
  end if;
  fingerprint:=sha256(convert_to(case when p_data ? '_mcp_tool' then jsonb_build_array(p_data->'_mcp_tool',p_data->'_mcp_arguments') else jsonb_build_array(p_action,p_trip,p_data,p_id,p_version) end::text,'UTF8'));
  select * into receipt from elsewhere_private.mcp_receipts where user_id=auth.uid() and operation_id=p_operation;
  if found then
    if receipt.fingerprint<>fingerprint then raise exception 'This request ID was already used for different details. Review before sending a new request.' using errcode='40001'; end if;
    return receipt.result;
  end if;
  perform public.ew_require_member(p_trip);
  if p_action='save_checklist' then item:=public.ew_save_checklist(p_trip,p_data,p_id,p_version);
  else perform public.ew_reorder_checklist(p_trip,array(select (r->>'id')::uuid from jsonb_array_elements(p_data->'rows') r),array(select (r->>'version')::integer from jsonb_array_elements(p_data->'rows') r)); end if;
  result:=jsonb_build_object('id',item,'status','saved');
  insert into elsewhere_private.mcp_receipts(user_id,operation_id,fingerprint,result) values(auth.uid(),p_operation,fingerprint,result);
  return result;
end $$;
revoke all on function public.ew_mcp_write(uuid,text,uuid,jsonb,uuid,integer) from public,anon;
grant execute on function public.ew_mcp_write(uuid,text,uuid,jsonb,uuid,integer) to authenticated;

alter function public.ew_import_browser_plan(uuid,jsonb) rename to ew_import_browser_plan_before_checklist;
revoke all on function public.ew_import_browser_plan_before_checklist(uuid,jsonb) from public,anon,authenticated;
create function public.ew_import_browser_plan(p_operation uuid,p_data jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare existed boolean; trip uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to save this browser plan.' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('checklist-browser:'||auth.uid()::text||':'||p_operation::text,0));
  select exists(select 1 from elsewhere_private.browser_plan_imports where user_id=auth.uid() and operation_id=p_operation) into existed;
  trip:=public.ew_import_browser_plan_before_checklist(p_operation,p_data);
  if not existed then perform public.ew_append_checklist(trip,coalesce(p_data->'checklist','[]')); end if;
  return trip;
end $$;
revoke all on function public.ew_import_browser_plan(uuid,jsonb) from public,anon;
grant execute on function public.ew_import_browser_plan(uuid,jsonb) to authenticated;

alter function public.ew_preview_trip_reset(uuid,text) rename to ew_preview_trip_reset_before_checklist;
revoke all on function public.ew_preview_trip_reset_before_checklist(uuid,text) from public,anon,authenticated;
create function public.ew_preview_trip_reset(p_trip uuid,p_scope text) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  result:=public.ew_preview_trip_reset_before_checklist(p_trip,p_scope);
  return jsonb_set(result,'{counts}',(result->'counts')||jsonb_build_object('checklist',(select count(*) from public.checklist_items where trip_id=p_trip and not deleted)));
end $$;
alter function public.ew_reset_trip(uuid,text,text) rename to ew_reset_trip_before_checklist;
revoke all on function public.ew_reset_trip_before_checklist(uuid,text,text) from public,anon,authenticated;
create function public.ew_reset_trip(p_trip uuid,p_scope text,p_token text) returns void language plpgsql security definer set search_path='' as $$
begin
  perform public.ew_reset_trip_before_checklist(p_trip,p_scope,p_token);
  if p_scope='all' then update public.checklist_items set deleted=true,version=version+1 where trip_id=p_trip and not deleted; end if;
end $$;
revoke all on function public.ew_preview_trip_reset(uuid,text),public.ew_reset_trip(uuid,text,text) from public,anon;
grant execute on function public.ew_preview_trip_reset(uuid,text),public.ew_reset_trip(uuid,text,text) to authenticated;
do $$ begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') then alter publication supabase_realtime add table public.checklist_items; end if;
end $$;
notify pgrst,'reload schema';
commit;
