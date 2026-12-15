import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { normalizeChecklistItem, parseChecklist, checklistMove, checklistReminderAt } from "../public/js/checklist.js";
import { parseQuickPlan, buildAiBrief } from "../public/js/quick-plan.js";
import { checklistView } from "../public/js/checklist-view.js";
import { createReminderHandler } from "../supabase/functions/checklist-reminders/handler.mjs";
globalThis.crypto ??= webcrypto;
const trip = { start_date:"2031-01-01", end_date:"2031-01-03", timezone:"Asia/Kolkata", destinations:"Kyoto" };

test("optional checklist dates and timezone-aware reminder offsets keep preparation before a trip", () => {
  const plain=normalizeChecklistItem({title:" Pack "},trip.timezone);
  assert.equal(plain.title,"Pack"); assert.equal(plain.due_date,null); assert.equal(checklistReminderAt(plain),null);
  const task=normalizeChecklistItem({title:"Book train",due_date:"2030-12-10",due_time:"09:30",remind_before_minutes:1440},trip.timezone);
  assert.equal(new Date(checklistReminderAt(task)).toISOString(),"2030-12-09T04:00:00.000Z");
  assert.equal(checklistReminderAt({...task,completed:true}),null);
  assert.throws(()=>normalizeChecklistItem({title:"Book",remind_before_minutes:0},trip.timezone),/date and time/);
  assert.throws(()=>normalizeChecklistItem({title:"Book",due_time:"12:00oops"},trip.timezone),/valid checklist time/);
  assert.throws(()=>normalizeChecklistItem({title:"Book",due_date:"2031-03-09",due_time:"02:30",timezone:"America/New_York"}),/clocks change/);
  assert.throws(()=>parseChecklist([{title:"Pack",secret:"extra"}],trip.timezone),/unsupported/);
});
test("reordering preserves completion/reminders and rejects stale target IDs", () => {
  const rows=[{id:"a",position:0,completed:true},{id:"b",position:1,remind_before_minutes:60},{id:"c",position:2}];
  const moved=checklistMove(rows,"c","a");
  assert.deepEqual(moved.map(x=>x.id),["c","a","b"]); assert.equal(moved[1].completed,true); assert.equal(moved[2].remind_before_minutes,60);
  assert.deepEqual(rows.map(x=>x.id),["a","b","c"]);
  assert.throws(()=>checklistMove(rows,"missing"),/changed/);
});
test("AI plans carry a distinct priority-ordered checklist and safely display user text", () => {
  const reply={format:"elsewhere-plan-v2",stops:[{id:"s1",title:"Temple",date:"2031-01-01",category:"attractions"}],checklist:[{title:"Book train",priority:"high",due_date:"2030-12-01"},{title:"Pack"}]};
  const draft=parseQuickPlan(JSON.stringify(reply),trip,{structuredOnly:true,fixedTripDates:true});
  assert.equal(draft.rows.length,1); assert.equal(draft.checklist.length,2); assert.equal(draft.checklist[0].due_date,"2030-12-01");
  assert(buildAiBrief(trip).includes("CHECKLIST"));
  const html=checklistView({trip,checklist:[{...draft.checklist[0],id:"a",position:0,title:'<img src=x onerror="evil()">'}]});
  assert(!html.includes('<img src=x')); assert(html.includes("&lt;img"));
});
test("cron worker authenticates before storage, sends bounded jobs and retires expired subscriptions", async () => {
  const calls=[], notices=[];
  const handler=createReminderHandler({secret:"test-only",supabaseUrl:"https://example.test",serviceKey:"test-only",fetcher:async(url,opts)=>{
    const name=url.split("/").at(-1),args=JSON.parse(opts.body); calls.push({name,args});
    return Response.json(name==="ew_claim_checklist_reminders" ? [{id:"job1",trip_id:"trip",item_id:"item",revision:"rev",title:"Book train",subscription:{endpoint:"gone"}},{id:"job2",trip_id:"trip",item_id:"item2",revision:"rev",title:"Pack",subscription:{endpoint:"ready"}}] : null);
  },send:async(sub,payload)=>{if(sub.endpoint==="gone")throw {response:{status:410}};notices.push(payload);}});
  assert.equal((await handler(new Request("https://example.test",{method:"POST"}))).status,401); assert.equal(calls.length,0);
  const response=await handler(new Request("https://example.test",{method:"POST",headers:{Authorization:"Bearer test-only"}}));
  assert.deepEqual(await response.json(),{processed:2,sent:1,failed:1});
  assert.equal(calls.find(c=>c.args.p_id==="job1").args.p_gone,true);
  assert.equal(calls.find(c=>c.args.p_id==="job2").args.p_success,true);
  assert.equal(notices[0].body,"Pack"); assert(!("subscription" in notices[0]));
});
