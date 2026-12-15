import { tripStatus, entryDayRole } from "./domain.js";

// Prefer the most recently started active journey, then the nearest future one.
export function homeTrip(trips, now = new Date()) {
  return (
    trips
      .filter((trip) => tripStatus(trip, now) === "ongoing")
      .sort(
        (a, b) =>
          b.start_date.localeCompare(a.start_date) || a.id.localeCompare(b.id),
      )[0] ||
    trips
      .filter((trip) => tripStatus(trip, now) === "upcoming")
      .sort(
        (a, b) =>
          a.start_date.localeCompare(b.start_date) || a.id.localeCompare(b.id),
      )[0] ||
    null
  );
}

export function firstDayAgenda(snapshot) {
  const date = snapshot.trip.start_date;
  const rows = snapshot.entries
    .filter((entry) => !entry.deleted && !entry.visited && entry.date === date)
    .map((entry) => ({
      entry,
      place: snapshot.places.find((place) => place.id === entry.place_id && !place.deleted),
    }))
    .filter((row) => row.place)
    .sort(
      (a, b) =>
        (a.entry.time || "99:99").localeCompare(b.entry.time || "99:99") ||
        a.entry.position - b.entry.position ||
        a.entry.id.localeCompare(b.entry.id),
    )
    .map(({ entry, place }) => ({
      entry,
      place,
      label: entry.time?.slice(0, 5) || "Any time",
      phase: "later",
      detail: place.category === "stays" ? "Check-in" : "",
    }));
  return { date, rows };
}

export function homeDayDetails(snapshot, date) {
  const visits = snapshot.entries.filter(
    (entry) =>
      !entry.deleted &&
      !["stays", "transport"].includes(
        snapshot.places.find((place) => place.id === entry.place_id)?.category,
      ),
  );
  return {
    total: visits.length,
    visited: visits.filter((entry) => entry.visited).length,
    notes: snapshot.days.find((day) => day.date === date)?.notes || "",
    people: snapshot.participants.filter((person) => person.active),
    stays: snapshot.entries
      .filter(
        (entry) =>
          !entry.deleted && entryDayRole(entry, date, "stays") !== null,
      )
      .map((entry) => ({
        entry,
        place: snapshot.places.find((place) => place.id === entry.place_id),
      }))
      .filter((row) => row.place?.category === "stays"),
    transports: (snapshot.transports || []).filter(
      (leg) =>
        !leg.deleted &&
        (leg.departure_date === date ||
          leg.arrival_date === date ||
          (leg.departure_date < date && leg.arrival_date > date)),
    ),
  };
}
