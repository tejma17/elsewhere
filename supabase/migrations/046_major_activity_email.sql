-- Event-based major updates; no daily digest. Linked SharePenny owns all expense alerts.
begin;
alter table public.activity_notifications alter column trip_id drop not null;
alter table public.activity_notifications drop constraint activity_notifications_category_check;
alter table public.activity_notifications add constraint activity_notifications_category_check
  check(category in ('account','trip','itinerary','documents','expenses','settings'));
alter table public.activity_notifications add constraint ew_activity_account_scope
  check((category='account' and trip_id is null and document_id is null) or (category<>'account' and trip_id is not null));

create function elsewhere_private.ew_activity_visible(p_user uuid,p_trip uuid,p_document uuid,p_category text)
returns boolean language sql stable security definer set search_path='' as $$
  select p_user is not null and case when p_category='account' then p_trip is null and p_document is null else
    exists(select 1 from public.participants p join public.trips t on t.id=p.trip_id
      where p.trip_id=p_trip and p.user_id=p_user and p.active and t.deleted_at is null
        and (p_category<>'expenses' or t.expense_provider='elsewhere'))
    and (p_document is null or exists(select 1 from public.documents where id=p_document and trip_id=p_trip and status='ready' and not private and not removed_from_trip)) end;
$$;
revoke all on function elsewhere_private.ew_activity_visible(uuid,uuid,uuid,text) from public,anon,authenticated;
create function public.ew_can_read_activity(p_trip uuid,p_document uuid,p_category text) returns boolean
language sql stable security definer set search_path='' as $$
  select elsewhere_private.ew_activity_visible(auth.uid(),p_trip,p_document,p_category);
$$;
revoke all on function public.ew_can_read_activity(uuid,uuid,text) from public,anon;
grant execute on function public.ew_can_read_activity(uuid,uuid,text) to authenticated;
drop policy ew_activity_own on public.activity_notifications;
create policy ew_activity_own on public.activity_notifications for select to authenticated
  using(recipient_id=auth.uid() and public.ew_can_read_activity(trip_id,document_id,category) and created_at>now()-interval '30 days');

create function elsewhere_private.ew_record_activity(p_trip uuid,p_category text,p_type text,p_actor uuid,p_title text,p_body text,p_key text,p_document uuid default null,p_subject uuid default null)
returns void language plpgsql security definer set search_path='' as $$
declare v_trip public.trips; echo boolean:=coalesce(auth.jwt()->>'client_id','')<>'';
begin
  select * into v_trip from public.trips where id=p_trip and deleted_at is null;
  if not found or (p_category='expenses' and v_trip.expense_provider<>'elsewhere') then return;end if;
  if p_actor is null or (p_type not in ('left','removed') and not exists(select 1 from public.participants where trip_id=p_trip and user_id=p_actor and active)) then return;end if;
  insert into public.activity_notifications(recipient_id,trip_id,category,event_type,event_key,actor_id,document_id,title,body,trip_name)
    select user_id,p_trip,p_category,p_type,p_key,p_actor,p_document,left(p_title,160),left(p_body,800),v_trip.name
    from public.participants where trip_id=p_trip and active and (echo or user_id<>p_actor) and user_id is distinct from p_subject
    on conflict(recipient_id,event_key) do nothing;
end $$;
revoke all on function elsewhere_private.ew_record_activity(uuid,text,text,uuid,text,text,text,uuid,uuid) from public,anon,authenticated;
create or replace function elsewhere_private.ew_emit_activity(p_trip uuid,p_category text,p_type text,p_actor uuid,p_subject uuid default null,p_document uuid default null)
returns void language plpgsql security definer set search_path='' as $$
declare who text; title text; detail text; key text;
begin
  select display_name into who from public.profiles where id=coalesce(p_subject,p_actor);who:=coalesce(who,'A traveller');
  title:=case p_type when 'joined' then 'Traveller joined' when 'left' then 'Traveller left' when 'removed' then 'Traveller removed' when 'uploaded' then 'Document uploaded' else 'Itinerary updated' end;
  detail:=case p_type when 'joined' then who||' joined the trip.' when 'left' then who||' left the trip.' when 'removed' then who||' was removed from the trip.' when 'uploaded' then who||' uploaded a shared document.' else who||' updated the itinerary.' end;
  key:=txid_current()::text||':'||p_trip::text||':'||p_category||':'||p_actor::text||':'||coalesce(p_subject::text,p_document::text,'');
  perform elsewhere_private.ew_record_activity(p_trip,p_category,p_type,p_actor,title,detail,key,p_document,p_subject);
