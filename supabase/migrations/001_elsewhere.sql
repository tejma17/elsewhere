-- Run once in a fresh Supabase project using the SQL editor. No service key in the browser.
begin;
create schema if not exists elsewhere_private;
revoke all on schema elsewhere_private from public, anon, authenticated;

create table public.profiles (
  id uuid primary key references auth.users(id),
  display_name text not null check (length(display_name) between 1 and 100)
);
create function public.ew_profile_created() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles(id, display_name) values (new.id, left(coalesce(nullif(new.raw_user_meta_data->>'full_name',''), nullif(new.raw_user_meta_data->>'name',''), 'Traveler'), 100));
  return new;
end $$;
create trigger ew_new_user after insert on auth.users for each row execute function public.ew_profile_created();
insert into public.profiles select id, left(coalesce(nullif(raw_user_meta_data->>'full_name',''),'Traveler'),100) from auth.users on conflict do nothing;

-- ISO 4217 minor units from SIX List One, published 2026-09-17. Keep in sync with domain.js.
create function public.ew_currency_digits(c text) returns integer language plpgsql immutable set search_path = '' as $$
declare digits integer;
begin
  digits:=('{"AED":2,"AFN":2,"ALL":2,"AMD":2,"AOA":2,"ARS":2,"AUD":2,"AWG":2,"AZN":2,"BAM":2,"BBD":2,"BDT":2,"BHD":3,"BIF":0,"BMD":2,"BND":2,"BOB":2,"BOV":2,"BRL":2,"BSD":2,"BTN":2,"BWP":2,"BYN":2,"BZD":2,"CAD":2,"CDF":2,"CHE":2,"CHF":2,"CHW":2,"CLF":4,"CLP":0,"CNY":2,"COP":2,"COU":2,"CRC":2,"CUP":2,"CVE":2,"CZK":2,"DJF":0,"DKK":2,"DOP":2,"DZD":2,"EGP":2,"ERN":2,"ETB":2,"EUR":2,"FJD":2,"FKP":2,"GBP":2,"GEL":2,"GHS":2,"GIP":2,"GMD":2,"GNF":0,"GTQ":2,"GYD":2,"HKD":2,"HNL":2,"HTG":2,"HUF":2,"IDR":2,"ILS":2,"INR":2,"IQD":3,"IRR":2,"ISK":0,"JMD":2,"JOD":3,"JPY":0,"KES":2,"KGS":2,"KHR":2,"KMF":0,"KPW":2,"KRW":0,"KWD":3,"KYD":2,"KZT":2,"LAK":2,"LBP":2,"LKR":2,"LRD":2,"LSL":2,"LYD":3,"MAD":2,"MDL":2,"MGA":2,"MKD":2,"MMK":2,"MNT":2,"MOP":2,"MRU":2,"MUR":2,"MVR":2,"MWK":2,"MXN":2,"MXV":2,"MYR":2,"MZN":2,"NAD":2,"NGN":2,"NIO":2,"NOK":2,"NPR":2,"NZD":2,"OMR":3,"PAB":2,"PEN":2,"PGK":2,"PHP":2,"PKR":2,"PLN":2,"PYG":0,"QAR":2,"RON":2,"RSD":2,"RUB":2,"RWF":0,"SAR":2,"SBD":2,"SCR":2,"SDG":2,"SEK":2,"SGD":2,"SHP":2,"SLE":2,"SOS":2,"SRD":2,"SSP":2,"STN":2,"SVC":2,"SYP":2,"SZL":2,"THB":2,"TJS":2,"TMT":2,"TND":3,"TOP":2,"TRY":2,"TTD":2,"TWD":2,"TZS":2,"UAH":2,"UGX":0,"USD":2,"USN":2,"UYI":0,"UYU":2,"UYW":4,"UZS":2,"VED":2,"VES":2,"VND":0,"VUV":0,"WST":2,"XAD":2,"XAF":0,"XCD":2,"XCG":2,"XOF":0,"XPF":0,"YER":2,"ZAR":2,"ZMW":2,"ZWG":2}'::jsonb->>c)::integer;
  if digits is null then raise exception 'Unsupported currency code'; end if;
  return digits;
end $$;

