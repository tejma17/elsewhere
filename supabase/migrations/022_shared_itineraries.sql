-- Sharing is opt-in. A high-entropy link grants itinerary reads only, never membership.
begin;
create table elsewhere_private.itinerary_shares (
  trip_id uuid primary key references public.trips on delete cascade,
  token text not null unique check(token ~ '^[a-f0-9]{64}$'),
  enabled boolean not null default true
);
create table public.guest_join_requests (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips on delete cascade,
  display_name text not null check(length(display_name) between 1 and 100),
  status text not null default 'pending' check(status in ('pending','approved','rejected')),
  created_at timestamptz not null default now(),
  unique(id,trip_id)
);
create table elsewhere_private.guest_credentials (
  request_id uuid primary key references public.guest_join_requests on delete cascade,
  trip_id uuid not null references public.trips on delete cascade,
  digest bytea not null,
  signed_in_user uuid references public.profiles,
  unique(trip_id,digest)
);
create index ew_guest_requests_trip on public.guest_join_requests(trip_id,status,created_at);
create table elsewhere_private.share_join_usage (
  trip_id uuid references public.trips on delete cascade,
  hour timestamptz not null,
  requests integer not null,
  primary key(trip_id,hour)
);
revoke all on elsewhere_private.itinerary_shares,elsewhere_private.guest_credentials,elsewhere_private.share_join_usage from public,anon,authenticated;
alter table public.guest_join_requests enable row level security;
revoke all on public.guest_join_requests from public,anon,authenticated;
grant select on public.guest_join_requests to authenticated;
create policy ew_guest_requests_members on public.guest_join_requests for select to authenticated using(public.ew_is_member(trip_id));

create function public.ew_itinerary_share(p_trip uuid,p_enabled boolean default null,p_rotate boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r elsewhere_private.itinerary_shares;
begin
  perform public.ew_require_member(p_trip);
  perform 1 from public.trips where id=p_trip for update;
  select * into r from elsewhere_private.itinerary_shares where trip_id=p_trip;
  if r.trip_id is null and p_enabled is true then
    insert into elsewhere_private.itinerary_shares(trip_id,token) values(p_trip,replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-',''));
  elsif r.trip_id is not null then
    update elsewhere_private.itinerary_shares set enabled=coalesce(p_enabled,enabled),
      token=case when p_rotate then replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','') else token end where trip_id=p_trip;
  end if;
  select * into r from elsewhere_private.itinerary_shares where trip_id=p_trip;
  return jsonb_build_object('enabled',coalesce(r.enabled,false),'token',r.token);
end $$;

create function public.ew_shared_itinerary(p_token text,p_guest_token text default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare t uuid; result jsonb; state text; guest text;
begin
  if p_token is null or p_token !~ '^[a-f0-9]{64}$' then raise exception 'This itinerary link is unavailable. Ask for a new link.'; end if;
  select s.trip_id into t from elsewhere_private.itinerary_shares s join public.trips x on x.id=s.trip_id where s.token=p_token and s.enabled and not x.archived;
  if t is null then raise exception 'This itinerary link is unavailable. Ask for a new link.'; end if;
  -- Construct an allowlist. Never return a full snapshot or to_jsonb(trips).
  select jsonb_build_object(
    'trip',jsonb_build_object('id',x.id,'name',x.name,'destinations',x.destinations,'start_date',x.start_date,'end_date',x.end_date,'timezone',x.timezone,'tags',x.tags,'maps_enabled',x.maps_enabled,
      'banner',case when x.banner->>'kind'='commons' then jsonb_build_object('kind','commons','url',x.banner->'url','source',x.banner->'source','artist',x.banner->'artist','title',x.banner->'title','license',x.banner->'license','license_url',x.banner->'license_url') else null end),
    'days',coalesce((select jsonb_agg(jsonb_build_object('date',d.date,'timezone',d.timezone,'notes',d.notes) order by d.date) from public.days d where d.trip_id=t),'[]'),
    'places',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'title',p.title,'category',p.category,'notes',p.notes,'tags',p.tags,'lat',p.lat,'lng',p.lng) order by p.created_at,p.id) from public.places p where p.trip_id=t and not p.deleted and exists(select 1 from public.entries e where e.trip_id=t and e.place_id=p.id and not e.deleted)),'[]'),
    'entries',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'place_id',e.place_id,'date',e.date,'time',e.time,'duration',e.duration,'notes',e.notes,'arrival_time',e.arrival_time,'arrival_date',e.arrival_date,'departure_timezone',e.departure_timezone,'arrival_timezone',e.arrival_timezone,'visited',e.visited,'position',e.position) order by e.position,e.id) from public.entries e join public.places p on p.id=e.place_id where e.trip_id=t and not e.deleted and not p.deleted),'[]'),
    'transports',coalesce((select jsonb_agg(jsonb_build_object('id',l.id,'from_entry_id',l.from_entry_id,'to_entry_id',l.to_entry_id,'mode',l.mode,'service',l.service,'departure_date',l.departure_date,'departure_time',l.departure_time,'arrival_date',l.arrival_date,'arrival_time',l.arrival_time,'departure_timezone',l.departure_timezone,'arrival_timezone',l.arrival_timezone,'notes',l.notes) order by l.departure_date,l.departure_time,l.id) from public.transports l join public.entries a on a.id=l.from_entry_id join public.entries b on b.id=l.to_entry_id join public.places ap on ap.id=a.place_id join public.places bp on bp.id=b.place_id where l.trip_id=t and not l.deleted and not a.deleted and not b.deleted and not ap.deleted and not bp.deleted),'[]')
  ) into result from public.trips x where x.id=t;
  if public.ew_is_member(t) then state:='member';
  elsif auth.uid() is not null then select status into state from public.join_requests where trip_id=t and user_id=auth.uid();
  elsif p_guest_token ~ '^[a-f0-9]{64}$' then
    select r.status,r.display_name into state,guest from public.guest_join_requests r join elsewhere_private.guest_credentials c on c.request_id=r.id where c.trip_id=t and c.digest=sha256(convert_to(p_guest_token,'UTF8'));
  end if;
  return result||jsonb_build_object('access',coalesce(state,'visitor'),'guest_name',guest);
