import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../public/js/", import.meta.url);
const source = (name) => readFile(new URL(`${name}.js`, root), "utf8");
const domain = await import(
  `data:text/javascript;base64,${Buffer.from(await source("domain")).toString("base64")}`
);
const doc = {
  id: "doc",
  trip_id: "trip",
  uploader_id: "owner",
  filename: "Ticket.pdf",
  kind: "tickets",
  date: "2026-10-29",
  private: false,
  place_id: "old-place",
  version: 3,
  mime: "application/pdf",
  byte_size: 123,
  path: "original-path",
  status: "ready",
};

test("editor keeps existing details and place links while loading; saves without reupload and rejects account changes", async () => {
  const text = await source("dialogs");
  const body = text.slice(
    text.indexOf("  function editDocument("),
    text.indexOf("  function downloadBlob("),
  );
  let options, finishPlaces, saved;
  const ctx = {
    store: {
      user: { id: "owner" },
      documentPlaces: () =>
        new Promise((resolve) => {
          finishPlaces = resolve;
        }),
      updateDocument: async (original, values) => {
        saved = { original, values };
      },
    },
    snapshot: () => null,
    toast() {},
  };
  const renderField = (_, name, value) =>
    `<input name="${name}" value="${value}">`;
  const renderSelect = (_, name, choices, selected) =>
    `<select name="${name}">${choices.map(([id, label]) => `<option value="${id}" ${selected === id ? "selected" : ""}>${label}</option>`).join("")}</select>`;
  const edit = new Function(
    "ctx",
    "present",
    "field",
    "select",
    "icon",
    "e",
    "validDate",
    "val",
    "checked",
    `${body};return editDocument;`,
  )(
    ctx,
    (value) => (options = value),
    renderField,
    renderSelect,
    () => "",
    domain.escapeHtml,
    domain.validDate,
    (form, name) => form.elements[name].value || "",
    (form, name) => form.elements[name].checked,
  );
  edit(doc);
  assert.match(options.body, /name="filename" value="Ticket.pdf"/);
  assert.match(options.body, /value="tickets" selected/);
  assert.match(options.body, /name="date" value="2026-10-29"/);
  assert.match(options.body, /value="old-place" selected/);
  assert.doesNotMatch(options.body, /type="file"/);
  const form = {
    isConnected: true,
    elements: {
      filename: { value: "  Hotel voucher.pdf  " },
      kind: { value: "bookings" },
      date: { value: "2026-10-30" },
      private: { checked: true },
      place_id: { value: "old-place", innerHTML: "" },
    },
    querySelector: () => ({}),
  };
  const load = options.onMount(form);
  // The user explicitly removes an old link before the optional list arrives.
  form.elements.place_id.value = "";
  finishPlaces([{ id: "new-place", title: "Hotel" }]);
  await load;
  assert.equal(form.elements.place_id.value, "");
  assert.match(form.elements.place_id.innerHTML, /Hotel/);
  await options.submit(form);
  assert.deepEqual(saved.values, {
    filename: "Hotel voucher.pdf",
    kind: "bookings",
    date: "2026-10-30",
    private: true,
    place_id: null,
  });
  assert.equal(saved.original.version, 3);
  assert.notEqual(saved.original, doc);
  ctx.store.user.id = "other";
  await assert.rejects(() => options.submit(form), /Sign in to the account/);
  assert.throws(() => edit(doc), /Only the uploader/);
  const app = await source("app");
  assert(
    app.indexOf('if (action === "edit-document")') <
      app.indexOf("if (!snapshot) return;"),
  );
  assert.match(await source("lazy-dialogs"), /"editDocument"/);
});

test("metadata saves preserve bytes, enforce ownership and revisions, and retain owner access after leaving", async () => {
  const text = await source("store");
  const body = text
    .slice(
      text.indexOf("export class DemoStore"),
      text.indexOf("export class RemoteStore"),
    )
    .replace("export class", "class");
  const DemoStore = new Function(
    "clone",
    "validDate",
    `${body};return DemoStore;`,
  )(structuredClone, domain.validDate);
  const store = Object.create(DemoStore.prototype);
  store.user = { id: "owner" };
  const original = structuredClone(doc);
  store.snapshots = new Map([
    [
      "trip",
      {
        trip: { banner: { kind: "upload", document_id: "doc" }, version: 1 },
        participants: [{ user_id: "owner", active: false }],
        documents: [original],
        places: [{ id: "new-place", title: "Hotel" }],
      },
    ],
  ]);
  const values = {
    filename: "Passport.pdf",
    kind: "ids",
    date: null,
    place_id: "old-place",
    private: true,
  };
  const updated = await store.updateDocument(doc, values);
  assert.equal(updated.version, 4);
  for (const key of ["mime", "byte_size", "path", "trip_id", "status"])
    assert.equal(updated[key], doc[key]);
  assert.deepEqual(store.snapshots.get("trip").trip.banner, {});
  assert.deepEqual(await store.documentPlaces("trip"), []);
  await assert.rejects(() => store.updateDocument(doc, values), /changed/);
  await assert.rejects(
    () => store.updateDocument(updated, { ...values, place_id: "new-place" }),
    /available place/,
  );
  await assert.rejects(
    () => store.updateDocument(updated, { ...values, date: "2026-02-30" }),
    /valid document date/,
  );
  const unlinked = await store.updateDocument(updated, {
    ...values,
    place_id: null,
  });
  assert.equal(unlinked.place_id, null);
  store.user.id = "member";
  await assert.rejects(
    () => store.updateDocument(unlinked, values),
    /Only the uploader/,
  );
  // The deployed store sends the opened revision and nothing about file bytes.
  const remoteBody = text
    .slice(
      text.indexOf("export class RemoteStore"),
      text.indexOf("export async function createStore"),
    )
    .replace("export class", "class");
  const RemoteStore = new Function(
    "normalizeError",
    `${remoteBody};return RemoteStore;`,
  )((error) => new Error(error.message));
  const remote = Object.create(RemoteStore.prototype);
  remote.client = {
    async rpc(name, args) {
      assert.equal(name, "ew_update_document");
      assert.deepEqual(args, { p_id: "doc", p_version: 3, p_data: values });
      return { data: updated };
    },
  };
  assert.deepEqual(await remote.updateDocument(doc, values), updated);
});
