// Focused checks against the browser planner and an ephemeral PostgreSQL database.
// PGLITE_MODULE points to @electric-sql/pglite/dist/index.js; no app build is needed.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const source = await readFile(
  new URL("../public/js/domain.js", import.meta.url),
  "utf8",
);
const { planEntryMove, planEntryTimeEdit } = await import(
  `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`
);
const { PGlite } = await import(process.env.PGLITE_MODULE);
const db = new PGlite();
await db.exec(`create role anon;create role authenticated;create role service_role;
create schema auth;create table auth.users(id uuid primary key,raw_user_meta_data jsonb not null default '{}');
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;
create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,metadata jsonb);
alter table storage.objects enable row level security;grant usage on schema storage to authenticated;grant select,insert,delete on storage.objects to authenticated;`);
for (const name of ["001_elsewhere.sql", "017_itinerary_move_repair.sql", "017_itinerary_move_repair.sql"])
  await db.exec(
    await readFile(
      new URL(`../supabase/migrations/${name}`, import.meta.url),
      "utf8",
    ),
  );
// An older signature with different input names must be repaired too.
await db.exec(`drop function public.ew_move_entry(uuid,uuid,integer,jsonb,uuid[],integer[]);
create function public.ew_move_entry(trip uuid,item uuid,revision integer,details jsonb,ids uuid[],versions integer[])
returns void language plpgsql as $$begin return; end$$;`);
const repair = await readFile(new URL("../supabase/migrations/017_itinerary_move_repair.sql", import.meta.url), "utf8");
await db.exec(repair);
await db.exec(repair);
const user = "11111111-1111-4111-8111-111111111111",
  outsider = "22222222-2222-4222-8222-222222222222";
await db.query("insert into auth.users(id) values($1),($2)", [user, outsider]);
const as = async (id) => {
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
  await db.exec("set role authenticated");
};
const rpc = async (name, args) =>
  (
    await db.query(
      `select public.ew_${name}(${args.map((_, i) => `$${i + 1}`).join(",")}) as result`,
      args,
    )
  ).rows[0].result;
await as(user);
const trip = await rpc("create_trip", [
  {
    name: "Test itinerary",
    destinations: "Coast",
    start_date: "2026-11-01",
    end_date: "2026-11-12",
    currency: "INR",
    timezone: "Asia/Kolkata",
    tags: [],
    maps_enabled: false,
  },
]);
const place = await rpc("save_place", [
  trip,
  { title: "A place", category: "attractions", notes: "", tags: [] },
]);
const hotel = await rpc("save_place", [
  trip,
  { title: "A stay", category: "stays", notes: "", tags: [] },
]);
const a = await rpc("save_entry", [
  trip,
  {
    place_id: place,
    date: "2026-11-01",
    notes: "Keep this",
    visited: true,
    position: 1,
  },
]);
const b = await rpc("save_entry", [
  trip,
  { place_id: place, date: "2026-11-02", position: 1 },
]);
const stay = await rpc("save_entry", [
  trip,
  {
    place_id: hotel,
    date: "2026-11-01",
    time: "15:00",
    arrival_date: "2026-11-09",
    arrival_time: "11:00",
    position: 2,
  },
]);
const snap = () => rpc("snapshot", [trip]);
const save = (move) =>
  rpc("move_entry", [
    trip,
    move.entry.id,
    move.entry.version,
    move.entry,
    move.rows.map((row) => row.id),
    move.rows.map((row) => row.version),
  ]);
let snapshot = await snap();
const original = JSON.stringify(snapshot);
await save(planEntryMove(snapshot, a, "2026-11-02", b));
assert.equal(
  JSON.stringify(snapshot),
  original,
  "planning must not mutate the loaded snapshot",
);
snapshot = await snap();
assert.deepEqual(
  snapshot.entries
    .filter((row) => row.date === "2026-11-02")
    .sort((x, y) => x.position - y.position)
    .map((row) => row.id),
  [a, b],
);
assert.equal(snapshot.entries.find((row) => row.id === a).visited, true);
assert.equal(snapshot.entries.find((row) => row.id === a).notes, "Keep this");
await save(planEntryMove(snapshot, a, null));
snapshot = await snap();
assert.equal(snapshot.entries.find((row) => row.id === a).date, null);
await save(planEntryMove(snapshot, a, "2026-11-03"));
snapshot = await snap();
await save(planEntryMove(snapshot, stay, null));
snapshot = await snap();
const draft = snapshot.entries.find((row) => row.id === stay);
assert.equal(draft.arrival_date, null);
assert.equal(draft.unscheduled_schedule.arrival_date, "2026-11-09");
await save(planEntryMove(snapshot, stay, "2026-11-02"));
snapshot = await snap();
assert.equal(
  snapshot.entries.find((row) => row.id === stay).arrival_date,
  "2026-11-10",
);
assert.equal(
  snapshot.entries.find((row) => row.id === stay).arrival_time,
  "11:00:00",
);
const stale = planEntryMove(snapshot, a, "2026-11-02");
await rpc("save_entry", [
  trip,
  { ...snapshot.entries.find((row) => row.id === b), notes: "Concurrent edit" },
  b,
  snapshot.entries.find((row) => row.id === b).version,
]);
const beforeConflict = JSON.stringify(await snap());
await assert.rejects(() => save(stale), /itinerary changed/);
assert.equal(
  JSON.stringify(await snap()),
  beforeConflict,
  "failed destination ordering must roll back the whole move",
);
const timedDay="2026-11-05";
const timed=[];
for(const [index,time] of ["09:00","12:00","17:00"].entries())timed.push(await rpc("save_entry",[trip,{place_id:place,date:timedDay,time,position:index+1,notes:"Preserved visit note",visited:true}]));
snapshot=await snap();
let selected=snapshot.entries.find(row=>row.id===timed[2]);
const earlier=planEntryTimeEdit(snapshot,{...selected,time:"08:00"},selected);
await save(earlier);
snapshot=await snap();
assert.deepEqual(snapshot.entries.filter(row=>row.date===timedDay).sort((x,y)=>x.position-y.position).map(row=>row.id),[timed[2],timed[0],timed[1]]);
selected=snapshot.entries.find(row=>row.id===timed[2]);
assert.equal(selected.time,"08:00:00");assert.equal(selected.notes,"Preserved visit note");assert.equal(selected.visited,true);
const later=planEntryTimeEdit(snapshot,{...selected,time:"19:00"},selected);
const neighbour=snapshot.entries.find(row=>row.id===timed[0]);
await rpc("save_entry",[trip,{...neighbour,notes:"Concurrent neighbour edit"},neighbour.id,neighbour.version]);
const beforeTimedConflict=JSON.stringify(await snap());
await assert.rejects(()=>save(later),/itinerary changed/);
assert.equal(JSON.stringify(await snap()),beforeTimedConflict,"a time/order conflict must preserve both the old time and the complete order");
await as(outsider);
await assert.rejects(() => save(stale), /Trip access required/);
await db.close();
console.log(
  "PASS: day/Ideas moves, insertion order, empty days, preserved notes/visits, long-stay restoration, atomic conflict rollback, and member permissions.",
);
