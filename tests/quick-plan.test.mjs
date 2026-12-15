import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const url = async (name, replacements = {}) => {
  let s = await readFile(
    new URL(`../public/js/${name}.js`, import.meta.url),
    "utf8",
  );
  for (const [name, value] of Object.entries(replacements))
    s = s.replaceAll(`from "./${name}.js"`, `from "${value}"`);
  return `data:text/javascript;base64,${Buffer.from(s).toString("base64")}`;
};
const domain = await url("domain");
const jsonModule = await url("plan-json");
const datesModule = await url("plan-dates", { domain });
const checklistModule = await url("checklist", { domain });
const { cleanPlanReply } = await import(jsonModule);
const q = await import(
  await url("quick-plan", {
    domain,
    "trip-context": await url("trip-context"),
    checklist: checklistModule,
    "plan-json": jsonModule,
    "plan-dates": datesModule,
  })
);
const { planPayload } = await import(await url("plan-payload"));
const maps = `data:text/javascript;base64,${Buffer.from('export async function searchPlaces(){throw Error("Inject search in tests");}').toString("base64")}`;
const { confidentPlanMatch, createPlanLocator } = await import(
  await url("plan-places", { maps })
);
const trip = {
  name: "Test",
  destinations: "Kyoto, Japan",
  start_date: "2026-11-14",
  end_date: "2026-11-18",
  timezone: "Asia/Tokyo",
};
const stop = (id, title = "Dallasi") => ({
  id,
  day: 1,
  title,
  category: "attractions",
  time: "17:00",
  duration: 60,
  end_day: null,
  end_time: null,
  timezone: null,
  notes: "Visit for sunset",
  tags: ["Sunset", "Photography"],
  location_hint: "Kyoto, Japan",
});
const format = (stops, transports = []) =>
  JSON.stringify({ format: q.PLAN_FORMAT, stops, transports });
