import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import * as d from '../public/js/domain.js';
import * as t from '../public/js/transport.js';
import {createAttachmentPicker} from '../public/js/attachments.js';
import {journalOpening} from '../public/js/travel-journal.js';
const snapshot = {
  trip: {
    id: "trip",
    start_date: "2026-10-29",
    end_date: "2026-10-31",
    timezone: "Asia/Kolkata",
  },
  places: [
    { id: "p1", title: "Museum", category: "attractions" },
    { id: "p2", title: "Cafe", category: "food" },
  ],
  entries: [
    { id: "e1", place_id: "p1", date: "2026-10-29", position: 0 },
    { id: "e2", place_id: "p2", date: "2026-10-31", position: 1 },
  ],
  documents: [{ id: "doc", filename: "My ticket.pdf", status: "ready" }],
  document_links: [{ document_id: "doc", transport_id: "leg" }],
};
const leg = {
  id: "leg",
  from_entry_id: "e1",
  to_entry_id: "e2",
  mode: "train",
  departure_date: "2026-10-29",
  departure_time: "22:00",
  arrival_date: "2026-10-31",
  arrival_time: "07:30",
  departure_timezone: "Asia/Kolkata",
  arrival_timezone: "Asia/Kolkata",
  service: "Night train",
  notes: "Platform 2",
};

test("connections anchor to their stops and continue across dates without creating places", () => {
  const s = { ...snapshot, transports: [leg] };
  const departure = t.transportConnections(s, "2026-10-29", [s.entries[0]]);
  assert.equal(departure.after.get("e1")[0].leg.id, "leg");
  assert.equal(
    t.transportConnections(s, "2026-10-30", []).loose[0].stage,
    "continuing",
  );
  assert.equal(
    t.transportConnections(s, "2026-10-31", [s.entries[1]]).before.get("e2")[0]
      .stage,
    "end",
  );
  assert.equal(t.transportConnections(s, "2026-11-01", []).loose.length, 0);
  assert.equal(
    t.transportConnections(
      { ...s, transports: [{ ...leg, deleted: true }] },
      "2026-10-29",
      [],
    ).loose.length,
    0,
  );
  assert.equal(s.places.length, 2);
  assert.deepEqual(
    d.itineraryDates({
      ...s,
      transports: [{ ...leg, departure_date: "2026-10-28" }],
    }),
    ["2026-10-28", "2026-10-29", "2026-10-30", "2026-10-31"],
  );
});

test("transport validates endpoints and local departure/arrival times including different timezones", () => {
  assert.doesNotThrow(() => t.validateTransport(leg, snapshot));
  assert.throws(
    () => t.validateTransport({ ...leg, to_entry_id: "e1" }, snapshot),
    /different/,
  );
  assert.throws(
    () => t.validateTransport({ ...leg, to_entry_id: "unknown" }, snapshot),
    /different/,
  );
  assert.throws(
    () => t.validateTransport({ ...leg, departure_date: "" }, snapshot),
    /valid/,
  );
  assert.throws(
    () => t.validateTransport({ ...leg, mode: "spaceship" }, snapshot),
    /type/,
  );
  assert.throws(
    () =>
      t.validateTransport(
        { ...leg, arrival_date: leg.departure_date, arrival_time: "21:00" },
        snapshot,
      ),
    /Arrival/,
  );
  assert.doesNotThrow(() =>
    t.validateTransport(
      {
        ...leg,
        mode: "flight",
        departure_timezone: "Asia/Tokyo",
        departure_time: "23:00",
        arrival_date: leg.departure_date,
        arrival_time: "17:00",
        arrival_timezone: "America/Los_Angeles",
      },
      snapshot,
    ),
  );
});

test("tickets use authenticated document actions, while connectors stay compact and escape text", () => {
  const html = t.transportView(snapshot, {
    ...leg,
    service: '<img onerror="evil()">',
  });
  assert(html.includes('data-action="open-document" data-id="doc"'));
  assert(html.includes('class="transport-connector'));
  assert(html.includes("&lt;img"));
  assert(!html.includes('<img onerror="evil()">'));
  assert(!html.includes("visit-check"));
  const compact = t.transportView(snapshot, leg, "start", { compact: true, disclosureKey: "leg:2026-10-29" });
  assert(compact.includes('data-transport-key="leg:2026-10-29"'));
  assert(compact.indexOf("</summary>") < compact.indexOf("Platform 2"));
  assert(compact.indexOf("</details>") < compact.indexOf('data-action="open-document"'));
  assert.equal((compact.match(/data-action="open-document"/g) || []).length, 1);
  assert(!/<details[^>]*\sopen[\s>]/.test(compact));
  assert(/<details[^>]*\sopen[\s>]/.test(t.transportView(snapshot, leg, "start", { compact: true, expanded: true })));
  assert(
    !t
      .transportView({ ...snapshot, documents: [] }, leg)
      .includes('data-action="open-document"'),
  );
  assert(
    t
      .documentButtons(
        { ...snapshot, _offline: true },
        "transport",
        "leg",
        true,
      )
      .includes("disabled"),
  );
  assert.deepEqual(
    t
      .linkedDocuments(
        {
          ...snapshot,
          documents: [{ ...snapshot.documents[0], place_id: "p1" }],
        },
        "place",
        "p1",
      )
      .map((doc) => doc.id),
    ["doc"],
  );
});

