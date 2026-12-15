-- First-party product counters only. No financial fields, email addresses,
-- full user agents, URLs, prompts or credentials are accepted by this store.
begin;
create schema sharepenny_usage_private;
revoke all on schema sharepenny_usage_private from public,anon,authenticated;
create table sharepenny_usage_private.settings (
  id boolean primary key default true check(id),
  salt text not null default (gen_random_uuid()::text||gen_random_uuid()::text),
  started_at timestamptz not null default now()
);
insert into sharepenny_usage_private.settings(id) values(true);
create function sharepenny_usage_private.key(value text) returns text
language sql stable security definer set search_path='' as $$
  select encode(sha256(convert_to(salt||':'||value,'UTF8')),'hex') from sharepenny_usage_private.settings where id;
$$;
create table sharepenny_usage_private.actors (
  id text primary key, kind text not null check(kind in ('account','guest','device')),
  first_seen timestamptz not null, last_seen timestamptz not null
);
create index spu_actor_age on sharepenny_usage_private.actors(last_seen);
create table sharepenny_usage_private.preferences (actor text primary key,opt_out boolean not null);
create table sharepenny_usage_private.receipts (actor text not null,id uuid not null,at timestamptz not null default now(),primary key(actor,id));
create index spu_receipts_age on sharepenny_usage_private.receipts(at);
create table sharepenny_usage_private.rates (key text primary key,n integer not null,expires_at timestamptz not null);
create table sharepenny_usage_private.daily (
  day date not null,actor text not null,device text not null default '',
  source text not null check(source in ('browser','pwa','mcp','siri','elsewhere')),
  form text not null check(form in ('mobile','tablet','desktop','server')),
  os text not null,browser text not null,provider text not null,
  feature text not null check(length(feature) between 1 and 60),n integer not null default 1,
  primary key(day,actor,device,source,form,os,browser,provider,feature)
);
create index spu_actor_days on sharepenny_usage_private.daily(actor,day);
alter table sharepenny_usage_private.settings enable row level security;
alter table sharepenny_usage_private.actors enable row level security;
alter table sharepenny_usage_private.preferences enable row level security;
alter table sharepenny_usage_private.receipts enable row level security;
alter table sharepenny_usage_private.rates enable row level security;
alter table sharepenny_usage_private.daily enable row level security;
revoke all on all tables in schema sharepenny_usage_private from public,anon,authenticated;
revoke all on function sharepenny_usage_private.key(text) from public,anon,authenticated;