test("AI prompt requires exact JSON, clean names, context, tags and separate journeys", () => {
  const p = q.buildAiBrief(trip);
  for (const text of [
    "exactly ONE valid JSON object",
    "no headings",
    "Dallasi",
    "location_hint",
    '"lat":null,"lng":null',
    "website pins these directly without searches",
    "TRANSPORTS",
    "do not invent",
  ])
    assert(p.includes(text));
  assert(!p.includes("Day 1: Start"));
});
test("structured replies preserve names, tags, notes, dates, stays and transport references", () => {
  const data = q.parseQuickPlan(
    format(
      [
        stop("s1", "Go to Dallasi"),
        {
          ...stop("s2", "Sea Glass House"),
          category: "stays",
          day: 1,
          end_day: 3,
          end_time: "10:30",
        },
      ],
      [
        {
          from: "s1",
          to: "s2",
          mode: "bus",
          service: "Evening bus",
          departure_day: 1,
          departure_time: "18:00",
          arrival_day: 1,
          arrival_time: "19:00",
          departure_timezone: null,
          arrival_timezone: null,
          notes: "Keep ticket handy",
        },
      ],
    ),
    trip,
    { structuredOnly: true },
  );
  assert.equal(data.rows[0].title, "Dallasi");
  assert(data.rows[0].notes.includes("Visit for sunset"));
  assert.deepEqual(data.rows[0].tags, ["Sunset", "Photography"]);
  assert.equal(data.rows[1].arrival_date, "2026-11-16");
  assert.equal(data.transports[0].departure_date, "2026-11-14");
  assert.equal(data.transports[0].notes, "Keep ticket handy");
  assert.equal(data.transports[0].departure_timezone, "Asia/Tokyo");
});
test("prose remains available for typing; AI prose, malformed JSON, invalid times and wrong references fail clearly", () => {
  assert.equal(
    q.parseQuickPlan("Day 1 go to Dallasi then visit Museum at 5 pm", trip)
      .rows[0].title,
    "Dallasi",
  );
  assert.throws(
    () =>
      q.parseQuickPlan("Day 1 visit Dallasi", trip, { structuredOnly: true }),
    /JSON/,
  );
  assert.throws(() => q.parseQuickPlan('{"stops":', trip), /JSON/);
  assert.throws(
    () => q.parseQuickPlan(format([{ ...stop("s1"), time: "5 pm" }]), trip),
    /HH:MM/,
  );
  assert.throws(
    () => q.parseQuickPlan(format([stop("s1"), stop("s1")]), trip),
    /unique id/,
  );
  assert.throws(
    () =>
      q.parseQuickPlan(
        format([stop("s1")], [{ from: "s1", to: "missing", mode: "bus" }]),
        trip,
      ),
    /different stop ids/,
  );
  assert.throws(
    () => q.parseQuickPlan(format([{ ...stop("s1"), lat: 4 }]), trip),
    /both lat and lng/,
  );
});
test("AI coordinates survive parsing and payloads without a place-search call", async () => {
  const data=q.parseQuickPlan(format([{...stop("s1"),lat:35,lng:135},{...stop("s2"),lat:0,lng:0}]),trip,{structuredOnly:true});
  const locator=createPlanLocator({search:async()=>{throw new Error("Provided pins must not trigger a lookup");}});
  for(const row of data.rows){
    await locator.find(row);
    assert.equal(row._pin.message,"AI-provided pin");
  }
  assert.equal(locator.requests,0);
  assert.deepEqual(planPayload(data.rows).map(({lat,lng})=>[lat,lng]),[[35,135],[0,0]]);
  assert(!JSON.stringify(planPayload(data.rows)).includes("AI-provided pin"));
  assert.deepEqual(q.parseQuickPlan(format([stop("legacy")]),trip).rows.map(({lat,lng})=>[lat,lng]),[[null,null]]);
  for(const pin of [{lat:91,lng:0},{lat:0,lng:-181},{lat:"35",lng:135},{lat:true,lng:135}])
    assert.throws(()=>q.parseQuickPlan(format([{...stop("invalid"),...pin}]),trip),/invalid coordinates/);
  assert.throws(()=>q.parseQuickPlan(format([{...stop("partial"),lat:null,lng:135}]),trip),/both lat and lng/);
});
test("matching requires exact names and every location part; branches and country mismatches remain unpinned", () => {
  const good = {
    title: "Dallasi",
    lat: 35,
    lng: 135,
    locality: ["Kyoto", "Japan"],
    confidence: 1,
  };
  assert.equal(confidentPlanMatch("Dallasi", "Kyoto, Japan", [good]), good);
  assert.equal(confidentPlanMatch("Dallasi", "Kyoto, India", [good]), null);
  assert.equal(
    confidentPlanMatch("Dallasi", "Kyoto, Japan", [
      { ...good, title: "Dallasi Hotel" },
    ]),
    null,
  );
  assert.equal(
    confidentPlanMatch("Dallasi", "Kyoto, Japan", [
      good,
      { ...good, lat: 35.01 },
    ]),
    null,
  );
  assert.equal(confidentPlanMatch("Dallasi", "", [good]), null);
  assert.equal(confidentPlanMatch("Dallasi", "Japan", [good]), null);
});
test("lookups reuse duplicate queries, cap unique requests, and stop after quota/provider failure", async () => {
  let calls = 0;
  const locator = createPlanLocator({
    search: async () => {
      calls++;
      return [];
    },
  });
  for (let i = 0; i < 4; i++)
    await locator.find(
      { ...stop("s1"), title: "Dallasi" },
      new AbortController().signal,
    );
  assert.equal(calls, 1);
  for (let i = 0; i < 30; i++)
    await locator.find(
      { title: `Place ${i}`, location_hint: "Kyoto, Japan" },
      new AbortController().signal,
    );
  assert.equal(calls, 20);
  let failed = 0;
  const fail = createPlanLocator({
    search: async () => {
      failed++;
      throw Error("quota");
    },
  });
  await fail.find({ title: "Place one", location_hint: "Kyoto, Japan" });
  await fail.find({ title: "Place two", location_hint: "Kyoto, Japan" });
  assert.equal(failed, 1);
  await fail.find({ title: "Unnamed lunch", location_hint: "" });
  assert.equal(failed, 1);
});
test("payload omits provider labels/hints, preserves pins and metadata, and shares places across repeated independent visits", () => {
  const rows = q.parseQuickPlan(format([stop("s1"), stop("s2")]), trip).rows;
  rows[0].lat = rows[1].lat = 35;
  rows[0].lng = rows[1].lng = 135;
  rows[1].tags = ["Beach"];
  rows[0]._pin = { candidates: [{ label: "Private street address" }] };
  const payload = planPayload(rows);
  assert.equal(payload[0].place_ref, payload[1].place_ref);
  assert.notEqual(payload[0].client_id, payload[1].client_id);
  assert.deepEqual(payload[0].tags, ["Sunset", "Photography", "Beach"]);
  assert.equal(payload[0].lat, 35);
  assert(!JSON.stringify(payload).includes("location_hint"));
  assert(!JSON.stringify(payload).includes("Private street address"));
});

