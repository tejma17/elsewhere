import { DemoStore } from "./store.js";
import { tripClock, splitExpense, sumMinor } from "./domain.js";
import { icon } from "./icons.js";

// Construct fixtures only. Do not call init/createStore or wrap this store in
// offline persistence: tutorial data must never enter account or device caches.
export function createTourDemo() {
  const source = new DemoStore();
  const snapshot = structuredClone([...source.snapshots.values()][0]);
  const user = structuredClone(source.user);
  const previousStart = snapshot.trip.start_date;
  const start = tripClock(snapshot.trip).date;
  const shift = (value) => {
    if (!value) return value;
    const days = Math.round(
      (Date.parse(value) - Date.parse(previousStart)) / 86400000,
    );
    const date = new Date(`${start}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  };
  snapshot.trip = {
    ...snapshot.trip,
    name: "Demo trip · Kyoto",
    start_date: start,
    end_date: shift(snapshot.trip.end_date),
    currency: "INR",
    inr_rate: "1",
    tags: ["Demo trip"],
    maps_enabled: false,
    total_minor: "42000",
  };
  for (const day of snapshot.days) day.date = shift(day.date);
  for (const entry of snapshot.entries) {
    entry.date = shift(entry.date);
    entry.arrival_date = shift(entry.arrival_date);
  }
  const names = [
    "Arashiyama Bamboo Grove",
    "Riverside café",
    "Nishiki Market",
    "Kiyomizu-dera",
    "Kamogawa River",
    "Dinner stop",
    "Ceramics shop",
  ];
  snapshot.places.forEach((place, index) => {
    place.title = names[index];
    if (index === 1) place.tags = ["Coffee", "Morning"];
    if (index === 3) place.tags = ["Temple", "Viewpoint"];
  });
  // Give Ideas a real example without changing the saved five-day schedule.
  snapshot.entries.push({
    ...snapshot.entries[0],
    id: crypto.randomUUID(),
    place_id: snapshot.places[6].id,
    date: null,
    time: null,
    visited: false,
    position: 0,
  });
  const id = () => crypto.randomUUID();
  const dateAt = (offset) => {
    const date = new Date(`${start}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toISOString().slice(0, 10);
  };
  const stay = {
    ...snapshot.places[0],
    id: id(),
    title: "Kyoto guesthouse · demo",
    category: "stays",
    notes: "Check in after sightseeing. Booking kept with this stay.",
    lat: 35.005,
    lng: 135.76,
  };
  snapshot.places.push(stay);
  snapshot.entries.push({
    ...snapshot.entries[0],
    id: id(),
    place_id: stay.id,
    date: start,
    time: "15:00",
    arrival_date: snapshot.trip.end_date,
    arrival_time: "11:00",
    departure_timezone: snapshot.trip.timezone,
    arrival_timezone: snapshot.trip.timezone,
    visited: false,
    position: -1,
    duration: null,
    notes: "Sample stay for the tour",
  });
  const journey = {
    id: id(),
    trip_id: snapshot.trip.id,
    from_entry_id: snapshot.entries[0].id,
    to_entry_id: snapshot.entries[1].id,
    mode: "train",
    service: "Example train journey",
    departure_date: start,
    departure_time: "10:10",
    arrival_date: start,
    arrival_time: "10:40",
    departure_timezone: snapshot.trip.timezone,
    arrival_timezone: snapshot.trip.timezone,
    notes: "Sample timing for the demo, not a timetable.",
    deleted: false,
    version: 1,
  };
  snapshot.transports = [journey];
  const document = (filename, kind, privateFile = false) => ({
    id: id(),
    trip_id: snapshot.trip.id,
    uploader_id: user.id,
    filename,
    kind,
    mime: kind === "ids" ? "image/png" : "application/pdf",
    byte_size: 184320,
    status: "ready",
    private: privateFile,
    date: start,
    version: 1,
  });
  const ticket = document("Train ticket · demo.pdf", "tickets");
  const booking = document("Guesthouse booking · demo.pdf", "bookings");
  const identity = document("Sample ID · demo.png", "ids", true);
  snapshot.documents = [ticket, booking, identity];
  snapshot.document_links = [
    { document_id: ticket.id, transport_id: journey.id },
    { document_id: booking.id, place_id: stay.id },
  ];
  const [alex, jamie, noor] = snapshot.participants.map(
    (person) => person.user_id,
  );
  const base = snapshot.expenses[0];
  const expense = (
    title,
    amount,
    category,
    payer,
    day,
    people = [alex, jamie, noor],
  ) => {
    const split_input = Object.fromEntries(
      people.map((person) => [person, "1"]),
    );
    return {
      ...base,
      id: id(),
      title,
      category,
      date: dateAt(day),
      currency: "INR",
      payer_id: payer,
      original_minor: amount * 100,
      base_minor: amount * 100,
      rate: "1",
      method: "equal",
      split_input,
      splits: splitExpense(amount * 100, "equal", split_input, "INR"),
      notes: "Sample expense for the tour",
    };
  };
  snapshot.expenses = [
    expense("Guesthouse booking", 6000, "stays", alex, 0),
    expense("Train tickets", 900, "transport", jamie, 0),
    expense("Market lunch", 1200, "food", noor, 1),
    expense("Temple entry", 600, "activities", alex, 1),
    expense("Ceramics shopping", 750, "shopping", jamie, 2, [jamie, noor]),
  ];
  const settlement = {
    id: id(),
    trip_id: snapshot.trip.id,
    from_id: noor,
    to_id: alex,
    amount_minor: 100000,
    date: dateAt(1),
    notes: "Sample recorded payment",
    deleted: false,
    version: 1,
  };
  snapshot.settlements = [settlement];
  snapshot.trip.total_minor = String(
    sumMinor(snapshot.expenses.map((row) => row.base_minor)),
  );
  const createdAt = new Date().toISOString();
  snapshot.history = [
    {
      id: id(),
      entity: "settlements",
      entity_id: settlement.id,
      actor_id: noor,
      created_at: createdAt,
      before_data: null,
      after_data: settlement,
    },
    {
      id: id(),
      entity: "expenses",
      entity_id: snapshot.expenses[2].id,
      actor_id: noor,
      created_at: createdAt,
      before_data: { ...snapshot.expenses[2], title: "Lunch" },
      after_data: snapshot.expenses[2],
    },
  ];
  const previews = Object.fromEntries(
    snapshot.documents.map((doc) => [
      doc.id,
      `<div class="tour-document-sample">${icon(doc.kind === "tickets" ? "train" : doc.kind === "bookings" ? "bed" : "lock")}<strong>${doc.kind === "tickets" ? "DEMO TICKET" : doc.kind === "bookings" ? "DEMO BOOKING" : "SAMPLE ID"}</strong><span>${doc.kind === "ids" ? "Not a real identity document" : "Kyoto · Example for the tour"}</span><i></i><small>Example only · No file uploaded</small></div>`,
    ]),
  );
  snapshot.invite.code = "DEMO8TRP";
  snapshot.requests = [];
  return { snapshot, user, previews };
}
