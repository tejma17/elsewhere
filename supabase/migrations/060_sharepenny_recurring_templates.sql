-- Private owner beta. No general ledger, Auth or Firestore rule changes.
-- One pending pg_cron job per template: the wake replaces itself with a bounded
-- retry watchdog; success replaces that watchdog with the next occurrence.
begin;
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
create schema sharepenny_recurring_private;
revoke all on schema sharepenny_recurring_private from public,anon,authenticated;

create table sharepenny_recurring_private.schedules(
 id uuid primary key, uid text not null, group_id text not null, rule_id text not null,
 rule_version integer not null check(rule_version>0), revision integer not null default 1,
 config jsonb not null, cipher text not null, name text not null,
 status text not null check(status in ('active','paused','attention','stopped','complete')),
 next_at timestamptz, job_id bigint, lease_until timestamptz, lease_id uuid,
 attempts integer not null default 0, message text not null default '',
 last_at timestamptz, last_expense_id uuid, created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),unique(uid,group_id,rule_id)
);
create index recurring_owner_group on sharepenny_recurring_private.schedules(uid,group_id);
create table sharepenny_recurring_private.occurrences(
 schedule_id uuid not null references sharepenny_recurring_private.schedules(id),
 due_at timestamptz not null, operation_id uuid not null default (overlay(overlay(gen_random_uuid()::text placing '5ced' from 1 for 4) placing '8' from 15 for 1))::uuid unique,
 state text not null default 'pending' check(state in ('pending','recorded','skipped')),
 payload jsonb, created_at timestamptz not null default now(), recorded_at timestamptz,
 primary key(schedule_id,due_at)
);
alter table sharepenny_recurring_private.schedules enable row level security;
alter table sharepenny_recurring_private.occurrences enable row level security;
revoke all on all tables in schema sharepenny_recurring_private from public,anon,authenticated;

create function sharepenny_recurring_private.visible(s sharepenny_recurring_private.schedules) returns jsonb
language sql stable set search_path='' as $$
 select to_jsonb(s)-array['uid','cipher','job_id','lease_until','lease_id','attempts']::text[]
$$;

-- Calendar arithmetic happens in the selected IANA zone, never in fixed 24h
-- increments. A monthly 31st uses February's last day and returns to March 31.
create function sharepenny_recurring_private.next_time(c jsonb, after_at timestamptz) returns timestamptz
language plpgsql stable set search_path='' as $$
declare anchor date:=(c->>'start')::date; until_day date:=nullif(c->>'end','')::date;
 zone text:=c->>'zone'; clock time:=(c->>'time')::time; frequency text:=c->>'frequency';
 local_day date:=(after_at at time zone zone)::date; candidate date; base date;
 result timestamptz; n integer; i integer;
begin
 if frequency='monthly' then
  n:=greatest(0,(extract(year from local_day)::integer-extract(year from anchor)::integer)*12+extract(month from local_day)::integer-extract(month from anchor)::integer);
 elsif frequency='weekly' then n:=greatest(0,(local_day-anchor)/7);
 elsif frequency='daily' then n:=greatest(0,local_day-anchor);
 else raise exception 'Choose daily, weekly or monthly.';end if;
 for i in 0..3 loop
  if frequency='monthly' then
   base:=(date_trunc('month',anchor::timestamp)+make_interval(months=>n+i))::date;
   candidate:=base+least(extract(day from anchor)::integer,extract(day from (base+interval '1 month - 1 day'))::integer)-1;
  else candidate:=anchor+(n+i)*case when frequency='weekly' then 7 else 1 end;
  end if;
  if until_day is not null and candidate>until_day then return null;end if;
  result:=(candidate+clock) at time zone zone;
  if result>after_at then return result;end if;
 end loop;
 raise exception 'Could not calculate the next repeat.';
end $$;

