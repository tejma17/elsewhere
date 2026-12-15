-- Personal profile settings; profile photos are separate from Drive documents.
begin;
alter table public.profiles add column avatar_path text not null default '';
alter table public.profiles add column version integer not null default 1;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('profile-photos','profile-photos',false,5242880,array['image/jpeg','image/png','image/webp']);
create policy ew_profile_photo_read on storage.objects for select to authenticated
  using(bucket_id='profile-photos' and split_part(name,'/',1)=auth.uid()::text);
create policy ew_profile_photo_insert on storage.objects for insert to authenticated
  with check(bucket_id='profile-photos' and split_part(name,'/',1)=auth.uid()::text
    and name ~ ('^'||auth.uid()::text||'/[0-9a-f-]{36}\.(webp|png|jpg|jpeg)$'));
create policy ew_profile_photo_delete on storage.objects for delete to authenticated
  using(bucket_id='profile-photos' and split_part(name,'/',1)=auth.uid()::text);

create function public.ew_my_profile() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
  select to_jsonb(p) into result from public.profiles p where id=auth.uid();
  if result is null then raise exception 'Profile unavailable'; end if;
  return result;
end $$;
create function public.ew_update_profile(p_name text,p_version integer,p_avatar_path text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
  if length(trim(p_name)) not between 1 and 100 then raise exception 'Use a name between 1 and 100 characters'; end if;
  if p_avatar_path is not null and p_avatar_path<>'' then
    if split_part(p_avatar_path,'/',1)<>auth.uid()::text or not exists(
      select 1 from storage.objects where bucket_id='profile-photos' and name=p_avatar_path
      and coalesce((metadata->>'size')::bigint,0) between 1 and 5242880
      and metadata->>'mimetype' in ('image/jpeg','image/png','image/webp')
    ) then raise exception 'Upload your own profile photo first' using errcode='42501'; end if;
  end if;
  update public.profiles set display_name=trim(p_name),avatar_path=coalesce(p_avatar_path,avatar_path),version=version+1
    where id=auth.uid() and version=p_version returning to_jsonb(profiles.*) into result;
  if result is null then raise exception 'Your profile changed. Reopen it and review your edit.' using errcode='40001'; end if;
  return result;
end $$;
revoke all on function public.ew_my_profile(),public.ew_update_profile(text,integer,text) from public,anon;
grant execute on function public.ew_my_profile(),public.ew_update_profile(text,integer,text) to authenticated;

create or replace function public.ew_drive_service(p_action text,p_user uuid,p_id uuid default null,p_data jsonb default '{}') returns jsonb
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
  elsif p_action='account-remove' then
    delete from elsewhere_private.drive_accounts where user_id=p_user;
    return jsonb_build_object('connected',false);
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

do $$ begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') and not exists(
    select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='profiles'
  ) then alter publication supabase_realtime add table public.profiles; end if;
end $$;
commit;
