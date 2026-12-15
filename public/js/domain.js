export const CATEGORIES = [
  ["attractions", "Attractions", "landmark", "#c4a3ff"],
  ["food", "Food & drink", "coffee", "#ffae80"],
  ["shopping", "Shopping", "bag", "#f4a4e2"],
  ["stays", "Stays", "bed", "#95bbff"],
  ["transport", "Transport", "train", "#a9cbd4"],
  ["other", "Other", "pin", "#f4d681"],
];
export const MAX_FILE_SIZE = 10 * 1024 * 1024;
export const FILE_TYPES = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
};
export const category = (id) =>
  CATEGORIES.find(
    (c) => c[0] === ({ nature: "attractions", nightlife: "other" }[id] || id),
  ) || CATEGORIES.at(-1);
export const placeTags = (place) => [
  ...new Set([
    ...(place.tags || []),
    ...({ nature: ["Nature"], nightlife: ["Nightlife"] }[place.category] || []),
  ]),
];

// Check-in/departure uses date/time; checkout/arrival uses the existing end fields.
// One record is rendered on every relevant day, with progress counted only once.
export function entryDayRole(entry, date, kind) {
  if (!entry.date) return date == null ? "start" : null;
  if (entry.date === date) return "start";
  if (!["stays", "transport"].includes(kind) || !date) return null;
  const end = entry.arrival_date;
  if (!end) return null;
  if (date === end) return "end";
  return date > entry.date && date < end ? "continuing" : null;
}
export function itineraryDates(snapshot) {
  const dates = new Set(
    datesBetween(snapshot.trip.start_date, snapshot.trip.end_date),
  );
  for (const entry of snapshot.entries) {
    if (entry.deleted || !validDate(entry.date)) continue;
    // Imported calendar changes preserve earlier dated visits as Extra dates.
    dates.add(entry.date);
    const kind = snapshot.places.find((p) => p.id === entry.place_id)?.category;
    if (
      entry.deleted ||
      !entry.date ||
      !entry.arrival_date ||
      !["stays", "transport"].includes(kind) ||
      !validDate(entry.arrival_date)
    )
      continue;
    dates.add(entry.arrival_date);
    if (entry.arrival_date > entry.date) {
      try {
        datesBetween(entry.date, entry.arrival_date).forEach((date) =>
          dates.add(date),
        );
      } catch {
        /* Older imported records retain their endpoints without expanding an unbounded range. */
      }
    }
  }
  for (const leg of snapshot.transports || []) {
    if (leg.deleted) continue;
    if (validDate(leg.departure_date)) dates.add(leg.departure_date);
    if (validDate(leg.arrival_date)) dates.add(leg.arrival_date);
    if (validDate(leg.departure_date) && validDate(leg.arrival_date) && leg.arrival_date >= leg.departure_date)
      try { datesBetween(leg.departure_date, leg.arrival_date).forEach((date) => dates.add(date)); } catch { /* Keep endpoints of older long journeys. */ }
  }
  return [...dates].sort();
}
export function localDateTime(date, time, timezone) {
  const target = Date.parse(`${date}T${time.slice(0, 5)}:00Z`);
  if (!Number.isFinite(target))
    throw new Error("Choose a valid date and time.");
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  let instant = target;
  for (let attempt = 0; attempt < 4; attempt++) {
    const parts = Object.fromEntries(
      formatter.formatToParts(instant).map((part) => [part.type, part.value]),
    );
    const shown = Date.parse(
      `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:00Z`,
    );
    const difference = target - shown;
    if (!difference) return instant;
    instant += difference;
  }
  throw new Error(
    "That local time does not exist because the clocks change. Choose another time.",
  );
}
export function planEntryMove(snapshot, id, date, beforeId = null) {
  date = date || null;
  const entry = snapshot.entries.find(
    (item) => item.id === id && !item.deleted,
  );
  if (!entry) throw new Error("This stop changed. Reload the itinerary.");
  if (
    date &&
    (!validDate(date) ||
      date < snapshot.trip.start_date ||
      date > snapshot.trip.end_date)
  )
    throw new Error("Choose a date within the trip, or Ideas.");
  if (beforeId === id && entry.date === date) return null;
  const sort = (a, b) => a.position - b.position || a.id.localeCompare(b.id);
  const original = snapshot.entries
    .filter((item) => !item.deleted && item.date === date)
    .sort(sort);
  const rows = original.filter((item) => item.id !== id);
  const index = beforeId
    ? rows.findIndex((item) => item.id === beforeId)
    : rows.length;
  if (index < 0)
    throw new Error("The destination changed. Reload the itinerary.");
  rows.splice(index, 0, entry);
  if (
    entry.date === date &&
    rows.every((item, i) => item.id === original[i]?.id)
  )
    return null;
  const data = {
    ...entry,
    date,
    position: index + 1,
    unscheduled_schedule: date ? null : entry.unscheduled_schedule || null,
  };
  const kind = snapshot.places.find(
    (place) => place.id === entry.place_id,
  )?.category;
  if (["stays", "transport"].includes(kind) && entry.date !== date) {
    if (!date) {
      data.unscheduled_schedule = entry.date
        ? {
            date: entry.date,
            arrival_date: entry.arrival_date,
            arrival_time: entry.arrival_time,
          }
        : entry.unscheduled_schedule || null;
      data.arrival_date = data.arrival_time = null;
    } else {
      const previous = entry.date ? entry : entry.unscheduled_schedule;
      const offset =
        previous?.date && previous?.arrival_date
          ? Math.round(
              (Date.parse(previous.arrival_date) - Date.parse(previous.date)) /
                86400000,
            )
          : kind === "stays"
            ? 1
            : 0;
      data.arrival_date = new Date(
        Date.parse(`${date}T00:00:00Z`) + offset * 86400000,
      )
        .toISOString()
        .slice(0, 10);
      data.arrival_time = entry.arrival_time || previous?.arrival_time || null;
      data.unscheduled_schedule = null;
      const departureZone =
        data.departure_timezone ||
        snapshot.days.find((day) => day.date === date)?.timezone ||
        snapshot.trip.timezone;
      const arrivalZone =
        data.arrival_timezone ||
        snapshot.days.find((day) => day.date === data.arrival_date)?.timezone ||
        snapshot.trip.timezone;
      if (!previous && kind === "transport" && data.time && data.arrival_time) {
        while (
          localDateTime(data.arrival_date, data.arrival_time, arrivalZone) <
          localDateTime(date, data.time, departureZone)
        )
          data.arrival_date = new Date(
            Date.parse(`${data.arrival_date}T00:00:00Z`) + 86400000,
          )
            .toISOString()
            .slice(0, 10);
      }
      validateEntrySchedule(
        {
          ...data,
          departure_timezone: departureZone,
          arrival_timezone: arrivalZone,
        },
        kind,
        snapshot.trip.timezone,
      );
    }
  }
  return { entry: data, rows };
}
// A schedule edit restores chronological order for the day's timed visits.
// Manual moves remain authoritative until a time/date is edited; untimed stops
// and stay rows keep their saved slots. The existing move RPC saves both the
// edited stop and destination order atomically with their original versions.
export function planEntryTimeEdit(snapshot, data, previous) {
  const clock = value => value ? String(value).slice(0, 5) : "";
  if (!previous || !data.date || !data.time ||
      data.date === previous.date && clock(data.time) === clock(previous.time) &&
      (data.departure_timezone || "") === (previous.departure_timezone || "")) return null;
  const places = new Map(snapshot.places.filter(place => !place.deleted).map(place => [place.id, place]));
  if (places.get(data.place_id)?.category === "stays") return null;
  const entry = { ...previous, ...data, id: previous.id, version: previous.version, unscheduled_schedule: null };
  const original = snapshot.entries.filter(row => !row.deleted && row.date === data.date)
    .sort((a, b) => (a.position || 0) - (b.position || 0) || a.id.localeCompare(b.id));
  const rows = original.map(row => row.id === entry.id ? entry : row);
  if (!rows.some(row => row.id === entry.id)) rows.push(entry);
  const zone = snapshot.days?.find(day => day.date === data.date)?.timezone || snapshot.trip.timezone;
  const at = row => localDateTime(data.date, row.time, row.departure_timezone || zone);
  // Validate the newly selected time rather than saving an impossible DST time.
  at(entry);
  const instants = new Map();
  for (const row of rows) {
    if (!row.time || !places.has(row.place_id) || places.get(row.place_id).category === "stays") continue;
    try { instants.set(row.id, at(row)); } catch {}
  }
  const timed = rows.filter(row => instants.has(row.id))
    .sort((a, b) => instants.get(a.id) - instants.get(b.id));
  let index = 0;
  const ordered = rows.map(row => instants.has(row.id) ? timed[index++] : row);
  if (data.date === previous.date && ordered.every((row, i) => row.id === original[i]?.id)) return null;
  return { entry: { ...entry, position: ordered.findIndex(row => row.id === entry.id) + 1 }, rows: ordered };
}
export function validateEntrySchedule(entry, kind, timezone) {
  if (!["stays", "transport"].includes(kind)) return;
  if (!entry.date && (entry.arrival_date || entry.arrival_time))
    throw new Error("Choose a check-in or departure day first.");
  if (!entry.date) return;
  if (!validDate(entry.arrival_date))
    throw new Error(
      kind === "stays"
        ? "Choose a checkout date."
        : "Choose an arrival date, including for same-day travel.",
    );
  if (
    Math.abs(Date.parse(entry.arrival_date) - Date.parse(entry.date)) >
    365 * 86400000
  )
    throw new Error("A stay or journey can span up to 366 days.");
  const startZone = entry.departure_timezone || timezone;
  const endZone =
    kind === "stays" ? startZone : entry.arrival_timezone || timezone;
  if (entry.time && entry.arrival_time) {
    const start = localDateTime(entry.date, entry.time, startZone);
    const end = localDateTime(entry.arrival_date, entry.arrival_time, endZone);
    if (end < start)
      throw new Error(
        kind === "stays"
          ? "Checkout must be after check-in."
          : "Arrival must be after departure. Check the dates and timezones.",
      );
  } else if (startZone === endZone && entry.arrival_date < entry.date)
    throw new Error("The end date cannot be before the start date.");
}
export const uid = () => crypto.randomUUID();
export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export function escapeHtml(value = "") {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
}
export function safeUrl(value) {
  try {
    const u = new URL(value);
    return ["https:", "http:"].includes(u.protocol) ? u.href : "";
  } catch {
    return "";
  }
}
export function validDate(value) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value || "") &&
    !Number.isNaN(Date.parse(value)) &&
    new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value
  );
}
export function datesBetween(start, end) {
  if (!validDate(start) || !validDate(end) || end < start)
    throw new Error("Choose a valid start and end date.");
  const out = [],
    date = new Date(`${start}T12:00:00Z`);
  while (date.toISOString().slice(0, 10) <= end) {
    if (out.length >= 366) throw new Error("A trip can cover up to 366 days.");
    out.push(date.toISOString().slice(0, 10));
    date.setUTCDate(date.getUTCDate() + 1);
  }
  return out;
}
export function dateLabel(date, options = {}) {
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
    ...options,
  }).format(new Date(`${date}T12:00:00Z`));
}
export function tripClock(trip, now = new Date()) {
  let timezone = trip.timezone || "UTC",
    formatter;
  const options = {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  };
  try {
    formatter = new Intl.DateTimeFormat("en-CA", {
      ...options,
      timeZone: timezone,
    });
  } catch {
    timezone = "UTC";
    formatter = new Intl.DateTimeFormat("en-CA", {
      ...options,
      timeZone: timezone,
    });
  }
  const parts = Object.fromEntries(
    formatter.formatToParts(now).map((part) => [part.type, part.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
    displayTime: new Intl.DateTimeFormat("en", {
      timeZone: timezone,
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(now),
    timezone,
  };
}
export function tripStatus(trip, now = new Date()) {
  if (trip.archived) return "archived";
  const date = tripClock(trip, now).date;
  if (trip.end_date < date) return "past";
  if (trip.start_date > date) return "upcoming";
  return "ongoing";
}
export function todayAgenda(snapshot, now = new Date()) {
  const clock = tripClock(snapshot.trip, now),
    minute = Math.floor(now.getTime() / 60000) * 60000;
  const timestamp = (date, time, zone) => {
    if (!date || !time) return null;
    try {
      return localDateTime(date, time, zone);
    } catch {
      return null;
    }
  };
  const timeLabel = (instant) =>
    new Intl.DateTimeFormat("en", {
      timeZone: clock.timezone,
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(instant);
  const rows = [];
  for (const entry of snapshot.entries) {
    if (entry.deleted || entry.visited || !entry.date) continue;
    const place = snapshot.places.find((place) => place.id === entry.place_id);
    if (!place) continue;
    const kind = place.category,
      period = ["stays", "transport"].includes(kind);
    const startZone =
      entry.departure_timezone ||
      snapshot.days.find((day) => day.date === entry.date)?.timezone ||
      clock.timezone;
    const endDate =
      entry.arrival_date || (entry.arrival_time ? entry.date : null);
    const endZone =
      kind === "stays"
        ? startZone
        : entry.arrival_timezone ||
          snapshot.days.find((day) => day.date === endDate)?.timezone ||
          clock.timezone;
    const start = timestamp(entry.date, entry.time, startZone);
    const end = period
      ? timestamp(endDate, entry.arrival_time, endZone)
      : start != null && entry.duration > 0
        ? start + entry.duration * 60000
        : null;
    const startToday =
      start != null &&
      tripClock({ timezone: clock.timezone }, new Date(start)).date ===
        clock.date;
    const calendarRole = entryDayRole(entry, clock.date, kind);
    let phase, label, sort;
    const started =
      start != null
        ? start < now.getTime()
        : calendarRole === "continuing" || calendarRole === "end";
    if (end != null && end > now.getTime() && started) {
      phase = "now";
      label = "Now";
      sort = start ?? -1;
    } else if (start != null && start >= minute && startToday) {
      phase = "later";
      label = timeLabel(start);
      sort = start;
    } else if (
      period &&
      end == null &&
      (calendarRole === "continuing" ||
        calendarRole === "end" ||
        (calendarRole === "start" &&
          start != null &&
          start < minute &&
          endDate &&
          endDate > clock.date))
    ) {
      phase = "now";
      label = "Ongoing";
      sort = start ?? -1;
    } else if (!period && startToday) {
      // A planned time passing does not mark an unvisited place as complete.
      phase = "earlier";
      label = timeLabel(start);
      sort = start;
    } else if (start == null && entry.date === clock.date) {
      if (period && end != null && end <= now.getTime()) continue;
      phase = "anytime";
      label = "Any time";
      sort = Number.MAX_SAFE_INTEGER;
    } else continue;
    const detail =
      phase === "earlier"
        ? "Still to visit"
        : phase === "now"
        ? kind === "stays"
          ? "Your stay"
          : kind === "transport"
            ? "In transit"
            : "In progress"
        : kind === "stays"
          ? "Check-in"
          : kind === "transport"
            ? "Departure"
            : "";
    rows.push({ entry, place, phase, label, detail, sort });
  }
  const rank = { now: 0, earlier: 1, later: 2, anytime: 3 };
  rows.sort(
    (a, b) =>
      rank[a.phase] - rank[b.phase] ||
      a.sort - b.sort ||
      a.entry.position - b.entry.position ||
      a.entry.id.localeCompare(b.entry.id),
  );
  return {
    ...clock,
    day:
      1 +
      Math.round(
        (Date.parse(clock.date) - Date.parse(snapshot.trip.start_date)) /
          86400000,
      ),
    rows,
  };
}
// ISO 4217 minor units; snapshot from SIX List One, published 2026-09-17.
export const CURRENCY_UNITS = Object.freeze({
  AED: 2,
  AFN: 2,
  ALL: 2,
  AMD: 2,
  AOA: 2,
  ARS: 2,
  AUD: 2,
  AWG: 2,
  AZN: 2,
  BAM: 2,
  BBD: 2,
  BDT: 2,
  BHD: 3,
  BIF: 0,
  BMD: 2,
  BND: 2,
  BOB: 2,
  BOV: 2,
  BRL: 2,
  BSD: 2,
  BTN: 2,
  BWP: 2,
  BYN: 2,
  BZD: 2,
  CAD: 2,
  CDF: 2,
  CHE: 2,
  CHF: 2,
  CHW: 2,
  CLF: 4,
  CLP: 0,
  CNY: 2,
  COP: 2,
  COU: 2,
  CRC: 2,
  CUP: 2,
  CVE: 2,
  CZK: 2,
  DJF: 0,
  DKK: 2,
  DOP: 2,
  DZD: 2,
  EGP: 2,
  ERN: 2,
  ETB: 2,
  EUR: 2,
  FJD: 2,
  FKP: 2,
  GBP: 2,
  GEL: 2,
  GHS: 2,
  GIP: 2,
  GMD: 2,
  GNF: 0,
  GTQ: 2,
  GYD: 2,
  HKD: 2,
  HNL: 2,
  HTG: 2,
  HUF: 2,
  IDR: 2,
  ILS: 2,
  INR: 2,
  IQD: 3,
  IRR: 2,
  ISK: 0,
  JMD: 2,
  JOD: 3,
  JPY: 0,
  KES: 2,
  KGS: 2,
  KHR: 2,
  KMF: 0,
  KPW: 2,
  KRW: 0,
  KWD: 3,
  KYD: 2,
  KZT: 2,
  LAK: 2,
  LBP: 2,
  LKR: 2,
  LRD: 2,
  LSL: 2,
  LYD: 3,
  MAD: 2,
  MDL: 2,
  MGA: 2,
  MKD: 2,
  MMK: 2,
  MNT: 2,
  MOP: 2,
  MRU: 2,
  MUR: 2,
  MVR: 2,
  MWK: 2,
  MXN: 2,
  MXV: 2,
  MYR: 2,
  MZN: 2,
  NAD: 2,
  NGN: 2,
  NIO: 2,
  NOK: 2,
  NPR: 2,
  NZD: 2,
  OMR: 3,
  PAB: 2,
  PEN: 2,
  PGK: 2,
  PHP: 2,
  PKR: 2,
  PLN: 2,
  PYG: 0,
  QAR: 2,
  RON: 2,
  RSD: 2,
  RUB: 2,
  RWF: 0,
  SAR: 2,
  SBD: 2,
  SCR: 2,
  SDG: 2,
  SEK: 2,
  SGD: 2,
  SHP: 2,
  SLE: 2,
  SOS: 2,
  SRD: 2,
  SSP: 2,
  STN: 2,
  SVC: 2,
  SYP: 2,
  SZL: 2,
  THB: 2,
  TJS: 2,
  TMT: 2,
  TND: 3,
  TOP: 2,
  TRY: 2,
  TTD: 2,
  TWD: 2,
  TZS: 2,
  UAH: 2,
  UGX: 0,
  USD: 2,
  USN: 2,
  UYI: 0,
  UYU: 2,
  UYW: 4,
  UZS: 2,
  VED: 2,
  VES: 2,
  VND: 0,
  VUV: 0,
  WST: 2,
  XAD: 2,
  XAF: 0,
  XCD: 2,
  XCG: 2,
  XOF: 0,
  XPF: 0,
  YER: 2,
  ZAR: 2,
  ZMW: 2,
  ZWG: 2,
});
export function currencyDigits(currency) {
  if (!Object.hasOwn(CURRENCY_UNITS, currency))
    throw new Error("Choose a supported three-letter ISO currency code.");
  return CURRENCY_UNITS[currency];
}
const LIMIT = 9_000_000_000_000;
export function decimalFraction(value, precision = 12) {
  const text = String(value).trim();
  if (
    !new RegExp(`^\\d+(?:\\.\\d{1,${precision}})?$`).test(text) ||
    text.length > 30
  )
    throw new Error("Enter a positive decimal number without commas.");
  const [whole, fraction = ""] = text.split(".");
  return { n: BigInt(whole + fraction), d: 10n ** BigInt(fraction.length) };
}
export function toMinor(value, currency) {
  const digits = currencyDigits(currency),
    f = decimalFraction(value);
  if ((f.n * 10n ** BigInt(digits)) % f.d !== 0n)
    throw new Error(`${currency} allows ${digits} decimal places.`);
  const n = Number((f.n * 10n ** BigInt(digits)) / f.d);
  if (!Number.isSafeInteger(n) || n > LIMIT)
    throw new Error("This amount is too large.");
  return n;
}
export function minorDecimal(minor, currency) {
  const digits = currencyDigits(currency),
    n = BigInt(minor),
    sign = n < 0n ? "-" : "",
    abs = n < 0n ? -n : n;
  const text = abs.toString().padStart(digits + 1, "0");
  return (
    sign + (digits ? `${text.slice(0, -digits)}.${text.slice(-digits)}` : text)
  );
}
export function money(minor, currency) {
  const digits = currencyDigits(currency),
    n = BigInt(minor),
    scale = 10n ** BigInt(digits);
  const whole = n / scale,
    fraction = ((n < 0n ? -n : n) % scale).toString().padStart(digits, "0");
  // Format the integer as BigInt, then insert the exact fraction. Avoid float
  // formatting even when a large but valid ledger total approaches MAX_SAFE_INTEGER.
  return new Intl.NumberFormat("en", {
    style: "currency",
    currency,
    minimumFractionDigits: currencyDigits(currency),
    maximumFractionDigits: currencyDigits(currency),
  })
    .formatToParts(n < 0n && whole === 0n ? -0 : whole)
    .map((part) => (part.type === "fraction" ? fraction : part.value))
    .join("");
}
export function sumMinor(values) {
  const total = values.reduce((sum, value) => sum + BigInt(value), 0n);
  const number = Number(total);
  if (!Number.isSafeInteger(number))
    throw new Error(
      "This ledger exceeds the supported total. Do not settle from a rounded balance.",
    );
  return number;
}
export const tripCurrency = (trip) => trip.display_currency || trip.currency;
export function validateInrRate(value) {
  const text = String(value ?? "").trim(),
    f = decimalFraction(text);
  if (f.n <= 0n || f.n > f.d * 1_000_000_000n)
    throw new Error(
      "Enter an INR conversion rate greater than zero and no more than 1,000,000,000.",
    );
  return text;
}
function inrQuote(trip, currency) {
  if (currency === "INR") return { n: 1n, d: 1n };
  const value =
    currency === trip.currency ? trip.inr_rate : trip.display_inr_rate;
  if (!value)
    throw new Error(
      `Set the INR conversion rate for ${currency} in Edit trip.`,
    );
  return decimalFraction(validateInrRate(value));
}
// Convert display values with integer fractions; stored ledger values stay intact.
export function tripAmount(minor, trip, currency = tripCurrency(trip)) {
  if (currency === trip.currency) {
    const result = Number(minor);
    if (!Number.isSafeInteger(result))
      throw new Error("The amount is too large.");
    return result;
  }
  const from = inrQuote(trip, trip.currency),
    to = inrQuote(trip, currency);
  const value = BigInt(minor),
    sign = value < 0n ? -1n : 1n;
  const n =
    value * sign * from.n * to.d * 10n ** BigInt(currencyDigits(currency));
  const d = from.d * to.n * 10n ** BigInt(currencyDigits(trip.currency));
  const result = Number(sign * ((2n * n + d) / (2n * d)));
  if (!Number.isSafeInteger(result))
    throw new Error("The converted amount is too large.");
  return result;
}
export function tripMoney(minor, trip, currency = tripCurrency(trip)) {
  return money(
    currency === trip.currency ? minor : tripAmount(minor, trip, currency),
    currency,
  );
}
// Expense rates are frozen at the ledger's supported 12-decimal precision.
export function tripEntryRate(trip) {
  if (tripCurrency(trip) === trip.currency) return "1";
  const from = inrQuote(trip, tripCurrency(trip)),
    to = inrQuote(trip, trip.currency);
  const n = from.n * to.d * 1_000_000_000_000n,
    d = from.d * to.n;
  const rounded = (2n * n + d) / (2n * d);
  const text =
    `${rounded / 1_000_000_000_000n}.${(rounded % 1_000_000_000_000n).toString().padStart(12, "0")}`.replace(
      /\.?0+$/,
      "",
    );
  return validateInrRate(text);
}
export function allocateMinor(total, inputs) {
  const ids = Object.keys(inputs).sort(),
    weights = ids.map((id) => BigInt(inputs[id]));
  const sum = weights.reduce((s, weight) => s + weight, 0n);
  if (!ids.length || sum <= 0n || weights.some((weight) => weight < 0n))
    throw new Error("Choose positive shares for this amount.");
  const rows = ids.map((user_id, i) => ({
    user_id,
    amount_minor: Number((BigInt(total) * weights[i]) / sum),
    remainder: (BigInt(total) * weights[i]) % sum,
  }));
  let remaining = total - rows.reduce((s, row) => s + row.amount_minor, 0);
  [...rows]
    .sort((a, b) =>
      a.remainder === b.remainder
        ? a.user_id.localeCompare(b.user_id)
        : a.remainder > b.remainder
          ? -1
          : 1,
    )
    .forEach((row) => {
      if (remaining > 0) {
        row.amount_minor++;
        remaining--;
      }
    });
  return rows.map(({ user_id, amount_minor }) => ({ user_id, amount_minor }));
}
export function convertMinor(
  originalMinor,
  originalCurrency,
  baseCurrency,
  rate,
) {
  const f = decimalFraction(rate);
  if (f.n <= 0n)
    throw new Error("The conversion rate must be greater than zero.");
  if (f.n > f.d * 1_000_000_000n)
    throw new Error("The conversion rate is too large.");
  if (originalCurrency === baseCurrency && f.n !== f.d)
    throw new Error("Use a rate of 1 for the trip currency.");
  const n =
    BigInt(originalMinor) * f.n * 10n ** BigInt(currencyDigits(baseCurrency));
  const d = f.d * 10n ** BigInt(currencyDigits(originalCurrency));
  const result = Number((n * 2n + d) / (2n * d));
  if (!Number.isSafeInteger(result) || result > LIMIT || result < 1)
    throw new Error(
      "Converted expense must be positive and within the supported amount.",
    );
  return result;
}
export function splitExpense(total, method, inputs, currency) {
  const ids = Object.keys(inputs).sort();
  if (!ids.length || ids.length > 100 || total <= 0)
    throw new Error("Select at least one participant and a positive amount.");
  if (method === "exact") {
    const shares = ids.map((user_id) => ({
      user_id,
      amount_minor: toMinor(inputs[user_id], currency),
    }));
    if (shares.reduce((s, v) => s + v.amount_minor, 0) !== total)
      throw new Error("Exact shares must add up to the converted total.");
    return shares;
  }
  if (!["equal", "percentage"].includes(method))
    throw new Error("Choose a supported split method.");
  const weights = ids.map((id) => {
    if (method === "equal") return 1n;
    const f = decimalFraction(inputs[id], 6);
    return (f.n * 1_000_000n) / f.d;
  });
  const sum = weights.reduce((s, w) => s + w, 0n);
  if (!sum || (method === "percentage" && sum !== 100_000_000n))
    throw new Error("Percentages must add up to 100.");
  return allocateMinor(
    total,
    Object.fromEntries(ids.map((id, i) => [id, weights[i]])),
  );
}

export function balances(expenses, settlements, participants) {
  const result = Object.fromEntries(participants.map((p) => [p.user_id, 0n]));
  for (const e of expenses.filter((e) => !e.deleted)) {
    result[e.payer_id] = (result[e.payer_id] || 0n) + BigInt(e.base_minor);
    for (const s of e.splits)
      result[s.user_id] = (result[s.user_id] || 0n) - BigInt(s.amount_minor);
  }
  for (const s of settlements.filter((s) => !s.deleted)) {
    result[s.from_id] = (result[s.from_id] || 0n) + BigInt(s.amount_minor);
    result[s.to_id] = (result[s.to_id] || 0n) - BigInt(s.amount_minor);
  }
  return Object.fromEntries(
    Object.entries(result).map(([id, value]) => [id, sumMinor([value])]),
  );
}
export function simplifyBalances(balance) {
  const debt = Object.entries(balance)
    .filter(([, v]) => v < 0)
    .map(([id, v]) => ({ id, amount: -v }));
  const credit = Object.entries(balance)
    .filter(([, v]) => v > 0)
    .map(([id, v]) => ({ id, amount: v }));
  const sort = (a, b) => b.amount - a.amount || a.id.localeCompare(b.id);
  if (
    debt.reduce((s, r) => s + BigInt(r.amount), 0n) !==
    credit.reduce((s, r) => s + BigInt(r.amount), 0n)
  )
    throw new Error(
      "Balances do not reconcile. Reload the trip before settling.",
    );
  const transfers = [];
  while (debt.length && credit.length) {
    debt.sort(sort);
    credit.sort(sort);
    const amount_minor = Math.min(debt[0].amount, credit[0].amount);
    transfers.push({ from_id: debt[0].id, to_id: credit[0].id, amount_minor });
    debt[0].amount -= amount_minor;
    credit[0].amount -= amount_minor;
    if (!debt[0].amount) debt.shift();
    if (!credit[0].amount) credit.shift();
  }
  return transfers;
}
export function googlePlaceUrl(place) {
  const query = [place.title, place.address].map(value => String(value || "").trim()).filter(Boolean).join(" ");
  return query ? `https://www.google.com/maps/search/?${new URLSearchParams({ api: "1", query })}` : "";
}
export function googleNavigationUrl(place) {
  // Open the named listing rather than a provider-dependent coordinate pin.
  // Coordinates remain available to the app's own maps and PDF screenshots.
  return googlePlaceUrl(place);
}
export function googleRouteUrls(places) {
  const stops = places.map(p => [p.title, p.address].filter(Boolean).join(" ").trim());
  if (!stops.length) return [];
  if (stops.length === 1) return [googlePlaceUrl(places[0])];
  const out = [];
  // Three intermediate stops works on mobile browsers. Overlap endpoints across legs.
  for (let i = 0; i < stops.length - 1; i += 4) {
    const part = stops.slice(i, i + 5);
    out.push(
      `https://www.google.com/maps/dir/?${new URLSearchParams({ api: "1", origin: part[0], destination: part.at(-1), ...(part.length > 2 ? { waypoints: part.slice(1, -1).join("|") } : {}) })}`,
    );
  }
  return out;
}
export function validateFile(file) {
  const extension = file.name.split(".").at(-1).toLowerCase(),
    type = FILE_TYPES[extension];
  if (!type || (file.type && file.type !== type))
    throw new Error("Choose a PDF, DOCX, JPEG, or PNG file.");
  if (!file.size || file.size > MAX_FILE_SIZE)
    throw new Error("Choose a non-empty file up to 10 MB.");
  return type;
}
export function inferCategory(text) {
  const t = text.toLowerCase();
  return /cafe|café|restaurant|lunch|dinner|breakfast|coffee|eat/.test(t)
    ? "food"
    : /shop|market|mall/.test(t)
      ? "shopping"
      : /train|flight|airport|bus|transfer/.test(t)
        ? "transport"
        : /hotel|hostel|check.in|stay/.test(t)
          ? "stays"
          : /park|hike|beach|forest|garden/.test(t)
            ? "attractions"
            : /bar|club|night/.test(t)
              ? "other"
              : "attractions";
}
export function parseItinerary(text, start, end) {
  const days = datesBetween(start, end),
    rows = [],
    warnings = [];
  let date = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const iso = line.match(/^(\d{4}-\d{2}-\d{2})(?:\s|$)/),
      day = line.match(/^day\s+(\d+)\b[:\s-]*(.*)$/i);
    if (day) {
      date = days[Number(day[1]) - 1] || null;
      if (!date)
        warnings.push(
          `“${line}” is outside the trip dates; assign its activities manually.`,
        );
      if (day[2])
        rows.push({
          title: day[2],
          date,
          time: "",
          category: inferCategory(day[2]),
          notes: `Source heading: ${line}`,
        });
      continue;
    }
    let title = line;
    if (iso) {
      date = days.includes(iso[1]) ? iso[1] : null;
      if (!date) warnings.push(`Check the date in “${line}”.`);
      title = line.slice(iso[0].length).trim();
      if (!title) continue;
    }
    if (/\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/.test(title))
      warnings.push(`Ambiguous date kept as text: “${title}”.`);
    const timeMatch = title.match(/^(\d{1,2}):(\d{2})\s*(am|pm)?\s*[-–:]?\s*/i);
    let time = "";
    if (timeMatch) {
      let h = Number(timeMatch[1]),
        m = Number(timeMatch[2]);
      if (timeMatch[3])
        h = (h % 12) + (timeMatch[3].toLowerCase() === "pm" ? 12 : 0);
      if (h < 24 && m < 60 && (!timeMatch[3] || Number(timeMatch[1]) <= 12)) {
        time = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
        title = title.slice(timeMatch[0].length);
      }
    }
    title = title.replace(/^[•*\-]\s*/, "");
    rows.push({
      title: title || line,
      date,
      time,
      category: inferCategory(title),
      notes: "",
    });
  }
  if (!rows.length)
    warnings.push(
      "No selectable text found. Scanned PDFs need manual entry; OCR is not included.",
    );
  return { rows, warnings: [...new Set(warnings)], sourceText: text };
}
export function distance(a, b) {
  const rad = (x) => (x * Math.PI) / 180;
  const v =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) *
      Math.cos(rad(b.lat)) *
      Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(v), Math.sqrt(1 - v));
}
export function guidedDraft(places, entries, start, end, pace) {
  const max = { relaxed: 2, balanced: 3, packed: 5 }[pace];
  if (!max) throw new Error("Choose a planning pace.");
  const scheduled = new Set(
    entries.filter((e) => e.date).map((e) => e.place_id),
  );
  const pool = places
    .filter((p) => !scheduled.has(p.id))
    .sort((a, b) => a.title.localeCompare(b.title));
  const draft = [],
    times =
      max === 2
        ? ["10:00", "15:00"]
        : max === 3
          ? ["09:00", "13:00", "17:00"]
          : ["08:00", "10:30", "13:00", "15:30", "18:00"];
  let last = null;
  for (const date of datesBetween(start, end)) {
    const existing = entries.filter((e) => e.date === date).length;
    last =
      places.find(
        (p) => p.id === entries.filter((e) => e.date === date).at(-1)?.place_id,
      ) || null;
    for (let slot = existing; slot < max && pool.length; slot++) {
      if (last?.lat != null)
        pool.sort(
          (a, b) =>
            (a.lat == null ? Infinity : distance(last, a)) -
              (b.lat == null ? Infinity : distance(last, b)) ||
            a.title.localeCompare(b.title),
        );
      const place = pool.shift();
      draft.push({
        place_id: place.id,
        title: place.title,
        category: place.category,
        date,
        time: times[slot],
        duration: 90,
        notes:
          "Suggested slot — check opening hours, bookings, and travel time.",
        lat: place.lat,
      });
      last = place;
    }
  }
  return { rows: draft, remaining: pool.length };
}
