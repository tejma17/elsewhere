import {
  escapeHtml as e,
  entryDayRole,
  localDateTime,
  dateLabel,
  validDate,
  validateEntrySchedule,
} from "./domain.js";
import { icon } from "./icons.js";

export const TRANSPORT_MODES = [
  ["cab", "Cab", "cab"],
  ["bus", "Bus", "bus"],
  ["train", "Train", "train"],
  ["metro", "Metro", "train"],
  ["flight", "Flight", "plane"],
  ["ferry", "Ferry", "ferry"],
  ["walk", "Walk", "walk"],
  ["cycle", "Cycle", "bike"],
  ["other", "Other", "arrow"],
];
export const transportMode = (mode) =>
  TRANSPORT_MODES.find(([id]) => id === mode) || TRANSPORT_MODES.at(-1);
export const transportEntry = (leg) => ({
  ...leg,
  date: leg.departure_date,
  time: leg.departure_time,
});
export const transportStage = (leg, date) =>
  entryDayRole(transportEntry(leg), date, "transport");
export function validateTransport(leg, snapshot) {
  if (!validDate(leg.departure_date) || !validDate(leg.arrival_date))
    throw new Error("Choose valid departure and arrival dates.");
  const stops = snapshot.entries.filter(
    (entry) =>
      !entry.deleted &&
      snapshot.places.find((place) => place.id === entry.place_id)?.category !==
        "transport",
  );
  if (
    leg.from_entry_id === leg.to_entry_id ||
    ![leg.from_entry_id, leg.to_entry_id].every((id) =>
      stops.some((entry) => entry.id === id),
    )
  )
    throw new Error("Choose two different itinerary stops to connect.");
  if (!TRANSPORT_MODES.some(([id]) => id === leg.mode))
    throw new Error("Choose a transport type.");
  validateEntrySchedule(
    transportEntry(leg),
    "transport",
    snapshot.trip.timezone,
  );
}
export function linkedDocuments(snapshot, kind, id) {
  const linked = new Set(
    (snapshot.document_links || [])
      .filter(
        (link) => link[kind === "place" ? "place_id" : "transport_id"] === id,
      )
      .map((link) => link.document_id),
  );
  return (snapshot.documents || []).filter(
    (doc) =>
      doc.status === "ready" &&
      (linked.has(doc.id) || (kind === "place" && doc.place_id === id)),
  );
}
export function documentButtons(snapshot, kind, id, ticket = false) {
  const label = typeof ticket === "string" ? ticket : ticket ? "Ticket" : "";
  return linkedDocuments(snapshot, kind, id)
    .map(
      (doc, index) =>
        `<button type="button" class="linked-document" data-action="open-document" data-id="${e(doc.id)}" title="${e(doc.filename)}" aria-label="Open ${e(doc.filename)}" ${snapshot._offline && !doc._offlineAvailable ? "disabled" : ""}>${icon(label === "Ticket" ? "ticket" : "file")}<span>${label ? `${e(label)}${index ? ` ${index + 1}` : ""}` : e(doc.filename)}</span>${doc.private ? icon("lock") : ""}</button>`,
    )
    .join("");
}
export function transportConnections(snapshot, date, entries) {
  const before = new Map(),
    after = new Map(),
    loose = [];
  for (const leg of (snapshot.transports || [])
    .filter((row) => !row.deleted)
    .sort(
      (a, b) =>
        (a.departure_time || "").localeCompare(b.departure_time || "") ||
        a.id.localeCompare(b.id),
    )) {
    const stage = transportStage(leg, date);
    if (!stage) continue;
    const origin = entries.find((entry) => entry.id === leg.from_entry_id),
      destination = entries.find((entry) => entry.id === leg.to_entry_id);
    const map =
      stage === "start" && origin ? after : destination ? before : null;
    const key = map === after ? origin.id : destination?.id;
    const item = { leg, stage };
    if (!map) loose.push(item);
    else map.set(key, [...(map.get(key) || []), item]);
  }
  return { before, after, loose };
}
// Keep saved stop order. Insert stay boundaries and journeys at their known
// times, retaining their linked/saved position when the schedule is incomplete.
export function dayItinerary(snapshot, date) {
  const places = new Map(snapshot.places.filter(place => !place.deleted).map(place => [place.id, place]));
  const kind = entry => places.get(entry.place_id)?.category;
  const entries = snapshot.entries.filter(entry => !entry.deleted && places.has(entry.place_id) && entryDayRole(entry, date, kind(entry)))
    .sort((a, b) => Number(entryDayRole(a, date, kind(a)) === "start") - Number(entryDayRole(b, date, kind(b)) === "start") || (a.position || 0) - (b.position || 0) || a.id.localeCompare(b.id));
  const connections = transportConnections(snapshot, date, entries);
  const continuingStays = entries.filter(entry => kind(entry) === "stays" && entryDayRole(entry, date, "stays") === "continuing");
  const baseline = connections.loose.map(item => ({ kind: "transport", ...item })), sameDayCheckouts = [];
  const legs = items => (items || []).map(item => ({ kind: "transport", ...item }));
  for (const entry of entries) {
    const stage = entryDayRole(entry, date, kind(entry));
    baseline.push(...legs(connections.before.get(entry.id)));
    if (kind(entry) !== "stays") baseline.push({ kind: "entry", entry, stage });
    else if (stage !== "continuing") baseline.push({ kind: "stay", entry, stage });
    if (kind(entry) === "stays" && date && stage === "start" && entry.arrival_date === date) {
      sameDayCheckouts.push({ kind: "stay", entry, stage: "end" }, ...legs(connections.after.get(entry.id)));
    } else baseline.push(...legs(connections.after.get(entry.id)));
  }
  baseline.push(...sameDayCheckouts);
  const zoneFor = day => snapshot.days?.find(item => item.date === day)?.timezone || snapshot.trip.timezone;
  const instant = row => {
    if (!date || row.stage === "continuing") return null;
    const item = row.leg || row.entry, end = row.stage === "end";
    const day = row.leg ? end ? item.arrival_date : item.departure_date : end ? item.arrival_date : item.date;
    const time = end ? item.arrival_time : row.leg ? item.departure_time : item.time;
    const stay = row.kind === "stay";
    const zone = end && !stay ? item.arrival_timezone || zoneFor(day) : item.departure_timezone || zoneFor(stay ? item.date : day);
    if (!day || !time) return null;
    try { return localDateTime(day, time, zone); } catch { return null; }
  };
  const fixed = [], floating = [];
  for (const row of baseline) {
    row.instant = instant(row);
    if (row.kind === "entry") fixed.push(row);
    else floating.push({ row, slot: fixed.length });
  }
  const slots = Array.from({ length: fixed.length + 1 }, () => []);
  for (const { row, slot: savedSlot } of floating) {
    let slot = savedSlot;
    if (row.instant != null) {
      let lower = 0, upper = fixed.length;
      fixed.forEach((stop, index) => {
        if (stop.instant == null) return;
        if (stop.instant < row.instant) lower = Math.max(lower, index + 1);
        else if (stop.instant > row.instant) upper = Math.min(upper, index);
      });
      // Conflicting stop times must not silently replace the user's order.
      if (lower <= upper) slot = Math.max(lower, Math.min(upper, savedSlot));
    }
    slots[slot].push(row);
  }
  for (const slot of slots) {
    const timed = slot.filter(row => row.instant != null).sort((a, b) => a.instant - b.instant);
    let index = 0;
    slot.forEach((row, i) => { if (row.instant != null) slot[i] = timed[index++]; });
  }
  const sequence = slots.flatMap((slot, index) => [...slot, ...(fixed[index] ? [fixed[index]] : [])]);
  return { entries, sequence, continuingStays, connections };
}
export function transportView(snapshot, leg, stage = "start", { controls = null, details = "", compact = false, expanded = false, disclosureKey = `${leg.id}:${stage}` } = {}) {
  const entryName = (id) => {
    const entry = snapshot.entries.find((entry) => entry.id === id);
    const title =
      snapshot.places.find((place) => place.id === entry?.place_id)?.title ||
      "Saved stop";
    return entry?.deleted ? `${title} · removed stop` : title;
  };
  const [, label, glyph] = transportMode(leg.mode);
  const timing = (date, time, zone) =>
    `${date ? dateLabel(date) : "Unscheduled"}${time ? ` · ${e(time.slice(0, 5))}` : ""}<small>${e(zone || snapshot.trip.timezone)}</small>`;
  const heading = `<div class="transport-heading"><span class="transport-kind">Transport · ${label}</span>${leg.service ? `<strong>${e(leg.service)}</strong>` : ""}${stage === "end" || stage === "continuing" ? `<span class="transport-stage">${stage === "end" ? "Arriving today" : "In transit"}</span>` : ""}</div>`;
  const route = `<p class="transport-route"><span class="transport-from" title="${e(entryName(leg.from_entry_id))}">${e(entryName(leg.from_entry_id))}</span><span class="transport-route-arrow" aria-hidden="true"> → </span><span class="sr-only"> to </span><span class="transport-to" title="${e(entryName(leg.to_entry_id))}">${e(entryName(leg.to_entry_id))}</span></p>`;
  const tickets = documentButtons(snapshot, "transport", leg.id, true);
  const ticketFiles = tickets ? `<div class="entry-documents transport-tickets" aria-label="Travel tickets">${tickets}</div>` : "";
  const body = `<div class="transport-times"><span><b>Depart</b> ${timing(leg.departure_date, leg.departure_time, leg.departure_timezone)}</span><span><b>Arrive</b> ${timing(leg.arrival_date, leg.arrival_time, leg.arrival_timezone)}</span></div>${leg.notes ? `<p class="transport-note">${e(leg.notes)}</p>` : ""}${details}`;
  const shortTime = stage === "end" ? `Arrives ${leg.arrival_time?.slice(0, 5) || "today"}` : stage === "continuing" ? `Until ${dateLabel(leg.arrival_date)}${leg.arrival_time ? ` · ${leg.arrival_time.slice(0, 5)}` : ""}` : [leg.departure_time?.slice(0, 5), leg.arrival_time ? `→ ${leg.arrival_time.slice(0, 5)}${leg.arrival_date !== leg.departure_date ? ` · ${dateLabel(leg.arrival_date)}` : ""}` : ""].filter(Boolean).join(" ");
  const content = (compact ? `<details class="transport-details" data-transport-key="${e(disclosureKey)}" ${expanded ? "open" : ""}><summary>${heading}${route}<span class="transport-summary-meta">${shortTime ? `<span>${e(shortTime)}</span>` : ""}</span><span class="transport-chevron" aria-hidden="true">${icon("down")}</span></summary><div class="transport-expanded">${body}</div></details>` : heading + route + body) + ticketFiles;
  return `<article class="transport-connector ${compact ? "transport-compact" : ""} ${stage !== "start" ? "transport-continuation" : ""}" data-transport="${e(leg.id)}" aria-label="${label} from ${e(entryName(leg.from_entry_id))} to ${e(entryName(leg.to_entry_id))}"><span class="transport-glyph">${icon(glyph)}</span><div class="transport-main">${content}</div>${controls !== null ? controls : !snapshot._offline ? `<button type="button" class="icon-btn" data-action="edit-transport" data-id="${e(leg.id)}" aria-label="Edit ${label.toLowerCase()} connection">${icon("edit")}</button>` : ""}</article>`;
}
