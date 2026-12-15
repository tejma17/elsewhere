import { datesBetween, validDate } from "./domain.js";

// Imported journeys can use the days of their stops without asking for dates
// again. Keep explicit dates, and leave wholly unscheduled journeys undated.
export function resolvePlanLegDates(leg, rows) {
  const from = rows.find((row) => row.client_id === leg.from),
    to = rows.find((row) => row.client_id === leg.to);
  return {
    ...leg,
    departure_date:
      leg.departure_date ||
      (from?.category === "stays" ? to?.date || from?.date : from?.date) ||
      leg.arrival_date || to?.date || null,
    arrival_date:
      leg.arrival_date || to?.date || leg.departure_date || from?.date || null,
  };
}
const addDays = (date, count) =>
  new Date(Date.parse(`${date}T12:00:00Z`) + count * 86400000)
    .toISOString()
    .slice(0, 10);
export function planCalendar(data, trip, warnings = new Set()) {
  const defaults = datesBetween(trip.start_date, trip.end_date),
    explicit = [];
  const parse = (value, label) => {
    if (value == null || value === "") return null;
    if (typeof value !== "string" || !validDate(value))
      throw new Error(`${label} must be an actual YYYY-MM-DD date or null.`);
    explicit.push(value);
    return value;
  };
  const start = parse(data?.start_date, "Trip start date"),
    end = parse(data?.end_date, "Trip end date");
  const stops = Array.isArray(data) ? data : data?.stops;
  for (const [i, stop] of (stops || []).entries())
    for (const key of ["date", "end_date"])
      parse(stop?.[key], `Stop ${i + 1} ${key}`);
  for (const [i, leg] of (Array.isArray(data?.transports)
    ? data.transports
    : []
  ).entries())
    for (const key of ["departure_date", "arrival_date"])
      parse(leg?.[key], `Connection ${i + 1} ${key}`);
  if (start && end && end < start)
    throw new Error("Trip end date must be on or after its start date.");
  const actual = explicit.length > 0;
  const basis =
    start ||
    explicit.filter((d) => d !== end).sort()[0] ||
    (end ? addDays(end, 1 - defaults.length) : trip.start_date);
  const resolved = [];
  return {
    resolve(value, day, label) {
      let date = value == null || value === "" ? null : value;
      if (!date && day != null && day !== "") {
        if (!Number.isInteger(day) || day < 1 || day > 366)
          warnings.add(
            `${label} needs a valid trip day. Assign its date below.`,
          );
        else if (actual) date = addDays(basis, day - 1);
        else date = defaults[day - 1] || null;
      }
      if (date) resolved.push(date);
      return date;
    },
    proposal() {
      if (!actual) return null;
      const all = [...explicit, ...resolved];
      if (!start && !end && all.every((date) => date >= trip.start_date && date <= trip.end_date))
        return null;
      if (start && !end && explicit.every((d) => d === start))
        all.push(addDays(start, defaults.length - 1));
      const start_date = all.sort()[0],
        end_date = all.at(-1);
      datesBetween(start_date, end_date);
      return start_date === trip.start_date && end_date === trip.end_date
        ? null
        : { start_date, end_date };
    },
  };
}