test("an attachment failure retries its link without uploading or creating the document twice", async () => {
  const file = { name: "Voucher.pdf", type: "application/pdf", size: 250 };
  let files = [file],
    uploads = 0,
    saves = 0,
    metadata;
  const input = {
    get files() {
      return files;
    },
    set value(value) {
      if (value === "") files = [];
    },
    setCustomValidity() {},
    reportValidity() {},
  };
  const form = {
    isConnected: true,
    elements: {
      attachment_file: input,
      attachment_filename: { value: "" },
      attachment_private: { checked: false },
      attachment_existing: {},
    },
    querySelector(selector) {
      return this.nodes[selector];
    },
    nodes: {
      ".attachment-chips": {},
      ".attachment-upload-fields": {},
      ".attachment-status": {},
    },
  };
  const store = {
    async upload(trip, chosen, meta, progress) {
      assert.equal(chosen, file);
      uploads++;
      metadata = meta;
      progress(100);
      return "new-doc";
    },
    async saveDocumentLinks(trip, kind, id, documents, version) {
      saves++;
      assert.equal(kind, "place");
      assert.equal(id, "p1");
      assert.equal(version, 0);
      assert.deepEqual(documents, ["new-doc"]);
      if (saves === 1) throw new Error("Temporary connection failure");
      return 1;
    },
  };
  const picker = createAttachmentPicker({
    store,
    snapshot: { ...snapshot, documents: [], document_links: [] },
    target: snapshot.places[0],
  });
  picker.mount(form);
  form.elements.attachment_file.onchange();
  assert.equal(form.elements.attachment_filename.value, "Voucher.pdf");
  form.elements.attachment_filename.value = "Museum booking.pdf";
  await assert.rejects(() => picker.save("p1"), /connection/);
  await picker.save("p1");
  await picker.save("p1");
  assert.equal(uploads, 1);
  assert.equal(saves, 2);
  assert.equal(metadata.filename, "Museum booking.pdf");
  assert.equal(metadata.kind, "bookings");
  assert.equal(metadata.private, false);
});

test("the stop dialog defaults a selected date to 11am, preserves chosen times and retries the same saved stop", async () => {
  const source = await readFile(new URL("../public/js/dialogs.js", import.meta.url), "utf8");
  const activity = source.slice(source.indexOf("  function activity("), source.indexOf("  function transport("));
  let options, pickerOptions, creates = 0, corrections = 0, linkSaves = 0;
  const place = { ...snapshot.places[0], notes: "", tags: [], lat: null, lng: null };
  const s = { ...snapshot, places: [place, snapshot.places[1]], days: [] };
  const ctx = { snapshot: () => s, toast() {}, async refresh() {}, store: {
    async saveEntry(trip, data, old) { if (old) { corrections++; assert.equal(old.id, "saved-stop"); } else creates++; return "saved-stop"; },
  } };
  const factory = new Function("ctx", "present", "createStopPicker", "createAttachmentPicker", "select", "field", "dateOptions", "zones", "val", "validateEntrySchedule", "zoneValid", "confirm", "e", "friendlyMessage", "planEntryTimeEdit", `${activity}; return activity;`);
  const show = factory(ctx, (value) => { options = value; }, (value) => {
    pickerOptions = value;
    return { body: value.schedule, mount() {}, close() {}, remember() {}, read: () => ({ place, data: { title: place.title, category: place.category, notes: "", tags: [], lat: null, lng: null, address: "", link: "" }, notes: "" }) };
  }, () => ({ body: "attachment-box", mount() {}, close() {}, validate() {}, async save() { if (++linkSaves === 1) throw new Error("Network failure"); } }),
  () => "", (label, name, value) => `<input name="${name}" value="${value}">`, () => [], () => "", (form, name) => form.elements[name]?.value || "", d.validateEntrySchedule, () => true, () => {}, d.escapeHtml, (await import('../public/js/errors.js')).friendlyMessage, d.planEntryTimeEdit);
  show(null, { date: "2026-10-29", place_id: "p1" });
  assert(pickerOptions.schedule.includes('name="time" value="11:00"'));
  const listeners = {}, nodes = {};
  const input = (name, value = "") => ({ value, closest: () => ({ firstChild: {} }), addEventListener(type, fn) { listeners[`${name}:${type}`] = fn; } });
  const form = { elements: Object.fromEntries(["category", "notes", "date", "time", "duration", "departure_timezone", "arrival_date", "arrival_time", "arrival_timezone"].map((name) => [name, input(name)])), querySelector: (key) => key === "#remove-entry" ? null : (nodes[key] ||= {}) };
  form.elements.category.value = "attractions";
  options.onMount(form);
  form.elements.date.value = "2026-10-29";
  listeners["date:change"]();
  assert.equal(form.elements.time.value, "11:00");
  form.elements.time.value = "14:30";
  form.elements.date.value = "2026-10-30";
  listeners["date:change"]();
  assert.equal(form.elements.time.value, "14:30");
  await assert.rejects(() => options.submit(form), /Stop saved/);
  await options.submit(form);
  assert.equal(creates, 1); assert.equal(corrections, 1);
});

