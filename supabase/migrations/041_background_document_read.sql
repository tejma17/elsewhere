-- Background Drive conversion/OCR. Existing shared-file access checks remain.
begin;
alter table elsewhere_private.document_text drop constraint document_text_method_check;
alter table elsewhere_private.document_text add constraint document_text_method_check check(method in ('pdf','docx','ocr','pdf+ocr','drive'));
alter table elsewhere_private.document_text alter column pages drop not null;

create or replace function public.ew_document_read_service(p_token text,p_action text,p_data jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare s elsewhere_private.document_read_sessions; d public.documents; pages integer;
begin
  if p_token is null or p_token !~ '^[a-f0-9]{64}$' or p_action is null or p_action not in ('authorize','save') then raise exception 'This reader expired. Retry the document read.' using errcode='42501'; end if;
  select * into s from elsewhere_private.document_read_sessions where token_hash=sha256(convert_to(p_token,'UTF8')) for update;
  if not found or s.expires_at<now() then raise exception 'This reader expired. Retry the document read.' using errcode='42501'; end if;
  if not exists(select 1 from public.participants p join public.trips t on t.id=p.trip_id
    join public.documents file on file.trip_id=t.id where file.id=s.document_id and p.user_id=s.user_id and p.active and t.deleted_at is null)
    then raise exception 'Trip access required to read this file.' using errcode='42501'; end if;
  select * into d from public.documents where id=s.document_id and version=s.document_version and status='ready' and not private and not removed_from_trip and backend='drive' for share;
  if not found then raise exception 'File unavailable or it changed. Retry the document read.' using errcode='42501'; end if;
  if p_action='authorize' then return jsonb_build_object('user_id',s.user_id,'document_id',d.id,'filename',d.filename,'mime',d.mime); end if;
  if jsonb_typeof(p_data) is distinct from 'object' or jsonb_typeof(p_data->'text') is distinct from 'string'
    or char_length(p_data->>'text')>200000 or jsonb_typeof(p_data->'truncated') is distinct from 'boolean'
    or coalesce(p_data->>'method','') not in ('pdf','docx','ocr','pdf+ocr','drive') then raise exception 'The document text could not be saved. Retry reading it.'; end if;
  if p_data->>'method'='drive' then
    if jsonb_typeof(p_data->'pages') is distinct from 'null' then raise exception 'Converted document page count must remain unknown.'; end if;
    pages:=null;
  else
    if jsonb_typeof(p_data->'pages') is distinct from 'number' or (p_data->>'pages') !~ '^[0-9]{1,3}$' then raise exception 'The document text could not be saved. Retry reading it.'; end if;
    pages:=(p_data->>'pages')::integer;
    if pages not between 1 and 100
      or d.mime='application/pdf' and p_data->>'method' not in ('pdf','pdf+ocr')
      or d.mime='application/vnd.openxmlformats-officedocument.wordprocessingml.document' and p_data->>'method'<>'docx'
      or d.mime in ('image/jpeg','image/png') and p_data->>'method'<>'ocr' then raise exception 'The document text could not be saved. Retry reading it.'; end if;
  end if;
  insert into elsewhere_private.document_text(document_id,document_version,text_content,method,pages,truncated,created_by)
    values(d.id,d.version,p_data->>'text',p_data->>'method',pages,(p_data->>'truncated')::boolean,s.user_id)
    on conflict(document_id) do update set document_version=excluded.document_version,text_content=excluded.text_content,
      method=excluded.method,pages=excluded.pages,truncated=excluded.truncated,created_by=excluded.created_by,created_at=now();
  delete from elsewhere_private.document_read_sessions where document_id=d.id;
  return jsonb_build_object('status','ready','document_id',d.id,'characters',char_length(p_data->>'text'));
end $$;
revoke all on function public.ew_document_read_service(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.ew_document_read_service(text,text,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
