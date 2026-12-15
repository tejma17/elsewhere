-- Narrow email events; retain detailed in-app activity and account security mail.
-- A deletion notice remains readable without restoring deleted-trip access.
begin;
create or replace function elsewhere_private.ew_activity_email_major(p_type text) returns boolean
language sql immutable set search_path='' as $$
  select p_type=any(array['joined','left','removed','guest_joined','expense_removed','settlement_recorded','settlement_updated','settlement_reversed','settlement_restored','trip_deleted','trip_content_reset','role_updated','profile_updated','drive_connected','drive_disconnected','sharepenny_connected','sharepenny_disconnected','ai_connected','ai_disconnected']);
$$;
create or replace function elsewhere_private.ew_activity_email_eligible(p_user uuid,p_category text,p_type text) returns boolean
language sql stable security definer set search_path='' as $$
  select elsewhere_private.ew_activity_email_required(p_category,p_type) or (
    elsewhere_private.ew_activity_email_major(p_type) and exists(
      select 1 from elsewhere_private.activity_email_preferences
      where user_id=p_user and enabled and p_category=any(categories)));
$$;

-- Only event-aware callers can see the deletion notice. The original four-arg
-- access check stays unchanged, as do trip, document and financial RLS policies.
create function elsewhere_private.ew_activity_visible(p_user uuid,p_trip uuid,p_document uuid,p_category text,p_type text)
returns boolean language sql stable security definer set search_path='' as $$
  select case when p_type='trip_deleted' and p_category='settings' and p_document is null then
    p_user is not null and exists(select 1 from public.participants p join public.trips t on t.id=p.trip_id
      where p.user_id=p_user and p.trip_id=p_trip and t.deleted_at is not null)
    else elsewhere_private.ew_activity_visible(p_user,p_trip,p_document,p_category) end;
$$;
revoke all on function elsewhere_private.ew_activity_visible(uuid,uuid,uuid,text,text) from public,anon,authenticated;
create function public.ew_can_read_activity(p_trip uuid,p_document uuid,p_category text,p_type text) returns boolean
language sql stable security definer set search_path='' as $$
  select elsewhere_private.ew_activity_visible(auth.uid(),p_trip,p_document,p_category,p_type);
$$;
revoke all on function public.ew_can_read_activity(uuid,uuid,text,text) from public,anon;
grant execute on function public.ew_can_read_activity(uuid,uuid,text,text) to authenticated;
drop policy ew_activity_own on public.activity_notifications;
create policy ew_activity_own on public.activity_notifications for select to authenticated
  using(recipient_id=auth.uid() and public.ew_can_read_activity(trip_id,document_id,category,event_type) and created_at>now()-interval '30 days');


create or replace function elsewhere_private.ew_activity_queue() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if not elsewhere_private.ew_activity_visible(new.recipient_id,new.trip_id,new.document_id,new.category,new.event_type) then return new;end if;
  insert into elsewhere_private.activity_push_deliveries(notification_id,device_id)
    select new.id,id from elsewhere_private.checklist_push_devices where user_id=new.recipient_id and activity_enabled_at is not null;
  if (elsewhere_private.ew_activity_email_major(new.event_type) or elsewhere_private.ew_activity_email_required(new.category,new.event_type))
    and exists(select 1 from elsewhere_private.activity_email_config where singleton and enabled)
    and elsewhere_private.ew_activity_email_eligible(new.recipient_id,new.category,new.event_type) then
    insert into elsewhere_private.activity_email_deliveries(notification_id) values(new.id) on conflict(notification_id) do nothing;
  end if;
  return new;
end $$;

