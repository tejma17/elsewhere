import {createUsage} from './usage.js';
import { createActivityNotifications, notificationsPage, pushActivityDestination } from './activity-notifications.js';
import { createPwa } from './pwa.js';
import {createSharePennyWorkspace} from "./sharepenny-view.js";
import { applyTripRoleControls, ADMIN_ACTIONS, requireTripAdmin } from "./trip-permissions.js";
import { mountTripScenery } from "./trip-scenery.js";
import {
  hydrateDocumentPreviews,
  clearDocumentPreviews,
} from "./document-previews.js";
import { createStore } from "./store.js";
import { tripTheme } from "./trip-context.js";
import { hydrateParticipantPhotos, clearParticipantPhotos, installAvatarFallback } from "./profile-photo.js";
import { friendlyMessage, isNetworkError } from "./errors.js";
import { createLazyDialogs } from "./lazy-dialogs.js";
import { TripMap } from "./maps.js";
import {
  header,
  footer,
  dashboard,
  tripsPage,
  workspace,
  workspaceLoading,
  signedOut,
  documentsView,
  empty,
  mapPlaces,
  mapDayRoutes,
  navigationLinks,
} from "./views.js";
import { escapeHtml as e, tripStatus, dateLabel, planEntryMove } from "./domain.js";
import { tripInvitation } from "./trip-share.js";
import { isMemberTripShareLink } from "./trip-links.js";
import { exportTripPdf } from "./itinerary-pdf.js";
import { homeTrip } from "./home-trips.js";
import { installItineraryDrag } from "./itinerary-drag.js";
import { loadSpendingHistory } from "./spending-stories.js";
import { howToUsePage } from "./help.js";
import { createSiteTour } from "./onboarding.js";
import { animatePageChange, animateItineraryChanges } from "./page-motion.js";
import { siteTourSteps, tripTourSteps } from "./tour-steps.js";
import { mountCollectionTools } from "./collection-tools.js";
import { mountItineraryFlow, toggleTransportDetails } from "./itinerary-flow.js";
import { dismissTripAiPromo } from "./ai-promo.js";
import { accountRequired, browserPlanNotice } from "./guest-view.js";
import { mountChecklist } from "./checklist-view.js";
import { checklistMove, orderedChecklist, ownsPrivateChecklistItem } from "./checklist.js";
import { checklistNotificationState, setChecklistNotifications, forgetChecklistDevice, showDueChecklistReminders } from "./checklist-reminders.js";

const app = document.getElementById("app"),
  modal = document.getElementById("modal"),
  map = new TripMap();
installAvatarFallback();
// Keep the decoded home image through trip navigation and all dashboard redraws.
const homeAtmosphere = document.createElement("div");
homeAtmosphere.className = "home-atmosphere";
homeAtmosphere.setAttribute("aria-hidden", "true");
const homeImage = new Image(1672, 941);
homeImage.alt = "";
homeImage.decoding = "sync";
homeImage.fetchPriority = "high";
homeAtmosphere.append(homeImage);
function ensureHomeImage() {
  if (homeImage.hasAttribute("src")) return;
  homeImage.src = "/assets/home-islands.jpg";
  homeImage.decode().catch(() => {});
}
function updateTripCoverOffset() {
  const hero = app.querySelector(".trip-cover-hero");
  if (!hero) return;
  const offset =
    hero.getBoundingClientRect().top - app.getBoundingClientRect().top;
  app.style.setProperty("--trip-cover-offset", `${Math.max(0, offset)}px`);
}
const tripHeaderObserver = new ResizeObserver(updateTripCoverOffset);
function observeTripHeader() {
  tripHeaderObserver.disconnect();
  app.style.removeProperty("--trip-cover-offset");
  if (!app.classList.contains("trip-page")) return;
  updateTripCoverOffset();
  for (const node of app.querySelectorAll(".topbar, .sample-bar, .offline-bar"))
    tripHeaderObserver.observe(node);
}
const bannerUrls = new Map();
function clearBannerUrls() {
  for (const value of bannerUrls.values())
    value.then((url) => URL.revokeObjectURL(url)).catch(() => {});
  bannerUrls.clear();
}
function hydrateBanners() {
  for (const image of app.querySelectorAll("img[data-banner-document]")) {
    const id = image.dataset.bannerDocument;
    if (!bannerUrls.has(id))
      bannerUrls.set(
        id,
        store.bannerFile(id).then((blob) => URL.createObjectURL(blob)),
      );
    bannerUrls
      .get(id)
      .then((url) => {
        if (image.isConnected && image.src !== url) image.src = url;
      })
      .catch(() => {
        bannerUrls.delete(id);
      });
  }
}
app.addEventListener(
  "error",
  (event) => {
    const target = event.target;
    if (
      target.tagName === "IMG" &&
      target.getAttribute("src") !== "/assets/landscape.svg"
    )
      target.src = "/assets/landscape.svg";
  },
  true,
);
let store,
  dialogs,
  trips = [],
  featuredTrips = [],
  featuredOwner = null,
  homeRefreshGeneration = 0,
  snapshot = null,
  previewTrip = null,
  uploads = [],
  requests = [],
  unsubscribe = () => {},
  subscribedTrip = null,
  routeGeneration = 0,
  tourDemo = null;
const sharePennyWorkspace=createSharePennyWorkspace({getStore:()=>store,dialogs:{present:(...args)=>dialogs.present(...args)},refresh:()=>refresh(),toast:(...args)=>toast(...args)});
const activityNotifications=createActivityNotifications({getStore:()=>store,toast:(...args)=>toast(...args)});
const pwa=createPwa({getDeviceState:()=>activityNotifications.deviceState(),enableNotifications:()=>activityNotifications.enable(),beforeOpen:()=>closeProfileMenu(),toast:(...args)=>toast(...args)});
let clearSharePenny=()=>{};
const usage=createUsage({getStore:()=>store});
let resolveFirstScreen;
const firstScreen = new Promise(resolve => { resolveFirstScreen = resolve; });
const afterPaint = work => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))).then(work);
const state = {
  tab: "itinerary",
  category: "all",
  documentKind: "all",
  expenseTab: "overview",
  stories: { scope: "trip", daily: "daily", comparison: "total", history: null },
  collapsed: new Set(),
  expandedDays: new Set(),
  expandedTransports: new Set(),
  dismissedAiPromos: new Set(),
  offlineShellReady: false,
  offlineShellError: "",
  selected: null,
  mapDay: "all",
  filter: "all",
  connection: "Connecting…",
};
const currentTrip = () =>
  location.pathname.match(/^\/trips\/([0-9a-f-]{36})\/?$/i)?.[1];
const realPage = () =>
  /^\/notifications\/?$/.test(location.pathname) ? "notifications" :
  /^\/how-to-use\/?$/.test(location.pathname)
    ? "help"
    : location.pathname === "/uploads"
      ? "uploads"
      : currentTrip()
        ? "trip"
        : /^\/trips\/?$/.test(location.pathname) ? "trips" : "dashboard";
