-- MCP writes reuse the website's atomic functions, membership and audit rules.
-- No provider keys, OAuth credentials or file bytes are stored here.
begin;
create table elsewhere_private.mcp_receipts (
  user_id uuid not null references auth.users on delete cascade,
  operation_id uuid not null,
  fingerprint bytea not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key(user_id,operation_id)
);
create table elsewhere_private.mcp_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  trip_id uuid not null references public.trips on delete cascade,
  action text not null check(action in ('delete_trip','remove_record','restore_record','reset_itinerary','reset_places','clear_trip','leave_trip','rotate_invitation','disable_invitation')),
  data jsonb not null,
  summary jsonb not null,
  status text not null default 'pending' check(status in ('pending','completed','cancelled')),
  result jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now()+interval '15 minutes'
);
create index ew_mcp_review_owner on elsewhere_private.mcp_reviews(user_id,created_at);
create table elsewhere_private.mcp_usage (
  user_id uuid not null references auth.users on delete cascade,
  minute timestamptz not null,
  calls integer not null,
  primary key(user_id,minute)
);
revoke all on elsewhere_private.mcp_receipts,elsewhere_private.mcp_reviews,elsewhere_private.mcp_usage from public,anon,authenticated;

create function public.ew_mcp_reserve() returns void
language plpgsql security definer set search_path='' as $$
declare used integer;
begin
  if auth.uid() is null then raise exception 'Sign in to connect your account.' using errcode='42501'; end if;
  insert into elsewhere_private.mcp_usage values(auth.uid(),date_trunc('minute',now()),1)
    on conflict(user_id,minute) do update set calls=elsewhere_private.mcp_usage.calls+1 returning calls into used;
  if used>30 then raise exception 'Too many requests. Wait a minute and try again.' using errcode='P0001'; end if;
  delete from elsewhere_private.mcp_usage where user_id=auth.uid() and minute<now()-interval '1 day';
end $$;

