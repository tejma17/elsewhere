-- Trip roles apply to browser, legacy RPC and delegated MCP operations alike.
begin;
alter table public.participants add column role text not null default 'user' check(role in ('admin','user'));
alter table public.participants add column version integer not null default 1;
alter table public.participants add column removed_at timestamptz;
-- No historical creator column exists. Keep one owner from each existing active party.
update public.participants p set role='admin' where (p.trip_id,p.user_id) in
  (select distinct on (trip_id) trip_id,user_id from public.participants where active order by trip_id,joined_at,user_id);

create function public.ew_is_admin(p_trip uuid) returns boolean language sql stable security definer set search_path='' as $$
  select public.ew_is_member(p_trip) and exists(select 1 from public.participants where trip_id=p_trip and user_id=auth.uid() and active and role='admin');
$$;
create function public.ew_require_admin(p_trip uuid) returns void language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.trips where id=p_trip for update;
  if not public.ew_is_admin(p_trip) then raise exception 'Only trip admins can do this. Ask an admin for help.' using errcode='42501';end if;
end $$;
revoke all on function public.ew_is_admin(uuid),public.ew_require_admin(uuid) from public,anon;
grant execute on function public.ew_is_admin(uuid) to authenticated;
revoke all on function public.ew_require_admin(uuid) from authenticated;

create function elsewhere_private.ew_participant_roles() returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.trips where id=new.trip_id for update;
  if tg_op='INSERT' then
    if not exists(select 1 from public.participants where trip_id=new.trip_id) and new.user_id=auth.uid() then new.role:='admin';
    elsif new.role<>'user' then perform public.ew_require_admin(new.trip_id);end if;
    return new;
  end if;
  if new.trip_id<>old.trip_id or new.user_id<>old.user_id then raise exception 'Participant identity cannot be changed.';end if;
  -- Only the authorised trip-deletion RPC reaches this state; keep ledger identities.
  if exists(select 1 from public.trips where id=new.trip_id and deleted_at is not null) then return new;end if;
  if new.role is distinct from old.role or new.removed_at is distinct from old.removed_at or (new.active is distinct from old.active and new.user_id<>auth.uid()) then
    perform public.ew_require_admin(new.trip_id);
  end if;
  if new.active and not old.active then
    if old.removed_at is not null then perform public.ew_require_admin(new.trip_id);end if;
    new.removed_at:=null;new.role:='user';
  end if;
  if old.active and old.role='admin' and (not new.active or new.role<>'admin') and not exists(
    select 1 from public.participants where trip_id=new.trip_id and active and role='admin' and user_id<>old.user_id
  ) then raise exception 'The last admin must make another participant an admin before leaving or changing their role.';end if;
  if row(new.active,new.role,new.removed_at) is distinct from row(old.active,old.role,old.removed_at) then new.version:=old.version+1;end if;
  return new;
end $$;
create trigger ew_participant_roles before insert or update on public.participants for each row execute function elsewhere_private.ew_participant_roles();
create function elsewhere_private.ew_participant_role_audit() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='INSERT' or row(new.active,new.role,new.removed_at) is distinct from row(old.active,old.role,old.removed_at) then
    insert into public.change_log(trip_id,actor_id,entity,entity_id,before_data,after_data) values(new.trip_id,auth.uid(),'participants',new.user_id,case when tg_op='UPDATE' then to_jsonb(old) end,to_jsonb(new));
    update public.trips set content_version=content_version+1 where id=new.trip_id;
  end if;
  return new;
end $$;
create trigger ew_participant_role_audit after insert or update on public.participants for each row execute function elsewhere_private.ew_participant_role_audit();
-- A removed person receives their own access-revocation event, not the rest of the party.
drop policy ew_participants_read on public.participants;
create policy ew_participants_read on public.participants for select to authenticated using(user_id=auth.uid() or public.ew_is_member(trip_id));

