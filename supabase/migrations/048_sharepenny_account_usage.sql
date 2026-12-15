-- Owner-only account directory and explicitly opted-in product diagnostics.
-- No locations, IPs, expense contents, user agents, tokens or notification endpoints.
begin;
alter table sharepenny_usage_private.settings add column details_started_at timestamptz not null default now();
alter table sharepenny_usage_private.settings add column directory_synced_at timestamptz;
alter table sharepenny_usage_private.settings add column directory_sync uuid;
create table sharepenny_usage_private.accounts (
 uid text primary key check(length(uid) between 1 and 128), email text not null check(length(email)<=320),
 name text not null default '' check(length(name)<=160), created_at timestamptz, signed_in_at timestamptz,
 disabled boolean not null default false, verified boolean not null default false,
 providers jsonb not null default '[]', synced_at timestamptz not null default now(), sync_id uuid
);
create table sharepenny_usage_private.details_preferences (
 uid text primary key, enabled boolean not null default false, consent_version integer not null default 1,
 consented_at timestamptz, changed_at timestamptz not null default now()
);
create table sharepenny_usage_private.account_daily (
 uid text not null, day date not null, source text not null, feature text not null,
 n integer not null default 1, first_at timestamptz not null,last_at timestamptz not null,
 primary key(uid,day,source,feature)
);
create index spu_account_daily_day on sharepenny_usage_private.account_daily(day,uid);
create table sharepenny_usage_private.account_devices (
 uid text not null, device text not null, first_at timestamptz not null,last_at timestamptz not null,
 form text not null, os text not null,browser text not null,mode text not null,
 pwa_opened_at timestamptz,install_observed_at timestamptz,
 notification_permission text not null default 'unknown',push_subscribed boolean,
 primary key(uid,device)
);
create table sharepenny_usage_private.detail_receipts(uid text not null,id uuid not null,at timestamptz not null default now(),primary key(uid,id));
create index spu_detail_receipt_age on sharepenny_usage_private.detail_receipts(at);
alter table sharepenny_usage_private.accounts enable row level security;
alter table sharepenny_usage_private.details_preferences enable row level security;
alter table sharepenny_usage_private.account_daily enable row level security;
alter table sharepenny_usage_private.account_devices enable row level security;
alter table sharepenny_usage_private.detail_receipts enable row level security;
revoke all on all tables in schema sharepenny_usage_private from public,anon,authenticated;

