begin;
-- Below the provider's 3,000 daily credits. All app search/reverse requests
-- reserve a slot here; this is shared across signed-in travelers, not a
-- resettable per-browser cost counter. Keep the provider itself on Free.
create table elsewhere_private.map_usage(day date primary key,used integer not null default 0,last_request_at timestamptz);
create table elsewhere_private.map_user_usage(day date,user_id uuid,used integer not null default 0,primary key(day,user_id));
revoke all on elsewhere_private.map_usage,elsewhere_private.map_user_usage from public,anon,authenticated;
create function public.ew_reserve_map_search(p_trip uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare d date:=(now() at time zone 'UTC')::date; total integer; personal integer; last_at timestamptz;
begin
  perform public.ew_require_member(p_trip);
  if not (select maps_enabled from public.trips where id=p_trip) then raise exception 'Enable maps before searching'; end if;
  insert into elsewhere_private.map_usage(day) values(d) on conflict do nothing;
  select used,last_request_at into total,last_at from elsewhere_private.map_usage where day=d for update;
  insert into elsewhere_private.map_user_usage(day,user_id) values(d,auth.uid()) on conflict do nothing;
  select used into personal from elsewhere_private.map_user_usage where day=d and user_id=auth.uid();
  if total>=2500 or personal>=100 then return jsonb_build_object('allowed',false,'remaining',greatest(0,2500-total),'reason','Daily free search allowance reached. Search resumes tomorrow (UTC).'); end if;
  if last_at>clock_timestamp()-interval '250 milliseconds' then return jsonb_build_object('allowed',false,'reason','Search is busy. Wait a moment and try again.'); end if;
  update elsewhere_private.map_usage set used=used+1,last_request_at=clock_timestamp() where day=d;
  update elsewhere_private.map_user_usage set used=used+1 where day=d and user_id=auth.uid();
  delete from elsewhere_private.map_user_usage where day<d-7;
  delete from elsewhere_private.map_usage where day<d-7;
  return jsonb_build_object('allowed',true,'remaining',2499-total);
end $$;
revoke all on function public.ew_reserve_map_search(uuid) from public,anon;
grant execute on function public.ew_reserve_map_search(uuid) to authenticated;
alter table public.trips alter column currency set default 'INR';
alter table public.trips add column banner jsonb not null default '{}';

create function elsewhere_private.ew_banner(p_trip uuid,p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  if p_data is null or p_data='{}'::jsonb then return '{}'; end if;
  if p_data->>'kind'='commons' then
    if coalesce(p_data->>'url','') !~ '^https://upload[.]wikimedia[.]org/' or length(p_data->>'url')>2000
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

create function public.ew_save_trip_design(p_data jsonb,p_trip uuid default null,p_version integer default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare i uuid;
begin
  if p_trip is null then
    i:=public.ew_create_trip(p_data||jsonb_build_object('currency',coalesce(nullif(p_data->>'currency',''),'INR')));
  else
    i:=p_trip;
    perform public.ew_save_trip(i,p_version,p_data);
  end if;
  if p_data ? 'banner' then update public.trips set banner=elsewhere_private.ew_banner(i,p_data->'banner') where id=i; end if;
  return i;
end $$;
create function public.ew_set_trip_banner(p_trip uuid,p_banner jsonb,p_version integer) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform public.ew_require_member(p_trip);
  perform 1 from public.trips where id=p_trip and version=p_version for update;
  if not found then raise exception 'This trip changed. Reload before changing its banner.' using errcode='40001'; end if;
  update public.trips set banner=elsewhere_private.ew_banner(p_trip,p_banner),version=version+1 where id=p_trip;
end $$;
create function public.ew_clear_removed_banner() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.trips set banner='{}',version=version+1
  where id=old.trip_id and banner->>'kind'='upload' and banner->>'document_id'=old.id::text;
  return old;
end $$;
revoke all on function public.ew_clear_removed_banner() from public,anon,authenticated;
create trigger ew_removed_banner before delete on public.documents for each row execute function public.ew_clear_removed_banner();
revoke all on function public.ew_save_trip_design(jsonb,uuid,integer),public.ew_set_trip_banner(uuid,jsonb,integer) from public,anon;
grant execute on function public.ew_save_trip_design(jsonb,uuid,integer),public.ew_set_trip_banner(uuid,jsonb,integer) to authenticated;

-- Only names and pin coordinates persist. Search-result addresses and map
-- URLs are transient display data. Existing address values are removed too.
update public.places set address='',link='';
alter table public.places add constraint ew_no_saved_addresses check(address='');
create or replace function public.ew_save_place(p_trip uuid,p_data jsonb,p_id uuid default null,p_version integer default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare i uuid:=coalesce(p_id,gen_random_uuid()); enabled boolean; previous public.places;
begin
  perform public.ew_require_member(p_trip);
  select maps_enabled into enabled from public.trips where id=p_trip for share;
  if p_id is not null then select * into previous from public.places where id=p_id and trip_id=p_trip; end if;
  if p_id is null then insert into public.places(id,trip_id,title) values(i,p_trip,trim(p_data->>'title')); end if;
  update public.places set title=trim(p_data->>'title'),category=p_data->>'category',
    address='',
    lat=case when enabled then nullif(p_data->>'lat','')::double precision else previous.lat end,
    lng=case when enabled then nullif(p_data->>'lng','')::double precision else previous.lng end,
    notes=coalesce(p_data->>'notes',''),link='',tags=array(select jsonb_array_elements_text(coalesce(p_data->'tags','[]'))),
    version=case when p_id is null then version else version+1 end
    where id=i and trip_id=p_trip and (p_id is null or version=p_version);
  if not found then raise exception 'This place changed. Reload and review your edit.' using errcode='40001'; end if;
  return i;
end $$;
commit;
