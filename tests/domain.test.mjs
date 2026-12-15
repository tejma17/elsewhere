import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
// Browser-native .js modules; no package manager or Node dependency for the application.
const source = await readFile(
  new URL("../public/js/domain.js", import.meta.url),
  "utf8",
);
const d = await import(
  `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`
);
test("calendar dates remain stable across DST, leap days, and local timezones", () => {
  assert.deepEqual(d.datesBetween("2028-02-28", "2028-03-01"), [
    "2028-02-28",
    "2028-02-29",
    "2028-03-01",
  ]);
  assert.equal(d.datesBetween("2026-03-07", "2026-03-10").length, 4);
  assert.throws(() => d.datesBetween("2026-02-29", "2026-03-01"));
  assert.throws(() => d.datesBetween("2026-05-02", "2026-05-01"));
  assert.throws(() => d.datesBetween("2026-01-01", "2027-01-02"));
});
test("money parses currency precision without binary floating point", () => {
  assert.equal(d.toMinor("0.29", "USD"), 29);
  assert.equal(d.toMinor("123", "JPY"), 123);
  assert.equal(d.toMinor("1.234", "KWD"), 1234);
  assert.equal(d.minorDecimal(1234, "KWD"), "1.234");
  assert.equal(d.minorDecimal(-5, "USD"), "-0.05");
  for (const value of ["1.001", "1e2", "-5", "NaN", "1,000", ""])
    assert.throws(() => d.toMinor(value, "USD"));
  assert.throws(() => d.toMinor("1.2", "JPY"));
  assert.throws(() => d.toMinor("9000000000000", "USD"));
});
test("ISO accounting precision is independent of browser display defaults", async () => {
  const metadata = JSON.parse(
    await readFile(
      new URL("../docs/currency-source.json", import.meta.url),
      "utf8",
    ),
  );
  for (const [code, digits] of Object.entries(metadata.units)) {
    assert.equal(d.currencyDigits(code), digits);
    assert.equal(d.toMinor("1", code), 10 ** digits);
  }
  assert.equal(d.toMinor("1.234", "IQD"), 1234);
  assert.equal(d.toMinor("1.25", "AFN"), 125);
  assert.equal(d.toMinor("1.2345", "CLF"), 12345);
  assert(d.money(1234, "IQD").endsWith("1.234"));
  assert.equal(d.money(9007199254740991n, "USD"), "$90,071,992,547,409.91");
  assert.equal(d.money(-1, "USD"), "-$0.01");
  assert.throws(() => d.sumMinor([Number.MAX_SAFE_INTEGER, 1]));
});
test("conversion rounds half up and handles 0/2/3 digit currencies", () => {
  assert.equal(d.convertMinor(100, "JPY", "USD", "0.00675"), 68);
  assert.equal(d.convertMinor(29, "USD", "INR", "83.123456789012"), 2411);
  assert.equal(d.convertMinor(1000, "KWD", "JPY", "490.5"), 491);
  assert.throws(() => d.convertMinor(100, "USD", "USD", "2"));
  assert.throws(() => d.convertMinor(1, "USD", "JPY", "0.001"));
  assert.throws(() => d.convertMinor(100, "USD", "JPY", "0"));
});
test("equal and percentage splits allocate every minor unit deterministically", () => {
  assert.deepEqual(
    d.splitExpense(100, "equal", { c: "", b: "", a: "" }, "USD"),
    [
      { user_id: "a", amount_minor: 34 },
      { user_id: "b", amount_minor: 33 },
      { user_id: "c", amount_minor: 33 },
    ],
  );
  assert.deepEqual(
    d.splitExpense(5, "percentage", { b: "50", a: "50" }, "USD"),
    [
      { user_id: "a", amount_minor: 3 },
      { user_id: "b", amount_minor: 2 },
    ],
  );
  assert.equal(
    d
      .splitExpense(
        101,
        "percentage",
        { a: "33.333333", b: "33.333333", c: "33.333334" },
        "USD",
      )
      .reduce((s, r) => s + r.amount_minor, 0),
    101,
  );
  assert.throws(() => d.splitExpense(100, "percentage", { a: "99" }, "USD"));
  assert.throws(() => d.splitExpense(100, "equal", {}, "USD"));
  assert.throws(() => d.splitExpense(100, "exact", { a: "0.99" }, "USD"));
  assert.deepEqual(d.splitExpense(100, "exact", { a: "1.00", b: "0" }, "USD"), [
    { user_id: "a", amount_minor: 100 },
    { user_id: "b", amount_minor: 0 },
  ]);
});
test("simplified transfers conserve all balances and settle the ledger", () => {
  for (let seed = 1; seed < 100; seed++) {
    const balance = { a: seed * 37, b: -seed * 19, c: seed * 8, d: -seed * 26 };
    const left = { ...balance };
    for (const transfer of d.simplifyBalances(balance)) {
      assert(transfer.amount_minor > 0);
      left[transfer.from_id] += transfer.amount_minor;
      left[transfer.to_id] -= transfer.amount_minor;
    }
    assert(Object.values(left).every((v) => v === 0));
  }
  assert.throws(() => d.simplifyBalances({ a: 10, b: -9 }));
});
test("settlements, corrections, and reversible removal affect balances", () => {
  const participants = [{ user_id: "a" }, { user_id: "b" }],
    expense = {
      payer_id: "a",
      base_minor: 100,
      splits: [
        { user_id: "a", amount_minor: 50 },
        { user_id: "b", amount_minor: 50 },
      ],
    };
  assert.deepEqual(d.balances([expense], [], participants), { a: 50, b: -50 });
  assert.deepEqual(
    d.balances(
      [expense],
      [{ from_id: "b", to_id: "a", amount_minor: 50 }],
      participants,
    ),
    { a: 0, b: 0 },
  );
  assert.deepEqual(
    d.balances([{ ...expense, deleted: true }], [], participants),
    { a: 0, b: 0 },
  );
});
test("imports preserve unrecognized text and flag ambiguous dates", () => {
  const text =
    "Day 1\n09:30 Café with friends\nA mysterious unstructured line\n11/12/2026 Maybe dinner\nDay 9\nBeach walk";
  const parsed = d.parseItinerary(text, "2026-11-14", "2026-11-18");
  assert.equal(parsed.rows.length, 4);
  assert.equal(parsed.rows[0].date, "2026-11-14");
  assert.equal(parsed.rows[0].category, "food");
  assert.equal(parsed.rows[0].time, "09:30");
  assert.equal(parsed.rows.at(-1).date, null);
  assert.equal(parsed.sourceText, text);
  assert.equal(parsed.warnings.length, 2);
  assert(
    d
      .parseItinerary("", "2026-01-01", "2026-01-02")
      .warnings[0].includes("OCR"),
  );
});
test("guided drafts preserve scheduled visits, limit pace, and use nearby pins", () => {
  const places = [
    { id: "a", title: "A", lat: 0, lng: 0 },
    { id: "b", title: "B", lat: 0, lng: 40 },
    { id: "c", title: "C", lat: 0, lng: 1 },
    { id: "d", title: "D", lat: null, lng: null },
  ];
  const draft = d.guidedDraft(
    places,
    [{ place_id: "a", date: "2026-11-14" }],
    "2026-11-14",
    "2026-11-15",
    "relaxed",
  );
  assert.equal(draft.rows[0].place_id, "c");
  assert(!draft.rows.some((r) => r.place_id === "a"));
  assert.equal(draft.rows.filter((r) => r.date === "2026-11-14").length, 1);
  assert.equal(
    new Set(draft.rows.map((r) => r.place_id)).size,
    draft.rows.length,
  );
});
test("map links encode names safely and split long routes for mobile", () => {
  const places = Array.from({ length: 12 }, (_, i) => ({
    title: `Café & shop ${i}`,
    address: "Kyoto, Japan",
  }));
  const links = d.googleRouteUrls(places);
  assert.equal(links.length, 3);
  for (const link of links) {
    const u = new URL(link);
    assert.equal(u.searchParams.get("api"), "1");
    assert((u.searchParams.get("waypoints")?.split("|").length || 0) <= 3);
  }
  const named = { title: "Café & shop", address: "Kyoto, Japan", lat: 35, lng: 135 };
  const search = new URL(d.googlePlaceUrl(named));
  assert.equal(search.pathname, "/maps/search/");
  assert.equal(search.searchParams.get("query"), "Café & shop Kyoto, Japan");
  assert.equal(d.googleNavigationUrl(named), search.href);
  assert.equal(new URL(d.googlePlaceUrl({ title: "Museum", lat: 0, lng: 0 })).searchParams.get("query"), "Museum");
  assert.equal(d.googlePlaceUrl({ lat: 35, lng: 135 }), "");
  const namedRoute = new URL(d.googleRouteUrls([named, { title: "Temple", lat: 36, lng: 136 }])[0]);
  assert.equal(namedRoute.searchParams.get("origin"), "Café & shop Kyoto, Japan");
  assert.equal(namedRoute.searchParams.get("destination"), "Temple");
  assert.equal(d.safeUrl("javascript:alert(1)"), "");
  assert.equal(
    d.escapeHtml('<img onerror="oops">'),
    "&lt;img onerror=&quot;oops&quot;&gt;",
  );
});
test("file bounds reject empty, unsupported, oversized, and mismatched files", () => {
  assert.equal(
    d.validateFile({ name: "ticket.pdf", type: "application/pdf", size: 50 }),
    "application/pdf",
  );
  for (const file of [
    { name: "a.html", size: 1 },
    { name: "a.pdf", size: 0 },
    { name: "a.pdf", size: d.MAX_FILE_SIZE + 1 },
    { name: "a.png", type: "image/svg+xml", size: 1 },
  ])
    assert.throws(() => d.validateFile(file));
});
