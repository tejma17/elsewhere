import { config } from "../config.js";
import { transitStyle } from "./map-style.js";
import { escapeHtml, googlePlaceUrl } from "./domain.js";
import { loadScript } from "./runtime.js";
import { placeType } from "./place-types.js";
const OSM_TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const mapAttribution =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors';
let creditQueue = Promise.resolve(),
  lastCreditReservation = 0;
function reserveCredit(reserve) {
  const result = creditQueue.then(async () => {
    const delay = Math.max(0, 300 - (Date.now() - lastCreditReservation));
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    const quota = await reserve();
    lastCreditReservation = Date.now();
    return quota;
  });
  creditQueue = result.catch(() => {});
  return result;
}
let vectorLibraries;
let mapProtocol = 0;
async function loadVectorLibraries() {
  if (!vectorLibraries) {
    vectorLibraries = (async () => {
      if (!document.querySelector("link[data-maplibre]")) {
        const css = document.createElement("link");
        css.rel = "stylesheet";
        css.href = "/vendor/maplibre-gl/maplibre-gl.css";
        css.dataset.maplibre = "true";
        document.head.append(css);
      }
      await loadScript("/vendor/maplibre-gl/maplibre-gl.js");
      await loadScript("/vendor/maplibre-gl-leaflet/leaflet-maplibre-gl.js");
      return globalThis.maplibregl;
    })().catch((error) => {
      vectorLibraries = null;
      throw error;
    });
  }
  return vectorLibraries;
}
export function streetLayer(L, { reserve, onTileError, onStyleChange } = {}) {
  const options = {
    maxZoom: 19,
    className: "road-tiles",
    attribution: mapAttribution,
    // OSM requires a browser referrer. Override the shared page's no-referrer
    // default for tiles only; send the origin, never its private share path.
    referrerPolicy: "strict-origin",
  };
  const fallback = () =>
    L.tileLayer(OSM_TILES, options).on("tileerror", (event) => {
      // A provider's error tile must not obscure the saved pins and route.
      if (event.tile) event.tile.style.visibility = "hidden";
      onTileError?.();
    });
  if (!config.geoapifyKey || !reserve) return fallback();
  const attribution =
    mapAttribution +
    ' · <a href="https://openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> · Powered by <a href="https://www.geoapify.com/" target="_blank" rel="noopener">Geoapify</a>';
  const TransitLayer = L.Layer.extend({
    onAdd(map) {
      this.controller = new AbortController();
      this.fallback = fallback().addTo(map);
      this.map = map;
      this.stopped = false;
      this.mode("loading");
      this.start().catch(() => this.useFallback());
    },
    mode(state) {
      this.map.getContainer().dataset.basemap = state;
      onStyleChange?.(state);
    },
    useFallback() {
      if (this.stopped) return;
      this.stopped = true;
      this.controller.abort();
      clearTimeout(this.timer);
      this.vector?.remove();
      this.vector = null;
      if (this.protocol) this.library?.removeProtocol(this.protocol);
      this.protocol = null;
      this.fallback.addTo(this.map);
      this.mode("street");
    },
    onRemove() {
      this.stopped = true;
      this.controller.abort();
      clearTimeout(this.timer);
      this.vector?.remove();
      this.fallback.remove();
      if (this.protocol) this.library?.removeProtocol(this.protocol);
      this.protocol = null;
    },
    async start() {
      const signal = this.controller.signal;
      this.timer = setTimeout(() => this.useFallback(), 20000);
      const library = (this.library = await loadVectorLibraries());
      signal.throwIfAborted();
      // One shared credit covers four map tile requests. Count style, font and
      // sprite requests too, conservatively, before any Geoapify network access.
      let credits = 0,
        queue = Promise.resolve();
      const permit = (requestSignal) => {
        const result = queue.then(async () => {
          signal.throwIfAborted();
          requestSignal.throwIfAborted();
          if (credits) {
            credits--;
            return;
          }
          const quota = await reserveCredit(reserve);
          signal.throwIfAborted();
          requestSignal.throwIfAborted();
          if (!quota.allowed)
            throw new Error("Free map allowance is unavailable");
          credits = 3;
        });
        queue = result.catch(() => {});
        return result;
      };
      const resource = async (url, requestSignal) => {
        const parsed = new URL(url);
        if (parsed.origin !== "https://maps.geoapify.com")
          throw new Error("Unexpected map resource");
        await permit(requestSignal);
        signal.throwIfAborted();
        requestSignal.throwIfAborted();
        const response = await fetch(url, { signal: requestSignal });
        if (!response.ok)
          throw new Error("Transit map resource is unavailable");
        return parsed.pathname.endsWith(".json")
          ? response.json()
          : response.arrayBuffer();
      };
      const style = transitStyle(
        await resource(
          `https://maps.geoapify.com/v1/styles/osm-bright/style.json?apiKey=${encodeURIComponent(config.geoapifyKey)}`,
          signal,
        ),
      );
      signal.throwIfAborted();
      const protocol = (this.protocol = `elsewhere-map-${++mapProtocol}`);
      library.addProtocol(protocol, async (params, controller) => {
        const cancel = () => controller.abort();
        signal.addEventListener("abort", cancel, { once: true });
        try {
          signal.throwIfAborted();
          const data = await resource(
            params.url.replace(`${protocol}://`, "https://"),
            controller.signal,
          );
          return { data };
        } catch (error) {
          if (!signal.aborted && error.name !== "AbortError")
            queueMicrotask(() => this.useFallback());
          throw error;
        } finally {
          signal.removeEventListener("abort", cancel);
        }
      });
      this.vector = L.maplibreGL({
        style,
        padding: 0,
        interactive: false,
        attributionControl: { customAttribution: attribution },
        fadeDuration: 0,
        maxTileCacheSize: 64,
        refreshExpiredTiles: false,
        transformRequest: (url) => ({
          url: url.startsWith("https://maps.geoapify.com/")
            ? url.replace("https://", `${protocol}://`)
            : url,
        }),
      }).addTo(this.map);
      const vectorMap = this.vector.getMaplibreMap();
      vectorMap.on("error", () => {
        if (!this.stopped) queueMicrotask(() => this.useFallback());
      });
      vectorMap.once("load", () => {
        if (this.stopped) return;
        clearTimeout(this.timer);
        this.fallback.remove();
        this.mode("transit");
      });
    },
  });
  return new TransitLayer();
}
export async function loadLeaflet() {
  if (!document.querySelector("link[data-leaflet]")) {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = "/vendor/leaflet/leaflet.css";
    css.dataset.leaflet = "true";
    document.head.append(css);
  }
  await loadScript("/vendor/leaflet/leaflet.js");
  return globalThis.L;
}
export class TripMap {
  container = document.createElement("div");
  map = null;
  layer = null;
  tripId = null;
  lastBounds = "";
  generation = 0;
  constructor() {
    this.container.className = "map-container";
    this.container.id = "trip-map";
    this.container.setAttribute(
      "aria-label",
      "Trip places. Visit order is shown by connecting lines.",
    );
  }
  async mount(
    host,
    { tripId, places, routes = [], selected, onSelect, onPin, onTileError, reserve },
  ) {
    const generation = ++this.generation;
    host.append(this.container);
    const L = await loadLeaflet();
    if (generation !== this.generation || !host.isConnected) return;
    this.onTileError = onTileError;
    if (!this.map) {
      this.map = L.map(this.container, {
        scrollWheelZoom: true,
        zoomAnimation: !matchMedia("(prefers-reduced-motion: reduce)").matches,
        minZoom: 1,
        maxZoom: 19,
      }).setView([25, 20], 2);
      streetLayer(L, {
        reserve,
        onTileError: () => this.onTileError?.(),
        onStyleChange: () => this.updateStyleLabel(),
      }).addTo(this.map);
      this.layer = L.layerGroup().addTo(this.map);
    }
    this.updateStyleLabel();
    this.map.off("click");
    if (onPin) this.map.on("click", (e) => onPin(e.latlng));
    this.layer.clearLayers();
    const located = places.filter((p) => p.lat != null && p.lng != null),
      coords = [];
    located.forEach((p, i) => {
      const color = placeType(p).color,
        active = selected === p.id;
      const marker = L.marker([p.lat, p.lng], {
        icon: L.divIcon({
          className: "",
          html: `<div class="map-pin ${active ? "active" : ""}" style="--category:${color}"><span>${i + 1}</span></div>`,
          iconSize: [29, 29],
          iconAnchor: [14, 29],
        }),
        keyboard: true,
        title: `${i + 1}. ${p.title}`,
      }).addTo(this.layer);
      marker.bindPopup(
        `<strong>${escapeHtml(p.title)}</strong><br><a href="${escapeHtml(googlePlaceUrl(p))}" target="_blank" rel="noopener">Open in Google Maps ↗</a>`,
      );
      marker.on("click", () => onSelect?.(p.id));
      if (active) marker.openPopup();
      coords.push([p.lat, p.lng]);
    });
    for (const route of routes) {
      const points = route.places.map((place) => [place.lat, place.lng]);
      if (points.length < 2) continue;
      L.polyline(points, {
        color: route.color,
        weight: 2,
        dashArray: "5 8",
        opacity: 0.7,
      }).bindTooltip(escapeHtml(route.label), { sticky: true }).addTo(this.layer);
    }
    this.map.invalidateSize();
    const key = tripId + JSON.stringify(coords);
    if (coords.length && key !== this.lastBounds) {
      this.map.fitBounds(L.latLngBounds(coords).pad(0.18), {
        maxZoom: 15,
        animate: false,
      });
      this.lastBounds = key;
    }
    if (selected) {
      const p = located.find((p) => p.id === selected);
      if (p)
        this.map.setView([p.lat, p.lng], Math.max(this.map.getZoom(), 16), {
          animate: !matchMedia("(prefers-reduced-motion: reduce)").matches,
        });
    }
  }
  updateStyleLabel() {
    const label = this.container
      .closest(".map-panel")
      ?.querySelector("[data-map-style-label]");
    if (label)
      label.textContent =
        this.container.dataset.basemap === "transit"
          ? "Roads · rail · stations"
          : this.container.dataset.basemap === "loading"
            ? "Loading transit map…"
            : "Street map · places & roads";
  }
  overview() {
    this.lastBounds = "";
  }
  detach() {
    this.generation++;
    this.container.remove();
  }
  destroy() {
    this.generation++;
    this.map?.remove();
    this.map = null;
    this.lastBounds = "";
    this.container.replaceChildren();
  }
}
const cache = new Map();
let lastSearch = 0;
let blockedUntil = 0;
let remaining = null;
export const searchQuotaRemaining = () => remaining;
export class SearchLimitError extends Error {
  name = "SearchLimitError";
}
const rowsFrom = (data) =>
  (data.results || [])
    .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lon))
    .map((r) => ({
      label: r.formatted || r.name || "Selected place",
      title: r.name || r.address_line1 || r.formatted,
      aliases: [r.name, r.address_line1].filter(Boolean),
      areas: [r.city, r.town, r.village, r.municipality, r.suburb, r.district, r.city_district, r.county, r.state_district, r.state, r.state_code, r.state_code?.split("-").at(-1), ...(["city","town","village","suburb","district","county","state","locality"].includes(r.result_type) ? [r.name] : [])].filter(Boolean),
      countries: [r.country, r.country_code].filter(Boolean),
      lat: r.lat,
      lng: r.lon,
      // Transient search context for reviewing imports; never saved as addresses.
      locality: [r.city, r.town, r.village, r.municipality, r.suburb, r.district, r.county, r.state, r.country, r.country_code, ...(["city","town","village","state","locality"].includes(r.result_type) ? [r.name] : [])].filter(Boolean),
      confidence: r.rank?.confidence,
    }));
