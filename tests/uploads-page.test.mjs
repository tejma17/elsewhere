import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { documentUploadTargets, documentTargetKind } from "../public/js/document-upload-context.js";
import { defaultTripDate, bindTripDates } from "../public/js/trip-dates.js";
import { linkedDocuments } from "../public/js/transport.js";
import { friendlyMessage } from "../public/js/errors.js";
const root = new URL("../public/js/", import.meta.url);
const domain = await import(
  `data:text/javascript;base64,${Buffer.from(await readFile(new URL("domain.js", root))).toString("base64")}`
);
const dialogs = await readFile(new URL("dialogs.js", root), "utf8");
const uploadSource = dialogs.slice(
  dialogs.indexOf("  async function upload("),
  dialogs.indexOf("  async function openDocument("),
);
const renderSelect = (label, name, items) =>
  `<select name="${name}">${items.map(([id, text]) => `<option value="${id}">${text}</option>`).join("")}</select>`;
function harness(store, snapshot = null) {
  let options;
  const ctx = {
    store: { user: { id: "owner" }, ...store },
    snapshot: () => snapshot,
    toast() {},
  };
  const show = new Function(
    "ctx",
    "present",
    "select",
    "field",
    "icon",
    "e",
    "validateFile",
    "val",
    "checked",
    "documentUploadTargets", "documentTargetKind", "defaultTripDate", "linkedDocuments", "friendlyMessage",
    `${uploadSource}; return upload;`,
  )(
    ctx,
    (value) => {
      options = value;
      return value;
    },
    renderSelect,
    () => "",
    () => "",
    domain.escapeHtml,
    domain.validateFile,
    (form, name) => form.elements[name]?.value || "",
    (form, name) => Boolean(form.elements[name]?.checked),
    documentUploadTargets, documentTargetKind, defaultTripDate, linkedDocuments, friendlyMessage,
  );
  return {
    show,
    get options() {
      return options;
    },
  };
}
function uploadForm() {
  const listeners = {};
  const node = (name, value = "") => ({
    value,
    addEventListener(event, fn) {
      listeners[`${name}:${event}`] = fn;
    },
  });
  const file = { name: "Ticket.pdf", type: "application/pdf", size: 100 };
  const progress = { value: 0 },
    progressText = {};
  const nodes = {
    "#upload-trip-status": {},
    "#retry-upload-trip": {},
    'button[type="submit"]': {},
    "#upload-progress": {
      hidden: true,
      querySelector: (name) => (name === "progress" ? progress : progressText),
    },
  };
  let placeValue = "",
    placeMarkup = "";
  const form = {
    isConnected: true,
    dataset: {},
    elements: {
      trip_id: node("trip_id"),
      file: { ...node("file"), files: [file], setCustomValidity() {}, reportValidity() {} },
      filename: node("filename"),
      kind: node("kind", "tickets"),
      attachment_type: node("attachment_type", "transport"),
      date: node("date"),
      private: { checked: false },
      place_id: {
        addEventListener(event, fn) { listeners[`place_id:${event}`] = fn; },
        get innerHTML() {
          return placeMarkup;
        },
        set innerHTML(value) {
          placeMarkup = value;
          placeValue = "";
        },
        get value() {
          return placeValue;
        },
        set value(value) {
          placeValue = value;
        },
      },
    },
    querySelector: (name) => nodes[name],
  };
  return { form, listeners, nodes, file };
}

test("My uploads can upload without an open-trip snapshot and ignores stale trip loads", async () => {
  let resolveFirst, uploaded;
  const first = new Promise((resolve) => {
    resolveFirst = resolve;
  });
  const a = { id: "a", name: "Trip A", start_date: "2026-10-20" },
    b = { id: "b", name: "Trip B", start_date: "2026-10-29" };
  const h = harness({
    async listTrips() {
      return [a, b];
    },
    async snapshot(id) {
      return id === "a"
        ? first
        : {
            trip: b,
            places: [
              { id: "b-place", title: "B museum", category: "attractions" },
            ],
          };
    },
    async upload(trip, file, meta, progress) {
      uploaded = { trip, file, meta };
      assert.equal(form.elements.trip_id.disabled, true);
      progress(100);
    },
  });
  await h.show({ chooseTrip: true });
  assert(h.options.body.includes('name="trip_id"'));
  const { form, listeners, nodes, file } = uploadForm();
  h.options.onMount(form);
  await assert.rejects(() => h.options.submit(form), /Choose a trip/);
  form.elements.trip_id.value = "a";
  const older = listeners["trip_id:change"]();
  form.elements.trip_id.value = "b";
  await listeners["trip_id:change"]();
  form.elements.attachment_type.value = "place";
  listeners["attachment_type:change"]();
  resolveFirst({ trip: a, places: [{ id: "a-place", title: "A hotel" }] });
  await older;
  assert(nodes["#upload-trip-status"].textContent.includes("Trip B"));
  assert(form.elements.place_id.innerHTML.includes("b-place"));
  assert(!form.elements.place_id.innerHTML.includes("a-place"));
  listeners["file:change"]();
  assert.equal(form.elements.filename.value, "Ticket.pdf");
  form.elements.filename.value = "Island ferry.pdf";
  form.elements.place_id.value = "b-place";
  form.elements.private.checked = true;
  await h.options.submit(form);
  assert.equal(uploaded.trip, "b");
  assert.equal(uploaded.file, file);
  assert.equal(uploaded.meta.filename, "Island ferry.pdf");
  assert.equal(uploaded.meta.place_id, "b-place");
  assert.equal(uploaded.meta.private, true);
  assert.equal(uploaded.meta.date, b.start_date);
  assert(!form.elements.trip_id.disabled);
});