create function public.ew_remove_member(p_trip uuid,p_user uuid,p_version integer) returns void language plpgsql security definer set search_path='' as $$
declare member public.participants;
begin
  perform public.ew_require_admin(p_trip);
  if p_user=auth.uid() then raise exception 'Use Leave this trip to leave yourself.';end if;
  select * into member from public.participants where trip_id=p_trip and user_id=p_user and active for update;
  if not found then raise exception 'This person is no longer in the trip.' using errcode='40001';end if;
  if member.version is distinct from p_version then raise exception 'This participant changed. Refresh the party before removing them.' using errcode='40001';end if;
  update public.participants set active=false,role='user',removed_at=clock_timestamp() where trip_id=p_trip and user_id=p_user;
  update elsewhere_private.drive_files f set lease_id=null,lease_until=null,operation=null from public.documents d where d.id=f.document_id and d.trip_id=p_trip and d.uploader_id=p_user and f.operation in ('upload','finish');
  delete from elsewhere_private.checklist_push_trips where trip_id=p_trip and device_id in (select id from elsewhere_private.checklist_push_devices where user_id=p_user);
end $$;
create function public.ew_set_member_role(p_trip uuid,p_user uuid,p_version integer,p_role text) returns jsonb language plpgsql security definer set search_path='' as $$
declare member public.participants;
begin
  perform public.ew_require_admin(p_trip);
  if p_role not in ('admin','user') or p_role is null then raise exception 'Choose Admin or User.';end if;
  select * into member from public.participants where trip_id=p_trip and user_id=p_user and active for update;
  if not found or member.version is distinct from p_version then raise exception 'This participant changed. Refresh the party before changing their role.' using errcode='40001';end if;
  update public.participants set role=p_role where trip_id=p_trip and user_id=p_user returning * into member;
  return jsonb_build_object('user_id',member.user_id,'role',member.role,'version',member.version);
end $$;
revoke all on function public.ew_remove_member(uuid,uuid,integer),public.ew_set_member_role(uuid,uuid,integer,text) from public,anon;
grant execute on function public.ew_remove_member(uuid,uuid,integer),public.ew_set_member_role(uuid,uuid,integer,text) to authenticated;

-- Block hidden deletion flags in ordinary saves, including legacy RPCs and offline finance.
create function elsewhere_private.ew_trip_write_roles() returns trigger language plpgsql security definer set search_path='' as $$
declare previous jsonb; nextrow jsonb; t uuid;
begin
  if tg_op<>'INSERT' then previous:=to_jsonb(old);end if;
  if tg_op<>'DELETE' then nextrow:=to_jsonb(new);end if;
  t:=(coalesce(nextrow,previous)->>'trip_id')::uuid;
  perform 1 from public.trips where id=t for update;
  perform public.ew_require_member(t);
  if tg_op='DELETE' or (tg_op='INSERT' and coalesce((nextrow->>'deleted')::boolean,false))
    or (tg_op='UPDATE' and nextrow->'deleted' is distinct from previous->'deleted') then perform public.ew_require_admin(t);end if;
  if tg_op='DELETE' then return old;end if;
  return new;
end $$;
do $$ declare tab text;begin
  foreach tab in array array['places','entries','transports','expenses','settlements','checklist_items','days'] loop
    execute format('create trigger ew_trip_write_roles before insert or update or delete on public.%I for each row execute function elsewhere_private.ew_trip_write_roles()',tab);
  end loop;
end $$;
create function elsewhere_private.ew_trip_setting_roles() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if row(new.archived,new.deleted_at,new.approval_required) is distinct from row(old.archived,old.deleted_at,old.approval_required) then perform public.ew_require_admin(new.id);end if;
  return new;
end $$;
create trigger ew_trip_setting_roles before update on public.trips for each row execute function elsewhere_private.ew_trip_setting_roles();
create function elsewhere_private.ew_invite_roles() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if to_jsonb(new)-'version' is distinct from to_jsonb(old)-'version' then perform public.ew_require_admin(new.trip_id);end if;
  return new;
end $$;
create trigger ew_invite_roles before update on elsewhere_private.invites for each row execute function elsewhere_private.ew_invite_roles();
create trigger ew_invite_roles before update on elsewhere_private.itinerary_shares for each row execute function elsewhere_private.ew_invite_roles();

