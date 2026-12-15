import {readFile,readdir} from 'node:fs/promises';
import {supabasePlatformSql} from './supabase-platform.mjs';
export async function activityDb(){
 const {PGlite}=await import(process.env.PGLITE_MODULE);
 const db=new PGlite();
 await db.exec(`create role anon;create role authenticated;create role service_role;
 create schema auth;create table auth.users(id uuid primary key,raw_user_meta_data jsonb not null default '{}',email text,email_confirmed_at timestamptz);
 create table auth.sessions(id uuid primary key default gen_random_uuid(),user_id uuid references auth.users(id),created_at timestamptz default now(),updated_at timestamptz default now(),user_agent text,ip inet);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
 grant usage on schema auth to authenticated;grant execute on function auth.uid(),auth.jwt() to authenticated;
 create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,metadata jsonb);
 alter table storage.objects enable row level security;grant usage on schema storage to authenticated;grant select,insert,delete on storage.objects to authenticated;`);
 await db.exec(supabasePlatformSql);
 const skip=['042_sharepenny_usage_metrics.sql','048_sharepenny_account_usage.sql','049_sharepenny_device_event_times.sql','056_sharepenny_feedback.sql'];
 for(const name of (await readdir(new URL('../../supabase/migrations/',import.meta.url))).filter(x=>x.endsWith('.sql')&&!skip.includes(x)).sort()){
  try{const source=await readFile(new URL('../../supabase/migrations/'+name,import.meta.url),'utf8');await db.exec(source.replace(/^create extension if not exists pg_(?:cron|net)[^;]*;/gm,''));}catch(error){throw new Error(name+': '+error.message);}
 }
 const sql=async(text,args=[])=>{await db.exec('reset role');return(await db.query(text,args)).rows;};
 const as=async(id,{ai=false}={})=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",[id,JSON.stringify({sub:id,...(ai?{client_id:'sample-ai'}:{})})]);await db.exec('set role authenticated');};
 const rpc=async(name,args={})=>(await db.query(`select public.ew_${name}(${Object.keys(args).map((key,i)=>`${key}=>$${i+1}`).join(',')}) value`,Object.values(args))).rows[0].value;
 return {db,sql,as,rpc};
}
