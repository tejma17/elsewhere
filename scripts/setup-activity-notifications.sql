-- Run after migrations 044 + 046 + 047 + 050 + 051 + 062 and deploying activity-notifications.
-- Immediate queue triggers handle normal delivery. This job recovers missed
-- wakes, temporary provider refusals and pending work within the free cap.
-- Reuses existing checklist Vault secrets. Never put secret values in this file.
select cron.schedule('elsewhere-activity-notifications','* * * * *',$job$
  select net.http_post(
    url:=replace((select decrypted_secret from vault.decrypted_secrets where name='elsewhere_checklist_url'),'/checklist-reminders','/activity-notifications'),
    headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='elsewhere_checklist_cron_secret')),
    body:='{}'::jsonb,timeout_milliseconds:=55000
  ) where exists(
    select 1 from elsewhere_private.activity_push_deliveries j
    join public.activity_notifications n on n.id=j.notification_id and n.read_at is null and n.created_at>now()-interval '24 hours'
    join elsewhere_private.checklist_push_devices d on d.id=j.device_id and d.user_id=n.recipient_id and d.activity_enabled_at is not null
    where j.cancelled_at is null and n.deliver_after<=now() and (n.event_type<>'plan_updated' or n.change_count>0) and j.delivered_at is null and j.attempts<5 and j.retry_at<=now()
      and elsewhere_private.ew_activity_visible(n.recipient_id,n.trip_id,n.document_id,n.category,n.event_type)
  ) or exists(
    select 1 from elsewhere_private.activity_email_config c where c.singleton and c.enabled
      and (select count(*) from elsewhere_private.activity_email_attempts where attempted_at>now()-interval '24 hours')<c.daily_cap
      and exists(
        select 1 from elsewhere_private.activity_email_deliveries j join public.activity_notifications n on n.id=j.notification_id
        join auth.users u on u.id=n.recipient_id and u.email is not null and u.email_confirmed_at is not null
        where j.status='pending' and j.attempts<5 and j.retry_at<=now() and n.created_at>now()-interval '7 days'
          and elsewhere_private.ew_activity_email_eligible(n.recipient_id,n.category,n.event_type)
          and elsewhere_private.ew_activity_visible(n.recipient_id,n.trip_id,n.document_id,n.category,n.event_type)
      )
  ) or exists(select 1 from elsewhere_private.activity_email_deliveries where status='leased' and lease_until<now()
      and exists(select 1 from elsewhere_private.activity_email_config where singleton and enabled))
    or exists(select 1 from public.activity_notifications where created_at<now()-interval '30 days');
$job$);
