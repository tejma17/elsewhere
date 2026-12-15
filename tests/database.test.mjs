// Development-only verification against an ephemeral PostgreSQL/WASM database.
// Set PGLITE_MODULE to the absolute path to @electric-sql/pglite/dist/index.js.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const { PGlite } = await import(process.env.PGLITE_MODULE);
const db = new PGlite();
let checks = 0;
await db.exec(`create role anon;create role authenticated;create role service_role;
create schema auth;create table auth.users(id uuid primary key,raw_user_meta_data jsonb not null default '{}');
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;
create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,metadata jsonb);
alter table storage.objects enable row level security;grant usage on schema storage to authenticated;grant select,insert,delete on storage.objects to authenticated;`);
const sql = await readFile(
  new URL("../supabase/migrations/001_elsewhere.sql", import.meta.url),
  "utf8",
);
await db.exec(sql);
const a = "11111111-1111-4111-8111-111111111111",
  b = "22222222-2222-4222-8222-222222222222",
  c = "33333333-3333-4333-8333-333333333333";
await db.query(
  `insert into auth.users(id,raw_user_meta_data) values($1,'{"full_name":"Alex"}'),($2,'{"full_name":"Jamie"}'),($3,'{"full_name":"Noor"}')`,
  [a, b, c],
);
const as = async (id) => {
  await db.exec("reset role");
  await db.query(`select set_config('request.jwt.claim.sub',$1,false)`, [id]);
  await db.exec("set role authenticated");
};
const q = async (sql, args = []) => {
  const r = await db.query(sql, args);
  return r.rows;
};
const rpc = async (name, args = []) => {
  const r = await q(
    `select public.ew_${name}(${args.map((_, i) => `$${i + 1}`).join(",")}) as result`,
    args,
  );
  return r[0].result;
};
const fails = async (fn, pattern) => {
  await assert.rejects(fn, pattern);
  checks++;
};
const ok = (value) => {
  assert(value);
  checks++;
};
// Verify every supported minor unit against the frozen official metadata.
const metadata = JSON.parse(
  await readFile(
    new URL("../docs/currency-source.json", import.meta.url),
    "utf8",
  ),
);
for (const [code, digits] of Object.entries(metadata.units)) {
  ok((await rpc("currency_digits", [code])) === digits);
}
const tripData = {
  name: "Test journey",
  destinations: "Japan",
  start_date: "2026-11-14",
  end_date: "2026-11-18",
  currency: "USD",
  timezone: "Asia/Tokyo",
  tags: ["City"],
  maps_enabled: false,
  approval_required: true,
  archived: false,
};
await as(a);
const trip = await rpc("create_trip", [tripData]);
let snap = await rpc("snapshot", [trip]);
const code = snap.invite.code;
ok(
  code.length === 8 && snap.participants.length === 1 && snap.days.length === 5,
);
await fails(
  () =>
    q(`insert into public.participants(trip_id,user_id) values($1,$2)`, [
      trip,
      b,
    ]),
  /permission denied/,
);
await fails(
  () => q(`update public.trips set name='hijacked' where id=$1`, [trip]),
  /permission denied/,
);
await as(b);
ok((await q("select * from public.trips")).length === 0);
await fails(() => rpc("snapshot", [trip]), /Trip access required/);
const pending = await rpc("join_trip", [code]);
ok(pending.status === "pending");
ok((await q("select * from public.trips")).length === 0);
ok((await q("select * from public.join_requests")).length === 1);
await as(a);
snap = await rpc("snapshot", [trip]);
await rpc("review_join", [trip, snap.requests[0].id, true]);
await as(b);
snap = await rpc("snapshot", [trip]);
ok(snap.participants.length === 2);
// An ordinary participant can change settings and rotate codes: no hidden admin role.
await rpc("save_trip", [
  trip,
  snap.trip.version,
  { ...snap.trip, approval_required: false },
]);
const invitation = await rpc("invitation", [
  trip,
  true,
  null,
  snap.invite.version,
]);
ok(invitation.code !== code);
await fails(
  () => rpc("invitation", [trip, true, null, snap.invite.version]),
  /invitation changed/,
);
await as(c);
const invalid = await rpc("join_trip", [code]);
ok(Boolean(invalid.error));
const joined = await rpc("join_trip", [invitation.code]);
ok(joined.status === "joined");
await as(a);
snap = await rpc("snapshot", [trip]);
const place = await rpc("save_place", [
  trip,
  { title: "Cafe", category: "food", tags: [] },
  null,
  null,
]);
await fails(
  () =>
    rpc("save_place", [
      trip,
      { title: "Bad pin", category: "food", tags: [], lat: 1, lng: null },
      null,
      null,
    ]),
  /check constraint/,
);
const entry = await rpc("save_entry", [
  trip,
  {
    place_id: place,
    date: "2026-11-14",
    time: "09:00",
    notes: "Try the cake",
    visited: false,
    position: 1,
  },
  null,
  null,
]);
await rpc("save_entry", [
  trip,
  {
    place_id: place,
    date: "2026-11-14",
    visited: true,
    notes: "Updated",
    position: 1,
  },
  entry,
  1,
]);
await fails(
  () =>
    rpc("save_entry", [
      trip,
      { place_id: place, date: "2026-11-14", visited: false },
      entry,
      1,
    ]),
  /changed/,
);
await fails(
  () =>
    rpc("save_entry", [
      trip,
      { place_id: place, date: "2026-12-30" },
      null,
      null,
    ]),
  /within the trip/,
);
// A failed batch must roll back all preceding inserts.
const before = (await rpc("snapshot", [trip])).places.length;
await fails(
  () =>
    rpc("commit_plan", [
      trip,
      [
        { title: "Valid", category: "other", date: "2026-11-15" },
        { title: "Invalid", category: "other", date: "2026-12-31" },
      ],
    ]),
  /within the trip/,
);
ok((await rpc("snapshot", [trip])).places.length === before);
await rpc("commit_plan", [
  trip,
  [
    {
      title: "From PDF",
      category: "attractions",
      date: "2026-11-15",
      notes: "Original unstructured line",
    },
  ],
]);
// Money values are recomputed, never trusted from browser totals.
const expenseData = {
  title: "Dinner",
  date: "2026-11-14",
  payer_id: a,
  currency: "JPY",
  original_minor: 1000,
  rate: "0.00675",
  base_currency: "USD",
  base_minor: 1,
  method: "equal",
  split_input: { [a]: "1", [b]: "1", [c]: "1" },
  notes: "Receipt",
};
const expense = await rpc("save_expense", [trip, expenseData, null, null]);
snap = await rpc("snapshot", [trip]);
let x = snap.expenses[0];
ok(
  x.base_minor === 675 &&
    x.splits.reduce((n, r) => n + Number(r.amount_minor), 0) === 675,
);
await rpc("save_expense", [
  trip,
  { ...expenseData, currency: "USD", original_minor: 100, rate: "1" },
  expense,
  1,
]);
await fails(
  () => rpc("save_expense", [trip, expenseData, expense, 1]),
  /changed/,
);
await fails(
  () =>
    rpc("save_expense", [
      trip,
      { ...expenseData, method: "percentage", split_input: { [a]: "99" } },
      null,
      null,
    ]),
  /100/,
);
await fails(
  () =>
    rpc("save_expense", [
      trip,
      { ...expenseData, method: "exact", split_input: { [a]: "6.74" } },
      null,
      null,
    ]),
  /match/,
);
await fails(
  () =>
    rpc("save_expense", [
      trip,
      { ...expenseData, base_currency: "INR" },
      null,
      null,
    ]),
  /currency changed/,
);
await rpc("set_deleted", [trip, "expenses", expense, 2, true]);
await rpc("set_deleted", [trip, "expenses", expense, 3, false]);
snap = await rpc("snapshot", [trip]);
ok(snap.history.length >= 4 && !snap.expenses[0].deleted);
await fails(
  () => q(`delete from public.change_log where trip_id=$1`, [trip]),
  /permission denied/,
);
await fails(
  () =>
    rpc("save_trip", [
      trip,
      snap.trip.version,
      { ...snap.trip, currency: "EUR" },
    ]),
  /locked/,
);
// Storage and metadata enforce private/shared distinction even through direct API-shaped queries.
const privateDoc = await rpc("register_document", [
  trip,
  {
    filename: "id.pdf",
    mime: "application/pdf",
    byte_size: 10,
    kind: "ids",
    private: true,
  },
]);
await q(
  `insert into storage.objects(bucket_id,name,metadata) values('trip-documents',$1,'{"size":10,"mimetype":"application/pdf"}')`,
  [privateDoc.path],
);
await rpc("finish_document", [privateDoc.id]);
const sharedDoc = await rpc("register_document", [
  trip,
  {
    filename: "ticket.pdf",
    mime: "application/pdf",
    byte_size: 10,
    kind: "tickets",
    private: false,
  },
]);
await q(
  `insert into storage.objects(bucket_id,name,metadata) values('trip-documents',$1,'{"size":10,"mimetype":"application/pdf"}')`,
  [sharedDoc.path],
);
await rpc("finish_document", [sharedDoc.id]);
await as(b);
ok((await q("select * from public.documents")).length === 1);
ok((await q("select * from storage.objects")).length === 1);
ok((await rpc("snapshot", [trip])).documents.length === 1);
await fails(
  () =>
    q(
      `insert into storage.objects(bucket_id,name,metadata) values('trip-documents','unknown/path','{}')`,
    ),
  /row-level security/,
);
await fails(() => rpc("delete_document", [privateDoc.id]), /Only the uploader/);
await as(a);
snap = await rpc("snapshot", [trip]);
await rpc("save_trip", [
  trip,
  snap.trip.version,
  { ...snap.trip, start_date: "2026-11-15" },
]);
snap = await rpc("snapshot", [trip]);
ok(snap.entries.find((e) => e.id === entry).date === null);
await rpc("leave_trip", [trip]);
ok((await q("select * from public.trips")).length === 0);
ok((await q("select * from public.documents")).length === 2);
ok((await q("select * from storage.objects")).length === 2);
await fails(() => rpc("snapshot", [trip]), /access/);
await as(b);
await rpc("leave_trip", [trip]);
await as(c);
await fails(() => rpc("leave_trip", [trip]), /last participant/);
// Exhausting failed attempts persists instead of rolling back with an exception.
await as(a);
for (let i = 0; i < 5; i++) await rpc("join_trip", ["NOTACODE"]);
const throttled = await rpc("join_trip", [invitation.code]);
ok(throttled.error.includes("Too many"));
// Apply the actual Drive migration after verifying the legacy storage path.
await db.exec("reset role");
await db.exec(
  await readFile(
    new URL("../supabase/migrations/002_user_drive.sql", import.meta.url),
    "utf8",
  ),
);
await as(a);
const driveTrip = await rpc("create_trip", [
  { ...tripData, approval_required: false },
]);
const driveSnap = await rpc("snapshot", [driveTrip]);
await rpc("save_trip", [
  driveTrip,
  driveSnap.trip.version,
  { ...driveSnap.trip, approval_required: false },
]);
await as(b);
await rpc("join_trip", [driveSnap.invite.code]);
await as(a);
const driveDoc = await rpc("register_document", [
  driveTrip,
  {
    filename: "new.pdf",
    mime: "application/pdf",
    byte_size: 10,
    kind: "tickets",
  },
]);
const hiddenDoc = await rpc("register_document", [
  driveTrip,
  {
    filename: "private.pdf",
    mime: "application/pdf",
    byte_size: 10,
    kind: "ids",
    private: true,
  },
]);
ok(driveDoc.backend === "drive");
await fails(() => rpc("finish_document", [driveDoc.id]), /verification/);
await fails(() => rpc("delete_document", [driveDoc.id]), /file service/);
await fails(
  () =>
    q(
      `insert into storage.objects(bucket_id,name,metadata) values('trip-documents',$1,'{}')`,
      [driveDoc.path],
    ),
  /row-level security/,
);
await fails(
  () => q("select * from elsewhere_private.drive_accounts"),
  /permission denied/,
);
await fails(
  () => rpc("drive_service", ["account-get", a, null, {}]),
  /permission denied/,
);
const service = async (action, actor = a, id = null, data = {}) => {
  await db.exec("reset role;set role service_role");
  return rpc("drive_service", [action, actor, id, data]);
};
await service("account-put", a, null, {
  google_sub: "google-a",
  encrypted_token: "v1.encrypted-placeholder-token-1234567890",
});
ok((await service("account-get")).google_sub === "google-a");
await fails(
  () =>
    service("account-put", a, null, {
      google_sub: "google-b",
      encrypted_token: "v1.another-encrypted-placeholder-123456789",
    }),
  /same Google account/,
);
const lease = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  nextLease = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const claimed = await service("claim", a, driveDoc.id, {
  operation: "upload",
  lease_id: lease,
  file_id: "google-file-1",
});
ok(claimed.file_id === "google-file-1");
await fails(
  () =>
    service("claim", a, driveDoc.id, {
      operation: "delete",
      lease_id: nextLease,
    }),
  /processed/,
);
await fails(
  () =>
    service("complete", b, driveDoc.id, {
      lease_id: lease,
      size: 10,
      mime: "application/pdf",
    }),
  /unavailable/,
);
await fails(
  () =>
    service("complete", a, driveDoc.id, {
      lease_id: nextLease,
      size: 10,
      mime: "application/pdf",
    }),
  /changed/,
);
await fails(
  () =>
    service("complete", a, driveDoc.id, {
      lease_id: lease,
      size: 11,
      mime: "application/pdf",
    }),
  /size or type/,
);
await fails(
  () => service("complete", a, driveDoc.id, { lease_id: lease }),
  /size or type/,
);
await fails(() => service("read", b, driveDoc.id), /unavailable/);
await service("complete", a, driveDoc.id, {
  lease_id: lease,
  size: 10,
  mime: "application/pdf",
});
ok((await service("read", b, driveDoc.id)).document.status === "ready");
await service("claim", a, hiddenDoc.id, {
  operation: "upload",
  lease_id: lease,
  file_id: "google-file-2",
});
await service("complete", a, hiddenDoc.id, {
  lease_id: lease,
  size: 10,
  mime: "application/pdf",
});
await fails(() => service("read", b, hiddenDoc.id), /unavailable/);
await fails(() => service("read", c, driveDoc.id), /unavailable/);
await as(b);
ok((await rpc("snapshot", [driveTrip])).documents.length === 1);
await as(a);
await rpc("leave_trip", [driveTrip]);
ok(
  (await q("select * from public.documents where trip_id=$1", [driveTrip]))
    .length === 2,
);
ok((await service("read", a, hiddenDoc.id)).file_id === "google-file-2");
ok((await service("read", b, driveDoc.id)).file_id === "google-file-1");
await fails(
  () =>
    service("claim", b, driveDoc.id, { operation: "delete", lease_id: lease }),
  /unavailable/,
);
await service("claim", a, driveDoc.id, {
  operation: "delete",
  lease_id: lease,
});
await fails(
  () => service("delete-complete", a, driveDoc.id, { lease_id: nextLease }),
  /changed/,
);
await service("delete-complete", a, driveDoc.id, { lease_id: lease });
await fails(() => service("read", b, driveDoc.id), /unavailable/);
// A timed-out operation keeps its original file ID when a new lease recovers it.
await as(b);
const incomplete = await rpc("register_document", [
  driveTrip,
  {
    filename: "retry.pdf",
    mime: "application/pdf",
    byte_size: 10,
    kind: "tickets",
  },
]);
await service("claim", b, incomplete.id, {
  operation: "upload",
  lease_id: lease,
  file_id: "original-google-file",
});
await db.exec("reset role");
await q(
  "update elsewhere_private.drive_files set lease_until=now()-interval '1 second' where document_id=$1",
  [incomplete.id],
);
const recovered = await service("claim", b, incomplete.id, {
  operation: "upload",
  lease_id: nextLease,
  file_id: "never-used-second-file",
});
ok(recovered.file_id === "original-google-file");
await service("release", b, incomplete.id, { lease_id: nextLease });
// Focused design migration pass: default currency, pins-only storage, banners,
// shared quota cutoff, and stale edits. No external provider calls.
await db.exec("reset role");
await db.exec(
  await readFile(
    new URL(
      "../supabase/migrations/003_banners_and_place_details.sql",
      import.meta.url,
    ),
    "utf8",
  ),
);
await as(a);
const { currency: unusedCurrency, ...newTripData } = tripData;
const designTrip = await rpc("save_trip_design", [newTripData, null, null]);
let designSnap = await rpc("snapshot", [designTrip]);
ok(designSnap.trip.currency === "INR");
const plainPlace = await rpc("save_place", [
  designTrip,
  {
    title: "An idea",
    category: "attractions",
    address: "must not persist",
    lat: 1,
    lng: 2,
    link: "https://example.test",
  },
  null,
  null,
]);
let pin = (await rpc("snapshot", [designTrip])).places[0];
ok(pin.lat === null && pin.address === "" && pin.link === "");
await rpc("save_trip_design", [
  { ...designSnap.trip, maps_enabled: true },
  designTrip,
  designSnap.trip.version,
]);
await rpc("save_place", [
  designTrip,
  {
    title: "A selected pin",
    category: "attractions",
    lat: 35,
    lng: 135,
    address: "must not persist",
  },
  plainPlace,
  pin.version,
]);
pin = (await rpc("snapshot", [designTrip])).places[0];
ok(pin.lat === 35 && pin.lng === 135 && pin.address === "");
ok((await rpc("reserve_map_search", [designTrip])).allowed);
await as(b);
await fails(() => rpc("reserve_map_search", [designTrip]), /access/);
await db.exec("reset role");
await q("update elsewhere_private.map_usage set used=2500");
await as(a);
ok(!(await rpc("reserve_map_search", [designTrip])).allowed);
designSnap = await rpc("snapshot", [designTrip]);
const photo = {
  kind: "commons",
  url: "https://upload.wikimedia.org/example.jpg",
  source: "https://commons.wikimedia.org/wiki/File:Example.jpg",
  artist: "Example photographer",
  license: "CC BY 4.0",
  title: "Example",
};
await rpc("set_trip_banner", [designTrip, photo, designSnap.trip.version]);
ok((await rpc("snapshot", [designTrip])).trip.banner.url === photo.url);
await fails(
  () => rpc("set_trip_banner", [designTrip, photo, designSnap.trip.version]),
  /changed/,
);
designSnap = await rpc("snapshot", [designTrip]);
await fails(
  () =>
    rpc("set_trip_banner", [
      designTrip,
      { ...photo, url: "https://untrusted.example/a.png" },
      designSnap.trip.version,
    ]),
  /valid banner/,
);
await fails(
  () =>
    rpc("set_trip_banner", [
      designTrip,
      { kind: "upload", document_id: hiddenDoc.id },
      designSnap.trip.version,
    ]),
  /shared with this trip/,
);
// Finance migration: duplicate delivery, per-record history, and settlement parties.
await db.exec("reset role");
await db.exec(
  await readFile(
    new URL("../supabase/migrations/004_finance_sync.sql", import.meta.url),
    "utf8",
  ),
);
await as(a);
const financeTrip = await rpc("create_trip", [tripData]);
await db.exec("reset role");
await q(
  "insert into public.participants(trip_id,user_id) values($1,$2),($1,$3)",
  [financeTrip, b, c],
);
await as(a);
const localExpense = "77777777-7777-4777-8777-777777777777";
const operation = "88888888-8888-4888-8888-888888888881";
const financeData = {
  title: "Shared lunch",
  date: "2026-11-14",
  payer_id: a,
  currency: "USD",
  base_currency: "USD",
  rate: "1",
  original_minor: 101,
  method: "equal",
  split_input: { [a]: "1", [b]: "1", [c]: "1" },
  queue_owner: a,
};
ok(
  (await rpc("apply_finance_operation", [
    financeTrip,
    operation,
    "save_expense",
    financeData,
    localExpense,
    null,
  ])) === localExpense,
);
ok(
  (await rpc("apply_finance_operation", [
    financeTrip,
    operation,
    "save_expense",
    financeData,
    localExpense,
    null,
  ])) === localExpense,
);
ok((await rpc("snapshot", [financeTrip])).expenses.length === 1);
ok((await rpc("finance_history", [financeTrip, localExpense])).length === 1);
await fails(
  () =>
    rpc("apply_finance_operation", [
      financeTrip,
      "88888888-8888-4888-8888-888888888882",
      "save_expense",
      { ...financeData, queue_owner: b },
      localExpense,
      1,
    ]),
  /account/,
);
await rpc("apply_finance_operation", [
  financeTrip,
  "88888888-8888-4888-8888-888888888883",
  "save_expense",
  { ...financeData, original_minor: 201 },
  localExpense,
  1,
]);
await fails(
  () =>
    rpc("apply_finance_operation", [
      financeTrip,
      "88888888-8888-4888-8888-888888888884",
      "save_expense",
      financeData,
      localExpense,
      1,
    ]),
  /changed/,
);
await rpc("apply_finance_operation", [
  financeTrip,
  "88888888-8888-4888-8888-888888888885",
  "delete_expense",
  { deleted: true, queue_owner: a },
  localExpense,
  2,
]);
await rpc("apply_finance_operation", [
  financeTrip,
  "88888888-8888-4888-8888-888888888886",
  "delete_expense",
  { deleted: false, queue_owner: a },
  localExpense,
  3,
]);
ok((await rpc("finance_history", [financeTrip, localExpense])).length === 4);
ok((await rpc("trip_totals", []))[financeTrip] === "201");
const localSettlement = "99999999-9999-4999-8999-999999999999";
await rpc("apply_finance_operation", [
  financeTrip,
  "88888888-8888-4888-8888-888888888887",
  "save_settlement",
  {
    from_id: a,
    to_id: b,
    amount_minor: 50,
    date: "2026-11-14",
    base_currency: "USD",
    queue_owner: a,
  },
  localSettlement,
  null,
]);
await as(c);
await fails(
  () =>
    rpc("set_deleted", [financeTrip, "settlements", localSettlement, 1, true]),
  /sender or recipient/,
);
await fails(
  () =>
    rpc("apply_finance_operation", [
      financeTrip,
      "88888888-8888-4888-8888-888888888888",
      "delete_settlement",
      { deleted: true, queue_owner: c },
      localSettlement,
      1,
    ]),
  /sender or recipient/,
);
await as(b);
await rpc("set_deleted", [
  financeTrip,
  "settlements",
  localSettlement,
  1,
  true,
]);
await as(c);
await fails(
  () =>
    rpc("set_deleted", [financeTrip, "settlements", localSettlement, 2, false]),
  /sender or recipient/,
);
await as(a);
await rpc("set_deleted", [
  financeTrip,
  "settlements",
  localSettlement,
  2,
  false,
]);
ok((await rpc("finance_history", [financeTrip, localSettlement])).length === 3);
await fails(
  () =>
    q("update public.change_log set entity='expenses' where trip_id=$1", [
      financeTrip,
    ]),
  /permission denied/,
);
await as("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
await fails(
  () => rpc("finance_history", [financeTrip, localExpense]),
  /access/,
);
ok(!(financeTrip in (await rpc("trip_totals", []))));

// Own profile edits and private photo paths stay protected independently of trips.
await db.exec("reset role");
await db.exec(
  await readFile(
    new URL("../supabase/migrations/005_profiles.sql", import.meta.url),
    "utf8",
  ),
);
await as(a);
ok((await rpc("my_profile")).id === a);
const photoPath = `${a}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.webp`;
await q(
  "insert into storage.objects(bucket_id,name,metadata) values('profile-photos',$1,$2)",
  [photoPath, { size: 4096, mimetype: "image/webp" }],
);
ok(
  (await rpc("update_profile", ["  Alex Roadtrip  ", 1, photoPath]))
    .display_name === "Alex Roadtrip",
);
ok((await rpc("my_profile")).avatar_path === photoPath);
await fails(() => rpc("update_profile", ["Stale", 1, null]), /changed/);
await fails(() => rpc("update_profile", [" ", 2, null]), /name/);
await fails(
  () => q("update public.profiles set display_name='forged' where id=$1", [a]),
  /permission denied/,
);
await as(b);
ok(
  (await q("select * from storage.objects where bucket_id='profile-photos'"))
    .length === 0,
);
await fails(
  () =>
    q(
      "insert into storage.objects(bucket_id,name,metadata) values('profile-photos',$1,'{}')",
      [photoPath],
    ),
  /row-level security/,
);
await fails(
  () => rpc("update_profile", ["Jamie", 1, photoPath]),
  /own profile photo/,
);
ok(
  (
    await q("delete from storage.objects where name=$1 returning id", [
      photoPath,
    ])
  ).length === 0,
);
await fails(
  () => rpc("drive_service", ["account-remove", a, null, {}]),
  /permission denied/,
);
await service("account-put", a, null, {
  google_sub: "google-a",
  encrypted_token: "v1.encrypted-placeholder-token-1234567890",
});
await service("account-remove", b);
ok((await service("account-get", a)).google_sub === "google-a");
ok((await service("account-remove", a)).connected === false);
ok((await service("account-get", a)) === null);
await as(a);
ok((await rpc("update_profile", ["Alex Roadtrip", 2, ""])).avatar_path === "");
ok(
  (
    await q("delete from storage.objects where name=$1 returning id", [
      photoPath,
    ])
  ).length === 1,
);

// Thumbnail-host migration accepts Wikimedia's new domain without broadening access.
await db.exec("reset role");
await db.exec(
  await readFile(
    new URL(
      "../supabase/migrations/006_commons_thumbnail_host.sql",
      import.meta.url,
    ),
    "utf8",
  ),
);
await as(a);
const thumbPhoto = {
  ...photo,
  url: "https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Example.jpg/1280px-Example.jpg",
};
let coverSnap = await rpc("snapshot", [financeTrip]);
await rpc("set_trip_banner", [financeTrip, thumbPhoto, coverSnap.trip.version]);
coverSnap = await rpc("snapshot", [financeTrip]);
ok(coverSnap.trip.banner.url === thumbPhoto.url);
for (const url of [
  "https://thumb.wikimedia.org.evil.example/a.jpg",
  "http://thumb.wikimedia.org/a.jpg",
  "https://thumb.wikimedia.org@evil.example/a.jpg",
]) {
  await fails(
    () =>
      rpc("set_trip_banner", [
        financeTrip,
        { ...thumbPhoto, url },
        coverSnap.trip.version,
      ]),
    /valid banner/,
  );
}
await fails(
  () =>
    rpc("set_trip_banner", [
      financeTrip,
      { ...thumbPhoto, source: "https://evil.example/file" },
      coverSnap.trip.version,
    ]),
  /valid banner/,
);
await rpc("set_trip_banner", [financeTrip, photo, coverSnap.trip.version]);
ok((await rpc("snapshot", [financeTrip])).trip.banner.url === photo.url);
await as("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
await fails(
  () =>
    rpc("set_trip_banner", [
      financeTrip,
      thumbPhoto,
      coverSnap.trip.version + 1,
    ]),
  /access/,
);

await db.exec("reset role");
await db.exec(await readFile(new URL("../supabase/migrations/007_trip_currency.sql", import.meta.url), "utf8"));
await as(a);
const currencyData = {
  name: "Currency conversion", destinations: "Test", start_date: "2026-11-14", end_date: "2026-11-18",
  currency: "INR", timezone: "Asia/Kolkata", tags: [], maps_enabled: false, approval_required: true, archived: false,
};
const currencyTrip = await rpc("save_trip_design", [{ ...currencyData, display_currency: "INR", inr_rate: "1", display_inr_rate: "1" }]);
await db.exec("reset role");
await q("insert into public.participants(trip_id,user_id) values($1,$2)", [currencyTrip,b]);
await as(a);
await rpc("save_expense", [currencyTrip, {
  title: "One hundred rupees", date: "2026-11-14", payer_id: a, currency: "INR", original_minor: 10000,
  rate: "1", base_currency: "INR", method: "equal", split_input: { [a]: "1", [b]: "1" }, notes: "",
}]);
await rpc("save_settlement", [currencyTrip, { from_id: b, to_id: a, amount_minor: 1000, date: "2026-11-14", notes: "", base_currency: "INR" }]);
const beforeCurrency = await rpc("snapshot", [currencyTrip]);
await rpc("save_trip_design", [{ ...currencyData, display_currency: "USD", inr_rate: "1", display_inr_rate: "100" },currencyTrip,beforeCurrency.trip.version]);
let currencySnap = await rpc("snapshot", [currencyTrip]);
ok(currencySnap.trip.currency === "INR" && currencySnap.trip.display_currency === "USD" && currencySnap.trip.display_inr_rate === "100");
ok(JSON.stringify(currencySnap.expenses) === JSON.stringify(beforeCurrency.expenses));
ok(JSON.stringify(currencySnap.settlements) === JSON.stringify(beforeCurrency.settlements));
ok(JSON.stringify(currencySnap.history) === JSON.stringify(beforeCurrency.history));
for (const rate of ["0", "-1", "NaN", "1000000001", "1.1234567890123"])
  await fails(() => rpc("save_trip_design", [{ ...currencyData, display_currency: "USD", display_inr_rate: rate },currencyTrip,currencySnap.trip.version]), /conversion rate/);
await fails(() => rpc("save_trip_design", [{ ...currencyData, display_currency: "XYZ", display_inr_rate: "100" },currencyTrip,currencySnap.trip.version]), /Unsupported currency/);
await fails(() => rpc("save_trip_design", [{ ...currencyData, display_currency: "USD", display_inr_rate: "100" },currencyTrip,beforeCurrency.trip.version]), /changed/);
await fails(() => rpc("save_trip_design", [{ ...currencyData, currency: "USD" },currencyTrip,currencySnap.trip.version]), /locked/);
await rpc("save_trip_design", [{ ...currencyData, display_currency: "USD", display_inr_rate: "100.123456789012" },currencyTrip,currencySnap.trip.version]);
currencySnap = await rpc("snapshot", [currencyTrip]);
ok(currencySnap.trip.display_inr_rate === "100.123456789012");
await rpc("save_trip_design", [currencyData,currencyTrip,currencySnap.trip.version]);
currencySnap = await rpc("snapshot", [currencyTrip]);
ok(currencySnap.trip.display_currency === "USD" && currencySnap.trip.display_inr_rate === "100.123456789012");
await rpc("save_trip_design", [{ ...currencyData, display_currency: "INR" },currencyTrip,currencySnap.trip.version]);
currencySnap = await rpc("snapshot", [currencyTrip]);
ok(currencySnap.expenses[0].base_minor === 10000 && currencySnap.trip.display_inr_rate === "1");
await fails(() => q("update public.trips set display_currency='USD' where id=$1", [currencyTrip]), /permission denied/);
await as(c);
await fails(() => rpc("save_trip_design", [{ ...currencyData, display_currency: "USD", display_inr_rate: "100" },currencyTrip,currencySnap.trip.version]), /access/);
await as(a);
const legacyCurrencyTrip = await rpc("save_trip_design", [{ ...currencyData, currency: "USD" }]);
let legacyCurrencySnap = await rpc("snapshot", [legacyCurrencyTrip]);
ok(legacyCurrencySnap.trip.display_currency === "USD" && legacyCurrencySnap.trip.inr_rate === null);
await fails(() => rpc("save_trip_design", [{ ...currencyData, currency: "USD", display_currency: "INR" },legacyCurrencyTrip,legacyCurrencySnap.trip.version]), /conversion rates/);
await rpc("save_trip_design", [{ ...currencyData, currency: "USD", display_currency: "EUR", inr_rate: "100", display_inr_rate: "125" },legacyCurrencyTrip,legacyCurrencySnap.trip.version]);
legacyCurrencySnap = await rpc("snapshot", [legacyCurrencyTrip]);
ok(legacyCurrencySnap.trip.inr_rate === "100" && legacyCurrencySnap.trip.display_inr_rate === "125");

await db.close();
console.log(
  `PostgreSQL migration and ${checks} database assertions passed (currency metadata, authorization, transactions).`,
);
