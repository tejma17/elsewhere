// Real PostgreSQL/WASM checks. No PostgREST process or live Supabase is contacted.
// PGLITE_MODULE=/absolute/path/to/@electric-sql/pglite/dist/index.js node --test tests/rpc-conflict-migration.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

if(!process.env.PGLITE_MODULE)throw new Error('Set PGLITE_MODULE to the temporary installed PGlite module.');
const {PGlite}=await import(pathToFileURL(process.env.PGLITE_MODULE));
const migrations=new URL('../supabase/migrations/',import.meta.url),repair=await readFile(new URL('055_rpc_conflict_codes.sql',migrations),'utf8');
const assignment=/\berrcode\s*=\s*'40001'/gi;
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222',C='33333333-3333-4333-8333-333333333333';
const setup=`create role anon;create role authenticated;create role service_role;
create schema auth;create table auth.users(id uuid primary key,raw_user_meta_data jsonb not null default '{}',email text,email_confirmed_at timestamptz);
create table auth.sessions(id uuid primary key default gen_random_uuid(),user_id uuid references auth.users(id),created_at timestamptz default now(),updated_at timestamptz default now(),user_agent text,ip inet);
create table auth.oauth_clients(id uuid primary key,client_name text,deleted_at timestamptz);
create table auth.oauth_consents(user_id uuid references auth.users(id),client_id uuid references auth.oauth_clients(id),granted_at timestamptz default now(),revoked_at timestamptz,primary key(user_id,client_id));
create table auth.oauth_authorizations(authorization_id text primary key,user_id uuid,client_id uuid,status text);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
grant usage on schema auth to authenticated;grant execute on function auth.uid(),auth.jwt() to authenticated;
create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,metadata jsonb);
alter table storage.objects enable row level security;grant usage on schema storage to authenticated;grant select,insert,delete on storage.objects to authenticated;
create schema cron;create function cron.schedule(text,text,text) returns bigint language sql as $$select 1::bigint$$;`;
const catalog=async db=>(await db.query(`select p.oid::integer as oid,n.nspname||'.'||p.proname||'('||oidvectortypes(p.proargtypes)||')' as identity,
 pg_get_functiondef(p.oid) as definition,p.proowner::regrole::text as owner,p.proacl::text as acl,p.proconfig::text as config,
 p.prosecdef as definer,p.provolatile as volatility,p.proisstrict as strict,p.proleakproof as leakproof,p.proparallel as parallel,
 p.procost as cost,p.prorows as rows,p.proretset as returns_set,pg_get_function_arguments(p.oid) as arguments,pg_get_function_result(p.oid) as result,
 obj_description(p.oid,'pg_proc') as comment from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where p.prokind='f' and n.nspname in ('public','elsewhere_private','elsewhere_usage_private','sharepenny_mcp_private','sharepenny_notifications_private','sharepenny_usage_private','auth')
 order by n.nspname,p.proname,oidvectortypes(p.proargtypes)`)).rows;

