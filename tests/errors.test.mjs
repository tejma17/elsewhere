import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const source = await readFile(new URL("../public/js/errors.js", import.meta.url), "utf8");
const { appError, friendlyMessage, isNetworkError, isConflictError } = await import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
const missing = {
  code: "PGRST202",
  message: "Could not find the function public.ew_move_entry(p_data, p_id, p_ids, p_trip, p_version, p_versions) in the schema cache",
  details: "SELECT private records",
  hint: "Perhaps you meant another internal function",
};

test("missing move RPC gives recovery guidance without details or credentials", () => {
  const error = appError(missing, { action: "move_entry" });
  assert.match(error.message, /Moving stops needs a site update/);
  assert.match(error.message, /itinerary has not changed/);
  assert.equal(error.code, "PGRST202");
  assert.equal(error.kind, "setup");
  assert.equal(friendlyMessage(error), error.message);
  assert.equal(error.details, undefined);
  assert.equal(error.hint, undefined);
  assert.equal(error.cause, undefined);
  assert.doesNotMatch(error.stack, /public\.ew_|SELECT private|Perhaps you/);
});

test("database, service, auth and old cached error strings never expose raw diagnostics", () => {
  for (const error of [
    missing, missing.message,
    { code: "23514", message: 'violates check constraint "entries_duration_check"', details: "private row" },
    { code: "42501", message: 'permission denied for table documents' },
    { code: "P0002", message: "query returned no rows" },
    { status: 503, message: "private service failure" },
    { status: 401, message: "JWT eyJprivate.payload.signature is expired" },
    new Error('unexpected response https://private.example/path?apikey=secret'),
    new Error('Apply migration 008_itinerary_moves.sql to public.ew_move_entry'),
    new TypeError("Cannot read properties of undefined (reading 'private_field')"),
    new SyntaxError("Unexpected token '<', <html>provider failure</html>"),
  ]) {
    const message = friendlyMessage(error);
    assert.doesNotMatch(message, /public\.|ew_move_entry|schema cache|entries_duration_check|query returned|private|JWT|eyJ|apikey|secret|migration|\.sql|TypeError|undefined|<html>/i);
    assert.match(message, /try again|retry|Refresh|Sign in|Reopen/i);
  }
});

test("validation, permission and edit-conflict guidance remains specific", () => {
  for (const [code, message] of [
    ["P0001", "Percentages must add up to 100"],
    ["PT409", "The itinerary changed. Reload before moving this stop."],
    ["40001", "The itinerary changed. Reload before moving this stop."],
    ["42501", "Only the sender or recipient can reverse or restore this settlement"],
  ]) assert.equal(friendlyMessage({ code, message }), message);
  assert.equal(friendlyMessage(new Error("Choose a file of 10 MB or less.")), "Choose a file of 10 MB or less.");
  assert.match(friendlyMessage({ status: 413 }), /10 MB/);
  assert.match(friendlyMessage({ status: 429 }), /usage limit/);
});

test("new, legacy and HTTP conflicts require review without exposing diagnostics", () => {
  for (const input of [{ code: "PT409" }, { code: "40001" }, { code: "40P01" }, { status: 409 }, { statusCode: 409 }]) {
    const error = appError({ ...input, message: "conflict in public.entries with private details", details: "private row", hint: "internal diagnostic" });
    assert(isConflictError(input));
    assert.equal(error.kind, "conflict");
    assert.match(error.message, /updated this trip.*review/i);
    assert(!isNetworkError(error));
    assert.doesNotMatch(error.message, /public\.|entries|private|diagnostic|PT409|40001/);
    assert.equal(error.details, undefined);
    assert.equal(error.hint, undefined);
  }
  assert(!isConflictError({ code: "P0001", status: 400 }));
  assert(!isConflictError({ code: "42501", status: 403 }));
});

test("network errors remain retryable while schema failures require review", () => {
  const error = appError(new TypeError("Failed to fetch"));
  assert.equal(error.kind, "network");
  assert(isNetworkError(error));
  assert(isNetworkError(new Error("We couldn’t connect. Check your internet connection and try again.")));
  assert(!isNetworkError(appError(missing)));
  assert.equal(appError(error), error);
});

test("remote move makes one atomic request and propagates only its friendly error", async () => {
  const text = await readFile(new URL("../public/js/store.js", import.meta.url), "utf8");
  const body = text.slice(text.indexOf("export class RemoteStore"), text.indexOf("export async function createStore")).replace("export class", "class");
  const Store = new Function("normalizeError", `${body}; return RemoteStore;`)(appError);
  const store = new Store();
  const calls = [];
  store.client = { rpc: async (name, args) => { calls.push({ name, args }); return { data: null, error: missing }; } };
  const move = { entry: { id: "stop", version: 2, date: "2026-11-15" }, rows: [{ id: "stop", version: 2 }] };
  await assert.rejects(() => store.moveEntry("trip", move), (error) => error.kind === "setup" && /Moving stops/.test(error.message));
  assert.deepEqual(calls, [{ name: "ew_move_entry", args: { p_trip: "trip", p_id: "stop", p_version: 2, p_data: move.entry, p_ids: ["stop"], p_versions: [2] } }]);
});

test("failed visit saves and checklist reorders return one conflict without retrying", async () => {
  const text = await readFile(new URL("../public/js/store.js", import.meta.url), "utf8");
  const body = text.slice(text.indexOf("export class RemoteStore"), text.indexOf("export async function createStore")).replace("export class", "class");
  const Store = new Function("normalizeError", `${body}; return RemoteStore;`)(appError);
  for (const code of ["PT409", "40001"]) {
    const store = new Store(), calls = [];
    store.client = { rpc: async (name, args) => { calls.push({ name, args }); return { error: { code, message: "This item changed. Refresh before editing." } }; } };
    await assert.rejects(() => store.saveEntry("trip", { visited: true }, { id: "visit", version: 2 }), error => error.kind === "conflict" && error.code === code);
    await assert.rejects(() => store.reorderChecklist("trip", [{ id: "task", version: 3 }]), error => error.kind === "conflict" && error.code === code);
    assert.deepEqual(calls.map(call => call.name), ["ew_save_entry", "ew_reorder_checklist"]);
  }
});
