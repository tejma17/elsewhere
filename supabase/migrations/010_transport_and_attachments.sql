-- Travel connections are independent of places; file links retain document privacy.
begin;
alter table public.entries add constraint ew_entry_trip_unique unique(id,trip_id);
alter table public.documents add constraint ew_document_trip_unique unique(id,trip_id);
alter table public.places add column attachment_version integer not null default 0;
create table public.transports (
  id uuid primary key default gen_random_uuid(), trip_id uuid not null references public.trips on delete cascade,
  from_entry_id uuid not null, to_entry_id uuid not null,
  mode text not null check(mode in ('cab','bus','train','metro','flight','ferry','walk','cycle','other')),
  service text not null default '' check(length(service)<=120),
  departure_date date not null, departure_time time, arrival_date date not null, arrival_time time,
  departure_timezone text not null, arrival_timezone text not null,
  notes text not null default '' check(length(notes)<=10000), deleted boolean not null default false,
  version integer not null default 1, attachment_version integer not null default 0,
  created_at timestamptz not null default now(), unique(id,trip_id), check(from_entry_id<>to_entry_id),
  check(abs(arrival_date-departure_date)<=366),
  foreign key(from_entry_id,trip_id) references public.entries(id,trip_id),
  foreign key(to_entry_id,trip_id) references public.entries(id,trip_id)
);
create index ew_transports_trip on public.transports(trip_id,departure_date);
create table public.document_links (
  id uuid primary key default gen_random_uuid(), trip_id uuid not null references public.trips on delete cascade,
  document_id uuid not null, place_id uuid, transport_id uuid,
  check(num_nonnulls(place_id,transport_id)=1),
  foreign key(document_id,trip_id) references public.documents(id,trip_id) on delete cascade,
  foreign key(place_id,trip_id) references public.places(id,trip_id) on delete cascade,
  foreign key(transport_id,trip_id) references public.transports(id,trip_id) on delete cascade
);
create unique index ew_document_place_link on public.document_links(place_id,document_id) where place_id is not null;
create unique index ew_document_transport_link on public.document_links(transport_id,document_id) where transport_id is not null;
create index ew_document_links_trip on public.document_links(trip_id);
alter table public.transports enable row level security;
alter table public.document_links enable row level security;
create policy ew_transports_read on public.transports for select to authenticated using(public.ew_is_member(trip_id));
create policy ew_document_links_read on public.document_links for select to authenticated using(public.ew_is_member(trip_id) and exists(
  select 1 from public.documents d where d.id=document_links.document_id and d.trip_id=document_links.trip_id and d.status='ready' and (not d.private or d.uploader_id=auth.uid())
));
revoke all on public.transports,public.document_links from public,anon,authenticated;
grant select on public.transports,public.document_links to authenticated;

