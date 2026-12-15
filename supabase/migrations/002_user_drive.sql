-- New uploads live in the uploader's Google Drive. Existing Supabase files
-- remain readable; this migration does not pretend to move their bytes.
alter table public.documents add column backend text not null default 'supabase'
  check (backend in ('supabase','drive'));

create table elsewhere_private.drive_accounts (
  user_id uuid primary key references public.profiles,
  google_sub text not null,
  encrypted_token text not null,
  folder_id text,
  updated_at timestamptz not null default now()
);
create table elsewhere_private.drive_files (
  document_id uuid primary key references public.documents on delete cascade,
  file_id text,
  lease_id uuid,
  lease_until timestamptz,
  operation text check (operation in ('upload','finish','delete'))
);
revoke all on elsewhere_private.drive_accounts,elsewhere_private.drive_files from public,anon,authenticated;

create or replace function public.ew_register_document(p_trip uuid,p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare i uuid:=gen_random_uuid(); path text;
begin
  perform public.ew_require_member(p_trip); path:=p_trip::text||'/'||i::text;
  insert into public.documents(id,trip_id,uploader_id,filename,mime,byte_size,path,kind,private,date,place_id,backend)
  values(i,p_trip,auth.uid(),p_data->>'filename',p_data->>'mime',(p_data->>'byte_size')::bigint,path,p_data->>'kind',coalesce((p_data->>'private')::boolean,false),nullif(p_data->>'date','')::date,nullif(p_data->>'place_id','')::uuid,'drive');
  return jsonb_build_object('id',i,'path',path,'backend','drive');
end $$;
create or replace function public.ew_finish_document(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.documents d set status='ready' where id=p_id and uploader_id=auth.uid() and backend='supabase' and exists(
    select 1 from storage.objects o where o.bucket_id='trip-documents' and o.name=d.path
    and (o.metadata->>'size')::bigint=d.byte_size and o.metadata->>'mimetype'=d.mime);
  if not found then raise exception 'Upload needs verification through the file service.'; end if;
end $$;
create or replace function public.ew_delete_document(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists(select 1 from public.documents where id=p_id and uploader_id=auth.uid() and backend='drive') then
    raise exception 'Delete this file through the file service first';
  end if;
  if exists(select 1 from public.documents d join storage.objects o on o.name=d.path and o.bucket_id='trip-documents' where d.id=p_id and d.uploader_id=auth.uid()) then raise exception 'Remove the stored file first'; end if;
  delete from public.documents where id=p_id and uploader_id=auth.uid() and backend='supabase';
  if not found then raise exception 'Only the uploader can delete this file' using errcode='42501'; end if;
end $$;
drop policy ew_files_upload on storage.objects;
create policy ew_files_upload on storage.objects for insert to authenticated with check(bucket_id='trip-documents' and exists(
  select 1 from public.documents d where d.path=name and d.uploader_id=auth.uid() and d.status='pending' and d.backend='supabase' and public.ew_is_member(d.trip_id)));

-- Only the managed function calls this RPC. p_user is obtained by verifying the
-- caller's session with Supabase Auth, never from a browser-supplied user ID.
-- Google IDs, encrypted tokens, and operation leases never enter public rows.
create function public.ew_drive_service(p_action text,p_user uuid,p_id uuid default null,p_data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d public.documents; a elsewhere_private.drive_accounts; f elsewhere_private.drive_files;
begin
  if p_user is null or not exists(select 1 from public.profiles where id=p_user) then raise exception 'Sign in required' using errcode='42501'; end if;
  if p_action='account-get' then
    select * into a from elsewhere_private.drive_accounts where user_id=p_user;
    return case when found then to_jsonb(a) else null end;
  elsif p_action='account-put' then
    if length(p_data->>'google_sub') not between 1 and 255 or length(p_data->>'encrypted_token') not between 30 and 16000 then raise exception 'Invalid Drive connection'; end if;
    insert into elsewhere_private.drive_accounts(user_id,google_sub,encrypted_token)
      values(p_user,p_data->>'google_sub',p_data->>'encrypted_token')
      on conflict(user_id) do update set encrypted_token=excluded.encrypted_token,updated_at=now()
      where elsewhere_private.drive_accounts.google_sub=excluded.google_sub;
    if not found then raise exception 'Reconnect the same Google account used for your uploads'; end if;
    return jsonb_build_object('connected',true);
  elsif p_action='folder' then
    update elsewhere_private.drive_accounts set folder_id=p_data->>'folder_id' where user_id=p_user;
    return '{}';
  end if;
  select * into d from public.documents where id=p_id and backend='drive' for update;
  if not found then raise exception 'File unavailable' using errcode='42501'; end if;
  if d.uploader_id<>p_user and not (p_action='read' and d.status='ready' and not d.private and exists(
    select 1 from public.participants where trip_id=d.trip_id and user_id=p_user and active)) then
    raise exception 'File unavailable' using errcode='42501';
  end if;
  select * into f from elsewhere_private.drive_files where document_id=p_id;
  if p_action='read' then
    if d.status<>'ready' or f.file_id is null then raise exception 'Upload is incomplete'; end if;
    return jsonb_build_object('document',to_jsonb(d),'file_id',f.file_id);
  elsif p_action='claim' then
    if coalesce(p_data->>'operation','') not in ('upload','finish','delete') or p_data->>'lease_id' is null then raise exception 'Invalid operation'; end if;
    if f.lease_until>now() then raise exception 'This upload is still being processed. Wait a few minutes, then try again.' using errcode='40001'; end if;
    if p_data->>'operation'='upload' and d.status='ready' then raise exception 'This upload is already complete'; end if;
    if p_data->>'operation'='upload' and not exists(select 1 from public.participants where trip_id=d.trip_id and user_id=p_user and active) then raise exception 'Rejoin the trip before uploading' using errcode='42501'; end if;
    insert into elsewhere_private.drive_files(document_id,file_id,lease_id,lease_until,operation)
      values(p_id,nullif(p_data->>'file_id',''),(p_data->>'lease_id')::uuid,now()+interval '5 minutes',p_data->>'operation')
      on conflict(document_id) do update set file_id=coalesce(elsewhere_private.drive_files.file_id,excluded.file_id),lease_id=excluded.lease_id,lease_until=excluded.lease_until,operation=excluded.operation
      returning * into f;
    return jsonb_build_object('document',to_jsonb(d),'file_id',f.file_id);
  end if;
  if f.lease_id is null or p_data->>'lease_id' is null or f.lease_id<>(p_data->>'lease_id')::uuid or f.lease_until<=now() then raise exception 'Upload changed. Refresh and try again.' using errcode='40001'; end if;
  if p_action='complete' then
    if f.operation not in ('upload','finish') or p_data->>'size' is null or p_data->>'mime' is null or (p_data->>'size')::bigint<>d.byte_size or p_data->>'mime'<>d.mime then raise exception 'Upload size or type did not match'; end if;
    update public.documents set status='ready' where id=p_id;
  elsif p_action='delete-complete' then
    if f.operation<>'delete' then raise exception 'Invalid operation'; end if;
    delete from public.documents where id=p_id;
    return '{}';
  elsif p_action<>'release' then raise exception 'Unknown file operation';
  end if;
  update elsewhere_private.drive_files set lease_id=null,lease_until=null,operation=null where document_id=p_id;
  return '{}';
end $$;
revoke all on function public.ew_drive_service(text,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.ew_drive_service(text,uuid,uuid,jsonb) to service_role;
