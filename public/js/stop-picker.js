import { friendlyMessage } from "./errors.js";
import { CATEGORIES, category, placeTags, escapeHtml as e } from "./domain.js";
import { icon } from "./icons.js";
import { confirmRemoval } from "./confirm.js";
import {
  searchPlaces,
  reversePlace,
  loadLeaflet,
  streetLayer,
  SearchLimitError,
} from "./maps.js";

export const tagField = (label = "Tags") =>
  `<div class="field tag-field"><label for="tag-input">${e(label)}</label><div class="tag-editor"><ul class="tag-chips" aria-label="Added tags"></ul><input id="tag-input" name="tag_draft" maxlength="60" autocomplete="off" placeholder="Add a tag…" aria-describedby="tag-hint"></div><span id="tag-hint" class="field-hint" role="status">Press Enter to add a tag.</span></div>`;

export function bindTags(form, initial = []) {
  const input = form.elements.tag_draft,
    list = form.querySelector(".tag-chips"),
    hint = form.querySelector("#tag-hint");
  let tags = [...initial];
  const removeTag = async (index) => {
    if (
      !(await confirmRemoval(
        "Remove this tag?",
        `Remove “${tags[index]}” from this edit? Save the form to apply the change.`,
        "Remove tag",
      ))
    )
      return;
    tags.splice(index, 1);
    input.setCustomValidity("");
    hint.textContent = "Press Enter to add a tag.";
    render();
    input.focus();
  };
  const render = () => {
    list.innerHTML = tags
      .map(
        (tag, i) =>
          `<li class="tag-chip"><span>${e(tag)}</span><button type="button" data-remove-tag="${i}" aria-label="Remove tag ${e(tag)}">${icon("close")}</button></li>`,
      )
      .join("");
    list.querySelectorAll("[data-remove-tag]").forEach((button) => {
      button.onclick = () => removeTag(Number(button.dataset.removeTag));
    });
  };
  const add = () => {
    const text = input.value.trim();
    if (!text) return true;
    if (tags.some((tag) => tag.toLowerCase() === text.toLowerCase())) {
      input.value = "";
      return true;
    }
    const message =
      tags.length >= 12
        ? "You can add up to 12 tags."
        : [...tags, text].join(", ").length > 300
          ? "Keep the tags under 300 characters in total."
          : "";
    input.setCustomValidity(message);
    hint.textContent = message || "Press Enter to add another tag.";
    if (message) return false;
    tags.push(text);
    input.value = "";
    render();
    return true;
  };
  input.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      if (!add()) input.reportValidity();
    } else if (event.key === "Backspace" && !input.value) {
      if (tags.length) {
        event.preventDefault();
        removeTag(tags.length - 1);
      }
    }
  });
  input.addEventListener("input", () => input.setCustomValidity(""));
  input.addEventListener("blur", add);
  render();
  return {
    read() {
      if (!add()) throw new Error(input.validationMessage);
      return [...tags];
    },
    set(value) {
      tags = [...value];
      input.value = "";
      input.setCustomValidity("");
      hint.textContent = "Press Enter to add a tag.";
      render();
    },
  };
}

