-- Strict schedule validation and idempotent repeat saves. No expense replay.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
do $$ begin
 if not exists(select 1 from pg_proc where oid=to_regprocedure('public.sp_recurring_store(text,text,jsonb)') and md5(prosrc)='557de131e921c9ffd191e4f37359a712') then raise exception 'Recurring store baseline changed. Review before applying.';end if;
end $$;
alter table sharepenny_recurring_private.schedules add column initial_start date,add column last_operation_id uuid;
update sharepenny_recurring_private.schedules set initial_start=(config->>'start')::date;
alter table sharepenny_recurring_private.schedules alter column initial_start set not null;
create or replace function sharepenny_recurring_private.validate_schedule() returns trigger
language plpgsql set search_path='' as $$
declare c jsonb:=new.config; start_day date; end_day date; clock time; zone text; floor_day date;
begin
 if tg_op='UPDATE' then
  if new.initial_start is distinct from old.initial_start then raise exception 'The original start date cannot change.';end if;
  if c is not distinct from old.config then return new;end if;
 end if;
 if jsonb_typeof(c) is distinct from 'object' or not(c ?& array['frequency','start','end','time','zone']) or c-array['frequency','start','end','time','zone']<>'{}'::jsonb then raise exception 'Choose valid repeat settings.';end if;
 if jsonb_typeof(c->'frequency') is distinct from 'string' or c->>'frequency' not in ('daily','weekly','monthly') then raise exception 'Choose daily, weekly or monthly.';end if;
 if jsonb_typeof(c->'start') is distinct from 'string' or (c->>'start')!~'^\d{4}-\d{2}-\d{2}$' or jsonb_typeof(c->'end') is distinct from 'string' then raise exception 'Choose valid start and end dates.';end if;
 begin
  start_day:=(c->>'start')::date;
  if c->>'end'<>'' then
   if (c->>'end')!~'^\d{4}-\d{2}-\d{2}$' then raise exception 'Invalid date';end if;
   end_day:=(c->>'end')::date;
  end if;
 exception when others then raise exception 'Choose valid start and end dates.';
 end;
 if start_day not between date '2020-01-01' and date '2100-12-31' or end_day is not null and (end_day<start_day or end_day>date '2100-12-31') then raise exception 'Choose valid start and end dates.';end if;
 if jsonb_typeof(c->'time') is distinct from 'string' or (c->>'time')!~'^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'Choose a valid time.';end if;
 clock:=(c->>'time')::time;
 zone:=c->>'zone';
 if jsonb_typeof(c->'zone') is distinct from 'string' or length(zone)>79 or (zone<>'UTC' and position('/' in zone)=0) or not exists(select 1 from pg_catalog.pg_timezone_names where name=zone) then raise exception 'Choose a valid timezone.';end if;
 floor_day:=(now() at time zone zone)::date;
 if tg_op='INSERT' then
  if start_day<floor_day then raise exception 'Choose today or a future start date.';end if;
  if (start_day+clock) at time zone zone<now()+interval '1 minute' then raise exception 'Choose a start time at least one minute from now.';end if;
  new.initial_start:=start_day;
 elsif start_day<old.initial_start then raise exception 'The start date cannot be before this repeat’s original start date.';
 end if;
 if end_day is not null and end_day<floor_day then raise exception 'Choose an end date with a future occurrence.';end if;
 return new;
end $$;
drop trigger if exists recurring_schedule_validation on sharepenny_recurring_private.schedules;
create trigger recurring_schedule_validation before insert or update on sharepenny_recurring_private.schedules for each row execute function sharepenny_recurring_private.validate_schedule();
revoke all on function sharepenny_recurring_private.validate_schedule() from public,anon,authenticated,service_role;
create or replace function public.sp_recurring_store(p_action text,p_uid text default '',p_data jsonb default '{}') returns jsonb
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
   if p_data->>'operationId' is not null and s.last_operation_id=(p_data->>'operationId')::uuid then
    if s.config is distinct from p_data->'config' or s.rule_version<>(p_data->>'ruleVersion')::integer then raise exception 'This repeat request changed. Save it again.';end if;
    return sharepenny_recurring_private.visible(s);
   end if;
   if s.id<>sid or s.revision<>(p_data->>'revision')::integer then raise exception 'This repeat changed. Open it again.';end if;
   if s.lease_until>now() then raise exception 'This repeat is recording an expense. Try again shortly.';end if;
   perform sharepenny_recurring_private.cancel_job(s.id);
  elsif coalesce((p_data->>'revision')::integer,0)<>0 then raise exception 'This repeat is unavailable.';
  elsif (select count(*) from sharepenny_recurring_private.schedules where uid=p_uid)>=100 then raise exception 'Keep up to 100 repeats in this beta.';
  end if;
  next_time:=sharepenny_recurring_private.available_time(sid,p_data->'config',now()+interval '1 minute');
  if next_time is null then raise exception 'Choose an end date with a future occurrence.';end if;
  if s.id is null then
   insert into sharepenny_recurring_private.schedules(id,uid,group_id,rule_id,rule_version,config,cipher,name,status,next_at,last_operation_id)
    values(sid,p_uid,p_data->>'groupId',p_data->>'ruleId',(p_data->>'ruleVersion')::integer,p_data->'config',p_data->>'cipher',p_data->>'name','active',next_time,coalesce(nullif(p_data->>'operationId','')::uuid,gen_random_uuid()));
  else
   update sharepenny_recurring_private.schedules set rule_version=(p_data->>'ruleVersion')::integer,config=p_data->'config',
    cipher=coalesce(nullif(p_data->>'cipher',''),s.cipher),name=p_data->>'name',status='active',next_at=next_time,
    last_operation_id=coalesce(nullif(p_data->>'operationId','')::uuid,gen_random_uuid()),revision=revision+1,
    lease_until=null,lease_id=null,attempts=0,message='',updated_at=now() where id=sid and uid=p_uid;
  end if;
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
revoke all on function public.sp_recurring_store(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.sp_recurring_store(text,text,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