create function public.ew_mcp_write(p_operation uuid,p_action text,p_trip uuid,p_data jsonb,p_id uuid default null,p_version integer default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare fingerprint bytea; receipt elsewhere_private.mcp_receipts; result jsonb;
  result_id uuid; revision integer; t public.trips; review_id uuid; counts jsonb;
  record_version integer; record_title text; reset_info jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in to connect your account.' using errcode='42501'; end if;
  if p_operation is null or jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>300000 then raise exception 'Provide a valid operation and supported details.'; end if;
  fingerprint:=sha256(convert_to(case when p_data ? '_mcp_tool' then jsonb_build_array(p_data->'_mcp_tool',p_data->'_mcp_arguments') else jsonb_build_array(p_action,p_trip,p_data,p_id,p_version) end::text,'UTF8'));
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||':'||p_operation::text,0));
  select * into receipt from elsewhere_private.mcp_receipts where user_id=auth.uid() and operation_id=p_operation;
  if found then
    if receipt.fingerprint<>fingerprint then raise exception 'This request ID was already used for different details. Review before sending a new request.' using errcode='40001'; end if;
    return receipt.result;
  end if;
  if p_action not in ('create_trip','join_trip') then
    perform public.ew_require_member(p_trip);
    perform 1 from public.trips where id=p_trip for update;
    perform public.ew_require_member(p_trip);
  end if;
  case p_action
    when 'create_trip' then result_id:=public.ew_save_trip_design(p_data);
    when 'update_trip' then result_id:=public.ew_save_trip_design(p_data,p_trip,p_version);
    when 'save_place' then result_id:=public.ew_save_place(p_trip,p_data,p_id,p_version);
    when 'save_stop' then result_id:=public.ew_save_entry(p_trip,p_data,p_id,p_version);
    when 'save_transport' then result_id:=public.ew_save_transport(p_trip,p_data,p_id,p_version);
    when 'save_day' then
      perform public.ew_save_day(p_trip,(p_data->>'date')::date,p_version,p_data->>'timezone',p_data->>'notes');
    when 'move_stop' then
      perform public.ew_move_entry(p_trip,p_id,p_version,p_data->'entry',
        array(select (r->>'id')::uuid from jsonb_array_elements(p_data->'rows') r),
        array(select (r->>'version')::integer from jsonb_array_elements(p_data->'rows') r));
    when 'import_itinerary' then
      -- Fixed-calendar import; caller must refresh after any shared edit.
      select * into t from public.trips where id=p_trip;
      if t.content_version is distinct from (p_data->>'content_version')::bigint or t.version is distinct from p_version then
        raise exception 'The trip changed. Review the latest itinerary before importing.' using errcode='40001';
      end if;
      perform public.ew_commit_plan_v2(p_trip,p_data->'rows',p_data->'transports');
    when 'save_expense' then
      select * into t from public.trips where id=p_trip;
      if t.finance_epoch is distinct from (p_data->>'finance_epoch')::integer then raise exception 'The expenses were reset. Read the latest ledger before saving.' using errcode='40001'; end if;
      result_id:=public.ew_save_expense(p_trip,p_data||jsonb_build_object('client_id',p_id),case when p_version is null then null else p_id end,p_version);
    when 'record_settlement' then
      select * into t from public.trips where id=p_trip;
      if t.finance_epoch is distinct from (p_data->>'finance_epoch')::integer then raise exception 'The expenses were reset. Read the latest ledger before saving.' using errcode='40001'; end if;
      result_id:=public.ew_save_settlement(p_trip,p_data||jsonb_build_object('client_id',p_id));
    when 'link_documents' then
      revision:=public.ew_save_document_links(p_trip,p_data->>'kind',p_id,
        array(select value::uuid from jsonb_array_elements_text(p_data->'document_ids')),p_version);
    when 'join_trip' then result:=public.ew_join_trip(p_data->>'code');
    when 'review_join_request' then perform public.ew_review_join(p_trip,p_id,(p_data->>'approve')::boolean);
    when 'prepare_removal' then
      select * into t from public.trips where id=p_trip;
      if p_data->>'action' not in ('delete_trip','remove_record','restore_record','reset_itinerary','reset_places','clear_trip','leave_trip','rotate_invitation','disable_invitation') or p_data->>'action' is null then raise exception 'Choose a supported change.'; end if;
      if p_data->>'action' in ('remove_record','restore_record') then
        case p_data->>'kind'
          when 'entries' then select version,coalesce((select title from public.places where id=e.place_id),'Visit') into record_version,record_title from public.entries e where id=p_id and trip_id=p_trip;
          when 'places' then select version,title into record_version,record_title from public.places where id=p_id and trip_id=p_trip;
          when 'transports' then select version,coalesce(nullif(service,''),mode) into record_version,record_title from public.transports where id=p_id and trip_id=p_trip;
          when 'expenses' then select version,title into record_version,record_title from public.expenses where id=p_id and trip_id=p_trip and reset_at is null;
          when 'settlements' then
            select version,'Recorded settlement' into record_version,record_title from public.settlements where id=p_id and trip_id=p_trip and reset_at is null and auth.uid() in (from_id,to_id);
          else raise exception 'Choose a supported record type.';
        end case;
        if record_version is null then raise exception 'This item is unavailable, or you do not have permission.' using errcode='42501'; end if;
        if record_version is distinct from p_version then raise exception 'This item changed. Reload it before reviewing the change.' using errcode='40001'; end if;
      end if;
      if p_data->>'action' in ('reset_itinerary','reset_places','clear_trip') then
        reset_info:=public.ew_preview_trip_reset(p_trip,case p_data->>'action' when 'reset_itinerary' then 'itinerary' when 'reset_places' then 'places' else 'all' end);
        counts:=reset_info->'counts';
      end if;
      insert into elsewhere_private.mcp_reviews(user_id,trip_id,action,data,summary)
        values(auth.uid(),p_trip,p_data->>'action',p_data||jsonb_build_object('record_id',p_id,'record_version',p_version,'trip_version',t.version,'content_version',t.content_version,'reset_token',reset_info->>'token'),
          jsonb_build_object('trip_name',t.name,'record_name',record_title,'counts',counts,'kind',p_data->>'kind')) returning id into review_id;
      result:=jsonb_build_object('review_id',review_id,'status','needs_user_confirmation','expires_in_seconds',900);
    else raise exception 'This action is not available through the connector.';
  end case;
  result:=coalesce(result,jsonb_build_object('id',result_id,'attachment_version',revision,'status','saved'));
  insert into elsewhere_private.mcp_receipts(user_id,operation_id,fingerprint,result) values(auth.uid(),p_operation,fingerprint,result);
  return result;
end $$;

