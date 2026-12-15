import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const moduleUrl = (source) => `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
const domain = moduleUrl(await readFile(new URL("../public/js/domain.js", import.meta.url), "utf8"));
const icons = moduleUrl(await readFile(new URL("../public/js/icons.js", import.meta.url), "utf8"));
const transport = moduleUrl((await readFile(new URL("../public/js/transport.js", import.meta.url), "utf8")).replace('from "./domain.js"', `from "${domain}"`).replace('from "./icons.js"', `from "${icons}"`));
const source = (await readFile(new URL("../public/js/map-routes.js", import.meta.url), "utf8")).replace('from "./domain.js"', `from "${domain}"`).replace('from "./transport.js"', `from "${transport}"`);
const { mapPlaces, mapDayRoutes, navigationLinks } = await import(moduleUrl(source));
const snapshot = () => ({
  trip: { start_date: "2026-11-01", end_date: "2026-11-03" }, days: [], transports: [],
  places: Array.from({ length: 8 }, (_, id) => ({ id: `p${id}`, title: `Place ${id}`, category: "attractions", lat: 35 + id / 100, lng: 135 })),
  entries: Array.from({ length: 6 }, (_, id) => ({ id: `e${id}`, place_id: `p${id}`, date: `2026-11-0${1 + Math.floor(id / 2)}`, position: id % 2 })).reverse(),
});
test("daily routes preserve visit order, never cross dates, and leave Ideas as pins only", () => {
  const s = snapshot(), routes = mapDayRoutes(s);
  assert.equal(mapPlaces(s, "all").length, 8);
  assert.deepEqual(routes.map((route) => [route.label, route.places.map((place) => place.id)]), [
    ["Day 1", ["p0", "p1"]], ["Day 2", ["p2", "p3"]], ["Day 3", ["p4", "p5"]],
  ]);
  const markup = navigationLinks(routes);
  assert.equal((markup.match(/class="small map-day-route"/g) || []).length, 3);
  assert(!markup.includes("leg "));
  assert.deepEqual(mapDayRoutes(s, "2026-11-02").map((route) => route.label), ["Day 2"]);
  assert.equal(mapDayRoutes(s, "unscheduled").length, 0);
  s.places[1].deleted = true; s.places[3].lat = null;
  assert.deepEqual(mapDayRoutes(s)[0].places.map((place) => place.id), ["p0"]);
  assert.deepEqual(mapDayRoutes(s)[1].places.map((place) => place.id), ["p2"]);
});
test("long days retain one day group with mobile-safe parts; continuing stays appear on their own day", () => {
  const s = snapshot();
  s.entries.forEach((entry, index) => { entry.date = "2026-11-01"; entry.position = index; });
  let markup = navigationLinks(mapDayRoutes(s));
  assert.equal((markup.match(/<details /g) || []).length, 1);
  assert.match(markup, /Day 1/); assert.match(markup, /Part 2/);
  s.places[6].category = "stays";
  s.entries.push({ id: "stay", place_id: "p6", date: "2026-11-01", arrival_date: "2026-11-03", position: -1 });
  assert.deepEqual(mapDayRoutes(s, "2026-11-02")[0].places.map((place) => place.id), ["p6"]);
  s.entries.push({ id: "extra", place_id: "p7", date: "2026-11-04", position: 0 });
  assert.match(mapDayRoutes(s).at(-1).label, /^Extra date/);
});