create or replace function public.ew_set_deleted(p_trip uuid,p_kind text,p_id uuid,p_version integer,p_deleted boolean) returns void language plpgsql security definer set search_path='' as $$
declare changed integer;
begin
  perform public.ew_require_admin(p_trip);
  if p_kind not in ('entries','places','expenses','settlements') then raise exception 'Choose a supported item.';end if;
  execute format('update public.%I set deleted=$1,version=version+1 where id=$2 and trip_id=$3 and version=$4',p_kind) using p_deleted,p_id,p_trip,p_version;
  get diagnostics changed=row_count;
  if changed<>1 then raise exception 'This item changed. Reload and review your edit.' using errcode='40001';end if;
end $$;

alter function public.ew_set_transport_deleted(uuid,uuid,integer,boolean) rename to ew_set_transport_deleted_before_roles;
revoke all on function public.ew_set_transport_deleted_before_roles(uuid,uuid,integer,boolean) from public,anon,authenticated;
create function public.ew_set_transport_deleted(p_trip uuid,p_id uuid,p_version integer,p_deleted boolean) returns void language plpgsql security definer set search_path='' as $$
begin perform public.ew_require_admin(p_trip);perform public.ew_set_transport_deleted_before_roles(p_trip,p_id,p_version,p_deleted);end $$;
revoke all on function public.ew_set_transport_deleted(uuid,uuid,integer,boolean) from public,anon;
grant execute on function public.ew_set_transport_deleted(uuid,uuid,integer,boolean) to authenticated;

alter function public.ew_preview_trip_reset(uuid,text) rename to ew_preview_trip_reset_before_roles;
revoke all on function public.ew_preview_trip_reset_before_roles(uuid,text) from public,anon,authenticated;
create function public.ew_preview_trip_reset(p_trip uuid,p_scope text) returns jsonb language plpgsql security definer set search_path='' as $$
begin perform public.ew_require_admin(p_trip);return public.ew_preview_trip_reset_before_roles(p_trip,p_scope);end $$;
revoke all on function public.ew_preview_trip_reset(uuid,text) from public,anon;
grant execute on function public.ew_preview_trip_reset(uuid,text) to authenticated;

alter function public.ew_reset_trip(uuid,text,text) rename to ew_reset_trip_before_roles;
revoke all on function public.ew_reset_trip_before_roles(uuid,text,text) from public,anon,authenticated;
create function public.ew_reset_trip(p_trip uuid,p_scope text,p_token text) returns void language plpgsql security definer set search_path='' as $$
begin perform public.ew_require_admin(p_trip);perform public.ew_reset_trip_before_roles(p_trip,p_scope,p_token);end $$;
revoke all on function public.ew_reset_trip(uuid,text,text) from public,anon;
grant execute on function public.ew_reset_trip(uuid,text,text) to authenticated;

alter function public.ew_delete_trip(uuid,integer,bigint) rename to ew_delete_trip_before_roles;
revoke all on function public.ew_delete_trip_before_roles(uuid,integer,bigint) from public,anon,authenticated;
create function public.ew_delete_trip(p_trip uuid,p_version integer,p_content_version bigint) returns void language plpgsql security definer set search_path='' as $$
begin perform public.ew_require_admin(p_trip);perform public.ew_delete_trip_before_roles(p_trip,p_version,p_content_version);end $$;
revoke all on function public.ew_delete_trip(uuid,integer,bigint) from public,anon;
grant execute on function public.ew_delete_trip(uuid,integer,bigint) to authenticated;

