import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const url = (text) => `data:text/javascript;base64,${Buffer.from(text).toString("base64")}`;
const domain = url(await readFile(new URL("../public/js/domain.js", import.meta.url), "utf8"));
const source = (await readFile(new URL("../public/js/home-trips.js", import.meta.url), "utf8")).replace('from "./domain.js"', `from "${domain}"`);
const { homeTrip, firstDayAgenda, homeDayDetails } = await import(url(source));
const { todayAgenda } = await import(domain);
const { dashboard } = await import("../public/js/views.js");
const now = new Date("2026-10-29T18:30:00Z");
const trip = (id, start, end, other = {}) => ({ id, start_date: start, end_date: end, timezone: "Asia/Kolkata", archived: false, ...other });

test("Home picks one active journey, then the nearest upcoming, using each trip timezone", () => {
  const trips = [trip("past", "2026-10-01", "2026-10-10"), trip("far", "2026-12-01", "2026-12-04"), trip("near", "2026-11-01", "2026-11-03"), trip("older", "2026-10-20", "2026-11-01"), trip("current", "2026-10-30", "2026-11-02"), trip("archived", "2026-10-30", "2026-11-03", {archived:true})];
  const original = structuredClone(trips);
  assert.equal(homeTrip(trips, now).id, "current");
  assert.equal(homeTrip(trips.filter((t) => !["current", "older"].includes(t.id)), now).id, "near");
  assert.equal(homeTrip(trips.filter((t) => ["past", "archived"].includes(t.id)), now), null);
  assert.equal(homeTrip([], now), null);
  assert.equal(homeTrip([trip("west", "2026-10-30", "2026-11-02", {timezone:"America/Los_Angeles"})], now).id, "west");
  assert.deepEqual(trips, original);
});

test("first day and expanded details retain notes, stays, active people and date-line travel", () => {
  const snapshot = { trip: trip("t", "2026-11-01", "2026-11-05"),
    places: [{id:"cafe",title:"Cafe",category:"food"},{id:"hotel",title:"Hotel",category:"stays"}],
    entries: [{id:"late",place_id:"cafe",date:"2026-11-01",time:"17:00",position:2}, {id:"early",place_id:"cafe",date:"2026-11-01",time:"09:00",position:1}, {id:"removed",place_id:"cafe",date:"2026-11-01",deleted:true}, {id:"stay",place_id:"hotel",date:"2026-11-01",arrival_date:"2026-11-03",position:3}, {id:"done",place_id:"cafe",date:"2026-11-02",visited:true}],
    days:[{date:"2026-11-02",notes:"Keep the morning free"}], participants:[{active:true,display_name:"Alex"},{active:false,display_name:"Sam"}],
    transports:[{id:"west",departure_date:"2026-11-02",arrival_date:"2026-11-01"},{id:"deleted",departure_date:"2026-11-02",arrival_date:"2026-11-02",deleted:true}] };
  assert.deepEqual(firstDayAgenda(snapshot).rows.map((r) => r.entry.id), ["early","late","stay"]);
  const detail = homeDayDetails(snapshot, "2026-11-02");
  assert.equal(detail.total, 3); assert.equal(detail.visited, 1);
  assert.equal(detail.notes, "Keep the morning free");
  assert.equal(detail.stays[0].place.title, "Hotel");
  assert.equal(detail.people.length, 1);
  assert.equal(detail.transports[0].id, "west");
});

