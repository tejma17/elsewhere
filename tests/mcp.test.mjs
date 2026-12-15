import {supabasePlatformSql,applyTestMigration} from './fixtures/supabase-platform.mjs';
// Focused connector checks: real MCP transport and an ephemeral PostgreSQL DB.
// No external AI, production account, Drive or live database is contacted.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { webcrypto } from "node:crypto";
import { createMcpEndpoint } from "../supabase/functions/mcp/handler.mjs";
import { createTripService } from "../supabase/functions/mcp/service.mjs";
import { mapPlaces, mapDayRoutes } from "../public/js/map-routes.js";
globalThis.crypto ??= webcrypto;
const backgroundTasks = new Set();
globalThis.EdgeRuntime = { waitUntil(task) { backgroundTasks.add(task); task.finally(() => backgroundTasks.delete(task)); } };
const modules = process.env.MCP_TEST_MODULES;
if (!modules) throw new Error("Set MCP_TEST_MODULES to a temporary node_modules directory containing the pinned MCP server and zod packages.");
const require = createRequire(`${modules}/../package.json`);
const sdk = await import(pathToFileURL(require.resolve("@modelcontextprotocol/server")));
const { z } = await import(pathToFileURL(require.resolve("zod")));
const { pipeline } = await import(pathToFileURL(`${modules}/@supabase/middleware/dist/index.mjs`));
const { withOAuthProtectedResource } = await import(pathToFileURL(`${modules}/@supabase/server/dist/index.mjs`));
const { PGlite } = await import(pathToFileURL(process.env.PGLITE_MODULE || require.resolve("@electric-sql/pglite")));
const db = new PGlite();
const A = "11111111-1111-4111-8111-111111111111", B = "22222222-2222-4222-8222-222222222222", C = "33333333-3333-4333-8333-333333333333";
let currentUser = A, delegated = false, calls = 0;
await db.exec(`create role anon;create role authenticated;create role service_role;
  create schema auth;create table auth.users(id uuid primary key,raw_user_meta_data jsonb not null default '{}',email text,email_confirmed_at timestamptz);
create table auth.sessions(id uuid primary key default gen_random_uuid(),user_id uuid references auth.users(id),created_at timestamptz default now(),updated_at timestamptz default now(),user_agent text,ip inet);
  create table auth.oauth_clients(id uuid primary key,client_name text,deleted_at timestamptz);
  create table auth.oauth_consents(id uuid primary key default gen_random_uuid(),user_id uuid references auth.users(id),client_id uuid references auth.oauth_clients(id),granted_at timestamptz default now(),revoked_at timestamptz);
  create table auth.oauth_authorizations(authorization_id text primary key,user_id uuid references auth.users(id),client_id uuid references auth.oauth_clients(id),status text);
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
  grant usage on schema auth to authenticated;grant execute on function auth.uid(),auth.jwt() to authenticated;
  create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
  create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,metadata jsonb);
  alter table storage.objects enable row level security;grant usage on schema storage to authenticated;grant select,insert,delete on storage.objects to authenticated;`);
// PGlite has no pg_cron worker. Scheduling is outside these permission tests.
await db.exec("create schema cron;create function cron.schedule(text,text,text) returns bigint language sql as $$select 1::bigint$$;");
for (const name of (await readdir(new URL("../supabase/migrations/", import.meta.url))).filter((name) => name.endsWith(".sql")).sort()) await applyTestMigration(db,new URL(`../supabase/migrations/${name}`, import.meta.url));
for (const [id, name] of [[A, "Alex"], [B, "Jamie"], [C, "Noor"]]) await db.query("insert into auth.users(id,raw_user_meta_data) values($1,$2)", [id, { full_name: name }]);
async function as(id = currentUser, oauth = delegated) {
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)", [id, JSON.stringify({ sub: id, ...(oauth ? { client_id: "test-ai-client" } : {}) })]);
  await db.exec("set role authenticated");
}
const supabase = {
  auth: { getUser: async () => ({ data: { user: { id: currentUser, identities: [{ provider: "google" }] } }, error: null }) },
  async rpc(name, args = {}) {
    calls++;
    try {
      await as();
      const keys = Object.keys(args);
      const result = await db.query(`select public.${name}(${keys.map((key, index) => `${key}=>$${index + 1}`).join(",")}) as value`, Object.values(args));
      return { data: result.rows[0].value, error: null };
    } catch (error) { return { data: null, error: { code: error.code, message: error.message } }; }
  },
};
let coverSearches = 0, documentPreparation;
const sampleCover = { kind: "commons", url: "https://upload.wikimedia.org/test/Kyoto.jpg", source: "https://commons.wikimedia.org/wiki/File:Kyoto.jpg", title: "Kyoto.jpg", artist: "Example photographer", license: "CC BY-SA 4.0", license_url: "https://creativecommons.org/licenses/by-sa/4.0/" };
const service = createTripService({ supabase, user: { id: A }, siteUrl: "https://planner.example", resourceUrl: "https://project.supabase.co/functions/v1/mcp", findCovers: async () => { coverSearches++; return [sampleCover]; }, prepareDocument:token=>{ if(!documentPreparation)throw new Error('Background document reading is unavailable.');return documentPreparation(token); } });
const run = async (name, args) => { const result = await service.call(name, args); if (result.isError) throw new Error(result.structuredContent.error); return result.structuredContent; };
const operation = () => crypto.randomUUID();
const fresh = async (id) => { await as(); return (await db.query("select public.ew_snapshot($1) as value", [id])).rows[0].value; };
let trip;

test("groceries saves through the existing expense guards and keeps exact balances", async () => {
  currentUser = A; delegated = true;
  const id = (await run("create_trip", { operation_id: operation(), name: "Grocery check", destinations: "Pune", start_date: "2031-01-01", end_date: "2031-01-02", timezone: "Asia/Kolkata", cover_mode: "illustration" })).id;
  await run("save_expense", { operation_id: operation(), trip_id: id, title: "Milk", amount: "65.50", payer_id: A, shares: [{ user_id: A }], category: "groceries" });
  const s = await fresh(id), expense = s.expenses[0];
  assert.equal(expense.category, "groceries");
  assert.equal(Number(expense.base_minor), 6550);
  assert.equal(expense.splits.reduce((n, share) => n + Number(share.amount_minor), 0), 6550);
  assert.equal((await service.call("save_expense", { operation_id: operation(), trip_id: id, title: "Invalid", amount: "10", payer_id: A, shares: [{ user_id: A }], category: "made-up" })).isError, true);
  delegated = false;
});

test("browser plans save atomically after sign-in with retry receipts and independent visit state", async () => {
  currentUser=A;delegated=false;
  const payload={trip:{name:"Imported browser plan",destinations:"Kyoto",start_date:"2031-01-01",end_date:"2031-01-03",timezone:"Asia/Tokyo",currency:"INR",tags:[]},
    days:[{date:"2031-01-01",timezone:"Asia/Tokyo",notes:"Day notes"},{date:"2031-01-04",timezone:"Asia/Tokyo",notes:"Preserved after calendar edit"}],
    places:[{id:"temple",title:"Temple",category:"attractions",notes:"Morning",lat:35,lng:135,tags:["Heritage"]},{id:"stay",title:"Hotel",category:"stays",notes:"Booked"}],
    entries:[{id:"visit",place_id:"temple",date:"2031-01-01",visited:true,position:0},{id:"repeat",place_id:"temple",date:"2031-01-04",visited:false,position:1},{id:"hotel",place_id:"stay",date:"2031-01-01",arrival_date:"2031-01-03",position:2}],
    transports:[{from_entry_id:"visit",to_entry_id:"hotel",mode:"cab",service:"Arrival cab",departure_date:"2031-01-01",arrival_date:"2031-01-01",departure_timezone:"Asia/Tokyo",arrival_timezone:"Asia/Tokyo"}]};
  const op=operation(), args={p_operation:op,p_data:payload};
  const saved=await supabase.rpc("ew_import_browser_plan",args);assert.ifError(saved.error);
  assert.equal((await supabase.rpc("ew_import_browser_plan",args)).data,saved.data);
  const s=await fresh(saved.data);
  assert.equal(s.places.length,2);assert.equal(s.entries.length,3);assert.equal(s.transports.length,1);
  assert.equal(s.entries.filter(e=>e.place_id===s.places.find(p=>p.title==="Temple").id).length,2);
  assert.equal(s.entries.filter(e=>e.visited).length,1);
  assert(s.entries.some(e=>e.date==="2031-01-04"));
  assert.equal(s.days.find(d=>d.date==="2031-01-01").notes,"Day notes");
  assert.equal(s.places.find(p=>p.title==="Temple").lat,35);
  assert.equal(s.trip.maps_enabled,false);
  assert.equal(s.documents.length,0);assert.equal(s.expenses.length,0);
  assert.equal((await supabase.rpc("ew_import_browser_plan",{...args,p_data:{...payload,trip:{...payload.trip,name:"Changed retry"}}})).error.code,"PT409");
  const count=(await db.query("select count(*)::int as n from public.trips")).rows[0].n;
  assert((await supabase.rpc("ew_import_browser_plan",{p_operation:operation(),p_data:{...payload,transports:[{...payload.transports[0],to_entry_id:"missing"}]}})).error);
  assert.equal((await db.query("select count(*)::int as n from public.trips")).rows[0].n,count);
  currentUser=C;await as();assert.equal((await db.query("select id from public.trips where id=$1",[saved.data])).rows.length,0);
  await db.exec("reset role;set role anon");
  await assert.rejects(()=>db.query("select public.ew_import_browser_plan($1,$2)",[operation(),payload]),e=>e.code==="42501");
  currentUser=A;await as();
});

test("trip recency follows plan and settings edits, and reads do not change it", async () => {
  currentUser = A; delegated = true;
  await db.exec("reset role; truncate elsewhere_private.mcp_usage");
  try {
    const create = name => run("create_trip", { operation_id: operation(), name, destinations: "Kyoto", start_date: "2031-01-01", end_date: "2031-01-03", timezone: "Asia/Tokyo", cover_mode: "illustration" });
    const older = (await create("Older trip")).id, newer = (await create("Newer trip")).id;
    const original = await fresh(older), untouched = (await fresh(newer)).trip.updated_at;
    await run("get_trip", { trip_id: older });
    assert.equal((await fresh(older)).trip.updated_at, original.trip.updated_at);
    const day = original.days[0];
    await run("save_day", { operation_id: operation(), trip_id: older, date: day.date, expected_version: day.version, notes: "New plans" });
    assert.deepEqual((await db.query("select id from public.trips where id=any($1::uuid[]) order by updated_at desc", [[older, newer]])).rows.map(row => row.id), [older, newer]);
    let s = await fresh(older), previous = s.trip.updated_at;
    await run("update_trip", { operation_id: operation(), trip_id: older, expected_version: s.trip.version, name: "Edited trip" });
    assert((await db.query("select updated_at > $2::timestamptz as changed from public.trips where id=$1", [older, previous])).rows[0].changed);
    s = await fresh(older); previous = s.trip.updated_at;
    await run("save_place", { operation_id: operation(), trip_id: older, title: "New place" });
    assert((await db.query("select updated_at > $2::timestamptz as changed from public.trips where id=$1", [older, previous])).rows[0].changed);
    previous = (await fresh(older)).trip.updated_at;
    assert((await service.call("save_day", { operation_id: operation(), trip_id: older, date: day.date, expected_version: day.version, notes: "Stale edit" })).isError);
    assert.equal((await fresh(older)).trip.updated_at, previous);
    assert.equal((await fresh(newer)).trip.updated_at, untouched);
  } finally {
    delegated = false; currentUser = A;
    await db.exec("reset role; truncate elsewhere_private.mcp_usage");
  }
});