const page = () => tourDemo?.page || realPage();
const tour = createSiteTour({
  getUser: () => store?.user,
  getScope: () => "site",
  canOpen: () => Boolean(store?.user) && !document.hidden &&
    !document.querySelector("dialog[open], .loading-line") &&
    !document.querySelector("#profile-dropdown:not([hidden])") &&
    !["/auth/callback", "/join"].includes(location.pathname) &&
    !new URLSearchParams(location.search).has("action"),
  getPlan: async ({ topic } = {}) => {
    const { createTourDemo } = await import("./tour-demo.js");
    const demo = createTourDemo();
    const all = [...siteTourSteps({ signedIn: true, online: true, hasTrip: true }), ...tripTourSteps({ online: true })];
    return { demo, steps: topic ? all.filter((step) => step.topic === topic) : all.filter((step) => !step.manualOnly), rememberScopes: ["site"] };
  },
  prepare: (step, plan) => {
    if (!tourDemo) {
      tourDemo = { ...plan.demo, page: "trips", scroll: { x: scrollX, y: scrollY }, savedState: { ...state } };
      state.collapsed = new Set();
      state.expandedDays = new Set();
      state.stories = { scope: "trip", daily: "daily", comparison: "total", history: null };
    }
    tourDemo.page = { home: "dashboard", trips: "trips", uploads: "uploads" }[step.view] || "trip";
    state.tab = tourDemo.page === "trip" ? step.view : "itinerary";
    state.filter = "all";
    state.category = "all";
    state.documentKind = "all";
    state.expenseTab = step.expenseTab || "overview";
    render();
  },
  onEnd: () => {
    if (!tourDemo) return;
    const { savedState, scroll } = tourDemo;
    tourDemo = null;
    Object.assign(state, savedState);
    render();
    window.scrollTo({ left: scroll.x, top: scroll.y, behavior: "instant" });
  },
  onGuide: (topic) => navigate(`/how-to-use${topic ? `#help-${topic}` : ""}`),
  onError: (message) => toast(message, true),
});
function revealGuideChapter(hash = location.hash) {
  if (page() !== "help" || !/^#help-[a-z]+$/.test(hash)) return false;
  const chapter = document.getElementById(hash.slice(1));
  if (!chapter) return false;
  chapter.querySelector("details").open = true;
  chapter.scrollIntoView({ block: "start", behavior: "instant" });
  return true;
}
export function toast(message, isError = false, undo = null) {
  const notice = isError ? friendlyMessage(message) : message;
  const connectionError = isError && (isNetworkError(message) || /^Reconnect\b/i.test(notice));
  if (connectionError && (!navigator.onLine || document.getElementById("offline-status")?.hidden === false)) return;
  const el = document.createElement("div");
  el.className = `toast ${isError ? "error" : ""}`;
  if (connectionError) el.dataset.connectionError = "";
  const text = document.createElement("span");
  text.textContent = notice;
  el.append(text);
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = undo ? "Undo" : "Dismiss";
  close.onclick = async () => {
    el.remove();
    if (undo)
      try {
        await undo();
      } catch (error) {
        toast(error, true);
      }
  };
  el.append(close);
  const host = document.getElementById("toasts");
  while (host.children.length >= 3) host.firstElementChild.remove();
  host.append(el);
  setTimeout(() => el.remove(), isError ? 14000 : 6000);
}
async function navigate(path, { fromTour = false, replace = false } = {}) {
  if (!fromTour) tour.close("skipped", false);
  if (modal.open) modal.close();
  const tripReturn = page() === "dashboard" ? "/" : page() === "trips" ? "/trips" : history.state?.tripReturn === "/" ? "/" : "/trips";
  if (fromTour && replace) history.replaceState({ tripReturn }, "", path);
  else history.pushState({ tripReturn }, "", path);
  await route();
  if (fromTour) return;
  document.getElementById("main")?.focus({ preventScroll: true });
  if (!revealGuideChapter()) window.scrollTo({ top: 0, behavior: "instant" });
}
function render() {
  clearSharePenny();
  const viewUser = tourDemo?.user || store.user;
  const main = tourDemo
    ? renderTourDemo()
    : page() === "help"
    ? howToUsePage() + footer()
    : !store.user
    ? signedOut()
    : page() === "notifications"
      ? notificationsPage() + footer()
    : page() === "trip" && snapshot
      ? workspace(
          snapshot,
          { ...state, authenticated: !store.guest, local: store.local, driveError: store.driveError, demo: store.demo, tripReturn: history.state?.tripReturn === "/" ? "/" : "/trips" },
          store.user,
        )
      : page() === "uploads" && store.local
        ? `<main class="container uploads-page" id="main" tabindex="-1">${accountRequired("documents", !store.guest)}</main>${footer()}`
      : page() === "uploads"
        ? `<main class="container uploads-page" id="main" tabindex="-1">${documentsView({ documents: uploads, _offline: !navigator.onLine }, store.user, true, navigator.onLine ? store.driveError : "", store.demo, state.documentKind)}</main>${footer()}`
        : page() === "trip" && previewTrip
          ? workspaceLoading(previewTrip, { tripReturn: history.state?.tripReturn === "/" ? "/" : "/trips" })
        : page() === "trips"
          ? tripsPage(trips, state.filter, requests, new Date(), !store.local && (!navigator.onLine || store.offlineHome))
        : dashboard(
            trips,
            state.filter,
            requests,
            featuredTrips,
            new Date(),
            !store.local && (!navigator.onLine || store.offlineHome),
          );
  // Keep the Leaflet element and its tile cache through view updates.
  map.detach();
  const isHome = page() !== "help" && (!viewUser || page() === "dashboard");
  if (isHome) ensureHomeImage();
  app.classList.toggle("home-page", isHome);
  app.classList.toggle("journal-page", page() === "help" || Boolean(viewUser && ["uploads", "trips", "notifications"].includes(page())));
  app.classList.toggle(
    "trip-page",
    Boolean(viewUser && page() === "trip" && (tourDemo || snapshot || previewTrip)),
  );
  app.innerHTML =
    header(
      tourDemo ? viewUser : store.guest ? null : store.authUser || viewUser,
      store.demo && !tourDemo,
      page(),
      !navigator.onLine ||
        Boolean(snapshot?._offline && page() === "trip") ||
        Boolean(store.offlineHome && ["dashboard", "trips"].includes(page())),
    ) + (tourDemo ? '<div class="tour-demo-banner" role="status"><strong>Demo tour</strong><span>This trip is temporary. Nothing is saved to your account.</span></div>' : page() === "trip" && snapshot && store.local ? browserPlanNotice({guest:store.guest,error:store.localSyncError,storageError:store.storageError}) : "") + main;
  usage.page(page(),state.tab,Boolean(snapshot?.trip.maps_enabled),Boolean(tourDemo||store.demo));
  homeAtmosphere.hidden = !isHome;
  app.prepend(homeAtmosphere);
  resolveFirstScreen?.();
  resolveFirstScreen = null;
  observeTripHeader();
  if(!tourDemo)activityNotifications.mount();
  pwa.mount({preview:Boolean(tourDemo||store.demo)});
  applyTripRoleControls(app, snapshot, viewUser);
  mountTripScenery(app, snapshot);
  mountCollectionTools(app);
  mountItineraryFlow(app, state);
  if(!tourDemo)sharePennyWorkspace.fillTotals(app);
  if(!tourDemo && page() === "trip" && snapshot && state.tab === "expenses") clearSharePenny=sharePennyWorkspace.mount(app.querySelector("[data-sharepenny-expenses],[data-sharepenny-setup]"),snapshot)||(()=>{});
  if (!tourDemo && page() === "trip" && state.tab === "checklist") {
    mountChecklist(app, {
      add: title => mutate(() => store.saveChecklist(snapshot.trip.id, { title, timezone: snapshot.trip.timezone })),
      move: (id,before) => mutate(() => store.reorderChecklist(snapshot.trip.id, checklistMove(snapshot.checklist,id,before))),
      onError: error => toast(friendlyMessage(error), true),
    });
    const status = app.querySelector(".checklist-reminder-status"), button = app.querySelector('[data-action="checklist-notifications"]');
    checklistNotificationState(store,snapshot.trip.id).then(value => {
      if (!status?.isConnected || button.disabled) return;
      status.textContent=value.message; button.dataset.enabled=String(value.enabled);
      button.innerHTML=`${value.enabled ? "Turn off" : "Enable"} reminders`;
    }).catch(() => { if(status?.isConnected && !button.disabled) status.textContent="Reminder settings couldn’t load. Try again when connected."; });
  }
  if (!tourDemo && page() === "trip" && snapshot && state.tab === "itinerary")
    animateItineraryChanges(app, `${store.user?.id}:${snapshot.trip.id}`);
  if (tourDemo) {
    for (const host of app.querySelectorAll("[data-document-preview]"))
      host.innerHTML = tourDemo.previews[host.dataset.documentPreview] || "";
  }
  if (!tourDemo) hydrateBanners();
  if (!tourDemo) hydrateParticipantPhotos(app, store);
  if (!tourDemo) hydrateDocumentPreviews(
    store,
    page() === "uploads" ? uploads : snapshot?.documents || [],
  );
  if (!tourDemo && page() === "trip" && state.tab === "expenses" && state.expenseTab === "stories" && snapshot?.trip.expense_provider !== "sharepenny")
    ensureSpendingHistory();
  const host = document.getElementById("map-host");
  if (!tourDemo && host && snapshot) {
    const places = mapPlaces(snapshot, state.mapDay);
    const routes = mapDayRoutes(snapshot, state.mapDay);
    const nav = document.getElementById("map-navigation");
    if (nav) nav.innerHTML = navigationLinks(routes);
    map
      .mount(host, {
        tripId: snapshot.trip.id,
        places,
        routes,
        selected: state.selected,
        reserve: () => store.reserveMapSearch(snapshot.trip.id),
        onSelect: (id) => {
          state.selected = id;
          render();
          document.querySelector(".entry.selected, .day-stay.selected")?.scrollIntoView({
            block: "nearest",
            behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
              ? "instant"
              : "smooth",
          });
        },
        onPin: (coords) =>
          dialogs.place(null, { lat: coords.lat, lng: coords.lng }),
        onTileError: () => {
          document.getElementById("map-tile-status")?.removeAttribute("hidden");
        },
      })
      .catch((error) => {
        if (host.isConnected)
          host.innerHTML = `<p class="form-note">${e(friendlyMessage(error))} You can continue planning without the map.</p>`;
      });
  }
  const activePage = page();
  const viewKey = activePage === "trip"
    ? [
        state.tab,
        state.tab === "places" ? state.category : "",
        state.tab === "documents" ? state.documentKind : "",
        state.tab === "expenses" ? state.expenseTab : "",
      ].join("|")
    : activePage === "trips" ? state.filter
      : activePage === "uploads" ? state.documentKind : "";
  if (!tourDemo) animatePageChange(app, {
    pageKey: `${location.pathname}:${Boolean(store.user)}`,
    viewKey,
  });
}
function renderTourDemo() {
  const { snapshot: sample, user, page: view } = tourDemo;
  if (view === "trip")
    return workspace(sample, { ...state, demo: true, connection: "", tripReturn: "/trips" }, user);
  if (view === "trips") return tripsPage([sample.trip], "all", [], new Date(), false);
  if (view === "uploads")
    return `<main id="main" class="container uploads-page" tabindex="-1">${documentsView({ documents: sample.documents }, user, true, "", true)}</main>${footer()}`;
  return dashboard([sample.trip], "all", [], [{ trip: sample.trip, snapshot: sample }], new Date(), false);
}
async function ensureSpendingHistory(force = false) {
  const owner = store.user?.id, trip = currentTrip();
  if (!owner || !trip) return;
  const previous = state.stories.history;
  if (!force && previous?.owner === owner && previous.trip === trip) return;
  const request = { owner, trip, status: navigator.onLine && !snapshot?._offline ? "loading" : "offline", rows: [] };
  state.stories.history = request;
  if (request.status !== "offline") {
    try {
      request.rows = await loadSpendingHistory(store);
      request.status = "ready";
    } catch {
      request.status = "error";
    }
  }
  if (state.stories.history === request && store.user?.id === owner && currentTrip() === trip && state.tab === "expenses" && state.expenseTab === "stories") {
    const focused = document.activeElement?.dataset;
    render();
    if (focused?.action === "story-option")
      app.querySelector(`[data-action="story-option"][data-option="${focused.option}"][data-value="${focused.value}"]`)?.focus({ preventScroll: true });
  }
}
async function refresh({skipUnchanged=false}={}) {
  if (tourDemo) { render(); return; }
  if (["help","notifications"].includes(page())) { render(); return; }
  if (!store.user) {
    featuredTrips = [];
    featuredOwner = null;
    render();
    return;
  }
  const id = currentTrip();
  if (id) {
    let next;
    try {next=await store.snapshot(id,{cacheItinerary:true});}
    catch(error){
      if(error.kind==="permission") {
        if (currentTrip() !== id) return;
        snapshot=null;
        if (isMemberTripShareLink(location, id)) {await navigate("/trips?action=join");return;}
        await navigate("/trips");toast("Your access to this trip has changed. Ask an admin if you need to rejoin.",true);return;
      }
      throw error;
    }
    if (currentTrip() !== id) return;
    if(skipUnchanged && snapshot && JSON.stringify(snapshot)===JSON.stringify(next))return;
    snapshot = next;
    previewTrip = null;
    if (snapshot._offline) {
      if (!["itinerary", "places", "documents", "expenses"].includes(state.tab))
        state.tab = "itinerary";
      state.connection =
        "Offline · Saved itinerary, places and documents. Expense changes sync when connected.";
    }
    render();
  } else if (page() === "uploads") {
    if (store.local) { uploads = []; render(); return; }
    if (!navigator.onLine) {
      uploads = await store.offlineDocuments?.() || [];
      render();
      return;
    }
    uploads = await store.myUploads();
    render();
  } else {
    const request = ++homeRefreshGeneration,
      owner = store.user.id, libraryPage = page();
    const current = () => request === homeRefreshGeneration && page() === libraryPage && store.user?.id === owner;
    let metadataReady = false, featuredLoading = null;
    // Invitations are useful secondary information, never a gate on seeing trips.
    void store.pendingRequests().then(rows => {
      if (!current()) return;
      requests = rows;
      if (metadataReady) render();
    }).catch(() => {});
    const showTrips = rows => {
      if (!current()) return;
      trips = rows;
      metadataReady = true;
      if (libraryPage === "trips") { render(); return; }
      const previous = featuredOwner === owner ? new Map(featuredTrips.map(row => [row.trip.id, row])) : new Map();
      featuredOwner = owner;
      const chosen = homeTrip(trips), old = chosen && previous.get(chosen.id);
      featuredTrips = chosen ? [{ trip: chosen, snapshot: old?.snapshot || null, loading: !old?.snapshot }] : [];
      render();
      if (!chosen || featuredLoading === chosen.id) return;
      featuredLoading = chosen.id;
      // Day details and bookings arrive independently of the trip card.
      void store.snapshot(chosen.id).then(plan => {
        if (!current() || featuredTrips[0]?.trip.id !== chosen.id) return;
        featuredTrips[0] = { ...featuredTrips[0], snapshot: plan, loading: false };
        render();
      }).catch(() => {
        if (!current() || featuredTrips[0]?.trip.id !== chosen.id) return;
        featuredTrips[0] = { ...featuredTrips[0], loading: false, unavailable: true };
        render();
      });
    };
    showTrips(await store.listTrips({ onPreview: showTrips }));
  }
}
function redirectLegacyJoin() {
  if (location.pathname === "/join") {
    const query = new URLSearchParams({ action: "join" });
    const code = new URLSearchParams(location.search).get("code");
    if (code) query.set("code", code);
    history.replaceState({}, "", `/trips?${query}`);
  }
}
async function route() {
  redirectLegacyJoin();
  const savedTrip = store.syncedTrip?.(currentTrip());
  if (savedTrip) history.replaceState(history.state, "", `/trips/${savedTrip}`);
  if (tourDemo) {
    tour.maybeStart();
    if (tourDemo) { render(); return; }
  }
  const generation = ++routeGeneration,
    id = currentTrip();
  if (subscribedTrip !== id) {
    unsubscribe();
    subscribedTrip = null;
    map.destroy();
    snapshot = null;
    previewTrip = null;
    state.tab = ["itinerary","places","checklist","documents","expenses","people"].includes(new URLSearchParams(location.search).get("tab")) ? new URLSearchParams(location.search).get("tab") : "itinerary";
    state.expenseTab = "overview";
    state.stories = { scope: "trip", daily: "daily", comparison: "total", history: null };
    state.documentKind = "all";
    state.mapDay = "all";
    state.selected = null;
    state.collapsed.clear();
    state.expandedDays.clear();
  }
  if (location.pathname === "/auth/callback") {
    const target = sessionStorage.getItem("elsewhere-return") || "/";
    sessionStorage.removeItem("elsewhere-return");
    if (/^\/beta(?:\/|[?#]|$)/.test(target) || target.split(/[?#]/)[0] === "/connections" || /^\/ai\/(?:connections|consent|review|upload)(?:\.html)?(?:[?#]|$)/.test(target) || /^\/itinerary(?:\.html)?#[a-f0-9]{64}$/.test(target) || /^\/s\/[a-z0-9][a-z0-9-]{0,17}-[A-Za-z0-9_-]{16}$/.test(target)) { location.replace(target); return; }
    history.replaceState({}, "", target);
    redirectLegacyJoin();
    const savedTrip = store.syncedTrip?.(currentTrip());
    if (savedTrip) history.replaceState(history.state, "", `/trips/${savedTrip}`);
    // Refresh getSession only after the SDK has exchanged the PKCE code.
  }
  try {
    const pushNotice = page() === "trips" && new URLSearchParams(location.search).get("push");
    if (pushNotice && store.user && !store.local) {
      const owner = store.user.id;
      const destination = await pushActivityDestination(store, pushNotice);
      if (generation !== routeGeneration || store.user?.id !== owner) return;
      history.replaceState(history.state, "", destination);
      return route();
    }
    if (store.guest && currentTrip() && !store.localPlans.snapshots.has(currentTrip())) {
      app.className = "journal-page";
      app.innerHTML = header(null, false, "trip") + `<main class="container" id="main" tabindex="-1">${accountRequired("this saved trip")}</main>` + footer();
      return;
    }
    if (["help","notifications"].includes(page())) {
      render();
      revealGuideChapter();
      tour.maybeStart();
      return;
    }
    if (!store.user) {
      render();
      const query = new URLSearchParams(location.search);
      if (page() === "trips" && query.get("action") === "join") dialogs.join(query.get("code") || "");
      tour.maybeStart();
      return;
    }
    const loading = document.createElement("div");
    loading.className = "loading-line";
    loading.setAttribute("role", "progressbar");
    loading.setAttribute("aria-label", "Loading workspace");
    app.prepend(loading);
    if (id && !snapshot && !store.local && navigator.onLine) {
      const previewOwner = store.user.id;
      const showPreview = trip => {
        if (generation !== routeGeneration || currentTrip() !== id || store.user?.id !== previewOwner || snapshot) return;
        previewTrip = trip;
        render();
      };
      const known = trips.find(trip => trip.id === id);
      if (known) showPreview(known);
      else void store.tripSummary?.(id).then(showPreview).catch(() => {});
    }
    await refresh();
    if (generation !== routeGeneration) return;
    if (
      currentTrip() &&
      !store.local &&
      !subscribedTrip &&
      navigator.onLine &&
      !snapshot?._offline
    ) {
      subscribedTrip = currentTrip();
      state.connection = store.demo ? "Sample trip" : "Connecting…";
      unsubscribe = store.subscribe(
        subscribedTrip,
        async () => {
          try {
            if(mutationDepth)return;
            await refresh({skipUnchanged:true});
          } catch (error) {
            toast(error, true);
          }
        },
        (status) => {
          state.connection =
            snapshot?._offline || !navigator.onLine
              ? "Offline · Saved itinerary, places and documents. Expense changes sync when connected."
              : status === "SUBSCRIBED"
                ? "Connected"
                : status === "CHANNEL_ERROR" || status === "TIMED_OUT"
                  ? "Live updates unavailable · refresh to sync"
                  : "Connecting…";
          const el = document.getElementById("connection-status");
          if (el) {
            el.textContent = state.connection;
            el.hidden = !/unavailable|offline/i.test(state.connection || "");
          }
        },
      );
      const el = document.getElementById("connection-status");
      if (el) {
        el.textContent = state.connection;
        el.hidden = !/unavailable|offline/i.test(state.connection || "");
      }
    }
    if (page() === "trips") {
      const url = new URL(location.href), action = url.searchParams.get("action");
      if (["create", "join"].includes(action)) {
        const code = url.searchParams.get("code") || "";
        url.searchParams.delete("action");
        url.searchParams.delete("code");
        history.replaceState({}, "", url.pathname + url.search);
        const planWithAi = url.searchParams.get("method") === "ai";
        url.searchParams.delete("method");
        history.replaceState({}, "", url.pathname + url.search);
        if (action === "create") await dialogs.trip(null, { planWithAi });
        else await dialogs.join(code);
      }
    }
    if (currentTrip() && snapshot && new URLSearchParams(location.search).get("plan") === "prompt") {
      history.replaceState(history.state, "", location.pathname);
      await dialogs.quickPlan(true);
    }
    tour.maybeStart();
  } catch (error) {
    app.innerHTML =
      header(store.user, store.demo, page()) +
      `<main class="container" id="main" style="padding-top:50px">${empty("lock", "This page needs a little attention.", friendlyMessage(error), '<button class="btn" type="button" data-action="refresh">Try again</button> <a class="btn secondary" href="/trips" data-nav>Back to my trips</a>')}</main>`;
    resolveFirstScreen?.();
    resolveFirstScreen = null;
  } finally {
    document.querySelector(".loading-line")?.remove();
  }
}
let mutationDepth=0;
async function mutate(fn, source, allowOffline = false) {
  if (!navigator.onLine && !allowOffline && !store.local)
    throw new Error("You’re offline. Reconnect before changing the trip.");
  if (source?.disabled) return;
  source?.setAttribute("disabled", "");
  mutationDepth++;
  try {
    await fn();
    await refresh();
  } finally {
    mutationDepth--;
    if (source?.isConnected) source.removeAttribute("disabled");
  }
}
async function saveTripSetting(values) {
  const t = snapshot.trip;
  await store.saveTrip(t.id, { ...t, ...values }, t.version);
}
function docById(id) {
  return (page() === "uploads" ? uploads : page() === "dashboard" ? featuredTrips.flatMap(row => row.snapshot?.documents || []) : snapshot?.documents || []).find(
    (d) => d.id === id,
  );
}

function closeProfileMenu(restoreFocus = false) {
  const panel = document.getElementById("profile-dropdown"),
    trigger = document.querySelector("[data-action=profile-menu]");
  if (panel) panel.hidden = true;
  trigger?.setAttribute("aria-expanded", "false");
  if (restoreFocus) trigger?.focus();
}
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    const stopOptions = event.target.closest(".entry-actions[open]");
    if (stopOptions) {
      stopOptions.open = false;
      stopOptions.querySelector("summary")?.focus();
      event.preventDefault();
    }
    document.querySelectorAll(".plan-action").forEach((action) => {
      action.dataset.tooltipDismissed = "true";
    });
  }
  const menu = event.target.closest(".profile-menu");
  if (!menu) return;
  const panel = menu.querySelector(".profile-dropdown"),
    trigger = menu.querySelector(".profile-trigger"),
    items = [...panel.querySelectorAll("[role=menuitem]")].filter(item=>!item.hidden&&!item.disabled);
  if (event.key === "Escape" && !panel.hidden) {
    event.preventDefault();
    closeProfileMenu(true);
  } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
    event.preventDefault();
    panel.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    const index = items.indexOf(document.activeElement);
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? items.length - 1
          : index < 0
            ? event.key === "ArrowDown"
              ? 0
              : items.length - 1
            : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) %
              items.length;
    items[next]?.focus();
  }
});
const planTooltipTimers = new WeakMap();
const dismissPlanTooltip = (action) => { action.dataset.tooltipDismissed = "true"; clearTimeout(planTooltipTimers.get(action)); };
document.addEventListener("pointerdown", (event) => {
  const action = event.target.closest(".plan-action");
  if (action) dismissPlanTooltip(action);
});
for (const eventName of ["pointerover", "focusin"]) {
  document.addEventListener(eventName, (event) => {
    const action = event.target.closest(".plan-action");
    if (action && event.pointerType !== "touch" && !action.contains(event.relatedTarget)) {
      delete action.dataset.tooltipDismissed;
      clearTimeout(planTooltipTimers.get(action));
      planTooltipTimers.set(action, setTimeout(() => dismissPlanTooltip(action), 3000));
    }
  });
}
document.addEventListener("focusin", (event) => {
  if (!event.target.closest(".profile-menu")) closeProfileMenu();
});
document.addEventListener("click", async (event) => {
  if (tourDemo && event.target.closest("#app")) {
    event.preventDefault();
    return;
  }
  document.querySelectorAll(".entry-actions[open]").forEach((options) => {
    if (!options.contains(event.target)) options.open = false;
  });
  const planAction = event.target.closest(".plan-action");
  if (planAction) dismissPlanTooltip(planAction);
  if (!event.target.closest(".profile-menu")) closeProfileMenu();
  const guideLink = event.target.closest('a[href^="#help-"]');
  if (guideLink && page() === "help" && !event.metaKey && !event.ctrlKey && !event.shiftKey && event.button === 0) {
    event.preventDefault();
    history.replaceState(history.state, "", guideLink.getAttribute("href"));
    revealGuideChapter();
    document.querySelector(`${location.hash} summary`)?.focus({ preventScroll: true });
    return;
  }
  const nav = event.target.closest("a[data-nav]");
  if (
    nav &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    event.button === 0
  ) {
    event.preventDefault();
    const url = new URL(nav.href);
    await navigate(url.pathname + url.search + url.hash);
    return;
  }
  const source = event.target.closest("[data-action]");
  if (!source) return;
  const { action, id } = source.dataset;
  const stopOptions = source.closest(".entry-actions");
  if (stopOptions) stopOptions.open = false;
  try {
    if (action === "close-modal") {
      modal.close();
      return;
    }
    if (!store) return;
    if (action === "home-ai-plan") {
      await dialogs.planWithAi({ newTrip: true });
      return;
    }
    if (action === "retry-local-sync") {
      await store.syncLocalPlans();
      if (store.localSyncError) throw new Error(store.localSyncError);
      const saved = store.syncedTrip(currentTrip());
      await navigate(saved ? `/trips/${saved}` : "/trips");
      toast("Your browser plans are saved to your account.");
      return;
    }
    if (snapshot && ADMIN_ACTIONS.has(action) && !(action === "delete-checklist" && ownsPrivateChecklistItem(snapshot,store.user,id))) requireTripAdmin(snapshot,store.user);
    if (["remove-member","change-member-role"].includes(action)) {
      const person=snapshot.participants.find(p=>p.user_id===source.dataset.id && p.active);
      if(!person)throw new Error("This person is no longer in the trip. Refresh and try again.");
      if(action==="remove-member")dialogs.confirm(`Remove ${e(person.display_name)}?`,"They will lose access to this trip. Their expenses and payments stay in the history. Their own files remain in My uploads and SharePenny membership is unchanged. They can rejoin as a user with a code generated after removal, or with an admin’s approval.",async()=>{await store.removeMember(snapshot.trip.id,person);toast("Participant removed.");},"Remove participant");
      else dialogs.confirm(source.dataset.role==="admin"?"Make this person an admin?":"Change this admin to a user?",`${e(person.display_name)} will ${source.dataset.role==="admin"?"be able to delete trip content, manage invitations and remove participants":"be able to add and edit, but cannot delete content or manage access"}.`,()=>store.setMemberRole(snapshot.trip.id,person,source.dataset.role),"Change role");
      return;
    }
    if(action==="remove-trip-document") {
      const doc=snapshot.documents.find(d=>d.id===source.dataset.id);
      if(!doc)throw new Error("This document is no longer available.");
      dialogs.confirm("Remove this document from the trip?","The file stays in its uploader’s Google Drive and My uploads. It will no longer appear in the trip or its bookings.",()=>store.removeTripDocument(snapshot.trip.id,doc),"Remove from trip");return;
    }
    if (store.local && ["upload", "open-document", "edit-document", "delete-document", "add-expense", "edit-expense", "settle", "invite", "share-itinerary", "copy-invite", "rotate-code", "review-join", "review-guest", "view-profile", "reconnect-drive", "leave-trip"].includes(action)) {
      dialogs.present({title:"Sign in to continue",body:accountRequired("this account feature", !store.guest)});
      return;
    }
    if (action === "start-tour") {
      closeProfileMenu();
      await tour.open({ topic: source.dataset.topic, scope: currentTrip() ? "trip" : "site" });
      return;
    }
    if (action === "how-to-use") {
      closeProfileMenu();
      await navigate("/how-to-use");
      return;
    }
    if (action === "profile-menu") {
      const panel = document.getElementById("profile-dropdown"),
        open = panel.hidden;
      panel.hidden = !open;
      source.setAttribute("aria-expanded", String(open));
      return;
    }
    if (action === "view-profile") {
      closeProfileMenu();
      await dialogs.profile();
      return;
    }
    if (action === "toggle-theme") {
      window.toggleElsewhereTheme();
      source.innerHTML =
        document.documentElement.dataset.theme === "light"
          ? '<span aria-hidden="true">☾</span>'
          : '<span aria-hidden="true">☀</span>';
      return;
    }
    if (action === "sign-in" || action === "reconnect-drive") {
      if (!navigator.onLine) throw new Error("Reconnect to sign in. You can keep editing your browser plan offline.");
      sessionStorage.setItem(
        "elsewhere-return",
        location.pathname + location.search,
      );
      await store.signIn(action === "reconnect-drive");
      return;
    }
    if (action === "sign-out") {
      sharePennyWorkspace.clear();
      closeProfileMenu();
      activityNotifications.clear();
      await forgetChecklistDevice(store).catch(() => {});
      await store.signOut();
      clearBannerUrls();
      clearDocumentPreviews();
      clearParticipantPhotos();
      await navigate("/");
      return;
    }
    if (action === "join") {
      if (page() !== "trips") await navigate("/trips?action=join");
      else await dialogs.join();
      return;
    }
    if (action === "refresh") {
      await route();
      return;
    }
    if (action === "new-trip") {
      if (!store.user) {
        sessionStorage.setItem("elsewhere-return", "/trips?action=create");
        await store.signIn();
        return;
      }
      await dialogs.trip();
      return;
    }
    if (action === "filter-trips") {
      state.filter = source.dataset.filter;
      render();
      return;
    }
    if (action === "delete-trip") {
      const trip = snapshot?.trip.id === id
        ? snapshot.trip
        : trips.find((trip) => trip.id === id);
      if (!trip) throw new Error("This trip is no longer available. Refresh your trips.");
      dialogs.confirm(
        `Delete “${e(trip.name)}”?`,
        "This removes the trip, its plans and expenses for everyone and stops invitations. You cannot restore it from the app. Uploaded files stay in their owners’ Drive and My uploads.",
        async () => {
          await store.deleteTrip(trip.id, trip.version, trip.content_version || 0);
          toast("Trip deleted.");
          return { navigate: "/trips" };
        },
        "Delete trip",
      );
      return;
    }
    if (action === "archive-trip") {
      const t = trips.find((t) => t.id === id);
      if (!t.archived) {
        dialogs.confirm(
          "Archive this trip?",
          "The trip moves to Archived and stops accepting new joins. You can restore it later.",
          () => store.saveTrip(t.id, { ...t, archived: true }, t.version),
          "Archive trip",
        );
      } else
        await mutate(
          () => store.saveTrip(t.id, { ...t, archived: false }, t.version),
          source,
        );
      return;
    }
    if (action === "document-filter") {
      state.documentKind = source.dataset.kind;
      render();
      return;
    }
    if (action === "sync-queue") {
      await dialogs.syncQueue();
      return;
    }
    if (action === "open-document") {
      await dialogs.openDocument(docById(id), { readOnly: Boolean(snapshot?._offline || !navigator.onLine) });
      return;
    }
    if (action === "edit-document") {
      await dialogs.editDocument(docById(id));
      return;
    }
    if (action === "delete-document") {
      const d = docById(id);
      dialogs.confirm(
        "Delete your upload?",
        `“${d.filename}” will be permanently removed from file storage. This cannot be undone.`,
        async () => {
          await store.removeDocument(d);
          toast("Upload deleted.");
        },
        "Delete file",
      );
      return;
    }
    if (action === "finish-upload") {
      await mutate(() => store.finishUpload(id), source);
      toast("Upload completed.");
      return;
    }
    if (action === "upload") {
      await dialogs.upload({ chooseTrip: page() === "uploads" });
      return;
    }
    if (!snapshot) return;
    if (action === "tab" || action === "view-expenses") {
      const tab = source.dataset.tab || "expenses";
      if (snapshot._offline && !["itinerary", "places", "documents", "expenses"].includes(tab)) return;
      state.tab = tab;
      render();
      return;
    }
    if (action === "edit-trip") {
      dialogs.trip(snapshot.trip);
      return;
    }
    if (action === "view-entry-notes" || action === "view-place-notes") {
      const entry = action === "view-entry-notes" ? snapshot.entries.find((item) => item.id === id && !item.deleted) : null;
      const place = snapshot.places.find((item) => item.id === (entry?.place_id || (action === "view-place-notes" ? id : null)));
      if (!place || (action === "view-entry-notes" && !entry)) return;
      await dialogs.present({
        title: e(place.title),
        body: `<div class="itinerary-notes-dialog">${place.notes ? `<h3>Place notes</h3><p>${e(place.notes)}</p>` : ""}${entry?.notes ? `<h3>Visit notes</h3><p>${e(entry.notes)}</p>` : ""}</div>`,
      });
      return;
    }
    if (action === "add-place") {
      dialogs.place(null, {
        category: state.category === "all" ? "attractions" : state.category,
      });
      return;
    }
    if (action === "edit-place") {
      dialogs.place(snapshot.places.find((p) => p.id === id));
      return;
    }
    if (action === "delete-place") {
      const place = snapshot.places.find((p) => p.id === id && !p.deleted);
      if (!place) return;
      dialogs.confirm(
        "Delete this saved place?",
        `“${place.title}” will be removed from saved places and hidden from the itinerary. Booking files stay in your trip.`,
        async () => {
          await store.setDeleted(snapshot.trip.id, "places", place, true);
          toast("Saved place deleted.");
        },
        "Delete saved place",
      );
      return;
    }
    if (action === "reset-trip") {
      await dialogs.resetTrip(source.dataset.scope);
      return;
    }
    if (action === "delete-entry") {
      const entry = snapshot.entries.find((row) => row.id === id && !row.deleted);
      if (!entry) return;
      const place = snapshot.places.find((row) => row.id === entry.place_id);
      const connected = (snapshot.transports || []).some((leg) => !leg.deleted && [leg.from_entry_id, leg.to_entry_id].includes(entry.id));
      dialogs.confirm("Remove this visit?", `Remove “${place?.title || "this place"}” from ${entry.date ? dateLabel(entry.date) : "Ideas"}. The place stays saved in this trip; other visits and files stay available.${connected ? " Transport connections to this visit will also be removed." : ""}`, async () => {
        await store.setDeleted(snapshot.trip.id, "entries", entry, true);
        toast("Visit removed. The place is still saved in this trip.");
      }, "Remove visit");
      return;
    }
    if (action === "edit-entry") {
      dialogs.activity(snapshot.entries.find((e) => e.id === id));
      return;
    }
    if (action === "add-entry") {
      dialogs.activity(null, { date: source.dataset.date });
      return;
    }
    if (action === "add-stay") {
      dialogs.activity(null, { date: source.dataset.date || "", category: "stays" });
      return;
    }
    if (action === "add-transport") {
      dialogs.transport(null, { date: source.dataset.date, from_entry_id: source.dataset.from, to_entry_id: source.dataset.to });
      return;
    }
    if (action === "edit-transport") {
      dialogs.transport(snapshot.transports?.find((leg) => leg.id === id));
      return;
    }
    if (action === "schedule-place") {
      dialogs.activity(null, { place_id: id });
      return;
    }
    if (action === "jump-day") {
      focusItineraryDay(source.dataset.day);
      return;
    }
    if (action === "toggle-transport-details") {
      toggleTransportDetails(app, state);
      return;
    }
    if (action === "expand-days" || action === "collapse-days") {
      const expanded = action === "expand-days";
      for (const section of app.querySelectorAll(".journal-day-list > .day")) {
        const key = section.dataset.day;
        if (expanded) { state.collapsed.delete(key); state.expandedDays.add(key); }
        else { state.collapsed.add(key); state.expandedDays.delete(key); }
        section.classList.toggle("collapsed", !expanded);
        section.querySelector(".day-toggle").setAttribute("aria-expanded", String(expanded));
        section.querySelector(".day-body").inert = !expanded;
      }
      return;
    }
    if (action === "collapse-day") {
      const day = source.dataset.day;
      const section = source.closest(".day");
      const collapse = !section.classList.contains("collapsed");
      if (collapse) {
        state.collapsed.add(day);
        state.expandedDays.delete(day);
      } else {
        state.collapsed.delete(day);
        state.expandedDays.add(day);
      }
      section.classList.toggle("collapsed", collapse);
      source.setAttribute("aria-expanded", !collapse);
      section.querySelector(".day-body").inert = collapse;
      return;
    }
    if (["add-checklist","edit-checklist","toggle-checklist","delete-checklist","move-checklist","checklist-notifications"].includes(action)) {
      const item = (snapshot.checklist || []).find(row => row.id === id && !row.deleted);
      if (action === "add-checklist") { await dialogs.checklist(); return; }
      if (action === "checklist-notifications") {
        source.disabled=true;
        try {
          const status=await setChecklistNotifications(store,snapshot.trip.id,source.dataset.enabled !== "true");
          if(source.isConnected) { source.dataset.enabled=String(status.enabled); source.textContent=status.enabled ? "Turn off reminders" : "Enable reminders"; app.querySelector(".checklist-reminder-status").textContent=status.message; }
        } finally { if(source.isConnected) source.disabled=false; }
        return;
      }
      if (!item) throw new Error("This checklist item is no longer available. Refresh and try again.");
      if (action === "edit-checklist") await dialogs.checklist(item);
      if (action === "toggle-checklist") await mutate(() => store.saveChecklist(snapshot.trip.id,{...item,completed:!item.completed},item),source);
      if (action === "delete-checklist") await dialogs.confirm("Remove this checklist item?",`“${e(item.title)}” will be removed and its reminder cancelled.`,() => store.saveChecklist(snapshot.trip.id,{...item,deleted:true},item),"Remove item");
      if (action === "move-checklist") {
        const rows=orderedChecklist(snapshot.checklist), index=rows.findIndex(row=>row.id===id), next=index+Number(source.dataset.direction);
        if(next>=0 && next<rows.length) { rows.splice(index,1); rows.splice(next,0,item); await mutate(()=>store.reorderChecklist(snapshot.trip.id,rows),source); }
      }
      return;
    }
    if (action === "edit-day") {
      dialogs.day(source.dataset.date);
      return;
    }
    if (action === "visit") {
      const entry = snapshot.entries.find((e) => e.id === id);
      await mutate(
        () =>
          store.saveEntry(
            snapshot.trip.id,
            { ...entry, visited: !entry.visited },
            entry,
          ),
        source,
      );
      return;
    }
    if (action === "move-entry") {
      const item = snapshot.entries.find((e) => e.id === id);
      const rows = snapshot.entries
        .filter((e) => !e.deleted && e.date === item.date)
        .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
      const stops = rows.filter((entry) => !["stays", "transport"].includes(snapshot.places.find((place) => place.id === entry.place_id)?.category));
      const index = stops.findIndex((entry) => entry.id === id),
        target = index + Number(source.dataset.direction);
      if (index >= 0 && target >= 0 && target < stops.length) {
        const fromIndex = rows.findIndex((entry) => entry.id === stops[index].id),
          toIndex = rows.findIndex((entry) => entry.id === stops[target].id);
        [rows[fromIndex], rows[toIndex]] = [rows[toIndex], rows[fromIndex]];
        await mutate(() => store.reorder(snapshot.trip.id, rows), source);
      }
      return;
    }
    if (action === "move-entry-day") {
      dialogs.moveEntry(snapshot.entries.find((entry) => entry.id === id));
      return;
    }
    if (action === "move-entry-ideas") {
      const entry = snapshot.entries.find(row => row.id === id && !row.deleted);
      if (!entry?.date) return;
      const move = planEntryMove(snapshot, entry.id, null);
      if (move) await mutate(() => store.moveEntry(snapshot.trip.id, move), source);
      return;
    }
    if (action === "select-place") {
      state.selected = id;
      if (snapshot.trip.maps_enabled) {
        if (!mapPlaces(snapshot, state.mapDay).some((p) => p.id === id))
          state.mapDay = "all";
        render();
      } else dialogs.place(snapshot.places.find((p) => p.id === id));
      return;
    }
    if (action === "locate-place") {
      if (!snapshot.trip.maps_enabled)
        await mutate(() => saveTripSetting({ maps_enabled: true }));
      const place = snapshot.places.find((p) => p.id === id);
      if (place.lat == null) dialogs.place(place, { find: true });
      else {
        state.selected = id;
        state.mapDay = "all";
        render();
        document
          .getElementById("trip-map")
          ?.scrollIntoView({ block: "center", behavior: "smooth" });
      }
      return;
    }
    if (action === "map-search") {
      if (!snapshot.trip.maps_enabled)
        await mutate(() => saveTripSetting({ maps_enabled: true }));
      dialogs.place(null, { find: true });
      return;
    }
    if (action === "map-overview") {
      state.selected = null;
      map.overview();
      render();
      return;
    }
    if (action === "toggle-map") {
      await mutate(
        () => saveTripSetting({ maps_enabled: !snapshot.trip.maps_enabled }),
        source,
      );
      return;
    }
    if (action === "category") {
      state.category = source.dataset.category;
      render();
      return;
    }
    if (action === "dismiss-trip-ai") {
      if (snapshot) {
        state.dismissedAiPromos.add(snapshot.trip.id);
        dismissTripAiPromo(snapshot.trip.id, store.user?.id);
        source.closest(".ai-promo")?.remove();
        app.querySelector('.workspace-tabs [aria-current="page"]')?.focus({ preventScroll: true });
      }
      return;
    }
    if (action === "ai-plan") {
      await dialogs.planWithAi();
      return;
    }
    if (action === "quick-plan") {
      dialogs.quickPlan();
      return;
    }
    if (action === "add-expense") {
      dialogs.expense();
      return;
    }
    if (action === "edit-expense") {
      dialogs.expense(snapshot.expenses.find((e) => e.id === id));
      return;
    }
    if (action === "expense-tab") {
      state.expenseTab = source.dataset.view;
      if (state.expenseTab === "history" && navigator.onLine)
        snapshot.history = [
          ...snapshot.history.filter((h) => h.pending),
          ...(await store.financeHistory(snapshot.trip.id)),
        ];
      render();
      return;
    }
    if (action === "story-option") {
      const allowed = { scope: ["trip", "mine"], daily: ["daily", "cumulative"], comparison: ["total", "daily"] };
      const { option, value } = source.dataset;
      if (!allowed[option]?.includes(value)) return;
      state.stories[option] = value;
      render();
      app.querySelector(`[data-action="story-option"][data-option="${option}"][data-value="${value}"]`)?.focus({ preventScroll: true });
      return;
    }
    if (action === "story-retry") {
      state.stories.history = null;
      render();
      return;
    }
    if (action === "expense-history") {
      await dialogs.history(id || null);
      return;
    }
    if (action === "restore-expense") {
      const kind = source.dataset.kind,
        record = snapshot[kind].find((e) => e.id === id);
      await mutate(
        () => store.setDeleted(snapshot.trip.id, kind, record, false),
        source,
        true,
      );
      return;
    }
    if (action === "reverse-settlement") {
      const record = snapshot.settlements.find((s) => s.id === id);
      dialogs.confirm(
        "Reverse this recorded settlement?",
        "Balances will be recalculated. This changes only the record; it does not reverse an actual payment.",
        async () =>
          store.setDeleted(snapshot.trip.id, "settlements", record, true),
        "Reverse record",
        true,
      );
      return;
    }
    if (action === "settle") {
      dialogs.settlement({
        from_id: source.dataset.from,
        to_id: source.dataset.to,
        amount_minor: Number(source.dataset.amount) || null,
      });
      return;
    }
    if (action === "import-source") {
      await dialogs.quickPlan(true, "", { platform: "social" });
      return;
    }
    if (action === "import") {
      dialogs.importFile();
      return;
    }
    if (action === "invite") {
      await dialogs.invite();
      return;
    }
    if (action === "share-itinerary") {
      const { openItinerarySharing } = await import("./itinerary-sharing.js");
      await openItinerarySharing({ store, snapshot, dialogs, toast });
      return;
    }
    if (action === "export-itinerary-pdf") {
      await exportTripPdf({ snapshot, store, dialogs });
      return;
    }
    if (action === "review-guest") {
      await mutate(() => store.rpc("review_guest", { p_trip: snapshot.trip.id, p_request: id, p_approve: source.dataset.approve === "true" }), source);
      return;
    }
    if (action === "copy-invite") {
      const invitation = tripInvitation(snapshot.trip, snapshot.invite.code);
      try {
        await navigator.clipboard.writeText(invitation.link);
        toast("Link copied. Ready to send.");
      } catch {
        dialogs.present({
          title: "Trip invitation link",
          body: `<textarea readonly rows="2" aria-label="Invitation link">${e(invitation.link)}</textarea>`,
          onMount: (form) => {
            form.querySelector("textarea").select();
          },
        });
      }
      return;
    }
    if (action === "rotate-code") {
      const trip = snapshot.trip.id,
        version = snapshot.invite.version;
      dialogs.confirm(
        "Create a fresh trip code?",
        "The previous code and link will stop accepting new joins. Existing participants and pending requests stay as they are.",
        async () => {
          await store.invitation(trip, true, null, version);
          toast("New code ready to share.");
        },
        "Rotate code",
      );
      return;
    }
    if (action === "review-join") {
      await mutate(
        () =>
          store.reviewJoin(
            snapshot.trip.id,
            id,
            source.dataset.approve === "true",
          ),
        source,
      );
      return;
    }
    if (action === "archive-current") {
      if (!snapshot.trip.archived) {
        dialogs.confirm(
          "Archive this trip?",
          "The trip moves to Archived and stops accepting new joins. You can restore it later.",
          () => saveTripSetting({ archived: true }),
          "Archive trip",
        );
      } else await mutate(() => saveTripSetting({ archived: false }), source);
      return;
    }
    if (action === "leave-trip") {
      const trip = snapshot.trip;
      dialogs.confirm(
        "Leave this journey?",
        "Settle your own outstanding balance first. Leaving this trip keeps your SharePenny membership and expense history unchanged. Your own files remain in My uploads.",
        async () => {
          await store.leaveTrip(trip.id);
          return { navigate: "/" };
        },
        "Leave trip",
      );
      return;
    }
  } catch (error) {
    toast(error, true);
  }
});
document.addEventListener("change", async (event) => {
  if (!snapshot) return;
  const target = event.target;
  try {
    if (target.id === "place-category") {
      state.category = target.value;
      render();
      document.getElementById("place-category")?.focus({ preventScroll: true });
      return;
    }
    if (target.id === "itinerary-jump") {
      if (target.value) focusItineraryDay(target.value);
      target.value = "";
      return;
    }
    if (target.id === "trip-more-tabs") {
      if (!["checklist", "documents", "expenses", "people"].includes(target.value)) return;
      if (snapshot._offline && !["places", "documents", "expenses"].includes(target.value)) return;
      state.tab = target.value;
      render();
      document.getElementById("trip-more-tabs")?.focus({ preventScroll: true });
      return;
    }
    if (target.id === "map-day") {
      state.mapDay = target.value;
      render();
    }
    if (target.id === "maps-toggle")
      await mutate(
        () => saveTripSetting({ maps_enabled: target.checked }),
        target,
      );
    if (target.id === "trip-theme") {
      const previous = snapshot.trip.destination_profile || {};
      const previousTheme = tripTheme(snapshot.trip);
      try {
        await mutate(() => store.saveTripContext(snapshot.trip.id, { destination_profile: { theme: target.value, environments: previous.environments || [], label: previous.label || "" } }, snapshot.trip.version), target);
      } catch (error) {
        target.value = previousTheme;
        throw error;
      }
    }
    if (target.id === "invite-toggle")
      await mutate(
        () =>
          store.invitation(
            snapshot.trip.id,
            false,
            target.checked,
            snapshot.invite.version,
          ),
        target,
      );
  } catch (error) {
    if (target.type === "checkbox") target.checked = !target.checked;
    toast(error, true);
  }
});
function focusItineraryDay(key) {
  if (!/^(?:\d{4}-\d{2}-\d{2}|unscheduled)$/.test(key || "")) return;
  openItineraryDay(key);
  const section = app.querySelector(`.day[data-day="${key}"]`);
  section?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  section?.querySelector(".day-toggle")?.focus({ preventScroll: true });
}
function openItineraryDay(key) {
  state.collapsed.delete(key);
  state.expandedDays.add(key);
  const section = document.querySelector(`.day[data-day="${key}"]`);
  section?.classList.remove("collapsed");
  section?.querySelector(".day-toggle")?.setAttribute("aria-expanded", "true");
  if (section) section.querySelector(".day-body").inert = false;
}
installItineraryDrag({
  getSnapshot: () => snapshot,
  openDay: openItineraryDay,
  onMove: async (trip, move) => {
    openItineraryDay(move.entry.date || "unscheduled");
    await mutate(() => store.moveEntry(trip, move));
    toast(
      move.entry.date ? "Stop moved to its new day." : "Stop moved to Ideas.",
    );
  },
  onError: (error) => toast(error, true),
});
window.addEventListener("popstate", () => route());
window.addEventListener("offline", () => {
  if (state.stories.history) state.stories.history = null;
  document.getElementById("offline-status")?.removeAttribute("hidden");
  document.querySelectorAll("#toasts [data-connection-error]").forEach((el) => el.remove());
  if (currentTrip()) {
    if (!["itinerary", "places", "documents", "expenses"].includes(state.tab)) state.tab = "itinerary";
    refresh().catch((error) => toast(error, true));
  } else refresh().catch((error) => toast(error, true));
});
window.addEventListener("online", () => {
  if (state.stories.history?.status === "offline" || state.stories.history?.status === "error") state.stories.history = null;
  state.connection = store?.demo ? "Sample trip" : "Reconnecting…";
  document.getElementById("offline-status")?.setAttribute("hidden", "");
  store?.syncLocalPlans?.().then(route).catch(error => toast(error, true));
  store?.finance
    ?.flush()
    .then(route)
    .catch((error) => toast(error, true));
});
let financeRefreshTimer;
window.addEventListener("finance-sync", () => {
  clearTimeout(financeRefreshTimer);
  financeRefreshTimer = setTimeout(
    () => refresh().catch((error) => toast(error, true)),
    150,
  );
});
let planningClockBusy = false;
async function updatePlanningClock() {
  if (
    !store?.user ||
    document.hidden ||
    modal.open ||
    tour.isOpen ||
    planningClockBusy ||
    document.body.classList.contains("itinerary-dragging") ||
    document.querySelector("#profile-dropdown:not([hidden]),.beta-mobile-itinerary-menu[open],.pocket-card-options[open],.pocket-create-menu[open],.pocket-day-add[open]")
  )
    return;
  planningClockBusy = true;
  try {
    if (
      page() === "dashboard" &&
      (!navigator.onLine ||
        store.offlineHome ||
        featuredTrips.length ||
        trips.some((trip) => tripStatus(trip) === "ongoing"))
    )
      await refresh();
    else if (
      ["dashboard", "trips"].includes(page()) ||
      (currentTrip() && snapshot && state.tab === "itinerary")
    )
      render();
  } catch {
    // Keep the last loaded plan readable when a periodic refresh cannot connect.
    if (page() === "dashboard") render();
  } finally {
    planningClockBusy = false;
  }
}
const remindOpenTrip = () => { if(!tourDemo && page()==="trip" && snapshot) showDueChecklistReminders(snapshot,store.user?.id,toast); };
setInterval(remindOpenTrip,30000);
setInterval(updatePlanningClock, 60000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) updatePlanningClock();
});
window.addEventListener("storage", event => {
  if (event.key === "elsewhere:browser-plans:v1" && store?.local)
    route().catch(error => toast(error, true));
});
if ("serviceWorker" in navigator) {
  let registration;
  const checkOfflineShell = () => (registration?.active || navigator.serviceWorker.controller)?.postMessage({ type: "elsewhere-offline-status" });
  const redrawOfflineStatus = () => { if (store && (page() === "uploads" || (page() === "trip" && state.tab === "documents"))) render(); };
  navigator.serviceWorker.addEventListener("message", event => {
    if (event.data?.type !== "elsewhere-offline-ready" || event.data.version !== 1 || event.source?.scriptURL !== `${location.origin}/sw.js`) return;
    if (state.offlineShellReady && !state.offlineShellError) return;
    state.offlineShellReady = true;
    state.offlineShellError = "";
    redrawOfflineStatus();
  });
  navigator.serviceWorker.addEventListener("controllerchange", checkOfflineShell);
  // The offline download must not compete with the first useful screen.
  // Offline readiness is still confirmed by the worker before files are marked ready.
  firstScreen.then(() => afterPaint(() => navigator.serviceWorker.register("/sw.js"))).then(value => {
    registration = value;
    checkOfflineShell();
    const watch = () => {
      const worker = value.installing;
      worker?.addEventListener("statechange", () => {
        if (worker.state === "redundant" && !state.offlineShellReady) {
          state.offlineShellError = "Offline access couldn’t finish preparing. Refresh while connected to retry.";
          redrawOfflineStatus();
        } else checkOfflineShell();
      });
    };
    watch();
    value.addEventListener("updatefound", watch);
  }).catch(() => {
    state.offlineShellError = "Offline access couldn’t finish preparing. Refresh while connected to retry.";
    redrawOfflineStatus();
  });
  navigator.serviceWorker.ready.then(value => { registration = value; checkOfflineShell(); });
}