create table public.trips (
  id uuid primary key default gen_random_uuid(), name text not null check(length(name) between 1 and 120),
  destinations text not null default '' check(length(destinations)<=500), start_date date not null, end_date date not null,
  currency text not null default 'USD' check(public.ew_currency_digits(currency) between 0 and 4),
  timezone text not null default 'UTC', tags text[] not null default '{}',
  maps_enabled boolean not null default false, approval_required boolean not null default true,
  archived boolean not null default false, version integer not null default 1,
  created_at timestamptz not null default now(), check(end_date between start_date and start_date + 365)
);
create table public.participants (
  trip_id uuid references public.trips on delete cascade, user_id uuid references public.profiles,
  active boolean not null default true, joined_at timestamptz not null default now(), primary key(trip_id,user_id)
);
create index ew_participants_user on public.participants(user_id,active);
create table public.join_requests (
  id uuid primary key default gen_random_uuid(), trip_id uuid not null references public.trips on delete cascade,
  user_id uuid not null references public.profiles, status text not null default 'pending' check(status in ('pending','approved','rejected')),
  created_at timestamptz not null default now(), unique(trip_id,user_id)
);
create table elsewhere_private.invites (
  trip_id uuid primary key references public.trips on delete cascade, code text not null unique,
  digest bytea not null unique, enabled boolean not null default true, version integer not null default 1
);
create table elsewhere_private.join_attempts(user_id uuid not null, attempted_at timestamptz not null default now());
create index on elsewhere_private.join_attempts(user_id,attempted_at);
create table public.days (
  trip_id uuid references public.trips on delete cascade, date date not null,
  timezone text not null, notes text not null default '' check(length(notes)<=10000), version integer not null default 1,
  primary key(trip_id,date)
);
create table public.places (
  id uuid primary key default gen_random_uuid(), trip_id uuid not null references public.trips on delete cascade,
  title text not null check(length(title) between 1 and 200), category text not null default 'other',
  address text not null default '' check(length(address)<=1000), lat double precision, lng double precision,
  notes text not null default '' check(length(notes)<=10000), link text not null default '' check(length(link)<=2000),
  tags text[] not null default '{}', deleted boolean not null default false, version integer not null default 1,
  created_at timestamptz not null default now(),
  check(category in ('attractions','food','shopping','nature','stays','transport','nightlife','other')),
  check((lat is null and lng is null) or (lat is not null and lng is not null and lat between -90 and 90 and lng between -180 and 180)),
  unique(id,trip_id)
);
create table public.entries (
  id uuid primary key default gen_random_uuid(), trip_id uuid not null references public.trips on delete cascade,
  place_id uuid not null, date date, time time, duration integer check(duration between 0 and 10080),
  notes text not null default '' check(length(notes)<=10000), arrival_time time, arrival_date date,
  departure_timezone text not null default '', arrival_timezone text not null default '',
  visited boolean not null default false, position integer not null default 0,
  deleted boolean not null default false, version integer not null default 1,
  foreign key(place_id,trip_id) references public.places(id,trip_id),
  foreign key(trip_id,date) references public.days(trip_id,date)
);
create table public.documents (
  id uuid primary key default gen_random_uuid(), trip_id uuid not null references public.trips on delete cascade,
  uploader_id uuid not null references public.profiles, filename text not null check(length(filename) between 1 and 240),
  mime text not null check(mime in ('application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','image/jpeg','image/png')),
  byte_size bigint not null check(byte_size between 1 and 10485760), path text not null unique,
  kind text not null check(kind in ('tickets','bookings','ids','other')), private boolean not null default false,
  date date, place_id uuid, status text not null default 'pending' check(status in ('pending','ready')),
  created_at timestamptz not null default now(), foreign key(place_id,trip_id) references public.places(id,trip_id)
);
create table public.expenses (
  id uuid primary key default gen_random_uuid(), trip_id uuid not null references public.trips on delete cascade,
  title text not null check(length(title) between 1 and 200), date date not null,
  payer_id uuid not null, currency text not null, original_minor bigint not null check(original_minor between 1 and 9000000000000),
  rate numeric not null check(rate>0 and rate<=1000000000 and scale(rate)<=12),
  base_minor bigint not null check(base_minor between 1 and 9000000000000),
  method text not null check(method in ('equal','exact','percentage')), split_input jsonb not null,
  notes text not null default '' check(length(notes)<=10000), deleted boolean not null default false,
  version integer not null default 1, created_at timestamptz not null default now(),
  foreign key(trip_id,payer_id) references public.participants(trip_id,user_id), unique(id,trip_id)
);
create table public.expense_splits (
  expense_id uuid, trip_id uuid not null, user_id uuid not null, amount_minor bigint not null check(amount_minor>=0),
  primary key(expense_id,user_id), foreign key(expense_id,trip_id) references public.expenses(id,trip_id) on delete cascade,
  foreign key(trip_id,user_id) references public.participants(trip_id,user_id)
);
create table public.settlements (
  id uuid primary key default gen_random_uuid(), trip_id uuid not null references public.trips on delete cascade,
  from_id uuid not null, to_id uuid not null, amount_minor bigint not null check(amount_minor between 1 and 9000000000000),
  date date not null, notes text not null default '' check(length(notes)<=10000),
  deleted boolean not null default false, version integer not null default 1, created_at timestamptz not null default now(),
  check(from_id<>to_id), foreign key(trip_id,from_id) references public.participants(trip_id,user_id),
  foreign key(trip_id,to_id) references public.participants(trip_id,user_id)
);
create table public.change_log (
  id bigint generated always as identity primary key, trip_id uuid not null references public.trips on delete cascade,
  actor_id uuid references public.profiles, entity text not null, entity_id uuid not null,
  before_data jsonb, after_data jsonb, created_at timestamptz not null default now()
);
create index on public.change_log(trip_id,created_at desc);
create index on public.documents(uploader_id);
create index on public.join_requests(trip_id,status);
-- Trip-scoped reads and realtime filters must not scan other trips.
create index on public.places(trip_id); create index on public.entries(trip_id,date,position);
create index on public.expenses(trip_id); create index on public.settlements(trip_id);
create index on public.documents(trip_id);

