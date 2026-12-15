-- Separate from Elsewhere's reminders and financial data. No browser database
-- access: the Edge Function verifies the caller's Firebase identity first.
begin;
create schema if not exists sharepenny_notifications_private;
revoke all on schema sharepenny_notifications_private from public, anon, authenticated;
create table sharepenny_notifications_private.preferences (
  uid text primary key, hide_details boolean not null default false
);
create table sharepenny_notifications_private.devices (
  id uuid primary key default gen_random_uuid(), uid text not null,
  endpoint text not null unique, subscription jsonb not null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index spn_devices_owner on sharepenny_notifications_private.devices(uid);
create table sharepenny_notifications_private.events (
  id uuid primary key default gen_random_uuid(), uid text not null,
  group_id text not null, operation_id text not null check(operation_id ~* '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'),
  status text not null default 'pending', attempts integer not null default 0,
  next_at timestamptz not null default now(), lease_until timestamptz,
  created_at timestamptz not null default now(), unique(uid,group_id,operation_id)
);
create index spn_pending_events on sharepenny_notifications_private.events(next_at) where status='pending';
create table sharepenny_notifications_private.inbox (
  uid text not null, event_id uuid not null references sharepenny_notifications_private.events on delete cascade,
  notice jsonb not null, created_at timestamptz not null default now(), primary key(uid,event_id)
);
create table sharepenny_notifications_private.deliveries (
  id uuid primary key default gen_random_uuid(), event_id uuid not null,
  uid text not null, device_id uuid not null references sharepenny_notifications_private.devices on delete cascade,
  status text not null default 'pending', attempts integer not null default 0,
  next_at timestamptz not null default now(), lease_until timestamptz,
  created_at timestamptz not null default now(), unique(event_id,device_id),
  foreign key(uid,event_id) references sharepenny_notifications_private.inbox(uid,event_id) on delete cascade
);
create index spn_pending_deliveries on sharepenny_notifications_private.deliveries(next_at) where status='pending';
alter table sharepenny_notifications_private.preferences enable row level security;
alter table sharepenny_notifications_private.devices enable row level security;
alter table sharepenny_notifications_private.events enable row level security;
alter table sharepenny_notifications_private.inbox enable row level security;
alter table sharepenny_notifications_private.deliveries enable row level security;
revoke all on all tables in schema sharepenny_notifications_private from public,anon,authenticated;

-- Immediate wake-ups are asynchronous. The dedicated worker token is provisioned
-- separately in Vault; no application token or provider key enters this migration.
create function sharepenny_notifications_private.wake() returns void
language plpgsql security definer set search_path='' as $$
declare secret text;
begin
  if current_setting('sharepenny.notification_wake',true)='1' then return;end if;
  if not exists(select 1 from sharepenny_notifications_private.events where status='pending' and next_at<=now() and (lease_until is null or lease_until<now()))
    and not exists(select 1 from sharepenny_notifications_private.deliveries where status='pending' and created_at>now()-interval '1 day' and next_at<=now() and (lease_until is null or lease_until<now())) then return;end if;
  select decrypted_secret into secret from vault.decrypted_secrets where name='sharepenny_notification_worker_secret' limit 1;
  if secret is null then return;end if;
  perform set_config('sharepenny.notification_wake','1',true);
  perform net.http_post(url:='https://edlafwbjecwmmskyycgh.supabase.co/functions/v1/sharepenny-notifications',
    headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||secret),body:='{"action":"work"}'::jsonb,timeout_milliseconds:=10000);
exception when undefined_table or undefined_function then return;
end $$;
revoke all on function sharepenny_notifications_private.wake() from public,anon,authenticated;
create function sharepenny_notifications_private.event_wake() returns trigger
language plpgsql security definer set search_path='' as $$
begin perform sharepenny_notifications_private.wake();return new;end $$;
revoke all on function sharepenny_notifications_private.event_wake() from public,anon,authenticated;
create trigger spn_expense_event after insert or update of next_at on sharepenny_notifications_private.events
  for each row execute function sharepenny_notifications_private.event_wake();

