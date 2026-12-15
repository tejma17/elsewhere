import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { DemoStore } from "../public/js/store.js";
import { createGuestPlans, createPlanningSession, guestPlanPayload } from "../public/js/guest-plans.js";
import { parseQuickPlan } from "../public/js/quick-plan.js";
globalThis.crypto ||= webcrypto;
globalThis.location = { pathname: "/", search: "" };
const storage = () => {
  const data = new Map();
  return { getItem:key=>data.get(key)||null, setItem:(key,value)=>data.set(key,value) };
};
const details = { name:"Browser trip",destinations:"Kyoto",start_date:"2031-01-01",end_date:"2031-01-03",timezone:"Asia/Tokyo",currency:"INR",tags:[],maps_enabled:false };

test("guest planning starts empty, persists edits/imports and restores the same browser trip", async () => {
  const disk = storage(), local = createGuestPlans(DemoStore, {storage:disk});
  assert.deepEqual(await local.listTrips(), []);
  const id = await local.createTrip(details);
  await local.commitPlan(id,[{client_id:"stop",title:"Temple",category:"attractions",date:"2031-01-02",notes:"Go early",tags:["Heritage"]}]);
  const s = await local.snapshot(id);
  await local.saveEntry(id,{...s.entries[0],visited:true},s.entries[0]);
  const restored = createGuestPlans(DemoStore,{storage:disk});
  const again = await restored.snapshot(id);
  assert.equal(again.entries[0].visited,true);
  assert.equal(again.places[0].title,"Temple");
  assert.equal(again._guest,true);
  assert.equal((await restored.listTrips()).length,1);
  const payload = guestPlanPayload(again);
  assert(!Object.hasOwn(payload,"documents"));
  assert(!Object.hasOwn(payload,"expenses"));
  await assert.rejects(()=>restored.upload(),/Sign in/);
  await assert.rejects(()=>restored.saveExpense(),/Sign in/);
  await assert.rejects(()=>restored.rpc("anything"),/Sign in/);
});

test("failed browser storage does not claim an edit was saved", async () => {
  const disk=storage(), local=createGuestPlans(DemoStore,{storage:disk});
  const id=await local.createTrip(details), s=await local.snapshot(id);
  disk.setItem=()=>{throw new Error("quota");};
  await assert.rejects(()=>local.saveTrip(id,{...s.trip,name:"Lost edit"},s.trip.version),/storage is full/);
  assert.equal((await local.snapshot(id)).trip.name,details.name);
});

test("AI-provided pins persist through a browser-plan import and reload",async()=>{
  const disk=storage(),local=createGuestPlans(DemoStore,{storage:disk}),trip={...details,maps_enabled:true};
  const id=await local.createTrip(trip);
  const draft=parseQuickPlan(JSON.stringify({format:"elsewhere-plan-v2",stops:[{id:"pin",date:trip.start_date,title:"Temple",category:"attractions",notes:"Morning visit",lat:35,lng:135}]}),trip,{structuredOnly:true});
  await local.commitPlan(id,draft.rows);
  const saved=await createGuestPlans(DemoStore,{storage:disk}).snapshot(id);
  assert.equal(saved.places[0].lat,35);assert.equal(saved.places[0].lng,135);
});

test("sign-in save retries reuse the frozen operation, keep local work on failure and remove it only after success", async () => {
  const disk=storage(), local=createGuestPlans(DemoStore,{storage:disk});
  const id=await local.createTrip(details), calls=[];
  const remote={user:{id:"account"},async rpc(name,args){calls.push(structuredClone(args));if(calls.length===1)throw new Error("Failed to fetch");return "saved-trip";}};
  const session=createPlanningSession(remote,local);
  await session.syncLocalPlans();
  assert(session.localSyncError);
  assert(local.snapshots.has(id));
  await assert.rejects(()=>local.saveDay(id,details.start_date,{notes:"Changed",timezone:details.timezone},1),/waiting to save/);
  await session.syncLocalPlans();
  assert.deepEqual(calls[0],calls[1]);
  assert.equal(session.syncedTrip(id),"saved-trip");
  assert.equal(session.localSyncError,"");
  assert.equal(local.snapshots.size,0);
  assert.equal(createGuestPlans(DemoStore,{storage:disk}).snapshots.size,0);
});

test("another tab observes an already saved plan instead of creating a second trip", async () => {
  const disk=storage(), first=createGuestPlans(DemoStore,{storage:disk});
  const id=await first.createTrip(details), second=createGuestPlans(DemoStore,{storage:disk});
  let calls=0;
  const remote={user:{id:"same-account"},async rpc(){calls++;return "cloud-copy";}};
  await createPlanningSession(remote,first).syncLocalPlans();
  const otherSession=createPlanningSession(remote,second);
  await otherSession.syncLocalPlans();
  assert.equal(calls,1);
  assert.equal(otherSession.syncedTrip(id),"cloud-copy");
  assert.equal(second.snapshots.size,0);
});
