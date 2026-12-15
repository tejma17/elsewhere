-- Explicit trip themes and missing trip-management tools. No new permissions.
begin;
alter table elsewhere_private.itinerary_shares add column version integer not null default 1;
create function elsewhere_private.ew_share_revision() returns trigger language plpgsql set search_path='' as $$
begin
  new.version:=old.version+case when row(new.enabled,new.token,new.slug) is distinct from row(old.enabled,old.token,old.slug) then 1 else 0 end;
  return new;
end $$;
create trigger ew_share_revision before update on elsewhere_private.itinerary_shares for each row execute function elsewhere_private.ew_share_revision();
revoke all on function elsewhere_private.ew_share_revision() from public,anon,authenticated;
alter function public.ew_itinerary_share(uuid,boolean,boolean) rename to ew_itinerary_share_before_revision;
revoke all on function public.ew_itinerary_share_before_revision(uuid,boolean,boolean) from public,anon,authenticated;
create function public.ew_itinerary_share(p_trip uuid,p_enabled boolean default null,p_rotate boolean default false) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; revision integer;
begin
  result:=public.ew_itinerary_share_before_revision(p_trip,p_enabled,p_rotate);
  select version into revision from elsewhere_private.itinerary_shares where trip_id=p_trip;
  return result||jsonb_build_object('version',coalesce(revision,0));
end $$;
revoke all on function public.ew_itinerary_share(uuid,boolean,boolean) from public,anon;
grant execute on function public.ew_itinerary_share(uuid,boolean,boolean) to authenticated;

-- Apply a reviewed AI theme and its imported plan in one transaction.
create function public.ew_commit_plan_with_theme(p_trip uuid,p_rows jsonb,p_transports jsonb,p_dates jsonb,p_checklist jsonb,p_theme text,p_version integer,p_content_version bigint,p_replace boolean default false)
returns void language plpgsql security definer set search_path='' as $$
declare t public.trips;
begin
  perform public.ew_require_member(p_trip);
  select * into t from public.trips where id=p_trip for update;
  perform public.ew_require_member(p_trip);
  if t.version is distinct from p_version or t.content_version is distinct from p_content_version then raise exception 'This trip changed. Reopen the import and review the latest itinerary before saving.' using errcode='40001';end if;
  if p_theme is null or p_theme not in ('classic','tropical','alpine','urban','woodland','desert','countryside','heritage','winter') then raise exception 'Choose a supported trip theme.';end if;
  if p_replace then perform public.ew_commit_plan_replacement(p_trip,p_rows,p_transports,p_dates,p_checklist,p_version,p_content_version);
  else perform public.ew_commit_plan_v4(p_trip,p_rows,p_transports,p_dates,p_checklist);end if;
  select * into t from public.trips where id=p_trip;
  perform public.ew_save_trip_context(p_trip,t.version,jsonb_build_object('destination_profile',jsonb_build_object('environments','[]'::jsonb,'label','')||t.destination_profile||jsonb_build_object('theme',p_theme)));
end $$;
revoke all on function public.ew_commit_plan_with_theme(uuid,jsonb,jsonb,jsonb,jsonb,text,integer,bigint,boolean) from public,anon;
grant execute on function public.ew_commit_plan_with_theme(uuid,jsonb,jsonb,jsonb,jsonb,text,integer,bigint,boolean) to authenticated;

