-- Explicit, trip-scoped resets. Files and immutable financial history are retained.
begin;
alter table public.trips add column content_version bigint not null default 0;
alter table public.trips add column finance_epoch integer not null default 0;
alter table public.documents add column removed_from_trip boolean not null default false;
alter table public.expenses add column reset_at timestamptz;
alter table public.settlements add column reset_at timestamptz;

-- A committed edit invalidates an open reset confirmation, including private
-- file changes, without exposing private metadata or counts to other members.
create function public.ew_content_changed() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.trips set content_version=content_version+1 where id=coalesce(new.trip_id,old.trip_id);
  return coalesce(new,old);
end $$;
do $$ declare tab text; begin
  foreach tab in array array['days','places','entries','transports','documents','document_links','expenses','expense_splits','settlements'] loop
    execute format('create trigger ew_content_changed after insert or update or delete on public.%I for each row execute function public.ew_content_changed()',tab);
  end loop;
end $$;
revoke all on function public.ew_content_changed() from public,anon,authenticated;

-- Removing one visit never removes its saved place or another visit. Connections
-- that depended on that visit are retired too; their ticket files remain intact.
create function public.ew_remove_visit_connections() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.deleted and not old.deleted then
    update public.transports set deleted=true,version=version+1
      where trip_id=new.trip_id and not deleted and new.id in (from_entry_id,to_entry_id);
  end if;
  return new;
end $$;
create trigger ew_remove_visit_connections after update of deleted on public.entries
  for each row execute function public.ew_remove_visit_connections();
revoke all on function public.ew_remove_visit_connections() from public,anon,authenticated;

create function public.ew_is_current_cover(p_trip uuid,p_document uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.trips where id=p_trip and banner->>'kind'='upload' and banner->>'document_id'=p_document::text);
$$;
revoke all on function public.ew_is_current_cover(uuid,uuid) from public,anon;
grant execute on function public.ew_is_current_cover(uuid,uuid) to authenticated;
drop policy ew_documents_read on public.documents;
create policy ew_documents_read on public.documents for select to authenticated using(
  uploader_id=auth.uid() or (status='ready' and not private and public.ew_is_member(trip_id)
    and (not removed_from_trip or public.ew_is_current_cover(trip_id,id))));
drop policy ew_files_read on storage.objects;
create policy ew_files_read on storage.objects for select to authenticated using(bucket_id='trip-documents' and exists(
  select 1 from public.documents d where d.path=name and (d.uploader_id=auth.uid() or
    (d.status='ready' and not d.private and public.ew_is_member(d.trip_id) and
      (not d.removed_from_trip or public.ew_is_current_cover(d.trip_id,d.id))))));
drop policy ew_document_links_read on public.document_links;
create policy ew_document_links_read on public.document_links for select to authenticated using(public.ew_is_member(trip_id) and exists(
  select 1 from public.documents d where d.id=document_links.document_id and not d.removed_from_trip and d.trip_id=document_links.trip_id and d.status='ready' and (not d.private or d.uploader_id=auth.uid())));

-- Detached files stay owned by their uploader and cannot be relinked by a stale
-- editor. An uploader can still rename, download or delete them in My uploads.
create function public.ew_reset_file_guard() returns trigger language plpgsql set search_path='' as $$
begin
  if tg_table_name='documents' then
    if new.removed_from_trip and new.place_id is not null then raise exception 'This file was removed from the trip. Upload it again to attach it to the new plan.' using errcode='40001'; end if;
    if tg_op='UPDATE' and new.removed_from_trip is distinct from old.removed_from_trip then new.version:=old.version+1; end if;
  elsif exists(select 1 from public.documents where id=new.document_id and removed_from_trip) then
    raise exception 'This file was removed from the trip. Upload it again to attach it to the new plan.' using errcode='40001';
  end if;
  return new;
end $$;
-- Alphabetical trigger order puts the reset guard after the metadata versioner.
create trigger ew_reset_file_guard before insert or update on public.documents for each row execute function public.ew_reset_file_guard();
create trigger ew_reset_file_guard before insert or update on public.document_links for each row execute function public.ew_reset_file_guard();
revoke all on function public.ew_reset_file_guard() from public,anon,authenticated;