test('055 repairs every current application conflict without changing function contracts, permissions or atomicity',async t=>{
 const db=new PGlite();
 try{
  await db.exec(setup);
  for(const file of (await readdir(migrations)).filter(file=>/^\d{3}.*\.sql$/.test(file)&&Number(file.slice(0,3))<=54).sort())await db.exec(await readFile(new URL(file,migrations),'utf8'));
  for(const [id,name] of [[A,'Alex'],[B,'Jamie'],[C,'Noor']])await db.query('insert into auth.users(id,raw_user_meta_data,email,email_confirmed_at) values($1,$2,$3,now())',[id,{full_name:name},name.toLowerCase()+'@example.test']);
  const as=async id=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",[id,JSON.stringify({sub:id})]);await db.exec('set role authenticated');};
  const rpc=async(name,args={})=>{const keys=Object.keys(args);return (await db.query(`select public.ew_${name}(${keys.map((key,index)=>`${key}=>$${index+1}`).join(',')}) as value`,Object.values(args))).rows[0].value;};
  const error=(code,pattern)=>value=>value.code===code&&pattern.test(value.message);
  await as(A);
  const trip=await rpc('create_trip',{p_data:{name:'Conflict regression',destinations:'Pune',start_date:'2031-01-01',end_date:'2031-01-03',timezone:'Asia/Kolkata',currency:'INR'}});
  const place=await rpc('save_place',{p_trip:trip,p_data:{title:'Temple',category:'attractions'}}),entry=await rpc('save_entry',{p_trip:trip,p_data:{place_id:place,date:'2031-01-01',notes:'Original'}});
  const first=await rpc('save_checklist',{p_trip:trip,p_data:{title:'Book train'}}),second=await rpc('save_checklist',{p_trip:trip,p_data:{title:'Pack'}});
  await assert.rejects(rpc('save_entry',{p_trip:trip,p_data:{place_id:place,date:'2031-01-01',notes:'Stale'},p_id:entry,p_version:0}),error('40001',/activity changed/));
  await assert.rejects(rpc('reorder_checklist',{p_trip:trip,p_ids:[second,first],p_versions:[1,0]}),error('40001',/checklist changed/));
  await db.exec('reset role');
  await db.exec(`comment on function public.ew_save_entry(uuid,jsonb,uuid,integer) is 'Conflict regression comment';
    create role conflict_fixture_owner;alter function public.ew_update_profile(text,integer,text) owner to conflict_fixture_owner;
    create function public.unrelated_serialization_probe() returns void language plpgsql as $$begin raise exception 'Unrelated application' using errcode='40001';end$$;
    create function auth.ew_save_entry(uuid,jsonb,uuid,integer) returns void language plpgsql as $$begin raise exception 'Auth-owned sentinel' using errcode='40001';end$$;
    create function public.ew_save_entry(text) returns void language plpgsql as $$begin raise exception 'Unreviewed overload' using errcode='40001';end$$;`);
  const before=await catalog(db),appConflicts=before.filter(row=>row.identity.startsWith('public.ew_')&&row.identity!=='public.ew_save_entry(text)'&&/\berrcode\s*=\s*'40001'/i.test(row.definition));
  assert.equal(appConflicts.length,51);assert.equal(appConflicts.reduce((sum,row)=>sum+[...row.definition.matchAll(assignment)].length,0),70);
  await db.exec(repair);
  const after=await catalog(db),indexed=new Map(after.map(row=>[row.identity,row]));
  assert.equal(after.length,before.length);
  for(const original of before){
   const updated=indexed.get(original.identity),target=appConflicts.some(row=>row.identity===original.identity);
   assert(updated,original.identity);const {definition:oldDefinition,...oldMetadata}=original,{definition:newDefinition,...newMetadata}=updated;
   assert.deepEqual(newMetadata,oldMetadata,`Function metadata changed: ${original.identity}`);
   assert.equal(newDefinition,target?oldDefinition.replace(/(\berrcode\s*=\s*)'40001'/gi,"$1'PT409'"):oldDefinition,`Unexpected SQL change: ${original.identity}`);
  }
  await t.test('the two incident RPCs now reject stale versions once with PT409 and preserve all rows',async()=>{
   await as(A);const before=await rpc('snapshot',{p_trip:trip});
   await assert.rejects(rpc('save_entry',{p_trip:trip,p_data:{place_id:place,date:'2031-01-01',notes:'Stale'},p_id:entry,p_version:0}),error('PT409',/activity changed/));
   // The first row is updated before the second version fails. PostgreSQL must
   // roll that partial reorder back together with trigger/audit side effects.
   await assert.rejects(rpc('reorder_checklist',{p_trip:trip,p_ids:[second,first],p_versions:[1,0]}),error('PT409',/checklist changed/));
   assert.deepEqual(await rpc('snapshot',{p_trip:trip}),before);
   await rpc('save_entry',{p_trip:trip,p_data:{place_id:place,date:'2031-01-01',notes:'Fresh'},p_id:entry,p_version:1});
   await rpc('save_checklist',{p_trip:trip,p_data:{title:'Book train',completed:true},p_id:first,p_version:1});
   const fresh=await rpc('snapshot',{p_trip:trip});assert.equal(fresh.entries.find(row=>row.id===entry).notes,'Fresh');assert.equal(fresh.entries.find(row=>row.id===entry).version,2);assert.equal(fresh.checklist.find(row=>row.id===first).completed,true);
   await assert.rejects(rpc('save_checklist',{p_trip:trip,p_data:{title:'Stale',completed:false},p_id:first,p_version:1}),error('PT409',/checklist item changed/));
   assert.deepEqual(await rpc('snapshot',{p_trip:trip}),fresh);
  });
  await t.test('membership, admin controls and service-only helper grants remain enforced',async()=>{
   await as(C);await assert.rejects(rpc('save_entry',{p_trip:trip,p_data:{place_id:place,date:'2031-01-01'},p_id:entry,p_version:2}),error('42501',/Trip access required/));
   await db.exec('reset role');await db.query('insert into public.participants(trip_id,user_id,role) values($1,$2,\'user\')',[trip,B]);
   await as(B);await rpc('save_entry',{p_trip:trip,p_data:{place_id:place,date:'2031-01-01',notes:'Member edit'},p_id:entry,p_version:2});
   await assert.rejects(rpc('set_deleted',{p_trip:trip,p_kind:'entries',p_id:entry,p_version:3,p_deleted:true}),error('42501',/Only trip admins/));
   await assert.rejects(db.query("select public.ew_sharepenny_service('account',$1)",[B]),error('42501',/permission denied/));
   await db.exec('reset role');const grants=(await db.query("select has_function_privilege('service_role','public.ew_sharepenny_service(text,uuid,jsonb)','EXECUTE') as service,has_function_privilege('authenticated','public.ew_sharepenny_service(text,uuid,jsonb)','EXECUTE') as member")).rows[0];assert.deepEqual(grants,{service:true,member:false});
  });
  await t.test('reapplying055 is a no-op and unrelated serialization codes stay unchanged',async()=>{
   await db.exec('reset role');const once=await catalog(db);await db.exec(repair);assert.deepEqual(await catalog(db),once);
   for(const sql of ['select public.unrelated_serialization_probe()','select auth.ew_save_entry(null,null,null,null)',"select public.ew_save_entry('sentinel')"])await assert.rejects(db.query(sql),value=>value.code==='40001');
  });
 }finally{await db.close();}
});

test('055 changes literal custom conflicts without rewriting named serialization conditions, handlers or message data',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create function public.ew_save_day(uuid,date,integer,text,text) returns void language plpgsql as $$
   begin
    if $5='serialization' then raise serialization_failure using message='Preserve PostgreSQL serialization semantics';end if;
    raise exception 'The literal40001 is only message data' USING ERRCODE = '40001';
   exception when sqlstate '40001' then raise;
   end$$;`);
  await db.exec(repair);
  await assert.rejects(db.query("select public.ew_save_day(null,null,null,null,'custom')"),value=>value.code==='PT409'&&value.message==='The literal40001 is only message data');
  await assert.rejects(db.query("select public.ew_save_day(null,null,null,null,'serialization')"),value=>value.code==='40001'&&value.message==='Preserve PostgreSQL serialization semantics');
  const definition=(await db.query("select pg_get_functiondef('public.ew_save_day(uuid,date,integer,text,text)'::regprocedure) as value")).rows[0].value;
  assert.match(definition,/raise serialization_failure/);assert.match(definition,/when sqlstate '40001'/);assert.match(definition,/ERRCODE = 'PT409'/);
 }finally{await db.close();}
});
