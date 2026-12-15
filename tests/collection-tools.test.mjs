import test from "node:test";
import assert from "node:assert/strict";
import { collectionTools, sortCollectionCards, mountCollectionTools } from "../public/js/collection-tools.js";

const card = (name, date, edited) => ({ dataset: { search: name, sortTitle: name, sortDate: date, sortUpdated: edited } });
const cards = [
  card("Zurich", "2027-06-10", "2026-11-01T12:00:00Z"),
  card("Amsterdam", "2027-01-12", "2026-10-31T12:00:00Z"),
  card("Berlin", "2026-03-01", "2026-11-02T12:00:00Z"),
];
const names = rows => rows.map(row => row.dataset.sortTitle);

test("trip sorting uses edit time, alphabetical names and both departure directions", () => {
  assert.deepEqual(names(sortCollectionCards(cards, "recent")), ["Berlin", "Zurich", "Amsterdam"]);
  assert.deepEqual(names(sortCollectionCards(cards, "title")), ["Amsterdam", "Berlin", "Zurich"]);
  assert.deepEqual(names(sortCollectionCards(cards, "title-desc")), ["Zurich", "Berlin", "Amsterdam"]);
  assert.deepEqual(names(sortCollectionCards(cards, "date-desc")), ["Zurich", "Amsterdam", "Berlin"]);
  assert.deepEqual(names(sortCollectionCards(cards, "date-asc")), ["Berlin", "Amsterdam", "Zurich"]);
  assert.deepEqual(names(cards), ["Zurich", "Amsterdam", "Berlin"]);
});

test("timestamps compare across timezones and missing dates stay last in either direction", () => {
  const rows = [card("Earlier", "", "2026-11-02T12:30:00+02:00"), card("Later", "2026-01-01", "2026-11-02T11:00:00Z")];
  assert.equal(sortCollectionCards(rows, "recent")[0].dataset.sortTitle, "Later");
  for (const order of ["date-asc", "date-desc"])
    assert.equal(sortCollectionCards(rows, order).at(-1).dataset.sortTitle, "Earlier");
  assert.deepEqual(names(sortCollectionCards([card("Berlin 10"), card("berlin 2")], "title")), ["berlin 2", "Berlin 10"]);
});

test("mounted trip controls update a relocated count, retain card identity and keep search filtering", () => {
  const control = value => ({ value, handlers: {}, addEventListener(type, fn) { this.handlers[type] = fn; } });
  const input = { ...control(""), focus() {} }, select = { ...control("date-desc"), options: ["date-desc", "recent", "title", "date-asc"].map(value => ({ value })) }, clear = control(), emptyClear = control(), status = {}, statusFilter = control("all");
  const rows = structuredClone(cards);
  const grid = { children: rows, append(...ordered) { this.children = ordered; } };
  const empty = { querySelector: () => emptyClear };
  const toolbar = { dataset: { collectionTools: "trips-results" }, querySelector: selector => ({ 'input[type="search"]': input, select: statusFilter, '.collection-sort select': select, '[data-search-clear]': clear })[selector] };
  const root = { querySelectorAll: () => [toolbar], querySelector: selector => ({'#trips-results':grid,'[data-collection-count="trips-results"]':status,'[data-collection-empty="trips-results"]':empty})[selector] || null };
  mountCollectionTools(root);
  assert.deepEqual(names(grid.children), ["Zurich", "Amsterdam", "Berlin"]);
  assert.equal(statusFilter.handlers.change, undefined);
  select.value = "title"; select.handlers.change();
  assert.deepEqual(names(grid.children), ["Amsterdam", "Berlin", "Zurich"]);
  input.value = "Amsterdam"; input.handlers.input();
  select.value = "date-desc"; select.handlers.change();
  assert.deepEqual(names(grid.children), ["Zurich", "Amsterdam", "Berlin"]);
  assert.equal(grid.children[1], rows[1]);
  assert(!rows[1].hidden && rows[0].hidden && rows[2].hidden);
  assert.equal(status.textContent, "1 of 3 shown");
  clear.handlers.click();
  assert(rows.every(row => !row.hidden));
  select.value = "recent"; grid.children = [...rows];
  mountCollectionTools(root);
  assert.equal(select.value, "date-desc");
  assert.deepEqual(names(grid.children), ["Zurich", "Amsterdam", "Berlin"]);
});