alter function public.ew_commit_plan_replacement(uuid,jsonb,jsonb,jsonb,jsonb,integer,bigint) rename to ew_commit_plan_replacement_before_roles;
revoke all on function public.ew_commit_plan_replacement_before_roles(uuid,jsonb,jsonb,jsonb,jsonb,integer,bigint) from public,anon,authenticated;
create function public.ew_commit_plan_replacement(p_trip uuid,p_rows jsonb,p_transports jsonb default '[]',p_dates jsonb default null,p_checklist jsonb default '[]',p_version integer default null,p_content_version bigint default null) returns void language plpgsql security definer set search_path='' as $$
begin perform public.ew_require_admin(p_trip);perform public.ew_commit_plan_replacement_before_roles(p_trip,p_rows,p_transports,p_dates,p_checklist,p_version,p_content_version);end $$;
revoke all on function public.ew_commit_plan_replacement(uuid,jsonb,jsonb,jsonb,jsonb,integer,bigint) from public,anon;
grant execute on function public.ew_commit_plan_replacement(uuid,jsonb,jsonb,jsonb,jsonb,integer,bigint) to authenticated;

alter function public.ew_review_join(uuid,uuid,boolean) rename to ew_review_join_before_roles;
revoke all on function public.ew_review_join_before_roles(uuid,uuid,boolean) from public,anon,authenticated;
create function public.ew_review_join(p_trip uuid,p_request uuid,p_approve boolean) returns void language plpgsql security definer set search_path='' as $$
begin perform public.ew_require_admin(p_trip);perform public.ew_review_join_before_roles(p_trip,p_request,p_approve);end $$;
revoke all on function public.ew_review_join(uuid,uuid,boolean) from public,anon;
grant execute on function public.ew_review_join(uuid,uuid,boolean) to authenticated;

alter function public.ew_review_guest(uuid,uuid,boolean) rename to ew_review_guest_before_roles;
revoke all on function public.ew_review_guest_before_roles(uuid,uuid,boolean) from public,anon,authenticated;
create function public.ew_review_guest(p_trip uuid,p_request uuid,p_approve boolean) returns void language plpgsql security definer set search_path='' as $$
begin perform public.ew_require_admin(p_trip);perform public.ew_review_guest_before_roles(p_trip,p_request,p_approve);end $$;
revoke all on function public.ew_review_guest(uuid,uuid,boolean) from public,anon;
grant execute on function public.ew_review_guest(uuid,uuid,boolean) to authenticated;
alter function public.ew_invitation(uuid,boolean,boolean,integer) rename to ew_invitation_before_roles;
revoke all on function public.ew_invitation_before_roles(uuid,boolean,boolean,integer) from public,anon,authenticated;
create function public.ew_invitation(p_trip uuid,p_rotate boolean default false,p_enabled boolean default null,p_version integer default null) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if p_rotate or p_enabled is not null then perform public.ew_require_admin(p_trip);end if;
  return public.ew_invitation_before_roles(p_trip,p_rotate,p_enabled,p_version);
end $$;
revoke all on function public.ew_invitation(uuid,boolean,boolean,integer) from public,anon;
grant execute on function public.ew_invitation(uuid,boolean,boolean,integer) to authenticated;
alter function public.ew_itinerary_share(uuid,boolean,boolean) rename to ew_itinerary_share_before_roles;
revoke all on function public.ew_itinerary_share_before_roles(uuid,boolean,boolean) from public,anon,authenticated;
create function public.ew_itinerary_share(p_trip uuid,p_enabled boolean default null,p_rotate boolean default false) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if p_enabled is not null or p_rotate then perform public.ew_require_admin(p_trip);end if;
  return public.ew_itinerary_share_before_roles(p_trip,p_enabled,p_rotate);
end $$;
revoke all on function public.ew_itinerary_share(uuid,boolean,boolean) from public,anon;
grant execute on function public.ew_itinerary_share(uuid,boolean,boolean) to authenticated;

