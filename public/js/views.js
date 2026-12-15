function expenseTotal(t,total){return t.expense_provider==='sharepenny'?`<span data-sharepenny-total="${t.id}">SharePenny</span>`:t._totalsLoading?'<span class="total-loading" aria-label="Loading trip total">…</span>':tripMoney(total,t)+inrEquivalent(total,t);}
import {sharePennySetup} from './sharepenny-setup.js';

import { isTripAdmin } from "./trip-permissions.js";
import { checklistView } from "./checklist-view.js";
import { guestPeople } from "./itinerary-sharing.js";
import { homeTrip, firstDayAgenda, homeDayDetails } from "./home-trips.js";
import { collectionTools } from "./collection-tools.js";
import { aiPromo, tripAiPromoDismissed } from "./ai-promo.js";
import { mapPlaces } from "./map-routes.js";
export { mapPlaces, mapDayRoutes, navigationLinks } from "./map-routes.js";
import { dayItinerary, transportView, documentButtons } from "./transport.js";
import { journalOpening, journalMapCard, journalMargin } from "./travel-journal.js";
import { tripTheme, TRIP_THEMES } from "./trip-context.js";
import { tripThemeArtwork, hasTripIllustrations } from "./trip-theme-art.js";
import { accountRequired, localTripSettings } from "./guest-view.js";
import { planningBriefView, appearanceSetting } from "./trip-context-view.js";
import { historyView } from "./finance-history.js";
import { spendingStoriesView, expenseCategory, expenseCategoryIcon } from "./spending-stories.js";
import { icon } from "./icons.js";
import { placeType,placeMarkerContent } from "./place-types.js";
import { bannerSource, bannerCredit } from "./banners.js";
import {
  escapeHtml as e,
  CATEGORIES,
  category,
  datesBetween,
  dateLabel,
  tripStatus,
  tripCurrency,
  tripMoney,
  sumMinor,
  balances,
  simplifyBalances,
  googlePlaceUrl,
  googleNavigationUrl,
  safeUrl,
  placeTags,
  entryDayRole,
  itineraryDates,
  tripClock,
  todayAgenda,
} from "./domain.js";
export const button = (label, action, cls = "secondary", attrs = "") =>
  `<button type="button" class="btn ${cls}" data-action="${action}" ${attrs}>${label}</button>`;
export const iconButton = (name, label, action, attrs = "") =>
  `<button type="button" class="icon-btn" title="${e(label)}" aria-label="${e(label)}" data-action="${action}" ${attrs}>${icon(name)}</button>`;
export const initials = (name) =>
  String(name)
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
export const avatar = (name, title = name, image = "", path = "") => {
  const source = !path && typeof image === "string" && (image.startsWith("blob:") || /^https:\/\/([a-z0-9-]+\.)*googleusercontent\.com\/\S*$/i.test(image)) ? image : "";
  return `<span class="avatar" title="${e(title)}"${path ? ` data-avatar-path="${e(path)}"` : ""}><span class="avatar-initials">${e(initials(name))}</span>${source ? `<img src="${e(source)}" alt="" referrerpolicy="no-referrer" decoding="async">` : ""}</span>`;
};
const participantAvatar = person => avatar(person.display_name, person.display_name, person.avatar_url, person.avatar_path);
export function participantAvatars(people,limit=6){
  const active=people.filter(person=>person.active);
  if(!active.length)return '';
  const names=active.map(person=>person.display_name).join(', '),more=Math.max(0,active.length-limit);
  return `<button type="button" class="avatars trip-party-avatars" data-action="tab" data-tab="people" aria-label="View ${active.length} traveller${active.length===1?"":"s"}: ${e(names)}" title="${e(names)}">${active.slice(0,limit).map(participantAvatar).join('')}${more?`<span class="avatar avatar-more" aria-hidden="true">+${more}</span>`:''}</button>`;
}
export const categoryTag = (id) => {
  const c = category(id);
  return `<span class="category-tag" style="--category:${c[3]}">${icon(c[2])}${c[1]}</span>`;
};
export const empty = (name, title, text, action = "") =>
  `<div class="empty">${icon(name)}<h3>${e(title).replace(/\belsewhere\b/g, '<em class="app-name">elsewhere</em>')}</h3><p>${e(text).replace(/\belsewhere\b/g, '<em class="app-name">elsewhere</em>')}</p>${action}</div>`;
const inrEquivalent = (minor, trip) =>
  tripCurrency(trip) !== "INR" && (trip.currency === "INR" || trip.inr_rate)
    ? `<small class="currency-equivalent">${tripMoney(minor, trip, "INR")}</small>`
    : "";
export function header(user, demo, path, offline = !navigator.onLine) {
  const navigation = [["trips", "/trips", "Trips"], ["uploads", "/uploads", "Documents"], ["help", "/how-to-use", "How to use"]]
    .map(([id, href, label]) => `<a class="nav-link ${path === id || id === "trips" && path === "trip" ? "active" : ""}" href="${href}" data-nav ${path === id ? 'aria-current="page"' : ""}>${label}</a>`).join("");
  return `<header class="topbar"><a class="brand" href="/" data-nav aria-label="elsewhere home"><img class="brand-mark" src="/assets/waypoint.svg" alt="" width="34" height="34"><span class="brand-word">elsewhere</span></a><nav aria-label="Main">${navigation}</nav><div class="row"><button type="button" class="pwa-install-top" data-pwa-install hidden aria-label="Install elsewhere">${icon("download")}<span>Install app</span></button>${iconButton(document.documentElement.dataset.theme === "light" ? "moon" : "sun", "Switch light/dark appearance", "toggle-theme")}${user ? `<a class="activity-bell" href="/notifications" data-nav data-activity-bell aria-label="Notifications" title="Notifications">${icon("bell")}<span data-activity-count hidden></span></a><div class="profile-menu"><button type="button" class="profile-trigger" data-action="profile-menu" aria-label="Open profile menu" aria-haspopup="menu" aria-expanded="false" aria-controls="profile-dropdown">${avatar(user.name, user.name, user.avatar)}<span class="user-name">${e(user.name.split(" ")[0])}</span>${icon("down")}</button><div class="profile-dropdown" id="profile-dropdown" role="menu" aria-label="Your account" hidden><div class="profile-menu-heading"><strong>${e(user.name)}</strong><span>${e(user.email || "Signed in")}</span></div><button type="button" role="menuitem" data-action="view-profile" ${offline ? 'disabled title="Connect to edit your profile"' : ""}>${icon("people")} View Profile</button><button type="button" role="menuitem" data-pwa-install hidden>${icon("download")} Install app</button><a role="menuitem" href="/notifications" data-nav>${icon("bell")} Notifications</a><a role="menuitem" href="/connections">${icon("sparkle")} Connections</a><a role="menuitem" href="/beta" data-usage-owner hidden>${icon("compass")} Try the beta</a><a role="menuitem" href="/usage" data-usage-owner hidden>${icon("list")} Usage dashboard</a><button type="button" role="menuitem" data-action="how-to-use">${icon("compass")} How to use</button><button type="button" role="menuitem" data-action="start-tour">${icon("map")} Replay site tour</button><button type="button" role="menuitem" data-action="sign-out">${icon("logout")} Logout</button></div></div>` : button("Sign in", "sign-in", "secondary")}</div></header>${demo ? `<div class="sample-bar"><strong>PREVIEW</strong> &nbsp; Changes reset when you reload. The shared site is connected once by its owner.</div>` : ""}<div id="offline-status" class="offline-bar" ${offline ? "" : "hidden"}>Offline · Saved upcoming and ongoing trips are read-only. Saved files can be opened; expense changes sync when you reconnect.</div>`;
}
export const footer = () =>
  `<footer class="footer"><span class="footer-brand">elsewhere</span><nav class="footer-links" aria-label="Legal"><a href="/legal/privacy">Privacy</a><a href="/legal/terms">Terms</a></nav><p class="footer-quote">A little structure. A lot of possibility.</p></footer>`;