alter function public.ew_drive_service(text,uuid,uuid,jsonb) rename to ew_drive_service_before_reset;
revoke all on function public.ew_drive_service_before_reset(text,uuid,uuid,jsonb) from public,anon,authenticated,service_role;
create function public.ew_drive_service(p_action text,p_user uuid,p_id uuid default null,p_data jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare d public.documents;
begin
  if p_action='read' then
    select * into d from public.documents where id=p_id for update;
    if d.removed_from_trip and d.uploader_id<>p_user and not public.ew_is_current_cover(d.trip_id,d.id) then raise exception 'File unavailable' using errcode='42501'; end if;
  end if;
  return public.ew_drive_service_before_reset(p_action,p_user,p_id,p_data);
end $$;
revoke all on function public.ew_drive_service(text,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.ew_drive_service(text,uuid,uuid,jsonb) to service_role;

-- Reset ledger records are retained as history, rather than individual payment
-- reversals. They cannot be restored into a later ledger, even by an old client.
create function public.ew_reset_ledger_guard() returns trigger language plpgsql set search_path='' as $$
begin
  if old.reset_at is not null then raise exception 'This record belongs to a cleared trip ledger. View its history or add a new record.' using errcode='40001'; end if;
  return new;
end $$;
create trigger ew_reset_ledger_guard before update on public.expenses for each row execute function public.ew_reset_ledger_guard();
create trigger ew_reset_ledger_guard before update on public.settlements for each row execute function public.ew_reset_ledger_guard();
revoke all on function public.ew_reset_ledger_guard() from public,anon,authenticated;

alter function public.ew_save_expense(uuid,jsonb,uuid,integer) rename to ew_save_expense_before_reset;
revoke all on function public.ew_save_expense_before_reset(uuid,jsonb,uuid,integer) from public,anon,authenticated;
create function public.ew_save_expense(p_trip uuid,p_data jsonb,p_id uuid default null,p_version integer default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare epoch integer; receipt uuid;
begin
  perform public.ew_require_member(p_trip);
  select finance_epoch into epoch from public.trips where id=p_trip for update;
  if coalesce((p_data->>'finance_epoch')::integer,0)<>epoch then
    raise exception 'This trip’s expenses were reset. Discard this old draft and add it again after reviewing the new ledger.' using errcode='40001';
  end if;
  return public.ew_save_expense_before_reset(p_trip,p_data,p_id,p_version);
end $$;
revoke all on function public.ew_save_expense(uuid,jsonb,uuid,integer) from public,anon;
grant execute on function public.ew_save_expense(uuid,jsonb,uuid,integer) to authenticated;

alter function public.ew_save_settlement(uuid,jsonb) rename to ew_save_settlement_before_reset;
revoke all on function public.ew_save_settlement_before_reset(uuid,jsonb) from public,anon,authenticated;
create function public.ew_save_settlement(p_trip uuid,p_data jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare epoch integer; receipt uuid;
begin
  perform public.ew_require_member(p_trip);
  select finance_epoch into epoch from public.trips where id=p_trip for update;
  if coalesce((p_data->>'finance_epoch')::integer,0)<>epoch then
    raise exception 'This trip’s expenses were reset. Discard this old draft and add it again after reviewing the new ledger.' using errcode='40001';
  end if;
  return public.ew_save_settlement_before_reset(p_trip,p_data);
end $$;
revoke all on function public.ew_save_settlement(uuid,jsonb) from public,anon;
grant execute on function public.ew_save_settlement(uuid,jsonb) to authenticated;

alter function public.ew_apply_finance_operation(uuid,uuid,text,jsonb,uuid,integer) rename to ew_apply_finance_operation_before_reset;
revoke all on function public.ew_apply_finance_operation_before_reset(uuid,uuid,text,jsonb,uuid,integer) from public,anon,authenticated;
create function public.ew_apply_finance_operation(p_trip uuid,p_operation uuid,p_action text,p_data jsonb,p_id uuid,p_version integer default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare epoch integer; receipt uuid;
begin
  perform public.ew_require_member(p_trip);
  select finance_epoch into epoch from public.trips where id=p_trip for update;
  select result_id into receipt from elsewhere_private.finance_operations where user_id=auth.uid() and operation_id=p_operation and trip_id=p_trip;
  if found then return receipt; end if;
  if coalesce((p_data->>'finance_epoch')::integer,0)<>epoch then
    raise exception 'This trip’s expenses were reset. Discard this old draft and add it again after reviewing the new ledger.' using errcode='40001';
  end if;
  return public.ew_apply_finance_operation_before_reset(p_trip,p_operation,p_action,p_data,p_id,p_version);
end $$;
revoke all on function public.ew_apply_finance_operation(uuid,uuid,text,jsonb,uuid,integer) from public,anon;
grant execute on function public.ew_apply_finance_operation(uuid,uuid,text,jsonb,uuid,integer) to authenticated;

alter function public.ew_snapshot(uuid) rename to ew_snapshot_before_reset;
revoke all on function public.ew_snapshot_before_reset(uuid) from public,anon,authenticated;
create function public.ew_snapshot(p_trip uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb; key text;
begin
  result:=public.ew_snapshot_before_reset(p_trip);
  result:=jsonb_set(result,'{documents}',coalesce((select jsonb_agg(d) from jsonb_array_elements(result->'documents') d where not (d->>'removed_from_trip')::boolean),'[]'));
  foreach key in array array['expenses','settlements'] loop
    result:=jsonb_set(result,array[key],coalesce((select jsonb_agg(r) from jsonb_array_elements(result->key) r where r->>'reset_at' is null),'[]'));
  end loop;
  return result;
end $$;
revoke all on function public.ew_snapshot(uuid) from public,anon;
grant execute on function public.ew_snapshot(uuid) to authenticated;

create function public.ew_preview_trip_reset(p_trip uuid,p_scope text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare t public.trips;
begin
  perform public.ew_require_member(p_trip);
  if p_scope not in ('itinerary','places','all') or p_scope is null then raise exception 'Choose a reset option'; end if;
  select * into t from public.trips where id=p_trip for share;
  return jsonb_build_object('token',t.version::text||':'||t.content_version::text,'counts',jsonb_build_object(
    'entries',(select count(*) from public.entries where trip_id=p_trip and not deleted),
    'places',(select count(*) from public.places where trip_id=p_trip and not deleted),
    'transports',(select count(*) from public.transports where trip_id=p_trip and not deleted),
    'documents',(select count(*) from public.documents where trip_id=p_trip and not removed_from_trip and (uploader_id=auth.uid() or (status='ready' and not private))),
    'expenses',(select count(*) from public.expenses where trip_id=p_trip and not deleted),
    'settlements',(select count(*) from public.settlements where trip_id=p_trip and not deleted)));
end $$;
create function public.ew_reset_trip(p_trip uuid,p_scope text,p_token text) returns void
language plpgsql security definer set search_path='' as $$
declare t public.trips; cleared_at timestamptz:=clock_timestamp();
begin
  perform public.ew_require_member(p_trip);
  if p_scope not in ('itinerary','places','all') or p_scope is null then raise exception 'Choose a reset option'; end if;
  select * into t from public.trips where id=p_trip for update;
  perform public.ew_require_member(p_trip);
  if p_token is distinct from t.version::text||':'||t.content_version::text then
    raise exception 'This trip changed while you were reviewing. Close this dialog and review the reset again.' using errcode='40001';
  end if;
  update public.transports set deleted=true,version=version+1 where trip_id=p_trip and not deleted;
  update public.entries set deleted=true,version=version+1 where trip_id=p_trip and not deleted;
  if p_scope in ('itinerary','all') then
    update public.days set notes='',timezone=t.timezone,version=version+1 where trip_id=p_trip and (notes<>'' or timezone<>t.timezone);
  end if;
  if p_scope in ('places','all') then
    delete from public.document_links where trip_id=p_trip;
    update public.documents set place_id=null where trip_id=p_trip and place_id is not null;
    update public.places set deleted=true,version=version+1,attachment_version=attachment_version+1 where trip_id=p_trip and not deleted;
  end if;
  if p_scope='all' then
    update public.documents set removed_from_trip=true,place_id=null where trip_id=p_trip and not removed_from_trip;
    update public.expenses set deleted=true,reset_at=cleared_at,version=version+1 where trip_id=p_trip and reset_at is null;
    update public.settlements set deleted=true,reset_at=cleared_at,version=version+1 where trip_id=p_trip and reset_at is null;
    update public.trips set finance_epoch=finance_epoch+1 where id=p_trip;
  end if;
  insert into public.change_log(trip_id,actor_id,entity,entity_id,before_data,after_data)
    values(p_trip,auth.uid(),'trip_reset',p_trip,null,jsonb_build_object('scope',p_scope));
  -- Invalidate open trip editors and deliver a Realtime event even for an empty reset.
  update public.trips set version=version+1 where id=p_trip;
end $$;
revoke all on function public.ew_preview_trip_reset(uuid,text),public.ew_reset_trip(uuid,text,text) from public,anon;
grant execute on function public.ew_preview_trip_reset(uuid,text),public.ew_reset_trip(uuid,text,text) to authenticated;
-- Make the new reset endpoints available to the Data API after commit.
NOTIFY pgrst, 'reload schema';
commit;
