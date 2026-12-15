-- Quiet routine plan edits across separate UI/MCP transactions. Financial,
-- membership and security events retain individual delivery and existing RLS.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
-- Refuse to overwrite an unreviewed concurrent notification implementation.
do $$ begin
 if not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='elsewhere_private' and p.proname='ew_activity_capture' and md5(p.prosrc)='fb7a3502930c237ada0d371aeec701e0') then raise exception 'Notification baseline changed: elsewhere_private.ew_activity_capture';end if;
 if not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='elsewhere_private' and p.proname='ew_activity_queue' and md5(p.prosrc)='f608bb50b8b907e8d77c3e1bbe5036f9') then raise exception 'Notification baseline changed: elsewhere_private.ew_activity_queue';end if;
 if not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='ew_claim_activity_push' and md5(p.prosrc)='8c6b0f45b8f27c6438adb2168cd28c85') then raise exception 'Notification baseline changed: public.ew_claim_activity_push';end if;
 if not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='elsewhere_private' and p.proname='ew_trip_settings_activity' and md5(p.prosrc)='ec6972f69ab9a39720e1c4e0aa1481d0') then raise exception 'Notification baseline changed: elsewhere_private.ew_trip_settings_activity';end if;
 if not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='elsewhere_private' and p.proname='ew_activity_email_major' and md5(p.prosrc)='082023926890021d95c7b8a34be23357') then raise exception 'Notification baseline changed: elsewhere_private.ew_activity_email_major';end if;
 if not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='elsewhere_private' and p.proname='ew_wake_activity' and md5(p.prosrc)='0bfaa0ccb03d843dbcde1327e6418695') then raise exception 'Notification baseline changed: elsewhere_private.ew_wake_activity';end if;
end $$;

alter table public.activity_notifications
  add column changes jsonb not null default '[]'::jsonb check(jsonb_typeof(changes)='array'),
  add column change_count integer not null default 0 check(change_count between 0 and 200),
  add column changes_truncated boolean not null default false,
  add column changed_at timestamptz not null default now(),
  add column deliver_after timestamptz not null default now();
-- Routine details stay off the Realtime inbox row. Large AI edits update only
-- their own small private change record, not a growing public JSON payload.
create table elsewhere_private.activity_plan_changes (
 notification_id uuid not null references public.activity_notifications(id) on delete cascade,
 change_key text not null,entity text not null,label text not null,
 before_data jsonb,after_data jsonb,ordinal bigint generated always as identity,
 primary key(notification_id,change_key)
);
revoke all on elsewhere_private.activity_plan_changes from public,anon,authenticated;
create index ew_activity_open_plan_batch on public.activity_notifications
  (trip_id,actor_id,recipient_id,changed_at desc) where event_type='plan_updated';
alter table elsewhere_private.activity_push_deliveries add column cancelled_at timestamptz;
-- Keep the historical inbox, but do not deliver a backlog of obsolete routine
-- alerts after this update. Already claimed or sent alerts are left alone.
update elsewhere_private.activity_push_deliveries j set cancelled_at=now()
 from public.activity_notifications n where n.id=j.notification_id and j.attempts=0 and j.delivered_at is null
 and (n.category='itinerary' or n.event_type in ('trip_updated','trip_archived','trip_restored'));