try {
  store = await createStore({ deferLocalSync: true });
  dialogs = createLazyDialogs({
    store,
    snapshot: () => snapshot,
    refresh,
    navigate,
    toast,
    redraw: render,
    revealDay: openItineraryDay,
    clearDrivePreviews: () => {
      clearDocumentPreviews();
      clearBannerUrls();
      render();
    },
  });
  store.onAuthChange = () => {
    activityNotifications.sync();
    clearParticipantPhotos();
    void route().then(() => afterPaint(() => store.prepareAccount?.())).catch(error => toast(error, true));
  };
  store.onProfileChange = () => {
    // Do not replace an inline draft or close a menu while background work finishes.
    if (app.contains(document.activeElement) && document.activeElement.matches("input,textarea,[contenteditable]")) return;
    if (document.querySelector("dialog[open], #profile-dropdown:not([hidden])")) return;
    render();
  };
  void firstScreen.then(() => afterPaint(async () => {
    void store.prepareAccount?.();
    if (store.authUser && store.localPlans.snapshots.size) {
      const owner = store.authUser.id;
      await store.syncLocalPlans();
      if (store.authUser?.id === owner) await route();
    }
  })).catch(error => toast(error, true));
  await route();
  if (navigator.onLine && !navigator.connection?.saveData) {
    if ("requestIdleCallback" in window)
      requestIdleCallback(() => dialogs.preload(), { timeout: 4000 });
    else setTimeout(() => dialogs.preload(), 1500);
  }
} catch (error) {
  if(window.elsewhereBoot)window.elsewhereBoot.fail();
  else app.innerHTML = `<main class="container" style="padding-top:80px">${empty("compass", "Couldn’t open elsewhere", "Please check your connection and try again.", '<button type="button" class="btn secondary" data-pwa-reload>Try again</button>')}</main>`;
}