create function public.ew_mcp_receipt(p_operation uuid,p_tool text default null,p_arguments jsonb default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r elsewhere_private.mcp_receipts; review_status text;
begin
  select * into r from elsewhere_private.mcp_receipts where user_id=auth.uid() and operation_id=p_operation;
  if not found then return '{}'::jsonb; end if;
  if p_tool is not null and r.fingerprint<>sha256(convert_to(jsonb_build_array(p_tool,p_arguments)::text,'UTF8')) then
    raise exception 'This request ID was already used for different details. Review before sending a new request.' using errcode='40001';
  end if;
  if r.result ? 'review_id' then
    select status into review_status from elsewhere_private.mcp_reviews where id=(r.result->>'review_id')::uuid and user_id=auth.uid();
    if review_status in ('completed','cancelled') then return r.result||jsonb_build_object('status',review_status); end if;
  end if;
  return r.result;
end;
$$;

create function public.ew_mcp_review(p_request uuid,p_decision text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r elsewhere_private.mcp_reviews; t public.trips; kind text; answer jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in to review this change.' using errcode='42501'; end if;
  -- The AI's delegated token cannot approve its own destructive requests.
  if nullif(auth.jwt()->>'client_id','') is not null then raise exception 'Open this review in elsewhere and confirm it yourself.' using errcode='42501'; end if;
  select * into r from elsewhere_private.mcp_reviews where id=p_request and user_id=auth.uid() for update;
  if not found then raise exception 'This review is unavailable, or belongs to another account.' using errcode='42501'; end if;
  if p_decision is not null and p_decision not in ('confirm','cancel') then raise exception 'Choose Confirm or Cancel.'; end if;
  if p_decision is null then return jsonb_build_object('id',r.id,'trip_id',r.trip_id,'action',r.action,'summary',r.summary,'status',r.status,'expires_at',r.expires_at); end if;
  if r.status<>'pending' then return jsonb_build_object('status',r.status,'trip_id',r.trip_id); end if;
  if p_decision='cancel' then
    update elsewhere_private.mcp_reviews set status='cancelled' where id=r.id;
    return jsonb_build_object('status','cancelled','trip_id',r.trip_id);
  end if;
  if r.expires_at<now() then raise exception 'This review expired. Ask your AI to prepare a fresh one.'; end if;
  perform public.ew_require_member(r.trip_id);
  select * into t from public.trips where id=r.trip_id for update;
  perform public.ew_require_member(r.trip_id);
  if t.version is distinct from (r.data->>'trip_version')::integer or t.content_version is distinct from (r.data->>'content_version')::bigint then
    raise exception 'This trip changed after the review was prepared. Ask for a fresh review.' using errcode='40001';
  end if;
  case r.action
    when 'delete_trip' then perform public.ew_delete_trip(r.trip_id,t.version,t.content_version);
    when 'remove_record','restore_record' then
      kind:=r.data->>'kind';
      if kind='transports' then perform public.ew_set_transport_deleted(r.trip_id,(r.data->>'record_id')::uuid,(r.data->>'record_version')::integer,r.action='remove_record');
      else perform public.ew_set_deleted(r.trip_id,kind,(r.data->>'record_id')::uuid,(r.data->>'record_version')::integer,r.action='remove_record'); end if;
    when 'reset_itinerary','reset_places','clear_trip' then
      perform public.ew_reset_trip(r.trip_id,case r.action when 'reset_itinerary' then 'itinerary' when 'reset_places' then 'places' else 'all' end,r.data->>'reset_token');
    when 'leave_trip' then perform public.ew_leave_trip(r.trip_id);
    when 'rotate_invitation','disable_invitation' then
      perform public.ew_invitation(r.trip_id,r.action='rotate_invitation',case when r.action='disable_invitation' then false else null end,(r.data->>'invitation_version')::integer);
    else raise exception 'This action is not available.';
  end case;
  update elsewhere_private.mcp_reviews set status='completed',result=jsonb_build_object('status','completed') where id=r.id;
  return jsonb_build_object('status','completed','trip_id',r.trip_id);
end $$;
revoke all on function public.ew_mcp_reserve(),public.ew_mcp_write(uuid,text,uuid,jsonb,uuid,integer),public.ew_mcp_receipt(uuid,text,jsonb),public.ew_mcp_review(uuid,text) from public,anon;
grant execute on function public.ew_mcp_reserve(),public.ew_mcp_write(uuid,text,uuid,jsonb,uuid,integer),public.ew_mcp_receipt(uuid,text,jsonb),public.ew_mcp_review(uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;
