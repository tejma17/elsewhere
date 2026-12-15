import {
  escapeHtml as e,
  CATEGORIES,
  datesBetween,
  dateLabel,
  itineraryDates,
  entryDayRole,
} from "./domain.js";
import { itineraryDayView, categoryTag } from "./views.js";
import { transportView, TRANSPORT_MODES } from "./transport.js";
import { icon } from "./icons.js";
import { placeType,placeMarkerContent } from "./place-types.js";
import { tagField, bindTags } from "./stop-picker.js";
import { confirmRemoval } from "./confirm.js";
import { resolvePlanLegDates } from "./plan-dates.js";

// Draft-only identifiers are generated locally; source IDs never become DOM IDs.
export function reviewSnapshot(saved, rows, legs) {
  const ids = new Map(
    rows.map((row, index) => [row.client_id, `draft-stop-${index}`]),
  );
  return {
    trip: saved.trip,
    days: saved.days.map((day) => ({ ...day, notes: "" })),
    places: rows.map((row, index) => ({
      id: `draft-place-${index}`,
      title: row.title || "Untitled stop",
      category: row.category,
      tags: row.tags || [],
      notes:
        saved.places.find((place) => place.id === row.place_id)?.notes || "",
      lat: row.lat,
      lng: row.lng,
    })),
    entries: rows.map((row, index) => ({
      ...row,
      id: `draft-stop-${index}`,
      place_id: `draft-place-${index}`,
      _reviewIndex: index,
      date: row.date || null,
      time: row.time || null,
      arrival_date: row.arrival_date || null,
      position: index,
      visited: false,
      deleted: false,
    })),
    transports: legs.map((leg, index) => ({
      ...resolvePlanLegDates(leg, rows),
      id: `draft-leg-${index}`,
      _reviewIndex: index,
      from_entry_id: ids.get(leg.from),
      to_entry_id: ids.get(leg.to),
      deleted: false,
    })),
    documents: [],
    document_links: [],
    participants: [],
  };
}

const control = (glyph, label, attr) =>
  `<button type="button" class="icon-btn" ${attr} title="${e(label)}" aria-label="${e(label)}">${icon(glyph)}</button>`;
const field = (label, key, value = "", type = "text", attrs = "") =>
  `<label class="field">${label}<input type="${type}" data-key="${key}" value="${e(value ?? "")}" ${attrs}></label>`;
const select = (label, key, options, selected, attrs = "") =>
  `<label class="field">${label}<select data-key="${key}" ${attrs}>${options.map(([value, text]) => `<option value="${e(value)}" ${value === (selected || "") ? "selected" : ""}>${e(text)}</option>`).join("")}</select></label>`;

