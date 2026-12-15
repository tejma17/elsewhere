-- Web Push subscriptions are private, account/device-scoped and never in MCP snapshots.
begin;
create table elsewhere_private.checklist_push_devices (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade,
  endpoint text not null unique, p256dh text not null, auth text not null,
  created_at timestamptz not null default now()
);
create table elsewhere_private.checklist_push_trips (
  device_id uuid not null references elsewhere_private.checklist_push_devices on delete cascade,
  trip_id uuid not null references public.trips on delete cascade,
  enabled_at timestamptz not null default now(), primary key(device_id,trip_id)
);
create table elsewhere_private.checklist_deliveries (
  id uuid primary key default gen_random_uuid(), item_id uuid not null references public.checklist_items on delete cascade,
  revision uuid not null, device_id uuid not null references elsewhere_private.checklist_push_devices on delete cascade,
  attempts integer not null default 0, retry_at timestamptz not null default now(), delivered_at timestamptz,
  unique(item_id,revision,device_id)
);
revoke all on elsewhere_private.checklist_push_devices,elsewhere_private.checklist_push_trips,elsewhere_private.checklist_deliveries from public,anon,authenticated;
create function public.ew_register_checklist_push(p_trip uuid,p_subscription jsonb,p_enabled boolean default true)
returns boolean language plpgsql security definer set search_path='' as $$
declare device uuid; v_endpoint text:=p_subscription->>'endpoint';
begin
  if auth.uid() is null then raise exception 'Sign in to enable reminders.' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('checklist-push:'||auth.uid()::text,0));
  if not coalesce(p_enabled,true) then
    delete from elsewhere_private.checklist_push_trips where trip_id=p_trip and device_id in (select id from elsewhere_private.checklist_push_devices where user_id=auth.uid() and checklist_push_devices.endpoint=v_endpoint);
    return false;
  end if;
  perform public.ew_require_member(p_trip);
  if v_endpoint is null or length(v_endpoint)>2000 or v_endpoint !~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-zA-Z0-9-]+\.notify\.windows\.com)/[^[:space:]]+$'
    or coalesce(p_subscription->'keys'->>'p256dh','') !~ '^[A-Za-z0-9_-]{87}$' or coalesce(p_subscription->'keys'->>'auth','') !~ '^[A-Za-z0-9_-]{22}$' then
    raise exception 'This browser could not register notifications. Try enabling them again.';
  end if;
  if (select count(*) from elsewhere_private.checklist_push_devices where user_id=auth.uid())>=10
    and not exists(select 1 from elsewhere_private.checklist_push_devices where checklist_push_devices.endpoint=v_endpoint and user_id=auth.uid()) then raise exception 'Reminders are already enabled on ten devices. Turn them off on an old device first.'; end if;
  -- A shared browser can switch accounts. A subscription belongs to one account only.
  delete from elsewhere_private.checklist_push_devices where checklist_push_devices.endpoint=v_endpoint and user_id<>auth.uid();
  insert into elsewhere_private.checklist_push_devices(user_id,endpoint,p256dh,auth)
    values(auth.uid(),v_endpoint,p_subscription->'keys'->>'p256dh',p_subscription->'keys'->>'auth')
    on conflict(endpoint) do update set p256dh=excluded.p256dh,auth=excluded.auth returning id into device;
  insert into elsewhere_private.checklist_push_trips(device_id,trip_id) values(device,p_trip) on conflict do nothing;
  return true;
