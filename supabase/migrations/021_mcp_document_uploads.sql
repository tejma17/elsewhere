-- Short-lived, single-document upload capabilities. No bytes or plain tokens
-- are stored here. Browser/AI UI uploads still use the uploader's own Drive.
begin;
create table elsewhere_private.mcp_uploads (
  user_id uuid not null references auth.users on delete cascade,
  operation_id uuid not null,
  trip_id uuid not null references public.trips on delete cascade,
  document_id uuid references public.documents on delete set null,
  fingerprint bytea not null,
  token_hash bytea unique,
  expires_at timestamptz not null default now()+interval '10 minutes',
  target_kind text check(target_kind in ('place','transport')),
  target_id uuid,
  result jsonb,
  primary key(user_id,operation_id),
  check((target_kind is null)=(target_id is null))
);
revoke all on elsewhere_private.mcp_uploads from public,anon,authenticated;

create function public.ew_mcp_begin_document_upload(p_operation uuid,p_trip uuid,p_data jsonb,p_kind text default null,p_target uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare intent elsewhere_private.mcp_uploads; fingerprint bytea; token text; doc jsonb;
begin
  perform public.ew_require_member(p_trip);
  if p_operation is null or jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>4000
    or (p_kind is null)<>(p_target is null) or p_kind not in ('place','transport') then raise exception 'Choose a valid file and attachment target.'; end if;
  if not exists(select 1 from elsewhere_private.drive_accounts where user_id=auth.uid()) then raise exception 'Reconnect Google Drive in elsewhere before uploading.'; end if;
  if p_kind='place' and not exists(select 1 from public.places where id=p_target and trip_id=p_trip and not deleted)
    or p_kind='transport' and not exists(select 1 from public.transports where id=p_target and trip_id=p_trip and not deleted) then raise exception 'This attachment target is no longer available.'; end if;
  fingerprint:=sha256(convert_to(jsonb_build_array(p_trip,p_data,p_kind,p_target)::text,'UTF8'));
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||':upload:'||p_operation::text,0));
  select * into intent from elsewhere_private.mcp_uploads where user_id=auth.uid() and operation_id=p_operation for update;
  if found then
    if intent.fingerprint<>fingerprint then raise exception 'This upload changed. Start a new upload for a different file.' using errcode='40001'; end if;
    if intent.document_id is null then return jsonb_build_object('status','removed','note','This upload was removed. Start a new upload only if you want to add it again.'); end if;
    if intent.result is not null then return intent.result; end if;
  else
    doc:=public.ew_register_document(p_trip,p_data||jsonb_build_object('place_id',null));
    insert into elsewhere_private.mcp_uploads(user_id,operation_id,trip_id,document_id,fingerprint,target_kind,target_id)
      values(auth.uid(),p_operation,p_trip,(doc->>'id')::uuid,fingerprint,p_kind,p_target) returning * into intent;
  end if;
  token:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
  update elsewhere_private.mcp_uploads set token_hash=sha256(convert_to(token,'UTF8')),expires_at=now()+interval '10 minutes'
    where user_id=auth.uid() and operation_id=p_operation;
  return jsonb_build_object('status','upload_ready','document_id',intent.document_id,'upload_token',token,'expires_in',600);
end $$;

