-- Owner-only product analytics. No itinerary/file/expense contents or credentials.
begin;
create schema elsewhere_usage_private;
revoke all on schema elsewhere_usage_private from public,anon,authenticated;
create table elsewhere_usage_private.settings(
 singleton boolean primary key default true check(singleton),owner_id uuid references auth.users(id),
 salt text not null default gen_random_uuid()::text||gen_random_uuid()::text,started_at timestamptz not null default now());
insert into elsewhere_usage_private.settings(singleton,owner_id)
 select true,(select id from auth.users where lower(email)='tejasmane1710@gmail.com' and email_confirmed_at is not null limit 1);
create table elsewhere_usage_private.preferences(user_id uuid primary key references auth.users(id) on delete cascade,enabled boolean not null default true,details boolean not null default false,details_since timestamptz);
create table elsewhere_usage_private.daily(day date not null,actor text not null,source text not null check(source in ('website','mcp')),feature text not null,form text not null default 'server',n integer not null default 1,primary key(day,actor,source,feature,form));
create index ew_usage_day on elsewhere_usage_private.daily(day,actor);
create table elsewhere_usage_private.details(day date not null,user_id uuid references auth.users(id) on delete cascade,source text not null,feature text not null,n integer not null default 1,last_at timestamptz not null,primary key(day,user_id,source,feature));
create table elsewhere_usage_private.receipts(actor text not null,id uuid not null,at timestamptz not null default now(),primary key(actor,id));
create table elsewhere_usage_private.rates(user_id uuid primary key references auth.users(id) on delete cascade,minute timestamptz not null,n integer not null);
revoke all on all tables in schema elsewhere_usage_private from public,anon,authenticated;

create function elsewhere_usage_private.actor(p_user uuid) returns text language sql stable security definer set search_path='' as $$
 select encode(sha256(convert_to(salt||':'||p_user::text,'UTF8')),'hex') from elsewhere_usage_private.settings where singleton;
$$;
create function public.ew_usage_owner() returns boolean language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or coalesce(auth.jwt()->>'client_id','')<>'' then return false;end if;
 return exists(select 1 from elsewhere_usage_private.settings s join auth.users u on u.id=s.owner_id
   where s.singleton and s.owner_id=auth.uid() and u.email_confirmed_at is not null
   and coalesce(to_jsonb(u)->'raw_app_meta_data'->'providers','[]'::jsonb) ? 'google');