alter function public.ew_save_document_links(uuid,text,uuid,uuid[],integer) rename to ew_save_document_links_before_roles;
revoke all on function public.ew_save_document_links_before_roles(uuid,text,uuid,uuid[],integer) from public,anon,authenticated;
create function public.ew_save_document_links(p_trip uuid,p_kind text,p_id uuid,p_documents uuid[],p_version integer default 0) returns integer language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.trips where id=p_trip for update;
  perform public.ew_require_member(p_trip);
  if exists(select 1 from public.document_links l join public.documents d on d.id=l.document_id where l.trip_id=p_trip
    and ((p_kind='place' and l.place_id=p_id) or (p_kind='transport' and l.transport_id=p_id))
    and (not d.private or d.uploader_id=auth.uid()) and not (l.document_id=any(coalesce(p_documents,'{}'::uuid[]))))
    or (p_kind='place' and exists(select 1 from public.documents d where trip_id=p_trip and place_id=p_id and not removed_from_trip
      and (not private or uploader_id=auth.uid()) and not (id=any(coalesce(p_documents,'{}'::uuid[]))))) then perform public.ew_require_admin(p_trip);end if;
  return public.ew_save_document_links_before_roles(p_trip,p_kind,p_id,p_documents,p_version);
end $$;
revoke all on function public.ew_save_document_links(uuid,text,uuid,uuid[],integer) from public,anon;
grant execute on function public.ew_save_document_links(uuid,text,uuid,uuid[],integer) to authenticated;

-- Admins can detach a shared file, never erase another person's Drive file.
create function public.ew_remove_trip_document(p_trip uuid,p_id uuid,p_version integer) returns void language plpgsql security definer set search_path='' as $$
declare d public.documents;
begin
  perform public.ew_require_admin(p_trip);
  select * into d from public.documents where id=p_id and trip_id=p_trip and not removed_from_trip and (not private or uploader_id=auth.uid()) for update;
  if not found then raise exception 'File unavailable.' using errcode='42501';end if;
  if d.version is distinct from p_version then raise exception 'This document changed. Refresh before removing it.' using errcode='40001';end if;
  delete from public.document_links where document_id=p_id;
  update public.documents set removed_from_trip=true,place_id=null where id=p_id;
  update public.trips set banner='{}',version=version+1 where id=p_trip and banner->>'kind'='upload' and banner->>'document_id'=p_id::text;
end $$;
revoke all on function public.ew_remove_trip_document(uuid,uuid,integer) from public,anon;
grant execute on function public.ew_remove_trip_document(uuid,uuid,integer) to authenticated;
create function elsewhere_private.ew_document_role_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare d public.documents;
begin
  if tg_op='DELETE' then d:=old;else d:=new;end if;
  -- Managed Drive completion uses a service-only lease authorised before deletion.
  if auth.uid() is null then
    if tg_op='DELETE' then return old;else return new;end if;
  end if;
  if tg_op='DELETE' and d.status='ready' and not d.private and not d.removed_from_trip then perform public.ew_require_admin(d.trip_id);end if;
  if tg_op='UPDATE' and (new.removed_from_trip is distinct from old.removed_from_trip or (old.place_id is not null and new.place_id is null)) then perform public.ew_require_admin(d.trip_id);end if;
  if tg_op='DELETE' then return old;end if;return new;
end $$;
create trigger ew_document_role_guard before update or delete on public.documents for each row execute function elsewhere_private.ew_document_role_guard();
drop policy ew_files_delete on storage.objects;
create policy ew_files_delete on storage.objects for delete to authenticated using(bucket_id='trip-documents' and exists(
  select 1 from public.documents d where d.path=name and d.uploader_id=auth.uid() and (d.status<>'ready' or d.private or d.removed_from_trip or public.ew_is_admin(d.trip_id))));