end $$;
create function public.ew_checklist_push_status(p_trip uuid,p_endpoint text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  perform public.ew_require_member(p_trip);
  return exists(select 1 from elsewhere_private.checklist_push_devices d join elsewhere_private.checklist_push_trips t on t.device_id=d.id where d.user_id=auth.uid() and d.endpoint=p_endpoint and t.trip_id=p_trip);
end $$;
create function public.ew_forget_checklist_push(p_endpoint text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode='42501'; end if;
  delete from elsewhere_private.checklist_push_devices where user_id=auth.uid() and endpoint=p_endpoint;
end $$;
revoke all on function public.ew_register_checklist_push(uuid,jsonb,boolean),public.ew_checklist_push_status(uuid,text),public.ew_forget_checklist_push(text) from public,anon;
grant execute on function public.ew_register_checklist_push(uuid,jsonb,boolean),public.ew_checklist_push_status(uuid,text),public.ew_forget_checklist_push(text) to authenticated;

-- A cron invocation claims a bounded batch. Retries retain a stable notification tag.
create function public.ew_claim_checklist_reminders() returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  insert into elsewhere_private.checklist_deliveries(item_id,revision,device_id)
    select c.id,c.reminder_revision,d.id from public.checklist_items c
    join public.trips trip on trip.id=c.trip_id and trip.deleted_at is null and not trip.archived
    join elsewhere_private.checklist_push_trips t on t.trip_id=c.trip_id and c.remind_at>=t.enabled_at
    join elsewhere_private.checklist_push_devices d on d.id=t.device_id
    join public.participants p on p.trip_id=c.trip_id and p.user_id=d.user_id and p.active
    where not c.deleted and not c.completed and c.remind_at<=now() and c.remind_at>now()-interval '24 hours'
      and not exists(select 1 from elsewhere_private.checklist_deliveries old where old.item_id=c.id and old.revision=c.reminder_revision and old.device_id=d.id)
    order by c.remind_at,c.id,d.id limit 100 on conflict do nothing;
  with ready as (
    select delivery.id from elsewhere_private.checklist_deliveries delivery
    join public.checklist_items c on c.id=delivery.item_id and c.reminder_revision=delivery.revision and not c.deleted and not c.completed
    join public.trips trip on trip.id=c.trip_id and trip.deleted_at is null and not trip.archived
    join elsewhere_private.checklist_push_devices d on d.id=delivery.device_id
    join elsewhere_private.checklist_push_trips t on t.device_id=d.id and t.trip_id=c.trip_id
    join public.participants p on p.trip_id=c.trip_id and p.user_id=d.user_id and p.active
    where delivery.delivered_at is null and delivery.attempts<5 and delivery.retry_at<=now()
      and c.remind_at<=now() and c.remind_at>now()-interval '24 hours'
    order by c.remind_at,delivery.id for update of delivery skip locked limit 100
  ), claimed as (
    update elsewhere_private.checklist_deliveries set attempts=attempts+1,retry_at=now()+interval '5 minutes' where id in (select id from ready) returning *
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',j.id,'item_id',c.id,'revision',c.reminder_revision,'trip_id',c.trip_id,'trip_name',trip.name,'title',c.title,
    'subscription',jsonb_build_object('endpoint',d.endpoint,'keys',jsonb_build_object('p256dh',d.p256dh,'auth',d.auth)))),'[]') into result
    from claimed j join public.checklist_items c on c.id=j.item_id join public.trips trip on trip.id=c.trip_id join elsewhere_private.checklist_push_devices d on d.id=j.device_id;
  -- Retain a short audit window, not an ever-growing delivery log.
  delete from elsewhere_private.checklist_deliveries where retry_at<now()-interval '30 days';
  return result;
end $$;
create function public.ew_finish_checklist_reminder(p_id uuid,p_success boolean,p_gone boolean default false) returns void
language plpgsql security definer set search_path='' as $$
begin
  if p_gone then delete from elsewhere_private.checklist_push_devices where id=(select device_id from elsewhere_private.checklist_deliveries where id=p_id);
  elsif p_success then update elsewhere_private.checklist_deliveries set delivered_at=now() where id=p_id; end if;
end $$;
revoke all on function public.ew_claim_checklist_reminders(),public.ew_finish_checklist_reminder(uuid,boolean,boolean) from public,anon,authenticated;
grant execute on function public.ew_claim_checklist_reminders(),public.ew_finish_checklist_reminder(uuid,boolean,boolean) to service_role;
notify pgrst,'reload schema';
commit;
