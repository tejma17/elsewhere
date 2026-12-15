-- Wikimedia now serves thumbnails from thumb.wikimedia.org.
-- Keep the two exact HTTPS image hosts and the existing source/license checks.
begin;
create or replace function elsewhere_private.ew_banner(p_trip uuid,p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  if p_data is null or p_data='{}'::jsonb then return '{}'; end if;
  if p_data->>'kind'='commons' then
    if coalesce(p_data->>'url','') !~ '^https://(upload|thumb)[.]wikimedia[.]org/' or length(p_data->>'url')>2000
      or coalesce(p_data->>'source','') !~ '^https://commons[.]wikimedia[.]org/' or length(p_data->>'source')>2000
      or length(coalesce(p_data->>'artist','')) not between 1 and 500
      or length(coalesce(p_data->>'license','')) not between 1 and 120
      or length(coalesce(p_data->>'title',''))>500 then raise exception 'Choose a valid banner from photo search'; end if;
    if p_data ? 'license_url' and (coalesce(p_data->>'license_url','') !~ '^https://(creativecommons[.]org|commons[.]wikimedia[.]org)/' or length(p_data->>'license_url')>2000) then raise exception 'Invalid image license link'; end if;
    return jsonb_build_object('kind','commons','url',p_data->>'url','source',p_data->>'source','artist',p_data->>'artist','license',p_data->>'license','license_url',coalesce(p_data->>'license_url',p_data->>'source'),'title',p_data->>'title');
  elsif p_data->>'kind'='upload' then
    if not exists(select 1 from public.documents where id=(p_data->>'document_id')::uuid and trip_id=p_trip and status='ready' and not private and mime in ('image/jpeg','image/png')) then raise exception 'Banner must be a completed image shared with this trip'; end if;
    return jsonb_build_object('kind','upload','document_id',p_data->>'document_id');
  end if;
  raise exception 'Unsupported banner';
end $$;
revoke all on function elsewhere_private.ew_banner(uuid,jsonb) from public,anon,authenticated;

commit;
