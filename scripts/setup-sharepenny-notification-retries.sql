-- Owner setup AFTER migration 038 and the Edge Function are deployed.
-- Store the worker secret in Vault as sharepenny_notification_worker_secret
-- using the dashboard's secure input. It must match the Edge Function secret.
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

-- This does not scan Firestore, groups, expenses or their history. It only wakes
-- work already present in SharePenny's retry queue. No HTTP call when empty.
do $$
begin
  if not exists(select 1 from cron.job where jobname='sharepenny-notification-retries') then
    perform cron.schedule('sharepenny-notification-retries','* * * * *',
      'select sharepenny_notifications_private.wake();');
  end if;
end $$;
