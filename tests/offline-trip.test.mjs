// Targeted cache/sync checks. A small asynchronous IndexedDB double survives reloads.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { webcrypto } from "node:crypto";
const records = new Map();
const clone = structuredClone;
globalThis.crypto ||= webcrypto;
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: { onLine: true },
});
globalThis.localStorage = {
  getItem: () => null,
  setItem() {},
  removeItem() {},
};
globalThis.CustomEvent = class {
  constructor(type, data) {
    this.type = type;
    this.detail = data?.detail;
  }
};
globalThis.window = { addEventListener() {}, dispatchEvent() {} };
globalThis.setInterval = () => 0;
globalThis.indexedDB = {
  open() {
    const request = {};
    const db = {
      createObjectStore() {},
      transaction() {
        const tx = {
          abort() {
            tx.onabort?.();
          },
        };
        const requestFor = (value) => {
          const result = {};
          setImmediate(() => {
            result.result = clone(value());
            result.onsuccess?.();
            setImmediate(() => tx.oncomplete?.());
          });
          return result;
        };
        tx.objectStore = () => ({
          get: (key) => requestFor(() => records.get(key)),
          getAll: () => requestFor(() => [...records.values()]),
          put: (value) => records.set(value.key, clone(value)),
          delete: (key) => records.delete(key),
        });
        return tx;
      },
    };
    setImmediate(() => {
      request.result = db;
      request.onupgradeneeded?.();
      request.onsuccess?.();
    });
    return request;
  },
};
const domainSource = await readFile(
  new URL("../public/js/domain.js", import.meta.url),
  "utf8",
);
const domainUrl = `data:text/javascript;base64,${Buffer.from(domainSource).toString("base64")}`;
const d = await import(domainUrl);
const errorsUrl = `data:text/javascript;base64,${Buffer.from(await readFile(new URL("../public/js/errors.js", import.meta.url), "utf8")).toString("base64")}`;
const documentsUrl = `data:text/javascript;base64,${Buffer.from(await readFile(new URL("../public/js/offline-documents.js", import.meta.url), "utf8")).toString("base64")}`;
const offlineSource = (
  await readFile(
    new URL("../public/js/offline-finance.js", import.meta.url),
    "utf8",
  )
)
  .replace(
    'import { config } from "../config.js";',
    'const config = { supabaseUrl: "offline-test" };',
  )
  .replace('from "./trip-permissions.js";', `from "${new URL('../public/js/trip-permissions.js',import.meta.url).href}";`)
  .replace('from "./domain.js";', `from "${domainUrl}";`)
  .replace('from "./errors.js";', `from "${errorsUrl}";`)
  .replace('from "./offline-documents.js";', `from "${documentsUrl}";`);
const { withOfflineFinance } = await import(
  `data:text/javascript;base64,${Buffer.from(offlineSource).toString("base64")}`
);
const today = d.tripClock({ timezone: "UTC" }).date;
const plus = (days) =>
  new Date(Date.parse(today) + days * 86400000).toISOString().slice(0, 10);
const owner = "11111111-1111-4111-8111-111111111111";
const makeTrip = (id, name, start, end) => ({
  trip: {
    id,
    name,
    start_date: start,
    end_date: end,
    timezone: "UTC",
    currency: "INR",
    tags: [],
    version: 1,
    maps_enabled: true,
  },
  participants: [{ user_id: owner, display_name: "Traveller", active: true,role:"admin",version:1 }],
  places: [{ id: "place", title: `Plan for ${name}`, category: "food" }],
  entries: [
    {
      id: "entry",
      place_id: "place",
      date: today,
      position: 1,
      notes: "Visit after lunch",
    },
  ],
  days: [{ date: today, notes: "Walk around" }],
  expenses: [],
  settlements: [],
  history: [],
  documents: [
    {id:`ticket-${id}`,trip_id:id,uploader_id:owner,filename:`Ticket for ${name}`,status:"ready",mime:"application/pdf",byte_size:100,version:1,kind:"tickets",backend:"drive",path:"STORAGE-PATH-NOT-CACHED"},
    {id:`my-id-${id}`,trip_id:id,uploader_id:owner,filename:"My private ID",private:true,status:"ready",mime:"image/png",byte_size:100,version:1,kind:"ids"},
    {id:`unavailable-${id}`,trip_id:id,uploader_id:owner,filename:"Download pending",status:"ready",mime:"application/pdf",byte_size:100,version:1,kind:"tickets"},
    {id:`other-private-${id}`,trip_id:id,uploader_id:"other-person",filename:"OTHER-PRIVATE-DOCUMENT-NOT-CACHED",private:true,status:"ready",mime:"image/png",byte_size:100,version:1,kind:"ids"},
  ],
  document_links:[{document_id:`ticket-${id}`,place_id:"place"}],
  requests: [],
  invite: { code: "PRIVATE-INVITE-NOT-CACHED" },
});
const server = new Map([
  ["ongoing", makeTrip("ongoing", "Ongoing coastal trip", plus(-1), plus(1))],
  ["upcoming", makeTrip("upcoming", "Upcoming mountain trip", plus(5), plus(8))],
  ["past", makeTrip("past", "PAST-NOT-CACHED", plus(-8), plus(-5))],
]);
const receipts = new Set();
const raw = (id = owner) => ({
  demo: false,
  user: { id, name: "Traveler" },
  snapshot: async (trip) => {
    assert(navigator.onLine, "offline must not request the backend");
    return clone(server.get(trip));
  },
  listTrips: async () => [...server.values()].map((s) => s.trip),
  download: async doc => {
    assert(navigator.onLine, "offline files must come from IndexedDB");
    if(doc.id.startsWith("unavailable")) throw new Error("Failed to fetch");
    return new Blob([`file:${doc.id}:v${doc.version}`],{type:doc.mime});
  },
  pendingRequests: async () => [],
  saveExpense: async () => {},
  saveSettlement: async () => {},
  setDeleted: async () => {},
  signOut: async () => {},
  leaveTrip: async () => {},
  rpc: async (method, args) => {
    assert.equal(method, "apply_finance_operation");
    if (!receipts.has(args.p_operation)) {
      receipts.add(args.p_operation);
      server.get(args.p_trip).expenses.push({
        ...args.p_data,
        id: args.p_id,
        version: 1,
        deleted: false,
        splits: [{ user_id: owner, amount_minor: args.p_data.base_minor }],
      });
    }
    return args.p_id;
  },
});
const expense = {
  title: "Lunch",
  date: today,
  payer_id: owner,
  currency: "INR",
  base_currency: "INR",
  original_minor: 12000,
  base_minor: 12000,
  rate: "1",
  method: "equal",
  split_input: { [owner]: "1" },
};
let store = withOfflineFinance(raw());
await store.listTrips();
await store.snapshot("upcoming"); // Home reads must prepare a plan without opening its detail page.
await store.saveExpense("upcoming", expense);
assert.equal(server.get("upcoming").expenses.length, 1);
await store.snapshot("ongoing", { cacheItinerary: true });
await store.offlineFilesReady();
const persisted = JSON.stringify([...records.values()]);
assert(persisted.includes("Visit after lunch"));
assert(persisted.includes("Upcoming mountain trip"));
for (const text of ["PAST-NOT-CACHED", "OTHER-PRIVATE-DOCUMENT-NOT-CACHED", "PRIVATE-INVITE-NOT-CACHED", "STORAGE-PATH-NOT-CACHED"])
  assert(!persisted.includes(text), text);
