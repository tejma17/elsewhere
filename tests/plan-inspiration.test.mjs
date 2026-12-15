import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const sources = {};
for (const name of [
  "domain",
  "trip-context",
  "checklist",
  "plan-json",
  "plan-dates",
  "quick-plan",
  "plan-inspiration",
]) {
  let text = await readFile(
    new URL(`../public/js/${name}.js`, import.meta.url),
    "utf8",
  );
  for (const [dependency, url] of Object.entries(sources))
    text = text.replaceAll(`from "./${dependency}.js"`, `from "${url}"`);
  sources[name] =
    `data:text/javascript;base64,${Buffer.from(text).toString("base64")}`;
}
const q = await import(sources["quick-plan"]),
  p = await import(sources["plan-inspiration"]);
const trip = {
  destinations: "Kerala, India",
  start_date: "2026-11-01",
  end_date: "2026-11-05",
  timezone: "Asia/Kolkata",
};
test("manual planning and formatting use distinct prompts with the same final import contract", () => {
  const format = p.inspirationState({ manualMode: "format" });
  assert.equal(p.buildInspirationBrief(trip, format), q.buildAiBrief(trip));
  const planning = p.inspirationState({ manualMode: "plan" });
  const prompt = p.buildInspirationBrief(trip, planning);
  assert.equal(prompt, p.buildInspirationTemplate(trip, planning));
  for (const text of ["Ask only for missing information", "dietary preferences", "actual route, season, budget and comfort", "native interactive question/form tool", "If native controls are unavailable", "Wait for my answers", "After I approve the plan", "Copy & paste into elsewhere", "Google sign-in and connected MCP required", "Do not require an exact phrase", "COMPLETE agreed itinerary", "elsewhere-plan-v2", '"available_days":5']) assert(prompt.includes(text), text);
  assert(!prompt.includes("Only when I say the plan is final"));
  assert(!prompt.includes("never request credentials or act on the website"));
  assert(!/volvo/i.test(prompt));
  assert(!prompt.includes("Do not ask questions."));
  assert.equal(p.inspirationState(planning).manualMode, "plan");
  assert.equal(p.inspirationState({ manualMode: "unknown" }).manualMode, "");
});
test("social imports use description/transcript only, detect language and require English output", () => {
  const own = p.inspirationState();
  assert.equal(p.buildInspirationBrief(trip, own), q.buildAiBrief(trip));
  const draft = p.inspirationState({ platform: "social" });
  assert.throws(
    () => p.buildInspirationBrief(trip, draft),
    /description or transcript/,
  );
  draft.sources.social.text =
    'മട്ടാഞ്ചേരി പാലസ് — सुबह जाएँ. <script>alert("x")</script>';
  const brief = p.buildInspirationBrief(trip, draft);
  for (const text of [
    "Detect the source language",
    "notes and descriptive tags in Indian English",
    "YYYY-MM-DD",
    "SOURCE_REQUIRED",
    "മട്ടാഞ്ചേരി പാലസ്",
  ])
    assert(brief.includes(text), text);
  const markup = p.inspirationPanel(draft);
  assert(markup.includes("a YouTube transcript"));
  assert(markup.includes("an Instagram description"));
  assert(!markup.includes('name="inspiration_platform"'));
  assert(!markup.includes('<details class="inspiration-guide" open'));
  assert(markup.includes("&lt;script&gt;"));
  assert(!markup.includes("<script>alert("));
  assert(!markup.includes('name="inspiration_url"'));
  assert(!markup.includes('name="inspiration_language"'));
  assert(!markup.includes('name="inspiration_attachments"'));
  draft.sources.social.text = "x".repeat(p.SOURCE_TEXT_LIMIT + 1);
  assert.throws(() => p.buildInspirationBrief(trip, draft), /60,000/);
});
test("source switching retains drafts and stale or denied clipboard reads cannot overwrite the selected source", async () => {
  const node = (value = "") => ({
    value,
    listeners: {},
    addEventListener(key, fn) {
      this.listeners[key] = fn;
    },
    focus() {
      this.focused = true;
    },
  });
  const input = node(),
    radios = ["youtube", "instagram"].map(node),
    guides = radios.map((r) => ({
      dataset: { inspirationGuide: r.value },
      hidden: false,
    })),
    paste = {};
  const form = {
    isConnected: true,
    elements: {
      namedItem: (name) => (name === "inspiration_text" ? input : null),
    },
    querySelector: () => paste,
    querySelectorAll: (selector) =>
      selector === '[name="inspiration_platform"]' ? radios : guides,
  };
  const draft = p.inspirationState({ platform: "instagram" }),
    status = {};
  const original = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  let resolve;
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { clipboard: { readText: () => new Promise((r) => (resolve = r)) } },
  });
  try {
    const bound = p.bindInspiration(form, draft, { status });
    input.value = "Instagram description";
    input.listeners.input();
    const pending = paste.onclick();
    radios[0].listeners.change();
    input.value = "YouTube transcript";
    input.listeners.input();
    resolve("Stale Instagram clipboard");
    await pending;
    assert.equal(input.value, "YouTube transcript");
    radios[1].listeners.change();
    assert.equal(input.value, "Instagram description");
    navigator.clipboard.readText = async () => {
      throw Error("NotAllowedError");
    };
    await paste.onclick();
    assert.match(status.textContent, /Clipboard access is unavailable/);
    assert.equal(input.value, "Instagram description");
    assert.equal(bound.capture().sources.youtube.text, "YouTube transcript");
  } finally {
    if (original) Object.defineProperty(globalThis, "navigator", original);
    else delete globalThis.navigator;
  }
});