end $$;

-- Use the immutable audit path for expenses/settlements, including offline sync and MCP.
create function elsewhere_private.ew_major_change() returns trigger language plpgsql security definer set search_path='' as $$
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
    category:='settings';typ:='role_updated';title:='Trip access updated';detail:=who||' changed a traveller’s role.';
  elsif new.entity='trip_reset' then
    category:='settings';typ:='trip_content_reset';title:='Trip content reset';detail:=who||' reset '||case after->>'scope' when 'itinerary' then 'the itinerary.' when 'places' then 'the saved places.' else 'the trip content.' end;
  else return new;end if;
  perform elsewhere_private.ew_record_activity(new.trip_id,category,typ,new.actor_id,title,detail,'audit:'||new.id::text);
  return new;
end $$;
create trigger ew_major_change after insert on public.change_log for each row execute function elsewhere_private.ew_major_change();
revoke all on function elsewhere_private.ew_major_change() from public,anon,authenticated;

create function elsewhere_private.ew_trip_settings_activity() returns trigger language plpgsql security definer set search_path='' as $$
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
  perform elsewhere_private.ew_record_activity(new.id,'settings',typ,auth.uid(),title,coalesce(who,'A traveller')||case typ when 'trip_archived' then ' archived the trip.' when 'trip_restored' then ' restored the trip.' else ' updated the trip details.' end,txid_current()::text||':settings:'||new.id::text);
  return new;
end $$;
create trigger ew_trip_settings_activity after update on public.trips for each row execute function elsewhere_private.ew_trip_settings_activity();
revoke all on function elsewhere_private.ew_trip_settings_activity() from public,anon,authenticated;
create function elsewhere_private.ew_invite_activity() returns trigger language plpgsql security definer set search_path='' as $$
declare who text;
begin
  if row(new.code,new.enabled) is not distinct from row(old.code,old.enabled) then return new;end if;
  select display_name into who from public.profiles where id=auth.uid();
  perform elsewhere_private.ew_record_activity(new.trip_id,'settings','invitation_updated',auth.uid(),'Trip invitation updated',coalesce(who,'A traveller')||' changed how people can join the trip.',txid_current()::text||':invite:'||new.trip_id::text);
  return new;
end $$;
create trigger ew_invite_activity after update on elsewhere_private.invites for each row execute function elsewhere_private.ew_invite_activity();
revoke all on function elsewhere_private.ew_invite_activity() from public,anon,authenticated;

-- Account changes go only to that account, not to the travelling party. Token
-- refreshes/folder updates are intentionally ignored; credentials never enter notices.
create function elsewhere_private.ew_account_activity() returns trigger language plpgsql security definer set search_path='' as $$
declare n jsonb:=case when tg_op<>'DELETE' then to_jsonb(new) end; o jsonb:=case when tg_op<>'INSERT' then to_jsonb(old) end;
  person uuid; typ text; title text; detail text;