test("AI coordinates survive atomic imports, render daily routes and update existing pins", async () => {
  currentUser = A; delegated = true;
  await db.exec("reset role; truncate elsewhere_private.mcp_usage");
  try {
    const id = (await run("create_trip", { operation_id: operation(), name: "Map pin check", destinations: "Kyoto, Japan", start_date: "2031-01-01", end_date: "2031-01-03", timezone: "Asia/Tokyo", cover_mode: "illustration" })).id;
    let s = await fresh(id);
    assert.equal(s.trip.maps_enabled, true);
    const args = { operation_id: operation(), trip_id: id, expected_version: s.trip.version, expected_content_version: Number(s.trip.content_version), stops: [
      { id: "temple", title: "Temple pin", category: "attractions", day: 1, lat: 35.0116, lng: 135.7681 },
      { id: "cafe", title: "Cafe pin", category: "food", day: 1, lat: 35.008, lng: 135.77 },
      { id: "unresolved", title: "Unresolved stop", category: "attractions", day: 2 },
    ] };
    const saved = await run("import_itinerary", args);
    assert.equal(saved.map.located_stops, 2);
    assert.equal(saved.workflow_status, "saved_with_missing_pins");
    assert.equal(saved.map.status, "needs_coordinates");
    assert.equal(saved.map.total_places, 3);
    assert.deepEqual(saved.map.unlocated_stops, [{ id: "unresolved", title: "Unresolved stop" }]);
    await run("import_itinerary", args);
    s = await fresh(id);
    assert.equal(s.entries.length, 3);
    assert.equal(mapPlaces(s, "all").filter(p => p.lat != null && p.lng != null).length, 2);
    assert.deepEqual(mapDayRoutes(s)[0].places.map(p => [p.lat, p.lng]), [[35.0116, 135.7681], [35.008, 135.77]]);
    const temple = s.places.find(p => p.title === "Temple pin");
    await run("save_place", { operation_id: operation(), trip_id: id, place_id: temple.id, expected_version: temple.version, notes: "Keep the existing pin" });
    s = await fresh(id);
    assert.equal(s.places.find(p => p.id === temple.id).lat, 35.0116);
    const original = s.places.find(p => p.id === temple.id), visits = s.entries;
    const correction = { operation_id: operation(), trip_id: id, place_id: original.id, expected_version: original.version, lat: 35.012, lng: 135.769 };
    const corrected = await run("update_place_location", correction);
    assert.deepEqual(await run("update_place_location", correction), corrected); // Safe after the first write changed the version.
    s = await fresh(id);
    const updated = s.places.find(p => p.id === original.id);
    for (const field of ["id", "title", "category", "notes", "tags", "attachment_version"]) assert.deepEqual(updated[field], original[field]);
    assert.deepEqual([updated.lat, updated.lng], [correction.lat, correction.lng]);
    assert.deepEqual(s.entries, visits);
    assert.deepEqual(mapDayRoutes(s)[0].places[0].id, original.id);
    assert.deepEqual([mapDayRoutes(s)[0].places[0].lat, mapDayRoutes(s)[0].places[0].lng], [correction.lat, correction.lng]);
    assert((await service.call("update_place_location", { ...correction, operation_id: operation() })).isError); // Stale edits never overwrite.
    currentUser = C;
    assert((await service.call("check_trip_map", { trip_id: id })).isError); // Coverage retains trip membership permissions.
    assert((await service.call("update_place_location", { ...correction, operation_id: operation(), expected_version: updated.version })).isError);
    currentUser = A;
    const unresolved = s.places.find(p => p.title === "Unresolved stop");
    const coverage = await run("check_trip_map", { trip_id: id });
    assert.equal(coverage.map.unlocated_places[0].place_id, unresolved.id);
    assert.equal(coverage.map.unlocated_places[0].expected_version, unresolved.version);
    assert.deepEqual(coverage.map.unlocated_places[0].dates, ["2031-01-02"]);
    await run("save_place", { operation_id: operation(), trip_id: id, place_id: unresolved.id, expected_version: unresolved.version, lat: 0, lng: 0 });
    assert.equal((await run("check_trip_map", { trip_id: id })).map.status, "complete");
    s = await fresh(id);
    assert.equal(mapPlaces(s, "all").filter(p => p.lat != null && p.lng != null).length, 3); // Zero is a valid coordinate.
    const pinned = s.places.find(p => p.id === unresolved.id);
    for (const coords of [{ lat: 91, lng: 10 }, { lat: 10 }, { lat: null, lng: 10 }, { lat: "35", lng: 135 }, { lat: NaN, lng: 135 }]) {
      assert((await service.call("save_place", { operation_id: operation(), trip_id: id, place_id: pinned.id, expected_version: pinned.version, ...coords })).isError);
      assert((await service.call("update_place_location", { operation_id: operation(), trip_id: id, place_id: pinned.id, expected_version: pinned.version, ...coords })).isError);
    }
    for (const coords of [{}, { lat: null, lng: null }]) assert((await service.call("update_place_location", { operation_id: operation(), trip_id: id, place_id: pinned.id, expected_version: pinned.version, ...coords })).isError);
    await run("save_place", { operation_id: operation(), trip_id: id, place_id: pinned.id, expected_version: pinned.version, lat: null, lng: null });
    s = await fresh(id);
    assert.equal(s.entries.length, 3);
    assert.equal(mapPlaces(s, "all").filter(p => p.lat != null && p.lng != null).length, 2);
    const invalidImport = await service.call("import_itinerary", { ...args, operation_id: operation(), expected_version: s.trip.version, expected_content_version: Number(s.trip.content_version), stops: [{ id: "bad", title: "Bad pin", category: "attractions", day: 1, lat: 35, lng: 181 }] });
    assert(invalidImport.isError);
    assert.equal((await fresh(id)).entries.length, 3);
    const off = (await run("create_trip", { operation_id: operation(), name: "Map optional", destinations: "Kyoto", start_date: "2031-01-01", end_date: "2031-01-02", timezone: "Asia/Tokyo", cover_mode: "illustration", maps_enabled: false })).id;
    assert.equal((await fresh(off)).trip.maps_enabled, false);
    assert.equal((await run("check_trip_map", { trip_id: off })).map.follow_up_required, false);
  } finally {
    delegated = false; currentUser = A;
    await db.exec("reset role; truncate elsewhere_private.mcp_usage");
  }
});