end $$;

create function public.ew_request_shared_join(p_token text,p_guest_token text default null,p_name text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare t uuid; state text; rid uuid; used integer; u uuid:=auth.uid(); name text:=trim(p_name);
begin
  if p_token is null or p_token !~ '^[a-f0-9]{64}$' then raise exception 'This itinerary link is unavailable. Ask for a new link.'; end if;
  select s.trip_id into t from elsewhere_private.itinerary_shares s join public.trips x on x.id=s.trip_id where s.token=p_token and s.enabled and not x.archived;
  if t is null then raise exception 'This itinerary link is unavailable. Ask for a new link.'; end if;
  perform 1 from public.trips where id=t for update;
  if not exists(select 1 from elsewhere_private.itinerary_shares s join public.trips x on x.id=s.trip_id where s.trip_id=t and s.token=p_token and s.enabled and not x.archived) then raise exception 'This itinerary link is unavailable. Ask for a new link.'; end if;
  if public.ew_is_member(t) then return jsonb_build_object('status','member','trip_id',t); end if;
  if u is not null then
    select status into state from public.join_requests where trip_id=t and user_id=u;
    if state='pending' then return jsonb_build_object('status','pending','trip_id',t); end if;
  else
    if p_guest_token is null or p_guest_token !~ '^[a-f0-9]{64}$' or name is null or length(name) not between 1 and 100 or name ~ '[[:cntrl:]]' then raise exception 'Enter your name to request joining as a guest.'; end if;
    select r.status into state from public.guest_join_requests r join elsewhere_private.guest_credentials c on c.request_id=r.id where c.trip_id=t and c.digest=sha256(convert_to(p_guest_token,'UTF8'));
    if state in ('pending','approved') then return jsonb_build_object('status',state,'trip_id',t); end if;
  end if;
  if state='rejected' then raise exception 'This request was declined. Contact someone in the trip before requesting again.'; end if;
  insert into elsewhere_private.share_join_usage values(t,date_trunc('hour',now()),1)
    on conflict(trip_id,hour) do update set requests=elsewhere_private.share_join_usage.requests+1 returning requests into used;
  if used>100 then return jsonb_build_object('error','This trip has received many requests. Please try again later.'); end if;
  delete from elsewhere_private.share_join_usage where trip_id=t and hour<now()-interval '1 day';
  if u is not null then
    -- A public-view link always requires approval, even when code invites allow instant joining.
    insert into public.join_requests(trip_id,user_id) values(t,u) on conflict(trip_id,user_id) do update set status='pending',created_at=now();
    if p_guest_token ~ '^[a-f0-9]{64}$' then
      update elsewhere_private.guest_credentials set signed_in_user=u where trip_id=t and digest=sha256(convert_to(p_guest_token,'UTF8')) and (signed_in_user is null or signed_in_user=u);
    end if;
  else
    if (select count(*) from public.guest_join_requests where trip_id=t and status in ('pending','approved'))>=100 then raise exception 'This trip has reached its guest limit. Contact someone in the trip.'; end if;
    insert into public.guest_join_requests(trip_id,display_name) values(t,name) returning id into rid;
    insert into elsewhere_private.guest_credentials(request_id,trip_id,digest) values(rid,t,sha256(convert_to(p_guest_token,'UTF8')));
  end if;
  return jsonb_build_object('status','pending','trip_id',t);
end $$;

create function public.ew_trip_guests(p_trip uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform public.ew_require_member(p_trip);
  return coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'display_name',r.display_name,'status',r.status) order by r.created_at) from public.guest_join_requests r join elsewhere_private.guest_credentials c on c.request_id=r.id where r.trip_id=p_trip and r.status in ('pending','approved') and not exists(select 1 from public.participants p where p.trip_id=p_trip and p.user_id=c.signed_in_user and p.active)),'[]');
end $$;
create function public.ew_review_guest(p_trip uuid,p_request uuid,p_approve boolean) returns void language plpgsql security definer set search_path='' as $$
begin
  perform public.ew_require_member(p_trip);
  update public.guest_join_requests set status=case when p_approve then 'approved' else 'rejected' end where id=p_request and trip_id=p_trip and status='pending';
  if not found then raise exception 'This request has already been handled. Refresh the trip.'; end if;
end $$;
revoke all on function public.ew_itinerary_share(uuid,boolean,boolean),public.ew_shared_itinerary(text,text),public.ew_request_shared_join(text,text,text),public.ew_trip_guests(uuid),public.ew_review_guest(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.ew_shared_itinerary(text,text),public.ew_request_shared_join(text,text,text) to anon,authenticated;
grant execute on function public.ew_itinerary_share(uuid,boolean,boolean),public.ew_trip_guests(uuid),public.ew_review_guest(uuid,uuid,boolean) to authenticated;
do $$ begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') then alter publication supabase_realtime add table public.guest_join_requests; end if;
end $$;
notify pgrst,'reload schema';
commit;
