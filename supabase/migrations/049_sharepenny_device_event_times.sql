-- Preserve observation dates when offline diagnostics are delivered later.
-- Do not turn a delayed event into a new install or a recent device opening.
begin;
create or replace function public.sp_usage_details(p_action text,p_uid text,p_data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare item jsonb; seen timestamptz; device_key text; d sharepenny_usage_private.details_preferences; accepted integer:=0; first_seen timestamptz; last_seen timestamptz; installed_at timestamptz;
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
  first_seen:=least(first_seen,seen);last_seen:=greatest(last_seen,seen);
  if item->>'feature'='pwa_installed' then installed_at:=least(installed_at,seen);end if;
  accepted:=accepted+1;
 end loop;
 if accepted>0 and p_data->>'source' in ('browser','pwa') and p_data->>'device' ~* '^[a-f0-9-]{36}$' then
  device_key:=sharepenny_usage_private.key('device:'||(p_data->>'device'));
  insert into sharepenny_usage_private.account_devices values(p_uid,device_key,first_seen,last_seen,p_data->>'form',p_data->>'os',p_data->>'browser',p_data->>'source',case when p_data->>'source'='pwa' then last_seen end,installed_at,coalesce(p_data->>'permission','unknown'),(p_data->>'pushSubscribed')::boolean)
   on conflict(uid,device) do update set first_at=least(sharepenny_usage_private.account_devices.first_at,excluded.first_at),last_at=greatest(sharepenny_usage_private.account_devices.last_at,excluded.last_at),form=case when excluded.last_at>=sharepenny_usage_private.account_devices.last_at then excluded.form else sharepenny_usage_private.account_devices.form end,os=case when excluded.last_at>=sharepenny_usage_private.account_devices.last_at then excluded.os else sharepenny_usage_private.account_devices.os end,browser=case when excluded.last_at>=sharepenny_usage_private.account_devices.last_at then excluded.browser else sharepenny_usage_private.account_devices.browser end,mode=case when excluded.last_at>=sharepenny_usage_private.account_devices.last_at then excluded.mode else sharepenny_usage_private.account_devices.mode end,notification_permission=case when excluded.last_at>=sharepenny_usage_private.account_devices.last_at then excluded.notification_permission else sharepenny_usage_private.account_devices.notification_permission end,push_subscribed=case when excluded.last_at>=sharepenny_usage_private.account_devices.last_at then excluded.push_subscribed else sharepenny_usage_private.account_devices.push_subscribed end,pwa_opened_at=greatest(excluded.pwa_opened_at,sharepenny_usage_private.account_devices.pwa_opened_at),install_observed_at=least(sharepenny_usage_private.account_devices.install_observed_at,excluded.install_observed_at);
 end if;
 delete from sharepenny_usage_private.account_devices where uid=p_uid and device in (select device from sharepenny_usage_private.account_devices where uid=p_uid order by last_at desc offset 20);
 return jsonb_build_object('accepted',accepted);
end $$;
revoke all on function public.sp_usage_details(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.sp_usage_details(text,text,jsonb) to service_role;

commit;
