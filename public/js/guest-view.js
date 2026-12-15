import { escapeHtml as e } from "./domain.js";
import { icon } from "./icons.js";
import { appearanceSetting } from "./trip-context-view.js";

export function accountRequired(feature = "this feature", authenticated = false) {
  if (authenticated) return `<section class="account-feature"><h2>Save this plan to your account</h2><p>This plan is still in your browser. Finish saving it to use ${e(feature)}.</p><button class="btn" data-action="retry-local-sync">Retry saving</button></section>`;
  return `<section class="account-feature"><span aria-hidden="true">${icon("lock")}</span><h2>Sign in for ${e(feature)}</h2><p>Sign in to save your plans, share trips and use documents and expenses.</p><button class="btn" data-action="sign-in">Sign in & save my plans ${icon("arrow")}</button></section>`;
}
export function browserPlanNotice({ guest, error = "", storageError = "" }) {
  return `<aside class="browser-plan-notice container" role="status">${icon(storageError || error ? "alert" : "lock")}<div><strong>${storageError ? "This plan isn’t saved yet" : "Saved only in this browser"}</strong><span>${e(storageError || (error ? `Account save needs another try. ${error}` : "Sign in to keep this plan. Clearing browser data will remove it."))}</span></div><button type="button" class="btn secondary sm" data-action="${guest ? "sign-in" : "retry-local-sync"}">${guest ? "Sign in & save" : "Retry saving"}</button></aside>`;
}
export function localTripSettings(s, authenticated = false) {
  return `<section class="panel"><h2>Trip settings</h2><button class="btn secondary" data-action="edit-trip">Edit trip details</button><hr>${appearanceSetting(s.trip)}<label class="check-field"><input type="checkbox" id="maps-toggle" ${s.trip.maps_enabled ? "checked" : ""}>Show an interactive map</label><div class="row wrap"><button class="btn secondary sm" data-action="export-itinerary-pdf">Export itinerary</button><button class="btn secondary sm" data-action="archive-current">${s.trip.archived ? "Restore plan" : "Archive plan"}</button><button class="btn secondary sm" data-action="reset-trip" data-scope="all">Clear plan content</button><button class="btn danger sm" data-action="delete-trip" data-id="${e(s.trip.id)}">Delete local plan</button></div></section>${accountRequired("collaboration and account features", authenticated)}`;
}