test("Trips exposes four clear choices while Places keeps saved order", () => {
  const html = collectionTools("trips", { placeholder: "Search trips", count: 3 });
  assert.equal(html.match(/<option value="([^"]+)"/)[1], "date-desc");
  for (const label of ["Recent first", "Name A–Z", "Departure: newest first", "Departure: oldest first"])
    assert(html.includes(label));
  assert(collectionTools("places", { placeholder: "Search places", count: 2 }).includes("Saved order"));
  assert(!collectionTools("places", { placeholder: "Search places", count: 2 }).includes('value="title-desc"'), "the beta-only option does not alter the public selector");
});

test("an empty document trip filter can be cleared without losing the mounted cards", () => {
  const control=value=>({value,handlers:{},addEventListener(type,fn){this.handlers[type]=fn;}});
  const input={...control(''),focus(){}},select={...control('original'),options:[{value:'original'}]},clear=control(),emptyClear=control(),status={},trip=control('no-documents');
  const rows=[{dataset:{search:'Museum ticket',betaDocumentTrip:'museum'}}],grid={children:rows,append(){}},empty={querySelector:()=>emptyClear};
  const toolbar={dataset:{collectionTools:'documents-results'},querySelector:selector=>({'input[type="search"]':input,'.collection-sort select':select,'[data-search-clear]':clear})[selector]};
  const root={querySelectorAll:()=>[toolbar],querySelector:selector=>({'#documents-results':grid,'[data-collection-empty="documents-results"]':empty,'[data-collection-count="documents-results"]':status,'select[data-beta-document-trip]':trip})[selector]||null};
  mountCollectionTools(root);trip.handlers.change();
  assert.equal(grid.hidden,true);assert.equal(emptyClear.textContent,'Clear filters');
  emptyClear.handlers.click();
  assert.equal(trip.value,'all');assert.equal(rows[0].hidden,false);assert.equal(grid.hidden,false);assert.equal(status.textContent,'1 of 1 shown');
});

test("beta Places descending order retains mounted card identity, filtering and remembered selection", () => {
  const control=value=>({value,handlers:{},addEventListener(type,fn){this.handlers[type]=fn;}});
  const input={...control(""),focus(){}},select={...control("original"),options:["original","title","title-desc"].map(value=>({value}))},clear=control(),emptyClear=control(),status={};
  const rows=structuredClone(cards),grid={children:rows,append(...ordered){this.children=ordered;}},empty={querySelector:()=>emptyClear};
  const toolbar={dataset:{collectionTools:"places-results"},querySelector:selector=>({'input[type="search"]':input,'.collection-sort select':select,'.collection-count':status,'[data-search-clear]':clear})[selector]};
  const root={querySelectorAll:()=>[toolbar],querySelector:selector=>selector==="#places-results"?grid:selector==='[data-collection-empty="places-results"]'?empty:null};
  mountCollectionTools(root);select.value="title-desc";select.handlers.change();
  assert.deepEqual(names(grid.children),["Zurich","Berlin","Amsterdam"]);assert.equal(grid.children[0],rows[0]);
  input.value="Berlin";input.handlers.input();assert.equal(status.textContent,"1 of 3 shown");assert.equal(rows[2].hidden,false);
  select.value="original";mountCollectionTools(root);assert.equal(select.value,"title-desc");assert.deepEqual(names(grid.children),["Zurich","Berlin","Amsterdam"]);
});