// One place field for saved stops and map search. Provider labels stay transient.
export function createStopPicker({
  snapshot: s,
  place,
  defaults = {},
  activity = false,
  notes = "",
  schedule = "",
  attachments = "",
  onChoose = () => {},
  reserve,
}) {
  const mapOn = s.trip.maps_enabled;
  const stayMode = (place?.category || defaults.category) === "stays";
  let selected =
    place && (activity || !defaults.find || !mapOn || place.lat != null)
      ? { title: place.title, lat: place.lat, lng: place.lng, place }
      : defaults.lat != null
        ? {
            title: "Pinned stop",
            lat: defaults.lat,
            lng: defaults.lng,
            source: "map",
          }
        : null;
  let form,
    input,
    results,
    status,
    details,
    tags,
    rows = [],
    active = -1,
    timer,
    controller,
    generation = 0,
    closed = false,
    nameOnly = false,
    pinMap,
    marker;
  const body = `<div class="stop-editor"><section class="stop-search"><label class="field" for="stop-search">${stayMode ? mapOn ? "Find a stay" : "Stay name" : mapOn ? "Find a place" : "Place name"}</label><div class="stop-search-input">${icon("search")}<input id="stop-search" name="title" value="${e(selected?.title || place?.title || "")}" placeholder="${stayMode ? mapOn ? "Search a hotel, hostel, or homestay…" : "Name your hotel, hostel, or stay…" : mapOn ? "Search a café, attraction, or place…" : "Name a place or search saved places…"}" required maxlength="200" autocomplete="off" role="combobox" aria-autocomplete="list" aria-controls="place-results" aria-expanded="false" aria-describedby="place-search-status"></div><p id="place-search-status" class="settings-help" role="status">${mapOn ? "Type 3 or more characters to search." : "Add a name. Saved places appear as you type."}</p><div id="place-results" class="search-results stop-results" role="listbox" aria-label="Place search results" hidden></div>${mapOn ? `<div class="stop-search-footer"><span class="search-data-credit">© OpenStreetMap · Powered by <a href="https://www.geoapify.com/" target="_blank" rel="noopener">Geoapify</a></span><button type="button" class="text-button" id="choose-map-pin">Choose on map</button></div><details class="stop-pin-details" id="stop-pin-details" hidden><summary>Preview pin on map</summary><div id="pin-preview" class="pin-preview"></div></details>` : ""}</section><fieldset id="stop-details" class="stop-details" hidden disabled><legend class="sr-only">Stop details</legend><div class="form-grid"><label class="field">Category<select name="category">${CATEGORIES.filter(([id]) => id !== "transport" || place?.category === "transport").map(([id, label]) => `<option value="${id}" ${id === category(place?.category || defaults.category || "attractions")[0] ? "selected" : ""}>${e(label)}</option>`).join("")}</select></label><div>${tagField()}</div><label class="field full stop-notes">${activity ? "Visit notes" : "Notes"}<textarea class="stop-notes-input" name="notes" rows="4" maxlength="10000" placeholder="When to go, what to try, booking details…">${e(activity ? notes : place?.notes || "")}</textarea></label></div>${schedule}${attachments}</fieldset></div>`;

  const hideResults = () => {
    results.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    active = -1;
  };
  const reveal = () => {
    const ready = Boolean(
      selected || ((!mapOn || nameOnly) && input.value.trim()),
    );
    details.hidden = !ready;
    details.disabled = !ready;
    form.querySelector("button[type=submit]").disabled = !ready;
  };
  const nameOnlyStatus = () =>
    input.value.trim()
      ? "Search limit reached. Save this name without a pin and locate it later."
      : "Search limit reached. Enter a place name to continue.";
  const drawPin = () => {
    marker?.remove();
    marker = null;
    if (!pinMap || selected?.lat == null) return;
    marker = globalThis.L.circleMarker([selected.lat, selected.lng], {
      radius: 10,
      color: "#fff",
      weight: 3,
      fillColor: "#fd7766",
      fillOpacity: 1,
    }).addTo(pinMap);
    pinMap.setView([selected.lat, selected.lng], 15);
  };
  const choose = (row) => {
    generation++;
    clearTimeout(timer);
    controller?.abort();
    selected = row;
    input.value = row.title;
    hideResults();
    status.textContent = row.place
      ? "Saved place selected."
      : row.lat != null
        ? "Place selected."
        : "Place selected.";
    if (activity) {
      form.elements.category.value = category(
        row.place?.category || defaults.category || "attractions",
      )[0];
      tags.set(row.place ? placeTags(row.place) : []);
      form.elements.category.dispatchEvent(
        new Event("change", { bubbles: true }),
      );
    }
    if (mapOn) form.querySelector("#stop-pin-details").hidden = row.lat == null;
    reveal();
    drawPin();
    onChoose(row.place || null);
  };
  const renderResults = (next) => {
    rows = next;
    active = -1;
    input.removeAttribute("aria-activedescendant");
    results.innerHTML = rows
      .map(
        (row, i) =>
          `<button type="button" id="place-result-${i}" class="search-result" role="option" aria-selected="false" tabindex="-1" data-result="${i}"><strong>${e(row.title)}</strong><span>${e(row.place ? "Saved place" : row.label || "Map result")}</span></button>`,
      )
      .join("");
    results.hidden = !rows.length;
    input.setAttribute("aria-expanded", String(Boolean(rows.length)));
    results.querySelectorAll("[data-result]").forEach((button) => {
      button.onmousedown = (event) => event.preventDefault();
      button.onclick = () => choose(rows[Number(button.dataset.result)]);
    });
  };
  const search = async () => {
    const query = input.value.trim(),
      request = ++generation;
    controller?.abort();
    if (query.length < 3 || selected) return;
    controller = new AbortController();
    const saved = activity
      ? s.places
          .filter(
            (p) =>
              !p.deleted && p.category !== "transport" && (!stayMode || p.category === "stays") && p.title.toLowerCase().includes(query.toLowerCase()),
          )
          .slice(0, 5)
          .map((p) => ({ title: p.title, lat: p.lat, lng: p.lng, place: p }))
      : [];
    renderResults(saved);
    if (!mapOn) {
      status.textContent = saved.length
        ? "Choose a saved place, or keep your new name."
        : "Add a new place.";
      return;
    }
    if (nameOnly) {
      status.textContent = nameOnlyStatus();
      return;
    }
    status.textContent = "Finding places…";
    try {
      const found = await searchPlaces(query, controller.signal, reserve);
      if (closed || request !== generation) return;
      renderResults([
        ...saved,
        ...found.filter(
          (row) =>
            !saved.some(
              (p) =>
                p.title === row.title && p.lat === row.lat && p.lng === row.lng,
            ),
        ),
      ]);
      status.textContent = rows.length
        ? "Choose a result to use its name and pin."
        : "No matches. Try adding the city, or choose a pin on the map.";
    } catch (error) {
      if (!closed && request === generation && error.name !== "AbortError") {
        if (error instanceof SearchLimitError) {
          nameOnly = true;
          form.querySelector('label[for="stop-search"]').textContent =
            "Place name";
          input.placeholder = "Name this place…";
          status.textContent = nameOnlyStatus();
          reveal();
        } else status.textContent = friendlyMessage(error);
      }
    }
  };
  const showMap = async () => {
    if (pinMap) {
      pinMap.invalidateSize();
      return;
    }
    try {
      const L = await loadLeaflet(),
        host = form.querySelector("#pin-preview");
      if (closed || !host?.isConnected || pinMap) return;
      pinMap = L.map(host, {
        scrollWheelZoom: false,
        minZoom: 1,
        maxZoom: 19,
      }).setView(
        selected?.lat != null ? [selected.lat, selected.lng] : [20.59, 78.96],
        selected?.lat != null ? 15 : 3,
      );
      streetLayer(L, { reserve }).addTo(pinMap);
      drawPin();
      pinMap.on("click", async (event) => {
        choose({
          title: input.value.trim() || "Pinned stop",
          lat: event.latlng.lat,
          lng: event.latlng.lng,
          source: "map",
        });
        const request = generation;
        controller = new AbortController();
        try {
          const row = await reversePlace(
            selected.lat,
            selected.lng,
            controller.signal,
            reserve,
          );
          if (!closed && request === generation && row) {
            selected = { ...selected, title: row.title };
            input.value = row.title;
            status.textContent = "Pin selected.";
          }
        } catch (error) {
          if (!closed && request === generation && error.name !== "AbortError")
            status.textContent = `Pin selected. ${friendlyMessage(error)}`;
        }
      });
    } catch (error) {
      if (!closed) status.textContent = friendlyMessage(error);
    }
  };
  return {
    body,
    mount(target) {
      form = target;
      form.classList.add("stop-modal-body");
      input = form.elements.title;
      results = form.querySelector("#place-results");
      status = form.querySelector("#place-search-status");
      details = form.querySelector("#stop-details");
      tags = bindTags(form, place ? placeTags(place) : []);
      input.addEventListener("input", () => {
        generation++;
        clearTimeout(timer);
        controller?.abort();
        selected = null;
        rows = [];
        hideResults();
        drawPin();
        reveal();
        if (mapOn) form.querySelector("#stop-pin-details").hidden = !pinMap;
        status.textContent = nameOnly
          ? nameOnlyStatus()
          : input.value.trim().length < 3
            ? mapOn
              ? "Type 3 or more characters to search."
              : "Add a name. Saved places appear as you type."
            : "Finding places…";
        if (input.value.trim().length >= 3) timer = setTimeout(search, 400);
      });
      input.addEventListener("keydown", (event) => {
        if (event.isComposing) return;
        if (
          ["ArrowDown", "ArrowUp"].includes(event.key) &&
          rows.length &&
          !results.hidden
        ) {
          event.preventDefault();
          active =
            active < 0
              ? event.key === "ArrowDown"
                ? 0
                : rows.length - 1
              : (active + (event.key === "ArrowDown" ? 1 : -1) + rows.length) %
                rows.length;
          const options = results.querySelectorAll("[role=option]");
          options.forEach((option, i) =>
            option.setAttribute("aria-selected", String(i === active)),
          );
          input.setAttribute("aria-activedescendant", options[active].id);
          options[active].scrollIntoView({ block: "nearest" });
        } else if (
          event.key === "Enter" &&
          ((!selected && mapOn && !nameOnly) ||
            (!results.hidden && (!nameOnly || active >= 0)))
        ) {
          event.preventDefault();
          if (active >= 0 && !results.hidden) choose(rows[active]);
          else {
            clearTimeout(timer);
            search();
          }
        } else if (event.key === "Escape" && !results.hidden) {
          event.preventDefault();
          event.stopPropagation();
          hideResults();
        }
      });
      input.addEventListener("focus", () => {
        if (!selected && rows.length && input.value.trim().length >= 3)
          renderResults(rows);
      });
      form.addEventListener("focusin", (event) => {
        if (!event.target.closest(".stop-search")) hideResults();
      });
      const pinDetails = form.querySelector("#stop-pin-details");
      pinDetails?.addEventListener("toggle", () => {
        if (pinDetails.open) showMap();
      });
      form.querySelector("#choose-map-pin")?.addEventListener("click", () => {
        pinDetails.hidden = false;
        pinDetails.open = true;
      });
      if (selected) choose(selected);
      else reveal();
      if (defaults.find && place?.title && !selected) search();
      if (!selected) input.focus({ preventScroll: true });
    },
    read() {
      if (mapOn && !selected && !nameOnly)
        throw new Error("Choose a search result or a pin on the map first.");
      const title = mapOn && selected ? selected.title : input.value.trim();
      if (!title) throw new Error("Give this place a name.");
      return {
        place: selected?.place || null,
        notes: form.elements.notes.value,
        data: {
          title,
          category: form.elements.category.value,
          notes: activity
            ? selected?.place?.notes || ""
            : form.elements.notes.value,
          tags: tags.read(),
          address: "",
          link: "",
          lat: mapOn
            ? (selected?.lat ?? null)
            : (selected?.place?.lat ?? place?.lat ?? null),
          lng: mapOn
            ? (selected?.lng ?? null)
            : (selected?.place?.lng ?? place?.lng ?? null),
        },
      };
    },
    remember(record) {
      if (selected) selected.place = record;
      else selected = { ...record, place: record };
    },
    close() {
      closed = true;
      generation++;
      clearTimeout(timer);
      controller?.abort();
      pinMap?.remove();
    },
  };
}
