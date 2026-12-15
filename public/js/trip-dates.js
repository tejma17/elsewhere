import { validDate } from "./domain.js";

export const defaultTripDate = (trip, preferred = "") =>
  validDate(preferred) ? preferred : validDate(trip?.start_date) ? trip.start_date : "";

// Optional dates stay optional. Opening an empty calendar starts at this trip,
// including inputs created later by the itinerary review editor.
export function bindTripDates(form, getTrip) {
  form.addEventListener("focusin", ({ target }) => {
    if (target.type !== "date" || target.value || target.disabled) return;
    const name = target.name || target.dataset?.key || "";
    const related = /arrival|end/.test(name)
      ? form.elements.departure_date?.value || form.elements.date?.value || form.elements.start_date?.value
      : "";
    const date = defaultTripDate(getTrip(), related);
    if (!date) return;
    target.value = date;
    target.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
