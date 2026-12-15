import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {avatar,participantAvatars} from '../public/js/views.js';
import {hydrateParticipantPhotos,clearParticipantPhotos} from '../public/js/profile-photo.js';

test('avatars prefer uploaded photos and otherwise allow Google pictures with an initials fallback',()=>{
 assert.match(avatar('Priya Singh'),/avatar-initials">PS<\/span>/);
 assert.match(avatar('Priya Singh','Priya Singh','https://lh3.googleusercontent.com/photo'),/<img src="https:\/\/lh3.googleusercontent.com\/photo"/);
 assert(!avatar('Priya Singh','Priya Singh','https://lh3.googleusercontent.com.evil.test/photo').includes('<img'));
 assert(!avatar('Priya Singh','Priya Singh','javascript:alert(1)').includes('<img'));
 const custom=avatar('Priya Singh','Priya Singh','https://lh3.googleusercontent.com/photo','owner/photo.webp');
 assert(custom.includes('data-avatar-path="owner/photo.webp"'));assert(!custom.includes('<img'));
});

test('the fifth traveller is visible and larger parties have an explicit overflow count',()=>{
 const people=['Tejas','Shubham','Deepak','Aakashdeep','Aditya'].map((display_name,i)=>({user_id:String(i),display_name,active:true}));
 const five=participantAvatars(people);
 assert.equal((five.match(/class="avatar"/g)||[]).length,5);assert.match(five,/title="Aditya"/);assert.match(five,/data-tab="people"/);
 const eight=participantAvatars([...people,...['Priya','Sam','Lee'].map(display_name=>({display_name,active:true})),{display_name:'Former member',active:false}]);
 assert.equal((eight.match(/class="avatar"/g)||[]).length,6);assert.match(eight,/>\+2<\/span>/);assert.match(eight,/View 8 travellers/);assert(!eight.includes('Former member'));
});

test('uploaded photos load once per account and late downloads cannot populate another account',async()=>{
 clearParticipantPhotos();
 let resolve,downloads=0;
 const pending=new Promise(done=>{resolve=done;});
 const store={user:{id:'owner'},client:{storage:{from:()=>({download:()=>{downloads++;return pending;}})}}};
 const node=()=>({dataset:{avatarPath:'person/photo.webp'},isConnected:true,children:[],querySelector(){return this.children[0];},ownerDocument:{createElement:()=>({})},append(image){this.children.push(image);}});
 const a=node(),b=node(),root={querySelectorAll:()=>[a,b]};
 hydrateParticipantPhotos(root,store);assert.equal(downloads,1);
 store.user={id:'another'};clearParticipantPhotos();
 resolve({data:new Blob(['image'],{type:'image/webp'}),error:null});
 await new Promise(setImmediate);assert.equal(a.children.length,0);assert.equal(b.children.length,0);
 clearParticipantPhotos();
});

test('only active co-participants can read the current uploaded photo; public visitors see no profile metadata',async()=>{
 const {PGlite}=await import(pathToFileURL(process.env.PGLITE_MODULE));
 const db=new PGlite(),A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222',C='33333333-3333-4333-8333-333333333333',T='44444444-4444-4444-8444-444444444444';
 await db.exec(`create role anon;create role authenticated;
 create schema auth;create table auth.users(id uuid primary key,raw_user_meta_data jsonb not null default '{}');
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;
 create table public.profiles(id uuid primary key,avatar_path text not null default '',display_name text);
 create table public.trips(id uuid primary key,deleted_at timestamptz);
 create table public.participants(trip_id uuid,user_id uuid,active boolean);
 create schema storage;create table storage.objects(id integer,bucket_id text,name text);
 alter table storage.objects enable row level security;
 grant usage on schema storage to authenticated,anon;grant select on storage.objects to authenticated,anon;
 create policy ew_profile_photo_read on storage.objects for select to authenticated using(bucket_id='profile-photos' and split_part(name,'/',1)=auth.uid()::text);
 create function public.ew_snapshot(p_trip uuid) returns jsonb language plpgsql security definer set search_path='' as $$
 begin
 if not exists(select 1 from public.participants p join public.trips t on t.id=p.trip_id where p.trip_id=p_trip and p.user_id=auth.uid() and p.active and t.deleted_at is null) then raise exception 'Trip unavailable' using errcode='42501';end if;
 return jsonb_build_object('participants',(select jsonb_agg(jsonb_build_object('user_id',user_id,'active',active)) from public.participants where trip_id=p_trip));end;$$;
 revoke all on function public.ew_snapshot(uuid) from public,anon;grant execute on function public.ew_snapshot(uuid) to authenticated;`);
 await db.query('insert into auth.users values($1,$2),($3,$4),($5,$6)',[A,{avatar_url:'https://evil.test/photo'},B,{avatar_url:'https://lh3.googleusercontent.com/photo',access_token:'DO-NOT-EXPOSE'},C,{}]);
 await db.query("insert into public.profiles values($1,'','A'),($2,$3,'B'),($4,'','C')",[A,B,`${B}/current.webp`,C]);
 await db.query('insert into public.trips values($1,null)',[T]);
 await db.query('insert into public.participants values($1,$2,true),($1,$3,true)',[T,A,B]);
 await db.query("insert into storage.objects values(1,'profile-photos',$1),(2,'profile-photos',$2),(3,'documents',$1)",[`${B}/current.webp`,`${B}/old.webp`]);
 await db.exec(await readFile(new URL('../supabase/migrations/031_participant_photos.sql',import.meta.url),'utf8'));
 const as=async(id)=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id||'']);await db.exec(id?'set role authenticated':'set role anon');};
 const visible=async()=> (await db.query('select id from storage.objects order by id')).rows.map(row=>row.id);
 await as(A);assert.deepEqual(await visible(),[1]);
 const result=(await db.query('select public.ew_snapshot($1) as value',[T])).rows[0].value;
 assert(!JSON.stringify(result).includes('DO-NOT-EXPOSE'));assert.equal(result.participants.find(p=>p.user_id===A).avatar_url,'');
 assert.equal(result.participants.find(p=>p.user_id===B).avatar_path,`${B}/current.webp`);
 await as(C);assert.deepEqual(await visible(),[]);await assert.rejects(()=>db.query('select public.ew_snapshot($1)',[T]),/Trip unavailable/);
 await as();assert.deepEqual(await visible(),[]);await assert.rejects(()=>db.query('select public.ew_snapshot($1)',[T]),/permission denied/);
 await db.exec('reset role');await db.query('update public.participants set active=false where user_id=$1',[B]);
 await as(A);assert.deepEqual(await visible(),[]);
 await db.close();
});
