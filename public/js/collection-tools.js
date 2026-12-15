import { escapeHtml as e } from "./domain.js";
import { icon } from "./icons.js";
const sortChoices = new Map();

export const searchText = (value) => String(value ?? "")
  .normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

export function matchesSearch(value, query) {
  const text = searchText(value);
  return searchText(query).trim().split(/\s+/).every((word) => text.includes(word));
}

export function collectionTools(kind, { placeholder, count, dateLabel } = {}) {
  const id = `${kind}-results`;
  const options = kind === "trips"
    ? [["date-desc", "Departure: newest first"], ["recent", "Recent first"], ["title", "Name A–Z"], ["date-asc", "Departure: oldest first"]]
    : [["original", kind === "places" ? "Saved order" : "Recent first"], ["title", "Name A–Z"], ...(dateLabel ? [["date", dateLabel]] : [])];
  return `<div class="collection-toolbar" data-collection-tools="${id}">
    <label class="collection-search">${icon("search")}<span class="sr-only">Search ${e(kind)}</span><input type="search" placeholder="${e(placeholder)}" aria-label="Search ${e(kind)}" aria-controls="${id}" autocomplete="off" maxlength="200"><button type="button" class="icon-btn" data-search-clear aria-label="Clear search" hidden>${icon("close")}</button></label>
    <label class="collection-sort"><span>Sort</span><select aria-label="Sort ${e(kind)}">${options.map(([value, label]) => `<option value="${value}">${e(label)}</option>`).join("")}</select></label>
    <span class="collection-count" data-collection-count="${id}" role="status" aria-live="polite" aria-atomic="true">${count} ${e(count === 1 ? kind.slice(0, -1) : kind)}</span>
  </div><div class="collection-no-results" data-collection-empty="${id}" hidden><span>${icon("search")}</span><h3>No matches found</h3><p>Try a different name or clear your search.</p><button type="button" class="btn secondary sm" data-search-clear>Clear search</button></div>`;
}

export function sortCollectionCards(cards, order) {
  const original = new Map(cards.map((card, index) => [card, index]));
  return [...cards].sort((a, b) => {
    let difference = 0;
    if (order === "recent") {
      difference = (Date.parse(b.dataset.sortUpdated) || 0) - (Date.parse(a.dataset.sortUpdated) || 0);
    } else if (order === "title" || order === "title-desc") {
      difference = (a.dataset.sortTitle || "").localeCompare(b.dataset.sortTitle || "", undefined, { numeric: true, sensitivity: "base" }) * (order === "title-desc" ? -1 : 1);
    } else if (["date", "date-asc", "date-desc"].includes(order)) {
      const first = a.dataset.sortDate, second = b.dataset.sortDate;
      if (!first || !second) difference = first ? -1 : second ? 1 : 0;
      else difference = first.localeCompare(second) * (order === "date-desc" ? -1 : 1);
    }
    return difference || original.get(a) - original.get(b);
  });
}

// Filter and move existing cards rather than redrawing the app: typing retains
// focus, document previews, open menus and the map's current viewport.
export function mountCollectionTools(root) {
  for (const toolbar of root.querySelectorAll("[data-collection-tools]")) {
    const id = toolbar.dataset.collectionTools;
    const grid = root.querySelector(`#${id}`);
    if (!grid) continue;
    const input = toolbar.querySelector('input[type="search"]');
    const sort = toolbar.querySelector(".collection-sort select");
    const previousSort = sortChoices.get(id);
    if (previousSort && [...sort.options].some(option => option.value === previousSort))
      sort.value = previousSort;
    // Compact layouts can place the live count below the search toolbar.
    const status = root.querySelector(`[data-collection-count="${id}"]`) || toolbar.querySelector(".collection-count");
    const empty = root.querySelector(`[data-collection-empty="${id}"]`);
    const clear = toolbar.querySelector("[data-search-clear]");
    const emptyClear = empty.querySelector("[data-search-clear]");
    const cards = [...grid.children];
    const tripFilter=id==="documents-results"?root.querySelector("select[data-beta-document-trip]"):null;
    const update = () => {
      let count = 0;
      for (const card of cards) {
        card.hidden = !matchesSearch(card.dataset.search, input.value) || Boolean(tripFilter && tripFilter.value!=="all" && card.dataset.betaDocumentTrip!==tripFilter.value);
        if (!card.hidden) count++;
      }
      grid.hidden = count === 0;
      empty.hidden = count !== 0;
      clear.hidden = !input.value;
      emptyClear.textContent = tripFilter?.value && tripFilter.value !== "all" ? "Clear filters" : "Clear search";
      if (status) status.textContent = `${count} of ${cards.length} shown`;
    };
    const reset = () => {
      input.value = "";
      update();
      input.focus();
    };
    tripFilter?.addEventListener("change",update);
    input.addEventListener("input", update);
    input.addEventListener("search", update);
    clear.addEventListener("click", reset);
    emptyClear.addEventListener("click", () => {
      if (tripFilter) tripFilter.value = "all";
      reset();
    });
    const reorder = () => grid.append(...sortCollectionCards(cards, sort.value));
    sort.addEventListener("change", () => {
      sortChoices.set(id, sort.value);
      reorder();
    });
    reorder();
  }
}
