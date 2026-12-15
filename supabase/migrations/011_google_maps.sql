begin;

-- All application-initiated billable operations reserve BEFORE calling Google.
-- Disabled until the owner configures restricted keys and Cloud quotas.
-- Limits deliberately fit below GLOBAL free allowances, even in India.
create table elsewhere_private.google_maps_settings (
  singleton boolean primary key default true check(singleton),
  enabled boolean not null default false,
  daily_limit integer not null default 250 check(daily_limit between 0 and 300),
  monthly_limit integer not null default 8000 check(monthly_limit between 0 and 9000),
  user_daily_limit integer not null default 100 check(user_daily_limit between 0 and 300)
);
insert into elsewhere_private.google_maps_settings(singleton) values(true);
create table elsewhere_private.google_maps_month (
  month date not null, kind text not null check(kind in ('map','autocomplete','details')),
  used integer not null default 0, primary key(month,kind)
);
create table elsewhere_private.google_maps_day (
  day date not null, kind text not null check(kind in ('map','autocomplete','details')),
  used integer not null default 0, primary key(day,kind)
);
create table elsewhere_private.google_maps_user_day (
  day date not null, kind text not null, user_id uuid not null,
  used integer not null default 0, primary key(day,kind,user_id)
);
revoke all on elsewhere_private.google_maps_settings,elsewhere_private.google_maps_month,
  elsewhere_private.google_maps_day,elsewhere_private.google_maps_user_day from public,anon,authenticated;

create function public.ew_reserve_google_maps(p_trip uuid,p_kind text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  settings elsewhere_private.google_maps_settings;
  today date:=(now() at time zone 'America/Los_Angeles')::date;
  this_month date:=date_trunc('month',now() at time zone 'America/Los_Angeles')::date;
  daily integer; monthly integer; personal integer;
begin
  perform public.ew_require_member(p_trip);
  if p_kind not in ('map','autocomplete','details') or p_kind is null then raise exception 'Invalid map operation'; end if;
  if not (select maps_enabled from public.trips where id=p_trip) then
    return jsonb_build_object('allowed',false,'reason','Maps are disabled for this trip.');
  end if;
  -- One private row lock serializes reservations across accounts/devices.
  select * into settings from elsewhere_private.google_maps_settings where singleton for update;
  if not found or not settings.enabled then
    return jsonb_build_object('allowed',false,'reason','Maps are paused by the site owner. You can still save places by name.');
  end if;
  insert into elsewhere_private.google_maps_month(month,kind) values(this_month,p_kind) on conflict do nothing;
  insert into elsewhere_private.google_maps_day(day,kind) values(today,p_kind) on conflict do nothing;
  insert into elsewhere_private.google_maps_user_day(day,kind,user_id) values(today,p_kind,auth.uid()) on conflict do nothing;
  select used into monthly from elsewhere_private.google_maps_month where month=this_month and kind=p_kind;
  select used into daily from elsewhere_private.google_maps_day where day=today and kind=p_kind;
  select used into personal from elsewhere_private.google_maps_user_day where day=today and kind=p_kind and user_id=auth.uid();
  if monthly>=settings.monthly_limit then
    return jsonb_build_object('allowed',false,'remaining',0,'reset_at',(this_month+interval '1 month') at time zone 'America/Los_Angeles',
      'reason','Monthly map allowance reached. Maps/search resume next month; planning by name remains available.');
  end if;
  if daily>=settings.daily_limit or personal>=settings.user_daily_limit then
    return jsonb_build_object('allowed',false,'remaining',0,'reset_at',(today+1)::timestamp at time zone 'America/Los_Angeles',
      'reason','Daily map allowance reached. Maps/search resume tomorrow (Pacific time); planning by name remains available.');
  end if;
  update elsewhere_private.google_maps_month set used=used+1 where month=this_month and kind=p_kind;
  update elsewhere_private.google_maps_day set used=used+1 where day=today and kind=p_kind;
  update elsewhere_private.google_maps_user_day set used=used+1 where day=today and kind=p_kind and user_id=auth.uid();
  delete from elsewhere_private.google_maps_user_day where day<today-35;
  delete from elsewhere_private.google_maps_day where day<today-35;
  delete from elsewhere_private.google_maps_month where month<this_month-interval '2 months';
  return jsonb_build_object('allowed',true,'remaining',least(settings.daily_limit-daily-1,settings.monthly_limit-monthly-1,settings.user_daily_limit-personal-1));
end $$;
revoke all on function public.ew_reserve_google_maps(uuid,text) from public,anon;
grant execute on function public.ew_reserve_google_maps(uuid,text) to authenticated;

-- Keep only the permanent Google place identifier. Coordinates retrieved from
-- Google are session memory only; manual/legacy open-data pins remain stored.
alter table public.places add column google_place_id text
  check(google_place_id is null or (length(google_place_id) between 1 and 300 and google_place_id ~ '^[A-Za-z0-9_-]+$'));
alter table public.places add constraint ew_google_pin_is_transient
  check(google_place_id is null or (lat is null and lng is null));
create or replace function public.ew_save_place(p_trip uuid,p_data jsonb,p_id uuid default null,p_version integer default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare i uuid:=coalesce(p_id,gen_random_uuid()); enabled boolean; previous public.places; gid text;
begin
  perform public.ew_require_member(p_trip);
  select maps_enabled into enabled from public.trips where id=p_trip for share;
  if p_id is not null then select * into previous from public.places where id=p_id and trip_id=p_trip; end if;
  gid:=case when enabled and p_data ? 'google_place_id' then nullif(p_data->>'google_place_id','') else previous.google_place_id end;
  if p_id is null then insert into public.places(id,trip_id,title) values(i,p_trip,trim(p_data->>'title')); end if;
  update public.places set title=trim(p_data->>'title'),category=p_data->>'category',address='',link='',
    google_place_id=gid,
    lat=case when gid is not null then null when enabled then nullif(p_data->>'lat','')::double precision else previous.lat end,
    lng=case when gid is not null then null when enabled then nullif(p_data->>'lng','')::double precision else previous.lng end,
    notes=coalesce(p_data->>'notes',''),tags=array(select jsonb_array_elements_text(coalesce(p_data->'tags','[]'))),
    version=case when p_id is null then version else version+1 end
    where id=i and trip_id=p_trip and (p_id is null or version=p_version);
  if not found then raise exception 'This place changed. Reload and review your edit.' using errcode='40001'; end if;
  return i;
end $$;
commit;