create function public.ew_is_member(t uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.participants where trip_id=t and user_id=auth.uid() and active);
$$;
create function public.ew_require_member(t uuid) returns void language plpgsql stable security definer set search_path = '' as $$
begin if not public.ew_is_member(t) then raise exception 'Trip access required' using errcode='42501'; end if; end $$;
create function public.ew_check_timezone(t text) returns void language plpgsql stable set search_path = '' as $$
begin if not exists(select 1 from pg_catalog.pg_timezone_names where name=t) then raise exception 'Choose a valid IANA timezone'; end if; end $$;
create function public.ew_new_code() returns text language sql volatile set search_path = '' as $$
  select upper(translate(substring(encode(uuid_send(gen_random_uuid()),'base64'),1,8),'+/','XZ'));
$$;
create function public.ew_audit() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.change_log(trip_id,actor_id,entity,entity_id,before_data,after_data)
  values(new.trip_id,auth.uid(),tg_table_name,new.id,case when tg_op='UPDATE' then to_jsonb(old) else null end,to_jsonb(new));
  return new;
end $$;
create trigger ew_expense_audit after insert or update on public.expenses for each row execute function public.ew_audit();
create trigger ew_settlement_audit after insert or update on public.settlements for each row execute function public.ew_audit();

create function public.ew_create_trip(p_data jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare t uuid; c text;
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode='42501'; end if;
  perform public.ew_check_timezone(p_data->>'timezone');
  insert into public.trips(name,destinations,start_date,end_date,currency,timezone,tags,maps_enabled)
  values(trim(p_data->>'name'),coalesce(p_data->>'destinations',''),(p_data->>'start_date')::date,(p_data->>'end_date')::date,
    p_data->>'currency',p_data->>'timezone',array(select jsonb_array_elements_text(coalesce(p_data->'tags','[]'))),coalesce((p_data->>'maps_enabled')::boolean,false)) returning id into t;
  insert into public.participants(trip_id,user_id) values(t,auth.uid());
  insert into public.days(trip_id,date,timezone) select t,d::date,p_data->>'timezone' from generate_series((p_data->>'start_date')::date,(p_data->>'end_date')::date,interval '1 day') d;
  loop
    c:=public.ew_new_code();
    begin insert into elsewhere_private.invites(trip_id,code,digest) values(t,c,sha256(convert_to(c,'UTF8'))); exit;
    exception when unique_violation then null; end;
  end loop;
  return t;
end $$;

create function public.ew_save_trip(p_trip uuid,p_version integer,p_data jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare r public.trips;
begin
  perform public.ew_require_member(p_trip);
  select * into r from public.trips where id=p_trip for update;
  if r.version<>p_version then raise exception 'This trip changed. Reload and review your edit.' using errcode='40001'; end if;
  perform public.ew_check_timezone(p_data->>'timezone');
  if p_data->>'currency'<>r.currency and (exists(select 1 from public.expenses where trip_id=p_trip) or exists(select 1 from public.settlements where trip_id=p_trip)) then raise exception 'Settlement currency is locked after the first expense or settlement.'; end if;
  update public.trips set name=trim(p_data->>'name'),destinations=p_data->>'destinations',start_date=(p_data->>'start_date')::date,end_date=(p_data->>'end_date')::date,
    currency=p_data->>'currency',timezone=p_data->>'timezone',tags=array(select jsonb_array_elements_text(p_data->'tags')),
    maps_enabled=(p_data->>'maps_enabled')::boolean,approval_required=(p_data->>'approval_required')::boolean,archived=(p_data->>'archived')::boolean,version=version+1 where id=p_trip;
  -- Preserve every activity when the date range shrinks; move it to Unscheduled.
  update public.entries set date=null,version=version+1 where trip_id=p_trip and (date<(p_data->>'start_date')::date or date>(p_data->>'end_date')::date);
  insert into public.days(trip_id,date,timezone) select p_trip,d::date,p_data->>'timezone' from generate_series((p_data->>'start_date')::date,(p_data->>'end_date')::date,interval '1 day') d on conflict do nothing;
end $$;

create function public.ew_invitation(p_trip uuid,p_rotate boolean default false,p_enabled boolean default null,p_version integer default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r elsewhere_private.invites; c text;
begin
  perform public.ew_require_member(p_trip);
  select * into r from elsewhere_private.invites where trip_id=p_trip for update;
  if (p_rotate or p_enabled is not null) and r.version is distinct from p_version then raise exception 'The invitation changed. Reload before changing it.' using errcode='40001'; end if;
  if p_rotate then
    loop
      c:=public.ew_new_code();
      begin update elsewhere_private.invites set code=c,digest=sha256(convert_to(c,'UTF8')) where trip_id=p_trip; exit;
      exception when unique_violation then null; end;
    end loop;
  end if;
  if p_enabled is not null then update elsewhere_private.invites set enabled=p_enabled where trip_id=p_trip; end if;
  if p_rotate or p_enabled is not null then update elsewhere_private.invites set version=version+1 where trip_id=p_trip; end if;
  select * into r from elsewhere_private.invites where trip_id=p_trip;
  return jsonb_build_object('code',r.code,'enabled',r.enabled,'version',r.version);
end $$;

create function public.ew_join_trip(p_code text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare t uuid; r public.trips; u uuid:=auth.uid();
begin
  if u is null then raise exception 'Sign in first' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(u::text,17));
  delete from elsewhere_private.join_attempts where user_id=u and attempted_at<now()-interval '15 minutes';
  if (select count(*) from elsewhere_private.join_attempts where user_id=u)>=5 then return jsonb_build_object('error','Too many attempts. Try again in 15 minutes.'); end if;
  insert into elsewhere_private.join_attempts(user_id) values(u);
  select trip_id into t from elsewhere_private.invites where digest=sha256(convert_to(upper(trim(p_code)),'UTF8')) and enabled;
  select * into r from public.trips where id=t for update;
  if r.id is null or r.archived then return jsonb_build_object('error','This code is unavailable. Ask a participant for a current code.'); end if;
  if public.ew_is_member(t) then return jsonb_build_object('status','joined','trip_id',t); end if;
  if (select count(*) from public.participants where trip_id=t and active)>=100 then return jsonb_build_object('error','This trip has reached its 100-participant limit.'); end if;
  if r.approval_required then
    insert into public.join_requests(trip_id,user_id) values(t,u) on conflict(trip_id,user_id) do update set status='pending',created_at=now();
    return jsonb_build_object('status','pending','trip_id',t);
  end if;
  insert into public.participants(trip_id,user_id) values(t,u) on conflict(trip_id,user_id) do update set active=true;
  update public.join_requests set status='approved' where trip_id=t and user_id=u;
  return jsonb_build_object('status','joined','trip_id',t);
end $$;

create function public.ew_review_join(p_trip uuid,p_request uuid,p_approve boolean) returns void language plpgsql security definer set search_path = '' as $$
declare r public.join_requests;
begin
  perform public.ew_require_member(p_trip);
  perform 1 from public.trips where id=p_trip for update;
  select * into r from public.join_requests where id=p_request and trip_id=p_trip and status='pending' for update;
  if not found then raise exception 'This request has already been handled.'; end if;
  if p_approve then
    if (select count(*) from public.participants where trip_id=p_trip and active)>=100 then raise exception 'Trip participant limit reached'; end if;
    insert into public.participants(trip_id,user_id) values(p_trip,r.user_id) on conflict(trip_id,user_id) do update set active=true;
  end if;
  update public.join_requests set status=case when p_approve then 'approved' else 'rejected' end where id=r.id;
end $$;

create function public.ew_leave_trip(p_trip uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.ew_require_member(p_trip);
  perform 1 from public.trips where id=p_trip for update;
  if (select count(*) from public.participants where trip_id=p_trip and active)<=1 then raise exception 'The last participant cannot leave. You can archive this trip instead.'; end if;
  update public.participants set active=false where trip_id=p_trip and user_id=auth.uid();
end $$;

create function public.ew_save_day(p_trip uuid,p_date date,p_version integer,p_timezone text,p_notes text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.ew_require_member(p_trip); perform public.ew_check_timezone(p_timezone);
  update public.days set timezone=p_timezone,notes=p_notes,version=version+1 where trip_id=p_trip and date=p_date and version=p_version;
  if not found then raise exception 'This day changed. Reload and review your edit.' using errcode='40001'; end if;
end $$;

create function public.ew_save_place(p_trip uuid,p_data jsonb,p_id uuid default null,p_version integer default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare i uuid:=coalesce(p_id,gen_random_uuid());
begin
  perform public.ew_require_member(p_trip);
  if p_id is null then insert into public.places(id,trip_id,title) values(i,p_trip,trim(p_data->>'title')); end if;
  update public.places set title=trim(p_data->>'title'),category=p_data->>'category',address=coalesce(p_data->>'address',''),
    lat=nullif(p_data->>'lat','')::double precision,lng=nullif(p_data->>'lng','')::double precision,notes=coalesce(p_data->>'notes',''),
    link=coalesce(p_data->>'link',''),tags=array(select jsonb_array_elements_text(coalesce(p_data->'tags','[]'))),version=case when p_id is null then version else version+1 end
    where id=i and trip_id=p_trip and (p_id is null or version=p_version);
  if not found then raise exception 'This place changed. Reload and review your edit.' using errcode='40001'; end if;
  return i;
end $$;

create function public.ew_save_entry(p_trip uuid,p_data jsonb,p_id uuid default null,p_version integer default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare i uuid:=coalesce(p_id,gen_random_uuid()); d date:=nullif(p_data->>'date','')::date; r public.trips;
begin
  perform public.ew_require_member(p_trip);
  select * into r from public.trips where id=p_trip for share;
  if d is not null and (d<r.start_date or d>r.end_date) then raise exception 'Choose a date within the trip, or Unscheduled.'; end if;
  if coalesce(p_data->>'departure_timezone','')<>'' then perform public.ew_check_timezone(p_data->>'departure_timezone'); end if;
  if coalesce(p_data->>'arrival_timezone','')<>'' then perform public.ew_check_timezone(p_data->>'arrival_timezone'); end if;
  if p_id is null then insert into public.entries(id,trip_id,place_id) values(i,p_trip,(p_data->>'place_id')::uuid); end if;
  update public.entries set place_id=(p_data->>'place_id')::uuid,date=d,time=nullif(p_data->>'time','')::time,duration=nullif(p_data->>'duration','')::integer,
    notes=coalesce(p_data->>'notes',''),arrival_time=nullif(p_data->>'arrival_time','')::time,arrival_date=nullif(p_data->>'arrival_date','')::date,
    departure_timezone=coalesce(p_data->>'departure_timezone',''),arrival_timezone=coalesce(p_data->>'arrival_timezone',''),
    visited=coalesce((p_data->>'visited')::boolean,false),position=coalesce((p_data->>'position')::integer,0),version=case when p_id is null then version else version+1 end
    where id=i and trip_id=p_trip and (p_id is null or version=p_version);
  if not found then raise exception 'This activity changed. Reload and review your edit.' using errcode='40001'; end if;
  return i;
end $$;

create function public.ew_reorder_entries(p_trip uuid,p_ids uuid[],p_versions integer[]) returns void language plpgsql security definer set search_path = '' as $$
declare i integer;
begin
  perform public.ew_require_member(p_trip);
  if array_length(p_ids,1) is distinct from array_length(p_versions,1) or cardinality(p_ids)>1000 then raise exception 'Invalid ordering'; end if;
  if cardinality(p_ids)=0 then return; end if;
  for i in 1..cardinality(p_ids) loop
    update public.entries set position=i,version=version+1 where id=p_ids[i] and trip_id=p_trip and version=p_versions[i];
    if not found then raise exception 'Activities changed. Reload before reordering.' using errcode='40001'; end if;
  end loop;
end $$;

create function public.ew_save_expense(p_trip uuid,p_data jsonb,p_id uuid default null,p_version integer default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare i uuid:=coalesce(p_id,gen_random_uuid()); base text; total bigint; orig bigint; v_rate numeric;
  inputs jsonb:=p_data->'split_input'; v_method text:=p_data->>'method'; cnt integer; sum_weight numeric;
begin
  perform public.ew_require_member(p_trip);
  select currency into base from public.trips where id=p_trip for share;
  if p_data->>'base_currency' is distinct from base then raise exception 'The trip currency changed. Reload the trip before saving.' using errcode='40001'; end if;
  orig:=(p_data->>'original_minor')::bigint; v_rate:=(p_data->>'rate')::numeric;
  if v_rate<=0 or v_rate>1000000000 or scale(v_rate)>12 or orig<1 or orig>9000000000000 then raise exception 'Invalid amount or conversion rate'; end if;
  if p_data->>'currency'=base and v_rate<>1 then raise exception 'Use a rate of 1 for the trip currency'; end if;
  total:=round(orig::numeric * v_rate * power(10::numeric,public.ew_currency_digits(base)) / power(10::numeric,public.ew_currency_digits(p_data->>'currency')));
  if total<1 or total>9000000000000 then raise exception 'Converted amount is out of range'; end if;
  if jsonb_typeof(inputs)<>'object' or v_method not in ('equal','exact','percentage') then raise exception 'Invalid split'; end if;
  select count(*) into cnt from jsonb_object_keys(inputs);
  if cnt<1 or cnt>100 then raise exception 'Choose 1–100 participants'; end if;
  if exists(select 1 from jsonb_object_keys(inputs) k where not exists(select 1 from public.participants p where p.trip_id=p_trip and p.user_id=k::uuid)) then raise exception 'A split participant does not belong to this trip'; end if;
  if v_method<>'equal' and exists(select 1 from jsonb_each_text(inputs) where value!~'^\d+(\.\d{1,6})?$' or length(value)>30) then raise exception 'Invalid split value'; end if;
  if v_method='exact' then
    if exists(select 1 from jsonb_each_text(inputs) where (value::numeric * power(10::numeric,public.ew_currency_digits(base)))<>trunc(value::numeric * power(10::numeric,public.ew_currency_digits(base)))) then raise exception 'Exact share has too many decimals'; end if;
    if (select sum(value::numeric * power(10::numeric,public.ew_currency_digits(base))) from jsonb_each_text(inputs))<>total then raise exception 'Exact shares must match the converted total'; end if;
  elsif v_method='percentage' then
    if (select sum(value::numeric) from jsonb_each_text(inputs))<>100 then raise exception 'Percentages must add up to 100'; end if;
  end if;
  if p_id is null then
    insert into public.expenses(id,trip_id,title,date,payer_id,currency,original_minor,rate,base_minor,method,split_input,notes)
      values(i,p_trip,trim(p_data->>'title'),(p_data->>'date')::date,(p_data->>'payer_id')::uuid,p_data->>'currency',orig,v_rate,total,v_method,inputs,coalesce(p_data->>'notes',''));
  else
    update public.expenses set title=trim(p_data->>'title'),date=(p_data->>'date')::date,payer_id=(p_data->>'payer_id')::uuid,currency=p_data->>'currency',
      original_minor=orig,rate=v_rate,base_minor=total,method=v_method,split_input=inputs,notes=coalesce(p_data->>'notes',''),version=version+1
      where id=i and trip_id=p_trip and version=p_version;
    if not found then raise exception 'This expense changed. Reload and review your edit.' using errcode='40001'; end if;
  end if;
  delete from public.expense_splits where expense_id=i;
  if v_method='exact' then
    insert into public.expense_splits select i,p_trip,key::uuid,(value::numeric * power(10::numeric,public.ew_currency_digits(base)))::bigint from jsonb_each_text(inputs);
  else
    select sum(case when v_method='equal' then 1 else value::numeric end) into sum_weight from jsonb_each_text(inputs);
    with raw as (
      select key::uuid as user_id,total::numeric * (case when v_method='equal' then 1 else value::numeric end) / sum_weight as share from jsonb_each_text(inputs)
    ), portions as (
      select user_id,floor(share)::bigint as whole,row_number() over(order by share-floor(share) desc,user_id) as rank,
        total-sum(floor(share)) over() as leftover from raw
    ) insert into public.expense_splits select i,p_trip,user_id,whole+(case when rank<=leftover then 1 else 0 end) from portions;
  end if;
  return i;
end $$;

-- Confirm an import/guided preview as one transaction. Existing unscheduled entries are reused.
create function public.ew_commit_plan(p_trip uuid,p_rows jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare r jsonb; place uuid; item public.entries; pos integer;
begin
  perform public.ew_require_member(p_trip);
  perform 1 from public.trips where id=p_trip for update;
  if jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows) not between 1 and 500 then raise exception 'Save between 1 and 500 preview rows at a time'; end if;
  select coalesce(max(position),0) into pos from public.entries where trip_id=p_trip;
  for r in select value from jsonb_array_elements(p_rows) loop
    place:=nullif(r->>'place_id','')::uuid;
    if place is null then place:=public.ew_save_place(p_trip,jsonb_build_object('title',r->>'title','category',r->>'category','tags','[]'::jsonb)); end if;
    select * into item from public.entries where trip_id=p_trip and place_id=place and date is null and not deleted order by position,id limit 1 for update;
    -- When a preview edits an existing unscheduled entry, guard its original version.
    if r->>'entry_id' is not null and (item.id is distinct from (r->>'entry_id')::uuid or item.version is distinct from (r->>'entry_version')::integer) then
      raise exception 'An unscheduled activity changed. Refresh the preview.' using errcode='40001';
    end if;
    pos:=pos+1;
    perform public.ew_save_entry(p_trip,r||jsonb_build_object('place_id',place,'position',pos,'visited',coalesce(item.visited,false)),item.id,item.version);
  end loop;
end $$;

create function public.ew_save_settlement(p_trip uuid,p_data jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare i uuid; base text;
begin
  perform public.ew_require_member(p_trip);
  select currency into base from public.trips where id=p_trip for share;
  if p_data->>'base_currency' is distinct from base then raise exception 'The trip currency changed. Reload before saving.' using errcode='40001'; end if;
  insert into public.settlements(trip_id,from_id,to_id,amount_minor,date,notes) values(p_trip,(p_data->>'from_id')::uuid,(p_data->>'to_id')::uuid,(p_data->>'amount_minor')::bigint,(p_data->>'date')::date,coalesce(p_data->>'notes','')) returning id into i;
  return i;
end $$;

create function public.ew_set_deleted(p_trip uuid,p_kind text,p_id uuid,p_version integer,p_deleted boolean) returns void language plpgsql security definer set search_path = '' as $$
declare changed integer;
begin
  perform public.ew_require_member(p_trip);
  if p_kind not in ('entries','places','expenses','settlements') then raise exception 'Invalid record type'; end if;
  execute format('update public.%I set deleted=$1,version=version+1 where id=$2 and trip_id=$3 and version=$4',p_kind) using p_deleted,p_id,p_trip,p_version;
  get diagnostics changed=row_count;
  if changed<>1 then raise exception 'This record changed. Reload and review your edit.' using errcode='40001'; end if;
end $$;

create function public.ew_register_document(p_trip uuid,p_data jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare i uuid:=gen_random_uuid(); path text;
begin
  perform public.ew_require_member(p_trip); path:=p_trip::text||'/'||i::text;
  insert into public.documents(id,trip_id,uploader_id,filename,mime,byte_size,path,kind,private,date,place_id)
  values(i,p_trip,auth.uid(),p_data->>'filename',p_data->>'mime',(p_data->>'byte_size')::bigint,path,p_data->>'kind',coalesce((p_data->>'private')::boolean,false),nullif(p_data->>'date','')::date,nullif(p_data->>'place_id','')::uuid);
  return jsonb_build_object('id',i,'path',path);
end $$;
create function public.ew_finish_document(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.documents d set status='ready' where id=p_id and uploader_id=auth.uid() and exists(
    select 1 from storage.objects o where o.bucket_id='trip-documents' and o.name=d.path
      and (o.metadata->>'size')::bigint=d.byte_size and o.metadata->>'mimetype'=d.mime);
  if not found then raise exception 'Upload is incomplete or its size/type does not match. Retry or cancel it.'; end if;
end $$;
create function public.ew_delete_document(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if exists(select 1 from public.documents d join storage.objects o on o.name=d.path and o.bucket_id='trip-documents' where d.id=p_id and d.uploader_id=auth.uid()) then raise exception 'Remove the stored file first'; end if;
  delete from public.documents where id=p_id and uploader_id=auth.uid();
  if not found then raise exception 'Only the uploader can delete this file' using errcode='42501'; end if;
end $$;

-- SELECT policies apply to direct REST requests as well as Realtime.
alter table public.profiles enable row level security;
create policy ew_profiles_read on public.profiles for select to authenticated using(id=auth.uid() or exists(
  select 1 from public.participants p where p.user_id=profiles.id and public.ew_is_member(p.trip_id)) or exists(
  select 1 from public.join_requests r where r.user_id=profiles.id and public.ew_is_member(r.trip_id)));
alter table public.trips enable row level security;
create policy ew_trips_read on public.trips for select to authenticated using(public.ew_is_member(id));
alter table public.participants enable row level security;
create policy ew_participants_read on public.participants for select to authenticated using(public.ew_is_member(trip_id));
alter table public.join_requests enable row level security;
create policy ew_requests_read on public.join_requests for select to authenticated using(user_id=auth.uid() or public.ew_is_member(trip_id));
alter table public.documents enable row level security;
create policy ew_documents_read on public.documents for select to authenticated using(uploader_id=auth.uid() or (status='ready' and not private and public.ew_is_member(trip_id)));
do $$ declare tab text; begin
  foreach tab in array array['days','places','entries','expenses','expense_splits','settlements','change_log'] loop
    execute format('alter table public.%I enable row level security',tab);
    execute format('create policy ew_member_read on public.%I for select to authenticated using(public.ew_is_member(trip_id))',tab);
  end loop;
end $$;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('trip-documents','trip-documents',false,10485760,
  array['application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','image/jpeg','image/png']);
create policy ew_files_upload on storage.objects for insert to authenticated with check(bucket_id='trip-documents' and exists(
  select 1 from public.documents d where d.path=name and d.uploader_id=auth.uid() and d.status='pending' and public.ew_is_member(d.trip_id)));
create policy ew_files_read on storage.objects for select to authenticated using(bucket_id='trip-documents' and exists(
  select 1 from public.documents d where d.path=name and (d.uploader_id=auth.uid() or (d.status='ready' and not d.private and public.ew_is_member(d.trip_id)))));
create policy ew_files_delete on storage.objects for delete to authenticated using(bucket_id='trip-documents' and exists(
  select 1 from public.documents d where d.path=name and d.uploader_id=auth.uid()));

create function public.ew_snapshot(p_trip uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare result jsonb;
begin
  perform public.ew_require_member(p_trip);
  select jsonb_build_object(
    'trip',to_jsonb(t),
    'participants',coalesce((select jsonb_agg(to_jsonb(p)||jsonb_build_object('display_name',u.display_name) order by p.joined_at,p.user_id) from public.participants p join public.profiles u on u.id=p.user_id where p.trip_id=t.id),'[]'),
    'days',coalesce((select jsonb_agg(d order by d.date) from public.days d where d.trip_id=t.id),'[]'),
    'places',coalesce((select jsonb_agg(p order by p.created_at,p.id) from public.places p where p.trip_id=t.id),'[]'),
    'entries',coalesce((select jsonb_agg(e order by e.position,e.id) from public.entries e where e.trip_id=t.id),'[]'),
    'expenses',coalesce((select jsonb_agg(to_jsonb(e)||jsonb_build_object('splits',coalesce((select jsonb_agg(s order by s.user_id) from public.expense_splits s where s.expense_id=e.id),'[]')) order by e.created_at desc) from public.expenses e where e.trip_id=t.id),'[]'),
    'settlements',coalesce((select jsonb_agg(s order by s.created_at desc) from public.settlements s where s.trip_id=t.id),'[]'),
    'documents',coalesce((select jsonb_agg(d order by d.created_at desc) from public.documents d where d.trip_id=t.id and (d.uploader_id=auth.uid() or (d.status='ready' and not d.private))),'[]'),
    'requests',coalesce((select jsonb_agg(to_jsonb(r)||jsonb_build_object('display_name',p.display_name)) from public.join_requests r join public.profiles p on p.id=r.user_id where r.trip_id=t.id and r.status='pending'),'[]'),
    'invite',public.ew_invitation(t.id),
    'history',coalesce((select jsonb_agg(h order by h.created_at desc) from (select * from public.change_log where trip_id=t.id order by created_at desc,id desc limit 100) h),'[]')
  ) into result from public.trips t where t.id=p_trip;
  return result;
end $$;

-- Revoke implicit function execution and table writes, including from direct authenticated REST calls.
do $$ declare r record; begin
  for r in select oid::regprocedure as signature,proname from pg_proc where pronamespace='public'::regnamespace and proname like 'ew\_%' escape '\' loop
    execute format('revoke all on function %s from public,anon,authenticated',r.signature);
    if r.proname not in ('ew_profile_created','ew_new_code','ew_audit','ew_require_member','ew_check_timezone','ew_currency_digits') then
      execute format('grant execute on function %s to authenticated',r.signature);
    end if;
  end loop;
end $$;
revoke all on public.profiles,public.trips,public.participants,public.join_requests,public.days,public.places,public.entries,public.documents,public.expenses,public.expense_splits,public.settlements,public.change_log from anon,authenticated;
grant select on public.profiles,public.trips,public.participants,public.join_requests,public.days,public.places,public.entries,public.documents,public.expenses,public.expense_splits,public.settlements,public.change_log to authenticated;

do $$ declare t text; begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') then
    foreach t in array array['trips','participants','join_requests','days','places','entries','documents','expenses','expense_splits','settlements'] loop
      execute format('alter publication supabase_realtime add table public.%I',t);
    end loop;
  end if;
end $$;
commit;