test("create, import, partial corrections, precision, retries, private files and settlement permissions", async () => {
  const create = { operation_id: operation(), name: "MCP sample", destinations: "Kyoto, Japan", start_date: "2030-01-01", end_date: "2030-01-03", timezone: "Asia/Tokyo" };
  trip = (await run("create_trip", create)).id;
  assert.equal((await run("create_trip", create)).id, trip);
  assert.equal(coverSearches, 1); // Retry uses its receipt; no repeated search.
  await assert.rejects(() => run("create_trip", { ...create, name: "Different" }), /already used/);
  await db.exec("reset role"); await db.query("insert into public.participants(trip_id,user_id) values($1,$2),($1,$3)", [trip, B, C]);
  let s = await fresh(trip);
  assert.equal(s.trip.banner.url, sampleCover.url);
  assert.equal(s.trip.banner.artist, sampleCover.artist);
  const importing = { operation_id: operation(), trip_id: trip, expected_version: s.trip.version, expected_content_version: Number(s.trip.content_version), stops: [
    { id: "temple", day: 1, title: "Go to Kyoto Temple", category: "attractions", notes: "Sunset", tags: ["Temple"] },
    { id: "hotel", day: 1, title: "Sample Hotel", category: "stays" },
    { id: "cafe", day: 2, title: "Sample Cafe", category: "food" },
    { id: "extra", day: 5, title: "Distant Garden", category: "attractions" },
  ], transports: [{ from: "hotel", to: "cafe", mode: "cab" }] };
  const result = await run("import_itinerary", importing);
  assert.equal(result.stops_added, 4); assert(Array.isArray(result.warnings));
  await run("import_itinerary", importing); // Original content version is stale; receipt must win.
  s = await fresh(trip); assert.equal(s.entries.length, 4); assert.equal(s.transports.length, 1);
  assert(s.places.some((p) => p.category === "attractions" && p.title === "Kyoto Temple"));
  assert.equal(s.entries.find((x) => x.place_id === s.places.find((p) => p.title === "Distant Garden").id).date, null);
  assert.equal(s.transports[0].departure_date, "2030-01-02");
  const visit = s.entries.find((x) => x.date === "2030-01-01");
  const mark = { operation_id: operation(), trip_id: trip, entry_id: visit.id, expected_version: visit.version, visited: true };
  await run("mark_visited", mark); await run("mark_visited", mark);
  await assert.rejects(() => run("mark_visited", { ...mark, operation_id: operation(), visited: false }), /changed/);
  const e = { operation_id: operation(), trip_id: trip, title: "Lunch", amount: "100.01", payer_id: A, shares: [{ user_id: A }, { user_id: B }, { user_id: C }], category: "food" };
  const expense = await run("save_expense", e); await run("save_expense", e);
  s = await fresh(trip); assert.equal(s.expenses.length, 1);
  assert.deepEqual(s.expenses[0].splits.map((x) => Number(x.amount_minor)).sort(), [3333, 3334, 3334]);
  const edit = { operation_id: operation(), trip_id: trip, expense_id: expense.id, expected_version: s.expenses[0].version, title: "Lunch corrected" };
  await run("save_expense", edit); await run("save_expense", edit);
  assert((await run("get_expense_history", { trip_id: trip })).events.length >= 2);
  let net = await run("get_balances", { trip_id: trip });
  assert.equal(net.balances.reduce((sum, x) => sum + BigInt(x.recorded_minor), 0n), 0n);
  assert(net.suggested_transfers.length > 0);
  s = await fresh(trip);
  await run("update_trip", { operation_id: operation(), trip_id: trip, expected_version: s.trip.version, currency: "USD", inr_rate: "100" });
  assert.equal((await fresh(trip)).trip.banner.url, sampleCover.url);
  const foreign = await run("save_expense", { ...e, operation_id: operation(), title: "Taxi", amount: "1.01", method: "exact", shares: [{ user_id: A, value: "0.50" }, { user_id: B, value: "0.51" }] });
  assert.equal(foreign.amount.recorded_minor, "10100"); assert.equal(foreign.amount.amount, "1.01");
  s = await fresh(trip);
  const doc = (await supabase.rpc("ew_register_document", { p_trip: trip, p_data: { filename: "Private ID.pdf", mime: "application/pdf", byte_size: 100, kind: "ids", private: true } })).data;
  await db.exec("reset role"); await db.query("update public.documents set status='ready' where id=$1", [doc.id]);
  assert.equal((await run("list_documents", { trip_id: trip })).documents.length, 0);
  assert.equal((await run("list_documents", { trip_id: trip, include_my_private: true })).documents[0].filename, "Private ID.pdf");
  assert(!JSON.stringify(await run("get_trip", { trip_id: trip })).includes("Private ID"));
  const settlement = await run("record_settlement", { operation_id: operation(), trip_id: trip, from_id: B, to_id: A, amount: "0.10" });
  currentUser = C;
  const c = await service.call("prepare_removal", { operation_id: operation(), trip_id: trip, action: "remove_record", kind: "settlements", record_id: settlement.id, expected_version: 1 });
  assert(c.isError);
  currentUser = A;
  const pending = await run("prepare_removal", { operation_id: operation(), trip_id: trip, action: "remove_record", kind: "settlements", record_id: settlement.id, expected_version: 1 });
  assert.equal(pending.status, "needs_user_confirmation");
  delegated = true;
  assert((await supabase.rpc("ew_mcp_review", { p_request: pending.review_id, p_decision: "confirm" })).error);
  delegated = false;
  assert.equal((await supabase.rpc("ew_mcp_review", { p_request: pending.review_id, p_decision: "confirm" })).data.status, "completed");
  assert.equal((await supabase.rpc("ew_mcp_review", { p_request: pending.review_id, p_decision: "confirm" })).data.status, "completed");
  const stale = await run("prepare_removal", { operation_id: operation(), trip_id: trip, action: "delete_trip" });
  s = await fresh(trip);
  await run("save_day", { operation_id: operation(), trip_id: trip, date: s.days[0].date, expected_version: s.days[0].version, notes: "A shared edit" });
  assert.match((await supabase.rpc("ew_mcp_review", { p_request: stale.review_id, p_decision: "confirm" })).error.message, /changed/);
  assert.equal((await fresh(trip)).trip.deleted_at, null);
  const removedTrip = await run("prepare_removal", { operation_id: operation(), trip_id: trip, action: "delete_trip" });
  assert.equal((await supabase.rpc("ew_mcp_review", { p_request: removedTrip.review_id, p_decision: "confirm" })).data.status, "completed");
  const denied = await service.call("get_trip", { trip_id: trip }); assert(denied.isError);
  await db.exec("reset role");
  assert.equal((await db.query("select count(*)::int as n from public.documents where id=$1", [doc.id])).rows[0].n, 1);
});

test("trip context is shared, versioned, retry-safe and rejects unsupported presentation or source data", async () => {
  await db.exec("reset role; truncate elsewhere_private.mcp_usage");
  currentUser = A;
  const id = (await run("create_trip", { operation_id: operation(), name: "Coastal research", destinations: "Andaman", start_date: "2030-01-01", end_date: "2030-01-03", timezone: "Asia/Kolkata" })).id;
  let s = await fresh(id);
  const context = { operation_id: operation(), trip_id: id, expected_version: s.trip.version,
    destination_profile: { theme: "tropical", environments: ["island", "beach"], label: "Coast and islands" },
    planning_brief: { summary: "A relaxed route with afternoon rest.", assumptions: ["The transfer still needs to be selected."], decisions: [{ label: "Airport transfer", detail: "Choose after arrival time is confirmed.", status: "decision_needed", source_ids: ["airport"] }], sources: [{ id: "airport", title: "Sample airport information", url: "https://example.com/airport", checked_on: "2026-11-01" }] },
  };
  const saved = await run("save_trip_context", context);
  assert.equal(saved.destination_profile.theme, "tropical");
  assert.deepEqual(await run("save_trip_context", context), saved);
  await assert.rejects(() => run("save_trip_context", { ...context, destination_profile: { ...context.destination_profile, theme: "urban" } }), /already used/);
  await assert.rejects(() => run("save_trip_context", { ...context, operation_id: operation() }), /changed/);
  s = await fresh(id);
  assert.equal(s.entries.length, 0); assert.equal(s.trip.planning_brief.decisions[0].status, "decision_needed");
  const invalid = await supabase.rpc("ew_save_trip_context", { p_trip: id, p_version: s.trip.version, p_data: { destination_profile: { theme: "url(javascript:bad)", environments: [], label: "" } } });
  assert(invalid.error);
  const sources = await supabase.rpc("ew_save_trip_context", { p_trip: id, p_version: s.trip.version, p_data: { planning_brief: { summary: "", assumptions: [], decisions: [], sources: [{ id: "x", title: "Bad", url: "javascript:alert(1)" }] } } });
  assert(sources.error);
  currentUser = B;
  assert((await service.call("get_trip", { trip_id: id })).isError);
  assert((await service.call("save_trip_context", { ...context, operation_id: operation() })).isError);
  await db.exec("reset role"); await db.query("insert into public.participants(trip_id,user_id) values($1,$2)", [id, B]);
  assert.equal((await run("get_trip", { trip_id: id })).trip.destination_profile.theme, "tropical");
  await run("save_trip_context", { operation_id: operation(), trip_id: id, expected_version: s.trip.version, destination_profile: { theme: "classic", environments: [], label: "" } });
  assert.equal((await fresh(id)).trip.planning_brief.sources.length, 1); // Style overrides preserve research.
  currentUser = A;
});

test("requested MCP edits keep the same trip, records, pins, documents and ledger without browser review", async () => {
  await db.exec("reset role; truncate elsewhere_private.mcp_usage");
  currentUser = A; delegated = true;
  try {
    const id = (await run("create_trip", { operation_id: operation(), name: "Original trip", destinations: "Kyoto", start_date: "2030-01-01", end_date: "2030-01-03", timezone: "Asia/Tokyo", cover_mode: "illustration" })).id;
    let s = await fresh(id);
    await run("import_itinerary", { operation_id: operation(), trip_id: id, expected_version: s.trip.version, expected_content_version: Number(s.trip.content_version), stops: [{ id: "a", title: "Temple", category: "attractions", day: 1 }, { id: "b", title: "Cafe", category: "food", day: 1 }], transports: [{ from: "a", to: "b", mode: "cab" }] });
    const bill = await run("save_expense", { operation_id: operation(), trip_id: id, title: "Lunch", amount: "100", payer_id: A, shares: [{ user_id: A }] });
    s = await fresh(id);
    const place = s.places.find(p => p.title === "Temple"), entry = s.entries.find(x => x.place_id === place.id), leg = s.transports[0];
    await db.exec("reset role");
    await db.query("update public.places set lat=35,lng=135 where id=$1", [place.id]);
    const doc = (await supabase.rpc("ew_register_document", { p_trip: id, p_data: { filename: "Booking.pdf", mime: "application/pdf", byte_size: 100, kind: "bookings", private: false } })).data;
    await db.exec("reset role"); await db.query("update public.documents set status='ready',place_id=$1 where id=$2", [place.id, doc.id]);
    const before = await fresh(id);
    const rename = { operation_id: operation(), trip_id: id, expected_version: before.trip.version, name: "Revised trip" };
    const changed = await run("update_trip", rename);
    assert(!changed.review_url);
    await run("update_trip", rename); // Same request does not create another trip.
    await run("save_place", { operation_id: operation(), trip_id: id, place_id: place.id, expected_version: place.version, title: "Temple complex", tags: ["Heritage"] });
    await run("save_stop", { operation_id: operation(), trip_id: id, entry_id: entry.id, expected_version: entry.version, time: "09:30", notes: "Visit before the crowds" });
    await run("save_transport", { operation_id: operation(), trip_id: id, transport_id: leg.id, expected_version: leg.version, service: "Local cab", notes: "Suggested, not booked" });
    const after = await fresh(id);
    assert.equal(after.trip.id, id); assert.equal(after.trip.name, "Revised trip");
    for (const key of ["places", "entries", "transports", "documents", "expenses"])
      assert.deepEqual(after[key].map(x => x.id).sort(), before[key].map(x => x.id).sort());
    assert.equal(after.places.find(p => p.id === place.id).lat, 35);
    assert.equal(after.places.find(p => p.id === place.id).lng, 135);
    assert.equal(after.entries.find(x => x.id === entry.id).time.slice(0,5), "09:30");
    assert.equal(after.transports[0].service, "Local cab");
    assert.equal(after.documents[0].place_id, place.id);
    assert.equal(after.expenses[0].id, bill.id);
    assert.deepEqual(after.participants, before.participants);
    assert.equal((await run("get_trip", { trip_id: id })).editing.tools.date_or_order, "move_stop");
    await assert.rejects(() => run("save_stop", { operation_id: operation(), trip_id: id, entry_id: entry.id, expected_version: entry.version, notes: "Stale overwrite" }), /changed/);
  } finally {
    delegated = false;
    await db.exec("reset role; truncate elsewhere_private.mcp_usage");
  }
});

