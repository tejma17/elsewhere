import { escapeHtml as e } from "./domain.js";
import { TRIP_THEMES, tripTheme, publicSourceUrl } from "./trip-context.js";

const art = {
  classic: '<path d="M18 93Q75 10 153 65t149-39" stroke-dasharray="4 7"/><circle cx="18" cy="93" r="5"/><circle cx="153" cy="65" r="5"/><circle cx="302" cy="26" r="5"/><path d="m30 35 17-25 17 25M190 103q14-9 28 0t28 0M218 47V24h17v23m10 0V10h19v37"/>',
  tropical: '<path d="M8 72q25-18 50 0t50 0 50 0 50 0 50 0 50 0M8 90q25-18 50 0t50 0 50 0 50 0 50 0 50 0M198 64q4-27-8-44m0 0q-24-9-40 8 27-9 40-8Zm0 0q20-19 41-3-21-5-41 3Zm0 0q-3-18-22-18 16 5 22 18Z"/><circle cx="76" cy="27" r="14"/>',
  alpine: '<path d="m8 91 76-78 65 78m-89-52 24 10 17-14M114 91l68-67 66 67m-85-49 19 8 17-8M226 91l44-43 40 43M8 102h304"/><circle cx="238" cy="20" r="12"/>',
  urban: '<path d="M10 101h304M25 97V43h43v54m18 0V18h42v79m21 0V54h38v43m19 0V31h38v66m18 0V62h34v35M36 58h20m-20 14h20m40-37h20m-20 15h20m-20 15h20m42 6h18m39-22h18m-18 15h18m-18 15h18"/>',
  woodland: '<path d="m15 91 26-35H28l20-29 20 29H56l26 35Zm63 0 35-47H95l27-37 27 37h-18l35 47Zm91 0 29-39h-14l22-30 22 30h-14l29 39Zm75 0 24-32h-12l18-25 18 25h-12l24 32ZM48 91v16m74-16v16m84-16v16m68-16v16"/>',
  desert: '<path d="M6 91q58-65 117-12t190-10M6 104q103-51 165-15t142 7M217 79V37q0-9 6-9t6 9v42m0-27h14V40m-26 21h-12V45"/><circle cx="88" cy="25" r="17"/>',
  countryside: '<path d="M4 98q63-48 132-15t180-10M4 110q103-37 170-7t142-8M42 70V45h36v29m-42-29 24-19 24 19m-29 25V56h12v15M208 67V39m-19 10q-6-23 18-27 26 4 19 26-9 17-37 1Z"/><circle cx="129" cy="25" r="13"/>',
  heritage: '<path d="M12 102h296M28 97V57h60v40m-67-40 37-25 37 25M114 97V40h82v57m-88-57 47-30 47 30M222 97V57h58v40m-65-40 36-25 36 25M48 97V73q10-14 20 0v24m65 0V62q22-27 44 0v35m65 0V73q10-14 20 0v24"/>',
  winter: '<path d="m5 98 76-67 65 67m-90-45 25 11 18-14m22 48 66-84 66 84m-85-60 19 13 18-9M254 29h42m-21-21v42m-15-36 30 30m-30 0 30-30M11 110h297"/>',
};
export function destinationMotif(trip) {
  const body = art[tripTheme(trip)];
  return body ? `<svg class="destination-motif" viewBox="0 0 320 120" fill="none" aria-hidden="true" focusable="false">${body}</svg>` : "";
}
export function appearanceSetting(trip) {
  const current = tripTheme(trip);
  return `<label class="trip-style-field" for="trip-theme">Trip appearance<select id="trip-theme">${Object.entries(TRIP_THEMES).map(([value, label]) => `<option value="${value}" ${current === value ? "selected" : ""}>${label}</option>`).join("")}</select></label>`;
}
export function planningBriefView(trip) {
  const brief = trip?.planning_brief;
  if (!brief || !Object.keys(brief).length) return "";
  const sources = (Array.isArray(brief.sources) ? brief.sources : []).filter((s) => publicSourceUrl(s.url));
  const statuses = { booked: "Booked", researched: "Researched option", estimate: "Estimate", decision_needed: "Decision needed" };
  const decisions = (Array.isArray(brief.decisions) ? brief.decisions : []).filter((d) => Object.hasOwn(statuses, d.status));
  const assumptions = Array.isArray(brief.assumptions) ? brief.assumptions : [];
  return `<details class="trip-research"><summary><span>Planning notes & sources</span><span>${decisions.filter((d) => d.status === "decision_needed").length ? "Some choices still to make" : "Your agreed travel brief"}</span></summary><div class="trip-research-body">${brief.summary ? `<p class="trip-research-summary">${e(brief.summary)}</p>` : ""}${decisions.length ? `<ul class="trip-research-choices">${decisions.map((d) => `<li><span class="research-status" data-status="${d.status}">${statuses[d.status]}</span><strong>${e(d.label)}</strong><p>${e(d.detail)}</p>${(d.source_ids || []).map((id) => sources.find((s) => s.id === id)).filter(Boolean).map((s) => `<a href="${e(publicSourceUrl(s.url))}" target="_blank" rel="noopener noreferrer">${e(s.title)}</a>`).join(" · ")}</li>`).join("")}</ul>` : ""}${assumptions.length ? `<h3>Planning assumptions</h3><ul>${assumptions.map((v) => `<li>${e(v)}</li>`).join("")}</ul>` : ""}${sources.length ? `<h3>Sources</h3><ul class="trip-research-sources">${sources.map((s) => `<li><a href="${e(publicSourceUrl(s.url))}" target="_blank" rel="noopener noreferrer">${e(s.title)}</a>${s.checked_on ? `<small>Checked ${e(s.checked_on)}</small>` : ""}</li>`).join("")}</ul>` : ""}<p class="settings-help">Saved research is a snapshot. Recheck fares, schedules, entry rules and weather before travel.</p></div></details>`;
}