test("calendar dates adjust the trip while undated/legacy plans keep defaults", () => {
  const body = {
    format: q.PLAN_FORMAT,
    start_date: "2027-01-10",
    end_date: "2027-01-13",
    stops: [
      { ...stop("a"), day: undefined, date: "2027-01-10" },
      {
        ...stop("b", "Hotel"),
        day: undefined,
        date: "2027-01-10",
        end_date: "2027-01-13",
        category: "stays",
      },
    ],
    transports: [],
  };
  const parsed = q.parseQuickPlan(JSON.stringify(body), trip);
  assert.deepEqual(parsed.tripDates, {
    start_date: "2027-01-10",
    end_date: "2027-01-13",
  });
  assert.equal(parsed.rows[0].date, "2027-01-10");
  assert.equal(parsed.rows[1].arrival_date, "2027-01-13");
  assert.equal(
    q.parseQuickPlan(format([stop("legacy")]), trip).tripDates,
    null,
  );
  assert.equal(
    q.parseQuickPlan(
      format([{ ...stop("unknown"), day: null, date: null }]),
      trip,
    ).rows[0].date,
    null,
  );
  assert.throws(
    () =>
      q.parseQuickPlan(
        JSON.stringify({ ...body, start_date: "2027-02-30" }),
        trip,
      ),
    /YYYY-MM-DD/,
  );
});
test("clipboard smart quotes, mixed quotes, HTML quotes, Unicode spacing and fences preserve names and note punctuation", () => {
  const notes =
    "Try “house roast”, then meet at O’Reilly’s café. Read “A”, “B”.";
  const native = format([{ ...stop("s1"), notes }]);
  for (const text of [
    native.replaceAll('"', "”"),
    native.replaceAll('"', "“"),
    native.replaceAll('"', "’"),
    native.replaceAll('"', "&quot;"),
    native.replace('"format"', "“format”"),
    "\u200b```json\n" + native.replaceAll('":', '":\u00a0') + "\n```",
  ]) {
    const parsed = q.parseQuickPlan(text, trip);
    assert.equal(parsed.rows[0].title, "Dallasi");
    assert.equal(parsed.rows[0].notes, notes);
  }
});
test("copied HTML indentation and Markdown line endings import without altering quoted notes", () => {
  const notes =
    'Keep literal &#x20; and &quot;, use "exit B", file C:\\tickets\\qr.png.\nCheck the QR code.';
  const body = {
    format: q.PLAN_FORMAT,
    stops: [{ ...stop("s1"), notes }],
    transports: [],
  };
  const native = JSON.stringify(body, null, 2);
  const copied = (source, entity) =>
    source
      .split("\n")
      .map(
        (line) =>
          line.replace(/^ +/, (indent) => entity + indent.slice(1)) + "\\  ",
      )
      .join("\n");
  for (const text of [
    copied(native, "&#x20;"),
    copied(native, "&#32;"),
    copied(native, "&nbsp;"),
    `&#x20;\n\`\`\`json\\\n${copied(native, "&#x20;")}\n\`\`\`\n&#32;`,
  ]) {
    const parsed = q.parseQuickPlan(text, trip, { structuredOnly: true });
    assert.equal(parsed.rows[0].title, "Dallasi");
    assert.equal(parsed.rows[0].notes, notes);
    assert(
      parsed.warnings.some((warning) =>
        /Copied formatting was cleaned up/.test(warning),
      ),
    );
  }
  const smartNotes = "Try “house roast”; literal &#x20; stays in this note.";
  body.stops[0].notes = smartNotes;
  const mixed = copied(
    JSON.stringify(body, null, 2).replaceAll('"', "”"),
    "&#x20;",
  );
  assert.equal(
    q.parseQuickPlan(mixed, trip, { structuredOnly: true }).rows[0].notes,
    smartNotes,
  );
  assert.throws(
    () =>
      q.parseQuickPlan(copied(native, "&#x20;").slice(0, -12), trip, {
        structuredOnly: true,
      }),
    /complete JSON/,
  );
});
test("the reported partial ChatGPT paste is cleaned visibly without inventing a complete plan", () => {
  const partial = [
    "{\\",
    '&#x20; "format": "elsewhere-plan-v2",\\',
    '&#x20; "start_date": "2027-01-13",\\',
    '&#x20; "stops": [\\',
    "&#x20;   {\\",
    '&#x20;     "id": "s1",\\',
    '&#x20;     "duration": null,\\',
  ].join("\n");
  const cleaned = cleanPlanReply("```javascript\n" + partial + "\n```");
  assert(!cleaned.includes("&#x20;"));
  assert(!/\\[ \t]*(?:\n|$)/.test(cleaned));
  assert(cleaned.includes('  "start_date": "2027-01-13",'));
  assert(cleaned.endsWith('      "duration": null,'));
  assert.throws(
    () => q.parseQuickPlan(cleaned, trip, { structuredOnly: true }),
    /complete JSON/,
  );
  const complete = format([stop("s1")]);
  assert.equal(
    q.parseQuickPlan("```json\n" + complete + "\n```", trip, {
      structuredOnly: true,
    }).rows[0].title,
    "Dallasi",
  );
});
test("routine walking remains context, hotel transfers remain connections, and trip destination can supply lookup context", async () => {
  const data = q.parseQuickPlan(
    format(
      [stop("a"), stop("b", "Museum")],
      [
        {
          from: "a",
          to: "b",
          mode: "walk",
          departure_day: 1,
          arrival_day: 1,
          notes: "Use the river path",
        },
      ],
    ),
    trip,
  );
  assert.equal(data.transports.length, 0);
  assert(data.rows[1].notes.includes("river path"));
  assert(q.buildAiBrief(trip).includes("Every hotel change needs a transfer"));
  let query;
  const locator = createPlanLocator({
    destination: "Kyoto, Japan",
    search: async (text) => {
      query = text;
      return [
        {
          title: "Dallasi",
          aliases: ["Dallasi"],
          lat: 35,
          lng: 135,
          areas: ["Kyoto"],
          countries: ["Japan", "JP"],
          locality: ["Kyoto", "Japan"],
          confidence: 0.7,
        },
      ];
    },
  });
  const result = await locator.find({ title: "Dallasi" });
  assert.equal(query, "Dallasi, Kyoto, Japan");
  assert.equal(result.match.lat, 35);
});


test("AI themes are explicit, validated and backwards compatible", () => {
  for (const theme of ["classic","tropical","alpine","urban","woodland","desert","countryside","heritage","winter"]) {
    const result=q.parseQuickPlan(JSON.stringify({format:q.PLAN_FORMAT,theme,stops:[stop("s1")]}),trip);
    assert.equal(result.theme,theme);
    assert(q.buildAiBrief(trip).includes(theme));
  }
  assert.equal(q.parseQuickPlan(format([stop("s1")]),trip).theme,null);
  assert.throws(()=>q.parseQuickPlan(JSON.stringify({format:q.PLAN_FORMAT,theme:"automatic",stops:[stop("s1")]}),trip),/supported trip theme/);
});