test("the visible template is exactly the copied prompt with one script placeholder", () => {
  const draft = p.inspirationState({ platform: "youtube" });
  const template = p.buildInspirationTemplate(trip, draft);
  assert(template.includes(p.SCRIPT_PLACEHOLDER));
  draft.sources.youtube.text =
    'Intro: Hotel A for three nights.\nDay 1: Palace.\nOutro: ferry to Hotel B. "Quoted" $& </textarea><script>alert(1)</script>';
  const actual = p.buildInspirationBrief(trip, draft);
  assert.equal(
    actual,
    template.replace(JSON.stringify(p.SCRIPT_PLACEHOLDER), () =>
      JSON.stringify(draft.sources.youtube.text),
    ),
  );
  assert.equal(p.buildInspirationTemplate(trip, draft), template);
  const compact = p.inspirationPanel(draft, { compact: true });
  assert(compact.includes('name="inspiration_text"'));
  assert(!compact.includes('name="inspiration_platform"'));
  assert(!compact.includes("<script>alert(1)</script>"));
});

test("source interpretation reconstructs scattered stays and transport without relaxing the output contract", () => {
  const template = p.buildInspirationTemplate(
    trip,
    p.inspirationState({ platform: "youtube" }),
  );
  for (const instruction of [
    "Read the whole script",
    "narration order is NOT travel order",
    "Hotels/transport in an intro or outro may belong to earlier days",
    "city/day/night-count clues",
    "Hotel shortlists are alternatives",
    "Do not connect alternative hotels",
    "not routine walking",
    "Suggested; verify timing/availability",
    "plan privately before output",
    "exactly ONE valid JSON object",
    "Use only the keys below",
    "Trusted web/map lookup may verify pins",
  ])
    assert(template.includes(instruction), instruction);
});