test("today retains every unvisited stop, including elapsed times and repeated places", () => {
  const snapshot = {
    trip: trip("t", "2026-10-28", "2026-10-31"),
    places: [{ id: "cafe", title: "Cafe", category: "food" }],
    days: [],
    entries: ["08:00", "11:30", "13:00", "14:00", "15:00", "16:00", null].map((time, i) => ({
      id: `stop-${i}`, place_id: "cafe", date: "2026-10-29", time,
      duration: 60, position: i,
    })),
  };
  snapshot.entries.push(
    { ...snapshot.entries[0], id: "visited", visited: true },
    { ...snapshot.entries[0], id: "deleted", deleted: true },
    { ...snapshot.entries[0], id: "tomorrow", date: "2026-10-30" },
  );
  const original = structuredClone(snapshot);
  const agenda = todayAgenda(snapshot, new Date("2026-10-29T06:30:00Z"));
  assert.equal(agenda.rows.length, 7);
  assert.equal(agenda.rows[0].entry.id, "stop-1");
  assert.equal(agenda.rows.find((row) => row.entry.id === "stop-0").detail, "Still to visit");
  assert.equal(agenda.rows.at(-1).label, "Any time");
  assert(!agenda.rows.some((row) => ["visited", "deleted", "tomorrow"].includes(row.entry.id)));
  assert.deepEqual(snapshot, original);
});

const homeSnapshot = () => ({
  trip: trip("home", "2026-11-05", "2026-11-07", {
    name: "Coastal break", destinations: "Andaman", currency: "INR", inr_rate: 1,
    maps_enabled: false,
  }),
  places: [
    { id: "beach", title: "First-day beach", category: "nature" },
    { id: "hotel", title: "First-night stay", category: "stays" },
    { id: "cafe", title: "Today’s cafe", category: "food" },
  ],
  entries: [
    { id: "first", place_id: "beach", date: "2026-11-05", time: "09:00", position: 0 },
    { id: "stay", place_id: "hotel", date: "2026-11-05", position: 1 },
    { id: "today", place_id: "cafe", date: "2026-11-06", time: "11:00", position: 0 },
  ],
  days: [{ date: "2026-11-05", notes: "First-day packing note" }],
  participants: [{ active: true }, { active: true }],
  expenses: [{ base_minor: 123400 }],
  transports: [{ departure_date: "2026-11-05", arrival_date: "2026-11-05", service: "Morning ferry", mode: "ferry" }],
});
const renderHome = (snapshot, instant, row = {}) => dashboard(
  [snapshot.trip], "all", [], [{ trip: snapshot.trip, snapshot, ...row }], new Date(instant), false,
);

test("Home shows trip details until three calendar days before departure in the trip timezone", () => {
  const snapshot = homeSnapshot();
  const far = renderHome(snapshot, "2026-11-01T18:29:59Z");
  for (const detail of ["Coastal break", "Andaman", "Trip total", "1,234", "3 days", "2 travellers"])
    assert(far.includes(detail), `Missing trip detail: ${detail}`);
  for (const hidden of ["ongoing-agenda", "First-day beach", "First-night stay", "First-day packing note", "Morning ferry", "stops visited", "home-trip-more"])
    assert(!far.includes(hidden), `First-day detail shown too early: ${hidden}`);

  for (const instant of ["2026-11-01T18:30:00Z", "2026-11-03T18:30:00Z"]) {
    const near = renderHome(snapshot, instant);
    for (const visible of ["A look at your first day", "First-day beach", "First-night stay", "First-day packing note", "Morning ferry"])
      assert(near.includes(visible), `Missing first-day detail: ${visible}`);
  }

  const ongoing = renderHome(snapshot, "2026-11-06T06:00:00Z");
  assert(ongoing.includes("Remaining today"));
  assert(ongoing.includes("Today’s cafe"));
  assert(!ongoing.includes("First-day beach"));
});

test("Far-away trips do not show itinerary loading, error or empty states", () => {
  const snapshot = homeSnapshot();
  for (const row of [
    { snapshot: null, loading: true },
    { snapshot: null, unavailable: true },
    { snapshot: { ...snapshot, entries: [] } },
  ]) {
    const html = renderHome(snapshot, "2026-11-01T12:00:00Z", row);
    assert(html.includes("Coastal break"));
    assert(!html.includes("ongoing-agenda"));
    assert(!html.includes("ongoing-plan-status"));
  }
});