navigator.onLine = false;
store = withOfflineFinance(raw());
assert.deepEqual((await store.listTrips()).map(trip => trip.id).sort(), ["ongoing", "upcoming"]);
let snapshot = await store.snapshot("ongoing");
assert(snapshot._offline && snapshot._offlineItinerary);
assert.equal(snapshot.entries[0].notes, "Visit after lunch");
assert.equal(snapshot.days[0].notes, "Walk around");
assert.equal(snapshot.documents.length, 3);
assert.equal(snapshot.invite.code, "");
assert.equal(snapshot.document_links[0].document_id, "ticket-ongoing");
assert.equal(await (await store.download(snapshot.documents.find(doc=>doc.id==="ticket-ongoing"))).text(), "file:ticket-ongoing:v1");
assert.equal(snapshot.documents.find(doc=>doc.id==="unavailable-ongoing")._offlineAvailable, false);
await assert.rejects(()=>store.download(snapshot.documents.find(doc=>doc.id==="unavailable-ongoing")), /hasn’t finished saving/);
await assert.rejects(()=>store.download(server.get("ongoing").documents.find(doc=>doc.id.startsWith("other-private"))), /not available for this account/);
const upcoming = await store.snapshot("upcoming");
assert(upcoming._offlineItinerary && upcoming.places.length && upcoming.entries.length);
assert.equal(await (await store.download(upcoming.documents.find(doc=>doc.private))).text(), "file:my-id-upcoming:v1");
assert.equal((await store.offlineDocuments()).length, 6);
await store.saveExpense("ongoing", expense);
await store.saveExpense("upcoming", expense);
store = withOfflineFinance(raw());
snapshot = await store.snapshot("ongoing");
assert.equal(snapshot._pending.length, 1);
assert.equal(snapshot.expenses[0].title, "Lunch");
const stranger = withOfflineFinance(raw("22222222-2222-4222-8222-222222222222"));
assert.equal((await stranger.listTrips()).length, 0);
assert.equal((await stranger.offlineDocuments()).length, 0);
await assert.rejects(()=>stranger.snapshot("ongoing"), /not saved on this device/);
navigator.onLine = true;
await store.finance.flush();
assert.equal(server.get("ongoing").expenses.length, 1);
assert.equal(server.get("upcoming").expenses.length, 2);
assert.equal((await store.finance.pending()).length, 0);
server.get("upcoming").documents[0].version = 2;
await store.snapshot("upcoming");
await store.offlineFilesReady();
navigator.onLine = false;
const refreshed = await store.snapshot("upcoming");
assert.equal(await (await store.download(refreshed.documents.find(doc=>doc.id==="ticket-upcoming"))).text(), "file:ticket-upcoming:v2");
navigator.onLine = true;
await store.leaveTrip("upcoming");
navigator.onLine = false;
await assert.rejects(()=>store.snapshot("upcoming"), /not saved on this device/);
assert.equal((await store.offlineDocuments()).length, 3);
navigator.onLine = true;
await store.signOut();
assert.equal([...records.values()].filter(record=>record.key.includes(owner)).length, 0);
console.log("PASS: upcoming and ongoing plans survive reload; saved files open offline; unavailable and private files stay scoped; versions refresh; expenses sync; leaving/sign-out clear cached data.");