test("the itinerary renders a transport connection between the place cards without counting it as a visit", async () => {
  const source = await readFile(new URL("../public/js/views.js", import.meta.url), "utf8");
  const body = source.slice(source.indexOf("function importDiscovery("), source.indexOf("function placesView("));
  const { icon } = await import('../public/js/icons.js');
  const { planningBriefView } = await import('../public/js/trip-context-view.js');
  const marker = await import('../public/js/place-types.js');
  const dependencies = { tripThemeArtwork:(await import('../public/js/trip-theme-art.js')).tripThemeArtwork, placeType:marker.placeType, placeMarkerContent:marker.placeMarkerContent, e: d.escapeHtml, placeTags: d.placeTags, journalOpening, datesBetween: d.datesBetween, icon, categoryTag: (id) => d.category(id)[1], button: (label, action, classes, attrs = "") => `<button data-action="${action}" ${attrs}>${label}</button>`, iconButton: () => "", itineraryDates: d.itineraryDates, dateLabel: d.dateLabel, entryDayRole: d.entryDayRole, tripClock: d.tripClock, dayItinerary: t.dayItinerary, transportView: t.transportView, documentButtons: t.documentButtons };
  const render = new Function("planningBriefView", ...Object.keys(dependencies), `${body}; return itineraryView;`)(planningBriefView, ...Object.values(dependencies));
  const s = { ...snapshot, days: [], entries: snapshot.entries.map((entry) => ({ ...entry, date: "2026-10-29", visited: false })), transports: [{ ...leg, arrival_date: "2026-10-29", arrival_time: "23:00" }] };
  const html = render(s, { collapsed: new Set(), expandedDays: new Set(), now: new Date("2026-10-28T12:00:00Z") });
  assert(html.indexOf('data-entry="e1"') < html.indexOf('data-transport="leg"'));
  assert(html.indexOf('data-transport="leg"') < html.indexOf('data-entry="e2"'));
  assert(!html.includes("moments collected"));
  assert(!html.includes('class="progress-overview"'));
  assert(html.indexOf('aria-label="Plan or import itinerary"') < html.indexOf('data-action="import-source"'));
  assert(html.indexOf('data-action="import-source"') < html.indexOf('aria-label="Add to itinerary"'));
  assert(html.indexOf('data-action="share-itinerary"') < html.indexOf('data-action="export-itinerary-pdf"'));
  assert(!html.includes('class="itinerary-import-hint"'));
  assert(html.includes('data-action="open-document"'));
  const folded = render(s, { collapsed: new Set(["2026-10-29"]), expandedDays: new Set(), now: new Date("2026-10-28T12:00:00Z") });
  const dayHeader = folded.slice(folded.indexOf('<section class="day collapsed'), folded.indexOf('<div class="day-body"'));
  assert(dayHeader.includes('class="day-tickets"'));
  assert(dayHeader.includes('data-action="open-document" data-id="doc"'));
  assert(dayHeader.includes("Night train"));
  assert.match(html, /data-action="move-entry-ideas"/);
  assert.match(html, /data-action="move-entry-day"/);
  assert.match(html, /data-action="delete-place" data-id="p1"/);
  assert.doesNotMatch(html, /Remove from day/);
  const ideas = render({ ...s, entries: s.entries.map(entry => ({ ...entry, date: null })), transports: [] }, { collapsed: new Set(), expandedDays: new Set(), now: new Date("2026-10-28T12:00:00Z") });
  assert.match(ideas, /Move to day/);
  assert.match(ideas, /Delete place/);
  assert.doesNotMatch(ideas, /Remove from day|data-action="delete-entry"|data-action="move-entry-ideas"|class="[^"]*assign-day/);
});