create function public.ew_save_transport(p_trip uuid,p_data jsonb,p_id uuid default null,p_version integer default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare i uuid:=coalesce(p_id,gen_random_uuid()); origin uuid:=(p_data->>'from_entry_id')::uuid; destination uuid:=(p_data->>'to_entry_id')::uuid;
  d date:=(p_data->>'departure_date')::date; a date:=(p_data->>'arrival_date')::date;
  dt time:=nullif(p_data->>'departure_time','')::time; atime time:=nullif(p_data->>'arrival_time','')::time;
  dz text; az text; tz text;
begin
  perform public.ew_require_member(p_trip);
  select timezone into tz from public.trips where id=p_trip for share;
  dz:=coalesce(nullif(p_data->>'departure_timezone',''),tz); az:=coalesce(nullif(p_data->>'arrival_timezone',''),tz);
  perform public.ew_check_timezone(dz); perform public.ew_check_timezone(az);
  if origin is null or destination is null or origin=destination then raise exception 'Choose two different itinerary stops to connect'; end if;
  perform 1 from public.entries where trip_id=p_trip and id in (origin,destination) order by id for share;
  if (select count(*) from public.entries e join public.places p on p.id=e.place_id and p.trip_id=e.trip_id
    where e.trip_id=p_trip and e.id in (origin,destination) and not e.deleted and p.category<>'transport')<>2 then raise exception 'Choose two available stops from this trip'; end if;
  if d is null or a is null or abs(a-d)>366 then raise exception 'Choose valid departure and arrival dates'; end if;
  if dt is not null and atime is not null then
    if (a+atime) at time zone az < (d+dt) at time zone dz then raise exception 'Arrival must be after departure; check dates and timezones'; end if;
  elsif dz=az and a<d then raise exception 'Arrival must be after departure'; end if;
  if p_id is null then
    insert into public.transports(id,trip_id,from_entry_id,to_entry_id,mode,service,departure_date,departure_time,arrival_date,arrival_time,departure_timezone,arrival_timezone,notes)
      values(i,p_trip,origin,destination,p_data->>'mode',coalesce(p_data->>'service',''),d,dt,a,atime,dz,az,coalesce(p_data->>'notes',''));
  else
    update public.transports set from_entry_id=origin,to_entry_id=destination,mode=p_data->>'mode',service=coalesce(p_data->>'service',''),departure_date=d,
      departure_time=dt,arrival_date=a,arrival_time=atime,departure_timezone=dz,arrival_timezone=az,notes=coalesce(p_data->>'notes',''),version=version+1
      where id=i and trip_id=p_trip and version=p_version;
    if not found then raise exception 'This connection changed. Reload and review your edit.' using errcode='40001'; end if;
  end if;
  return i;
end $$;
create function public.ew_set_transport_deleted(p_trip uuid,p_id uuid,p_version integer,p_deleted boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform public.ew_require_member(p_trip);
  update public.transports set deleted=p_deleted,version=version+1 where id=p_id and trip_id=p_trip and version=p_version;
  if not found then raise exception 'This connection changed. Reload and review your edit.' using errcode='40001'; end if;
end $$;
create function public.ew_save_document_links(p_trip uuid,p_kind text,p_id uuid,p_documents uuid[],p_version integer default 0)
returns integer language plpgsql security definer set search_path='' as $$
declare revision integer;
begin
  perform public.ew_require_member(p_trip);
  if p_kind='place' then select attachment_version into revision from public.places where id=p_id and trip_id=p_trip and not deleted for update;
  elsif p_kind='transport' then select attachment_version into revision from public.transports where id=p_id and trip_id=p_trip and not deleted for update;
  else raise exception 'Invalid attachment target'; end if;
  if revision is null then raise exception 'This attachment target is no longer available'; end if;
  if revision is distinct from p_version then raise exception 'These attachments changed. Reload before replacing them.' using errcode='40001'; end if;
  if p_documents is null or cardinality(p_documents)>12 or exists(select 1 from unnest(p_documents) id where id is null) then raise exception 'Choose up to 12 documents'; end if;
  if exists(select 1 from unnest(p_documents) requested(document_id) where not exists(select 1 from public.documents d where d.id=requested.document_id and d.trip_id=p_trip and d.status='ready' and (not d.private or d.uploader_id=auth.uid())))
    then raise exception 'A document is unavailable or private' using errcode='42501'; end if;
  -- A collaborator may replace shared links and their own private links only.
  delete from public.document_links l using public.documents d where l.document_id=d.id and l.trip_id=p_trip
    and ((p_kind='place' and l.place_id=p_id) or (p_kind='transport' and l.transport_id=p_id))
    and (not d.private or d.uploader_id=auth.uid());
  insert into public.document_links(trip_id,document_id,place_id,transport_id)
    select p_trip,id,case when p_kind='place' then p_id end,case when p_kind='transport' then p_id end from (select distinct unnest(p_documents) id) docs on conflict do nothing;
  if p_kind='place' then
    update public.documents set place_id=null where trip_id=p_trip and place_id=p_id and not (id=any(p_documents)) and (not private or uploader_id=auth.uid());
    update public.places set attachment_version=attachment_version+1 where trip_id=p_trip and id=p_id;
  else update public.transports set attachment_version=attachment_version+1 where trip_id=p_trip and id=p_id; end if;
  return revision+1;
end $$;
revoke all on function public.ew_save_transport(uuid,jsonb,uuid,integer),public.ew_set_transport_deleted(uuid,uuid,integer,boolean),public.ew_save_document_links(uuid,text,uuid,uuid[],integer) from public,anon;
grant execute on function public.ew_save_transport(uuid,jsonb,uuid,integer),public.ew_set_transport_deleted(uuid,uuid,integer,boolean),public.ew_save_document_links(uuid,text,uuid,uuid[],integer) to authenticated;

create or replace function public.ew_snapshot(p_trip uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare result jsonb;
begin
  perform public.ew_require_member(p_trip);
  select jsonb_build_object(
    'trip',to_jsonb(t),
    'participants',coalesce((select jsonb_agg(to_jsonb(p)||jsonb_build_object('display_name',u.display_name) order by p.joined_at,p.user_id) from public.participants p join public.profiles u on u.id=p.user_id where p.trip_id=t.id),'[]'),
    'days',coalesce((select jsonb_agg(d order by d.date) from public.days d where d.trip_id=t.id),'[]'),
    'places',coalesce((select jsonb_agg(p order by p.created_at,p.id) from public.places p where p.trip_id=t.id),'[]'),
    'entries',coalesce((select jsonb_agg(e order by e.position,e.id) from public.entries e where e.trip_id=t.id),'[]'),
    'transports',coalesce((select jsonb_agg(x order by x.departure_date,x.departure_time,x.id) from public.transports x where x.trip_id=t.id),'[]'),
    'document_links',coalesce((select jsonb_agg(l) from public.document_links l join public.documents d on d.id=l.document_id and d.trip_id=l.trip_id where l.trip_id=t.id and d.status='ready' and (not d.private or d.uploader_id=auth.uid())),'[]'),
    'expenses',coalesce((select jsonb_agg(to_jsonb(e)||jsonb_build_object('splits',coalesce((select jsonb_agg(s order by s.user_id) from public.expense_splits s where s.expense_id=e.id),'[]')) order by e.created_at desc) from public.expenses e where e.trip_id=t.id),'[]'),
    'settlements',coalesce((select jsonb_agg(s order by s.created_at desc) from public.settlements s where s.trip_id=t.id),'[]'),
    'documents',coalesce((select jsonb_agg(d order by d.created_at desc) from public.documents d where d.trip_id=t.id and (d.uploader_id=auth.uid() or (d.status='ready' and not d.private))),'[]'),
    'requests',coalesce((select jsonb_agg(to_jsonb(r)||jsonb_build_object('display_name',p.display_name)) from public.join_requests r join public.profiles p on p.id=r.user_id where r.trip_id=t.id and r.status='pending'),'[]'),
    'invite',public.ew_invitation(t.id),
    'history',coalesce((select jsonb_agg(h order by h.created_at desc) from (select * from public.change_log where trip_id=t.id order by created_at desc,id desc limit 100) h),'[]')
  ) into result from public.trips t where t.id=p_trip;
  return result;
end $$;


do $$ begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') then
    alter publication supabase_realtime add table public.transports,public.document_links;
  end if;
end $$;
commit;