create function public.sp_usage_details(p_action text,p_uid text,p_data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare item jsonb; seen timestamptz; device_key text; d sharepenny_usage_private.details_preferences; accepted integer:=0;
begin
 if length(p_uid) not between 1 and 128 then raise exception 'Use an account identity.';end if;
 perform pg_advisory_xact_lock(hashtextextended('spud:'||p_uid,0));
 select * into d from sharepenny_usage_private.details_preferences where uid=p_uid;
 if p_action='status' then return jsonb_build_object('enabled',coalesce(d.enabled,false),'version',1,'consentedAt',d.consented_at);end if;
 if p_action='preference' then
  if jsonb_typeof(p_data->'enabled') is distinct from 'boolean' then raise exception 'Choose a diagnostic preference.';end if;
  if coalesce((p_data->>'enabled')::boolean,false) and exists(select 1 from sharepenny_usage_private.preferences where actor=sharepenny_usage_private.key('account:'||p_uid) and opt_out) then raise exception 'Enable basic usage statistics first.';end if;
  insert into sharepenny_usage_private.details_preferences(uid,enabled,consented_at) values(p_uid,(p_data->>'enabled')::boolean,case when (p_data->>'enabled')::boolean then now() end)
   on conflict(uid) do update set enabled=excluded.enabled,consented_at=case when excluded.enabled then coalesce(sharepenny_usage_private.details_preferences.consented_at,now()) end,changed_at=now();
  if not (p_data->>'enabled')::boolean then
   delete from sharepenny_usage_private.account_daily where uid=p_uid;
   delete from sharepenny_usage_private.account_devices where uid=p_uid;
   delete from sharepenny_usage_private.detail_receipts where uid=p_uid;
  end if;
  return jsonb_build_object('enabled',(p_data->>'enabled')::boolean,'version',1);
 end if;
 if p_action<>'record' or jsonb_typeof(p_data->'events') is distinct from 'array' or jsonb_array_length(p_data->'events')>20 then raise exception 'Use a bounded diagnostic batch.';end if;
 if not coalesce(d.enabled,false) or exists(select 1 from sharepenny_usage_private.preferences where actor in (sharepenny_usage_private.key('account:'||p_uid),sharepenny_usage_private.key('device:'||coalesce(p_data->>'device',''))) and opt_out) then return '{"accepted":0}';end if;
 for item in select value from jsonb_array_elements(p_data->'events') loop
  seen:=(item->>'at')::timestamptz;
  if seen<d.consented_at or seen<now()-interval '7 days' or seen>now()+interval '5 minutes' then continue;end if;
  if (item->>'feature') !~ '^[a-z][a-z0-9_]{0,59}$' then raise exception 'Use a feature identifier.';end if;
  seen:=least(seen,now());
  insert into sharepenny_usage_private.detail_receipts(uid,id) values(p_uid,(item->>'id')::uuid) on conflict do nothing;if not found then continue;end if;
  insert into sharepenny_usage_private.account_daily values(p_uid,(seen at time zone 'Asia/Kolkata')::date,p_data->>'source',item->>'feature',1,seen,seen)
   on conflict(uid,day,source,feature) do update set n=least(sharepenny_usage_private.account_daily.n+1,1000000),first_at=least(sharepenny_usage_private.account_daily.first_at,excluded.first_at),last_at=greatest(sharepenny_usage_private.account_daily.last_at,excluded.last_at);
  accepted:=accepted+1;
 end loop;
 if accepted>0 and p_data->>'source' in ('browser','pwa') and p_data->>'device' ~* '^[a-f0-9-]{36}$' then
  device_key:=sharepenny_usage_private.key('device:'||(p_data->>'device'));
  insert into sharepenny_usage_private.account_devices values(p_uid,device_key,now(),now(),p_data->>'form',p_data->>'os',p_data->>'browser',p_data->>'source',case when p_data->>'source'='pwa' then now() end,case when exists(select 1 from jsonb_array_elements(p_data->'events') e where e->>'feature'='pwa_installed') then now() end,coalesce(p_data->>'permission','unknown'),(p_data->>'pushSubscribed')::boolean)
   on conflict(uid,device) do update set last_at=now(),form=excluded.form,os=excluded.os,browser=excluded.browser,mode=excluded.mode,pwa_opened_at=coalesce(excluded.pwa_opened_at,sharepenny_usage_private.account_devices.pwa_opened_at),install_observed_at=coalesce(sharepenny_usage_private.account_devices.install_observed_at,excluded.install_observed_at),notification_permission=excluded.notification_permission,push_subscribed=excluded.push_subscribed;
 end if;
 delete from sharepenny_usage_private.account_devices where uid=p_uid and device in (select device from sharepenny_usage_private.account_devices where uid=p_uid order by last_at desc offset 20);
 return jsonb_build_object('accepted',accepted);
end $$;
revoke all on function public.sp_usage_details(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.sp_usage_details(text,text,jsonb) to service_role;

-- Bridge older browser/AI versions into the new opt-in store, without identifying
-- pre-consent history or allowing the new collector to bypass existing opt-outs.
alter function public.sp_usage_store(text,text,jsonb) rename to sp_usage_store_v1;
create function public.sp_usage_store(p_action text,p_identity text default '',p_data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb; uid text;
begin
 result:=public.sp_usage_store_v1(p_action,p_identity,p_data);
 if p_identity like 'account:%' then
  uid:=substring(p_identity from 9);
  if p_action='record' then perform public.sp_usage_details('record',uid,p_data);
  elsif p_action='preference' and (p_data->>'optOut')::boolean then perform public.sp_usage_details('preference',uid,'{"enabled":false}');end if;
 end if;
 return result;
end $$;
revoke all on function public.sp_usage_store_v1(text,text,jsonb) from public,anon,authenticated,service_role;
revoke all on function public.sp_usage_store(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.sp_usage_store(text,text,jsonb) to service_role;

create function public.sp_usage_directory(p_action text,p_data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare item jsonb; v_sync uuid; current_id uuid; n integer:=0;
begin
 if p_action='begin' then
  v_sync:=gen_random_uuid();update sharepenny_usage_private.settings set directory_sync=v_sync where settings.id=true;
  return jsonb_build_object('syncId',v_sync);
 elsif p_action='self' or p_action='batch' then
  if p_action='batch' then
   v_sync:=(p_data->>'syncId')::uuid;select directory_sync into current_id from sharepenny_usage_private.settings where settings.id;
   if v_sync is distinct from current_id then raise exception 'Directory refresh superseded.';end if;
  end if;
  if jsonb_array_length(p_data->'accounts')>1000 then raise exception 'Use a bounded directory batch.';end if;
  for item in select value from jsonb_array_elements(p_data->'accounts') loop
   if length(item->>'uid') not between 1 and 128 or length(item->>'email') not between 3 and 320 then continue;end if;
   insert into sharepenny_usage_private.accounts(uid,email,name,created_at,signed_in_at,disabled,verified,providers,sync_id)
    values(item->>'uid',item->>'email',left(coalesce(item->>'name',''),160),(item->>'createdAt')::timestamptz,(item->>'signedInAt')::timestamptz,coalesce((item->>'disabled')::boolean,false),coalesce((item->>'verified')::boolean,false),coalesce(item->'providers','[]'),v_sync)
    on conflict(uid) do update set email=excluded.email,name=excluded.name,created_at=coalesce(excluded.created_at,sharepenny_usage_private.accounts.created_at),signed_in_at=greatest(excluded.signed_in_at,sharepenny_usage_private.accounts.signed_in_at),disabled=excluded.disabled,verified=excluded.verified,providers=excluded.providers,synced_at=now(),sync_id=coalesce(excluded.sync_id,sharepenny_usage_private.accounts.sync_id);
   n:=n+1;
  end loop;
  return jsonb_build_object('accepted',n);
 elsif p_action='finish' then
  v_sync:=(p_data->>'syncId')::uuid;select directory_sync into current_id from sharepenny_usage_private.settings where settings.id;
  if v_sync is distinct from current_id then raise exception 'Directory refresh superseded.';end if;
  -- Delete only records from a previous complete refresh. A partially completed
  -- import or an in-flight new sign-in never marks a real account as deleted.
  delete from sharepenny_usage_private.accounts where accounts.sync_id is distinct from v_sync and synced_at<(p_data->>'startedAt')::timestamptz;
  delete from sharepenny_usage_private.details_preferences p where not exists(select 1 from sharepenny_usage_private.accounts a where a.uid=p.uid);
  delete from sharepenny_usage_private.account_daily d where not exists(select 1 from sharepenny_usage_private.accounts a where a.uid=d.uid);
  delete from sharepenny_usage_private.account_devices d where not exists(select 1 from sharepenny_usage_private.accounts a where a.uid=d.uid);
  update sharepenny_usage_private.settings set directory_synced_at=now(),directory_sync=null where settings.id;
  return jsonb_build_object('accounts',(select count(*) from sharepenny_usage_private.accounts));
 end if;
 raise exception 'Unknown directory action.';
end $$;
revoke all on function public.sp_usage_directory(text,jsonb) from public,anon,authenticated;
grant execute on function public.sp_usage_directory(text,jsonb) to service_role;

create view sharepenny_usage_private.account_facts as
with activity as (
 select uid,min(first_at) as first_active_at,max(last_at) as last_active_at,count(distinct day) as active_days,
 count(distinct day) filter(where day>=(now() at time zone 'Asia/Kolkata')::date-6) as days7,
 count(distinct day) filter(where day>=(now() at time zone 'Asia/Kolkata')::date-29) as days30,
 min(first_at) filter(where feature in ('expense_added','csv_import','settlement_recorded','ai_add_expense','ai_import_expenses','ai_record_settlement')) as activated_at,
 coalesce(sum(n) filter(where feature in ('expense_added','ai_add_expense')),0) as expenses_added,
 coalesce(sum(n) filter(where feature not in ('session','active') and feature<>'ai_error'),0) as actions
 from sharepenny_usage_private.account_daily group by uid
), devices as (
 select uid,count(*) as devices,max(last_at) as last_device_at,max(pwa_opened_at) as pwa_opened_at,max(install_observed_at) as install_observed_at,
 jsonb_agg(jsonb_build_object('form',form,'os',os,'browser',browser,'mode',mode,'firstAt',first_at,'lastAt',last_at,'pwaOpenedAt',pwa_opened_at,'installObservedAt',install_observed_at,'permission',notification_permission,'pushSubscribed',push_subscribed) order by last_at desc) as device_list
 from sharepenny_usage_private.account_devices group by uid
), push as (select uid,count(*) as subscribed_devices,max(updated_at) as checked_at from sharepenny_notifications_private.devices group by uid),
 connections as (
 select value->>'uid' as uid,count(*) as connections,jsonb_agg(distinct case when value->>'type'='shortcut' then 'Siri' when lower(value->>'client_name')~'claude|anthropic' then 'Claude' when lower(value->>'client_name')~'chatgpt|openai' then 'ChatGPT' when lower(value->>'client_name')~'gemini|google' then 'Gemini' else 'Other AI' end) as providers
 from sharepenny_mcp_private.records where kind='connection' and expires_at>now() and not coalesce((value->>'revoked')::boolean,false) group by value->>'uid'
)
select a.*,coalesce(p.enabled,false) as detailed_enabled,p.consented_at,coalesce(pref.opt_out,false) as opted_out,
 t.first_active_at,t.last_active_at,coalesce(t.active_days,0) as active_days,coalesce(t.days7,0) as days7,coalesce(t.days30,0) as days30,t.activated_at,coalesce(t.expenses_added,0) as expenses_added,coalesce(t.actions,0) as actions,
 coalesce(d.devices,0) as device_count,d.pwa_opened_at,d.install_observed_at,coalesce(d.device_list,'[]') as devices,
 coalesce(n.subscribed_devices,0) as notification_devices,n.checked_at as notification_checked_at,coalesce(c.connections,0) as ai_connections,coalesce(c.providers,'[]') as ai_providers,
 case when a.disabled then 'disabled' when coalesce(pref.opt_out,false) then 'opted_out' when not coalesce(p.enabled,false) then 'unobserved' when t.last_active_at is null then 'no_activity' when t.active_days=1 and t.first_active_at<now()-interval '7 days' then 'one_day_trial' when coalesce(t.days7,0)>=3 then 'regular' when coalesce(t.days7,0)>0 then 'active' when coalesce(t.days30,0)>0 then 'at_risk' else 'inactive' end as segment
from sharepenny_usage_private.accounts a left join sharepenny_usage_private.details_preferences p using(uid) left join sharepenny_usage_private.preferences pref on pref.actor=sharepenny_usage_private.key('account:'||a.uid)
left join activity t using(uid) left join devices d using(uid) left join push n using(uid) left join connections c using(uid);
revoke all on sharepenny_usage_private.account_facts from public,anon,authenticated;

create function public.sp_usage_accounts(p_data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb; lim integer:=least(100,greatest(1,coalesce((p_data->>'limit')::integer,30)));off integer:=greatest(0,coalesce((p_data->>'offset')::integer,0));needle text:=left(coalesce(p_data->>'search',''),120);
begin
 with filtered as (
  select * from sharepenny_usage_private.account_facts a where
   (needle='' or position(lower(needle) in lower(a.email||' '||a.name))>0)
   and (coalesce(p_data->>'segment','all')='all' or a.segment=p_data->>'segment')
   and (coalesce(p_data->>'push','all')='all' or (p_data->>'push'='yes')=(a.notification_devices>0))
   and (coalesce(p_data->>'pwa','all')='all' or (p_data->>'pwa'='observed')=(a.pwa_opened_at is not null or a.install_observed_at is not null))
 ), page as (
  select * from filtered order by
   case when p_data->>'sort'='name' then lower(coalesce(nullif(name,''),email)) end asc,
   case when p_data->>'sort'='active' then last_active_at end desc nulls last,
   case when p_data->>'sort'='actions' then actions end desc,
   created_at desc nulls last,uid limit lim offset off
 ) select jsonb_build_object('total',(select count(*) from filtered),'offset',off,'limit',lim,'rows',(select coalesce(jsonb_agg(to_jsonb(page)-'sync_id'),'[]') from page)) into result;
 return result;
end $$;
revoke all on function public.sp_usage_accounts(jsonb) from public,anon,authenticated;
grant execute on function public.sp_usage_accounts(jsonb) to service_role;

create function public.sp_usage_account(p_uid text) returns jsonb
language sql security definer set search_path='' as $$
 select jsonb_build_object('account',(select to_jsonb(a)-'sync_id' from sharepenny_usage_private.account_facts a where uid=p_uid),
 'activity',(select coalesce(jsonb_agg(to_jsonb(d)),'[]') from (select day,source,feature,n from sharepenny_usage_private.account_daily where uid=p_uid and day>=(now() at time zone 'Asia/Kolkata')::date-89 order by day,source,feature) d));
$$;
revoke all on function public.sp_usage_account(text) from public,anon,authenticated;
grant execute on function public.sp_usage_account(text) to service_role;

create function public.sp_usage_insights(p_days integer default 30) returns jsonb
language plpgsql security definer set search_path='' as $$
declare today date:=(now() at time zone 'Asia/Kolkata')::date;since date:=today-p_days+1;result jsonb;
begin
 if p_days not in (7,30,90) then raise exception 'Choose 7, 30 or 90 days.';end if;
 with facts as (select * from sharepenny_usage_private.account_facts),
 activity as (select distinct uid,day from sharepenny_usage_private.account_daily),
 firsts as (select uid,min(day) as first_day from activity group by uid),
 retained as (select f.*,exists(select 1 from activity a where a.uid=f.uid and a.day=f.first_day+1) as d1,exists(select 1 from activity a where a.uid=f.uid and a.day=f.first_day+7) as d7,exists(select 1 from activity a where a.uid=f.uid and a.day=f.first_day+30) as d30 from firsts f),
 series as (select d::date as day from generate_series(since,today,interval '1 day') d),
 actor_activity as (select distinct actor,day from sharepenny_usage_private.daily d join sharepenny_usage_private.actors a on a.id=d.actor where a.kind='account' and d.day>=since-29),
 growth as (select s.day,(select count(*) from facts f where (f.created_at at time zone 'Asia/Kolkata')::date=s.day) as signups,(select count(*) from facts f where (f.created_at at time zone 'Asia/Kolkata')::date<=s.day) as registered,(select count(distinct actor) from actor_activity a where a.day=s.day) as dau,(select count(distinct actor) from actor_activity a where a.day between s.day-6 and s.day) as wau,(select count(distinct actor) from actor_activity a where a.day between s.day-29 and s.day) as mau from series s)
 select jsonb_build_object('beta',true,'detailsStartedAt',(select details_started_at from sharepenny_usage_private.settings where id),'directorySyncedAt',(select directory_synced_at from sharepenny_usage_private.settings where id),
 'population',jsonb_build_object('registered',(select count(*) from facts),'enabled',(select count(*) from facts where not disabled),'consented',(select count(*) from facts where detailed_enabled),'measured',(select count(*) from facts where first_active_at is not null),'activated',(select count(*) from facts where activated_at is not null),'returned',(select count(*) from facts where active_days>1),'regular',(select count(*) from facts where segment='regular'),'unobserved',(select count(*) from facts where segment='unobserved'),'optedOut',(select count(*) from facts where segment='opted_out'),'pwaObserved',(select count(*) from facts where pwa_opened_at is not null or install_observed_at is not null),'pushEnabled',(select count(*) from facts where notification_devices>0),'aiConnected',(select count(*) from facts where ai_connections>0),'new',(select count(*) from facts where (created_at at time zone 'Asia/Kolkata')::date>=since),'previousNew',(select count(*) from facts where (created_at at time zone 'Asia/Kolkata')::date between since-p_days and since-1)),
 'segments',(select coalesce(jsonb_agg(jsonb_build_object('segment',segment,'accounts',n)),'[]') from (select segment,count(*) as n from facts group by segment) x),
 'growth',(select coalesce(jsonb_agg(to_jsonb(growth) order by day),'[]') from growth),
 'retention',(select coalesce(jsonb_agg(to_jsonb(x) order by week),'[]') from (select date_trunc('week',first_day)::date as week,count(*) as cohort,count(*) filter(where first_day<=today-1) as eligible1,count(*) filter(where first_day<=today-1 and d1) as retained1,count(*) filter(where first_day<=today-7) as eligible7,count(*) filter(where first_day<=today-7 and d7) as retained7,count(*) filter(where first_day<=today-30) as eligible30,count(*) filter(where first_day<=today-30 and d30) as retained30 from retained where first_day>=today-90 group by 1) x),
 'devices',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select os,browser,form,count(*) as devices,count(distinct uid) as accounts,count(*) filter(where pwa_opened_at is not null) as pwa_devices from sharepenny_usage_private.account_devices where last_at>=now()-make_interval(days=>p_days) group by os,browser,form order by count(*) desc) x),
 'general',(select jsonb_build_object('activeAccounts',count(distinct d.actor) filter(where a.kind='account'),'localGuestDevices',count(distinct nullif(d.device,'')) filter(where a.kind in ('guest','device')),'observedDevices',count(distinct nullif(d.device,'')),'sessions',coalesce(sum(d.n) filter(where d.feature='session'),0)) from sharepenny_usage_private.daily d join sharepenny_usage_private.actors a on a.id=d.actor where d.day>=since)) into result;
 return result;
end $$;
revoke all on function public.sp_usage_insights(integer) from public,anon,authenticated;
grant execute on function public.sp_usage_insights(integer) to service_role;

create or replace function sharepenny_usage_private.cleanup() returns void
language plpgsql security definer set search_path='' as $$
begin
 delete from sharepenny_usage_private.daily where day<(now() at time zone 'Asia/Kolkata')::date-400;
 delete from sharepenny_usage_private.actors where last_seen<now()-interval '400 days';
 delete from sharepenny_usage_private.receipts where at<now()-interval '7 days';
 delete from sharepenny_usage_private.detail_receipts where at<now()-interval '7 days';
 delete from sharepenny_usage_private.account_daily where day<(now() at time zone 'Asia/Kolkata')::date-400;
 delete from sharepenny_usage_private.account_devices where last_at<now()-interval '400 days';
 delete from sharepenny_usage_private.rates where expires_at<now();
end $$;
revoke all on function sharepenny_usage_private.cleanup() from public,anon,authenticated;
commit;