function homeHero({
  hasTrips = false,
  signedOut = false,
  offline = false,
  hasHistory = false,
  showAi = true,
} = {}) {
  const actionAttrs = offline
    ? 'disabled title="Reconnect to plan or join a trip"'
    : "";
  const heading = hasTrips
    ? "Your Trips"
    : hasHistory ? "Where to<br>next<span>?</span>" : "Your travel<br>journal<span>.</span>";
  const description = signedOut
    ? "Plan a trip, save your places,<br>and bring your people along."
    : hasTrips
      ? "Big adventures, small escapes, and everything in between."
      : "Gather your places, make a little plan,<br>and bring your people along.";
  return `<section class="home-hero ${hasTrips ? "" : "dashboard-hero"}" aria-labelledby="home-title"><div class="container"><div class="home-copy"><h1 id="home-title">${heading}</h1><p>${description}</p>${!hasTrips ? `<div class="home-actions">${button(`${icon("plus")} Plan a trip`, "new-trip", "", actionAttrs)}${button(`Join with a code ${icon("arrow")}`, "join", "home-secondary", actionAttrs)}</div>` : ""}${showAi && !offline ? aiPromo("home") : ""}</div></div></section>`;
}
export function dashboard(trips, filter, requests = [], featuredRows = [], now = new Date(), offline = !navigator.onLine) {
  const featured = homeTrip(trips, now);
  const row = featured && (featuredRows.find((item) => item.trip.id === featured.id) || { trip: featured, loading: true });
  const showAi = !offline && (!featured || tripStatus(featured, now) !== "ongoing");
  return `<main id="main" class="home-main ${featured ? "home-has-trips home-focus" : "home-no-trips"}" tabindex="-1">${featured ? `<h1 class="sr-only">Your journey at a glance</h1>${showAi ? `<div class="container home-ai-section">${aiPromo("home")}</div>` : ""}${homeTripView(row, now)}<div class="container home-library-link"><a class="btn secondary home-trips-button" href="/trips" data-nav>All your trips ${icon("arrow")}</a></div>` : `${homeHero({ offline, hasHistory: trips.length > 0, showAi })}${trips.length ? '<div class="container home-library-link"><a class="btn secondary home-trips-button" href="/trips" data-nav>Revisit your trips →</a></div>' : ""}${offline ? '<p class="container home-offline-note">Reconnect to load trips that haven’t been saved on this device.</p>' : ""}`}</main>${footer()}`;
}
function requestNotice(requests) {
  const pending = new Set(requests.filter((request) => request.status === "pending").map((request) => request.trip_id || request.id));
  return pending.size ? `<div class="pending-notice" role="status">${pending.size === 1 ? "Your join request is awaiting approval." : `${pending.size} join requests are awaiting approval.`} ${button("Refresh", "refresh", "ghost sm")}</div>` : "";
}
export function tripsPage(trips, filter = "all", requests = [], now = new Date(), offline = !navigator.onLine) {
  if (offline) filter = "all";
  const matches = (trip, value) => value === "all" ? !trip.archived : tripStatus(trip, now) === value;
  const shown = trips.filter((trip) => matches(trip, filter));
  const controls = `${button(`${icon("plus")} Create a plan`, "new-trip", "sm", offline ? "disabled" : "")}${button(`${icon("people")} Join a trip`, "join", "secondary sm", offline ? "disabled" : "")}`;
  const filters = offline ? [["all", "Saved trips"]] : [["all", "All trips"], ["upcoming", "Upcoming"], ["past", "Past"], ["archived", "Archived"]];
  return `<main class="container uploads-page trips-page" id="main" tabindex="-1"><div class="content-toolbar"><div><span class="section-kicker">YOUR TRAVEL JOURNAL</span><h2>Your trips</h2><p>Every plan, shared adventure and place you’re heading next.</p></div>${trips.length ? `<div class="tool-actions">${controls}</div>` : ""}</div>${requestNotice(requests)}${offline ? '<p class="form-note">You’re offline. Reconnect to see all trips.</p>' : ""}<div class="document-filters trip-filters" role="group" aria-label="Filter trips">${filters.map(([id, label]) => `<button type="button" class="${filter === id ? "active" : ""}" data-action="filter-trips" data-filter="${id}" aria-pressed="${filter === id}">${label}<span>${trips.filter((trip) => matches(trip, id)).length}</span></button>`).join("")}</div>${shown.length ? `${collectionTools("trips", { placeholder: "Search trips or destinations", count: shown.length, dateLabel: "Departure date" })}<div class="trip-grid" id="trips-results">${shown.map((trip) => tripCard(trip, now, offline)).join("")}</div>` : empty("compass", trips.length ? "Nothing in this chapter yet" : "Your next chapter starts here", trips.length ? "Your other trips are a filter away." : "Start with the trip details, then add stops or bring in a plan.", trips.length ? "" : `<div class="library-empty-actions">${controls}</div>`)}</main>${footer()}`;
}
function homeTripView(row, now) {
  const t = row.snapshot?.trip || row.trip, ongoing = tripStatus(t, now) === "ongoing";
  const clock = tripClock(t, now), day = 1 + Math.round((Date.parse(clock.date) - Date.parse(t.start_date)) / 86400000);
  const until = Math.round((Date.parse(t.start_date) - Date.parse(clock.date)) / 86400000);
  const showAgenda = ongoing || (until >= 1 && until <= 3);
  const unavailable = row.unavailable || (row.snapshot?._offline && !row.snapshot?._offlineItinerary);
  const agenda = showAgenda && row.snapshot && !unavailable ? ongoing ? todayAgenda(row.snapshot, now) : firstDayAgenda(row.snapshot) : null;
  const details = row.snapshot && !unavailable ? homeDayDetails(row.snapshot, ongoing ? clock.date : t.start_date) : null;
  const total = row.snapshot ? sumMinor(row.snapshot.expenses.filter((expense) => !expense.deleted).map((expense) => expense.base_minor)) : t.total_minor || 0;
  const activity = (item) => `<li class="ongoing-activity ${item.phase === "now" ? "happening-now" : ""}"><span class="ongoing-activity-time">${e(item.label)}</span><div><a href="/trips/${t.id}" data-nav>${e(item.place.title)}</a><p>${item.detail ? `<span>${e(item.detail)}</span>` : ""}${item.entry.notes || item.place.notes ? `<span>${e(item.entry.notes || item.place.notes)}</span>` : ""}</p>${navigationLink(t, item.place)}</div><div class="ongoing-activity-actions">${icon(category(item.place.category)[2])}</div></li>`;
  const progress = details ? `${details.visited} of ${details.total} stops visited` : "";
  const hasMore = showAgenda && details && (details.notes || details.stays.length || details.transports.length);
  return `<section class="ongoing-trip-section container" aria-label="${ongoing ? "Ongoing" : "Upcoming"} trip: ${e(t.name)}"><article class="ongoing-trip-card home-featured-trip" aria-busy="${Boolean(row.loading)}"><div class="ongoing-trip-heading"><div><span class="ongoing-trip-label">${icon("compass")}${ongoing ? "On your trip" : `Up next · in ${until} ${until === 1 ? "day" : "days"}`}</span><h2><a href="/trips/${t.id}" data-nav>${e(t.name)}</a></h2><p class="home-trip-destination">${e(t.destinations)}</p><p class="home-trip-clock">${ongoing ? `<span class="home-trip-day">Day ${day}</span><span>${dateLabel(clock.date, { weekday: "short" })}</span><time datetime="${now.toISOString()}">${e(clock.displayTime)}</time>` : `<span>${dateLabel(t.start_date)} — ${dateLabel(t.end_date, { year: "numeric" })}</span>`}<span class="ongoing-timezone">${e(clock.timezone)}</span></p></div><div class="ongoing-trip-total"><span>Trip total</span><strong>${expenseTotal(t,total)}</strong>${row.snapshot?._pending?.length ? "<small>Includes pending changes</small>" : ""}</div></div>${details ? `<div class="home-trip-progress"><span>${icon("calendar")}${datesBetween(t.start_date, t.end_date).length} days</span><span>${icon("people")}${details.people.length} ${details.people.length === 1 ? "traveller" : "travellers"}</span>${showAgenda ? `<span>${icon("check")}${progress}</span>` : ""}</div>` : ""}${showAgenda ? `<div class="ongoing-agenda"><h3>${ongoing ? "Remaining today" : "A look at your first day"}</h3>${row.loading ? '<p class="ongoing-plan-status" role="status">Loading your plan…</p>' : unavailable ? `<p class="ongoing-plan-status">${row.snapshot?._offline ? "Connect to load this itinerary. Your expense total is available offline." : "Your plan couldn’t load. Refresh to try again."}</p>` : agenda?.rows.length ? `<ol class="ongoing-activities">${agenda.rows.map(activity).join("")}</ol>` : `<p class="ongoing-plan-status">${ongoing ? "Nothing else scheduled today. Leave a little room for the unexpected." : "Your first day is still open. Add a few stops or import a plan."}</p>`}</div>` : ""}${hasMore ? `<details class="home-trip-more"><summary>More ${ongoing ? "for today" : "trip details"}${icon("down")}</summary><div>${details.notes ? `<p class="home-day-note">${e(details.notes)}</p>` : ""}${details.stays.map(({entry, place}) => `<p class="home-day-detail">${icon("bed")}<span><strong>${e(place.title)}</strong>${entry.arrival_date ? ` · Check-out ${dateLabel(entry.arrival_date)}${entry.arrival_time ? ` at ${e(entry.arrival_time.slice(0,5))}` : ""}` : ""}${entry.notes ? `<small>${e(entry.notes)}</small>` : ""}</span></p>`).join("")}${details.transports.map((leg) => `<p class="home-day-detail">${icon("train")}<span><strong>${e(leg.service || leg.mode[0].toUpperCase() + leg.mode.slice(1))}</strong>${leg.departure_date === (ongoing ? clock.date : t.start_date) ? ` · Departs${leg.departure_time ? ` ${e(leg.departure_time.slice(0,5))}` : ""} ${e(leg.departure_timezone || t.timezone)}` : leg.arrival_date === (ongoing ? clock.date : t.start_date) ? ` · Arrives${leg.arrival_time ? ` ${e(leg.arrival_time.slice(0,5))}` : ""} ${e(leg.arrival_timezone || t.timezone)}` : " · In transit"}${leg.notes ? `<small>${e(leg.notes)}</small>` : ""}</span></p>`).join("")}</div></details>` : ""}<div class="ongoing-trip-footer"><a href="/trips/${t.id}" data-nav>${ongoing ? "Open today’s itinerary" : "Open your itinerary"} ${icon("arrow")}</a>${unavailable ? button("Refresh", "refresh", "ghost sm") : `<span>${ongoing ? "Times follow the trip’s timezone." : "Make it your kind of trip."}</span>`}</div></article></section>`;
}
function coverImage(t, alt, eager = false) {
  return `<img src="${e(bannerSource(t))}" ${t.banner?.kind === "upload" ? `data-banner-document="${e(t.banner.document_id)}"` : ""} alt="${e(alt)}" width="1400" height="700" loading="${eager ? "eager" : "lazy"}" ${eager ? 'fetchpriority="high"' : ""}>`;
}
export function coverCredit(t) {
  const credit = bannerCredit(t);
  if (!credit) return "";
  const licenseUrl =
    /^https:\/\/(creativecommons\.org|commons\.wikimedia\.org)\//.test(
      credit.license_url || "",
    )
      ? credit.license_url
      : credit.source;
  return `<details class="banner-credit"><summary aria-label="Photo credit: ${e(credit.artist)}"><span>${e(credit.artist)}</span></summary><div class="banner-credit-details"><p>${e(credit.artist)}</p><p><a href="${e(credit.source)}" target="_blank" rel="noopener">Photo on Wikimedia Commons ↗</a></p><p><a href="${e(licenseUrl)}" target="_blank" rel="noopener">${e(credit.license)}</a> · Cropped to fit</p></div></details>`;
}
function tripCard(t, now = new Date(), offline = false) {
  const theme = tripTheme(t);
  const coverLabel = t.tags?.find(tag => tag.trim())?.trim()
    || t.destination_profile?.label?.trim()
    || (theme !== "classic" ? TRIP_THEMES[theme] : "");
  const status = tripStatus(t, now),
    statusLabel = {
      ongoing: "ON THE JOURNEY",
      archived: "ARCHIVED TRIP",
      past: "COMPLETED TRIP",
      upcoming: "UPCOMING TRIP",
    }[status];
  return `<article class="trip-card" data-role="${e(t.my_role || (t._guest ? "admin" : "user"))}" data-search="${e([t.name, t.destinations, ...(t.tags || [])].join(" "))}" data-sort-title="${e(t.name)}" data-sort-date="${e(t.start_date)}" data-sort-updated="${e(t.updated_at || t.created_at || "")}"><div class="trip-cover">${coverImage(t, "Trip cover")}${coverLabel ? `<span class="pill">${icon("compass")}${e(coverLabel)}</span>` : ""}${!offline ? `<div class="trip-card-actions">${iconButton("archive", t.archived ? "Restore trip" : "Archive trip", "archive-trip", `data-id="${t.id}"`)}${iconButton("trash", "Delete trip", "delete-trip", `data-id="${t.id}"`)}</div>` : ""}${coverCredit(t)}</div><div class="trip-card-body"><h3><a class="trip-card-link" href="/trips/${t.id}" data-nav>${e(t.name)}</a></h3><div class="location">${icon("pin")}${e(t.destinations || "Destination still unfolding")}</div><div class="dates">${icon("calendar")}${dateLabel(t.start_date)} — ${dateLabel(t.end_date, { year: "numeric" })}</div><div class="trip-card-chips"><span class="pill neutral">${datesBetween(t.start_date, t.end_date).length} days</span><span class="pill neutral trip-status status-${status}">${statusLabel}</span></div><div class="trip-card-total">${t._guest ? `<span>${icon("lock")} Browser plan</span><small>Sign in to save across devices</small>` : `<span>${icon("wallet")} Trip expenses</span><strong>${expenseTotal(t,t.total_minor||0)}</strong>${t._pending ? "<small>Includes pending changes</small>" : ""}`}</div></div></article>`;
}
export function signedOut() {
  return `<main id="main" class="home-main home-no-trips" tabindex="-1">${homeHero({ signedOut: true })}</main>${footer()}`;
}
// Only authenticated, membership-checked trip metadata enters this preview.
// Editing, people, documents and financial data wait for the full snapshot.
export function workspaceLoading(t, state) {
  return `<main id="main" class="workspace cover-workspace" tabindex="-1" aria-busy="true"><section class="trip-cover-hero" aria-labelledby="trip-title"><div class="trip-cover-media" aria-hidden="true">${coverImage(t,"",true)}</div><div class="trip-cover-inner"><div class="trip-cover-top"><a class="trip-back" href="${state.tripReturn==="/"?"/":"/trips"}" data-nav>${icon("back")}<span>${state.tripReturn==="/"?"Home":"Trips"}</span></a></div><div class="workspace-title"><h1 id="trip-title">${e(t.name)}</h1></div><div class="trip-meta"><span>${icon("pin")}${e(t.destinations||"")}</span><span>${icon("calendar")}${dateLabel(t.start_date)} — ${dateLabel(t.end_date,{year:"numeric"})}</span></div></div>${coverCredit(t)}</section><div class="workspace-content trip-startup"><p class="trip-startup-status" role="status">Loading your itinerary…</p><div class="trip-startup-layout" aria-hidden="true"><div>${[1,2,3].map(()=>'<div class="trip-startup-day"><span></span><i></i><i></i></div>').join("")}</div><div class="trip-startup-map"></div></div></div></main>${footer()}`;
}
export function workspace(s, state, user) {
  const t = s.trip,
    active = s.entries.filter((entry) => !entry.deleted && !["transport", "stays"].includes(s.places.find((place) => place.id === entry.place_id)?.category)),
    located = s.places.filter((p) => p.lat != null && !p.deleted),
    days = itineraryDates(s),
    offline = Boolean(s._offline);
  const journalLayout = state.tab === "itinerary" && !offline && t.maps_enabled;
  const tabs = [
    ["itinerary", "list", "Itinerary", active.length],
    ["places", "pin", "Places", s.places.filter((p) => !p.deleted && p.category !== "transport").length],
    ["checklist", "checklist", "Checklist", (s.checklist || []).filter(item => !item.deleted && !item.completed).length],
    ["documents", "file", "Documents", s.documents.length],
    [
      "expenses",
      "wallet",
      "Expenses",
      t.expense_provider === "sharepenny" ? "…" : s.expenses.filter((x) => !x.deleted).length,
    ],
    [
      "people",
      "people",
      "People & settings",
      s.participants.filter((p) => p.active).length,
    ],
  ].filter(([id]) => !offline || ["itinerary", "places", "documents", "expenses"].includes(id));
  const showMap =
    !offline && t.maps_enabled && ["itinerary", "places"].includes(state.tab);
  const navigation = `<nav class="workspace-tabs" aria-label="Trip sections">${tabs.map(([id, ic, label, count], index) => `<button type="button" data-action="tab" data-tab="${id}" class="${state.tab === id ? "active" : ""} ${index >= 2 ? "workspace-tab-secondary" : ""}" aria-current="${state.tab === id ? "page" : "false"}">${icon(ic)}${label}<span class="badge-number"${id === "expenses" && t.expense_provider === "sharepenny" ? ` data-sharepenny-expense-count="${t.id}" aria-label="Loading expense count"` : ""}>${count}</span></button>`).join("")}<label class="workspace-tabs-more ${tabs.slice(2).some(([id]) => id === state.tab) ? "active" : ""}"><span class="sr-only">More trip sections</span><select id="trip-more-tabs" aria-label="More trip sections"><option value="" disabled ${tabs.slice(0, 2).some(([id]) => id === state.tab) ? "selected" : ""}>More</option>${tabs
    .slice(2)
    .map(
      ([id, , label, count]) =>
        `<option value="${id}" ${state.tab === id ? "selected" : ""}${id === "expenses" && t.expense_provider === "sharepenny" ? ` data-sharepenny-expense-option="${t.id}"` : ""}>${id === "people" ? "People" : e(label)}${id === "expenses" ? ` (${count})` : ""}</option>`,
    )
    .join("")}</select></label></nav>`;
  let content =
    state.tab === "checklist" ? checklistView(s, state) : state.tab === "places"
      ? placesView(s, state)
      : state.tab === "documents"
        ? documentsView(
            { ...s, _offlinePreparing: !offline && !state.offlineShellReady, _offlinePreparationError: state.offlineShellError },
            user,
            false,
            state.driveError,
            state.demo,
            state.documentKind,
          )
        : state.tab === "expenses"
          ? expensesView(s, state, user)
          : state.tab === "people"
            ? peopleView(s, user)
            : itineraryView(s, state);
  if (state.local && ["documents", "expenses"].includes(state.tab)) content = accountRequired(state.tab === "documents" ? "documents" : "shared expenses", state.authenticated);
  if (state.local && state.tab === "people") content = localTripSettings(s, state.authenticated);
  return `<main id="main" class="workspace cover-workspace${state.local ? " local-plan" : ""}" data-travel-theme="${tripTheme(t)}"${hasTripIllustrations(t) ? ' data-trip-illustrated="true"' : ""} tabindex="-1"><section class="trip-cover-hero" aria-labelledby="trip-title"><div class="trip-cover-media" aria-hidden="true">${coverImage(t, "", true)}</div><div class="trip-cover-inner"><div class="trip-cover-top"><a class="trip-back" href="${state.tripReturn === "/" ? "/" : "/trips"}" data-nav aria-label="Back to ${state.tripReturn === "/" ? "home" : "trips"}">${icon("back")}<span>${state.tripReturn === "/" ? "Home" : "Trips"}</span></a></div><div class="workspace-title"><div><h1 id="trip-title">${e(t.name)}</h1></div><div class="tool-actions">${participantAvatars(s.participants)}${!offline ? (state.local ? "" : button(`${icon("people")} Invite to trip`, "invite", "secondary")) + iconButton("edit", "Edit trip", "edit-trip") : ""}</div></div><div class="trip-meta"><span>${icon("pin")}${e(t.destinations || "Anywhere is a good start")}</span><span>${icon("calendar")}${dateLabel(t.start_date)} — ${dateLabel(t.end_date, { year: "numeric" })}</span><span>${icon("globe")}${e(t.timezone)}</span>${t.tags.map((tag) => `<span class="pill neutral">${e(tag)}</span>`).join("")}</div><div class="trip-expense-summary"><div><span>Trip total</span><strong>${expenseTotal(t,sumMinor(s.expenses.filter((x)=>!x.deleted).map(x=>x.base_minor)))}</strong>${s._pending?.length ? "<small>Includes changes waiting to sync</small>" : ""}</div></div></div>${coverCredit(t)}${tripThemeArtwork(t, "banner")}</section><div class="trip-theme-surface">${tripThemeArtwork(t, "background")}<div class="workspace-content"><p id="connection-status" class="connection-notice" role="status" ${/unavailable|offline/i.test(state.connection || "") ? "" : "hidden"}>${e(state.connection || "")}</p>${!state.local && !offline && !state.dismissedAiPromos?.has(t.id) && !tripAiPromoDismissed(t.id, user?.id) ? aiPromo("trip") : ""}${navigation}${!offline && isTripAdmin(s,user) && (s.requests.length + (s.guests || []).filter(guest => guest.status === "pending").length) ? `<div class="share-request-notice"><span>${s.requests.length + (s.guests || []).filter(guest => guest.status === "pending").length} waiting to join this trip</span>${button("Review requests", "tab", "ghost sm", 'data-tab="people"')}</div>` : ""}<div class="workspace-body ${showMap ? "with-map" : ""} ${journalLayout ? "with-journal" : ""}"><section class="trip-content" aria-label="${tabs.find((x) => x[0] === state.tab)?.[2] || "Itinerary"}">${content}</section>${journalLayout ? `<aside class="trip-journal-sidebar">` : ""}${showMap ? `<aside class="map-panel">${tripThemeArtwork(t, "map")}<div class="map-panel-header"><h3>Streets & places</h3><select id="map-day" aria-label="Map day"><option value="all">All days</option>${days.map((d, i) => `<option value="${d}" ${state.mapDay === d ? "selected" : ""}>${d < t.start_date || d > t.end_date ? "Extra date" : `Day ${1 + Math.round((Date.parse(d) - Date.parse(t.start_date)) / 86400000)}`} · ${dateLabel(d)}</option>`).join("")}<option value="unscheduled" ${state.mapDay === "unscheduled" ? "selected" : ""}>Unscheduled</option></select></div><div class="map-mode-bar"><span data-map-style-label>Roads · rail · stations</span><button type="button" data-action="map-overview">Route overview</button></div>${!located.length ? `<p class="map-empty-hint" role="status">${icon("pin")}<span><strong>No map pins yet</strong>Locate a stop or click the map to add a pin.</span></p>` : ""}<div id="map-host"></div><p id="map-tile-status" class="form-note" hidden>Basemap tiles are unavailable. Your pins are retained; you can still plan here or open Google Maps.</p><div class="map-caption">Pins and dotted lines show each day’s visit order.<div class="row between"><span>${located.length} saved pins · ${s.places.filter((p) => !p.deleted && p.lat == null).length} still to locate</span></div><div id="map-navigation" class="row wrap"></div></div></aside>` : ""}${journalLayout ? `${!showMap && !offline ? journalMapCard() : ""}${!showMap ? journalMargin() : ""}</aside>` : ""}</div>${!offline && !t.maps_enabled && ["itinerary", "places"].includes(state.tab) ? `<div class="map-off ${journalLayout ? "journal-map-mobile" : ""}">${icon("map")}<div class="grow"><strong class="small">Map is off</strong><p>Enable it to see saved places and daily routes.</p></div>${button("Enable map", "toggle-map", "secondary sm")}</div>` : ""}</div></div></main>${footer()}`;
}
function importDiscovery() {
  return button(`${icon("file")} Import itinerary`, "import-source", "secondary sm", 'title="Import a YouTube transcript or Instagram description"');
}
function resetSection(scope) {
  const [label, hint] = {
    itinerary: ["Reset itinerary", "Remove planned visits, stays, connections and day notes. Saved places, documents and expenses stay."],
    places: ["Remove all places", "Remove saved places in every category and their visits, stays and connections. Documents and expenses stay."],
    all: ["Clear all trip content", "Clear plans, places, checklist and day notes, detach documents and reset expenses. Trip details, cover and participants stay."],
  }[scope];
  return `<section class="panel reset-settings reset-section" aria-label="${e(label)}"><div class="reset-option"><div><h3>${label}</h3><p>${hint} You’ll review and confirm before anything changes.</p></div>${button(`${icon("trash")} Review`, "reset-trip", "secondary sm", `data-scope="${scope}" aria-label="Review: ${label}"`)}</div></section>`;
}
function dayNavigator(s, state) {
  const days = itineraryDates(s), today = tripClock(s.trip, state.now || new Date()).date;
  return `<div class="day-navigator itinerary-controls" aria-label="Itinerary controls"><label class="itinerary-day-picker"><span class="sr-only">Jump to a day</span><select id="itinerary-jump" aria-label="Jump to a day"><option value="">Jump to a day</option>${days.map((date) => `<option value="${date}">${date < s.trip.start_date || date > s.trip.end_date ? "Extra date" : `Day ${1 + Math.round((Date.parse(date) - Date.parse(s.trip.start_date)) / 86400000)}`} · ${e(dateLabel(date))}</option>`).join("")}<option value="unscheduled">Ideas for later</option></select></label><details class="itinerary-view-options"><summary class="btn secondary sm">View options ${icon("down")}</summary><div class="itinerary-view-menu">${days.includes(today) ? button("Go to today", "jump-day", "ghost sm", `data-day="${today}"`) : ""}${(s.transports || []).some((leg) => !leg.deleted) || s.entries.some((entry) => !entry.deleted && s.places.find((place) => place.id === entry.place_id)?.category === "transport") ? button("Expand transport", "toggle-transport-details", "ghost sm", 'aria-expanded="false"') : ""}${button("Expand all days", "expand-days", "ghost sm")}${button("Collapse all days", "collapse-days", "ghost sm")}</div></details></div>`;
}
function itineraryView(s, state) {
  if (s._offline && !s._offlineItinerary)
    return empty(
      "list",
      "Itinerary unavailable offline",
      "Reconnect to load this itinerary. Expenses are still available.",
    );
  const days = itineraryDates(s),
    now = state.now || new Date();
  const planAction = (name, label, action, cls, description) =>
    `<span class="plan-action">${button(`${icon(name)} ${label}`, action, cls, `aria-describedby="${action}-description"`)}<span class="plan-action-description" id="${action}-description" role="tooltip">${e(description)}</span></span>`;
  const share = !s._offline && !state.local
    ? button(`${icon("share")} Share itinerary`, "share-itinerary", "ghost sm") : "";
  return `<div class="itinerary-view ${s._offline ? "offline-itinerary" : ""}"><div class="itinerary-heading-block">${journalOpening(s.trip)}<div class="itinerary-share-tools">${share}${button(`${icon("file")}<span class="pdf-export-label">Export PDF</span><span class="pdf-export-short" aria-hidden="true">PDF</span>`, "export-itinerary-pdf", "ghost sm", 'aria-label="Export PDF"')}</div><div class="content-toolbar journal-tools itinerary-toolbar"><div class="itinerary-action-group itinerary-plan-actions" role="group" aria-label="Plan or import itinerary">${planAction("sparkle", "Plan with AI", "ai-plan", "ghost sm", "Connect your AI with MCP, or use a prompt to plan and import an itinerary.")}${!s._offline ? importDiscovery() : ""}</div><div class="itinerary-action-group itinerary-add-actions" role="group" aria-label="Add to itinerary">${button(`${icon("plus")} Add stop`, "add-entry", "sm")}${button(`${icon("train")} Add transport`, "add-transport", "secondary sm")}</div></div></div><div class="journal-day-list">${dayNavigator(s, state)}${planningBriefView(s.trip)}${[...days, null].map((date, index) => dayView(s, date, index, { ...state, now })).join("")}${!s._offline ? resetSection("itinerary") : ""}</div></div>`;
}
function dayView(s, date, index, state) {
  const kind = (entry) =>
    s.places.find((place) => place.id === entry.place_id)?.category;
  const { entries, sequence, continuingStays, connections } = dayItinerary(s, date);
  const starts = entries.filter(
    (entry) => entryDayRole(entry, date, kind(entry)) === "start",
  );
  const stopStarts = starts.filter((entry) => !["transport", "stays"].includes(kind(entry)));
  const stays = entries.filter((entry) => kind(entry) === "stays");
  const ticketRow = (title, files) => files ? `<div class="day-ticket"><span class="day-ticket-label">${e(title)}</span><div class="day-ticket-files">${files}</div></div>` : "";
  // Keep files reachable with the whole day collapsed, just like stay bookings.
  const tickets = state.review ? "" : [
    ...stays.map(entry => {
      const place = s.places.find(place => place.id === entry.place_id);
      return ticketRow(place.title, documentButtons(s, "place", place.id, "Booking"));
    }),
    ...[connections.loose, ...connections.before.values(), ...connections.after.values()].flat().map(({ leg }) => {
      const stopName = (id) => s.places.find((place) => place.id === s.entries.find((entry) => entry.id === id)?.place_id)?.title || "Saved stop";
      return ticketRow(leg.service || `${stopName(leg.from_entry_id)} → ${stopName(leg.to_entry_id)}`, documentButtons(s, "transport", leg.id, true));
    }),
    ...entries.filter((entry) => kind(entry) === "transport").map((entry) => {
      const place = s.places.find((place) => place.id === entry.place_id);
      return ticketRow(place.title, documentButtons(s, "place", place.id, true));
    }),
  ].join("");
  const renderConnections = (items = []) => items.map(({ leg, stage }) => state.review ? state.review.transport(s, leg, stage, date) : transportView(s, leg, stage, { compact: true, expanded: Boolean(state.expandedTransports?.has(`${leg.id}:${date || "unscheduled"}`)), disclosureKey: `${leg.id}:${date || "unscheduled"}` })).join("");
  const renderStay = (entry, stage) => state.review ? state.review.stay(s, entry, date, stage) : stayView(s, entry, date, state, stage);
  const itineraryRows = sequence.map(({ kind, entry, leg, stage }) => kind === "transport"
    ? renderConnections([{ leg, stage }])
    : kind === "stay" ? renderStay(entry, stage)
    : state.review ? state.review.stop(s, entry, date) : entryView(s, entry, stopStarts.indexOf(entry), stopStarts.length, state, date)).join("");
  const stayContext = continuingStays.length ? `<section class="day-stay-context" aria-label="Staying here">${continuingStays.map(entry => renderStay(entry, "continuing")).join("")}</section>` : "";
  const continuingSummary = [
    ["transport", "journey", "journeys"],
  ]
    .map(([type, singular, plural]) => {
      const count = entries.filter(
        (entry) =>
          entryDayRole(entry, date, kind(entry)) !== "start" &&
          kind(entry) === type,
      ).length;
      return count ? `${count} ${count === 1 ? singular : plural}` : "";
    })
    .filter(Boolean)
    .join(" · ");
  const day = s.days.find((day) => day.date === date),
    key = date || "unscheduled",
    past = Boolean(
      !state.review && date &&
      date <
        tripClock(
          { ...s.trip, timezone: day?.timezone || s.trip.timezone },
          state.now || new Date(),
        ).date,
    ),
    collapsed =
      state.collapsed.has(key) || (past && !state.expandedDays?.has(key));
  const isToday = !state.review && date === tripClock({ ...s.trip, timezone: day?.timezone || s.trip.timezone }, state.now || new Date()).date;
  const outside = date && (date < s.trip.start_date || date > s.trip.end_date);
  const bodyId = `${state.review ? "review-" : ""}day-${key}`;
  const toggle = state.review ? `data-review-day="${key}"` : `data-action="collapse-day" data-day="${key}"`;
  const extraZone =
    day?.timezone && day.timezone !== s.trip.timezone
      ? ` · ${e(day.timezone)}`
      : "";
  return `<section class="day ${collapsed ? "collapsed" : ""} ${past ? "past-day" : ""} ${isToday ? "today-day" : ""}" data-day="${key}"><header class="day-details"><div class="day-heading"><button type="button" class="day-toggle" ${toggle} aria-expanded="${!collapsed}" aria-controls="${bodyId}"><span class="day-number">${tripThemeArtwork(s.trip, "day")}<small>${outside ? "EXTRA" : date ? "DAY" : "IDEAS"}</small>${outside ? "↔" : date ? String(1 + Math.round((Date.parse(date) - Date.parse(s.trip.start_date)) / 86400000)).padStart(2, "0") : "∞"}</span><span><span class="day-title">${date ? dateLabel(date, { weekday: "long", month: "long" }) : "Ideas for later"}${isToday ? '<span class="today-badge">Today</span>' : ""}</span><span class="day-subtitle" style="display:block">${past ? "Past day · " : ""}${stopStarts.length} ${stopStarts.length === 1 ? "stop" : "stops"}${continuingSummary ? ` · ${continuingSummary}` : ""}${stopStarts.some((entry) => entry.visited) ? ` · ${stopStarts.filter((entry) => entry.visited).length} visited` : ""}${outside ? " · Outside trip dates" : ""}${extraZone}</span></span>${icon("down")}</button>${!state.review && date && !outside ? iconButton("edit", "Edit day notes and timezone", "edit-day", `data-date="${date}"`) : ""}</div>${tickets ? `<section class="day-tickets" aria-label="Travel tickets for ${date ? e(dateLabel(date)) : "unscheduled ideas"}">${tickets}</section>` : ""}</header><div class="day-body" id="${bodyId}" ${collapsed ? "inert" : ""}><div>${day?.notes ? `<details class="day-notes"><summary><span>Day notes</span><span class="day-note-summary">${e(itineraryNotePreview(day.notes))}</span>${icon("down")}</summary><p class="day-note">${e(day.notes)}</p></details>` : ""}${itineraryRows ? `<div class="day-route">${itineraryRows}</div>` : ""}${!itineraryRows ? `<p class="day-note">${date ? "An open day, waiting for a little inspiration." : "Keep a few ideas here until they find their day."}</p>` : ""}${stayContext}${state.review ? state.review.add(date) : !outside ? `<div class="day-add">${button(`${icon("plus")} ${date ? "Add a stop" : "Save an idea"}`, "add-entry", "ghost sm", `data-date="${date || ""}"`)}${!s._offline ? button(`${icon("bed")} Add stay`, "add-stay", "ghost sm", `data-date="${date || ""}"`) : ""}${button(`${icon("train")} Add transport`, "add-transport", "ghost sm", `data-date="${date || ""}"`)}</div>` : ""}</div></div></section>`;
}
function assignDayButton(s, item) {
  if (item.date || s._offline) return "";
  const title = s.places.find((place) => place.id === item.place_id)?.title || "this idea";
  return button(`${icon("calendar")} Assign day`, "move-entry-day", "secondary sm assign-day", `data-id="${e(item.id)}" aria-label="Assign day for ${e(title)}"`);
}
function stayView(s, item, date, state, role = entryDayRole(item, date, "stays")) {
  const place = s.places.find((p) => p.id === item.place_id);
  if (!place) return "";
  const label = !item.date ? "To schedule" : role === "end" ? "Check-out" : role === "continuing" ? "Staying here" : "Check-in";
  const time = role === "end" ? item.arrival_time : role === "start" ? item.time : "";
  const dayZone = s.days.find((day) => day.date === date)?.timezone || s.trip.timezone;
  const zone = item.departure_timezone || s.days.find((day) => day.date === item.date)?.timezone || s.trip.timezone;
  const bookings = documentButtons(s, "place", place.id, "Booking");
  const notes = [place.notes, item.notes].filter(Boolean).join(" · ");
  return `<article class="day-stay ${state.selected === place.id ? "selected" : ""}" data-stay="${e(item.id)}" data-stage="${role}" aria-label="${e(place.title)} · ${label}"><div class="day-stay-main"><span class="day-stay-label">Stay · ${label}${time ? ` <time class="day-stay-timing">${e(time.slice(0, 5))}</time>${zone !== dayZone ? ` <small>${e(zone)}</small>` : ""}` : ""}</span><div class="day-stay-line"><span class="day-stay-icon" aria-hidden="true">${icon("bed")}</span><h3>${e(place.title)}</h3></div>${notes ? `<p class="day-stay-notes" title="${e(notes)}">${e(notes)}</p>` : ""}${!s._offline ? `<details class="entry-actions stay-options" name="itinerary-stop-options"><summary aria-label="Options for ${e(place.title)}" title="Stay options">${icon("more")}</summary><div class="entry-controls" role="group" aria-label="Actions for ${e(place.title)}">${s.trip.maps_enabled ? button(`${icon("map")}<span>Locate on map</span>`, "locate-place", "ghost sm", `data-id="${e(place.id)}"`) : ""}${button(`${icon("edit")}<span>Edit stay</span>`, "edit-entry", "ghost sm", `data-id="${e(item.id)}"`)}</div></details>` : ""}</div><div class="day-stay-files">${assignDayButton(s, item)}${navigationLink(s.trip, place)}${bookings}${!bookings && !s._offline ? button(`${icon("upload")} Booking`, "edit-entry", "ghost sm", `data-id="${e(item.id)}" aria-label="Add booking for ${e(place.title)}"`) : ""}</div></article>`;
}
function periodTiming(s, item, kind, role) {
  const stay = kind === "stays";
  if (!item.date && item.unscheduled_schedule?.date)
    return `<span class="period-stage">${stay ? "Stay" : "Journey"} schedule saved · restored when you move this to a day</span>`;
  const startZone =
    item.departure_timezone ||
    s.days.find((day) => day.date === item.date)?.timezone ||
    s.trip.timezone;
  const endZone = stay
    ? startZone
    : item.arrival_timezone ||
      s.days.find((day) => day.date === item.arrival_date)?.timezone ||
      s.trip.timezone;
  const timing = (label, date, time, zone) =>
    `<span><b>${label}</b> ${date ? e(dateLabel(date)) : "Day to be decided"}${time ? ` · ${e(time.slice(0, 5))}` : ""}${zone ? ` <small>${e(zone)}</small>` : ""}</span>`;
  if (role === "end")
    return timing(
      stay ? "Check-out" : "Arrive",
      item.arrival_date,
      item.arrival_time,
      endZone,
    );
  if (role === "continuing")
    return `<span class="period-stage">${stay ? "Staying here" : "In transit"}</span>${timing(stay ? "Check-out" : "Arrive", item.arrival_date, item.arrival_time, endZone)}`;
  return (
    timing(stay ? "Check-in" : "Depart", item.date, item.time, startZone) +
    (item.arrival_date || item.arrival_time
      ? timing(
          stay ? "Check-out" : "Arrive",
          item.arrival_date || item.date,
          item.arrival_time,
          endZone,
        )
      : '<span class="muted">End date to be decided</span>')
  );
}
function itineraryNotePreview(value) {
  const characters = Array.from(value.replace(/\s+/gu, " ").trim());
  return characters.length > 160 ? `${characters.slice(0, 159).join("").trimEnd()}…` : characters.join("");
}
function entryView(s, item, index, count, state, date) {
  const p = s.places.find((place) => place.id === item.place_id);
  if (!p) return "";
  const type = placeType(p);
  const notes = [p.notes, item.notes].filter(Boolean).join(" · ");
  const time = item.time ? item.time.slice(0, 5) : "";
  const period = ["stays", "transport"].includes(p.category);
  const role = entryDayRole(item, date, p.category),
    continuation = role !== "start";
  if (p.category === "transport") {
    const key = `legacy:${item.id}:${date || "unscheduled"}`;
    const time = role === "end" ? item.arrival_time : item.time;
    const tickets = documentButtons(s, "place", p.id, true);
    return `<article class="transport-connector transport-legacy transport-compact" data-entry="${item.id}" data-stage="${role}" aria-label="${e(p.title)}"><span class="transport-glyph" style="color:${type.color}">${icon(type.icon)}</span><div class="transport-main"><details class="transport-details" data-transport-key="${e(key)}" ${state.expandedTransports?.has(key) ? "open" : ""}><summary><div class="transport-heading"><span class="transport-kind">Transport</span><strong>${e(p.title)}</strong></div><span class="transport-summary-meta">${time ? `<span>${role === "end" ? "Arrives " : ""}${e(time.slice(0, 5))}</span>` : ""}</span><span class="transport-chevron" aria-hidden="true">${icon("down")}</span></summary><div class="transport-expanded"><div class="transport-times">${periodTiming(s, item, p.category, role)}</div>${item.notes ? `<p class="transport-note">${e(item.notes)}</p>` : ""}${assignDayButton(s, item)}</div></details>${tickets ? `<div class="entry-documents transport-tickets" aria-label="Travel tickets">${tickets}</div>` : ""}</div>${!s._offline && s.trip.maps_enabled ? iconButton("map", `Locate ${p.title} on map`, "locate-place", `data-id="${e(p.id)}"`) : ""}${!s._offline ? iconButton("edit", "Edit existing journey", "edit-entry", `data-id="${item.id}"`) : ""}</article>`;
  }

  const tags = placeTags(p).filter((tag) => tag.trim().toLocaleLowerCase() !== type.label.toLocaleLowerCase());
  const documents = documentButtons(s, "place", p.id);
  const navigate = navigationLink(s.trip, p);
  const entryAction = (glyph, label, action, attrs = "") => button(
    `${icon(glyph)}<span>${label}</span>`, action, "ghost sm", `data-id="${e(item.id)}" ${attrs}`,
  );
  const actions = !s._offline ? `<details class="entry-actions" name="itinerary-stop-options"><summary aria-label="Options for ${e(p.title)}" title="Stop options">${icon("more")}</summary><div class="entry-controls" role="group" aria-label="Actions for ${e(p.title)}">${!continuation ? entryAction("up", "Move up", "move-entry", `data-direction="-1" ${index === 0 ? "disabled" : ""}`) + entryAction("down", "Move down", "move-entry", `data-direction="1" ${index === count - 1 ? "disabled" : ""}`) : ""}${s.trip.maps_enabled ? button(`${icon("map")}<span>Locate on map</span>`, "locate-place", "ghost sm", `data-id="${e(p.id)}"`) : ""}${entryAction("edit", "Edit stop", "edit-entry")}${entryAction("calendar", "Move to day", "move-entry-day")}${item.date ? entryAction("down", "Move to Ideas", "move-entry-ideas") : ""}${button(`${icon("trash")}<span>Delete place</span>`, "delete-place", "ghost sm", `data-id="${e(p.id)}"`)}</div></details>` : "";
  return `<article class="entry ${item.visited ? "visited" : ""} ${continuation ? "entry-continuation" : ""} ${state.selected === p.id ? "selected" : ""}" data-entry="${item.id}" style="--place-color:${type.color}" data-stage="${role}" draggable="${!continuation && !s._offline}" aria-label="${e(p.title)}${continuation ? ` · ${role === "end" ? "ending today" : "continuing"}` : ""}">
    ${!continuation ? `<span class="entry-drag-handle" aria-hidden="true" title="Drag to another day or Ideas">${icon("grip")}</span><button type="button" class="visit-check place-type-marker" data-place-type="${type.id}" style="--place-color:${type.color}" title="${e(type.label)} · ${item.visited ? "Mark unvisited" : "Mark visited"}" ${s._offline ? "disabled" : ""} data-action="visit" data-id="${item.id}" aria-label="${item.visited ? "Mark unvisited" : "Mark visited"}: ${e(p.title)}" aria-pressed="${item.visited}">${placeMarkerContent(type,item.visited)}</button>` : `<span class="entry-stage-marker">${icon(p.category === "stays" ? "bed" : "train")}</span>`}
    <div class="entry-main">
      <div class="entry-top">${s._offline ? `<span class="entry-title">${e(p.title)}</span>` : `<button type="button" class="entry-title" data-action="select-place" data-id="${p.id}">${e(p.title)}</button>`}</div>
      <div class="entry-tags">${!period && (time || item.duration) ? `<span class="entry-time">${time ? `<time>${e(time)}</time>` : ""}${item.duration ? `<span class="entry-duration">${time ? " · " : ""}${item.duration} min</span>` : ""}</span>` : ""}<span class="category-tag place-kind-label" style="--place-color:${type.color}">${e(type.label)}</span>${tags.map((tag) => `<span class="entry-custom-tag">${e(tag)}</span>`).join("")}${s.trip.maps_enabled && p.lat == null ? '<span class="muted entry-meta">Not pinned yet</span>' : ""}</div>
      ${period ? `<div class="entry-period">${periodTiming(s, item, p.category, role)}</div>` : ""}
      ${notes ? `<div class="entry-detail entry-note-slot"><button type="button" class="entry-note-preview" data-action="view-entry-notes" data-id="${e(item.id)}" aria-label="Read full notes for ${e(p.title)}"><span>${e(itineraryNotePreview(notes))}</span>${icon("down")}</button></div>` : ""}
      ${navigate || documents ? `<div class="entry-footer">${navigate}${documents ? `<div class="entry-documents">${documents}</div>` : ""}</div>` : ""}
      ${actions}
    </div>
  </article>`;
}
function navigationLink(trip, place) {
  const url = trip.maps_enabled && googleNavigationUrl(place);
  return url ? `<a class="place-navigation" href="${e(url)}" target="_blank" rel="noopener noreferrer" title="View on Google Maps" aria-label="View ${e(place.title)} on Google Maps">${icon("compass")}<span>View on Google Maps</span></a>` : "";
}
function placesView(s, state) {
  const transport = state.category === "transport";
  const places = s.places.filter((p) => !p.deleted &&
    (transport ? p.category === "transport" : p.category !== "transport" &&
      (state.category === "all" || category(p.category)[0] === state.category)));
  const journeys = transport ? (s.transports || []).filter((leg) => !leg.deleted)
    .sort((a, b) => `${a.departure_date || ""} ${a.departure_time || ""}`.localeCompare(`${b.departure_date || ""} ${b.departure_time || ""}`)) : [];
  const add = s._offline ? "" : transport
    ? button(`${icon("train")} Add transport`, "add-transport", "sm")
    : button(`${icon("plus")} Add a place`, "add-place", "sm");
  const categories = [["all", "All places", "compass"], ...CATEGORIES];
  return `<div class="content-toolbar"><div><h2>${transport ? "Transport" : "Saved places"}</h2><p>${transport ? "Connections, timings and tickets for your journey." : "Find a place, plan a visit or keep it for later."}</p></div><div class="tool-actions">${add}</div></div><div class="category-tabs" role="group" aria-label="Place categories">${categories.map(([id, label, ic]) => `<button type="button" data-action="category" data-category="${id}" class="${state.category === id ? "active" : ""}" aria-pressed="${state.category === id}">${icon(ic)}${label}</button>`).join("")}</div><label class="mobile-place-category" for="place-category"><span>Category</span><select id="place-category">${categories.map(([id, label]) => `<option value="${id}" ${state.category === id ? "selected" : ""}>${label}</option>`).join("")}</select></label>${
    !places.length && !journeys.length
      ? empty(transport ? "train" : "pin", transport ? "Every journey connects a story" : "A place for your places",
          transport ? "Connect two itinerary stops, add travel times and keep the ticket handy." : "Save a café, a trail, a beautiful shop, or something you just don’t want to forget.", add)
      : `${journeys.length ? `<div class="places-transports">${journeys.map((leg) => transportView(s, leg)).join("")}</div>` : ""}${places.length ? `${collectionTools("places", { placeholder: "Search names, notes or tags", count: places.length })}<div class="places-grid" id="places-results">${places.map((p) =>
        `<article class="place-card" data-place="${e(p.id)}" data-search="${e([p.title, p.notes, category(p.category)[1], ...placeTags(p)].join(" "))}" data-sort-title="${e(p.title)}"><div class="row between">${categoryTag(p.category)}<div class="place-card-actions">${!s._offline ? `${iconButton("edit", "Edit saved place", "edit-place", `data-id="${p.id}"`)}${iconButton("trash", `Delete ${p.title}`, "delete-place", `data-id="${p.id}"`)}` : ""}</div></div><h3>${e(p.title)}</h3>${p.notes ? `<button type="button" class="place-note-preview" data-action="view-place-notes" data-id="${e(p.id)}" aria-label="Read full notes for ${e(p.title)}"><span>${e(itineraryNotePreview(p.notes))}</span>${icon("down")}</button>` : '<div class="place-note-preview" aria-hidden="true"></div>'}${placeTags(p).length ? `<div class="row wrap">${placeTags(p).map((t) => `<span class="pill neutral">${e(t)}</span>`).join("")}</div>` : ""}${documentButtons(s, "place", p.id) ? `<div class="entry-documents">${documentButtons(s, "place", p.id)}</div>` : ""}<div class="place-bottom">${transport || s._offline ? "" : button(`${icon("plus")} Plan a visit`, "schedule-place", "ghost sm", `data-id="${p.id}"`)}${navigationLink(s.trip, p)}${!s._offline && s.trip.maps_enabled ? iconButton(p.lat == null ? "search" : "map", p.lat == null ? "Add a pin" : "Show on map", "locate-place", `data-id="${p.id}"`) : ""}</div></article>`
      ).join("")}</div>` : ""}`
  }${!s._offline ? resetSection("places") : ""}`;
}
export function documentsView(
  s,
  user,
  own = false,
  driveError = "",
  demo = false,
  filter = "all",
) {
  const offline = Boolean(s._offline);
  const offlineError = s._offlineCacheError || (s._offlinePreparationError ? "Offline access unavailable. Refresh while connected." : "");
  const kinds = [
    ["all", "All files"],
    ["tickets", "Tickets"],
    ["bookings", "Bookings"],
    ["ids", "IDs"],
    ["other", "Other"],
  ];
  const visible = s.documents.filter(
    (d) => filter === "all" || d.kind === filter,
  );
  return `<div class="content-toolbar"><div><span class="section-kicker">YOUR TRAVEL ESSENTIALS</span><h2>${offline && own ? "Saved documents" : own ? "Your documents" : "Trip documents"}</h2><p>${offline && own ? "Files from your saved upcoming and ongoing trips." : own ? "Your uploads, including trips you have left." : "Tickets, bookings and IDs, ready when you need them."}</p></div>${!offline ? button(`${icon("upload")} ${own ? "Upload document" : "Add document"}`, "upload", "sm") : ""}</div><details class="document-storage-note"><summary>${icon("lock")}<span>Stored in your Google Drive<span>Shared with your trip unless you choose Keep private.</span></span>${icon("down")}</summary><div><p><em class="app-name">elsewhere</em> accesses only files you add here. Private files are visible only to you.</p>${!demo && !offline ? button("Reconnect Google Drive", "reconnect-drive", "ghost sm") : ""}</div></details>${offlineError ? `<p class="form-error" role="status">${e(offlineError)}</p>` : ""}${driveError ? `<p class="form-error" role="alert">${e(driveError)}</p>` : ""}<div class="document-filters" role="group" aria-label="Document category">${kinds.map(([id, label]) => `<button type="button" class="${filter === id ? "active" : ""}" data-action="document-filter" data-kind="${id}" aria-pressed="${filter === id}">${label}<span>${s.documents.filter((d) => id === "all" || d.kind === id).length}</span></button>`).join("")}</div>${visible.length ? `${collectionTools("documents", { placeholder: "Search filenames or document types", count: visible.length, dateLabel: "Travel date" })}<div class="document-grid" id="documents-results">${visible.map((d) => `<article class="document-card" data-search="${e([d.filename, d.kind, d.mime, kinds.find(([id]) => id === d.kind)?.[1]].join(" "))}" data-sort-title="${e(d.filename)}" data-sort-date="${e(d.date || "")}"><button type="button" class="document-visual" ${d.status === "ready" && (!offline || d._offlineAvailable) ? `data-action="open-document" data-id="${d.id}"` : "disabled"} aria-label="Open ${e(d.filename)}"><div class="document-art" ${!offline || d._offlineAvailable ? `data-document-preview="${d.id}"` : ""}><span class="document-placeholder">${icon("file")}<span>${offline && !d._offlineAvailable ? "Unavailable offline" : d.status === "ready" ? "Loading preview…" : "Upload incomplete"}</span></span></div><span class="document-sharing">${icon(d.private ? "lock" : "people")}${d.removed_from_trip ? "My uploads" : d.private ? "Only you" : "Trip shared"}</span><div class="document-gradient"><span>${kinds.find(([id]) => id === d.kind)?.[1] || "Other"}</span><h3>${e(d.filename)}</h3><p>${(d.byte_size / 1024 / 1024).toFixed(2)} MB${d.date ? ` · ${dateLabel(d.date)}` : ""}</p></div></button><div class="document-card-actions"><span class="small muted">${d.mime === "application/pdf" ? "PDF" : d.mime.endsWith("document") ? "Word document" : "Image"}</span><div class="row">${offline && !d._offlineAvailable ? '<span class="small muted">Reconnect to open</span>' : d.status !== "ready" ? button("Try finishing", "finish-upload", "ghost sm", `data-id="${d.id}"`) : iconButton("download", "Open or download document", "open-document", `data-id="${d.id}"`)}${!offline && d.uploader_id === user.id ? `${iconButton("edit", "Edit document details", "edit-document", `data-id="${d.id}"`)}${d.status!=="ready" || d.private || d.removed_from_trip || isTripAdmin(s,user) || d.my_role === "admin" ? iconButton("close", "Delete your upload", "delete-document", `data-id="${d.id}"`) : ""}` : ""}${!offline && !d.removed_from_trip && isTripAdmin(s,user) ? iconButton("trash", "Remove from trip; keep file in Drive", "remove-trip-document", `data-id="${d.id}"`) : ""}</div></div>${d._offlineError ? `<p class="form-note">${e(d._offlineError)}</p>` : ""}</article>`).join("")}</div>` : empty("file", filter === "all" ? "No documents yet" : "No files in this category", offline ? "Reconnect to view your documents." : "Add your travel essentials and find them here.")}`;
}
function expensesView(s, state, user) {
  if(s.trip.expense_provider === "sharepenny") return '<section data-sharepenny-expenses aria-live="polite"><p>Loading SharePenny expenses…</p></section>';
  const c = tripCurrency(s.trip),
    b = balances(s.expenses, s.settlements, s.participants),
    transfers = simplifyBalances(b),
    total = sumMinor(
      s.expenses.filter((e) => !e.deleted).map((e) => e.base_minor),
    ),
    name = (id) =>
      s.participants.find((p) => p.user_id === id)?.display_name || "Traveller";
  const tabs = `<div class="finance-tabs" role="tablist" aria-label="Expense views">${[["overview", "Expenses"], ["stories", "Charts"], ["history", "History"]].map(([id, label]) => `<button type="button" role="tab" aria-selected="${(state.expenseTab || "overview") === id}" data-action="expense-tab" data-view="${id}">${label}</button>`).join("")}</div>`;
  const heading = `${sharePennySetup(s,user)}<div class="content-toolbar"><div><h2>Trip expenses</h2><p>Amounts in ${c}.</p></div>${button(`${icon("plus")} Add expense`, "add-expense", "sm")}</div>${s._pending?.length ? `<div class="finance-sync-notice"><div><strong>${s._pending.length} change${s._pending.length === 1 ? "" : "s"} waiting to sync</strong><p>${s._pending.some((op) => op.error) ? "A change needs review before syncing." : "Reconnect to sync."}</p></div>${button("Review changes", "sync-queue", "secondary sm")}</div>` : ""}${tabs}`;
  if (state.expenseTab === "history") return heading + historyView(s);
  if (state.expenseTab === "stories") return heading + spendingStoriesView(s, user, state.stories);
  const canReverse = () => isTripAdmin(s,user);
  return `${heading}<div class="expense-layout"><div><div class="expense-total"><span class="expense-total-mark">${icon("receipt")}</span><div><div class="eyebrow">Trip total</div><strong>${tripMoney(total, s.trip)}${inrEquivalent(total, s.trip)}</strong></div><small>${s.expenses.filter((e) => !e.deleted).length} ${s.expenses.filter((e) => !e.deleted).length === 1 ? "expense" : "expenses"}<br>Shown in ${c}</small></div><div class="panel">${
    s.expenses.filter((e) => !e.deleted).length
      ? s.expenses
          .filter((e) => !e.deleted)
          .map(
            (x) =>
              `<article class="expense-row"><span class="expense-symbol" title="${e(expenseCategory(x.category)[1])}">${icon(expenseCategoryIcon(x.category))}<span class="sr-only">${e(expenseCategory(x.category)[1])}</span></span><div class="grow"><strong>${e(x.title)}</strong><p>${e(name(x.payer_id).split(" ")[0])} paid · ${dateLabel(x.date)} · ${x.splits.length} people</p></div><div class="amount">${tripMoney(x.base_minor, s.trip)}</div>${x._pending ? '<span class="pill warm">Pending sync</span>' : ""}<div class="expense-row-actions">${iconButton("history", "Expense history", "expense-history", `data-id="${x.id}"`)}${iconButton("edit", "Edit expense", "edit-expense", `data-id="${x.id}"`)}</div></article>`,
          )
          .join("")
      : empty(
          "wallet",
          "Start with your first shared cost",
          "A coffee, a train ticket, or the place you’re calling home for a few nights.",
        )
  }</div>${
    s.settlements.filter((x) => !x.deleted).length
      ? `<div class="panel" style="margin-top:20px"><h3>Settlements recorded</h3>${s.settlements
          .filter((x) => !x.deleted)
          .map(
            (x) =>
              `<div class="expense-row"><div class="grow"><strong>${e(name(x.from_id))} → ${e(name(x.to_id))}</strong><p>${dateLabel(x.date)}${x.notes ? ` · ${e(x.notes)}` : ""}</p></div><span class="small">${tripMoney(x.amount_minor, s.trip)}</span>${iconButton("history", "Settlement history", "expense-history", `data-id="${x.id}"`)}${canReverse(x) ? iconButton("undo", "Reverse this recorded settlement", "reverse-settlement", `data-id="${x.id}"`) : '<span class="field-hint">Only an admin can reverse</span>'}</div>`,
          )
          .join("")}</div>`
      : ""
  }<details style="margin-top:20px"><summary class="small muted">Removed expenses & reversed settlements</summary><div class="panel" style="margin-top:10px">${[...s.expenses.filter((x) => x.deleted).map((x) => ({ ...x, kind: "expenses" })), ...s.settlements.filter((x) => x.deleted).map((x) => ({ ...x, kind: "settlements" }))].map((x) => `<div class="expense-row"><span class="grow small">${e(x.title || "Recorded settlement")}</span>${iconButton("history", "Record history", "expense-history", `data-id="${x.id}"`)}${x.kind === "expenses" || canReverse(x) ? button("Restore", "restore-expense", "ghost sm", `data-id="${x.id}" data-kind="${x.kind}"`) : ""}</div>`).join("") || '<p class="small muted">Nothing removed.</p>'}</div></details></div><aside class="stack"><section class="panel"><h3>Where everyone stands</h3>${s.participants.map((p) => `<div class="balance-row">${participantAvatar(p)}<div class="grow">${e(p.display_name)}${!p.active ? "<small>Left the trip</small>" : ""}</div><b class="${b[p.user_id] > 0 ? "positive" : b[p.user_id] < 0 ? "negative" : "muted"}">${tripMoney(Math.abs(b[p.user_id] || 0), s.trip)}<small>${b[p.user_id] > 0 ? "gets back" : b[p.user_id] < 0 ? "owes" : "all settled"}</small></b></div>`).join("")}${button("Record a settlement", "settle", "secondary sm", 'style="width:100%;margin-top:18px"')}</section><section class="panel"><div class="row">${icon("sparkle")}<h3>Simplify the settling up</h3></div><p class="settings-help">Suggested transfers to settle balances.</p>${transfers.length ? transfers.map((t) => `<div class="settlement"><strong>${e(name(t.from_id).split(" ")[0])} → ${e(name(t.to_id).split(" ")[0])}</strong><p>${tripMoney(t.amount_minor, s.trip)}</p>${button("Record transfer", "settle", "ghost sm", `data-from="${t.from_id}" data-to="${t.to_id}" data-amount="${t.amount_minor}"`)}</div>`).join("") : '<p class="settings-help">You’re all square. A lovely place to be.</p>'}</section></aside></div>`;
}
function peopleView(s, user) {
  const admin=isTripAdmin(s,user);
  return `<div class="content-toolbar"><div><h2>People & settings</h2><p>Manage travellers, invitations and preferences.</p></div>${button("Edit trip details", "edit-trip", "secondary sm")}</div><div class="settings-grid"><div class="stack settings-party-column"><section class="panel"><h2>The travelling party</h2><p>${admin ? "You are an admin. Manage roles and remove participants here." : "You can add and edit plans, documents and expenses. Ask an admin for removals or access changes."}</p>${s.participants.filter((p) => p.active).map((p) => `<div class="person">${participantAvatar(p)}<div class="grow"><span class="person-name">${e(p.display_name)}${p.user_id === user.id ? ' <span class="muted">(you)</span>' : ""}</span><div class="small muted">${p.active ? (p.role === "admin" ? "Admin" : "User") : p.removed_at ? "Removed · expense history retained" : "Left the trip · expense history retained"}</div></div>${admin && p.active && p.user_id !== user.id ? `<div class="row wrap">${button(p.role === "admin" ? "Make user" : "Make admin", "change-member-role", "ghost sm", `data-id="${p.user_id}" data-role="${p.role === "admin" ? "user" : "admin"}"`)}${button("Remove", "remove-member", "danger sm", `data-id="${p.user_id}"`)}</div>` : p.active ? icon("check") : ""}</div>`).join("")}${s.requests.length ? `<hr><h3>Waiting to join</h3>${s.requests.map((r) => `<div class="join-request row between"><span class="small">${e(r.display_name)}</span><div class="row">${button("Approve", "review-join", "sm", `data-id="${r.id}" data-approve="true"`)}${button("Decline", "review-join", "ghost sm", `data-id="${r.id}" data-approve="false"`)}</div></div>`).join("")}` : ""}${guestPeople(s)}<hr>${button("Leave this trip", "leave-trip", "ghost sm")}<p class="settings-help">Settle your balance before leaving. SharePenny membership stays active. Your files remain in My uploads.</p></section><section class="panel"><h2>Trip settings</h2>${appearanceSetting(s.trip)}<label class="check-field"><input type="checkbox" id="maps-toggle" ${s.trip.maps_enabled ? "checked" : ""}>Show an interactive map</label><p class="settings-help">Places always work without pins. Map lines show visit order; Google Maps opens separately for navigation.</p><hr><div class="row wrap">${button(`${icon("archive")} ${s.trip.archived ? "Restore trip" : "Archive trip"}`, "archive-current", "secondary sm")}${button(`${icon("trash")} Delete trip`, "delete-trip", "danger sm", `data-id="${s.trip.id}"`)}</div><p class="settings-help">Archived trips stay available. New joins are paused.</p></section></div><div class="stack settings-sharing-column"><section class="panel"><h2>Invite contributors</h2><p>Share this code with people who will edit plans and manage the trip. Google sign-in required. Use the read-only link for guests.</p><div class="invite-code">${e(s.invite.code)}</div><div class="row wrap">${button(`${icon("copy")} Copy link`, "copy-invite", "secondary sm")}${button("Rotate code", "rotate-code", "ghost sm")}</div><hr><p class="settings-help">The code and contributor link allow instant joining after Google sign-in. Read-only links always require approval to join.</p><label class="check-field"><input type="checkbox" id="invite-toggle" ${s.invite.enabled ? "checked" : ""}>Allow contributor invitations</label><p class="settings-help">Disabling invitations prevents new joins through this code.</p></section><section class="panel"><h2>Share the itinerary</h2><p>Send a read-only itinerary and map. Guests do not see documents, expenses or the rest of the workspace.</p>${button(`${icon("share")} ${admin ? "Manage read-only link" : "Copy read-only link"}`, "share-itinerary", "secondary sm")}</section></div>${resetSection("all")}</div>`;
}
// Shared day layout for saved itineraries and editable import drafts.
export { dayView as itineraryDayView };