begin
  if tg_table_name='profiles' then
    if row(new.display_name,new.avatar_path) is not distinct from row(old.display_name,old.avatar_path) then return new;end if;
    person:=new.id;typ:='profile_updated';title:='Profile updated';detail:='Your profile details were changed.';
  else
    person:=coalesce(n->>'user_id',o->>'user_id')::uuid;
    if tg_table_name='drive_accounts' then
      if tg_op='UPDATE' then return new;end if;
      typ:=case when tg_op='DELETE' then 'drive_disconnected' else 'drive_connected' end;
      title:=case when tg_op='DELETE' then 'Google Drive disconnected' else 'Google Drive connected' end;
    else
      if tg_op='UPDATE' and (n->>'token_cipher' is null)=(o->>'token_cipher' is null) and n->>'firebase_uid' is not distinct from o->>'firebase_uid' then return new;end if;
      typ:=case when tg_op='DELETE' or n->>'token_cipher' is null then 'sharepenny_disconnected' else 'sharepenny_connected' end;
      title:=case when typ='sharepenny_disconnected' then 'SharePenny disconnected' else 'SharePenny connected' end;
    end if;
    detail:=title||' for your elsewhere account.';
  end if;
  if not exists(select 1 from public.profiles where id=person) then return coalesce(new,old);end if;
  insert into public.activity_notifications(recipient_id,category,event_type,event_key,actor_id,title,body,trip_name)
    values(person,'account',typ,txid_current()::text||':account:'||typ||':'||person::text,person,title,detail,'Your account') on conflict(recipient_id,event_key) do nothing;
  return coalesce(new,old);
end $$;
create trigger ew_profile_activity after update on public.profiles for each row execute function elsewhere_private.ew_account_activity();
create trigger ew_drive_account_activity after insert or update or delete on elsewhere_private.drive_accounts for each row execute function elsewhere_private.ew_account_activity();
create trigger ew_sharepenny_account_activity after insert or update or delete on elsewhere_private.sharepenny_accounts for each row execute function elsewhere_private.ew_account_activity();
revoke all on function elsewhere_private.ew_account_activity() from public,anon,authenticated;

create table elsewhere_private.activity_email_config (
  singleton boolean primary key default true check(singleton), enabled boolean not null default false,
  daily_cap integer not null default 270 check(daily_cap between 1 and 300)
);
insert into elsewhere_private.activity_email_config(singleton) values(true);
create table elsewhere_private.activity_email_preferences (
  user_id uuid primary key references public.profiles on delete cascade,
  enabled boolean not null default false,
  categories text[] not null default array['account','trip','documents','expenses','settings']
    check(categories<@array['account','trip','documents','expenses','settings']::text[]),
  updated_at timestamptz not null default now()
);
create table elsewhere_private.activity_email_deliveries (
  id uuid primary key default gen_random_uuid(), notification_id uuid not null unique references public.activity_notifications on delete cascade,
  status text not null default 'pending' check(status in ('pending','leased','sent','failed','uncertain','cancelled')),
  attempts integer not null default 0, retry_at timestamptz not null default now(), lease_until timestamptz,
  accepted_at timestamptz, provider_id text, created_at timestamptz not null default now()
);
create index ew_activity_email_pending on elsewhere_private.activity_email_deliveries(retry_at) where status='pending';
create table elsewhere_private.activity_email_attempts (
  id bigint generated always as identity primary key, attempted_at timestamptz not null default now()
);
revoke all on elsewhere_private.activity_email_config,elsewhere_private.activity_email_preferences,elsewhere_private.activity_email_deliveries,elsewhere_private.activity_email_attempts from public,anon,authenticated;
create function elsewhere_private.ew_activity_email_major(p_type text) returns boolean
language sql immutable set search_path='' as $$
  select p_type=any(array['joined','left','removed','guest_joined','uploaded','expense_added','expense_updated','expense_removed','expense_restored','settlement_recorded','settlement_updated','settlement_reversed','settlement_restored','trip_updated','trip_archived','trip_restored','trip_content_reset','role_updated','invitation_updated','profile_updated','drive_connected','drive_disconnected','sharepenny_connected','sharepenny_disconnected']);
