import {supabasePlatformSql,applyTestMigration} from './fixtures/supabase-platform.mjs';
import test from "node:test";
import assert from "node:assert/strict";
import { readFile,readdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { DemoStore } from "../public/js/store.js";
import { replacementGuard,hasItinerary } from "../public/js/plan-replacement.js";
const details={name:"Import check",destinations:"Kyoto",start_date:"2030-01-01",end_date:"2030-01-03",timezone:"Asia/Tokyo",currency:"INR",maps_enabled:false,tags:[]};
const rows=[{client_id:"new",title:"New visit",date:"2030-01-02",category:"attractions",tags:[],lat:35,lng:135}];

test("local replacement rolls back failures, checks the reviewed state and removes old visits",async()=>{
  const store=new DemoStore(),id=await store.createTrip(details);
  const place=await store.savePlace(id,{title:"Old visit",category:"attractions",tags:[]});
  await store.saveEntry(id,{place_id:place,date:details.start_date,notes:"Keep until confirmed"});
  const before=await store.snapshot(id),guard=replacementGuard(before);
  assert(hasItinerary(before));
  await assert.rejects(()=>store.commitPlan(id,rows,[{from:"new",to:"missing",mode:"bus"}],null,[],guard));
  assert.deepEqual(await store.snapshot(id),before);
  await store.commitPlan(id,rows,[],null,[],guard);
  const after=await store.snapshot(id);
  assert.equal(after.trip.maps_enabled,true);
  assert.equal(after.entries.filter(row=>!row.deleted).length,1);
  assert.equal(after.places.find(row=>row.id===place).deleted,false);
  assert.equal(after.places.find(row=>row.title==="New visit").lat,35);
  await assert.rejects(()=>store.commitPlan(id,rows,[],null,[],guard),/changed while you were reviewing/);
});

test("new local trips default maps on while explicit choices remain available",async()=>{
  const store=new DemoStore(),{maps_enabled,...data}=details;
  assert.equal((await store.snapshot(await store.createTrip(data))).trip.maps_enabled,true);
  assert.equal((await store.snapshot(await store.createTrip(details))).trip.maps_enabled,false);
});

test("database replacement is atomic, member-only, revision-checked and preserves other trip data",async()=>{
  const {PGlite}=await import(pathToFileURL(process.env.PGLITE_MODULE));
  const db=new PGlite(),A="11111111-1111-4111-8111-111111111111",B="22222222-2222-4222-8222-222222222222";
  try{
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
    for(const name of(await readdir(new URL("../supabase/migrations/",import.meta.url))).filter(name=>name.endsWith(".sql")).sort()){
      let legacy;
      if(name==="030_maps_enabled_by_default.sql"){
        await db.query("insert into auth.users(id) values($1)",[A]);
        await db.query("select set_config('request.jwt.claim.sub',$1,false)",[A]);
        legacy=(await db.query("select public.ew_create_trip($1) as id",[details])).rows[0].id;
      }
      await applyTestMigration(db,new URL(`../supabase/migrations/${name}`,import.meta.url));
      if(legacy)assert.equal((await db.query("select maps_enabled from public.trips where id=$1",[legacy])).rows[0].maps_enabled,true);
    }
    for(const id of[A,B])await db.query("insert into auth.users(id) values($1) on conflict do nothing",[id]);
    const as=async id=>{await db.exec("reset role");await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id||""]);await db.exec(id?"set role authenticated":"set role anon");};
    const rpc=async(name,args={})=>(await db.query(`select public.ew_${name}(${Object.keys(args).map((key,index)=>`${key}=>$${index+1}`).join(",")}) as value`,Object.values(args))).rows[0].value;
    await as(A);
    const {maps_enabled,...defaultDetails}=details;
    const defaultId=await rpc("save_trip_design",{p_data:defaultDetails});
    assert.equal((await rpc("snapshot",{p_trip:defaultId})).trip.maps_enabled,true);
    const id=await rpc("create_trip",{p_data:details});
    const place=await rpc("save_place",{p_trip:id,p_data:{title:"Old visit",category:"attractions",tags:[]}});
    const old=await rpc("save_entry",{p_trip:id,p_data:{place_id:place,date:details.start_date,visited:true}});
    await rpc("save_entry",{p_trip:id,p_data:{place_id:place,date:null}});
    const source=await rpc("register_document",{p_trip:id,p_data:{filename:"Booking.pdf",mime:"application/pdf",byte_size:100,kind:"bookings",place_id:place}});
    await rpc("save_checklist",{p_trip:id,p_data:{title:"Keep this task",priority:"normal",timezone:details.timezone}});
    const initial=await rpc("snapshot",{p_trip:id});
    assert.equal(initial.trip.maps_enabled,false);
    const args=s=>({p_trip:id,p_rows:rows,p_version:s.trip.version,p_content_version:s.trip.content_version});
    await as(B);await assert.rejects(()=>rpc("commit_plan_replacement",args(initial)));
    await as();await assert.rejects(()=>rpc("commit_plan_replacement",args(initial)));
    await as(A);
    await assert.rejects(()=>rpc("commit_plan_replacement",{...args(initial),p_rows:[{...rows[0],lat:91}]}));
    assert.deepEqual(await rpc("snapshot",{p_trip:id}),initial);
    await rpc("save_entry",{p_trip:id,p_id:old,p_version:initial.entries.find(row=>row.id===old).version,p_data:{...initial.entries.find(row=>row.id===old),notes:"New collaborator note"}});
    await assert.rejects(()=>rpc("commit_plan_replacement",args(initial)),/changed while you were reviewing/);
    const latest=await rpc("snapshot",{p_trip:id});
    await rpc("commit_plan_replacement",{...args(latest),p_rows:[{...rows[0],date:"2030-02-01",entry_id:old,entry_version:1}],p_dates:{start_date:"2030-02-01",end_date:"2030-02-03",version:latest.trip.version},p_checklist:[{title:"New task",priority:"normal",timezone:details.timezone}]});
    const after=await rpc("snapshot",{p_trip:id});
    assert.equal(after.trip.maps_enabled,true);
    assert.equal(after.places.find(row=>row.title==="New visit").lat,35);
    assert.equal(after.entries.filter(row=>!row.deleted).length,1);
    assert(after.entries.filter(row=>row.place_id===place).every(row=>row.deleted));
    assert.equal(after.trip.start_date,"2030-02-01");
    assert.equal(after.places.find(row=>row.id===place).deleted,false);
    assert(after.documents.some(row=>row.id===source.id&&!row.removed_from_trip));
    assert.deepEqual(after.checklist.map(row=>row.title).sort(),["Keep this task","New task"]);
    assert(after.history.some(row=>row.entity==="trip_reset"));
  }finally{await db.close();}
});


test("local AI plan and theme save together and roll back together",async()=>{
  const store=new DemoStore(),id=await store.createTrip(details),before=await store.snapshot(id);
  const appearance={theme:"heritage",version:before.trip.version};
  await assert.rejects(()=>store.commitPlan(id,rows,[{from:"new",to:"missing",mode:"bus"}],null,[],null,appearance));
  assert.deepEqual(await store.snapshot(id),before);
  await store.commitPlan(id,rows,[],null,[],null,appearance);
  const after=await store.snapshot(id);
  assert.equal(after.trip.destination_profile.theme,"heritage");
  assert.equal(after.entries.length,1);
  await assert.rejects(()=>store.commitPlan(id,rows,[],null,[],null,appearance),/changed/);
});
