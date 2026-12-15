import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const domain = `data:text/javascript;base64,${Buffer.from(await readFile(new URL("../public/js/domain.js", import.meta.url))).toString("base64")}`;
const icons = `data:text/javascript;base64,${Buffer.from(await readFile(new URL("../public/js/icons.js", import.meta.url))).toString("base64")}`;
const source = (
  await readFile(
    new URL("../public/js/spending-stories.js", import.meta.url),
    "utf8",
  )
)
  .replace('from "./domain.js"', `from "${domain}"`)
  .replace('from "./icons.js"', `from "${icons}"`);
const stories = `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
const {
  spendingSummary,
  comparisonAmount,
  tripComparisons,
  spendingStoriesView,
  hasTripComparisons,
  expenseCategoryIcon,
  EXPENSE_CATEGORIES,
} = await import(stories);
const historySource = (
  await readFile(
    new URL("../public/js/finance-history.js", import.meta.url),
    "utf8",
  )
)
  .replace('from "./domain.js"', `from "${domain}"`)
  .replace('from "./spending-stories.js"', `from "${stories}"`);
const { historyView } = await import(
  `data:text/javascript;base64,${Buffer.from(historySource).toString("base64")}`
);
const trip = {
  id: "current",
  name: "New journey",
  start_date: "2026-11-01",
  end_date: "2026-11-03",
  timezone: "UTC",
  currency: "INR",
  display_currency: "USD",
  display_inr_rate: "100",
};
const expense = (id, amount, date, category, share, deleted = false) => ({
  id,
  title: id,
  base_minor: amount,
  date,
  category,
  payer_id: "someone-else",
  splits: [
    { user_id: "me", amount_minor: share },
    { user_id: "other", amount_minor: amount - share },
  ],
  deleted,
});
const snapshot = {
  trip,
  expenses: [
    expense("Hotel", 10001, "2026-10-30", "stays", 5001),
    expense("Lunch", 3000, "2026-11-01", "food", 1000),
    expense("Museum", 2000, "2026-11-03", null, 0),
    expense("Removed", 99000, "2026-11-02", "shopping", 99000, true),
  ],
  settlements: [{ amount_minor: 10000 }],
  _pending: [{ id: "local" }],
};

test("charts preserve ledger totals, zero days, outside-date bookings and personal splits", () => {
  const whole = spendingSummary(snapshot, "me"),
    mine = spendingSummary(snapshot, "me", "mine");
  assert.equal(whole.total, 15001);
  assert.equal(mine.total, 6001);
  assert.equal(
    whole.categories.reduce((n, group) => n + group.amount, 0),
    whole.total,
  );
  assert.equal(
    mine.categories.reduce((n, group) => n + group.amount, 0),
    mine.total,
  );
  assert.equal(
    whole.daily.reduce((n, day) => n + day.amount, 0),
    whole.total,
  );
  assert.equal(whole.daily.find((day) => day.date === "2026-11-02").amount, 0);
  assert.equal(whole.daily[0].outside, true);
  assert.equal(whole.peak.date, "2026-10-30");
  assert.equal(
    whole.categories.find((group) => group.id === "uncategorised").amount,
    2000,
  );
  assert.equal(whole.daily.at(-1).cumulative, whole.total);
  assert.equal(whole.average, 5000);
  assert.equal(mine.count, 2);
});

test("past-trip comparisons use saved FX, correct currency precision and per-day values", () => {
  const past = {
    id: "past",
    name: "Old journey",
    start_date: "2025-05-01",
    end_date: "2025-05-02",
    currency: "JPY",
    inr_rate: "0.5",
    total_minor: "1000",
    my_share: "500",
    expense_count: 2,
  };
  assert.equal(comparisonAmount(1000, past, trip), 500);
  assert.equal(comparisonAmount(1000, past, { currency: "JPY" }), 1000);
  const r = tripComparisons(
    [past, trip, { ...past, id: "future", end_date: "2099-01-01" }],
    snapshot,
    "me",
    "mine",
    "daily",
  );
  assert.equal(r.rows.length, 2);
  assert.equal(r.rows[0].amount, 125);
  assert.equal(r.rows[1].amount, 20);
  assert.equal(r.rows[1].current, true);
  const missing = tripComparisons(
    [{ ...past, currency: "EUR", inr_rate: null }],
    snapshot,
    "me",
    "trip",
  );
  assert.deepEqual(missing.excluded, ["Old journey"]);
  assert.equal(missing.rows.length, 1);
});

test("empty/error/offline reports stay usable, escape names and explain pending changes", () => {
  const html = spendingStoriesView(
    {
      ...snapshot,
      expenses: [{ ...snapshot.expenses[0], title: '<img onerror="evil()">' }],
    },
    { id: "me" },
    { history: { status: "ready", rows: [] } },
  );
  assert(!html.includes('<img onerror="evil()">'));
  assert(html.includes("&lt;img"));
  assert(html.includes("pending expense changes"));
  assert(html.includes("View category data"));
  assert(
    spendingStoriesView(
      { ...snapshot, expenses: [] },
      { id: "me" },
      { history: { status: "offline" } },
    ).includes("Across your journeys") === false,
  );
  assert(
    spendingStoriesView(
      snapshot,
      { id: "me" },
      { history: { status: "error" } },
    ).includes("story-retry"),
  );
  assert.equal(spendingSummary(snapshot, "outsider", "mine").total, 0);
});

test("category icons are distinct; comparison visibility and averages exclude archived trips", async () => {
  const { icon } = await import(icons);
  assert.equal(
    new Set(EXPENSE_CATEGORIES.map(([id]) => icon(expenseCategoryIcon(id))))
      .size,
    EXPENSE_CATEGORIES.length,
  );
  assert.equal(expenseCategoryIcon(null), "receipt");
  const past = {
    ...trip,
    id: "past",
    name: "Previous trip",
    start_date: "2025-05-01",
    end_date: "2025-05-02",
    total_minor: 10000,
    my_share: 5000,
    expense_count: 1,
  };
  for (const history of [
    null,
    { status: "loading" },
    { status: "ready", rows: [trip, trip] },
    { status: "ready", rows: [trip, { ...past, archived: true }] },
  ]) {
    assert.equal(Boolean(hasTripComparisons(history, snapshot)), false);
    assert(
      !spendingStoriesView(snapshot, { id: "me" }, { history }).includes(
        'class="story-panel story-past"',
      ),
    );
  }
  const history = {
    status: "ready",
    rows: [
      trip,
      past,
      {
        ...past,
        id: "archived",
        name: "Archived trip",
        archived: true,
        total_minor: 99999999,
      },
    ],
  };
  assert.equal(hasTripComparisons(history, snapshot), true);
  const html = spendingStoriesView(snapshot, { id: "me" }, { history });
  assert(html.includes("Across your journeys"));
  assert(!html.includes("Archived trip"));
  const comparison = tripComparisons(history.rows, snapshot, "me", "trip");
  assert.equal(comparison.pastCount, 1);
  assert.deepEqual(
    comparison.rows.map((row) => row.id),
    ["past", "current"],
  );
  assert.equal(
    hasTripComparisons(history, {
      ...snapshot,
      trip: { ...trip, archived: true },
    }),
    false,
  );
});

test("history shows short updates inline, collapses only overflow, and formats each viewer's timezone", () => {
  const before = {
    title: "Lunch",
    category: "food",
    base_minor: 10000,
    date: "2026-10-29",
    payer_id: "me",
    notes: "Before",
  };
  const event = {
    actor_id: "me",
    entity: "expenses",
    entity_id: "expense",
    created_at: "2026-10-29T10:00:00Z",
    before_data: before,
    after_data: { ...before, base_minor: 15000 },
  };
  const s = {
    trip: { currency: "INR", timezone: "Asia/Tokyo" },
    participants: [{ user_id: "me", display_name: "Alex" }],
    history: [event],
  };
  const inline = historyView(s);
  assert(!inline.includes("<details>"));
  assert(inline.includes('class="history-before">₹100.00'));
  assert(inline.includes("₹150.00"));
  const large = historyView({
    ...s,
    history: [
      {
        ...event,
        after_data: {
          title: "Dinner",
          category: "shopping",
          base_minor: 20000,
          date: "2026-10-30",
          payer_id: "other",
          notes: "After",
        },
      },
    ],
  });
  assert(large.indexOf("<dt>Amount</dt>") < large.indexOf("<details>"));
  assert(large.includes("3 more changes"));
  assert(large.indexOf("<dt>Date</dt>") > large.indexOf("<details>"));
  assert(!large.includes("<details open"));
  const previous = process.env.TZ,
    output = [];
  try {
    for (const zone of ["Asia/Kolkata", "America/New_York"]) {
      process.env.TZ = zone;
      const html = historyView(s);
      const formatter = new Intl.DateTimeFormat(undefined, {
        timeZone: zone,
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZoneName: "short",
      });
      const expected = formatter.format(new Date(event.created_at));
      assert(html.includes(expected));
      assert(
        html.includes(
          `Your local time · ${formatter.resolvedOptions().timeZone}`,
        ),
      );
      assert(html.includes(`datetime="${event.created_at}"`));
      output.push(expected);
    }
    assert.notEqual(output[0], output[1]);
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});
