-- Owner-only. Run ONLY after applying migrations 046 + 047 and setting BREVO_API_KEY
-- and ACTIVITY_EMAIL_FROM in managed-function secrets. Stay on Brevo's free plan.
-- The default is off; no historical notifications are backfilled into email.
-- New-account and sign-in emails are required; trip emails remain opt-in.
update elsewhere_private.activity_email_config set enabled=true,daily_cap=270 where singleton;
-- To stop all queued and future email dispatch immediately:
-- update elsewhere_private.activity_email_config set enabled=false where singleton;