create function public.ew_mcp_document_upload_service(p_token text,p_action text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare intent elsewhere_private.mcp_uploads; doc public.documents; google_sub text; completed_result jsonb; revision integer; n integer;
begin
  if length(p_token)<>64 or p_token !~ '^[a-f0-9]+$' or p_action not in ('authorize','finish') then raise exception 'This upload link is invalid or expired.' using errcode='42501'; end if;
  select * into intent from elsewhere_private.mcp_uploads where token_hash=sha256(convert_to(p_token,'UTF8')) for update;
  if not found or intent.expires_at<now() then raise exception 'This upload link expired. Retry from the upload panel.' using errcode='42501'; end if;
  if not exists(select 1 from public.participants p join public.trips t on t.id=p.trip_id where p.trip_id=intent.trip_id and p.user_id=intent.user_id and p.active and t.deleted_at is null)
    then raise exception 'This trip is no longer available.' using errcode='42501'; end if;
  select * into doc from public.documents where id=intent.document_id and uploader_id=intent.user_id and trip_id=intent.trip_id and backend='drive';
  if not found then raise exception 'This upload is no longer available.' using errcode='42501'; end if;
  if intent.result is not null then return jsonb_build_object('completed',true,'result',intent.result); end if;
  if p_action='authorize' then
    select a.google_sub into google_sub from elsewhere_private.drive_accounts a where a.user_id=intent.user_id;
    if google_sub is null then raise exception 'Reconnect Google Drive in elsewhere before uploading.'; end if;
    return jsonb_build_object('user_id',intent.user_id,'google_sub',google_sub,'document_id',doc.id,'ready',doc.status='ready');
  end if;
  if doc.status<>'ready' then raise exception 'The file has not finished uploading. Retry from the upload panel.'; end if;
  -- Additive linking holds the target lock. Concurrent additions are preserved.
  if intent.target_kind='place' then
    select attachment_version into revision from public.places where id=intent.target_id and trip_id=intent.trip_id and not deleted for update;
  elsif intent.target_kind='transport' then
    select attachment_version into revision from public.transports where id=intent.target_id and trip_id=intent.trip_id and not deleted for update;
  end if;
  if revision is not null then
    select count(distinct document_id) into n from (
      select l.document_id from public.document_links l where l.trip_id=intent.trip_id and ((intent.target_kind='place' and l.place_id=intent.target_id) or (intent.target_kind='transport' and l.transport_id=intent.target_id))
      union select d.id from public.documents d where intent.target_kind='place' and d.trip_id=intent.trip_id and d.place_id=intent.target_id and d.status='ready'
      union select doc.id
    ) links;
    if n<=12 then
      insert into public.document_links(trip_id,document_id,place_id,transport_id)
        values(intent.trip_id,doc.id,case when intent.target_kind='place' then intent.target_id end,case when intent.target_kind='transport' then intent.target_id end) on conflict do nothing;
      if intent.target_kind='place' then update public.places set attachment_version=attachment_version+1 where id=intent.target_id;
      else update public.transports set attachment_version=attachment_version+1 where id=intent.target_id; end if;
    else revision:=null; end if;
  end if;
  completed_result:=jsonb_build_object('status',case when intent.target_id is null or revision is not null then 'saved' else 'uploaded_not_attached' end,'document_id',doc.id,'trip_id',intent.trip_id,'filename',doc.filename,'private',doc.private,'attached',revision is not null,
    'note',case when intent.target_id is not null and revision is null then 'File saved in Documents. The target is unavailable or has 12 attachments; choose where to attach it again.' else 'File saved in your Google Drive.' end);
  update elsewhere_private.mcp_uploads set result=completed_result where user_id=intent.user_id and operation_id=intent.operation_id;
  return completed_result;
end $$;

create function public.ew_mcp_document_upload_status(p_operation uuid) returns jsonb
language sql security definer set search_path='' as $$
  select coalesce((select case when u.document_id is null then jsonb_build_object('status','removed','trip_id',u.trip_id) else coalesce(u.result,jsonb_build_object('status','upload_pending','document_id',u.document_id,'trip_id',u.trip_id)) end from elsewhere_private.mcp_uploads u where u.user_id=auth.uid() and u.operation_id=p_operation),'{}'::jsonb)
$$;
revoke all on function public.ew_mcp_begin_document_upload(uuid,uuid,jsonb,text,uuid),public.ew_mcp_document_upload_service(text,text),public.ew_mcp_document_upload_status(uuid) from public,anon,authenticated;
grant execute on function public.ew_mcp_begin_document_upload(uuid,uuid,jsonb,text,uuid),public.ew_mcp_document_upload_status(uuid) to authenticated;
grant execute on function public.ew_mcp_document_upload_service(text,text) to service_role;
commit;