$$;
revoke all on function elsewhere_private.ew_activity_email_major(text) from public,anon,authenticated;
create function public.ew_activity_email_preferences(p_enabled boolean default null,p_categories text[] default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare available boolean; pref elsewhere_private.activity_email_preferences; cats text[]:=array['account','trip','documents','expenses','settings'];
begin
  if auth.uid() is null then raise exception 'Sign in to manage email alerts.' using errcode='42501';end if;
  select enabled into available from elsewhere_private.activity_email_config where singleton;
  if p_categories is not null and (cardinality(p_categories)>5 or not p_categories<@cats or array_position(p_categories,null) is not null) then raise exception 'Choose supported email categories.';end if;
  if p_enabled and not coalesce(available,false) then raise exception 'Email alerts are not available yet. In-app notifications are still saved.';end if;
  if p_enabled is not null or p_categories is not null then
    select * into pref from elsewhere_private.activity_email_preferences where user_id=auth.uid();
    insert into elsewhere_private.activity_email_preferences(user_id,enabled,categories)
      values(auth.uid(),coalesce(p_enabled,pref.enabled,false),coalesce(p_categories,pref.categories,cats))
      on conflict(user_id) do update set enabled=excluded.enabled,categories=excluded.categories,updated_at=now();
    update elsewhere_private.activity_email_deliveries j set status='cancelled',lease_until=null from public.activity_notifications n,elsewhere_private.activity_email_preferences p
      where j.notification_id=n.id and n.recipient_id=auth.uid() and p.user_id=n.recipient_id and j.status='pending' and (not p.enabled or not n.category=any(p.categories));
  end if;
  select * into pref from elsewhere_private.activity_email_preferences where user_id=auth.uid();
  return jsonb_build_object('available',coalesce(available,false),'enabled',coalesce(pref.enabled,false),'categories',coalesce(pref.categories,cats));
end $$;
revoke all on function public.ew_activity_email_preferences(boolean,text[]) from public,anon;
grant execute on function public.ew_activity_email_preferences(boolean,text[]) to authenticated;

create or replace function elsewhere_private.ew_activity_queue() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if not elsewhere_private.ew_activity_visible(new.recipient_id,new.trip_id,new.document_id,new.category) then return new;end if;
  insert into elsewhere_private.activity_push_deliveries(notification_id,device_id)
    select new.id,id from elsewhere_private.checklist_push_devices where user_id=new.recipient_id and activity_enabled_at is not null;
  if elsewhere_private.ew_activity_email_major(new.event_type)
    and exists(select 1 from elsewhere_private.activity_email_config where singleton and enabled)
    and exists(select 1 from elsewhere_private.activity_email_preferences where user_id=new.recipient_id and enabled and new.category=any(categories)) then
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
    and (id=any(p_read) or p_mark_all) and public.ew_can_read_activity(trip_id,document_id,category);
  select count(*) into unread from public.activity_notifications where recipient_id=auth.uid() and read_at is null
    and created_at>now()-interval '30 days' and public.ew_can_read_activity(trip_id,document_id,category);
  select coalesce(jsonb_agg(row_to_json(q)),'[]'::jsonb) into result from (
    select id,trip_id,category,event_type,title,body,trip_name,created_at,read_at from public.activity_notifications
    where recipient_id=auth.uid() and (p_category is null or category=p_category) and created_at>now()-interval '30 days'
      and public.ew_can_read_activity(trip_id,document_id,category) and (p_before is null or (created_at,id)<(p_before,coalesce(p_before_id,'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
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
      and elsewhere_private.ew_activity_visible(n.recipient_id,n.trip_id,n.document_id,n.category)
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

create function public.ew_claim_activity_email() returns jsonb language plpgsql security definer set search_path='' as $$
declare jobs jsonb; cap integer; available integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('elsewhere-activity-email-cap',0));
  select daily_cap into cap from elsewhere_private.activity_email_config where singleton and enabled;
  if cap is null then return '[]';end if;
  -- A lost acknowledgement may have followed a successful send. Never replay it automatically.
  update elsewhere_private.activity_email_deliveries set status='uncertain',lease_until=null where status='leased' and lease_until<now();
  update elsewhere_private.activity_email_deliveries j set status='cancelled' from public.activity_notifications n
    where n.id=j.notification_id and j.status='pending' and (n.created_at<now()-interval '7 days'
      or not elsewhere_private.ew_activity_visible(n.recipient_id,n.trip_id,n.document_id,n.category)
      or not exists(select 1 from elsewhere_private.activity_email_preferences where user_id=n.recipient_id and enabled and n.category=any(categories)));
  select greatest(0,cap-count(*))::integer into available from elsewhere_private.activity_email_attempts where attempted_at>now()-interval '24 hours';
  if available=0 then return '[]';end if;
  with ready as (
    select j.id from elsewhere_private.activity_email_deliveries j join public.activity_notifications n on n.id=j.notification_id
    join auth.users u on u.id=n.recipient_id and u.email is not null and u.email_confirmed_at is not null
    join elsewhere_private.activity_email_preferences p on p.user_id=n.recipient_id and p.enabled and n.category=any(p.categories)
    where j.status='pending' and j.attempts<5 and j.retry_at<=now() and n.created_at>now()-interval '7 days'
      and elsewhere_private.ew_activity_visible(n.recipient_id,n.trip_id,n.document_id,n.category)
    order by j.created_at,j.id limit least(10,available) for update of j skip locked
  ), claimed as (
    update elsewhere_private.activity_email_deliveries set status='leased',attempts=attempts+1,lease_until=now()+interval '5 minutes'
      where id in (select id from ready) returning *
  ) select coalesce(jsonb_agg(jsonb_build_object('id',j.id,'notification_id',n.id,'user_id',n.recipient_id,'trip_id',n.trip_id,'category',n.category,'event_type',n.event_type,'title',n.title,'body',n.body,'trip_name',n.trip_name)),'[]') into jobs
    from claimed j join public.activity_notifications n on n.id=j.notification_id;
  insert into elsewhere_private.activity_email_attempts(attempted_at) select now() from jsonb_array_elements(jobs);
  delete from elsewhere_private.activity_email_attempts where attempted_at<now()-interval '30 days';
  return jobs;
end $$;
-- Resolve the verified address only at sending time; never expose it to trip data or MCP.
create function public.ew_activity_email_sendable(p_id uuid) returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('email',u.email) from elsewhere_private.activity_email_deliveries j
  join public.activity_notifications n on n.id=j.notification_id join auth.users u on u.id=n.recipient_id and u.email_confirmed_at is not null and u.email is not null
  join elsewhere_private.activity_email_preferences p on p.user_id=n.recipient_id and p.enabled and n.category=any(p.categories)
  where j.id=p_id and j.status='leased' and j.lease_until>now() and exists(select 1 from elsewhere_private.activity_email_config where singleton and enabled)
    and elsewhere_private.ew_activity_visible(n.recipient_id,n.trip_id,n.document_id,n.category);
$$;
create function public.ew_finish_activity_email(p_id uuid,p_status text,p_provider_id text default null,p_retry_seconds integer default 300)
returns void language plpgsql security definer set search_path='' as $$
begin
  if p_status not in ('sent','retry','failed','uncertain','cancelled') then raise exception 'Unsupported delivery outcome.';end if;
  update elsewhere_private.activity_email_deliveries set status=case when p_status='retry' and attempts<5 then 'pending' when p_status='retry' then 'failed' else p_status end,
    lease_until=null,retry_at=now()+make_interval(secs=>greatest(60,least(86400,coalesce(p_retry_seconds,300)))),
    accepted_at=case when p_status='sent' then now() else accepted_at end,provider_id=left(p_provider_id,512)
    where id=p_id and status='leased';
end $$;
revoke all on function public.ew_claim_activity_email(),public.ew_activity_email_sendable(uuid),public.ew_finish_activity_email(uuid,text,text,integer) from public,anon,authenticated;
grant execute on function public.ew_claim_activity_email(),public.ew_activity_email_sendable(uuid),public.ew_finish_activity_email(uuid,text,text,integer) to service_role;
notify pgrst,'reload schema';
commit;
