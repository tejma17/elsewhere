import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const source = await readFile(
  new URL("../public/js/domain.js", import.meta.url),
  "utf8",
);
const d = await import(
  `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`
);

test("changing INR display to USD converts existing totals without mutating them", () => {
  const trip = {
    currency: "INR",
    display_currency: "USD",
    inr_rate: "1",
    display_inr_rate: "100",
  };
  const saved = {
    base_minor: 10000,
    currency: "INR",
    original_minor: 10000,
    rate: "1",
  };
  assert.equal(d.tripAmount(saved.base_minor, trip), 100);
  assert.equal(d.tripMoney(saved.base_minor, trip), "$1.00");
  assert.equal(d.tripMoney(saved.base_minor, trip, "INR"), "₹100.00");
  assert.equal(d.tripEntryRate(trip), "100");
  assert.equal(
    d.tripMoney("9007199254740993", { currency: "INR" }),
    d.money("9007199254740993", "INR"),
  );
  assert.equal(d.convertMinor(200, "USD", "INR", d.tripEntryRate(trip)), 20000);
  assert.deepEqual(saved, {
    base_minor: 10000,
    currency: "INR",
    original_minor: 10000,
    rate: "1",
  });
  assert.equal(
    d.tripAmount(saved.base_minor, {
      ...trip,
      display_currency: "INR",
      display_inr_rate: "1",
    }),
    10000,
  );
});

test("display conversion handles zero, signed amounts, different precision and precise manual rates", () => {
  const trip = {
    currency: "JPY",
    display_currency: "KWD",
    inr_rate: "0.5",
    display_inr_rate: "250",
  };
  assert.equal(d.tripAmount(100, trip), 200);
  assert.equal(d.tripAmount(-100, trip), -200);
  assert.equal(d.tripAmount(0, trip), 0);
  assert.equal(d.tripAmount(100, trip, "INR"), 5000);
  assert.equal(
    d.tripAmount(1, {
      currency: "INR",
      display_currency: "USD",
      display_inr_rate: "2",
    }),
    1,
  );
  assert.equal(
    d.tripAmount(-1, {
      currency: "INR",
      display_currency: "USD",
      display_inr_rate: "2",
    }),
    -1,
  );
  assert.equal(d.validateInrRate("100.123456789012"), "100.123456789012");
  assert.equal(
    d.tripAmount(100, {
      currency: "USD",
      display_currency: "EUR",
      inr_rate: "100",
      display_inr_rate: "125",
    }),
    80,
  );
  assert.equal(
    d.tripEntryRate({
      currency: "USD",
      display_currency: "EUR",
      inr_rate: "100",
      display_inr_rate: "125",
    }),
    "1.25",
  );
  for (const value of [
    "0",
    "-1",
    "NaN",
    "1e2",
    "1,000",
    "",
    "1.1234567890123",
    "1000000001",
  ])
    assert.throws(() => d.validateInrRate(value));
  assert.throws(
    () => d.tripAmount(100, { currency: "USD", display_currency: "INR" }),
    /conversion rate/,
  );
});

test("exact displayed shares allocate the stored total deterministically without losing cents", () => {
  const shares = d.allocateMinor(101, { c: 1, a: 1, b: 1 });
  assert.deepEqual(shares, [
    { user_id: "a", amount_minor: 34 },
    { user_id: "b", amount_minor: 34 },
    { user_id: "c", amount_minor: 33 },
  ]);
  assert.equal(
    shares.reduce((sum, row) => sum + row.amount_minor, 0),
    101,
  );
  assert.deepEqual(
    d.splitExpense(101, "equal", { c: "1", a: "1", b: "1" }, "INR"),
    shares,
  );
  assert.deepEqual(d.allocateMinor(20000, { a: 125, b: 75 }), [
    { user_id: "a", amount_minor: 12500 },
    { user_id: "b", amount_minor: 7500 },
  ]);
});