alter function public.ew_drive_service(text,uuid,uuid,jsonb) rename to ew_drive_service_before_roles;
revoke all on function public.ew_drive_service_before_roles(text,uuid,uuid,jsonb) from public,anon,authenticated,service_role;
create function public.ew_drive_service(p_action text,p_user uuid,p_id uuid default null,p_data jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
declare d public.documents;
begin
  if p_action in ('claim','complete','delete-complete','release') then
    select * into d from public.documents where id=p_id;
    perform 1 from public.trips where id=d.trip_id for update;
    select * into d from public.documents where id=p_id for update;
  end if;
  if p_action='complete' or (p_action='claim' and p_data->>'operation' in ('upload','finish')) then
    if not exists(select 1 from public.participants p join public.trips t on t.id=p.trip_id where p.trip_id=d.trip_id and p.user_id=p_user and p.active and t.deleted_at is null) then raise exception 'Trip access required. Rejoin before uploading files.' using errcode='42501';end if;
  end if;
  if p_action='claim' and p_data->>'operation'='delete' then
    if d.status='ready' and not d.private and not d.removed_from_trip and not exists(select 1 from public.participants p join public.trips t on t.id=p.trip_id where p.trip_id=d.trip_id and p.user_id=p_user and p.active and p.role='admin' and t.deleted_at is null) then
      raise exception 'Only trip admins can delete shared trip files. Ask an admin to remove it from the trip.' using errcode='42501';
    end if;
  end if;
  return public.ew_drive_service_before_roles(p_action,p_user,p_id,p_data);
end $$;
revoke all on function public.ew_drive_service(text,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.ew_drive_service(text,uuid,uuid,jsonb) to service_role;

-- Preserve browser confirmation and receipts for MCP membership removal.
alter table elsewhere_private.mcp_reviews drop constraint mcp_reviews_action_check;
alter table elsewhere_private.mcp_reviews add constraint mcp_reviews_action_check check(action in ('delete_trip','remove_record','restore_record','reset_itinerary','reset_places','clear_trip','leave_trip','rotate_invitation','disable_invitation','remove_member'));
alter function public.ew_mcp_write(uuid,text,uuid,jsonb,uuid,integer) rename to ew_mcp_write_before_roles;
revoke all on function public.ew_mcp_write_before_roles(uuid,text,uuid,jsonb,uuid,integer) from public,anon,authenticated;
create function public.ew_mcp_write(p_operation uuid,p_action text,p_trip uuid,p_data jsonb,p_id uuid default null,p_version integer default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare receipt elsewhere_private.mcp_receipts; fingerprint bytea; result jsonb; request uuid; member public.participants; t public.trips; settlement public.settlements; document public.documents;
begin
  if p_action='prepare_removal' and p_data->>'action' is distinct from 'leave_trip' then perform public.ew_require_admin(p_trip);end if;
  if p_action not in ('prepare_member_removal','set_member_role') and not (p_action='prepare_removal' and coalesce(p_data->>'kind','') in ('settlements','documents')) then
    return public.ew_mcp_write_before_roles(p_operation,p_action,p_trip,p_data,p_id,p_version);
  end if;
  perform public.ew_require_admin(p_trip);
  if p_operation is null or jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>300000 then raise exception 'Provide a valid operation and supported details.';end if;
  fingerprint:=sha256(convert_to(case when p_data ? '_mcp_tool' then jsonb_build_array(p_data->'_mcp_tool',p_data->'_mcp_arguments') else jsonb_build_array(p_action,p_trip,p_data,p_id,p_version) end::text,'UTF8'));
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||':'||p_operation::text,0));
  select * into receipt from elsewhere_private.mcp_receipts where user_id=auth.uid() and operation_id=p_operation;
  if found then
    if receipt.fingerprint<>fingerprint then raise exception 'This request ID was already used for different details.' using errcode='40001';end if;return receipt.result;
  end if;
  select * into t from public.trips where id=p_trip;
  if p_action in ('prepare_member_removal','set_member_role') then
    select * into member from public.participants where trip_id=p_trip and user_id=p_id and active;
    if not found or member.version is distinct from p_version then raise exception 'This participant changed. Refresh the party before editing.' using errcode='40001';end if;
    if p_action='set_member_role' then result:=public.ew_set_member_role(p_trip,p_id,p_version,p_data->>'role');
    else
      if p_id=auth.uid() then raise exception 'Use Leave this trip to leave yourself.';end if;
      insert into elsewhere_private.mcp_reviews(user_id,trip_id,action,data,summary) values(auth.uid(),p_trip,'remove_member',jsonb_build_object('user_id',p_id,'record_version',p_version,'trip_version',t.version,'content_version',t.content_version),jsonb_build_object('trip_name',t.name,'record_name',(select display_name from public.profiles where id=p_id),'kind','participant')) returning id into request;
      result:=jsonb_build_object('review_id',request,'status','needs_user_confirmation','expires_in_seconds',900);
    end if;
  elsif p_data->>'kind'='documents' then
    if p_data->>'action' is distinct from 'remove_record' then raise exception 'Removed documents remain in My uploads. Upload or attach a file to add it again.';end if;
    select * into document from public.documents where trip_id=p_trip and id=p_id and not removed_from_trip and (not private or uploader_id=auth.uid());
    if not found then raise exception 'File unavailable.' using errcode='42501';end if;
    if document.version is distinct from p_version then raise exception 'This document changed. Refresh before removing it.' using errcode='40001';end if;
    insert into elsewhere_private.mcp_reviews(user_id,trip_id,action,data,summary) values(auth.uid(),p_trip,'remove_record',p_data||jsonb_build_object('record_id',p_id,'record_version',p_version,'trip_version',t.version,'content_version',t.content_version),jsonb_build_object('trip_name',t.name,'record_name',document.filename,'kind','documents')) returning id into request;
    result:=jsonb_build_object('review_id',request,'status','needs_user_confirmation','expires_in_seconds',900);
  else
    if p_data->>'action' not in ('remove_record','restore_record') or p_data->>'action' is null then raise exception 'Choose a supported settlement change.';end if;
    select * into settlement from public.settlements where id=p_id and trip_id=p_trip and reset_at is null;
    if not found or settlement.version is distinct from p_version then raise exception 'This settlement changed. Refresh the ledger before editing.' using errcode='40001';end if;
    insert into elsewhere_private.mcp_reviews(user_id,trip_id,action,data,summary) values(auth.uid(),p_trip,p_data->>'action',p_data||jsonb_build_object('record_id',p_id,'record_version',p_version,'trip_version',t.version,'content_version',t.content_version),jsonb_build_object('trip_name',t.name,'record_name','Recorded settlement','kind','settlements')) returning id into request;
    result:=jsonb_build_object('review_id',request,'status','needs_user_confirmation','expires_in_seconds',900);
  end if;
  insert into elsewhere_private.mcp_receipts(user_id,operation_id,fingerprint,result) values(auth.uid(),p_operation,fingerprint,result);
  return result;
end $$;
revoke all on function public.ew_mcp_write(uuid,text,uuid,jsonb,uuid,integer) from public,anon;
grant execute on function public.ew_mcp_write(uuid,text,uuid,jsonb,uuid,integer) to authenticated;
alter function public.ew_mcp_review(uuid,text) rename to ew_mcp_review_before_roles;
revoke all on function public.ew_mcp_review_before_roles(uuid,text) from public,anon,authenticated;
create function public.ew_mcp_review(p_request uuid,p_decision text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare r elsewhere_private.mcp_reviews; t public.trips;
begin
  select * into r from elsewhere_private.mcp_reviews where id=p_request and user_id=auth.uid();
  if not found then raise exception 'This review is unavailable.' using errcode='42501';end if;
  if p_decision='confirm' and r.action<>'leave_trip' then perform public.ew_require_admin(r.trip_id);end if;
  if r.action<>'remove_member' and coalesce(r.data->>'kind','')<>'documents' then return public.ew_mcp_review_before_roles(p_request,p_decision);end if;
  if nullif(auth.jwt()->>'client_id','') is not null then raise exception 'Open this review in elsewhere and confirm it yourself.' using errcode='42501';end if;
  select * into r from elsewhere_private.mcp_reviews where id=p_request and user_id=auth.uid() for update;
  if p_decision is null then return jsonb_build_object('id',r.id,'trip_id',r.trip_id,'action',r.action,'summary',r.summary,'status',r.status,'expires_at',r.expires_at);end if;
  if p_decision not in ('confirm','cancel') then raise exception 'Choose Confirm or Cancel.';end if;
  if r.status<>'pending' then return jsonb_build_object('status',r.status,'trip_id',r.trip_id);end if;
  if p_decision='cancel' then update elsewhere_private.mcp_reviews set status='cancelled' where id=r.id;return jsonb_build_object('status','cancelled','trip_id',r.trip_id);end if;
  if r.expires_at<now() then raise exception 'This review expired. Ask your AI for a fresh one.';end if;
  select * into t from public.trips where id=r.trip_id;
  if t.version is distinct from (r.data->>'trip_version')::integer or t.content_version is distinct from (r.data->>'content_version')::bigint then raise exception 'This trip changed. Ask for a fresh review.' using errcode='40001';end if;
  if r.action='remove_member' then perform public.ew_remove_member(r.trip_id,(r.data->>'user_id')::uuid,(r.data->>'record_version')::integer);
  else perform public.ew_remove_trip_document(r.trip_id,(r.data->>'record_id')::uuid,(r.data->>'record_version')::integer);end if;
  update elsewhere_private.mcp_reviews set status='completed',result=jsonb_build_object('status','completed','trip_id',r.trip_id) where id=r.id;
  return jsonb_build_object('status','completed','trip_id',r.trip_id);
end $$;
revoke all on function public.ew_mcp_review(uuid,text) from public,anon;
grant execute on function public.ew_mcp_review(uuid,text) to authenticated;
-- Trigger helpers and renamed implementations are not callable by clients.
revoke all on function elsewhere_private.ew_participant_roles(),elsewhere_private.ew_participant_role_audit(),elsewhere_private.ew_trip_write_roles(),elsewhere_private.ew_trip_setting_roles(),elsewhere_private.ew_invite_roles(),elsewhere_private.ew_document_role_guard() from public,anon,authenticated;
create function public.ew_my_trip_roles() returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_object_agg(p.trip_id,p.role),'{}'::jsonb) from public.participants p join public.trips t on t.id=p.trip_id where p.user_id=auth.uid() and p.active and t.deleted_at is null;
$$;
revoke all on function public.ew_my_trip_roles() from public,anon;
grant execute on function public.ew_my_trip_roles() to authenticated;
-- Users append pasted AI plans; only admins may replace an existing itinerary.
create function public.ew_commit_ai_plan(p_trip uuid,p_rows jsonb,p_transports jsonb,p_dates jsonb,p_checklist jsonb,p_theme text,p_version integer,p_content_version bigint,p_replace boolean default false)
returns void language plpgsql security definer set search_path='' as $$
declare t public.trips;
begin
  perform 1 from public.trips where id=p_trip for update;
  perform public.ew_require_member(p_trip);
  select * into t from public.trips where id=p_trip;
  if t.version is distinct from p_version or t.content_version is distinct from p_content_version then raise exception 'This trip changed. Reopen the import and review the latest plan.' using errcode='40001';end if;
  if p_replace then perform public.ew_require_admin(p_trip);end if;
  if p_theme is not null and p_theme not in ('classic','tropical','alpine','urban','woodland','desert','countryside','heritage','winter') then raise exception 'Choose a supported trip theme.';end if;
  if not t.maps_enabled then update public.trips set maps_enabled=true,version=version+1 where id=p_trip;end if;
  select * into t from public.trips where id=p_trip;
  if p_dates is not null then p_dates:=p_dates||jsonb_build_object('version',t.version);end if;
  if p_replace then perform public.ew_commit_plan_replacement(p_trip,p_rows,p_transports,p_dates,p_checklist,t.version,t.content_version);
  else perform public.ew_commit_plan_v4(p_trip,p_rows,p_transports,p_dates,p_checklist);end if;
  if p_theme is not null then
    select * into t from public.trips where id=p_trip;
    perform public.ew_save_trip_context(p_trip,t.version,jsonb_build_object('destination_profile',jsonb_build_object('environments','[]'::jsonb,'label','')||t.destination_profile||jsonb_build_object('theme',p_theme)));
  end if;
end $$;
revoke all on function public.ew_commit_ai_plan(uuid,jsonb,jsonb,jsonb,jsonb,text,integer,bigint,boolean) from public,anon;
grant execute on function public.ew_commit_ai_plan(uuid,jsonb,jsonb,jsonb,jsonb,text,integer,bigint,boolean) to authenticated;
notify pgrst,'reload schema';
commit;
