-- After 052_elsewhere_usage.sql. Database-only retention; no mail or network call.
select cron.schedule('elsewhere-usage-cleanup','15 20 * * *','select elsewhere_usage_private.cleanup();');
