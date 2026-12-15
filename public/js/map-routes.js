import {
  entryDayRole,
  itineraryDates,
  dateLabel,
  googleRouteUrls,
  escapeHtml as e,
} from "./domain.js";
import { dayItinerary } from "./transport.js";

const ROUTE_COLORS = [
  "#64b69f",
  "#6da7c1",
  "#d49b7d",
  "#98b48b",
  "#c5b174",
  "#8babae",
];

export function mapPlaces(s, day = "all") {
  const entries = s.entries
    .filter(
      (entry) =>
        !entry.deleted &&
        (day === "all" ||
          (day === "unscheduled"
            ? !entry.date
            : entryDayRole(
                entry,
                day,
                s.places.find((place) => place.id === entry.place_id)?.category,
              ))),
    )
    .sort(
      (a, b) =>
        (a.date || "9999").localeCompare(b.date || "9999") ||
        a.position - b.position,
    );
  const out = entries
    .map((entry) => s.places.find((place) => place.id === entry.place_id))
    .filter((place) => place && !place.deleted);
  if (day === "all" || day === "unscheduled")
    for (const place of s.places.filter((place) => !place.deleted))
      if (
        !out.some((item) => item.id === place.id) &&
        (day === "all" ||
          !s.entries.some(
            (entry) => !entry.deleted && entry.place_id === place.id,
          ))
      )
        out.push(place);
  return out;
}

export function mapDayRoutes(s, day = "all") {
  if (day === "unscheduled") return [];
  return itineraryDates(s)
    .filter((date) => day === "all" || date === day)
    .map((date) => {
      const { sequence, continuingStays } = dayItinerary(s, date);
      const routeEntries = sequence.flatMap(row => row.entry ? [row.entry] : []);
      const routePlaces = (routeEntries.length ? routeEntries : continuingStays)
        .map(entry => s.places.find(place => place.id === entry.place_id));
      const number =
        1 +
        Math.round(
          (Date.parse(date) - Date.parse(s.trip.start_date)) / 86400000,
        );
      return {
        date,
        label:
          date < s.trip.start_date || date > s.trip.end_date
            ? `Extra date · ${dateLabel(date)}`
            : `Day ${number}`,
        color:
          ROUTE_COLORS[
            (((number - 1) % ROUTE_COLORS.length) + ROUTE_COLORS.length) %
              ROUTE_COLORS.length
          ],
        places: routePlaces.filter(
          (place) => place && !place.deleted && Number.isFinite(place.lat) && Number.isFinite(place.lng),
        ),
      };
    })
    .filter((route) => route.places.length);
}

export function navigationLinks(routes) {
  return routes
    .map((route) => {
      const urls = googleRouteUrls(route.places),
        dot = '<span class="route-dot" aria-hidden="true"></span>',
        style = `style="--route-color:${route.color}"`;
      if (urls.length === 1)
        return `<a class="small map-day-route" ${style} href="${e(urls[0])}" target="_blank" rel="noopener" aria-label="Open ${e(route.label)} in Google Maps">${dot}${e(route.label)} ↗</a>`;
      // Keep long days grouped under one day label while retaining the mobile
      // waypoint limit. No link crosses a calendar-day boundary.
      return `<details class="map-day-route-parts" ${style}><summary>${dot}${e(route.label)}</summary><div>${urls.map((url, index) => `<a class="small" href="${e(url)}" target="_blank" rel="noopener" aria-label="Open ${e(route.label)}, part ${index + 1} in Google Maps">Part ${index + 1} ↗</a>`).join("")}</div></details>`;
    })
    .join("");
}
