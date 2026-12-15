# Checklist and reminder setup

Run migrations **027_checklists.sql** and **028_checklist_reminders.sql**, after the existing migrations through 026. Deploy the updated MCP function and Firebase website. Checklist editing, ordering and AI imports do not need notification keys.

Checklists are shared with active trip participants. Anyone can add, reorder, complete or edit tasks. Items have optional dates/times, a timezone, priority and notes. Reminder choices are on time, one day before or custom hours before. Dates may precede the trip. Removing/completing a task cancels future reminders; rescheduling creates a new reminder revision. Clear all trip content also clears checklist tasks; resetting only places or itinerary preserves them.

Browser plans retain checklists and migrate them on Google sign-in. Shared trip writes require a connection; the existing expense offline queue is unchanged. AI imports preview checklist tasks for selection and save them in the same transaction as the itinerary. MCP `get_trip`/`get_checklist` retrieves them, `save_checklist` adds or edits by ID/version, and `reorder_checklist` changes order. Retrying an MCP operation does not duplicate tasks. Refresh/reconnect custom MCP apps if the AI host cached its tool list.

## Owner setup for scheduled Web Push

This uses the existing Supabase project, its managed Edge Functions and browser push services. No paid notification API or application server is needed. Normal provider quotas and project availability still apply.

1. Generate keys once, saving private values **outside the repository**:

   ```sh
   node scripts/generate-reminder-keys.mjs /private/tmp/elsewhere-reminder-secrets.env
   ```

   This is an owner setup utility, not a Node application or build step. Keep the resulting file private. Only the public key printed by the script goes in `public/config.js` as `checklistPushPublicKey`. Do not rotate VAPID keys on each deployment: existing subscriptions depend on them.

2. Install the secrets and deploy the managed worker using your existing Supabase CLI login/project:

   ```sh
   supabase secrets set --env-file /private/tmp/elsewhere-reminder-secrets.env --project-ref YOUR_PROJECT_REF
   supabase functions deploy checklist-reminders --project-ref YOUR_PROJECT_REF
   ```

   The function uses the project's existing service credential only in provider settings. It validates a separate cron secret before any database or push request. It never accepts browser-supplied recipients or messages.

3. Enable **pg_cron** and **pg_net** in the Supabase Dashboard. Use Supabase Vault to save two owner-only secrets: `elsewhere_checklist_url` (the HTTPS function URL) and `elsewhere_checklist_cron_secret` (the generated `CHECKLIST_CRON_SECRET`, the same one installed above). Enter these directly in the provider dashboard; don't paste them into AI chat or browser configuration. Supabase documents [scheduled functions and Vault](https://supabase.com/docs/guides/functions/schedule-functions).

4. Run this once in the Supabase SQL Editor. It makes at most one worker request per minute, and only when an enabled device has a due reminder that can be sent or retried:

   ```sql
   select cron.schedule('elsewhere-checklist-reminders', '* * * * *', $job$
     select net.http_post(
       url := (select decrypted_secret from vault.decrypted_secrets where name='elsewhere_checklist_url'),
       headers := jsonb_build_object('Content-Type','application/json','Authorization',
         'Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='elsewhere_checklist_cron_secret')),
       body := '{}'::jsonb, timeout_milliseconds := 55000
     ) where exists (
       select 1 from public.checklist_items c
       join public.trips trip on trip.id=c.trip_id and trip.deleted_at is null and not trip.archived
       join elsewhere_private.checklist_push_trips t on t.trip_id=c.trip_id and c.remind_at>=t.enabled_at
       join elsewhere_private.checklist_push_devices d on d.id=t.device_id
       join public.participants p on p.trip_id=c.trip_id and p.user_id=d.user_id and p.active
       left join elsewhere_private.checklist_deliveries j on j.item_id=c.id and j.revision=c.reminder_revision and j.device_id=d.id
       where not c.deleted and not c.completed and c.remind_at<=now() and c.remind_at>now()-interval '24 hours'
         and (j.id is null or (j.delivered_at is null and j.attempts<5 and j.retry_at<=now()))
     );
   $job$);
   ```

   To pause delivery: `select cron.unschedule('elsewhere-checklist-reminders');`. Re-enable by scheduling the job again; don't create duplicate jobs. The job claims up to 100 deliveries per run, retries transient failures at five-minute intervals up to five attempts, and removes expired subscriptions. The database checks current membership, task completion, deletion, archive status and reminder revision before claiming work. Already dispatched notifications cannot be recalled.

5. Deploy Firebase Hosting with the public key configured. On a real signed-in trip, choose **Checklist → Enable reminders** and allow notifications. Opt-in is per device and trip. Test a future reminder, then completion/cancellation. Also test a second account and confirm a non-member cannot read tasks or register that trip's reminders. Signing out unsubscribes this device.

## What people should expect

Reordering tasks does not change their reminder times. Scheduling a reminder doesn't itself grant browser notification permission. Each person enables the trips they want on each device; other participants' subscriptions and keys never appear in trip data, AI responses or public tables.

Notifications use the site's service worker and can arrive when the site is closed, subject to browser/OS support, connectivity, notification settings and service availability. The one-minute scheduler is approximate, not an exact alarm or guaranteed delivery. On iPhone/iPad, use the installed Home Screen web app where push is supported. Some desktop browsers require their background push setting to be enabled. An open trip also shows a small in-app notice for due reminders. Without owner push setup, task/reminder data still saves and the UI explains that scheduled notifications aren't enabled yet.

The original files, PDF previews, Google Drive authorization and expense sync do not use this worker. Private VAPID keys, cron credentials and browser subscription keys stay off the website and out of MCP.