test("real MCP transport discovers typed tools, validates arguments and blocks anonymous/cross-origin calls", async () => {
  const endpoint = createMcpEndpoint({ ...sdk, z, resourceUrl: "https://mcp.example/functions/v1/mcp", siteUrl: "https://planner.example",
    withAuthorization: (handler) => pipeline([withOAuthProtectedResource({ resourceServer: "https://mcp.example/functions/v1/mcp", authorizationServer: "https://project.example/auth/v1" })], async (req) => req.headers.get("authorization") === "Bearer sample-only" ? handler(req, { supabase }) : new Response(JSON.stringify({ error: "Sign in" }), { status: 401 })),
  });
  const request = async (method, params, extra = {}) => {
    const response = await endpoint(new Request("https://mcp.example/functions/v1/mcp", { method: "POST", headers: { Authorization: "Bearer sample-only", "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...extra }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }));
    const text = await response.text();
    const payload = response.headers.get("content-type")?.includes("event-stream") ? JSON.parse(text.split("\n").find((line) => line.startsWith("data: ")).slice(6)) : JSON.parse(text);
    return { response, payload };
  };
  let value = await request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
  assert.equal(value.response.status, 200); assert.equal(value.payload.result.serverInfo.name, "elsewhere");
  value = await request("tools/list", {});
  assert(value.payload.result.tools.length >= 20);
  const capabilities=await run("get_trip_capabilities",{});
  const names=new Set(value.payload.result.tools.map(t=>t.name));
  for(const tools of Object.values(capabilities.tools))for(const name of tools)assert(names.has(name),name);
  assert.equal(value.payload.result.tools.find(t=>t.name==="list_trip_themes").inputSchema.type,"object");
  assert.equal(value.payload.result.tools.find(t=>t.name==="set_trip_theme").inputSchema.properties.theme.enum.length,9);
  assert(value.payload.result.tools.find((t) => t.name === "get_trip").annotations.readOnlyHint);
  const importSchema = value.payload.result.tools.find(t => t.name === "import_itinerary").inputSchema.properties.stops.items.properties;
  assert.equal((importSchema.lat.anyOf || [importSchema.lat]).find(s => s.type === "number").minimum, -90);
  assert.equal((importSchema.lng.anyOf || [importSchema.lng]).find(s => s.type === "number").maximum, 180);
  assert(value.payload.result.tools.find(t => t.name === "save_place").inputSchema.properties.lat);
  const locationTool = value.payload.result.tools.find(t => t.name === "update_place_location");
  const mapCheck = value.payload.result.tools.find(t => t.name === "check_trip_map");
  assert.equal(mapCheck.annotations.readOnlyHint, true);
  assert.equal(mapCheck.annotations.destructiveHint, false);
  assert.deepEqual(mapCheck.inputSchema.required, ["trip_id"]);
  assert.equal(locationTool.annotations.readOnlyHint, false);
  assert.equal(locationTool.annotations.destructiveHint, false);
  assert.equal(locationTool.annotations.idempotentHint, true);
  assert.deepEqual([...locationTool.inputSchema.required].sort(), ["expected_version", "lat", "lng", "operation_id", "place_id", "trip_id"]);
  assert.equal(locationTool.inputSchema.properties.lat.type, "number");
  assert.equal(locationTool.inputSchema.properties.lng.maximum, 180);

  assert(value.payload.result.tools.find((t) => t.name === "get_planning_guide").annotations.readOnlyHint);
  const planner = value.payload.result.tools.find((t) => t.name === "plan_trip");
  assert(planner.annotations.readOnlyHint);
  assert.equal(planner.annotations.destructiveHint, false);
  assert(value.payload.result.tools.find((t) => t.name === "save_trip_context"));
  assert.equal(value.payload.result.tools.find((t) => t.name === "get_trip")._meta.securitySchemes[0].type, "oauth2");
  assert(value.payload.result.tools.find((t) => t.name === "prepare_removal").annotations.destructiveHint);
  assert.equal(value.payload.result.tools.find((t) => t.name === "save_stop").annotations.readOnlyHint, false);
  assert.equal(value.payload.result.tools.find((t) => t.name === "update_trip").annotations.readOnlyHint, false);
  for (const name of ["create_trip", "update_trip"]) {
    const pattern = new RegExp(value.payload.result.tools.find(t => t.name === name).inputSchema.properties.cover_keyword.pattern, "u");
    assert(pattern.test("Dalhousie"));
    assert(pattern.test("New York"));
    assert(pattern.test("Andaman and Nicobar Islands"));
    for (const route of ["Dalhousie, Khajjiar", "Manali，Kasol", "Manali\nKasol", "Manali → Kasol"])
      assert(!pattern.test(route));
  }
  const reader = value.payload.result.tools.find(t=>t.name==="read_trip_document");
  assert.equal(reader.annotations.readOnlyHint,true);
  assert(!reader._meta?.ui?.resourceUri);assert(!reader._meta?.['openai/outputTemplate']);
  const upload = value.payload.result.tools.find(t=>t.name==="upload_document");
  assert(upload._meta.ui.resourceUri.startsWith("ui://"));
  assert.deepEqual(upload._meta["openai/fileParams"],["file"]);
  assert.deepEqual(upload.inputSchema.properties.file.required.sort(),["download_url","file_id"]);
  assert(value.payload.result.tools.find(t=>t.name==="begin_document_upload")._meta.ui.visibility.includes("app"));
  const before = calls;
  value = await request("tools/call", { name: "create_trip", arguments: { operation_id: "invalid" } });
  assert(value.payload.error || value.payload.result?.isError); assert.equal(calls, before);
  value = await request("tools/call", { name: "create_trip", arguments: { operation_id: operation(), name: "Cover validation", destinations: "Dalhousie, Khajjiar", start_date: "2031-01-01", end_date: "2031-01-03", timezone: "Asia/Kolkata", cover_keyword: "Dalhousie, Khajjiar" } });
  assert(value.payload.error || value.payload.result?.isError); assert.equal(calls, before);
  value = await request("tools/call", { name: "get_planning_guide", arguments: { topic: "planning" } });
  assert.equal(value.payload.result.structuredContent.capabilities.live_travel_search, false);
  assert(value.payload.result.structuredContent.saving_reference);
  value = await request("tools/call", { name: "plan_trip", arguments: { destination: "Dalhousie" } });
  assert.equal(value.payload.result.structuredContent.stage, "ask_questions");
  assert.equal(value.payload.result.structuredContent.questions.length, 3);
  assert.equal(value.payload.result.structuredContent.capabilities.saves_data, false);
  value = await request("tools/call", { name: "get_request_status", arguments: { operation_id: operation() } });
  assert.equal(value.response.status, 200); assert.deepEqual(value.payload.result.structuredContent, {});
  value = await request("tools/list", {}, { Authorization: "" }); assert.equal(value.response.status, 401);
  assert.match(value.response.headers.get("www-authenticate"), /resource_metadata=/);
  const discovery = await endpoint(new Request("https://mcp.example/functions/v1/mcp/oauth-protected-resource"));
  const metadata = await discovery.json();
  assert.equal(metadata.resource, "https://mcp.example/functions/v1/mcp");
  assert.deepEqual(metadata.authorization_servers, ["https://project.example/auth/v1"]);
  value = await request("tools/list", {}, { Origin: "https://untrusted.example" }); assert.equal(value.response.status, 403);
  const huge = await endpoint(new Request("https://mcp.example/functions/v1/mcp", { method: "POST", headers: { "Content-Type": "application/json", "Content-Length": "999999" }, body: "{}" }));
  assert.equal(huge.status, 413);
  const resources = await request("resources/list",{});
  const resource = await request("resources/read",{uri:resources.payload.result.resources[0].uri});
  assert.equal(resource.payload.result.contents[0].mimeType,"text/html;profile=mcp-app");
  assert(!resource.payload.result.contents[0].text.includes('<script src='));
  assert((await request("resources/read",{uri:resources.payload.result.resources[0].uri},{Authorization:""})).response.status===401);
});

test("new MCP document uploads are owner-scoped, retry-safe and attach to stays without exposing tokens", async () => {
  await db.exec("reset role; truncate elsewhere_private.mcp_usage"); currentUser=A; delegated=true;
  try {
    await db.query("insert into elsewhere_private.drive_accounts(user_id,google_sub,encrypted_token) values($1,'google-a','synthetic-encrypted-token-for-tests-only') on conflict(user_id) do nothing",[A]);
    const id=(await run("create_trip",{operation_id:operation(),name:"Ticket attachments",destinations:"Kyoto",start_date:"2030-01-01",end_date:"2030-01-03",timezone:"Asia/Tokyo",cover_mode:"illustration"})).id;
    let s=await fresh(id);
    await run("import_itinerary",{operation_id:operation(),trip_id:id,expected_version:s.trip.version,expected_content_version:Number(s.trip.content_version),stops:[{id:"hotel",title:"Booked hotel",category:"stays",day:1},{id:"station",title:"Railway station",category:"other",day:2}],transports:[{from:"hotel",to:"station",mode:"train"}]});
    s=await fresh(id);const hotel=s.places.find(p=>p.category==="stays"),visit=s.entries.find(x=>x.place_id===hotel.id);
    const panel=await service.call("upload_document",{trip_id:id,target_kind:"stay",target_id:visit.id,file:{file_id:"file-test",download_url:"https://files.oaiusercontent.com/private-synthetic-reference",file_name:"Booking.pdf"}});
    assert.equal(panel._meta.upload_context.target_id,hotel.id);
    assert(!JSON.stringify(panel.structuredContent).includes("private-synthetic-reference"));
    const args={operation_id:operation(),trip_id:id,target_kind:"stay",target_id:visit.id,filename:"Booking.pdf",mime:"application/pdf",byte_size:5,kind:"bookings",private:true};
    const first=await service.call("begin_document_upload",args),second=await service.call("begin_document_upload",args);
    assert(!first.isError, first.structuredContent?.error);assert.equal(first.structuredContent.document_id,second.structuredContent.document_id);
    assert(!JSON.stringify(first.structuredContent).includes("upload_token"));
    assert(!JSON.stringify(first.content).includes(first._meta.upload_token));
    assert.notEqual(first._meta.upload_token,second._meta.upload_token);
    const docId=second.structuredContent.document_id,token=second._meta.upload_token;
    assert((await supabase.rpc("ew_mcp_document_upload_service",{p_token:token,p_action:"authorize"})).error);
    await db.exec("reset role; set role service_role");
    const call=async(t,action)=>(await db.query("select public.ew_mcp_document_upload_service($1,$2) as value",[t,action])).rows[0].value;
    await assert.rejects(()=>call(first._meta.upload_token,"authorize"),/expired|invalid/i);
    assert.equal((await call(token,"authorize")).document_id,docId);
    await assert.rejects(()=>call(token,"finish"),/not finished/);
    await db.exec("reset role");await db.query("update public.documents set status='ready' where id=$1",[docId]);
    await db.exec("set role service_role");
    assert.equal((await call(token,"finish")).attached,true);
    assert.equal((await call(token,"authorize")).completed,true);
    const docs=(await run("list_documents",{trip_id:id,include_my_private:true})).documents;
    assert.equal(docs[0].attachments[0].kind,"stay");
    assert.equal((await run("list_documents",{trip_id:id})).documents.length,0);
    assert.equal((await run("get_trip",{trip_id:id})).document_links.length,0);
    assert.equal((await run("get_request_status",{operation_id:args.operation_id})).status,"saved");
    assert.equal((await run("begin_document_upload",args)).status,"saved");
    currentUser=B;
    assert.equal((await run("get_request_status",{operation_id:args.operation_id})).status,undefined);
    assert((await service.call("begin_document_upload",{...args,operation_id:operation()})).isError);
    currentUser=A;
    s=await fresh(id);
    const existing=await supabase.rpc("ew_register_document",{p_trip:id,p_data:{filename:"Train.pdf",mime:"application/pdf",byte_size:5,kind:"tickets",private:false}});
    await db.exec("reset role");await db.query("update public.documents set status='ready' where id=$1",[existing.data.id]);
    await run("link_documents",{operation_id:operation(),trip_id:id,kind:"transport",target_id:s.transports[0].id,expected_attachment_version:0,document_ids:[existing.data.id]});
    assert.equal((await run("list_documents",{trip_id:id})).documents[0].attachments[0].kind,"transport");
  } finally {currentUser=A;delegated=false;await db.exec("reset role; truncate elsewhere_private.mcp_usage");}
});

test("shared checklist import, editing, ordering, permissions and reminder delivery stay consistent", async () => {
  currentUser=A;delegated=false;await db.exec("reset role; truncate elsewhere_private.mcp_usage");
  const id=(await run("create_trip",{operation_id:operation(),name:"Checklist trip",destinations:"Kyoto",start_date:"2031-01-01",end_date:"2031-01-03",timezone:"Asia/Tokyo",cover_mode:"illustration"})).id;
  let s=await fresh(id);
  const imported={operation_id:operation(),trip_id:id,expected_version:s.trip.version,expected_content_version:s.trip.content_version,
    stops:[{id:"visit",title:"Temple",date:"2031-01-01",category:"attractions"}],
    checklist:[{title:"Book train",priority:"high",due_date:"2030-12-15"},{title:"Pack",notes:"Charger and raincoat"}]};
  await run("import_itinerary",imported);await run("import_itinerary",imported);
  let list=await run("get_checklist",{trip_id:id});assert.equal(list.items.length,2);assert.equal(list.items[0].title,"Book train");assert.equal(list.items[0].due_date,"2030-12-15");
  assert.equal((await run("get_trip",{trip_id:id})).checklist.length,2);
  const original=list.items[0];
  await run("save_checklist",{operation_id:operation(),trip_id:id,task_id:original.id,expected_version:original.version,completed:true});
  await assert.rejects(()=>run("save_checklist",{operation_id:operation(),trip_id:id,task_id:original.id,expected_version:original.version,notes:"stale"}),/changed/);
  list=await run("get_checklist",{trip_id:id});
  await run("reorder_checklist",{operation_id:operation(),trip_id:id,rows:list.items.slice().reverse().map(({id,version})=>({id,version}))});
  list=await run("get_checklist",{trip_id:id});assert.equal(list.items[0].title,"Pack");assert.equal(list.items[1].completed,true);
  currentUser=C;await as();assert.equal((await db.query("select * from public.checklist_items where trip_id=$1",[id])).rows.length,0);
  assert((await service.call("get_checklist",{trip_id:id})).isError);
  await assert.rejects(()=>db.query("select public.ew_claim_checklist_reminders()"),e=>e.code==="42501");
  await assert.rejects(()=>db.query("select * from elsewhere_private.checklist_push_devices"),e=>e.code==="42501");
  currentUser=A;await as();
  const subscription={endpoint:"https://fcm.googleapis.com/fcm/send/test-checklist",keys:{p256dh:"A".repeat(87),auth:"B".repeat(22)}};
  assert.equal((await supabase.rpc("ew_register_checklist_push",{p_trip:id,p_subscription:subscription})).error,null);
  const at=new Date(Date.now()-60000), due_date=at.toISOString().slice(0,10),due_time=at.toISOString().slice(11,16);
  const due=(await supabase.rpc("ew_save_checklist",{p_trip:id,p_data:{title:"Time to pack",due_date,due_time,timezone:"UTC",remind_before_minutes:0}})).data;
  await db.exec("reset role");await db.query("update elsewhere_private.checklist_push_trips set enabled_at=now()-interval '2 hours' where trip_id=$1",[id]);
  await db.exec("set role service_role");
  let jobs=(await db.query("select public.ew_claim_checklist_reminders() as jobs")).rows[0].jobs;
  assert.equal(jobs.length,1);assert.equal(jobs[0].item_id,due);
  await db.query("select public.ew_finish_checklist_reminder($1,true,false)",[jobs[0].id]);
  assert.equal((await db.query("select public.ew_claim_checklist_reminders() as jobs")).rows[0].jobs.length,0);
  await as();s=await fresh(id);const item=s.checklist.find(item=>item.id===due);
  assert.equal((await supabase.rpc("ew_save_checklist",{p_trip:id,p_id:due,p_version:item.version,p_data:{completed:true}})).error,null);
  await db.exec("reset role;set role service_role");
  assert.equal((await db.query("select public.ew_claim_checklist_reminders() as jobs")).rows[0].jobs.length,0);
  await as();const preview=(await supabase.rpc("ew_preview_trip_reset",{p_trip:id,p_scope:"all"})).data;
  assert.equal(preview.counts.checklist,3);
  assert.equal((await supabase.rpc("ew_reset_trip",{p_trip:id,p_scope:"all",p_token:preview.token})).error,null);
  assert.equal((await fresh(id)).checklist.length,0);
});


test("MCP themes and browser imports save atomically, preserve context and retry safely",async()=>{
  currentUser=A;delegated=false;await db.exec("reset role; truncate elsewhere_private.mcp_usage");
  const choices=await run("list_trip_themes",{});
  assert.equal(choices.themes.length,9);assert.equal(choices.automatic_matching,false);
  const created=await run("create_trip",{operation_id:operation(),name:"Theme test",destinations:"Kyoto",start_date:"2032-01-01",end_date:"2032-01-03",timezone:"Asia/Tokyo",theme:"heritage",cover_mode:"illustration"}),id=created.id;
  let s=await fresh(id);assert.equal(s.trip.destination_profile.theme,"heritage");
  await run("save_trip_context",{operation_id:operation(),trip_id:id,expected_version:s.trip.version,destination_profile:{theme:"heritage",environments:["city"],label:"Old town"},planning_brief:{summary:"Keep this",assumptions:[],decisions:[],sources:[]}});
  s=await fresh(id);
  const change={operation_id:operation(),trip_id:id,expected_version:s.trip.version,theme:"urban"};
  const first=await run("set_trip_theme",change);assert.deepEqual(await run("set_trip_theme",change),first);
  s=await fresh(id);assert.equal(s.trip.destination_profile.theme,"urban");assert.equal(s.trip.destination_profile.label,"Old town");assert.equal(s.trip.planning_brief.summary,"Keep this");
  const imported={operation_id:operation(),trip_id:id,expected_version:s.trip.version,expected_content_version:Number(s.trip.content_version),theme:"alpine",stops:[{id:"s1",title:"Museum",category:"attractions",day:1}]};
  await run("import_itinerary",imported);await run("import_itinerary",imported);
  s=await fresh(id);assert.equal(s.entries.length,1);assert.equal(s.trip.destination_profile.theme,"alpine");
  await run("update_trip",{operation_id:operation(),trip_id:id,expected_version:s.trip.version,theme:"winter"});
  s=await fresh(id);assert.equal(s.trip.destination_profile.theme,"winter");
  const args={p_trip:id,p_rows:[{client_id:"new",title:"Garden",category:"attractions",date:"2032-01-02",notes:"",tags:[]}],p_transports:[],p_dates:null,p_checklist:[],p_theme:"woodland",p_version:s.trip.version,p_content_version:Number(s.trip.content_version),p_replace:false};
  const bad=await supabase.rpc("ew_commit_plan_with_theme",{...args,p_transports:[{from:"new",to:"missing",mode:"bus"}]});assert(bad.error);
  assert.deepEqual(await fresh(id),s);
  const saved=await supabase.rpc("ew_commit_plan_with_theme",args);assert.equal(saved.error,null);
  const after=await fresh(id);assert.equal(after.entries.length,2);assert.equal(after.trip.destination_profile.theme,"woodland");
  assert((await supabase.rpc("ew_commit_plan_with_theme",args)).error);
  currentUser=C;assert((await service.call("set_trip_theme",{...change,operation_id:operation(),expected_version:after.trip.version})).isError);
  currentUser=A;await db.exec("reset role; truncate elsewhere_private.mcp_usage");
});

test("MCP sharing, document edits and checklist reviews retain access boundaries",async()=>{
  currentUser=A;delegated=false;
  const id=(await run("create_trip",{operation_id:operation(),name:"Access test",destinations:"Kyoto",start_date:"2032-02-01",end_date:"2032-02-03",timezone:"Asia/Tokyo",cover_mode:"illustration"})).id;
  const state=await run("get_itinerary_share",{trip_id:id});assert.equal(state.enabled,false);assert.equal(state.sharing_version,0);
  const args={operation_id:operation(),trip_id:id,expected_sharing_version:0,enabled:true};
  const enabled=await run("set_itinerary_sharing",args);assert(enabled.read_only_url);assert(enabled.join_approval_required);
  assert.deepEqual(await run("set_itinerary_sharing",args),enabled);
  assert.equal((await run("get_itinerary_share",{trip_id:id})).sharing_version,enabled.sharing_version);
  assert((await service.call("set_itinerary_sharing",{...args,operation_id:operation(),enabled:false})).isError);
  const raw=(await supabase.rpc("ew_itinerary_share",{p_trip:id})).data;
  await db.exec("reset role");await db.query("select set_config('request.jwt.claim.sub','',false),set_config('request.jwt.claims','{}',false)");
  const guest=(await db.query("select public.ew_request_shared_join($1,$2,$3) as value",[raw.slug,"a".repeat(64),"Guest"])).rows[0].value;
  const people=await run("get_trip_people",{trip_id:id});assert.equal(people.guests.length,1);
  await run("review_guest_request",{operation_id:operation(),trip_id:id,request_id:people.guests[0].id,approve:true});
  await db.exec("reset role");await db.query("select set_config('request.jwt.claim.sub','',false),set_config('request.jwt.claims','{}',false)");
  const shared=(await db.query("select public.ew_shared_itinerary($1,$2) as value",[raw.slug,"a".repeat(64)])).rows[0].value;
  assert(!('expenses' in shared));assert(!('documents' in shared));assert(!('participants' in shared));
  const doc=(await supabase.rpc("ew_register_document",{p_trip:id,p_data:{filename:"Ticket.pdf",mime:"application/pdf",byte_size:5,kind:"tickets",private:true}})).data;
  await db.exec("reset role");await db.query("update public.documents set status='ready' where id=$1",[doc.id]);
  let own=(await run("list_documents",{trip_id:id,include_my_private:true})).documents[0];
  const edit={operation_id:operation(),trip_id:id,document_id:own.id,expected_version:own.version,filename:"Train ticket.pdf"};
  const changed=await run("update_document",edit);assert.equal(changed.document.filename,"Train ticket.pdf");assert.equal(changed.document.private,true);
  assert(!JSON.stringify(await run("update_document",edit)).includes('drive_file'));
  assert.equal((await run("list_documents",{trip_id:id})).documents.length,0);
  const p=(await supabase.rpc("ew_save_place",{p_trip:id,p_data:{title:"Station",category:"other",tags:[]}})).data;
  await run("link_documents",{operation_id:operation(),trip_id:id,kind:"place",target_id:p,expected_attachment_version:0,document_ids:[own.id]});
  let snapshot=await fresh(id),target=snapshot.places.find(x=>x.id===p);
  const detach={operation_id:operation(),trip_id:id,kind:"place",target_id:p,expected_attachment_version:target.attachment_version,document_ids:[own.id]};
  await run("unlink_documents",detach);await run("unlink_documents",detach);
  assert.equal((await run("list_documents",{trip_id:id,include_my_private:true})).documents[0].attachments.length,0);
  const invite=await run("get_invitation",{trip_id:id});
  const enabledInvite=await run("enable_invitation",{operation_id:operation(),trip_id:id,expected_invitation_version:invite.invitation_version});
  assert(enabledInvite.enabled);
  await run("save_checklist",{operation_id:operation(),trip_id:id,title:"Book train"});
  const item=(await run("get_checklist",{trip_id:id})).items[0];
  const review=await run("prepare_removal",{operation_id:operation(),trip_id:id,action:"remove_record",kind:"checklist",record_id:item.id,expected_version:item.version});
  delegated=true;assert((await supabase.rpc("ew_mcp_review",{p_request:review.review_id,p_decision:"confirm"})).error);
  delegated=false;assert.equal((await supabase.rpc("ew_mcp_review",{p_request:review.review_id,p_decision:"confirm"})).data.status,"completed");
  assert.equal((await run("get_checklist",{trip_id:id})).items.length,0);
  currentUser=C;assert((await service.call("get_trip_people",{trip_id:id})).isError);assert((await service.call("get_itinerary_share",{trip_id:id})).isError);
  currentUser=A;await db.exec("reset role; truncate elsewhere_private.mcp_usage");
});


test("trip roles enforce add/edit versus admin actions across direct RPCs, MCP and files",async()=>{
  currentUser=A;delegated=false;await db.exec("reset role;truncate elsewhere_private.mcp_usage");
  const id=(await run("create_trip",{operation_id:operation(),name:"Role boundaries",destinations:"Kyoto",start_date:"2033-01-01",end_date:"2033-01-03",timezone:"Asia/Tokyo",cover_mode:"illustration"})).id;
  const code=(await run("get_invitation",{trip_id:id})).code;
  currentUser=B;assert.equal((await supabase.rpc("ew_join_trip",{p_code:code})).data.status,"joined");
  const memberService=createTripService({supabase,user:{id:B},siteUrl:"https://planner.example"});
  const memberCall=async(name,args)=>{const r=await memberService.call(name,args);if(r.isError)throw new Error(r.structuredContent.error);return r.structuredContent;};
  assert.equal((await memberCall("get_trip_permissions",{trip_id:id})).role,"user");
  assert.equal((await memberCall("get_trip",{trip_id:id})).permissions.can_delete,false);
  let snapshot=await fresh(id);assert.equal(snapshot.participants.find(p=>p.user_id===A).role,"admin");assert.equal(snapshot.participants.find(p=>p.user_id===B).role,"user");
  const place=(await memberCall("save_place",{operation_id:operation(),trip_id:id,title:"Station",category:"other"})).id;
  await memberCall("save_stop",{operation_id:operation(),trip_id:id,place_id:place,date:"2033-01-01",notes:"Arrival"});
  snapshot=await fresh(id);const visit=snapshot.entries[0];
  await memberCall("save_stop",{operation_id:operation(),trip_id:id,entry_id:visit.id,expected_version:visit.version,notes:"Updated arrival"});
  const expense=await memberCall("save_expense",{operation_id:operation(),trip_id:id,title:"Lunch",amount:"100",payer_id:B,method:"equal",shares:[{user_id:A,value:"1"},{user_id:B,value:"1"}],date:"2033-01-01"});
  assert(expense.id);
  snapshot=await fresh(id);const append={p_trip:id,p_rows:[{client_id:"ai1",title:"Garden",category:"attractions",date:"2033-01-02",notes:"",tags:[],lat:35,lng:135}],p_transports:[],p_dates:null,p_checklist:[],p_theme:"woodland",p_version:snapshot.trip.version,p_content_version:Number(snapshot.trip.content_version),p_replace:false};
  const appended=await supabase.rpc("ew_commit_ai_plan",append);assert.equal(appended.error,null);assert.equal((await fresh(id)).entries.length,2);
  snapshot=await fresh(id);assert.equal((await supabase.rpc("ew_commit_ai_plan",{...append,p_replace:true,p_version:snapshot.trip.version,p_content_version:Number(snapshot.trip.content_version)})).error.code,"42501");
  const forbidden=async(name,args)=>{const r=await supabase.rpc(name,args);assert(r.error,name);assert.equal(r.error.code,"42501",name);};
  await forbidden("ew_set_deleted",{p_trip:id,p_kind:"expenses",p_id:expense.id,p_version:1,p_deleted:true});
  await forbidden("ew_invitation",{p_trip:id,p_rotate:true,p_version:1});
  await forbidden("ew_itinerary_share",{p_trip:id,p_enabled:true});
  await forbidden("ew_preview_trip_reset",{p_trip:id,p_scope:"all"});
  await forbidden("ew_commit_plan_replacement",{p_trip:id,p_rows:[]});
  snapshot=await fresh(id);
  await forbidden("ew_save_trip_design",{p_trip:id,p_version:snapshot.trip.version,p_data:{...snapshot.trip,archived:true}});
  await forbidden("ew_remove_member",{p_trip:id,p_user:A,p_version:snapshot.participants.find(p=>p.user_id===A).version});
  await forbidden("ew_set_member_role",{p_trip:id,p_user:B,p_version:snapshot.participants.find(p=>p.user_id===B).version,p_role:"admin"});
  const task=(await supabase.rpc("ew_save_checklist",{p_trip:id,p_data:{title:"Pack"}})).data;
  await forbidden("ew_save_checklist",{p_trip:id,p_id:task,p_version:1,p_data:{deleted:true}});
  const blocked=await memberService.call("prepare_removal",{operation_id:operation(),trip_id:id,action:"remove_record",kind:"entries",record_id:visit.id,expected_version:2});assert(blocked.isError);assert.match(blocked.structuredContent.error,/admin/);
  const shared=(await supabase.rpc("ew_register_document",{p_trip:id,p_data:{filename:"Booking.pdf",mime:"application/pdf",byte_size:5,kind:"bookings",private:false}})).data;
  const privateDoc=(await supabase.rpc("ew_register_document",{p_trip:id,p_data:{filename:"My ID.pdf",mime:"application/pdf",byte_size:5,kind:"ids",private:true}})).data;
  await db.exec("reset role");await db.query("update public.documents set status='ready' where id=any($1::uuid[])",[[shared.id,privateDoc.id]]);
  await db.query("select set_config('request.jwt.claim.sub','',false)");await db.exec("set role service_role");
  await assert.rejects(()=>db.query("select public.ew_drive_service('claim',$1,$2,$3)",[B,shared.id,{operation:"delete",lease_id:operation()}]),e=>e.code==="42501");
  assert((await db.query("select public.ew_drive_service('claim',$1,$2,$3) as value",[B,privateDoc.id,{operation:"delete",lease_id:operation()}])).rows[0].value);
  currentUser=A;snapshot=await fresh(id);assert(!snapshot.documents.some(d=>d.id===privateDoc.id));
  const fileReview=await run("prepare_removal",{operation_id:operation(),trip_id:id,action:"remove_record",kind:"documents",record_id:shared.id,expected_version:snapshot.documents.find(d=>d.id===shared.id).version});
  assert.equal((await supabase.rpc("ew_mcp_review",{p_request:fileReview.review_id,p_decision:"confirm"})).data.status,"completed");
  currentUser=B;await as();const uploads=(await db.query("select id,removed_from_trip from public.documents where uploader_id=$1",[B])).rows;
  assert(uploads.some(d=>d.id===shared.id && d.removed_from_trip));assert(uploads.some(d=>d.id===privateDoc.id));
  currentUser=A;await db.exec("reset role;truncate elsewhere_private.mcp_usage");
});

test("admin transfer, removal reviews and rejoining keep an owner and preserve history",async()=>{
  currentUser=A;delegated=false;
  const id=(await run("create_trip",{operation_id:operation(),name:"Party control",destinations:"Kyoto",start_date:"2033-02-01",end_date:"2033-02-03",timezone:"Asia/Tokyo",cover_mode:"illustration"})).id;
  const code=(await run("get_invitation",{trip_id:id})).code;
  for(const person of[B,C]){currentUser=person;assert.equal((await supabase.rpc("ew_join_trip",{p_code:code})).data.status,"joined");}
  currentUser=A;let snapshot=await fresh(id),a=snapshot.participants.find(p=>p.user_id===A),b=snapshot.participants.find(p=>p.user_id===B);
  assert((await supabase.rpc("ew_leave_trip",{p_trip:id})).error);
  assert((await supabase.rpc("ew_set_member_role",{p_trip:id,p_user:A,p_version:a.version,p_role:"user"})).error);
  const promote={operation_id:operation(),trip_id:id,user_id:B,expected_version:b.version,role:"admin"};
  assert.equal((await run("set_member_role",promote)).role,"admin");await run("set_member_role",promote);
  const staleReview=await run("prepare_removal",{operation_id:operation(),trip_id:id,action:"reset_itinerary"});
  currentUser=C;const expenseResponse=await createTripService({supabase,user:{id:C},siteUrl:"https://planner.example"}).call("save_expense",{operation_id:operation(),trip_id:id,title:"Cab",amount:"100",date:"2033-02-01",payer_id:C,method:"equal",shares:[{user_id:A,value:"1"},{user_id:C,value:"1"}]});
  assert(!expenseResponse.isError,expenseResponse.structuredContent.error);const expense=expenseResponse.structuredContent.id;
  currentUser=B;const adminService=createTripService({supabase,user:{id:B},siteUrl:"https://planner.example"});
  const adminCall=async(name,args)=>{const r=await adminService.call(name,args);if(r.isError)throw new Error(r.structuredContent.error);return r.structuredContent;};
  const settlement=await adminCall("record_settlement",{operation_id:operation(),trip_id:id,from_id:A,to_id:C,amount:"5"});
  const reversal=await adminCall("prepare_removal",{operation_id:operation(),trip_id:id,action:"remove_record",kind:"settlements",record_id:settlement.id,expected_version:1});
  assert.equal((await supabase.rpc("ew_mcp_review",{p_request:reversal.review_id,p_decision:"confirm"})).data.status,"completed");
  assert.equal((await fresh(id)).settlements.find(row=>row.id===settlement.id).deleted,true);
  snapshot=await fresh(id);a=snapshot.participants.find(p=>p.user_id===A);const c=snapshot.participants.find(p=>p.user_id===C);
  await adminCall("set_member_role",{operation_id:operation(),trip_id:id,user_id:A,expected_version:a.version,role:"user"});
  currentUser=A;assert.equal((await supabase.rpc("ew_mcp_review",{p_request:staleReview.review_id,p_decision:"confirm"})).error.code,"42501");
  currentUser=B;const remove={operation_id:operation(),trip_id:id,user_id:C,expected_version:c.version};
  const review=await adminCall("remove_trip_member",remove);assert.equal(review.status,"needs_user_confirmation");assert(review.review_url);
  delegated=true;assert((await supabase.rpc("ew_mcp_review",{p_request:review.review_id,p_decision:"confirm"})).error);delegated=false;
  assert.equal((await supabase.rpc("ew_mcp_review",{p_request:review.review_id,p_decision:"confirm"})).data.status,"completed");
  snapshot=await fresh(id);assert.equal(snapshot.participants.find(p=>p.user_id===C).active,false);assert(snapshot.expenses.some(e=>e.id===expense));
  currentUser=C;assert((await supabase.rpc("ew_snapshot",{p_trip:id})).error);assert.match((await supabase.rpc("ew_join_trip",{p_code:code})).data.error,/newly generated/);
  await as();assert.equal((await db.query("select * from public.expenses where trip_id=$1",[id])).rows.length,0);
  assert.equal((await db.query("select user_id from public.participants where trip_id=$1",[id])).rows.length,1);
  currentUser=B;const share=(await supabase.rpc("ew_itinerary_share",{p_trip:id,p_enabled:true})).data;
  currentUser=C;assert.equal((await supabase.rpc("ew_request_shared_join",{p_token:share.slug})).data.status,"pending");
  currentUser=B;snapshot=await fresh(id);assert.equal((await supabase.rpc("ew_review_join",{p_trip:id,p_request:snapshot.requests[0].id,p_approve:true})).error,null);
  snapshot=await fresh(id);const rejoined=snapshot.participants.find(p=>p.user_id===C);assert.equal(rejoined.active,true);assert.equal(rejoined.role,"user");assert.equal(rejoined.removed_at,null);
  assert((await supabase.rpc("ew_leave_trip",{p_trip:id})).error);
  a=snapshot.participants.find(p=>p.user_id===A);await adminCall("set_member_role",{operation_id:operation(),trip_id:id,user_id:A,expected_version:a.version,role:"admin"});
  assert.equal((await supabase.rpc("ew_leave_trip",{p_trip:id})).error,null);
  currentUser=C;assert.match((await supabase.rpc("ew_leave_trip",{p_trip:id})).error.message,/Settle/);
  currentUser=A;await run('record_settlement',{operation_id:operation(),trip_id:id,from_id:A,to_id:C,amount:'50'});
  currentUser=C;assert.equal((await supabase.rpc("ew_leave_trip",{p_trip:id})).error,null);
  currentUser=B;assert.equal((await supabase.rpc("ew_join_trip",{p_code:code})).data.status,"joined");assert.equal((await fresh(id)).participants.find(p=>p.user_id===B).role,"user");
  currentUser=A;await db.exec("reset role;truncate elsewhere_private.mcp_usage");
});

test("SharePenny link locks the source and prevents native finance writes and credential reads",async()=>{
  currentUser=A;delegated=false;await db.exec('reset role;truncate elsewhere_private.mcp_usage');
  const id=(await run('create_trip',{operation_id:operation(),name:'Linked source',destinations:'Hampi',start_date:'2031-01-01',end_date:'2031-01-03',timezone:'Asia/Kolkata',cover_mode:'illustration'})).id;
  const expense=await run('save_expense',{trip_id:id,operation_id:operation(),title:'Old native expense',amount:'10',payer_id:A,shares:[{user_id:A}]});
  let s=await fresh(id);
  assert((await supabase.rpc('ew_sharepenny_service',{p_action:'link',p_actor:A,p_data:{trip_id:id,group_id:'source-group',version:s.trip.version}})).error);
  await assert.rejects(()=>db.query('select * from elsewhere_private.sharepenny_accounts'),e=>e.code==='42501');
  await db.exec('reset role');
  await db.query('select public.ew_sharepenny_service($1,$2,$3)',['link',A,{trip_id:id,group_id:'source-group',version:s.trip.version}]);
  s=await fresh(id);assert.equal(s.trip.expense_provider,'sharepenny');assert.equal(s.expenses.length,0);
  assert((await supabase.rpc('ew_save_expense',{p_trip:id,p_data:{title:'Parallel',date:'2031-01-01',payer_id:A,currency:'INR',original_minor:100,rate:'1',method:'equal',split_input:[{user_id:A}]}})).error);
  await db.exec('reset role');
  await assert.rejects(()=>db.query('update public.expenses set title=$1 where id=$2',['Changed',expense.id]),/uses SharePenny/);
  await assert.rejects(()=>db.query('update public.trips set sharepenny_group_id=$1 where id=$2',['different',id]),/Use Expense settings to review and confirm unlinking this SharePenny group/);
  await assert.rejects(()=>db.query('select public.ew_sharepenny_service($1,$2,$3)',['link',A,{trip_id:id,group_id:'other-group',version:s.trip.version}]),/permanently linked/);
  // MCP reads and writes go to the source API, even though the native snapshot is empty.
  const calls=[],source=createTripService({supabase,user:{id:A},siteUrl:'https://planner.example',sharepennyApi:async(action,data)=>{calls.push({action,data});return action==='ledger'?{group:{currency:'INR'},expenses:[],settlements:[],currencies:['INR'],totals:{INR:1200},matches:{[A]:'self'},balances:{INR:{self:0}},transfers:[]}:{id:'new-source-record'};}});
  let result=await source.call('save_expense',{trip_id:id,operation_id:operation(),title:'Source meal',amount:'12',payer_id:'self',shares:[{user_id:'self'}]});
  assert(!result.isError,JSON.stringify(result));assert.equal(calls.at(-1).action,'save_expense');assert.equal(calls.at(-1).data.data.amount,1200);
  result=await source.call('save_expense',{trip_id:id,operation_id:operation(),title:'Exact unsupported',amount:'12',payer_id:'self',method:'exact',shares:[{user_id:'self',value:'12'}]});assert(result.isError);
  const preview=(await supabase.rpc('ew_preview_trip_reset',{p_trip:id,p_scope:'all'})).data;
  assert.equal((await supabase.rpc('ew_reset_trip',{p_trip:id,p_scope:'all',p_token:preview.token})).error,null);
  assert.equal((await fresh(id)).trip.sharepenny_group_id,'source-group');
});

test("SharePenny account connection completes, reconnects and matches trip members",async()=>{
  currentUser=A;delegated=false;await db.exec('reset role;truncate elsewhere_private.mcp_usage');
  const id=(await run('create_trip',{operation_id:operation(),name:'Connection flow',destinations:'Hampi',start_date:'2031-01-01',end_date:'2031-01-03',timezone:'Asia/Kolkata',cover_mode:'illustration'})).id;
  await db.exec('reset role');
  // The mock client and trusted service share one connection. Restore its role
  // after asynchronous MCP usage recording, just as a new service request does.
  const call=async(action,actor,data={})=>{await Promise.all([...backgroundTasks]);await db.exec('reset role');return(await db.query('select public.ew_sharepenny_service($1,$2,$3) as value',[action,actor,data])).rows[0].value;};
  const challenge='a'.repeat(43);
  async function connect(uid='source-alex'){
    const request=await call('start',A,{challenge});
    assert.equal((await call('request',null,request)).user_id,A);
    assert.equal((await call('status',A,request)).status,'pending');
    await assert.rejects(()=>call('status',B,request),error=>error.code==='42501');
    await call('approve',null,{...request,challenge,firebase_uid:uid,display_name:'Alex',email:'alex@example.test',token_cipher:'encrypted-fixture'});
    assert.equal((await call('status',A,request)).status,'approved');
    assert.equal((await call('claim',A,{...request,challenge})).connected,true);
    assert.equal((await call('status',A,request)).status,'claimed');
    await assert.rejects(()=>call('claim',A,{...request,challenge}),/Reopen/);
    assert.equal((await db.query('select token_cipher from elsewhere_private.sharepenny_requests where id=$1',[request.id])).rows[0].token_cipher,null);
  }
  await connect();
  assert.equal((await call('account',A)).firebase_uid,'source-alex');
  assert.deepEqual(await call('people',A,{trip_id:id}),{[A]:'source-alex'});
  const version=(await db.query('select version from public.trips where id=$1',[id])).rows[0].version;
  await call('link',A,{trip_id:id,group_id:'connection-group',version});
  await connect();
  await connect('different-account');
  assert.equal((await call('account',A)).firebase_uid,'different-account');
  assert.equal((await db.query('select sharepenny_group_id from public.trips where id=$1',[id])).rows[0].sharepenny_group_id,'connection-group');
  await connect();
  await call('disconnect',A);
  assert.equal((await call('account',A)).token_cipher,null);
  await as();
  await assert.rejects(()=>db.query('select public.ew_sharepenny_service($1,$2,$3)',['account',A,{}]),error=>error.code==='42501');
  await db.exec('reset role');
});

test('shared documents read in the background, paginate and retain current access boundaries', async()=>{
  currentUser=A;delegated=true;await db.exec('reset role;truncate elsewhere_private.mcp_usage');
  try{
    const id=(await run('create_trip',{operation_id:operation(),name:'Document reader',destinations:'Pune',start_date:'2031-01-01',end_date:'2031-01-02',timezone:'Asia/Kolkata',cover_mode:'illustration'})).id;
    const doc=(await supabase.rpc('ew_register_document',{p_trip:id,p_data:{filename:'Existing booking.pdf',mime:'application/pdf',byte_size:5,kind:'bookings',private:false}})).data;
    await db.exec('reset role');await db.query("update public.documents set status='ready' where id=$1",[doc.id]);
    await db.query("insert into public.participants(trip_id,user_id,active,role) values($1,$2,true,'user')",[id,B]);
    const gateway=async(t,action,data={})=>{await db.exec('reset role;set role service_role');return (await db.query('select public.ew_document_read_service($1,$2,$3) as value',[t,action,data])).rows[0].value;};
    const text='Booking AB123. Paid INR 1200. Hotel check-in 14:00.\n'.repeat(500);
    let preparations=0,lastToken;
    documentPreparation=async token=>{
      preparations++;lastToken=token;assert.equal(token.length,64);
      assert((await supabase.rpc('ew_document_read_service',{p_token:token,p_action:'authorize'})).error);
      assert.equal((await gateway(token,'authorize')).user_id,currentUser);
      await assert.rejects(()=>gateway('0'.repeat(64),'authorize'),/expired/i);
      await assert.rejects(()=>gateway(token,'save',{text,method:'drive',pages:1,truncated:false}),/unknown/i);
      assert.equal((await gateway(token,'save',{text,method:'drive',pages:null,truncated:false})).status,'ready');
    };
    const first=await service.call('read_trip_document',{trip_id:id,document_id:doc.id,limit:40});
    assert(!first.isError,first.structuredContent?.error);assert.equal(first.structuredContent.status,'ready');assert.equal(first.structuredContent.text,text.slice(0,40));
    assert.equal(first.structuredContent.pages,null);assert.equal(first.structuredContent.method,'drive');
    assert.equal(first.structuredContent.next_offset,40);assert.equal(first.structuredContent.total_characters,text.length);
    assert(!first._meta);assert(!('prepare_url' in first.structuredContent));assert(!JSON.stringify(first).includes(lastToken));assert.equal(preparations,1);
    await assert.rejects(()=>gateway(lastToken,'authorize'),/expired/i);
    assert.equal((await run('read_trip_document',{trip_id:id,document_id:doc.id,offset:40,limit:40})).text,text.slice(40,80));assert.equal(preparations,1);
    currentUser=B;assert.equal((await run('read_trip_document',{trip_id:id,document_id:doc.id})).status,'ready');assert.equal(preparations,1);
    currentUser=C;assert((await service.call('read_trip_document',{trip_id:id,document_id:doc.id})).isError);assert.equal(preparations,1);
    currentUser=A;await db.exec('reset role');await db.query('update public.documents set private=true where id=$1',[doc.id]);
    assert.equal((await db.query('select count(*)::int as n from elsewhere_private.document_text where document_id=$1',[doc.id])).rows[0].n,0);
    assert((await service.call('read_trip_document',{trip_id:id,document_id:doc.id})).isError);assert.equal(preparations,1);
    await db.exec('reset role');await db.query('update public.documents set private=false where id=$1',[doc.id]);
    currentUser=B;const pending=(await supabase.rpc('ew_begin_document_read',{p_trip:id,p_document:doc.id})).data;
    await db.exec('reset role');await db.query('update public.participants set active=false where trip_id=$1 and user_id=$2',[id,B]);
    await assert.rejects(()=>gateway(pending.read_token,'authorize'),/access/i);
    assert((await service.call('read_trip_document',{trip_id:id,document_id:doc.id})).isError);
    currentUser=A;const expired=(await supabase.rpc('ew_begin_document_read',{p_trip:id,p_document:doc.id})).data;
    await db.exec('reset role');await db.query("update elsewhere_private.document_read_sessions set expires_at=now()-interval '1 second' where document_id=$1",[doc.id]);
    await assert.rejects(()=>gateway(expired.read_token,'authorize'),/expired/i);
    documentPreparation=async token=>{await gateway(token,'save',{text,method:'drive',pages:null,truncated:true});throw new Error('Response lost after the concurrent preparation completed');};
    assert.equal((await run('read_trip_document',{trip_id:id,document_id:doc.id})).truncated,true,'A successful concurrent extraction is reused after a response error');
    await as();await assert.rejects(()=>db.query('select * from elsewhere_private.document_text'),e=>e.code==='42501');
    await db.exec('reset role;set role anon');await assert.rejects(()=>db.query('select public.ew_read_document_text($1,$2)',[id,doc.id]),e=>e.code==='42501');
  }finally{documentPreparation=null;currentUser=A;delegated=false;await db.exec('reset role;truncate elsewhere_private.mcp_usage');}
});

test('trip departure keeps source memberships independent, checks personal balances and supports deleted-group recovery',async()=>{
  currentUser=A;delegated=false;await db.exec('reset role;truncate elsewhere_private.join_attempts,elsewhere_private.mcp_usage');
  const id=(await run('create_trip',{operation_id:operation(),name:'Independent membership',destinations:'Pune',start_date:'2034-01-01',end_date:'2034-01-03',timezone:'Asia/Kolkata',cover_mode:'illustration'})).id;
  const code=(await run('get_invitation',{trip_id:id})).code;
  for(const user of[B,C]){currentUser=user;assert.equal((await supabase.rpc('ew_join_trip',{p_code:code})).data.status,'joined');}
  currentUser=B;
  const member=createTripService({supabase,user:{id:B},siteUrl:'https://planner.example'});
  const expense=await member.call('save_expense',{operation_id:operation(),trip_id:id,title:'Dinner',amount:'100',payer_id:B,method:'equal',shares:[{user_id:B},{user_id:C}]});assert(!expense.isError);
  currentUser=A;let s=await fresh(id);await run('set_member_role',{operation_id:operation(),trip_id:id,user_id:B,expected_version:s.participants.find(p=>p.user_id===B).version,role:'admin'});
  assert.equal((await supabase.rpc('ew_leave_trip',{p_trip:id})).error,null,'Settled traveller leaves while other people owe');
  currentUser=C;assert.match((await supabase.rpc('ew_leave_trip',{p_trip:id})).error.message,/Settle/);
  currentUser=B;s=await fresh(id);const gid='independent-source';
  const trusted=async(name,args)=>{await db.exec('reset role;set role service_role');const keys=Object.keys(args);return (await db.query(`select public.${name}(${keys.map((key,i)=>`${key}=>$${i+1}`).join(',')}) as value`,Object.values(args))).rows[0].value;};
  await trusted('ew_sharepenny_service',{p_action:'link',p_actor:B,p_data:{trip_id:id,group_id:gid,version:s.trip.version}});
  s=await fresh(id);currentUser=C;
  assert.match((await supabase.rpc('ew_leave_trip',{p_trip:id})).error.message,/Check your SharePenny/);
  const args={p_actor:C,p_trip:id,p_group:gid,p_version:s.trip.version,p_member_version:s.participants.find(p=>p.user_id===C).version,p_revision:'1:0'};
  assert.equal((await supabase.rpc('ew_authorise_sharepenny_departure',args)).error.code,'42501');
  await trusted('ew_authorise_sharepenny_departure',args);
  await db.exec('reset role');await db.query("update elsewhere_private.sharepenny_departures set expires_at=now()-interval '1 second' where trip_id=$1",[id]);
  assert((await supabase.rpc('ew_leave_trip',{p_trip:id})).error);
  await trusted('ew_authorise_sharepenny_departure',args);
  assert.equal((await supabase.rpc('ew_leave_trip',{p_trip:id})).error,null);
  currentUser=B;s=await fresh(id);
  assert.equal(s.trip.sharepenny_group_id,gid);assert.equal(s.participants.find(p=>p.user_id===C).active,false);
  assert((await supabase.rpc('ew_leave_trip',{p_trip:id})).error,'Last admin still cannot leave');
  const recover={p_actor:B,p_trip:id,p_group:gid,p_version:s.trip.version,p_operation:operation(),p_reason:'deleted'};
  assert.equal((await supabase.rpc('ew_recover_sharepenny_group',recover)).error.code,'42501');
  await assert.rejects(()=>trusted('ew_recover_sharepenny_group',{...recover,p_actor:C}),e=>e.code==='42501');
  await assert.rejects(()=>trusted('ew_recover_sharepenny_group',{...recover,p_version:1}),e=>e.code==='PT409');
  assert.equal((await trusted('ew_recover_sharepenny_group',recover)).recovered,true);
  assert.equal((await trusted('ew_recover_sharepenny_group',recover)).recovered,true,'Database retry does not clear new records again');
  s=await fresh(id);assert.equal(s.trip.expense_provider,'elsewhere');assert.equal(s.trip.sharepenny_group_id,null);
  await db.exec('reset role');const old=(await db.query('select deleted,base_minor from public.expenses where id=$1',[expense.structuredContent.id])).rows[0];
  assert.equal(old.deleted,true);assert.equal(Number(old.base_minor),10000);
  assert.equal((await db.query("select count(*)::int as n from public.change_log where trip_id=$1 and entity='expense_provider'",[id])).rows[0].n,2);
  currentUser=A;delegated=false;await db.exec('reset role;truncate elsewhere_private.mcp_usage');
});

test('removed people rejoin as users only with an invitation generated after removal',async()=>{
  currentUser=A;delegated=false;await db.exec('reset role;truncate elsewhere_private.join_attempts,elsewhere_private.mcp_usage');
  const id=(await run('create_trip',{operation_id:operation(),name:'Fresh invitation',destinations:'Pune',start_date:'2034-02-01',end_date:'2034-02-02',timezone:'Asia/Kolkata',cover_mode:'illustration'})).id;
  let invite=(await supabase.rpc('ew_invitation',{p_trip:id})).data;const oldCode=invite.code;
  currentUser=B;assert.equal((await supabase.rpc('ew_join_trip',{p_code:oldCode})).data.status,'joined');
  currentUser=A;let s=await fresh(id);assert.equal((await supabase.rpc('ew_remove_member',{p_trip:id,p_user:B,p_version:s.participants.find(p=>p.user_id===B).version})).error,null);
  currentUser=B;assert.match((await supabase.rpc('ew_join_trip',{p_code:oldCode})).data.error,/predates/);
  currentUser=A;
  invite=(await supabase.rpc('ew_invitation',{p_trip:id,p_enabled:false,p_version:invite.version})).data;
  invite=(await supabase.rpc('ew_invitation',{p_trip:id,p_enabled:true,p_version:invite.version})).data;
  currentUser=B;assert.match((await supabase.rpc('ew_join_trip',{p_code:oldCode})).data.error,/predates/,'Re-enabling the same code does not undo removal');
  currentUser=A;invite=(await supabase.rpc('ew_invitation',{p_trip:id,p_rotate:true,p_version:invite.version})).data;
  currentUser=B;assert.equal((await supabase.rpc('ew_join_trip',{p_code:invite.code})).data.status,'joined');
  s=await fresh(id);const person=s.participants.find(p=>p.user_id===B);assert.equal(person.role,'user');assert.equal(person.active,true);assert.equal(person.removed_at,null);
  assert.equal(s.participants.filter(p=>p.user_id===B).length,1);
  currentUser=A;await db.exec('reset role;truncate elsewhere_private.mcp_usage');
});

test.after(async () => { await db.close(); });
