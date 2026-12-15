import {readFile} from 'node:fs/promises';
// Supabase-owned tables/functions referenced by current migrations. These
// local PGlite fixtures neither schedule jobs nor contact external services.
export const supabasePlatformSql=`
create schema if not exists cron;
create or replace function cron.schedule(text,text,text) returns bigint language sql as $$select 1::bigint$$;
create table if not exists auth.oauth_clients(id uuid primary key,client_name text,deleted_at timestamptz);
create table if not exists auth.oauth_consents(user_id uuid references auth.users(id),client_id uuid references auth.oauth_clients(id),granted_at timestamptz default now(),revoked_at timestamptz,primary key(user_id,client_id));
create table if not exists auth.oauth_authorizations(authorization_id text primary key,user_id uuid,client_id uuid,status text);
`;

// PGlite cannot install Supabase-managed worker extensions. Keep all application
// SQL intact; stub only platform services and omit separate SharePenny metrics.
const unrelated=new Set(['042_sharepenny_usage_metrics.sql','048_sharepenny_account_usage.sql','049_sharepenny_device_event_times.sql','056_sharepenny_feedback.sql']);
export async function applyTestMigration(db,url){
 if(unrelated.has(url.pathname.split('/').at(-1)))return;
 const source=await readFile(url,'utf8');
 await db.exec(source.replace(/^create extension if not exists pg_(?:cron|net)[^;]*;/gm,''));
}
