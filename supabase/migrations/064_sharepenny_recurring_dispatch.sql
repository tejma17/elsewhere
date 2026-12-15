-- Keep one per-template wake/watchdog. Allow cold starts and the audited write
-- to finish; retain request IDs and cron logs for dispatch diagnosis.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
do $$ begin
 if not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='sharepenny_recurring_private' and p.proname='wake' and md5(p.prosrc)='c45c32c4bcf694b4fe723d7ce3fee8b3') then raise exception 'Recurring wake baseline changed.';end if;
 if not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='sharepenny_recurring_private' and p.proname='cancel_job' and md5(p.prosrc)='bbad0c6ac6548d626e2032e3429dac80') then raise exception 'Recurring job cleanup baseline changed.';end if;
 if not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='sharepenny_recurring_private' and p.proname='visible' and md5(p.prosrc)='3f9e3ab28304d13db9c45e0f1845e252') then raise exception 'Recurring visibility baseline changed.';end if;
end $$;
alter table sharepenny_recurring_private.schedules add column last_request_id bigint,add column last_dispatch_at timestamptz;
create or replace function sharepenny_recurring_private.visible(s sharepenny_recurring_private.schedules) returns jsonb
language sql stable set search_path='' as $$
 select to_jsonb(s)-array['uid','cipher','job_id','lease_until','lease_id','attempts','last_request_id','last_dispatch_at']::text[]
$$;
create or replace function sharepenny_recurring_private.cancel_job(sid uuid) returns void
language plpgsql security definer set search_path='' as $$
declare jid bigint;
begin
 select job_id into jid from sharepenny_recurring_private.schedules where id=sid;
 if jid is not null then
  if exists(select 1 from cron.job where jobid=jid and jobname='sp-repeat:'||sid::text) then perform cron.unschedule(jid);end if;
 end if;
 update sharepenny_recurring_private.schedules set job_id=null where id=sid;
end $$;
create or replace function sharepenny_recurring_private.wake(sid uuid, rev integer) returns void
language plpgsql security definer set search_path='' as $$
declare s sharepenny_recurring_private.schedules; worker_key text; request_id bigint;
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
 request_id:=net.http_post(url:='https://edlafwbjecwmmskyycgh.supabase.co/functions/v1/sharepenny-recurring',
  headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||worker_key),
  body:=jsonb_build_object('action','work','id',sid,'revision',rev),timeout_milliseconds:=60000);
 update sharepenny_recurring_private.schedules set last_request_id=request_id,last_dispatch_at=now(),updated_at=now() where id=sid;
end $$;
-- Replacements retain the private schema's existing restricted ACLs.
revoke all on function sharepenny_recurring_private.wake(uuid,integer) from public,anon,authenticated,service_role;
revoke all on function sharepenny_recurring_private.cancel_job(uuid) from public,anon,authenticated,service_role;
revoke all on function sharepenny_recurring_private.visible(sharepenny_recurring_private.schedules) from public,anon,authenticated,service_role;
commit;