alter function public.ew_mcp_write(uuid,text,uuid,jsonb,uuid,integer) rename to ew_mcp_write_before_trip_tools;
revoke all on function public.ew_mcp_write_before_trip_tools(uuid,text,uuid,jsonb,uuid,integer) from public,anon,authenticated;
create function public.ew_mcp_write(p_operation uuid,p_action text,p_trip uuid,p_data jsonb,p_id uuid default null,p_version integer default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare receipt elsewhere_private.mcp_receipts; fingerprint bytea; result jsonb; context jsonb; t public.trips; target uuid; doc jsonb; revision integer; task public.checklist_items; request uuid;
begin
  if p_action not in ('set_itinerary_sharing','update_document','review_guest_request','enable_invitation')
    and not (p_action in ('create_trip','update_trip','import_itinerary') and p_data ? 'theme')
    and not (p_action='prepare_removal' and coalesce(p_data->>'kind','')='checklist') then
    return public.ew_mcp_write_before_trip_tools(p_operation,p_action,p_trip,p_data,p_id,p_version);
  end if;
  if auth.uid() is null then raise exception 'Sign in to connect your account.' using errcode='42501';end if;
  if p_operation is null or jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>300000 then raise exception 'Provide a valid operation and supported details.';end if;
  fingerprint:=sha256(convert_to(case when p_data ? '_mcp_tool' then jsonb_build_array(p_data->'_mcp_tool',p_data->'_mcp_arguments') else jsonb_build_array(p_action,p_trip,p_data,p_id,p_version) end::text,'UTF8'));
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||':'||p_operation::text,0));
  select * into receipt from elsewhere_private.mcp_receipts where user_id=auth.uid() and operation_id=p_operation;
  if found then
    if receipt.fingerprint<>fingerprint then raise exception 'This request ID was already used for different details. Review before sending a new request.' using errcode='40001';end if;
    return receipt.result;
  end if;
  if p_action in ('create_trip','update_trip','import_itinerary') then
    if jsonb_typeof(p_data->'theme') is distinct from 'string' or p_data->>'theme' not in ('classic','tropical','alpine','urban','woodland','desert','countryside','heritage','winter') then raise exception 'Choose a supported trip theme.';end if;
    result:=public.ew_mcp_write_before_trip_tools(p_operation,p_action,p_trip,p_data,p_id,p_version);
    target:=case when p_action='create_trip' then (result->>'id')::uuid else p_trip end;
    select * into t from public.trips where id=target for update;
    context:=public.ew_save_trip_context(target,t.version,jsonb_build_object('destination_profile',jsonb_build_object('environments','[]'::jsonb,'label','')||t.destination_profile||jsonb_build_object('theme',p_data->>'theme')));
    result:=result||jsonb_build_object('theme',p_data->>'theme','version',context->'version');
    context:=result;
    update elsewhere_private.mcp_receipts set result=context where user_id=auth.uid() and operation_id=p_operation;
    return result;
  end if;
  perform public.ew_require_member(p_trip);
  select * into t from public.trips where id=p_trip for update;
  perform public.ew_require_member(p_trip);
  case p_action
    when 'set_itinerary_sharing' then
      if jsonb_typeof(p_data->'enabled') is distinct from 'boolean' or jsonb_typeof(p_data->'rotate') is distinct from 'boolean' then raise exception 'Choose the sharing change.';end if;
      if t.archived and (p_data->>'enabled')::boolean then raise exception 'Restore this trip before sharing it.';end if;
      select version into revision from elsewhere_private.itinerary_shares where trip_id=p_trip;
      if coalesce(revision,0) is distinct from (p_data->>'sharing_version')::integer then raise exception 'Sharing settings changed. Read the current link before editing.' using errcode='40001';end if;
      result:=public.ew_itinerary_share(p_trip,(p_data->>'enabled')::boolean,(p_data->>'rotate')::boolean);
    when 'update_document' then
      if not exists(select 1 from public.documents where id=p_id and trip_id=p_trip and uploader_id=auth.uid()) then raise exception 'Only the uploader can edit this document.' using errcode='42501';end if;
      doc:=public.ew_update_document(p_id,p_version,p_data);
      select jsonb_object_agg(key,value) into doc from jsonb_each(doc) where key in ('id','filename','kind','date','place_id','private','uploader_id','mime','byte_size','version');
      result:=jsonb_build_object('document',doc,'status','saved');
    when 'review_guest_request' then
      if jsonb_typeof(p_data->'approve') is distinct from 'boolean' then raise exception 'Choose Approve or Decline.';end if;
      perform public.ew_review_guest(p_trip,p_id,(p_data->>'approve')::boolean);
      result:=jsonb_build_object('id',p_id,'status',case when (p_data->>'approve')::boolean then 'approved' else 'rejected' end,'access','itinerary_only');
    when 'enable_invitation' then
      result:=public.ew_invitation(p_trip,false,true,(p_data->>'invitation_version')::integer);
    when 'prepare_removal' then
      if p_data->>'action' not in ('remove_record','restore_record') or p_data->>'action' is null then raise exception 'Choose a supported checklist change.';end if;
      select * into task from public.checklist_items where id=p_id and trip_id=p_trip for update;
      if not found then raise exception 'This checklist item is unavailable.' using errcode='42501';end if;
      if task.version is distinct from p_version then raise exception 'This checklist changed. Reload it before reviewing.' using errcode='40001';end if;
      insert into elsewhere_private.mcp_reviews(user_id,trip_id,action,data,summary) values(auth.uid(),p_trip,p_data->>'action',p_data||jsonb_build_object('record_id',p_id,'record_version',p_version,'trip_version',t.version,'content_version',t.content_version),jsonb_build_object('trip_name',t.name,'record_name',task.title,'kind','checklist')) returning id into request;
      result:=jsonb_build_object('review_id',request,'status','needs_user_confirmation','expires_in_seconds',900);
  end case;
  insert into elsewhere_private.mcp_receipts(user_id,operation_id,fingerprint,result) values(auth.uid(),p_operation,fingerprint,result);
  return result;