test("document types filter targets and retrying a journey link retains uploads and existing attachments", async () => {
  const snapshot = {
    trip: { id: "trip", name: "Mountains", start_date: "2031-01-01" },
    places: [{ id: "museum", title: "Museum", category: "attractions" }, { id: "hotel", title: "Hotel", category: "stays" }, { id: "gone", title: "Removed hotel", category: "stays", deleted: true }],
    entries: [{ place_id: "hotel", date: "2031-01-02" }],
    transports: [{ id: "train", service: "Mountain train", departure_date: "2031-01-03", attachment_version: 4 }],
    documents: [{ id: "previous", status: "ready" }],
    document_links: [{ transport_id: "train", document_id: "previous" }],
  };
  let uploads = 0, links = 0;
  const h = harness({
    async upload() { uploads++; return "new-file"; },
    async snapshot() { return snapshot; },
    async saveDocumentLinks(trip, kind, id, documents, version) {
      assert.deepEqual([trip, kind, id, documents, version], ["trip", "transport", "train", ["previous", "new-file"], 4]);
      if (++links === 1) throw new Error("Try again");
    },
  }, snapshot);
  await h.show();
  const { form, listeners } = uploadForm();
  h.options.onMount(form);
  assert.equal(form.elements.date.value, snapshot.trip.start_date);
  assert(form.elements.place_id.innerHTML.includes("train"));
  assert(!form.elements.place_id.innerHTML.includes("hotel"));
  for (const [kind, type, included, excluded] of [["bookings", "stay", "hotel", "museum"], ["other", "place", "museum", "hotel"]]) {
    form.elements.kind.value = kind; listeners["kind:change"]();
    assert.equal(form.elements.attachment_type.value, type);
    assert(form.elements.place_id.innerHTML.includes(included));
    assert(!form.elements.place_id.innerHTML.includes(excluded));
    assert(!form.elements.place_id.innerHTML.includes("gone"));
  }
  form.elements.kind.value = "tickets"; listeners["kind:change"]();
  form.elements.place_id.value = "train"; listeners["place_id:change"]();
  assert.equal(form.elements.date.value, "2031-01-03");
  await assert.rejects(() => h.options.submit(form), /File saved in Documents/);
  await h.options.submit(form);
  assert.equal(uploads, 1);
  assert.equal(links, 2);
  form.elements.date.value = "2031-01-02"; listeners["date:change"]();
  form.elements.attachment_type.value = "stay"; listeners["attachment_type:change"]();
  form.elements.place_id.value = "hotel"; listeners["place_id:change"]();
  assert.equal(form.elements.date.value, "2031-01-02");
});

test("empty date pickers start on trip dates and existing dates remain unchanged", () => {
  let focus;
  const form = { elements: { departure_date: { value: "2031-01-02" } }, addEventListener: (_, fn) => { focus = fn; } };
  bindTripDates(form, () => ({ start_date: "2031-01-01" }));
  const input = { type: "date", name: "date", value: "", dispatchEvent() {} };
  focus({ target: input }); assert.equal(input.value, "2031-01-01");
  input.value = "2031-01-03"; focus({ target: input }); assert.equal(input.value, "2031-01-03");
  input.value = ""; input.name = "arrival_date"; focus({ target: input }); assert.equal(input.value, "2031-01-02");
});

test("trip-workspace uploads keep their current trip; accounts without trips get useful actions", async () => {
  let trip;
  const h = harness(
    {
      async upload(id) {
        trip = id;
      },
    },
    {
      trip: { id: "current", name: "Current trip", start_date: "2026-10-29" },
      places: [],
    },
  );
  await h.show();
  assert(!h.options.body.includes('name="trip_id"'));
  const { form } = uploadForm();
  form.elements.filename.value = "Ticket.pdf";
  h.options.onMount(form);
  await h.options.submit(form);
  assert.equal(trip, "current");
  const empty = harness({
    async listTrips() {
      return [];
    },
  });
  await empty.show({ chooseTrip: true });
  assert(!empty.options.submit);
  assert(empty.options.body.includes('data-action="new-trip"'));
  assert(empty.options.body.includes('data-action="join"'));
});

test("the personal document page offers Upload even when it has no files", async () => {
  const source = await readFile(new URL("views.js", root), "utf8");
  const body = source
    .slice(
      source.indexOf("export function documentsView("),
      source.indexOf("function expensesView("),
    )
    .replace("export function", "function");
  const render = new Function(
    "e",
    "icon",
    "button",
    "iconButton",
    "dateLabel",
    "empty",
    `${body}; return documentsView;`,
  )(
    domain.escapeHtml,
    () => "",
    (label, action) => `<button data-action="${action}">${label}</button>`,
    () => "",
    domain.dateLabel,
    () => "No files",
  );
  const html = render({ documents: [] }, { id: "owner" }, true, "", true);
  assert(html.includes('data-action="upload"> Upload document'));
  const app = await readFile(new URL("app.js", root), "utf8");
  assert(
    app.indexOf('if (action === "upload")') <
      app.indexOf("if (!snapshot) return;"),
  );
});