end $$;
create function elsewhere_usage_private.require_owner() returns void language plpgsql stable security definer set search_path='' as $$
begin if not public.ew_usage_owner() then raise exception 'Only the site owner can view product analytics.' using errcode='42501';end if;end $$;
create function public.ew_usage_preferences(p_enabled boolean default null,p_details boolean default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare pref elsewhere_usage_private.preferences; actor_key text;
begin
 if auth.uid() is null or coalesce(auth.jwt()->>'client_id','')<>'' then raise exception 'Open your profile on the website to manage usage preferences.' using errcode='42501';end if;
 if p_enabled is not null or p_details is not null then perform pg_advisory_xact_lock(hashtextextended('ew_usage:'||auth.uid()::text,0));end if;
 select * into pref from elsewhere_usage_private.preferences where user_id=auth.uid();
 if p_enabled is not null or p_details is not null then
   if p_details and not coalesce(p_enabled,pref.enabled,true) then raise exception 'Enable basic usage statistics before sharing account-level activity.';end if;
   insert into elsewhere_usage_private.preferences(user_id,enabled,details,details_since)
    values(auth.uid(),coalesce(p_enabled,pref.enabled,true),coalesce(p_enabled,pref.enabled,true) and coalesce(p_details,pref.details,false),
      case when coalesce(p_details,pref.details,false) then coalesce(pref.details_since,clock_timestamp()) end)
    on conflict(user_id) do update set enabled=excluded.enabled,details=excluded.details,details_since=case when excluded.details then excluded.details_since end;
   select * into pref from elsewhere_usage_private.preferences where user_id=auth.uid();
   if not pref.details then delete from elsewhere_usage_private.details where user_id=auth.uid();end if;
   if not pref.enabled then
     actor_key:=elsewhere_usage_private.actor(auth.uid());
     delete from elsewhere_usage_private.daily where actor=actor_key;
     delete from elsewhere_usage_private.receipts where actor=actor_key;
   end if;
 end if;
 return jsonb_build_object('enabled',coalesce(pref.enabled,true),'details',coalesce(pref.details,false),'owner',public.ew_usage_owner());
end $$;

-- Called only by trusted database triggers / the authenticated collectors below.
create function elsewhere_usage_private.record(p_user uuid,p_feature text,p_id uuid,p_at timestamptz default now(),p_form text default 'server') returns void
language plpgsql security definer set search_path='' as $$
declare a text; src text:=case when coalesce(auth.jwt()->>'client_id','')<>'' then 'mcp' else 'website' end; pref elsewhere_usage_private.preferences; d date;
begin
 if p_user is null or not exists(select 1 from public.profiles where id=p_user) or p_at<now()-interval '7 days' or p_at>now()+interval '5 minutes' then return;end if;
 perform pg_advisory_xact_lock(hashtextextended('ew_usage:'||p_user::text,0));
 select * into pref from elsewhere_usage_private.preferences where user_id=p_user;
 if pref.enabled=false then return;end if;
 a:=elsewhere_usage_private.actor(p_user);d:=(least(p_at,now()) at time zone 'Asia/Kolkata')::date;
 insert into elsewhere_usage_private.receipts(actor,id) values(a,p_id) on conflict do nothing;if not found then return;end if;
 insert into elsewhere_usage_private.daily(day,actor,source,feature,form) values(d,a,src,p_feature,p_form)
  on conflict(day,actor,source,feature,form) do update set n=least(elsewhere_usage_private.daily.n+1,1000000);
 if pref.details and p_at>=pref.details_since then
   insert into elsewhere_usage_private.details(day,user_id,source,feature,last_at) values(d,p_user,src,p_feature,least(p_at,now()))
    on conflict(day,user_id,source,feature) do update set n=least(elsewhere_usage_private.details.n+1,1000000),last_at=greatest(elsewhere_usage_private.details.last_at,excluded.last_at);
 end if;
end $$;
create function public.ew_usage_record(p_events jsonb,p_form text default 'desktop') returns jsonb language plpgsql security definer set search_path='' as $$
declare event jsonb; count integer:=0; rate integer;
begin
 if auth.uid() is null or coalesce(auth.jwt()->>'client_id','')<>'' then raise exception 'Sign in on the website to share website activity.' using errcode='42501';end if;
 if p_form not in ('desktop','mobile','tablet') or jsonb_typeof(p_events) is distinct from 'array' or jsonb_array_length(p_events)>20 or octet_length(p_events::text)>12000 then raise exception 'Use a small supported activity batch.';end if;
 insert into elsewhere_usage_private.rates values(auth.uid(),date_trunc('minute',now()),1)
 on conflict(user_id) do update set minute=excluded.minute,n=case when elsewhere_usage_private.rates.minute=excluded.minute then elsewhere_usage_private.rates.n+1 else 1 end returning n into rate;
 if rate>120 then raise exception 'Usage reporting can wait. Please try again later.';end if;
 for event in select value from jsonb_array_elements(p_events) loop
  if coalesce(event->>'feature','') not in ('active','session','home_view','trips_view','trip_view','itinerary_view','places_view','documents_view','expenses_view','people_view','notifications_view','help_view','map_view','ai_setup_view','ai_prompt_open','import_open') then raise exception 'Use a supported feature.';end if;
  perform elsewhere_usage_private.record(auth.uid(),event->>'feature',(event->>'id')::uuid,(event->>'at')::timestamptz,p_form);count:=count+1;
 end loop;
 return jsonb_build_object('received',count);
end $$;
create function public.ew_usage_mcp(p_feature text,p_operation uuid default null) returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or coalesce(auth.jwt()->>'client_id','')='' then raise exception 'Use your connected AI to report AI activity.' using errcode='42501';end if;
 if p_feature not in ('mcp_read','ai_planning','linked_expenses') then raise exception 'Use a supported AI activity.';end if;
 perform elsewhere_usage_private.record(auth.uid(),p_feature,coalesce(p_operation,gen_random_uuid()));
end $$;
create function elsewhere_usage_private.capture() returns trigger language plpgsql security definer set search_path='' as $$
declare feature text; item jsonb:=to_jsonb(new); old_item jsonb:=case when tg_op='UPDATE' then to_jsonb(old) else '{}'::jsonb end; actor_id uuid:=auth.uid(); receipt uuid;
begin
 if actor_id is null then return new;end if;
 if tg_table_name='trips' then
   feature:=case when tg_op='INSERT' then 'trip_created' when new.deleted_at is not null and old.deleted_at is null then 'trip_deleted' when new.expense_provider='sharepenny' and old.expense_provider<>'sharepenny' then 'sharepenny_linked' else 'trip_edited' end;
   if tg_op='UPDATE' and (item-array['content_version','updated_at','updated_by'])=(old_item-array['content_version','updated_at','updated_by']) then return new;end if;
 elsif tg_table_name='documents' then
   if new.status<>'ready' or (tg_op='UPDATE' and old.status='ready') then return new;end if;feature:='document_uploaded';
 elsif tg_table_name='participants' then
   if not new.active or actor_id<>new.user_id or tg_op='UPDATE' and old.active then return new;end if;feature:='trip_joined';
 elsif tg_table_name='entries' then
   if tg_op='INSERT' then feature:=case when exists(select 1 from public.places p where p.id=new.place_id and p.category='stays') then 'stay_saved' else 'itinerary_saved' end;
   else feature:=case when new.visited is distinct from old.visited then 'visit_checked' else 'itinerary_saved' end;end if;
 elsif tg_table_name='places' then feature:='place_saved';
 elsif tg_table_name='transports' then feature:='transport_saved';
 elsif tg_table_name='checklist_items' then feature:='checklist_saved';
 elsif tg_table_name='change_log' then
   if new.entity not in ('expenses','settlements','trip_reset') then return new;end if;
   feature:=case new.entity when 'trip_reset' then 'content_reset' when 'settlements' then 'settlement_saved' else 'expense_saved' end;
 else return new;end if;
 receipt:=md5(txid_current()::text||':'||tg_table_name||':'||coalesce(item->>'id',item->>'trip_id')||':'||coalesce(item->>'version','0')||':'||feature)::uuid;
 perform elsewhere_usage_private.record(actor_id,feature,receipt);
 return new;
exception when others then
 raise warning 'Optional usage statistics could not be recorded.';return new;
end $$;
-- Record configuration changes and successful saves, never values/notes/file names.
do $$ declare tab text;begin
 foreach tab in array array['trips','documents','participants','entries','places','transports','checklist_items','change_log'] loop
   if to_regclass('public.'||tab) is not null then execute format('create trigger ew_usage_capture after insert or update on public.%I for each row execute function elsewhere_usage_private.capture()',tab);end if;
 end loop;
end $$;

-- Current service configuration is operational data, separate from optional activity.
create index if not exists ew_document_uploader_usage on public.documents(uploader_id,status);
create view elsewhere_usage_private.accounts as
 select u.id,p.display_name as name,u.email,(to_jsonb(u)->>'created_at')::timestamptz as registered_at,(to_jsonb(u)->>'last_sign_in_at')::timestamptz as signed_in_at,
 (select count(*) from public.participants m join public.trips t on t.id=m.trip_id where m.user_id=u.id and m.active and t.deleted_at is null) as trips,
 (select count(*) from public.documents d where d.uploader_id=u.id and d.status='ready') as documents,
 exists(select 1 from elsewhere_private.checklist_push_devices d where d.user_id=u.id and d.activity_enabled_at is not null) as notifications,
 coalesce(ep.enabled,false) and cardinality(coalesce(ep.categories,'{}'))>0 as email_updates,
 exists(select 1 from elsewhere_private.drive_accounts a where a.user_id=u.id) as drive,
 exists(select 1 from elsewhere_private.sharepenny_accounts a where a.user_id=u.id and a.token_cipher is not null) as sharepenny,
 (select count(*) from public.participants m join public.trips t on t.id=m.trip_id where m.user_id=u.id and m.active and t.deleted_at is null and t.expense_provider='sharepenny') as linked_trips,
 coalesce((select jsonb_agg(distinct case when c.client_name~*'chatgpt|openai' then 'ChatGPT' when c.client_name~*'claude|anthropic' then 'Claude' when c.client_name~*'gemini|google' then 'Gemini' else 'Other AI' end)
   from auth.oauth_consents g join auth.oauth_clients c on c.id=g.client_id where g.user_id=u.id and g.revoked_at is null and c.deleted_at is null),'[]') as ai,
 coalesce(up.enabled,true) as usage_enabled,coalesce(up.details,false) as details_enabled,
 (select max(last_at) from elsewhere_usage_private.details d where d.user_id=u.id) as last_activity,
 (select count(distinct day) from elsewhere_usage_private.details d where d.user_id=u.id and day>=(now() at time zone 'Asia/Kolkata')::date-6) as active_days7,
 (select coalesce(jsonb_agg(distinct source),'[]') from elsewhere_usage_private.details d where d.user_id=u.id and day>=(now() at time zone 'Asia/Kolkata')::date-29) as sources
 from auth.users u join public.profiles p on p.id=u.id
 left join elsewhere_private.activity_email_preferences ep on ep.user_id=u.id
 left join elsewhere_usage_private.preferences up on up.user_id=u.id;
revoke all on elsewhere_usage_private.accounts from public,anon,authenticated;

create function public.ew_usage_report(p_days integer default 30) returns jsonb language plpgsql security definer set search_path='' as $$
declare today date:=(now() at time zone 'Asia/Kolkata')::date; since date; result jsonb;
begin
 perform elsewhere_usage_private.require_owner();
 if p_days not in (7,30,90) then raise exception 'Choose 7, 30 or 90 days.';end if;since:=today-p_days+1;
 with a as materialized(select * from elsewhere_usage_private.accounts),
 d as materialized(select * from elsewhere_usage_private.daily where day>=least(since-29,today-59)),
 days as (select date::date as day from generate_series(since,today,interval '1 day') date),
 actors as (select actor,bool_or(source='website') as website,bool_or(source='mcp') as mcp,count(distinct day) as active_days from d where day>=since group by actor),
 adoption as (select 'Trip participation' as feature,count(*) filter(where trips>0) as users from a union all
 select 'Documents uploaded',count(*) filter(where documents>0) from a union all
 select 'Browser notifications',count(*) filter(where notifications) from a union all
 select 'Optional email updates',count(*) filter(where email_updates) from a union all
 select 'AI connected',count(*) filter(where jsonb_array_length(ai)>0) from a union all
 select 'Google Drive connected',count(*) filter(where drive) from a union all
 select 'SharePenny connected',count(*) filter(where sharepenny) from a union all
 select 'Member of linked trip',count(*) filter(where linked_trips>0) from a),
 feature_names as (select unnest(array['trip_created','trip_joined','trip_edited','trip_deleted','itinerary_saved','place_saved','stay_saved','transport_saved','visit_checked','document_uploaded','expense_saved','settlement_saved','sharepenny_linked','content_reset','checklist_saved','itinerary_view','places_view','documents_view','expenses_view','people_view','notifications_view','map_view','ai_setup_view','ai_prompt_open','import_open','ai_planning','mcp_read','linked_expenses']) as feature)
 select jsonb_build_object(
 'started_at',(select started_at from elsewhere_usage_private.settings where singleton),'generated_at',now(),'timezone','Asia/Kolkata','days',p_days,
 'totals',jsonb_build_object('accounts',(select count(*) from a),'new7',(select count(*) from a where (registered_at at time zone 'Asia/Kolkata')::date>=today-6),'new30',(select count(*) from a where (registered_at at time zone 'Asia/Kolkata')::date>=today-29),
 'trips',(select count(*) from public.trips where deleted_at is null),'archived',(select count(*) from public.trips where deleted_at is null and archived),'deleted_trips',(select count(*) from public.trips where deleted_at is not null),
 'documents',(select count(*) from public.documents where status='ready'),'document_bytes',(select coalesce(sum(byte_size),0) from public.documents where status='ready'),
 'linked_trips',(select count(*) from public.trips where deleted_at is null and expense_provider='sharepenny'),'optional_email_users',(select count(*) from a where email_updates),'notifications_users',(select count(*) from a where notifications),'ai_users',(select count(*) from a where jsonb_array_length(ai)>0),
 'details_users',(select count(*) from a where details_enabled),'opted_out',(select count(*) from a where not usage_enabled)),
 'active',jsonb_build_object('dau',(select count(distinct actor) from d where day=today),'wau',(select count(distinct actor) from d where day>=today-6),'mau',(select count(distinct actor) from d where day>=today-29),'previous_mau',(select count(distinct actor) from d where day between today-59 and today-30),'period_users',(select count(*) from actors),'returning',(select count(*) from actors where active_days>1)),
 'activity',(select jsonb_agg(jsonb_build_object('day',x.day,'dau',(select count(distinct actor) from d where day=x.day),'wau',(select count(distinct actor) from d where day between x.day-6 and x.day),'mau',(select count(distinct actor) from d where day between x.day-29 and x.day),'measured',x.day>=(select (started_at at time zone 'Asia/Kolkata')::date from elsewhere_usage_private.settings where singleton)) order by x.day) from days x),
 'growth',(select jsonb_agg(jsonb_build_object('day',x.day,'new_users',(select count(*) from a where (registered_at at time zone 'Asia/Kolkata')::date=x.day),'total',(select count(*) from a where (registered_at at time zone 'Asia/Kolkata')::date<=x.day),'trips',(select count(*) from public.trips where (created_at at time zone 'Asia/Kolkata')::date=x.day)) order by x.day) from days x),
 'adoption',(select jsonb_agg(jsonb_build_object('feature',feature,'users',users,'total',(select count(*) from a))) from adoption),
 'features',(select jsonb_agg(jsonb_build_object('feature',f.feature,'users',(select count(distinct actor) from d where day>=since and feature=f.feature),'events',(select coalesce(sum(n),0) from d where day>=since and feature=f.feature)) order by f.feature) from feature_names f),
 'sources',jsonb_build_object('website_only',(select count(*) from actors where website and not mcp),'mcp_only',(select count(*) from actors where mcp and not website),'both',(select count(*) from actors where website and mcp)),
 'devices',(select coalesce(jsonb_agg(row_to_json(q)),'[]') from (select form,count(distinct actor) as users from d where day>=since and form<>'server' group by form) q),
 'connections',(select coalesce(jsonb_agg(row_to_json(q)),'[]') from (select provider,count(*) as users from a cross join lateral jsonb_array_elements_text(a.ai) as provider group by provider) q)
 ) into result;
 return result;
end $$;
create function public.ew_usage_accounts(p_search text default '',p_filter text default 'all',p_offset integer default 0) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 perform elsewhere_usage_private.require_owner();
 if length(p_search)>120 or p_offset<0 or p_offset>1000000 or p_filter not in ('all','trips','no_trips','notifications','email','ai','sharepenny','details','opted_out') then raise exception 'Choose a supported account filter.';end if;
 with matched as materialized(select * from elsewhere_usage_private.accounts a where
 (p_search='' or position(lower(p_search) in lower(a.name||' '||coalesce(a.email,'')))>0)
 and case p_filter when 'trips' then a.trips>0 when 'no_trips' then a.trips=0 when 'notifications' then a.notifications when 'email' then a.email_updates when 'ai' then jsonb_array_length(a.ai)>0 when 'sharepenny' then a.sharepenny when 'details' then a.details_enabled when 'opted_out' then not a.usage_enabled else true end),
 page as (select * from matched order by registered_at desc nulls last,id limit 30 offset p_offset)
 select jsonb_build_object('total',(select count(*) from matched),'offset',p_offset,'items',(select coalesce(jsonb_agg(to_jsonb(p)),'[]') from page p)) into result;return result;
end $$;
create function public.ew_usage_account(p_user uuid,p_days integer default 30) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;since date:=(now() at time zone 'Asia/Kolkata')::date-p_days+1;
begin
 perform elsewhere_usage_private.require_owner();if p_days not in (7,30,90) then raise exception 'Choose 7, 30 or 90 days.';end if;
 select jsonb_build_object('account',to_jsonb(a),'activity',(select coalesce(jsonb_agg(row_to_json(d)),'[]') from (select day,source,feature,n from elsewhere_usage_private.details where user_id=p_user and day>=since order by day desc,feature limit 500) d)) into result from elsewhere_usage_private.accounts a where a.id=p_user;
 if result is null then raise exception 'This account is no longer available.';end if;return result;
end $$;
create function elsewhere_usage_private.cleanup() returns void language sql security definer set search_path='' as $$
 delete from elsewhere_usage_private.daily where day<(now() at time zone 'Asia/Kolkata')::date-400;
 delete from elsewhere_usage_private.details where day<(now() at time zone 'Asia/Kolkata')::date-400;
 delete from elsewhere_usage_private.receipts where at<now()-interval '7 days';
 delete from elsewhere_usage_private.rates where minute<now()-interval '1 day';
$$;
revoke all on all functions in schema elsewhere_usage_private from public,anon,authenticated;
revoke all on function public.ew_usage_owner(),public.ew_usage_preferences(boolean,boolean),public.ew_usage_record(jsonb,text),public.ew_usage_mcp(text,uuid),public.ew_usage_report(integer),public.ew_usage_accounts(text,text,integer),public.ew_usage_account(uuid,integer) from public,anon,authenticated;
grant execute on function public.ew_usage_owner(),public.ew_usage_preferences(boolean,boolean),public.ew_usage_record(jsonb,text),public.ew_usage_mcp(text,uuid),public.ew_usage_report(integer),public.ew_usage_accounts(text,text,integer),public.ew_usage_account(uuid,integer) to authenticated;
notify pgrst,'reload schema';
commit;