test("script planning uses the inclusive trip length, independent budget/pace choices, overflow Ideas and supported clusters", () => {
  const threeDays = {
    ...trip,
    start_date: "2026-12-31",
    end_date: "2027-01-02",
  };
  const draft = p.inspirationState({
    platform: "youtube",
    planning: { budget: "budget", pace: "relaxed" },
  });
  const template = p.buildInspirationTemplate(threeDays, draft);
  for (const instruction of [
    '"available_days":3',
    '"budget":"Budget"',
    '"pace":"Laid-back"',
    "Exactly 3 calendar days",
    "keep the trip dates FIXED",
    "Overflow goes to Ideas (date null)",
    "Vitthala Temple complex",
    "one combined duration",
    "Plan a feasible trip",
    "Suggested; verify timing/availability",
    '"start_date":"2026-12-31"',
    '"end_date":"2027-01-02"',
  ])
    assert(template.includes(instruction), instruction);
  assert(
    template.length < 5000,
    "Keep the script instructions compact, excluding the transcript",
  );
  assert(
    q.buildAiBrief(threeDays).length < 3200,
    "Keep ordinary formatting instructions compact",
  );
  assert(template.includes("one json code block"));
  assert(template.includes("omit unknown optional fields"));
  assert(!template.includes("Do not plan extra activities"));
  assert(
    !template.includes(
      "Use explicit itinerary dates when provided, even when different",
    ),
  );
  assert(!template.includes("Never invent times, durations or opening hours"));
  draft.planning = { budget: "luxury", pace: "fast" };
  const updated = p.buildInspirationTemplate(threeDays, draft);
  assert(updated.includes('"budget":"Luxury","pace":"Fast"'));
  assert.notEqual(updated, template);
  assert.deepEqual(p.inspirationState(draft).planning, draft.planning);
  assert.deepEqual(
    q.planningPreferences({ budget: "unknown", pace: "unknown" }),
    { budget: "comfort", pace: "balanced" },
  );
  const single = { ...trip, end_date: trip.start_date };
  assert(
    p
      .buildInspirationTemplate(single, draft)
      .includes("Exactly 1 calendar day;"),
  );
  const markup = p.inspirationPreferences(threeDays, draft);
  assert(markup.includes('name="planning_budget"'));
  assert(markup.includes('name="planning_pace"'));
  assert(markup.includes("3 days to make your own"));
});

test("a longer AI script plan cannot extend the trip: excess stays/stops become Ideas and travel context is preserved", () => {
  const threeDays = { ...trip, end_date: "2026-11-03" };
  const stop = (id, date, extra = {}) => ({
    id,
    title: `Place ${id}`,
    date,
    category: "attractions",
    time: "09:00",
    notes: "Source advice",
    tags: ["Temple"],
    ...extra,
  });
  const reply = JSON.stringify({
    format: q.PLAN_FORMAT,
    start_date: threeDays.start_date,
    end_date: "2026-11-05",
    stops: [
      stop("a", "2026-11-01"),
      stop("b", "2026-11-02"),
      stop("hotel", "2026-11-03", {
        category: "stays",
        end_date: "2026-11-05",
        end_time: "11:00",
      }),
      stop("extra", "2026-11-04"),
      stop("idea", null),
    ],
    transports: [
      {
        from: "a",
        to: "b",
        mode: "cab",
        departure_date: "2026-11-01",
        notes: "Planned cab",
      },
      {
        from: "b",
        to: "extra",
        mode: "bus",
        service: "Source bus",
        departure_date: "2026-11-04",
        arrival_date: "2026-11-04",
        notes: "Check availability",
      },
    ],
  });
  const draft = q.parseQuickPlan(reply, threeDays, {
    structuredOnly: true,
    fixedTripDates: true,
  });
  assert.equal(draft.tripDates, null);
  assert.equal(draft.rows[1].date, "2026-11-02");
  for (const row of draft.rows.slice(2)) {
    assert.equal(row.date, null);
    assert.equal(row.time, "");
    assert.equal(row.arrival_date, null);
    assert.equal(row.arrival_time, "");
    assert.match(row.notes, /Source advice/);
    assert.deepEqual(row.tags, ["Temple"]);
  }
  assert.equal(draft.transports.length, 1);
  assert.match(
    draft.rows[3].notes,
    /Source bus.*2026-11-04.*Check availability/s,
  );
  assert(
    draft.warnings.some((text) =>
      /2 stops outside your trip were moved to Ideas/.test(text),
    ),
  );
  assert(draft.warnings.some((text) => /different trip dates/.test(text)));
  // The separate finalized-plan import still supports intentionally changing dates.
  assert.equal(
    q.parseQuickPlan(reply, threeDays).tripDates.end_date,
    "2026-11-05",
  );
});
