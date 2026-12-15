-- Apply after 046. Required account emails use trusted Auth events, never browser claims.
-- HTTP dispatch is asynchronous after commit; cron remains a recovery mechanism.
begin;

create table elsewhere_private.activity_account_registrations (
  user_id uuid primary key references auth.users(id) on delete cascade,
  welcomed_at timestamptz
);
create table elsewhere_private.activity_signin_details (
  notification_id uuid primary key references public.activity_notifications(id) on delete cascade,
  session_id uuid not null unique,
  occurred_at timestamptz not null,
  user_agent text not null check(length(user_agent)<=512),
  ip text not null check(length(ip)<=64)
);
revoke all on elsewhere_private.activity_account_registrations,elsewhere_private.activity_signin_details from public,anon,authenticated;

create function elsewhere_private.ew_activity_email_required(p_category text,p_type text) returns boolean
language sql immutable set search_path='' as $$
  select p_category='account' and p_type in ('account_created','account_signed_in');
$$;
create function elsewhere_private.ew_activity_email_eligible(p_user uuid,p_category text,p_type text) returns boolean
language sql stable security definer set search_path='' as $$
  select elsewhere_private.ew_activity_email_required(p_category,p_type) or exists(
    select 1 from elsewhere_private.activity_email_preferences
    where user_id=p_user and enabled and p_category=any(categories));
$$;
revoke all on function elsewhere_private.ew_activity_email_required(text,text),elsewhere_private.ew_activity_email_eligible(uuid,text,text) from public,anon,authenticated;

-- Uses the existing private worker URL and secret. Never send event contents,
-- recipient addresses or the Brevo key in a webhook payload.
create function elsewhere_private.ew_wake_activity() returns trigger
language plpgsql security definer set search_path='' as $$
declare worker_url text; worker_secret text;
begin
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
revoke all on function elsewhere_private.ew_wake_activity() from public,anon,authenticated;
create trigger ew_activity_email_wake after insert on elsewhere_private.activity_email_deliveries
  for each row execute function elsewhere_private.ew_wake_activity();
create trigger ew_activity_push_wake after insert on elsewhere_private.activity_push_deliveries
  for each row execute function elsewhere_private.ew_wake_activity();

create or replace function elsewhere_private.ew_activity_queue() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if not elsewhere_private.ew_activity_visible(new.recipient_id,new.trip_id,new.document_id,new.category) then return new;end if;
  insert into elsewhere_private.activity_push_deliveries(notification_id,device_id)
    select new.id,id from elsewhere_private.checklist_push_devices where user_id=new.recipient_id and activity_enabled_at is not null;
  if (elsewhere_private.ew_activity_email_major(new.event_type) or elsewhere_private.ew_activity_email_required(new.category,new.event_type))
    and exists(select 1 from elsewhere_private.activity_email_config where singleton and enabled)
    and elsewhere_private.ew_activity_email_eligible(new.recipient_id,new.category,new.event_type) then
    insert into elsewhere_private.activity_email_deliveries(notification_id) values(new.id) on conflict(notification_id) do nothing;
  end if;
  return new;
end $$;

-- Mark only accounts created after this migration. No welcome-mail backfill to
-- existing users. Their next fresh sign-in gets a security email instead.
create function elsewhere_private.ew_account_registered() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into elsewhere_private.activity_account_registrations(user_id) values(new.id);
  return new;
end $$;
create trigger ew_account_registered after insert on auth.users for each row execute function elsewhere_private.ew_account_registered();
revoke all on function elsewhere_private.ew_account_registered() from public,anon,authenticated;

create function elsewhere_private.ew_account_signed_in() returns trigger
language plpgsql security definer set search_path='' as $$
declare registered uuid; notice uuid; typ text; title text; detail text;
begin
  if not exists(select 1 from auth.users where id=new.user_id and email is not null)
    or not exists(select 1 from public.profiles where id=new.user_id) then return new;end if;
  update elsewhere_private.activity_account_registrations set welcomed_at=now()
    where user_id=new.user_id and welcomed_at is null returning user_id into registered;
  if registered is not null then
    typ:='account_created';title:='Welcome to elsewhere';detail:='Your account is ready. Your first sign-in has been recorded.';
  else
    typ:='account_signed_in';title:='New sign-in to elsewhere';detail:='A new sign-in was completed on your account. Check your security email for the device details.';
  end if;
  insert into public.activity_notifications(recipient_id,category,event_type,event_key,actor_id,title,body,trip_name)
    values(new.user_id,'account',typ,'auth-session:'||new.id::text,new.user_id,title,detail,'Your account')
    on conflict(recipient_id,event_key) do nothing returning id into notice;
  if notice is not null then
    insert into elsewhere_private.activity_signin_details(notification_id,session_id,occurred_at,user_agent,ip)
      values(notice,new.id,coalesce(new.created_at::timestamptz,now()),left(coalesce(new.user_agent,''),512),
        case when nullif(new.ip::text,'') is null then '' else host(new.ip::inet) end);
  end if;
  return new;
end $$;
-- Only INSERT. Refreshes update the same session and do not send another email.
create trigger ew_account_signed_in after insert on auth.sessions for each row execute function elsewhere_private.ew_account_signed_in();
revoke all on function elsewhere_private.ew_account_signed_in() from public,anon,authenticated;

create or replace function public.ew_activity_email_preferences(p_enabled boolean default null,p_categories text[] default null) returns jsonb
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
    update elsewhere_private.activity_email_deliveries j set status='cancelled',lease_until=null from public.activity_notifications n
      where j.notification_id=n.id and n.recipient_id=auth.uid() and j.status='pending'
        and not elsewhere_private.ew_activity_email_eligible(n.recipient_id,n.category,n.event_type);
  end if;
  select * into pref from elsewhere_private.activity_email_preferences where user_id=auth.uid();
  return jsonb_build_object('available',coalesce(available,false),'enabled',coalesce(pref.enabled,false),'categories',coalesce(pref.categories,cats));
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
      or not elsewhere_private.ew_activity_visible(n.recipient_id,n.trip_id,n.document_id,n.category)
      or not elsewhere_private.ew_activity_email_eligible(n.recipient_id,n.category,n.event_type));
  select greatest(0,cap-count(*))::integer into available from elsewhere_private.activity_email_attempts where attempted_at>now()-interval '24 hours';
  if available=0 then return '[]';end if;
  with ready as (
    select j.id from elsewhere_private.activity_email_deliveries j join public.activity_notifications n on n.id=j.notification_id
    join auth.users u on u.id=n.recipient_id and u.email is not null and u.email_confirmed_at is not null
    where j.status='pending' and j.attempts<5 and j.retry_at<=now() and n.created_at>now()-interval '7 days'
      and elsewhere_private.ew_activity_visible(n.recipient_id,n.trip_id,n.document_id,n.category)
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
    and elsewhere_private.ew_activity_visible(n.recipient_id,n.trip_id,n.document_id,n.category);
$$;
notify pgrst,'reload schema';
commit;