export function createPlanReview({
  snapshot,
  rows,
  legs,
  pinReview,
  onError = () => {},
}) {
  let root,
    editing = null,
    tags = null;
  const collapsed = new Set();
  const keyOf = (date) => date || "unscheduled";
  const dayOptions = (value) => {
    const options = [
      ["", "Ideas · unscheduled"],
      ...datesBetween(snapshot.trip.start_date, snapshot.trip.end_date).map(
        (date, i) => [date, `Day ${i + 1} · ${dateLabel(date)}`],
      ),
    ];
    if (value && !options.some(([date]) => date === value))
      options.push([value, `Extra date · ${dateLabel(value)}`]);
    return options;
  };
  const pin = (row, index) =>
    snapshot.trip.maps_enabled
      ? `<div class="plan-pin-review" data-review-pin="${index}">${pinReview(row, index)}</div>`
      : "";
  const editorOpen = (kind, record, date) =>
    editing?.kind === kind &&
    editing.record === record &&
    editing.day === keyOf(date);
  const editorActions = () =>
    `<div class="review-editor-actions"><span class="field-hint">Only this draft changes. Nothing is saved yet.</span><button type="button" class="btn secondary sm" data-review-done>Done editing</button></div>`;
  const stopEditor = (row, index, date) => {
    if (!editorOpen("stop", row, date)) return "";
    const period = ["stays", "transport"].includes(row.category);
    return `<fieldset class="review-editor" data-review-editor="stop" data-row="${index}"><legend>Edit ${row.category === "stays" ? "stay" : "stop"}</legend><div class="form-grid">
      ${field("Place name", "title", row.title, "text", `required maxlength="200" ${row.place_id ? "readonly" : ""}`)}
      ${select(
        "Category",
        "category",
        CATEGORIES.map(([id, label]) => [id, label]),
        row.category,
        row.place_id ? "disabled" : "",
      )}
      ${select(row.category === "stays" ? "Check-in day" : "Day", "date", dayOptions(row.date), row.date)}
      ${field(row.category === "stays" ? "Check-in time" : "Time · optional", "time", row.time, "time")}
      ${period ? `${field(row.category === "stays" ? "Check-out date · optional" : "Arrival date", "arrival_date", row.arrival_date, "date")}${field(row.category === "stays" ? "Check-out time" : "Arrival time", "arrival_time", row.arrival_time, "time")}` : ""}
      <label class="field full">Notes<textarea data-key="notes" rows="2" maxlength="10000">${e(row.notes || "")}</textarea></label>
      <div class="full review-tags">${tagField("Tags")}</div>
    </div><details class="review-more"><summary>Duration, timezone${snapshot.trip.maps_enabled && !row.place_id ? " & map search" : ""}</summary><div class="form-grid">
      ${field("Duration · minutes", "duration", row.duration, "number", 'min="0" max="10080" step="1"')}
      ${field("Timezone · optional", "departure_timezone", row.departure_timezone, "text", 'list="timezones" placeholder="Uses day timezone"')}
      ${row.category === "transport" ? field("Arrival timezone", "arrival_timezone", row.arrival_timezone, "text", 'list="timezones"') : ""}
      ${snapshot.trip.maps_enabled && !row.place_id ? field("Town / region / country · search only", "location_hint", row.location_hint, "text", 'maxlength="200" placeholder="Uses trip destination"') : ""}
    </div></details>${editorActions()}</fieldset>`;
  };
  const legEditor = (leg, index, date) => {
    const original = legs[index];
    if (!editorOpen("leg", original, date)) return "";
    const options = [
      ["", "Choose stop"],
      ...rows.map((row) => [row.client_id, row.title || "Untitled stop"]),
    ];
    const legField = (label, key, value, type = "text", attrs = "") =>
      field(label, key, value, type, attrs).replaceAll(
        "data-key=",
        "data-leg-key=",
      );
    return `<fieldset class="review-editor" data-review-editor="leg" data-leg="${index}"><legend>Edit journey</legend><div class="form-grid">
      ${select("From", "from", options, original.from, "required").replaceAll("data-key=", "data-leg-key=")}
      ${select("To", "to", options, original.to, "required").replaceAll("data-key=", "data-leg-key=")}
      ${select(
        "Transport",
        "mode",
        TRANSPORT_MODES.map(([id, label]) => [id, label]),
        original.mode,
      ).replaceAll("data-key=", "data-leg-key=")}
      ${legField("Service · optional", "service", original.service, "text", 'maxlength="200"')}
      ${["departure", "arrival"].map((side) => `${legField(side === "departure" ? "Departure date · optional" : "Arrival date · optional", `${side}_date`, original[`${side}_date`], "date")}${legField(side === "departure" ? "Departure time" : "Arrival time", `${side}_time`, original[`${side}_time`], "time")}${legField(side === "departure" ? "Departure timezone" : "Arrival timezone", `${side}_timezone`, original[`${side}_timezone`] || snapshot.trip.timezone, "text", 'required list="timezones"')}`).join("")}
      <p class="field-hint full">Leave dates blank to use the days of the connected stops.</p>
      <label class="field full">Notes<textarea data-leg-key="notes" rows="2" maxlength="10000">${e(original.notes || "")}</textarea></label>
    </div>${editorActions()}</fieldset>`;
  };
  const summaryNotes = (place, row) =>
    [place.notes, row.notes]
      .filter(Boolean)
      .map((note) => `<p>${e(note)}</p>`)
      .join("");
  const controls = (kind, index, label) =>
    `<div class="review-card-actions">${control("edit", `Edit ${label}`, `data-review-edit-${kind}="${index}"`)}${control("trash", `Remove ${label} from draft`, `data-review-remove-${kind}="${index}"`)}</div>`;
  const review = {
    stop(s, entry, date) {
      const index = entry._reviewIndex,
        row = rows[index],
        place = s.places[index];
      const summary = summaryNotes(place, row), type=placeType(place);
      const period =
        row.category === "transport"
          ? `<div class="entry-period">Depart ${e(row.date || "Unscheduled")}${row.time ? ` · ${e(row.time.slice(0, 5))}` : ""}${row.arrival_date ? ` · Arrive ${e(dateLabel(row.arrival_date))}${row.arrival_time ? ` ${e(row.arrival_time.slice(0, 5))}` : ""}` : ""}</div>`
          : "";
      return `<article class="entry review-stop" style="--place-color:${type.color}" data-review-stop="${index}" data-entry="${entry.id}" aria-label="${e(place.title)}"><span class="entry-stage-marker place-type-marker" data-place-type="${type.id}" style="--place-color:${type.color}" title="${type.label}" aria-hidden="true">${placeMarkerContent(type)}</span><div class="entry-main"><div class="entry-top"><button type="button" class="entry-title" data-review-edit-stop="${index}">${e(place.title)}</button><span class="entry-time">${row.time ? e(row.time.slice(0, 5)) : ""}${row.duration ? ` · ${row.duration} min` : ""}</span></div><div class="entry-tags">${categoryTag(place.category)}${(row.tags || []).map((tag) => `<span class="entry-custom-tag">${e(tag)}</span>`).join("")}</div>${period}${summary ? `<div class="entry-detail">${summary}</div>` : ""}${pin(row, index)}${stopEditor(row, index, date)}</div>${controls("stop", index, place.title)}</article>`;
    },
    stay(s, entry, date, role = entryDayRole(entry, date, "stays")) {
      const index = entry._reviewIndex,
        row = rows[index],
        place = s.places[index];
      const label = !entry.date
        ? "To schedule"
        : role === "end"
          ? "Check-out"
          : role === "continuing"
            ? "Staying here"
            : "Check-in";
      const time =
        role === "end" ? row.arrival_time : role === "start" ? row.time : "";
      const summary = [place.notes, row.notes].filter(Boolean).join(" · ");
      return `<article class="day-stay review-stay" data-review-stop="${index}" data-stay="${entry.id}" data-stage="${role}" aria-label="${e(place.title)} · ${label}"><div class="day-stay-main"><span class="day-stay-label">Stay · ${label}${time ? ` · ${e(time.slice(0, 5))}` : ""}${role === "start" && row.arrival_date ? ` · until ${e(dateLabel(row.arrival_date))}` : ""}</span><div class="day-stay-line"><span class="day-stay-icon">${icon("bed")}</span><h3><button type="button" data-review-edit-stop="${index}">${e(place.title)}</button></h3></div>${summary ? `<p class="day-stay-notes" title="${e(summary)}">${e(summary)}</p>` : ""}${pin(row, index)}</div>${controls("stop", index, place.title)}${role === "end" && entry.date === date ? "" : stopEditor(row, index, date)}</article>`;
    },
    transport(s, leg, stage, date) {
      return transportView(s, leg, stage, {
        controls: controls("leg", leg._reviewIndex, `${leg.mode} journey`),
        details: legEditor(leg, leg._reviewIndex, date),
      });
    },
    add(date) {
      return `<div class="day-add"><button type="button" class="btn ghost sm" data-review-add="${date || ""}">${icon("plus")} ${date ? "Add a stop" : "Save an idea"}</button><button type="button" class="btn ghost sm" data-review-add-stay="${date || ""}">${icon("bed")} Add stay</button></div>`;
    },
  };
  const markup = () => {
    const draft = reviewSnapshot(snapshot, rows, legs),
      days = itineraryDates(draft);
    return [...days, null]
      .map((date, index) =>
        itineraryDayView(draft, date, index, {
          collapsed,
          expandedDays: new Set(days),
          review,
        }),
      )
      .join("");
  };
  const initialDraft = reviewSnapshot(snapshot, rows, legs);
  for (const date of [...itineraryDates(initialDraft), null]) {
    if (
      !initialDraft.entries.some((entry) =>
        entryDayRole(
          entry,
          date,
          initialDraft.places[entry._reviewIndex].category,
        ),
      ) &&
      !initialDraft.transports.some((leg) =>
        entryDayRole({ ...leg, date: leg.departure_date }, date, "transport"),
      )
    )
      collapsed.add(keyOf(date));
  }
  const body = `<section class="plan-review-itinerary trip-page" id="plan-review-content" aria-label="Review your itinerary by day">${markup()}</section>`;
  const bindEditor = () => {
    tags = null;
    if (editing?.kind !== "stop") return;
    const node = root.querySelector('[data-review-editor="stop"]');
    if (node)
      tags = bindTags(
        {
          elements: { tag_draft: node.querySelector('[name="tag_draft"]') },
          querySelector: (selector) => node.querySelector(selector),
        },
        editing.record.tags || [],
      );
  };
  const draw = () => {
    root.innerHTML = markup();
    bindEditor();
    const count = root.closest("form").querySelector("#preview-count");
    if (count) count.textContent = rows.length;
  };
  const read = () => {
    const node = root?.querySelector("[data-review-editor]");
    if (node && editing?.kind === "stop") {
      const row = editing.record;
      node.querySelectorAll("[data-key]").forEach((input) => {
        const key = input.dataset.key;
        if (
          ["title", "location_hint"].includes(key) &&
          row[key] !== input.value
        ) {
          row.lat = row.lng = null;
          row._pin = null;
        }
        row[key] =
          key === "duration"
            ? input.value === ""
              ? null
              : Number(input.value)
            : input.value;
      });
      row.tags = tags.read();
    } else if (node && editing?.kind === "leg")
      node
        .querySelectorAll("[data-leg-key]")
        .forEach(
          (input) => (editing.record[input.dataset.legKey] = input.value),
        );
    for (const leg of legs) Object.assign(leg, resolvePlanLegDates(leg, rows));
  };
  const focus = (kind, record, date) => {
    read();
    const day = keyOf(date);
    editing = { kind, record, day };
    collapsed.delete(day);
    draw();
    const node = root.querySelector("[data-review-editor]");
    if (node) {
      node.scrollIntoView({ block: "nearest", behavior: "instant" });
      node
        .querySelector("input:not([readonly]),select:not([disabled]),textarea")
        ?.focus({ preventScroll: true });
    }
  };
  const updatePin = (row) => {
    const index = rows.indexOf(row);
    root?.querySelectorAll(`[data-review-pin="${index}"]`).forEach((node) => {
      node.innerHTML = pinReview(row, index);
    });
  };
  function mount(form) {
    root = form.querySelector("#plan-review-content");
    bindEditor();
    root.addEventListener("input", (event) => {
      if (
        editing?.kind !== "stop" ||
        !["title", "location_hint"].includes(event.target.dataset.key)
      )
        return;
      const row = editing.record,
        key = event.target.dataset.key;
      if (row[key] !== event.target.value) {
        row[key] = event.target.value;
        row.lat = row.lng = null;
        row._pin = null;
        updatePin(row);
      }
    });
    root.addEventListener("change", (event) => {
      try {
        const choice = event.target.closest("[data-pin-row]");
        if (choice) {
          const row = rows[Number(choice.dataset.pinRow)],
            candidate = row._pin?.candidates?.[choice.value];
          row.lat = candidate?.lat ?? null;
          row.lng = candidate?.lng ?? null;
          row._pin.message = candidate ? "Pin chosen in review" : "Name only";
          updatePin(row);
        }
        if (event.target.dataset.key === "category") {
          read();
          editing.day = keyOf(editing.record.date);
          collapsed.delete(editing.day);
          draw();
        }
      } catch (error) {
        onError(error);
      }
    });
    root.addEventListener("click", async (event) => {
      const button = event.target.closest(
        "[data-review-day],[data-review-edit-stop],[data-review-edit-leg],[data-review-remove-stop],[data-review-remove-leg],[data-review-add],[data-review-add-stay],[data-review-done]",
      );
      if (!button) return;
      event.preventDefault();
      event.stopPropagation();
      try {
        const date = button.closest(".day")?.dataset.day;
        if (button.hasAttribute("data-review-day")) {
          read();
          editing = null;
          const key = button.dataset.reviewDay;
          collapsed.has(key) ? collapsed.delete(key) : collapsed.add(key);
          draw();
          root
            .querySelector(`[data-review-day="${key}"]`)
            ?.focus({ preventScroll: true });
          return;
        }
        if (button.hasAttribute("data-review-done")) {
          const node = root.querySelector("[data-review-editor]");
          for (const input of node.querySelectorAll("input,select,textarea"))
            if (!input.reportValidity()) return;
          read();
          const destination = keyOf(
            editing.kind === "stop"
              ? editing.record.date
              : editing.record.departure_date,
          );
          collapsed.delete(destination);
          editing = null;
          draw();
          return;
        }
        if (button.hasAttribute("data-review-edit-stop")) {
          focus(
            "stop",
            rows[Number(button.dataset.reviewEditStop)],
            date === "unscheduled" ? null : date,
          );
          return;
        }
        if (button.hasAttribute("data-review-edit-leg")) {
          focus(
            "leg",
            legs[Number(button.dataset.reviewEditLeg)],
            date === "unscheduled" ? null : date,
          );
          return;
        }
        if (
          button.hasAttribute("data-review-add") ||
          button.hasAttribute("data-review-add-stay")
        ) {
          read();
          const stay = button.hasAttribute("data-review-add-stay"),
            day = stay
              ? button.dataset.reviewAddStay
              : button.dataset.reviewAdd;
          const row = {
            client_id: `draft_${crypto.randomUUID()}`,
            title: "",
            date: day,
            time: "",
            category: stay ? "stays" : "other",
            notes: "",
            tags: [],
          };
          rows.push(row);
          focus("stop", row, day);
          return;
        }
        if (button.hasAttribute("data-review-remove-stop")) {
          const index = Number(button.dataset.reviewRemoveStop),
            row = rows[index];
          const connected = legs.filter((leg) =>
            [leg.from, leg.to].includes(row.client_id),
          );
          if (
            !(await confirmRemoval(
              "Remove this draft stop?",
              `Your saved itinerary is unchanged.${connected.length ? ` Its ${connected.length} draft connection(s) will also be removed.` : ""}`,
              "Remove stop",
            ))
          )
            return;
          read();
          rows.splice(index, 1);
          for (const leg of connected) legs.splice(legs.indexOf(leg), 1);
          editing = null;
          draw();
          return;
        }
        if (button.hasAttribute("data-review-remove-leg")) {
          if (
            !(await confirmRemoval(
              "Remove this draft connection?",
              "Your saved itinerary is unchanged.",
              "Remove connection",
            ))
          )
            return;
          read();
          legs.splice(Number(button.dataset.reviewRemoveLeg), 1);
          editing = null;
          draw();
        }
      } catch (error) {
        onError(error);
      }
    });
  }
  return {
    body,
    mount,
    read,
    updatePin,
    focusRow: (row) => focus("stop", row, row.date),
    focusLeg: (leg) => focus("leg", leg, leg.departure_date),
  };
}
