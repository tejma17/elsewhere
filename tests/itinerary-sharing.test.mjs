import {supabasePlatformSql,applyTestMigration} from './fixtures/supabase-platform.mjs';
import test from "node:test";
import assert from "node:assert/strict";
import { readFile,readdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { itineraryOnly,readerPage } from "../public/js/itinerary-reader.js";
import { sharedItineraryPath,sharedItineraryIdentifier } from "../public/js/itinerary-links.js";
const {PGlite}=await import(pathToFileURL(process.env.PGLITE_MODULE));
const db=new PGlite(), A="11111111-1111-4111-8111-111111111111",B="22222222-2222-4222-8222-222222222222",C="33333333-3333-4333-8333-333333333333";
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
for(const name of(await readdir(new URL("../supabase/migrations/",import.meta.url))).filter(name=>name.endsWith(".sql")).sort())await applyTestMigration(db,new URL(`../supabase/migrations/${name}`,import.meta.url));
for(const id of[A,B,C])await db.query("insert into auth.users(id) values($1)",[id]);
async function as(user=null){await db.exec("reset role");await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user||""]);await db.exec(user?"set role authenticated":"set role anon");}
async function rpc(name,args={}){const keys=Object.keys(args);return(await db.query(`select public.ew_${name}(${keys.map((key,index)=>`${key}=>$${index+1}`).join(",")}) as value`,Object.values(args))).rows[0].value;}
let trip,link,friendly,full,publicView,hotelId,legId,hotelFile,ticketFile;
test("share links expose only itinerary data; guest approval never grants workspace access",async()=>{
  await as(A);
  trip=await rpc("create_trip",{p_data:{name:"Coastal journey",destinations:"Kyoto",start_date:"2030-01-01",end_date:"2030-01-03",currency:"INR",timezone:"Asia/Tokyo",maps_enabled:true}});
  assert.equal((await rpc("itinerary_share",{p_trip:trip})).enabled,false);
  for(const [title,cat,lat,lng]of[["Riverside hotel","stays",35,135],["Temple <script>alert(1)</script>","attractions",35.03,135.04],["PRIVATE-UNUSED-PLACE","other",36,136]]){
    const place=await rpc("save_place",{p_trip:trip,p_data:{title,category:cat,lat,lng,notes:"Bring comfortable shoes",tags:["Early start"]}});
    if(!title.startsWith("PRIVATE"))await rpc("save_entry",{p_trip:trip,p_data:{place_id:place,date:"2030-01-01",time:"09:00",arrival_date:cat==="stays"?"2030-01-03":null,notes:"Meet in the morning",position:cat==="stays"?0:1}});
  }
  full=await rpc("snapshot",{p_trip:trip});
  await rpc("save_transport",{p_trip:trip,p_data:{from_entry_id:full.entries[0].id,to_entry_id:full.entries[1].id,mode:"train",service:"Local train",departure_date:"2030-01-01",arrival_date:"2030-01-01",departure_time:"09:30",arrival_time:"10:00",notes:"Platform to be confirmed"}});
  full=await rpc("snapshot",{p_trip:trip});
  hotelId=full.places.find(place=>place.category==="stays").id;legId=full.transports[0].id;
  const templeId=full.places.find(place=>place.category==="attractions").id;
  const files=[];
  for(const [name,place,privateFile,status,removed] of [
    ["SECRET-hotel.pdf",hotelId,false,"ready",false],
    ["SECRET-ticket.pdf",null,false,"ready",false],
    ["SECRET-private.pdf",templeId,true,"ready",false],
    ["SECRET-unfinished.pdf",templeId,false,"pending",false],
    ["SECRET-removed.pdf",templeId,false,"ready",true],
    ["SECRET-unused.pdf",full.places.find(place=>place.title.startsWith("PRIVATE")).id,false,"ready",false],
  ]){
    const file=await rpc("register_document",{p_trip:trip,p_data:{filename:name,mime:"application/pdf",byte_size:100,kind:"bookings",place_id:place,private:privateFile}});
    files.push({...file,status,removed});
  }
  [hotelFile,ticketFile]=files;
  await db.exec("reset role");
  for(const file of files){
    if(file.removed)await db.query("insert into public.document_links(trip_id,document_id,place_id) values($1,$2,$3)",[trip,file.id,templeId]);
    await db.query("update public.documents set status=$2,removed_from_trip=$3,place_id=case when $3 then null else place_id end where id=$1",[file.id,file.status,file.removed]);
  }
  await db.query("insert into public.document_links(trip_id,document_id,transport_id) values($1,$2,$3)",[trip,ticketFile.id,legId]);
  await db.query("update public.trips set approval_required=false,planning_brief=$2,destination_profile=$3 where id=$1",[trip,{summary:"PRIVATE-PLANNING-BRIEF"},{theme:"heritage",label:"PRIVATE-PROFILE-LABEL"}]);
  const share=await rpc("itinerary_share",{p_trip:trip,p_enabled:true});link=share.token;friendly=share.slug;
  assert.match(link,/^[a-f0-9]{64}$/);
  assert.match(friendly,/^kyoto-[A-Za-z0-9_-]{16}$/);
  await as();
  publicView=await rpc("shared_itinerary",{p_token:link});
  assert.deepEqual(await rpc("shared_itinerary",{p_token:friendly}),publicView);
  assert.equal(publicView.share_slug,friendly);
  assert.equal(publicView.trip.appearance_theme,"heritage");assert(!('destination_profile' in publicView.trip));
  assert.equal(publicView.access,"visitor");assert.equal(publicView.places.length,2);assert.equal(publicView.transports.length,1);
  assert.deepEqual(publicView.booking_targets,[{kind:"place",id:hotelId},{kind:"transport",id:legId}]);
  assert(!JSON.stringify(publicView).includes("SECRET-"));
  assert(!JSON.stringify(publicView).includes(hotelFile.id));
  for(const key of["expenses","settlements","documents","participants","requests","invite","history","document_links","guests"])assert(!(key in publicView));
  assert(!JSON.stringify(publicView).includes("PRIVATE-"));
  await assert.rejects(()=>rpc("snapshot",{p_trip:trip}));
  await assert.rejects(()=>db.query("select * from public.documents"));
  await assert.rejects(()=>rpc("shared_booking_documents",{p_token:friendly,p_kind:"place",p_id:hotelId}));
  await assert.rejects(()=>rpc("itinerary_share",{p_trip:trip,p_enabled:false}));
  const credential="a".repeat(64),other="b".repeat(64);
  const join=await rpc("request_shared_join",{p_token:link,p_guest_token:credential,p_name:"Sam Guest"});
  assert.equal(join.status,"pending");assert.equal((await rpc("request_shared_join",{p_token:link,p_guest_token:credential,p_name:"Duplicate"})).status,"pending");
  assert.equal((await rpc("shared_itinerary",{p_token:link,p_guest_token:other})).guest_name,null);
  await as(A);const guests=await rpc("trip_guests",{p_trip:trip});assert.equal(guests.length,1);
  await rpc("review_guest",{p_trip:trip,p_request:guests[0].id,p_approve:true});
  await as();const approved=await rpc("shared_itinerary",{p_token:link,p_guest_token:credential});assert.equal(approved.access,"approved");assert.equal(approved.guest_name,"Sam Guest");
  await assert.rejects(()=>rpc("shared_booking_documents",{p_token:friendly,p_kind:"transport",p_id:legId}));
  await assert.rejects(()=>rpc("snapshot",{p_trip:trip}));
  await assert.rejects(()=>rpc("save_entry",{p_trip:trip,p_data:{}}));
  await assert.rejects(()=>rpc("register_document",{p_trip:trip,p_data:{}}));
  await assert.rejects(()=>rpc("save_expense",{p_trip:trip,p_data:{}}));
  await as(B);await assert.rejects(()=>rpc("snapshot",{p_trip:trip}));
  await assert.rejects(()=>rpc("shared_booking_documents",{p_token:friendly,p_kind:"place",p_id:hotelId}));
  assert.equal((await rpc("request_shared_join",{p_token:link,p_guest_token:credential})).status,"pending");
  await assert.rejects(()=>rpc("shared_booking_documents",{p_token:friendly,p_kind:"transport",p_id:legId}));
  assert.deepEqual((await db.query("select id from public.documents where trip_id=$1",[trip])).rows,[]);
  await assert.rejects(()=>rpc("snapshot",{p_trip:trip})); // Guest approval and instant-code setting cannot bypass participant approval.
  await as(A);const request=(await rpc("snapshot",{p_trip:trip})).requests[0];
  await rpc("review_join",{p_trip:trip,p_request:request.id,p_approve:true});
  assert.equal((await rpc("trip_guests",{p_trip:trip})).length,0);
  await as(B);assert.equal((await rpc("shared_itinerary",{p_token:link})).access,"member");
  const hotelBookings=await rpc("shared_booking_documents",{p_token:friendly,p_kind:"place",p_id:hotelId});
  assert.deepEqual(hotelBookings.map(file=>file.id),[hotelFile.id]);
  assert.equal(hotelBookings[0].filename,"SECRET-hotel.pdf");
  assert.deepEqual(Object.keys(hotelBookings[0]).sort(),["backend","filename","id","mime","path"]);
  assert.deepEqual((await rpc("shared_booking_documents",{p_token:friendly,p_kind:"transport",p_id:legId})).map(file=>file.id),[ticketFile.id]);
  await assert.rejects(()=>rpc("shared_booking_documents",{p_token:friendly,p_kind:"place",p_id:templeId}));
  await assert.rejects(()=>rpc("shared_booking_documents",{p_token:friendly,p_kind:"place",p_id:legId}));
  await as(A);await db.exec("reset role");
  await db.query("update public.participants set active=false where trip_id=$1 and user_id=$2",[trip,B]);
  await as(B);await assert.rejects(()=>rpc("shared_booking_documents",{p_token:friendly,p_kind:"place",p_id:hotelId}));
  await db.exec("reset role");await db.query("update public.participants set active=true where trip_id=$1 and user_id=$2",[trip,B]);
  await as(B);
  full=await rpc("snapshot",{p_trip:trip});assert.equal(full.trip.id,trip);
});
test("read-only links require approval but contributor codes join immediately regardless of legacy setting",async()=>{
  await as(A);await db.exec("reset role");await db.query("update public.trips set approval_required=true where id=$1",[trip]);
  await as(C);assert.equal((await rpc("request_shared_join",{p_token:friendly})).status,"pending");await assert.rejects(()=>rpc("snapshot",{p_trip:trip}));
  await as(A);const code=(await rpc("snapshot",{p_trip:trip})).invite.code;
  await as(C);assert.equal((await rpc("join_trip",{p_code:code})).status,"joined");assert.equal((await rpc("snapshot",{p_trip:trip})).participants.length,3);
  await assert.rejects(()=>db.query("select elsewhere_private.ew_shared_itinerary($1,null)",[link]),/permission/);
});
test("replacing, disabling and archiving revoke public links without granting access by trip ID",async()=>{
  await as(A);const replacement=await rpc("itinerary_share",{p_trip:trip,p_rotate:true});
  await as();await assert.rejects(()=>rpc("shared_itinerary",{p_token:link}),/unavailable/);await assert.rejects(()=>rpc("request_shared_join",{p_token:link,p_guest_token:"c".repeat(64),p_name:"Guest"}),/unavailable/);
  await assert.rejects(()=>rpc("shared_itinerary",{p_token:friendly}),/unavailable/);assert.notEqual(replacement.slug,friendly);
  await assert.rejects(()=>rpc("shared_itinerary",{p_token:trip}),/unavailable/);
  assert.equal((await rpc("shared_itinerary",{p_token:replacement.token})).trip.name,"Coastal journey");
  await as(A);await rpc("itinerary_share",{p_trip:trip,p_enabled:false});
  await as();await assert.rejects(()=>rpc("shared_itinerary",{p_token:replacement.token}),/unavailable/);
  await as(A);await rpc("itinerary_share",{p_trip:trip,p_enabled:true});
  await db.exec("reset role");await db.query("update public.trips set archived=true where id=$1",[trip]);
  await as();await assert.rejects(()=>rpc("shared_itinerary",{p_token:replacement.token}),/unavailable/);
});
test("shared links have short destination paths, preserve legacy identifiers and reject unrelated URLs",()=>{
  const path=sharedItineraryPath({slug:friendly});assert.equal(path,`/s/${friendly}`);assert(!path.includes('.html'));assert(path.length<45);
  assert.equal(sharedItineraryIdentifier({pathname:path,hash:"#reader-day-2030-01-01"}),friendly);
  assert.equal(sharedItineraryIdentifier({pathname:'/itinerary.html',hash:`#${link}`}),link);
  assert.equal(sharedItineraryPath({token:link}),`/itinerary#${link}`);
  assert.equal(sharedItineraryIdentifier({pathname:'/s/guessable',hash:''}),null);
});
test("reader and PDF model contain only the plan, with escaped notes, stays, transport and no edit controls",async()=>{
  const sensitive={...full,documents:[{filename:"PRIVATE-DOCUMENT"}],expenses:[{title:"PRIVATE-EXPENSE"}],participants:[{display_name:"PRIVATE-PERSON"}],trip:{...full.trip,banner:{kind:"upload",document_id:"PRIVATE-COVER"}}};
  const data=itineraryOnly(sensitive),html=readerPage(data),print=readerPage(data,{print:true});
  assert(!JSON.stringify(data).includes("PRIVATE"));assert(!html.includes("<script>alert"));assert(html.includes("&lt;script&gt;"));
  assert(html.includes("Riverside hotel"));assert(html.includes("Check-in"));assert(html.includes("Check-out"));assert(html.includes("Local train"));assert(html.includes("reader-map"));
  assert(html.includes("Request to join"));assert(html.includes("Export PDF"));assert(!html.includes('data-action='));
  for(const word of["PRIVATE","Add stop","Edit trip","Documents","Expenses"])assert(!html.includes(word),word);
  assert(!print.includes('id="request-join"'));
  const withBookings={...publicView,booking_targets:[...publicView.booking_targets,{kind:"place",id:"not-in-plan"},{kind:"file",id:hotelFile.id}]};
  const shared=readerPage(withBookings),pdf=readerPage(withBookings,{print:true});
  assert(shared.includes(`data-reader-booking-id="${hotelId}"`));
  assert(shared.includes(`data-reader-booking-id="${legId}"`));
  assert(!shared.includes('data-reader-booking-id="not-in-plan"'));
  assert(!shared.includes("SECRET-"));assert(!shared.includes(hotelFile.id));
  assert(!pdf.includes("data-reader-booking"));
  assert(!('booking_targets' in itineraryOnly(withBookings)));
  await db.close();
});