end $$;
revoke all on function public.ew_mcp_write(uuid,text,uuid,jsonb,uuid,integer) from public,anon;
grant execute on function public.ew_mcp_write(uuid,text,uuid,jsonb,uuid,integer) to authenticated;

alter function public.ew_mcp_review(uuid,text) rename to ew_mcp_review_before_trip_tools;
revoke all on function public.ew_mcp_review_before_trip_tools(uuid,text) from public,anon,authenticated;
create function public.ew_mcp_review(p_request uuid,p_decision text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare r elsewhere_private.mcp_reviews; t public.trips;
begin
  select * into r from elsewhere_private.mcp_reviews where id=p_request and user_id=auth.uid();
  if not found or r.data->>'kind' is distinct from 'checklist' then return public.ew_mcp_review_before_trip_tools(p_request,p_decision);end if;
  if nullif(auth.jwt()->>'client_id','') is not null then raise exception 'Open this review in elsewhere and confirm it yourself.' using errcode='42501';end if;
  select * into r from elsewhere_private.mcp_reviews where id=p_request and user_id=auth.uid() for update;
  if p_decision is null then return jsonb_build_object('id',r.id,'trip_id',r.trip_id,'action',r.action,'summary',r.summary,'status',r.status,'expires_at',r.expires_at);end if;
  if p_decision not in ('confirm','cancel') then raise exception 'Choose Confirm or Cancel.';end if;
  if r.status<>'pending' then return jsonb_build_object('status',r.status,'trip_id',r.trip_id);end if;
  if p_decision='cancel' then update elsewhere_private.mcp_reviews set status='cancelled' where id=r.id;return jsonb_build_object('status','cancelled','trip_id',r.trip_id);end if;
  if r.expires_at<now() then raise exception 'This review expired. Ask your AI for a fresh one.';end if;
  perform public.ew_require_member(r.trip_id);
  select * into t from public.trips where id=r.trip_id for update;
  if t.version is distinct from (r.data->>'trip_version')::integer or t.content_version is distinct from (r.data->>'content_version')::bigint then raise exception 'This trip changed. Ask for a fresh review.' using errcode='40001';end if;
  perform public.ew_save_checklist(r.trip_id,jsonb_build_object('deleted',r.action='remove_record'),(r.data->>'record_id')::uuid,(r.data->>'record_version')::integer);
  update elsewhere_private.mcp_reviews set status='completed',result=jsonb_build_object('status','completed','trip_id',r.trip_id) where id=r.id;
  return jsonb_build_object('status','completed','trip_id',r.trip_id);
end $$;
revoke all on function public.ew_mcp_review(uuid,text) from public,anon;
grant execute on function public.ew_mcp_review(uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;