create function public.sp_usage_store(p_action text,p_identity text default '',p_data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_actor text; v_device text; item jsonb; seen timestamptz; accepted integer:=0; rate integer; k text;
begin
  if p_action='rate' then
    k:=sharepenny_usage_private.key('rate:'||(p_data->>'key')||':'||floor(extract(epoch from now())/60)::text);
    insert into sharepenny_usage_private.rates values(k,1,now()+interval '2 minutes') on conflict(key) do update set n=sharepenny_usage_private.rates.n+1 returning n into rate;
    delete from sharepenny_usage_private.rates where expires_at<now();
    return jsonb_build_object('allowed',rate<=120);
  end if;
  if length(p_identity) not between 8 and 180 or split_part(p_identity,':',1) not in ('account','guest','device') then raise exception 'Use a valid usage identity.';end if;
  v_actor:=sharepenny_usage_private.key(p_identity);
  v_device:=case when length(coalesce(p_data->>'device',''))>0 then sharepenny_usage_private.key('device:'||(p_data->>'device')) else '' end;
  perform pg_advisory_xact_lock(hashtextextended('spu:'||v_actor,0));
  if p_action='get_preference' then
    return jsonb_build_object('optOut',exists(select 1 from sharepenny_usage_private.preferences p where p.actor in (v_actor,v_device) and opt_out));
  end if;
  if p_action='preference' then
    insert into sharepenny_usage_private.preferences values(v_actor,(p_data->>'optOut')::boolean) on conflict(actor) do update set opt_out=excluded.opt_out;
    if (p_data->>'optOut')::boolean then
      delete from sharepenny_usage_private.daily where daily.actor=v_actor;
      delete from sharepenny_usage_private.actors where id=v_actor;
    end if;
    return '{}';
  end if;
  if p_action<>'record' or jsonb_typeof(p_data->'events') is distinct from 'array' or jsonb_array_length(p_data->'events')>20 then raise exception 'Use a bounded usage batch.';end if;
  if exists(select 1 from sharepenny_usage_private.preferences p where p.actor in (v_actor,v_device) and opt_out) then return '{"accepted":0}';end if;
  for item in select value from jsonb_array_elements(p_data->'events') loop
    if (item->>'feature') !~ '^[a-z][a-z0-9_]{0,59}$' then raise exception 'Use a feature name.';end if;
    seen:=(item->>'at')::timestamptz;
    if seen<now()-interval '7 days' or seen>now()+interval '5 minutes' then continue;end if;
    seen:=least(seen,now());
    insert into sharepenny_usage_private.receipts values(v_actor,(item->>'id')::uuid,now()) on conflict do nothing;
    if not found then continue;end if;
    insert into sharepenny_usage_private.actors values(v_actor,split_part(p_identity,':',1),seen,seen)
      on conflict(id) do update set first_seen=least(sharepenny_usage_private.actors.first_seen,excluded.first_seen),last_seen=greatest(sharepenny_usage_private.actors.last_seen,excluded.last_seen);
    insert into sharepenny_usage_private.daily values((seen at time zone 'Asia/Kolkata')::date,v_actor,v_device,p_data->>'source',p_data->>'form',p_data->>'os',p_data->>'browser',coalesce(p_data->>'provider','Website'),item->>'feature',1)
      on conflict(day,actor,device,source,form,os,browser,provider,feature) do update set n=least(sharepenny_usage_private.daily.n+1,1000000);
    accepted:=accepted+1;
  end loop;
  delete from sharepenny_usage_private.receipts where (receipts.actor,receipts.id) in (select r.actor,r.id from sharepenny_usage_private.receipts r where at<now()-interval '7 days' limit 500);
  delete from sharepenny_usage_private.daily where day<(now() at time zone 'Asia/Kolkata')::date-400;
  delete from sharepenny_usage_private.actors where last_seen<now()-interval '400 days';
  return jsonb_build_object('accepted',accepted);
end $$;
revoke all on function public.sp_usage_store(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.sp_usage_store(text,text,jsonb) to service_role;

create function public.sp_usage_summary(p_days integer default 30) returns jsonb
language plpgsql security definer set search_path='' as $$
declare today date:=(now() at time zone 'Asia/Kolkata')::date; since date; result jsonb;
begin
  if p_days not in (7,30,90) then raise exception 'Choose 7, 30 or 90 days.';end if;
  since:=today-p_days+1;
  with accounts as (select * from sharepenny_usage_private.actors where kind='account'),
  days as (select d.* from sharepenny_usage_private.daily d join accounts a on a.id=d.actor where d.day>=least(since,today-59)),
  mau as (select distinct actor from days where day>=today-29),
  window_users as (select distinct actor from days where day>=since),
  notification_users as (select distinct sharepenny_usage_private.key('account:'||uid) as actor from sharepenny_notifications_private.devices),
  live_connections as (select value,case when value->>'type'='shortcut' then 'Siri' when lower(value->>'client_name') ~ 'claude|anthropic' then 'Claude' when lower(value->>'client_name') ~ 'chatgpt|openai' then 'ChatGPT' when lower(value->>'client_name') ~ 'gemini|google' then 'Gemini' else 'Other AI' end as provider from sharepenny_mcp_private.records where kind='connection' and expires_at>now() and not coalesce((value->>'revoked')::boolean,false)),
  daily_counts as (select day,count(distinct actor) as accounts,coalesce(sum(n) filter(where feature in ('expense_added','ai_add_expense')),0) as expenses from days where day>=since group by day),
  new_counts as (select (first_seen at time zone 'Asia/Kolkata')::date as day,count(*) as n from accounts where (first_seen at time zone 'Asia/Kolkata')::date>=since group by 1),
  trend as (select date::date as day from generate_series(since,today,interval '1 day') date)
  select jsonb_build_object(
    'startedAt',(select started_at from sharepenny_usage_private.settings where id),'timezone','Asia/Kolkata','days',p_days,
    'accounts',jsonb_build_object(
      'dau',(select count(distinct actor) from days where day=today),
      'wau',(select count(distinct actor) from days where day>=today-6),
      'mau',(select count(*) from mau),
      'previousMau',(select count(distinct actor) from days where day between today-59 and today-30),
      'totalObserved',(select count(*) from accounts),
      'new',(select count(*) from accounts where (first_seen at time zone 'Asia/Kolkata')::date>=since),
      'previousNew',(select count(*) from accounts where (first_seen at time zone 'Asia/Kolkata')::date between since-p_days and since-1),
      'returning',(select count(*) from accounts a join window_users w on w.actor=a.id where (first_seen at time zone 'Asia/Kolkata')::date<since),
      'window',(select count(*) from window_users),
      'engaged',(select count(distinct actor) from days where day>=since and feature in ('expense_added','expense_updated','settlement_recorded','ai_add_expense','ai_edit_expense','ai_record_settlement'))),
    'trend',(select coalesce(jsonb_agg(jsonb_build_object('day',t.day,'accounts',coalesce(d.accounts,0),'new',coalesce(n.n,0),'expenses',coalesce(d.expenses,0)) order by t.day),'[]') from trend t left join daily_counts d using(day) left join new_counts n using(day)),
    'platforms',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select source,form,count(distinct d.actor) filter(where a.kind='account') as accounts,count(distinct nullif(device,'')) as devices,coalesce(sum(n) filter(where feature='session'),0) as sessions from sharepenny_usage_private.daily d join sharepenny_usage_private.actors a on a.id=d.actor where day>=since and source in ('browser','pwa') group by source,form order by count(distinct d.actor) desc) x),
    'systems',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select os,browser,count(distinct nullif(device,'')) as devices from sharepenny_usage_private.daily where day>=since and source in ('browser','pwa') group by os,browser order by count(distinct nullif(device,'')) desc) x),
    'features',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select feature,source,count(distinct d.actor) filter(where a.kind='account') as accounts,count(distinct nullif(device,'')) as devices,sum(n) as actions from sharepenny_usage_private.daily d join sharepenny_usage_private.actors a on a.id=d.actor where day>=since and feature not in ('active','session') group by feature,source order by sum(n) desc) x),
    'localDevices',(select count(distinct nullif(device,'')) from sharepenny_usage_private.daily d join sharepenny_usage_private.actors a on a.id=d.actor where day>=since and a.kind in ('guest','device')),
    'notifications',jsonb_build_object('accounts',(select count(distinct uid) from sharepenny_notifications_private.devices),'devices',(select count(*) from sharepenny_notifications_private.devices),'activeAccounts',(select count(*) from mau join notification_users using(actor)),
      'sent7d',(select count(*) from sharepenny_notifications_private.deliveries where created_at>now()-interval '7 days' and status='sent'),
      'failed7d',(select count(*) from sharepenny_notifications_private.deliveries where created_at>now()-interval '7 days' and status='failed'),
      'pending',(select count(*) from sharepenny_notifications_private.deliveries where created_at>now()-interval '1 day' and status='pending')),
    'connections',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select provider,count(*) as connections,count(distinct value->>'uid') as accounts from live_connections group by provider order by count(*) desc) x),
    'aiUsage',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select provider,source,count(distinct actor) as accounts,sum(n) filter(where feature<>'ai_error') as actions,sum(n) filter(where feature='ai_error') as errors from days where day>=since and source in ('mcp','siri','elsewhere') group by provider,source order by count(distinct actor) desc) x)
  ) into result;
  return result;
end $$;
revoke all on function public.sp_usage_summary(integer) from public,anon,authenticated;
grant execute on function public.sp_usage_summary(integer) to service_role;

create function sharepenny_usage_private.cleanup() returns void
language plpgsql security definer set search_path='' as $$
begin
  delete from sharepenny_usage_private.daily where day<(now() at time zone 'Asia/Kolkata')::date-400;
  delete from sharepenny_usage_private.actors where last_seen<now()-interval '400 days';
  delete from sharepenny_usage_private.receipts where at<now()-interval '7 days';
  delete from sharepenny_usage_private.rates where expires_at<now();
end $$;
revoke all on function sharepenny_usage_private.cleanup() from public,anon,authenticated;
select cron.schedule('sharepenny-usage-retention','17 3 * * *','select sharepenny_usage_private.cleanup();');
commit;
