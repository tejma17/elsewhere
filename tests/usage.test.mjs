import {supabasePlatformSql,applyTestMigration} from './fixtures/supabase-platform.mjs';
// One focused pass: real PostgreSQL permissions/events plus bounded push retries.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {webcrypto} from 'node:crypto';
globalThis.crypto??=webcrypto;
const {PGlite}=await import(process.env.PGLITE_MODULE);
const db=new PGlite();
await db.exec(`create role anon;create role authenticated;create role service_role;
create schema auth;create table auth.users(id uuid primary key,raw_user_meta_data jsonb not null default '{}',email text,email_confirmed_at timestamptz,created_at timestamptz default now(),last_sign_in_at timestamptz,raw_app_meta_data jsonb default '{"providers":["google"]}');
create table auth.sessions(id uuid primary key default gen_random_uuid(),user_id uuid references auth.users(id),created_at timestamptz default now(),updated_at timestamptz default now(),user_agent text,ip inet);
create table auth.oauth_clients(id uuid primary key,client_name text,deleted_at timestamptz);
create table auth.oauth_consents(user_id uuid references auth.users(id),client_id uuid references auth.oauth_clients(id),granted_at timestamptz default now(),revoked_at timestamptz,primary key(user_id,client_id));
create table auth.oauth_authorizations(authorization_id text primary key,user_id uuid,client_id uuid,status text);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
grant usage on schema auth to authenticated;grant execute on function auth.uid(),auth.jwt() to authenticated;
create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,metadata jsonb);
alter table storage.objects enable row level security;grant usage on schema storage to authenticated;grant select,insert,delete on storage.objects to authenticated;`);
await db.exec(supabasePlatformSql);
for(const name of (await readdir(new URL('../supabase/migrations/',import.meta.url))).filter(x=>x.endsWith('.sql')&&!['042_sharepenny_usage_metrics.sql','048_sharepenny_account_usage.sql','049_sharepenny_device_event_times.sql','056_sharepenny_feedback.sql'].includes(x)).sort()){try{await applyTestMigration(db,new URL(`../supabase/migrations/${name}`,import.meta.url));}catch(error){console.error(name,error.message);process.exit(1);}}
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222',C='33333333-3333-4333-8333-333333333333';
for(const [id,name] of [[A,'Alex'],[B,'Jamie'],[C,'Noor']])await db.query("insert into auth.users(id,raw_user_meta_data,email,email_confirmed_at) values($1,$2,$3,now())",[id,{full_name:name},name.toLowerCase()+'@example.test']);
async function as(id){await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",[id,JSON.stringify({sub:id})]);await db.exec('set role authenticated');}
async function rpc(name,args={}){const keys=Object.keys(args);return (await db.query(`select public.ew_${name}(${keys.map((key,i)=>`${key}=>$${i+1}`).join(',')}) value`,Object.values(args))).rows[0].value;}
async function sql(text,args=[]){await db.exec('reset role');return (await db.query(text,args)).rows;}
await sql('update elsewhere_usage_private.settings set owner_id=$1',[A]);
test('owner reports reject outsiders and MCP grants, and private usage tables stay private',async()=>{
 await as(B);assert.equal(await rpc('usage_owner'),false);await assert.rejects(rpc('usage_report'),/Only the site owner/);await assert.rejects(rpc('usage_accounts'),/Only the site owner/);await assert.rejects(rpc('usage_account',{p_user:A}),/Only the site owner/);
 await assert.rejects(db.query('select * from elsewhere_usage_private.daily'),/permission denied/);
 await as(A);assert.equal(await rpc('usage_owner'),true);
 await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:A,client_id:crypto.randomUUID()})]);
 assert.equal(await rpc('usage_owner'),false);await assert.rejects(rpc('usage_report'),/Only the site owner/);
 await as(A);const report=await rpc('usage_report');assert.equal(report.totals.accounts,3);assert.equal(report.activity.length,30);assert(report.started_at);
 await db.exec('set role anon');await assert.rejects(db.query('select public.ew_usage_report()'),/permission denied/);
});
test('current totals count unique trips/documents and configuration without exposing contents',async()=>{
 await as(A);const trip=await rpc('create_trip',{p_data:{name:'Do not show trip names in analytics',destinations:'Pune',start_date:'2031-01-01',end_date:'2031-01-02',currency:'INR',timezone:'Asia/Kolkata'}});
 await sql('insert into public.participants(trip_id,user_id) values($1,$2)',[trip,B]);
 await sql("insert into public.documents(trip_id,uploader_id,filename,mime,byte_size,path,kind,private,status) values($1,$2,'Do not expose this.pdf','application/pdf',100,$4,'tickets',false,'ready'),($1,$3,'Private ID.pdf','application/pdf',200,$5,'ids',true,'ready')",[trip,A,B,crypto.randomUUID(),crypto.randomUUID()]);
 await as(B);await rpc('activity_email_preferences',{p_enabled:false});
 await sql('update elsewhere_private.activity_email_config set enabled=true');await as(B);await rpc('activity_email_preferences',{p_enabled:true,p_categories:['account']});
 const app=crypto.randomUUID();await sql("insert into auth.oauth_clients(id,client_name) values($1,'Google')",[app]);await sql('insert into auth.oauth_consents(user_id,client_id) values($1,$2)',[B,app]);
 await sql("insert into elsewhere_private.sharepenny_accounts(user_id,firebase_uid,display_name,email,token_cipher) values($1,'synthetic','Jamie','jamie@example.test','synthetic-cipher')",[B]);
 await as(A);const report=await rpc('usage_report');assert.equal(report.totals.trips,1);assert.equal(report.totals.documents,2);assert.equal(report.totals.document_bytes,300);assert.equal(report.totals.ai_users,1);assert.equal(report.totals.optional_email_users,1);
 const all=await rpc('usage_accounts');assert.equal(all.total,3);const b=all.items.find(row=>row.id===B);assert.equal(b.trips,1);assert.equal(b.documents,1);assert.equal(b.sharepenny,true);assert.deepEqual(b.ai,['Gemini']);assert.equal(b.details_enabled,false);
 assert(!JSON.stringify(report).includes('Private ID'));assert(!JSON.stringify(report).includes('Do not show trip'));assert(!JSON.stringify(all).includes('synthetic-cipher'));
 assert.equal((await rpc('usage_accounts',{p_filter:'sharepenny'})).total,1);assert.equal((await rpc('usage_accounts',{p_search:'jamie'})).total,1);
 const features=Object.fromEntries(report.features.map(row=>[row.feature,row]));assert(features.trip_created.users>0,'Completed database saves produce counts');
});
test('activity is deduplicated, source-verified and named only after opt-in; opt-out removes it',async()=>{
 const id=crypto.randomUUID(),batch=[{id,feature:'itinerary_view',at:new Date().toISOString()}];
 await as(B);await rpc('usage_record',{p_events:batch,p_form:'mobile'});await rpc('usage_record',{p_events:batch,p_form:'mobile'});
 await as(A);let detail=await rpc('usage_account',{p_user:B});assert.deepEqual(detail.activity,[],'No retrospectively named anonymous history');
 await as(B);await rpc('usage_preferences',{p_details:true});await rpc('usage_record',{p_events:[{id:crypto.randomUUID(),feature:'map_view',at:new Date(Date.now()-10000).toISOString()}]});
 await rpc('usage_record',{p_events:[{id:crypto.randomUUID(),feature:'expenses_view',at:new Date(Date.now()+10).toISOString()}]});
 await assert.rejects(rpc('usage_record',{p_events:batch,p_form:'mcp'}),/supported activity/);
 await assert.rejects(rpc('usage_mcp',{p_feature:'mcp_read'}),/connected AI/);
 await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:B,client_id:crypto.randomUUID()})]);
 await rpc('usage_mcp',{p_feature:'mcp_read'});await assert.rejects(rpc('usage_preferences',{p_enabled:false}),/website/);
 await as(A);detail=await rpc('usage_account',{p_user:B});assert(detail.activity.some(row=>row.feature==='expenses_view'));assert(!detail.activity.some(row=>row.feature==='map_view'),'Pre-consent events remain anonymous');assert(detail.activity.some(row=>row.source==='mcp'));
 let report=await rpc('usage_report');assert.equal(report.sources.both,1);assert.equal(report.features.find(row=>row.feature==='itinerary_view').events,1);
 await as(B);await rpc('usage_preferences',{p_enabled:false});await rpc('usage_record',{p_events:[{id:crypto.randomUUID(),feature:'places_view',at:new Date().toISOString()}]});
 await as(A);detail=await rpc('usage_account',{p_user:B});assert.deepEqual(detail.activity,[]);assert.equal(detail.account.usage_enabled,false);report=await rpc('usage_report');assert.equal(report.features.find(row=>row.feature==='places_view').events,0);assert.equal(report.sources.both,0);
});
test('daily, weekly and monthly activity use distinct accounts and IST boundaries',async()=>{
 await sql("insert into elsewhere_usage_private.daily(day,actor,source,feature,form) values((now() at time zone 'Asia/Kolkata')::date-6,elsewhere_usage_private.actor($1),'website','active','desktop'),((now() at time zone 'Asia/Kolkata')::date-29,elsewhere_usage_private.actor($1),'website','active','desktop'),((now() at time zone 'Asia/Kolkata')::date-30,elsewhere_usage_private.actor($2),'website','active','desktop') on conflict do nothing",[C,A]);
 await as(A);const report=await rpc('usage_report',{p_days:90});assert.equal(report.active.dau,1);assert.equal(report.active.wau,2);assert.equal(report.active.mau,2);assert.equal(report.active.previous_mau,1);assert.equal(report.activity.length,90);
 assert(report.activity.slice(0,-1).some(row=>row.measured===false),'Unobserved history is not presented as measured zero activity');
});