async function queryProvider(path, params, signal, reserve) {
  if (!config.geoapifyKey)
    throw new Error(
      "Place search is being connected by the site owner. You can still drop a pin on the map.",
    );
  if (Date.now() < blockedUntil)
    throw new SearchLimitError(
      "Free search allowance is exhausted. Search is paused until tomorrow (UTC); saved pins still work.",
    );
  const key = path + JSON.stringify(params);
  if (cache.has(key)) return cache.get(key);
  signal?.throwIfAborted();
  const delay = Math.max(0, 750 - (Date.now() - lastSearch));
  if (delay)
    await new Promise((resolve, reject) => {
      const abort = () => {
        clearTimeout(timer);
        reject(new DOMException("Search cancelled", "AbortError"));
      };
      const timer = setTimeout(() => {
        signal?.removeEventListener("abort", abort);
        resolve();
      }, delay);
      signal?.addEventListener("abort", abort, { once: true });
    });
  signal?.throwIfAborted();
  if (reserve) {
    const quota = await reserveCredit(reserve);
    if (!quota.allowed)
      throw new SearchLimitError(
        quota.reason || "Free search allowance reached. Try tomorrow.",
      );
    remaining = quota.remaining;
  }
  signal?.throwIfAborted();
  lastSearch = Date.now();
  const response = await fetch(
    `https://api.geoapify.com/v1/geocode/${path}?${new URLSearchParams({ ...params, format: "json", apiKey: config.geoapifyKey })}`,
    { signal },
  );
  if (!response.ok) {
    if ([402, 403, 429].includes(response.status)) {
      const body = await response.json().catch(() => ({}));
      const message = body.message || body.error?.message || "";
      if (
        response.status === 429 &&
        !/quota|credit|daily|per day/i.test(message)
      ) {
        blockedUntil = Date.now() + 60000;
        throw new SearchLimitError(
          "Search provider limit reached. Search is paused for one minute; saved pins still work.",
        );
      }
      blockedUntil =
        Date.parse(new Date().toISOString().slice(0, 10)) + 86400000;
      throw new SearchLimitError(
        "Free search allowance is unavailable. Search is paused for today; use saved pins or drop a pin. No paid fallback is enabled.",
      );
    }
    throw new Error(
      "Place search is unavailable. Retry or drop a pin on the map.",
    );
  }
  const data = await response.json();
  const rows = rowsFrom(data);
  cache.set(key, rows);
  return rows;
}
export async function searchPlaces(text, signal, reserve, { limit = 6 } = {}) {
  const query = text.trim();
  if (query.length < 3)
    throw new Error("Enter at least three characters and a city or country.");
  return queryProvider("search", { text: query, limit: String(Math.min(6, Math.max(1, limit))) }, signal, reserve);
}
export async function reversePlace(lat, lng, signal, reserve) {
  return (
    (
      await queryProvider(
        "reverse",
        { lat: String(lat), lon: String(lng), limit: "1" },
        signal,
        reserve,
      )
    )[0] || null
  );
}