-- Keep skipped or already-recorded occurrences skipped after a resume/edit.
create function sharepenny_recurring_private.available_time(sid uuid,c jsonb,after_at timestamptz) returns timestamptz
language plpgsql stable set search_path='' as $$
declare candidate timestamptz:=after_at; i integer;
begin
 for i in 0..1000 loop
  candidate:=sharepenny_recurring_private.next_time(c,candidate);
  if candidate is null or not exists(select 1 from sharepenny_recurring_private.occurrences where schedule_id=sid and due_at=candidate and state<>'pending') then return candidate;end if;
 end loop;
 raise exception 'Review the next repeat date.';
end $$;

create function sharepenny_recurring_private.cancel_job(sid uuid) returns void
language plpgsql security definer set search_path='' as $$
declare jid bigint;
begin
 select job_id into jid from sharepenny_recurring_private.schedules where id=sid;
 if jid is not null then
  if exists(select 1 from cron.job where jobid=jid and jobname='sp-repeat:'||sid::text) then perform cron.unschedule(jid);end if;
  delete from cron.job_run_details where jobid=jid;
 end if;
 update sharepenny_recurring_private.schedules set job_id=null where id=sid;
end $$;
create function sharepenny_recurring_private.arm(sid uuid, when_at timestamptz) returns void
language plpgsql security definer set search_path='' as $$
declare target timestamp; jid bigint; rev integer;
begin
 perform sharepenny_recurring_private.cancel_job(sid);
 if when_at is null then return;end if;
 target:=date_trunc('minute',greatest(when_at,now()+interval '1 minute') at time zone 'UTC');
 select revision into rev from sharepenny_recurring_private.schedules where id=sid;
 select cron.schedule('sp-repeat:'||sid::text,
  format('%s %s %s %s *',extract(minute from target)::integer,extract(hour from target)::integer,extract(day from target)::integer,extract(month from target)::integer),
  format('select sharepenny_recurring_private.wake(%L::uuid,%s);',sid,rev)) into jid;
 update sharepenny_recurring_private.schedules set job_id=jid where id=sid;
end $$;
create function sharepenny_recurring_private.wake(sid uuid, rev integer) returns void
language plpgsql security definer set search_path='' as $$
declare s sharepenny_recurring_private.schedules; worker_key text;
begin
 select * into s from sharepenny_recurring_private.schedules where id=sid for update;
 if not found or s.status<>'active' or s.revision<>rev or s.next_at>now()+interval '30 seconds' then return;end if;
 if s.lease_until>now() then return;end if;
 if s.attempts>=6 then
  perform sharepenny_recurring_private.cancel_job(sid);
  update sharepenny_recurring_private.schedules set status='attention',message='This repeat could not reach the server. Review and resume it.' where id=sid;return;
 end if;
 update sharepenny_recurring_private.schedules set attempts=attempts+1 where id=sid;
 select decrypted_secret into worker_key from vault.decrypted_secrets where name='sharepenny_recurring_worker_secret' limit 1;
 if worker_key is null then
  perform sharepenny_recurring_private.cancel_job(sid);
  update sharepenny_recurring_private.schedules set status='attention',message='Repeats need a server configuration update.' where id=sid;return;
 end if;
 -- Replace this wake BEFORE the async HTTP call. A dropped call has one retry
 -- waiting, even if the Edge Function never receives it. Never scan schedules.
 perform sharepenny_recurring_private.arm(sid,now()+interval '10 minutes');
 perform net.http_post(url:='https://edlafwbjecwmmskyycgh.supabase.co/functions/v1/sharepenny-recurring',
  headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||worker_key),
  body:=jsonb_build_object('action','work','id',sid,'revision',rev),timeout_milliseconds:=5000);
end $$;