-- Never persist tokens, invitation codes, private-file metadata or raw records.
create function elsewhere_private.ew_activity_snapshot(p_entity text,p_data jsonb) returns jsonb
language sql immutable set search_path='' as $$
 select case when p_data is null then null else coalesce((select jsonb_object_agg(key,
   case when jsonb_typeof(value)='string' then to_jsonb(left(value#>>'{}',1500)) else value end)
 from jsonb_each(p_data) where key=any(case p_entity
  when 'entries' then array['date','time','duration','notes','arrival_date','arrival_time','visited','position','deleted']
  when 'places' then array['title','category','address','notes','tags','deleted']
  when 'days' then array['date','notes']
  when 'transports' then array['mode','service','departure_date','departure_time','arrival_date','arrival_time','notes','deleted']
  when 'trips' then array['name','destinations','start_date','end_date','currency','timezone','archived','expense_provider']
  when 'expenses' then array['title','date','currency','original_minor','base_minor','payer_id','method','split_input','notes','deleted']
  when 'settlements' then array['from_id','to_id','amount_minor','date','notes','deleted']
  else array[]::text[] end)), '{}'::jsonb) end;
$$;
create function elsewhere_private.ew_merge_activity_change(p_changes jsonb,p_change jsonb) returns jsonb
language plpgsql immutable set search_path='' as $$
declare item jsonb; merged jsonb:=p_change; result jsonb:='[]';
begin
 for item in select value from jsonb_array_elements(p_changes) loop
  if item->>'key'=p_change->>'key' then merged:=jsonb_set(merged,'{before}',coalesce(item->'before','null'::jsonb));
  else result:=result||jsonb_build_array(item);end if;
 end loop;
 if merged->'before'=merged->'after' or (merged->'before'='null'::jsonb and merged->'after'->>'deleted'='true') then return result;end if;
 if jsonb_array_length(result)<200 then result:=result||jsonb_build_array(merged);end if;
 return result;
end $$;
revoke all on function elsewhere_private.ew_activity_snapshot(text,jsonb),elsewhere_private.ew_merge_activity_change(jsonb,jsonb) from public,anon,authenticated;

create function elsewhere_private.ew_batch_plan_change(p_trip uuid,p_actor uuid,p_category text,p_entity text,p_key text,p_label text,p_before jsonb,p_after jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare member uuid; notice public.activity_notifications; who text; trip_name text; item jsonb; merged jsonb; deadline timestamptz;
 echo boolean:=coalesce(auth.jwt()->>'client_id','')<>''; amount integer; previous elsewhere_private.activity_plan_changes; fresh boolean; truncated boolean; only_label text;
begin
 if p_actor is null or not exists(select 1 from public.participants where trip_id=p_trip and user_id=p_actor and active) then return;end if;
 select name into trip_name from public.trips where id=p_trip and deleted_at is null;if not found then return;end if;
 if p_before is not distinct from p_after or (p_before is null and p_after->>'deleted'='true') then return;end if;
 select display_name into who from public.profiles where id=p_actor;who:=coalesce(who,'A traveller');
 item:=jsonb_build_object('key',p_key,'entity',p_entity,'label',left(p_label,200),'before',p_before,'after',p_after);
 perform pg_advisory_xact_lock(hashtextextended('ew-plan-batch:'||p_trip::text||':'||p_actor::text,0));
 for member in select user_id from public.participants where trip_id=p_trip and active and (echo or user_id<>p_actor) loop
  select * into notice from public.activity_notifications n
   where n.trip_id=p_trip and n.actor_id=p_actor and n.recipient_id=member and n.event_type='plan_updated'
    and n.deliver_after>now() and n.created_at>now()-interval '15 minutes'
    and not exists(select 1 from elsewhere_private.activity_push_deliveries j where j.notification_id=n.id and (j.attempts>0 or j.delivered_at is not null))
   order by n.changed_at desc limit 1 for update;
  fresh:=not found;
  if fresh then
   insert into public.activity_notifications(recipient_id,trip_id,category,event_type,event_key,actor_id,title,body,trip_name,change_count,deliver_after)
   values(member,p_trip,p_category,'plan_updated','plan:'||gen_random_uuid()::text,p_actor,'Trip plan updated',who||' updated '||left(p_label,200)||'.',trip_name,1,now()+interval '5 minutes') returning * into notice;
  end if;
  select * into previous from elsewhere_private.activity_plan_changes where notification_id=notice.id and change_key=p_key;
  if found then
   merged:=elsewhere_private.ew_merge_activity_change(jsonb_build_array(jsonb_build_object('key',p_key,'before',previous.before_data,'after',previous.after_data)),item);
  else merged:=elsewhere_private.ew_merge_activity_change('[]',item);end if;
  truncated:=notice.changes_truncated;
  if jsonb_array_length(merged)=0 then
   delete from elsewhere_private.activity_plan_changes where notification_id=notice.id and change_key=p_key;
  elsif previous.notification_id is not null or (select count(*) from elsewhere_private.activity_plan_changes where notification_id=notice.id)<200 then
   insert into elsewhere_private.activity_plan_changes(notification_id,change_key,entity,label,before_data,after_data)
    values(notice.id,p_key,p_entity,left(p_label,200),merged->0->'before',merged->0->'after')
    on conflict(notification_id,change_key) do update set label=excluded.label,after_data=excluded.after_data;
  else truncated:=true;end if;
  if not fresh then
   select count(*),min(label) into amount,only_label from elsewhere_private.activity_plan_changes where notification_id=notice.id;
   deadline:=least(notice.created_at+interval '15 minutes',now()+interval '5 minutes');
   update public.activity_notifications set change_count=amount,changed_at=now(),deliver_after=deadline,changes_truncated=truncated,read_at=null,
    category=case when notice.category='itinerary' or p_category='itinerary' then 'itinerary' else 'settings' end,
    body=case when amount=0 then who||' reverted the plan changes.' when amount=1 then who||' updated '||coalesce(only_label,'the trip plan')||'.'
      else who||' updated '||amount||' items in the trip plan. Open to see what changed.' end where id=notice.id;
   update elsewhere_private.activity_push_deliveries set retry_at=deadline where notification_id=notice.id and attempts=0 and delivered_at is null;
   -- A device may opt in during an open batch. Queue only the new edit's
   -- current subscribers; never change their notification preferences.
   insert into elsewhere_private.activity_push_deliveries(notification_id,device_id,retry_at)
    select notice.id,id,deadline from elsewhere_private.checklist_push_devices where user_id=member and activity_enabled_at is not null
    on conflict(notification_id,device_id) do nothing;
  end if;
 end loop;
end $$;
revoke all on function elsewhere_private.ew_batch_plan_change(uuid,uuid,text,text,text,text,jsonb,jsonb) from public,anon,authenticated;

create or replace function elsewhere_private.ew_activity_capture() returns trigger language plpgsql security definer set search_path='' as $$
declare n jsonb:=case when tg_op<>'DELETE' then to_jsonb(new) end; o jsonb:=case when tg_op<>'INSERT' then to_jsonb(old) end;
  trip uuid:=coalesce(n->>'trip_id',o->>'trip_id')::uuid; actor uuid:=auth.uid(); typ text; label text; before_value jsonb; after_value jsonb;
begin
  if tg_table_name='participants' then
    if tg_op='INSERT' and new.active or tg_op='UPDATE' and new.active and not old.active then typ:='joined';
    elsif tg_op='UPDATE' and old.active and not new.active then typ:=case when new.removed_at is not null then 'removed' else 'left' end;
    else return coalesce(new,old);end if;
    if not new.active then delete from public.activity_notifications where trip_id=trip and recipient_id=new.user_id
      and not (event_type='trip_deleted' and category='settings' and exists(select 1 from public.trips t where t.id=trip and t.deleted_at is not null));end if;
    perform elsewhere_private.ew_emit_activity(trip,'trip',typ,coalesce(actor,new.user_id),new.user_id);
  elsif tg_table_name='guest_join_requests' then
    if tg_op='UPDATE' and new.status='approved' and old.status<>'approved' then
      insert into public.activity_notifications(recipient_id,trip_id,category,event_type,event_key,actor_id,title,body,trip_name)
        select p.user_id,trip,'trip','guest_joined',txid_current()::text||':guest:'||new.id::text,actor,'Guest joined',new.display_name||' joined as a read-only guest.',t.name
        from public.participants p join public.trips t on t.id=p.trip_id and t.deleted_at is null
        where p.trip_id=trip and p.active and p.user_id is distinct from actor;
    end if;
  elsif tg_table_name='documents' then
    if new.private or new.removed_from_trip or new.status<>'ready' then
      delete from public.activity_notifications where document_id=new.id;
    elsif tg_op='INSERT' or old.status<>'ready' then
      perform elsewhere_private.ew_emit_activity(trip,'documents','uploaded',coalesce(actor,new.uploader_id),null,new.id);
    end if;
  else
    if actor is null then return coalesce(new,old);end if;
    if tg_op='UPDATE' and (n-array['version','updated_at','created_at','updated_by'])=(o-array['version','updated_at','created_at','updated_by']) then return new;end if;
    if tg_table_name='days' and tg_op='INSERT' and coalesce(n->>'notes','')='' then return new;end if;
    if tg_table_name='places' and not exists(select 1 from public.entries where place_id=coalesce(n->>'id',o->>'id')::uuid and not deleted) then return coalesce(new,old);end if;
    if tg_table_name='transports' and tg_op='INSERT' and coalesce((n->>'deleted')::boolean,false) then return new;end if;
    before_value:=elsewhere_private.ew_activity_snapshot(tg_table_name,o);after_value:=elsewhere_private.ew_activity_snapshot(tg_table_name,n);
    label:=coalesce(n->>'title',o->>'title');
    if tg_table_name='entries' then select title into label from public.places where id=coalesce(n->>'place_id',o->>'place_id')::uuid and trip_id=trip;
    elsif tg_table_name='days' then label:='Day '||coalesce(n->>'date',o->>'date');
    elsif tg_table_name='transports' then label:=coalesce(nullif(n->>'service',''),nullif(o->>'service',''),'Journey');end if;
    perform elsewhere_private.ew_batch_plan_change(trip,actor,'itinerary',tg_table_name,tg_table_name||':'||coalesce(n->>'id',o->>'id',n->>'date',o->>'date'),coalesce(label,'Trip plan'),before_value,after_value);
  end if;
  return coalesce(new,old);
end $$;

create or replace function elsewhere_private.ew_trip_settings_activity() returns trigger language plpgsql security definer set search_path='' as $$
declare who text; typ text; title text;
begin
  if new.currency is distinct from old.currency then perform set_config('elsewhere.activity_currency_trip',new.id::text,true);end if;
  -- Drop all native expense inbox/delivery work as soon as SharePenny takes over.
  if new.expense_provider='sharepenny' and old.expense_provider<>'sharepenny' then delete from public.activity_notifications where trip_id=new.id and category='expenses';end if;
  if row(new.name,new.destinations,new.start_date,new.end_date,new.currency,new.timezone,new.archived,new.expense_provider)
    is not distinct from row(old.name,old.destinations,old.start_date,old.end_date,old.currency,old.timezone,old.archived,old.expense_provider) then return new;end if;
  if new.deleted_at is not null then return new;end if;
  select display_name into who from public.profiles where id=auth.uid();
  if new.archived<>old.archived then typ:=case when new.archived then 'trip_archived' else 'trip_restored' end;title:=case when new.archived then 'Trip archived' else 'Trip restored' end;
  else typ:='trip_updated';title:='Trip details updated';end if;
  perform elsewhere_private.ew_batch_plan_change(new.id,auth.uid(),'settings','trips','trips:'||new.id::text,'Trip details',elsewhere_private.ew_activity_snapshot('trips',to_jsonb(old)),elsewhere_private.ew_activity_snapshot('trips',to_jsonb(new)));
  return new;
end $$;

create or replace function public.ew_claim_activity_push() returns jsonb language plpgsql security definer set search_path='' as $$
declare jobs jsonb;
begin
  with ready as (
    select j.id from elsewhere_private.activity_push_deliveries j join public.activity_notifications n on n.id=j.notification_id
    join elsewhere_private.checklist_push_devices d on d.id=j.device_id and d.user_id=n.recipient_id and d.activity_enabled_at is not null
    where j.cancelled_at is null and n.deliver_after<=now() and (n.event_type<>'plan_updated' or n.change_count>0) and j.delivered_at is null and j.attempts<5 and j.retry_at<=now() and n.read_at is null and n.created_at>now()-interval '24 hours'
      and elsewhere_private.ew_activity_visible(n.recipient_id,n.trip_id,n.document_id,n.category,n.event_type)
    order by j.retry_at,j.id limit 50 for update of j skip locked
  ), claimed as (
    update elsewhere_private.activity_push_deliveries set attempts=attempts+1,retry_at=now()+interval '5 minutes' where id in (select id from ready) returning *
  ) select coalesce(jsonb_agg(jsonb_build_object('id',j.id,'notification_id',n.id,'user_id',n.recipient_id,'trip_id',n.trip_id,'category',n.category,'title',n.title,'body',n.body,'trip_name',n.trip_name,
    'subscription',jsonb_build_object('endpoint',d.endpoint,'keys',jsonb_build_object('p256dh',d.p256dh,'auth',d.auth)))),'[]') into jobs
    from claimed j join public.activity_notifications n on n.id=j.notification_id join elsewhere_private.checklist_push_devices d on d.id=j.device_id;
  delete from public.activity_notifications where created_at<now()-interval '30 days';
  delete from elsewhere_private.activity_push_deliveries j using public.activity_notifications n where n.id=j.notification_id and (n.created_at<now()-interval '24 hours' or n.read_at is not null);
  return jobs;
end $$;

create or replace function elsewhere_private.ew_activity_queue() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if not elsewhere_private.ew_activity_visible(new.recipient_id,new.trip_id,new.document_id,new.category,new.event_type) then return new;end if;
  insert into elsewhere_private.activity_push_deliveries(notification_id,device_id,retry_at)
    select new.id,id,new.deliver_after from elsewhere_private.checklist_push_devices where user_id=new.recipient_id and activity_enabled_at is not null;
  if (elsewhere_private.ew_activity_email_major(new.event_type) or elsewhere_private.ew_activity_email_required(new.category,new.event_type))
    and exists(select 1 from elsewhere_private.activity_email_config where singleton and enabled)
    and elsewhere_private.ew_activity_email_eligible(new.recipient_id,new.category,new.event_type) then
    insert into elsewhere_private.activity_email_deliveries(notification_id) values(new.id) on conflict(notification_id) do nothing;
  end if;
  return new;
end $$;

create or replace function elsewhere_private.ew_wake_activity() returns trigger
language plpgsql security definer set search_path='' as $$
declare worker_url text; worker_secret text;
begin
  if tg_table_name='activity_push_deliveries' and new.retry_at>now()+interval '30 seconds' then return new;end if;
  if current_setting('elsewhere.activity_wake_tx',true)=txid_current()::text then return new;end if;
  if to_regnamespace('net') is null or to_regclass('vault.decrypted_secrets') is null then return new;end if;
  execute 'select decrypted_secret from vault.decrypted_secrets where name=$1' into worker_url using 'elsewhere_checklist_url';
  execute 'select decrypted_secret from vault.decrypted_secrets where name=$1' into worker_secret using 'elsewhere_checklist_cron_secret';
  if worker_url is null or worker_url!~'^https://[a-zA-Z0-9.-]+/functions/v1/checklist-reminders$' or coalesce(worker_secret,'')='' then return new;end if;
  worker_url:=replace(worker_url,'/checklist-reminders','/activity-notifications');
  execute 'select net.http_post(url:=$1,headers:=$2,body:=$3,timeout_milliseconds:=55000)'
    using worker_url,jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||worker_secret),'{}'::jsonb;
  perform set_config('elsewhere.activity_wake_tx',txid_current()::text,true);
  return new;
exception when others then
  -- Keep the durable queue and the user's action. The recovery worker retries.
  raise warning 'Activity delivery could not start immediately; queued updates will be retried.';
  return new;
end $$;

-- Every built-in financial mutation retains its own audit-linked notice.
-- Populate immutable details after the existing major-change trigger creates it.
create function elsewhere_private.ew_activity_finance_details() returns trigger
language plpgsql security definer set search_path='' as $$
declare item jsonb;
begin
 if new.entity not in ('expenses','settlements') then return new;end if;
 item:=jsonb_build_object('key',new.entity||':'||new.entity_id::text,'entity',new.entity,
  'label',coalesce(new.after_data->>'title',new.before_data->>'title',case new.entity when 'settlements' then 'Settlement' else 'Expense' end),
  'before',elsewhere_private.ew_activity_snapshot(new.entity,new.before_data),'after',elsewhere_private.ew_activity_snapshot(new.entity,new.after_data));
 update public.activity_notifications set changes=jsonb_build_array(item)
  where trip_id=new.trip_id and category='expenses' and event_key='audit:'||new.id::text;
 return new;
end $$;
revoke all on function elsewhere_private.ew_activity_finance_details() from public,anon,authenticated;
create trigger ew_notification_finance_details after insert on public.change_log
 for each row execute function elsewhere_private.ew_activity_finance_details();

create function public.ew_activity_detail(p_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare notice public.activity_notifications; actor text; people jsonb:='{}'; details jsonb; audit public.change_log;
begin
 if auth.uid() is null then raise exception 'Sign in to view this update.' using errcode='42501';end if;
 select * into notice from public.activity_notifications n where n.id=p_id and n.recipient_id=auth.uid()
  and n.created_at>now()-interval '30 days' and elsewhere_private.ew_activity_visible(n.recipient_id,n.trip_id,n.document_id,n.category,n.event_type);
 if not found then raise exception 'This update is no longer available.' using errcode='P0002';end if;
 details:=notice.changes;
 if notice.event_type='plan_updated' then
  select coalesce(jsonb_agg(jsonb_build_object('key',change_key,'entity',entity,'label',label,'before',before_data,'after',after_data) order by ordinal),'[]') into details
   from elsewhere_private.activity_plan_changes where notification_id=notice.id;
 end if;
 -- Existing audit-linked finance alerts can also show their original change.
 if jsonb_array_length(details)=0 and notice.category='expenses' and notice.event_key~'^audit:[0-9]+$' then
  select * into audit from public.change_log where trip_id=notice.trip_id and id=split_part(notice.event_key,':',2)::bigint and entity in ('expenses','settlements');
  if found then details:=jsonb_build_array(jsonb_build_object('entity',audit.entity,'label',coalesce(audit.after_data->>'title',audit.before_data->>'title','Settlement'),
   'before',elsewhere_private.ew_activity_snapshot(audit.entity,audit.before_data),'after',elsewhere_private.ew_activity_snapshot(audit.entity,audit.after_data)));end if;
 end if;
 select display_name into actor from public.profiles where id=notice.actor_id;
 if notice.trip_id is not null and notice.event_type<>'trip_deleted' then
  select coalesce(jsonb_object_agg(p.user_id::text,coalesce(u.display_name,'A traveller')),'{}') into people
   from public.participants p join public.profiles u on u.id=p.user_id where p.trip_id=notice.trip_id;
 end if;
 return jsonb_build_object('notification',to_jsonb(notice)-array['recipient_id','event_key','actor_id','document_id','changes'],
  'actor_name',coalesce(actor,'A traveller'),'changes',details,'people',people,'legacy',jsonb_array_length(details)=0,
  'trip_currency',(select currency from public.trips where id=notice.trip_id and deleted_at is null));
end $$;
revoke all on function public.ew_activity_detail(uuid) from public,anon;
grant execute on function public.ew_activity_detail(uuid) to authenticated;

-- Expand optional expense email eligibility to additions, edits and restores;
-- preferences, caps, membership checks and SharePenny ownership still apply.
create or replace function elsewhere_private.ew_activity_email_major(p_type text) returns boolean
language sql immutable set search_path='' as $$
 select p_type=any(array['joined','left','removed','guest_joined','expense_added','expense_updated','expense_removed','expense_restored',
  'settlement_recorded','settlement_updated','settlement_reversed','settlement_restored','trip_deleted','trip_content_reset','role_updated',
  'profile_updated','drive_connected','drive_disconnected','sharepenny_connected','sharepenny_disconnected','ai_connected','ai_disconnected']);
$$;
notify pgrst,'reload schema';
commit;
