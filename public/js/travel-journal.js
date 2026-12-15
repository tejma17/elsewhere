import { icon } from "./icons.js";
import { destinationMotif } from "./trip-context-view.js";
import { tripThemeArtwork } from "./trip-theme-art.js";

// Presentation only. Itinerary stops, transport connections and permissions
// remain owned by their existing views and stores.
export function journalOpening(trip) {
  return `<div class="journal-opening"><div><span class="journal-eyebrow"><span></span>DAY-BY-DAY</span><h2>Your itinerary${tripThemeArtwork(trip, "heading")}</h2><p>Places, stays and transport, organised by day.</p></div>${destinationMotif(trip) || '<img class="journal-flags" src="/assets/journal-flags.svg" alt="" aria-hidden="true" width="380" height="112">'}</div>`;
}

export function journalMapCard() {
  return `<section class="journal-map-card"><div class="journal-map-heading">${icon("map")}<div><h3>Your route</h3><p>See your days on the map.</p></div></div><svg class="journal-route-art" viewBox="0 0 320 120" fill="none" aria-hidden="true"><path class="journal-route-island" d="M18 88q4-31 49-48t68-5q36 9 62 0t61 11q20 17 9 36t-55 18q-20-3-45 7t-69-4Q28 117 18 88Z"/><path class="journal-route-line" d="M54 74Q88 13 156 53T261 67"/><circle cx="54" cy="74" r="5"/><circle cx="156" cy="53" r="5"/><circle cx="261" cy="67" r="5"/></svg><p class="journal-map-note">The map stays optional. Your plan works with or without pins.</p><button type="button" class="btn secondary sm" data-action="toggle-map">${icon("map")} Enable map</button></section>`;
}

export function journalMargin() {
  return `<div class="journal-margin" aria-hidden="true"><div class="journal-postmark">${icon("compass")}<span>ELSEWHERE · GO WANDER</span></div><p>Make a plan.<br>Keep the possibility.</p></div>`;
}