create function public.sp_recurring_store(p_action text,p_uid text default '',p_data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare s sharepenny_recurring_private.schedules; o sharepenny_recurring_private.occurrences;
 sid uuid:=nullif(p_data->>'id','')::uuid; next_time timestamptz; out_rows jsonb; lease uuid;
begin
 if p_action='ready' then return jsonb_build_object('ready',exists(select 1 from vault.decrypted_secrets where name='sharepenny_recurring_worker_secret'));end if;
 if p_action='list' then
  -- On-demand recovery if the database itself was asleep at the scheduled time.
  -- Missed jobs are NOT found by a periodic scanner.
  for s in select * from sharepenny_recurring_private.schedules where uid=p_uid and group_id=p_data->>'groupId' and status='active' and next_at<now()-interval '15 minutes' and coalesce(lease_until,'-infinity')<now() for update loop
   perform sharepenny_recurring_private.arm(s.id,now()+interval '1 minute');
  end loop;
  select coalesce(jsonb_agg(sharepenny_recurring_private.visible(t) order by t.created_at),'[]') into out_rows from sharepenny_recurring_private.schedules t where uid=p_uid and group_id=p_data->>'groupId';
  return jsonb_build_object('schedules',out_rows);
 end if;
 if p_action='save' then
  perform pg_advisory_xact_lock(hashtextextended(p_uid,762));
  select * into s from sharepenny_recurring_private.schedules where uid=p_uid and group_id=p_data->>'groupId' and rule_id=p_data->>'ruleId' for update;
  if found then
   if s.id<>sid or s.revision<>(p_data->>'revision')::integer then raise exception 'This repeat changed. Open it again.';end if;
   if s.lease_until>now() then raise exception 'This repeat is recording an expense. Try again shortly.';end if;
   perform sharepenny_recurring_private.cancel_job(s.id);
  elsif coalesce((p_data->>'revision')::integer,0)<>0 then raise exception 'This repeat is unavailable.';
  elsif (select count(*) from sharepenny_recurring_private.schedules where uid=p_uid)>=100 then raise exception 'Keep up to 100 repeats in this beta.';
  end if;
  next_time:=sharepenny_recurring_private.available_time(sid,p_data->'config',now()+interval '1 minute');
  if next_time is null then raise exception 'Choose an end date with a future occurrence.';end if;
  insert into sharepenny_recurring_private.schedules(id,uid,group_id,rule_id,rule_version,config,cipher,name,status,next_at)
   values(sid,p_uid,p_data->>'groupId',p_data->>'ruleId',(p_data->>'ruleVersion')::integer,p_data->'config',p_data->>'cipher',p_data->>'name','active',next_time)
   on conflict(id) do update set rule_version=excluded.rule_version,config=excluded.config,cipher=excluded.cipher,name=excluded.name,status='active',next_at=excluded.next_at,revision=sharepenny_recurring_private.schedules.revision+1,lease_until=null,lease_id=null,attempts=0,message='',updated_at=now()
   where sharepenny_recurring_private.schedules.uid=p_uid;
  perform sharepenny_recurring_private.arm(sid,next_time);
 elsif p_action in ('pause','stop','skip') then
  select * into s from sharepenny_recurring_private.schedules where id=sid and uid=p_uid for update;
  if not found then raise exception 'This repeat is unavailable.';end if;
  if s.revision<>(p_data->>'revision')::integer then raise exception 'This repeat changed. Open it again.';end if;
  if s.lease_until>now() then raise exception 'This repeat is recording an expense. Try again shortly.';end if;
  perform sharepenny_recurring_private.cancel_job(sid);
  if p_action='skip' then
   if s.status<>'active' then raise exception 'Only an active repeat can skip an expense.';end if;
   insert into sharepenny_recurring_private.occurrences(schedule_id,due_at,state) values(sid,s.next_at,'skipped') on conflict(schedule_id,due_at) do update set state='skipped' where sharepenny_recurring_private.occurrences.state='pending';
   next_time:=sharepenny_recurring_private.available_time(sid,s.config,greatest(s.next_at,now()));
  end if;
  update sharepenny_recurring_private.schedules set status=case when p_action='pause' then 'paused' when p_action='stop' then 'stopped' when next_time is null then 'complete' else 'active' end,
   next_at=case when p_action='skip' then next_time else null end,cipher=case when p_action='stop' then '' else cipher end,
   revision=revision+1,attempts=0,lease_until=null,lease_id=null,message='',updated_at=now() where id=sid;
  if p_action='skip' then perform sharepenny_recurring_private.arm(sid,next_time);end if;
 elsif p_action='claim' then
  select * into s from sharepenny_recurring_private.schedules where id=sid for update;
  if not found or s.status<>'active' or s.revision<>(p_data->>'revision')::integer or s.next_at>now()+interval '30 seconds' or s.lease_until>now() then return null;end if;
  if s.attempts>6 or s.next_at<now()-interval '1 day' then
   perform sharepenny_recurring_private.cancel_job(sid);
   update sharepenny_recurring_private.schedules set status='attention',message=case when s.attempts>=6 then 'This expense could not be recorded. Review and resume the repeat.' else 'A repeat was missed while the service was unavailable. Review the next date before resuming.' end where id=sid;return null;
  end if;
  insert into sharepenny_recurring_private.occurrences(schedule_id,due_at) values(sid,s.next_at) on conflict do nothing;
  select * into o from sharepenny_recurring_private.occurrences where schedule_id=sid and due_at=s.next_at for update;
  if o.state<>'pending' then return null;end if;
  lease:=gen_random_uuid();
  update sharepenny_recurring_private.schedules set lease_until=now()+interval '10 minutes',lease_id=lease where id=sid;
  perform sharepenny_recurring_private.arm(sid,now()+interval '11 minutes');
  return jsonb_build_object('schedule',to_jsonb(s),'occurrence',to_jsonb(o),'lease',lease);
 elsif p_action='rotate' then
  update sharepenny_recurring_private.schedules set cipher=p_data->>'cipher' where id=sid and revision=(p_data->>'revision')::integer and status='active' and lease_until>now() and lease_id=(p_data->>'lease')::uuid;
  return null;
 elsif p_action='payload' then
  select * into s from sharepenny_recurring_private.schedules where id=sid and revision=(p_data->>'revision')::integer and status='active' and lease_until>now() and lease_id=(p_data->>'lease')::uuid for update;
  if not found then raise exception 'Repeat is no longer active.';end if;
  update sharepenny_recurring_private.occurrences set payload=coalesce(payload,p_data->'payload') where schedule_id=sid and due_at=s.next_at returning * into o;
  return o.payload;
 elsif p_action in ('finish','fail') then
  select * into s from sharepenny_recurring_private.schedules where id=sid and revision=(p_data->>'revision')::integer and status='active' and lease_id=(p_data->>'lease')::uuid for update;
  if not found then return null;end if;
  if p_action='fail' then
   update sharepenny_recurring_private.schedules set lease_until=null,lease_id=null,message=left(p_data->>'message',240),status=case when (p_data->>'permanent')::boolean then 'attention' else status end,updated_at=now() where id=sid;
   if (p_data->>'permanent')::boolean then perform sharepenny_recurring_private.cancel_job(sid);else perform sharepenny_recurring_private.arm(sid,now()+make_interval(mins=>least(60,2^s.attempts)::integer));end if;
  else
   update sharepenny_recurring_private.occurrences set state='recorded',recorded_at=now() where schedule_id=sid and due_at=s.next_at returning * into o;
   next_time:=sharepenny_recurring_private.available_time(sid,s.config,s.next_at+interval '30 seconds');
   update sharepenny_recurring_private.schedules set next_at=next_time,status=case when next_time is null then 'complete' else 'active' end,last_at=now(),last_expense_id=o.operation_id,revision=revision+1,attempts=0,lease_until=null,lease_id=null,message='',updated_at=now(),cipher=coalesce(p_data->>'cipher',cipher) where id=sid;
   perform sharepenny_recurring_private.arm(sid,next_time);
  end if;
 else raise exception 'Unsupported recurring action.';end if;
 select * into s from sharepenny_recurring_private.schedules where id=sid;
 return sharepenny_recurring_private.visible(s);
end $$;
revoke all on all functions in schema sharepenny_recurring_private from public,anon,authenticated,service_role;
revoke all on function public.sp_recurring_store(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.sp_recurring_store(text,text,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
