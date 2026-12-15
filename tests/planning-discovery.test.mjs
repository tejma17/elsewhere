import test from "node:test";
import assert from "node:assert/strict";
import { planTripDiscovery } from "../mcp/planning-discovery.mjs";
import { parseQuickPlan } from "../public/js/quick-plan.js";

test("a new planning request asks about timing, group and travel before producing a draft", () => {
  const result = planTripDiscovery({ destination: "Dalhousie" });
  assert.equal(result.stage, "ask_questions");
  assert.equal(result.questions.length, 3);
  assert.deepEqual(result.questions.map((q) => q.fields), [["timing"], ["group"], ["origin", "outbound_return"]]);
  assert(result.questions[0].question.includes("how many days"));
  assert(result.next_action.includes("native interactive question/form tool"));
  assert(result.next_action.includes("If native controls are unavailable"));
  assert(result.next_action.includes("actual route, season, budget and comfort"));
  assert(!/volvo/i.test(result.next_action));
  assert(!result.instructions);
  assert.equal(result.capabilities.saves_data, false);
});

test("known answers are reused and the next batch covers comfort, stays, food and interests", () => {
  const result = planTripDiscovery({ destination: "Dalhousie", timing: "4 days in December; flexible dates", group: "4 friends", origin: "Delhi", outbound_return: "No booking; recommend comfortable overnight bus options" });
  assert.equal(result.questions.length, 3);
  assert.deepEqual(result.questions.map((q) => q.fields), [["budget", "travel_style"], ["stays"], ["food", "interests"]]);
  assert.equal(result.known_preferences.timing, "4 days in December; flexible dates");
  assert(!result.questions.some((q) => q.fields.includes("timing")));
});

const complete = { destination: "Dalhousie", timing: "4 days; dates undecided", group: "4 friends", origin: "Delhi", outbound_return: "Recommend options", budget: "INR 12000 each excluding travel", travel_style: "Comfortable and relaxed", stays: "Suggest areas, not booked", food: "Mixed vegetarian and non-vegetarian", interests: "Nature and walks" };
test("enough context unlocks research guidance without inventing calendar dates or writing data", () => {
  const result = planTripDiscovery(complete);
  assert.equal(result.stage, "ready_to_research");
  assert.deepEqual(result.questions, []);
  assert(result.instructions.includes("operator/service"));
  assert(result.instructions.includes("Copy & paste into elsewhere"));
  assert(result.instructions.includes("Google sign-in and connected MCP required"));
  const pasteExample = result.instructions.match(/```json\n([\s\S]*?)\n```/);
  assert(pasteExample, "The planning guide provides the website's paste contract");
  const parsed = parseQuickPlan(pasteExample[1], {start_date:"2030-01-01",end_date:"2030-01-04",timezone:"Asia/Kolkata"}, {structuredOnly:true});
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0].title, "Place name");
  assert.equal(parsed.rows[0].date, null);
  assert(result.saving_reference);
  assert(!result.existing_trip);
  assert(!result.trip_id);
});

test("explicit skip and quick-draft preferences are respected without pretending missing facts were answered", () => {
  const dayTrip = planTripDiscovery({ ...complete, stays: undefined, skipped: ["stays"] });
  assert.equal(dayTrip.questions.length, 0);
  assert.deepEqual(dayTrip.deferred_fields, ["stays"]);
  const quick = planTripDiscovery({ destination: "Kyoto", draft_with_assumptions: true });
  assert.equal(quick.stage, "draft_with_assumptions");
  assert.deepEqual(quick.known_preferences, { destination: "Kyoto" });
  assert(quick.remaining_fields.includes("group"));
  const destinationMissing = planTripDiscovery({ draft_with_assumptions: true });
  assert.equal(destinationMissing.stage, "ask_questions");
  assert.equal(destinationMissing.questions.length, 1);
});

test("an explicitly selected existing trip supplies its dates and destination, never a guessed party", () => {
  const result = planTripDiscovery({}, { id: "chosen", destinations: "Hampi", start_date: "2030-01-01", end_date: "2030-01-03", timezone: "Asia/Kolkata" });
  assert.equal(result.known_preferences.destination, "Hampi");
  assert(result.known_preferences.timing.includes("2030-01-03"));
  assert(result.questions.some((q) => q.fields.includes("group")));
  assert(!result.questions.some((q) => q.fields.includes("timing")));
  assert.equal(result.existing_trip.id, "chosen");
  assert(!("conversation_history" in planTripDiscovery({ conversation_history: "never return this", passport: "never return this" }).known_preferences));
});