create function public.sp_notification_store(p_action text, p_uid text default '', p_data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare e sharepenny_notifications_private.events; item jsonb; n integer; result jsonb;
begin
  if p_action='status' then
    return jsonb_build_object('subscribed',exists(select 1 from sharepenny_notifications_private.devices where uid=p_uid and endpoint=p_data->>'endpoint'),
      'hideDetails',coalesce((select hide_details from sharepenny_notifications_private.preferences where uid=p_uid),false));
  elsif p_action='subscribe' then
    perform pg_advisory_xact_lock(hashtextextended('spn-device:'||p_uid,0));
    -- A shared device changing accounts must not retain its previous queue.
    delete from sharepenny_notifications_private.devices where endpoint=p_data->>'endpoint' and uid<>p_uid;
    if not exists(select 1 from sharepenny_notifications_private.devices where endpoint=p_data->>'endpoint') and
      (select count(*) from sharepenny_notifications_private.devices where uid=p_uid)>=10 then
      raise exception 'Device limit reached. Disconnect an older device first.';
    end if;
    insert into sharepenny_notifications_private.devices(uid,endpoint,subscription) values(p_uid,p_data->>'endpoint',p_data)
    on conflict(endpoint) do update set uid=excluded.uid,subscription=excluded.subscription,updated_at=now();
    return '{"subscribed":true}';
  elsif p_action='unsubscribe' then
    delete from sharepenny_notifications_private.devices where uid=p_uid and endpoint=p_data->>'endpoint';return '{}';
  elsif p_action='preferences' then
    insert into sharepenny_notifications_private.preferences(uid,hide_details) values(p_uid,(p_data->>'hideDetails')::boolean)
    on conflict(uid) do update set hide_details=excluded.hide_details;return '{}';
  elsif p_action='prepare' then
    if not exists(select 1 from sharepenny_notifications_private.events where uid=p_uid and group_id=p_data->>'groupId' and operation_id=(p_data->>'operationId')) and
      (select count(*) from sharepenny_notifications_private.events where uid=p_uid and created_at>now()-interval '1 minute')>=100 then
      raise exception 'Too many requests. Retry shortly.';
    end if;
    insert into sharepenny_notifications_private.events(uid,group_id,operation_id) values(p_uid,p_data->>'groupId',p_data->>'operationId')
    on conflict(uid,group_id,operation_id) do update set next_at=case when sharepenny_notifications_private.events.status='pending' then now() else sharepenny_notifications_private.events.next_at end
    returning * into e;return jsonb_build_object('id',e.id);
  elsif p_action='claim_events' then
    with selected as (
      select id from sharepenny_notifications_private.events where status='pending' and next_at<=now() and (lease_until is null or lease_until<now())
        and (p_uid='' or (uid=p_uid and operation_id=(p_data->>'operationId') and group_id=p_data->>'groupId'))
      order by created_at limit 10 for update skip locked
    ), claimed as (
      update sharepenny_notifications_private.events set lease_until=now()+interval '2 minutes',attempts=attempts+1
      where id in (select id from selected) returning *
    ) select coalesce(jsonb_agg(to_jsonb(claimed)),'[]') into result from claimed;return result;
  elsif p_action='complete_event' then
    select * into e from sharepenny_notifications_private.events where id=(p_data->>'id')::uuid for update;
    if e.id is null or e.status<>'pending' then return '{}';end if;
    if jsonb_array_length(p_data->'notices')>50 then raise exception 'Too many recipients.';end if;
    for item in select value from jsonb_array_elements(p_data->'notices') loop
      insert into sharepenny_notifications_private.inbox(uid,event_id,notice) values(item->>'uid',e.id,item->'notice') on conflict do nothing;
      insert into sharepenny_notifications_private.deliveries(event_id,uid,device_id)
        select e.id,d.uid,d.id from sharepenny_notifications_private.devices d where d.uid=item->>'uid' and d.created_at<=now() on conflict do nothing;
    end loop;
    update sharepenny_notifications_private.events set status='done',lease_until=null where id=e.id;
    perform sharepenny_notifications_private.wake();return '{}';
  elsif p_action='retry_event' then
    update sharepenny_notifications_private.events set lease_until=null,
      status=case when created_at<now()-interval '7 days' then 'expired' else 'pending' end,
      next_at=now()+make_interval(secs=>least(3600,10*power(2,least(attempts,8)))::integer)
      where id=(p_data->>'id')::uuid and status='pending';return '{}';
  elsif p_action='claim_deliveries' then
    with selected as (
      select id from sharepenny_notifications_private.deliveries where status='pending' and next_at<=now() and (lease_until is null or lease_until<now()) and created_at>now()-interval '1 day'
      order by created_at limit 30 for update skip locked
    ), claimed as (
      update sharepenny_notifications_private.deliveries set lease_until=now()+interval '2 minutes',attempts=attempts+1 where id in (select id from selected) returning *
    ) select coalesce(jsonb_agg(to_jsonb(c)||jsonb_build_object('subscription',d.subscription,'notice',i.notice,'hideDetails',coalesce(p.hide_details,false))),'[]') into result
      from claimed c join sharepenny_notifications_private.devices d on d.id=c.device_id
      join sharepenny_notifications_private.inbox i on i.event_id=c.event_id and i.uid=c.uid left join sharepenny_notifications_private.preferences p on p.uid=c.uid;
    return result;
  elsif p_action='finish_delivery' then
    if coalesce((p_data->>'gone')::boolean,false) then
      delete from sharepenny_notifications_private.devices where id=(select device_id from sharepenny_notifications_private.deliveries where id=(p_data->>'id')::uuid);
    else
      update sharepenny_notifications_private.deliveries set lease_until=null,
        status=case when (p_data->>'sent')::boolean then 'sent' when coalesce((p_data->>'skipped')::boolean,false) then 'skipped' when attempts>=8 then 'failed' else 'pending' end,
        next_at=now()+make_interval(secs=>least(3600,15*power(2,least(attempts,8)))::integer) where id=(p_data->>'id')::uuid;
    end if;return '{}';
  elsif p_action='preview' then
    select subscription into result from sharepenny_notifications_private.devices where uid=p_uid and endpoint=p_data->>'endpoint';return result;
  elsif p_action='cleanup' then
    delete from sharepenny_notifications_private.events where id in (select id from sharepenny_notifications_private.events where created_at<now()-interval '30 days' limit 500);
    delete from sharepenny_notifications_private.devices where updated_at<now()-interval '90 days';return '{}';
  end if;
  raise exception 'Unsupported notification action.';
end $$;
revoke all on function public.sp_notification_store(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.sp_notification_store(text,text,jsonb) to service_role;
commit;