create or replace function public.ew_activity_inbox(p_category text default null,p_before timestamptz default null,p_before_id uuid default null,p_read uuid[] default '{}',p_mark_all boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; unread bigint;
begin
  if auth.uid() is null then raise exception 'Sign in to see notifications.' using errcode='42501';end if;
  if p_category is not null and p_category not in ('account','trip','itinerary','documents','expenses','settings') then raise exception 'Choose a notification category.';end if;
  if coalesce(cardinality(p_read),0)>100 then raise exception 'Mark up to 100 notifications at a time.';end if;
  update public.activity_notifications set read_at=now() where recipient_id=auth.uid() and read_at is null
    and (id=any(p_read) or p_mark_all) and public.ew_can_read_activity(trip_id,document_id,category,event_type);
  select count(*) into unread from public.activity_notifications where recipient_id=auth.uid() and read_at is null
    and created_at>now()-interval '30 days' and public.ew_can_read_activity(trip_id,document_id,category,event_type);
  select coalesce(jsonb_agg(row_to_json(q)),'[]'::jsonb) into result from (
    select id,trip_id,category,event_type,title,body,trip_name,created_at,read_at from public.activity_notifications
    where recipient_id=auth.uid() and (p_category is null or category=p_category) and created_at>now()-interval '30 days'
      and public.ew_can_read_activity(trip_id,document_id,category,event_type) and (p_before is null or (created_at,id)<(p_before,coalesce(p_before_id,'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
    order by created_at desc,id desc limit 51
  ) q;
  return jsonb_build_object('items',result,'unread',unread);
end $$;

create or replace function public.ew_claim_activity_push() returns jsonb language plpgsql security definer set search_path='' as $$
declare jobs jsonb;
begin
  with ready as (
    select j.id from elsewhere_private.activity_push_deliveries j join public.activity_notifications n on n.id=j.notification_id
    join elsewhere_private.checklist_push_devices d on d.id=j.device_id and d.user_id=n.recipient_id and d.activity_enabled_at is not null
    where j.delivered_at is null and j.attempts<5 and j.retry_at<=now() and n.read_at is null and n.created_at>now()-interval '24 hours'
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

create or replace function public.ew_claim_activity_email() returns jsonb language plpgsql security definer set search_path='' as $$
declare jobs jsonb; cap integer; available integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('elsewhere-activity-email-cap',0));
  select daily_cap into cap from elsewhere_private.activity_email_config where singleton and enabled;
  if cap is null then return '[]';end if;
  update elsewhere_private.activity_email_deliveries set status='uncertain',lease_until=null where status='leased' and lease_until<now();
  update elsewhere_private.activity_email_deliveries j set status='cancelled' from public.activity_notifications n
    where n.id=j.notification_id and j.status='pending' and (n.created_at<now()-interval '7 days'
      or not elsewhere_private.ew_activity_visible(n.recipient_id,n.trip_id,n.document_id,n.category,n.event_type)
      or not elsewhere_private.ew_activity_email_eligible(n.recipient_id,n.category,n.event_type));
  select greatest(0,cap-count(*))::integer into available from elsewhere_private.activity_email_attempts where attempted_at>now()-interval '24 hours';
  if available=0 then return '[]';end if;
  with ready as (
    select j.id from elsewhere_private.activity_email_deliveries j join public.activity_notifications n on n.id=j.notification_id
    join auth.users u on u.id=n.recipient_id and u.email is not null and u.email_confirmed_at is not null
    where j.status='pending' and j.attempts<5 and j.retry_at<=now() and n.created_at>now()-interval '7 days'
      and elsewhere_private.ew_activity_visible(n.recipient_id,n.trip_id,n.document_id,n.category,n.event_type)
      and elsewhere_private.ew_activity_email_eligible(n.recipient_id,n.category,n.event_type)
    order by elsewhere_private.ew_activity_email_required(n.category,n.event_type) desc,j.created_at,j.id
    limit least(10,available) for update of j skip locked
  ), claimed as (
    update elsewhere_private.activity_email_deliveries set status='leased',attempts=attempts+1,lease_until=now()+interval '5 minutes'
      where id in (select id from ready) returning *
  ) select coalesce(jsonb_agg(jsonb_build_object('id',j.id,'notification_id',n.id,'user_id',n.recipient_id,'trip_id',n.trip_id,'category',n.category,'event_type',n.event_type,'title',n.title,'body',n.body,'trip_name',n.trip_name,
      'account_details',case when d.notification_id is not null then jsonb_build_object('occurred_at',d.occurred_at,'user_agent',d.user_agent,'ip',d.ip) end)),'[]') into jobs
    from claimed j join public.activity_notifications n on n.id=j.notification_id
    left join elsewhere_private.activity_signin_details d on d.notification_id=n.id;
  insert into elsewhere_private.activity_email_attempts(attempted_at) select now() from jsonb_array_elements(jobs);
  delete from elsewhere_private.activity_email_attempts where attempted_at<now()-interval '30 days';
  return jobs;
end $$;

create or replace function public.ew_activity_email_sendable(p_id uuid) returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('email',u.email) from elsewhere_private.activity_email_deliveries j
  join public.activity_notifications n on n.id=j.notification_id join auth.users u on u.id=n.recipient_id and u.email_confirmed_at is not null and u.email is not null
  where j.id=p_id and j.status='leased' and j.lease_until>now() and exists(select 1 from elsewhere_private.activity_email_config where singleton and enabled)
    and elsewhere_private.ew_activity_email_eligible(n.recipient_id,n.category,n.event_type)
    and elsewhere_private.ew_activity_visible(n.recipient_id,n.trip_id,n.document_id,n.category,n.event_type);
$$;

create or replace function elsewhere_private.ew_major_change() returns trigger language plpgsql security definer set search_path='' as $$
declare before jsonb:=new.before_data; after jsonb:=new.after_data; typ text; title text; detail text; who text; item text; category text:='expenses';
begin
  if new.actor_id is null then return new;end if;
  select display_name into who from public.profiles where id=new.actor_id;who:=coalesce(who,'A traveller');
  if new.entity in ('expenses','settlements') then
    if after is null or after->>'reset_at' is not null then return new;end if;
    -- Currency conversion is a trip setting change, not one edit per old expense.
    if current_setting('elsewhere.activity_currency_trip',true)=new.trip_id::text then return new;end if;
    if before is not null and (before-array['version','created_at','updated_at','updated_by'])=(after-array['version','created_at','updated_at','updated_by']) then return new;end if;
    if coalesce((after->>'deleted')::boolean,false) then
      if before is null or coalesce((before->>'deleted')::boolean,false) then return new;end if;
      typ:=case new.entity when 'expenses' then 'expense_removed' else 'settlement_reversed' end;
    elsif before is not null and coalesce((before->>'deleted')::boolean,false) then typ:=case new.entity when 'expenses' then 'expense_restored' else 'settlement_restored' end;
    elsif before is null then typ:=case new.entity when 'expenses' then 'expense_added' else 'settlement_recorded' end;
    else typ:=case new.entity when 'expenses' then 'expense_updated' else 'settlement_updated' end;end if;
    title:=case typ when 'expense_added' then 'Expense added' when 'expense_updated' then 'Expense updated' when 'expense_removed' then 'Expense removed' when 'expense_restored' then 'Expense restored'
      when 'settlement_recorded' then 'Settlement recorded' when 'settlement_reversed' then 'Settlement reversed' when 'settlement_restored' then 'Settlement restored' else 'Settlement updated' end;
    item:=case when new.entity='expenses' then ' “'||left(coalesce(after->>'title','Expense'),200)||'”' else '' end;
    detail:=who||case typ when 'expense_added' then ' added an expense' when 'expense_updated' then ' updated an existing expense' when 'expense_removed' then ' removed an expense' when 'expense_restored' then ' restored an expense'
      when 'settlement_recorded' then ' recorded a settlement.' when 'settlement_reversed' then ' reversed a settlement.' when 'settlement_restored' then ' restored a settlement.' else ' updated a settlement.' end||item||case when new.entity='expenses' then '.' else '' end;
  elsif new.entity='participants' and before is not null and before->>'active'='true' and after->>'active'='true' and before->>'role' is distinct from after->>'role' then
    -- A role change belongs only to the affected traveller, including a self
    -- demotion. Never broadcast another person's role change to the party.
    insert into public.activity_notifications(recipient_id,trip_id,category,event_type,event_key,actor_id,title,body,trip_name)
      select p.user_id,new.trip_id,'settings','role_updated','audit:'||new.id::text,new.actor_id,'Your trip role changed',
        'Your role was changed to '||case when after->>'role'='admin' then 'Admin' else 'User' end||'.',t.name
      from public.participants p join public.trips t on t.id=p.trip_id
      where p.trip_id=new.trip_id and p.user_id=new.entity_id and p.active and t.deleted_at is null
      on conflict(recipient_id,event_key) do nothing;
    return new;
  elsif new.entity='trip_reset' then
    category:='settings';typ:='trip_content_reset';title:='Trip content reset';detail:=who||' reset '||case after->>'scope' when 'itinerary' then 'the itinerary.' when 'places' then 'the saved places.' else 'the trip content.' end;
  else return new;end if;
  perform elsewhere_private.ew_record_activity(new.trip_id,category,typ,new.actor_id,title,detail,'audit:'||new.id::text);
  return new;
end $$;


-- Membership cleanup removes previous activity but retains this narrow deletion notice.
create or replace function elsewhere_private.ew_activity_capture() returns trigger language plpgsql security definer set search_path='' as $$
declare n jsonb:=case when tg_op<>'DELETE' then to_jsonb(new) end; o jsonb:=case when tg_op<>'INSERT' then to_jsonb(old) end;
  trip uuid:=coalesce(n->>'trip_id',o->>'trip_id')::uuid; actor uuid:=auth.uid(); typ text;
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
    perform elsewhere_private.ew_emit_activity(trip,'itinerary','updated',actor);
  end if;
  return coalesce(new,old);
end $$;

-- Snapshot active recipients before the deletion RPC deactivates memberships.
-- Former members and read-only guests receive no new access or private data.
create function elsewhere_private.ew_trip_deleted_activity() returns trigger
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); who text; echo boolean:=coalesce(auth.jwt()->>'client_id','')<>'';
begin
  if old.deleted_at is not null or new.deleted_at is null then return new;end if;
  if actor is null or not exists(select 1 from public.participants where trip_id=new.id and user_id=actor and active and role='admin') then return new;end if;
  select display_name into who from public.profiles where id=actor;
  insert into public.activity_notifications(recipient_id,trip_id,category,event_type,event_key,actor_id,title,body,trip_name)
    select p.user_id,new.id,'settings','trip_deleted',txid_current()::text||':trip-deleted:'||new.id::text,actor,
      'Trip deleted',coalesce(who,'An admin')||' deleted this trip. Its itinerary and shared workspace are no longer available.',new.name
    from public.participants p where p.trip_id=new.id and p.active and (echo or p.user_id<>actor)
    on conflict(recipient_id,event_key) do nothing;
  return new;
end $$;
revoke all on function elsewhere_private.ew_trip_deleted_activity() from public,anon,authenticated;
create trigger ew_trip_deleted_activity after update of deleted_at on public.trips
  for each row execute function elsewhere_private.ew_trip_deleted_activity();

-- Remove queued role-change broadcasts for people whose role did not change.
-- Previously delivered mail cannot be recalled.
delete from public.activity_notifications n using public.change_log c
  where n.event_type='role_updated' and n.event_key='audit:'||c.id::text and c.entity='participants'
    and n.recipient_id<>c.entity_id;
update elsewhere_private.activity_email_preferences set categories=array_remove(categories,'documents');
alter table elsewhere_private.activity_email_preferences alter column categories set default array['account','trip','expenses','settings'];


create or replace function public.ew_activity_email_preferences(p_enabled boolean default null,p_categories text[] default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare available boolean; pref elsewhere_private.activity_email_preferences; cats text[]:=array['account','trip','expenses','settings'];
begin
  if auth.uid() is null then raise exception 'Sign in to manage email alerts.' using errcode='42501';end if;
  select enabled into available from elsewhere_private.activity_email_config where singleton;
  if p_categories is not null then p_categories:=array_remove(p_categories,'documents');end if;
  if p_categories is not null and (cardinality(p_categories)>5 or not p_categories<@cats or array_position(p_categories,null) is not null) then raise exception 'Choose supported email categories.';end if;
  if p_enabled and not coalesce(available,false) then raise exception 'Email alerts are not available yet. In-app notifications are still saved.';end if;
  if p_enabled is not null or p_categories is not null then
    select * into pref from elsewhere_private.activity_email_preferences where user_id=auth.uid();
    insert into elsewhere_private.activity_email_preferences(user_id,enabled,categories)
      values(auth.uid(),coalesce(p_enabled,pref.enabled,false),coalesce(p_categories,pref.categories,cats))
      on conflict(user_id) do update set enabled=excluded.enabled,categories=excluded.categories,updated_at=now();
    update elsewhere_private.activity_email_deliveries j set status='cancelled',lease_until=null from public.activity_notifications n
      where j.notification_id=n.id and n.recipient_id=auth.uid() and j.status='pending'
        and not elsewhere_private.ew_activity_email_eligible(n.recipient_id,n.category,n.event_type);
  end if;
  select * into pref from elsewhere_private.activity_email_preferences where user_id=auth.uid();
  return jsonb_build_object('available',coalesce(available,false),'enabled',coalesce(pref.enabled,false),'categories',coalesce(pref.categories,cats));
end $$;


-- Enforce the smaller allowlist for jobs queued before this site update, too.
update elsewhere_private.activity_email_deliveries j set status='cancelled',lease_until=null
  from public.activity_notifications n where n.id=j.notification_id and j.status='pending'
    and not elsewhere_private.ew_activity_email_eligible(n.recipient_id,n.category,n.event_type);
notify pgrst,'reload schema';
commit;
