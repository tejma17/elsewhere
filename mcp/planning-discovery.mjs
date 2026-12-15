import { planningGuide, mcpWorkflow } from "./planning-guide.mjs";

export const discoveryFields = ["destination", "timing", "group", "origin", "outbound_return", "budget", "travel_style", "stays", "food", "interests"];

// A stateless, read-only planning brief. The host supplies facts the traveller
// actually gave, not their chat history. Nothing is persisted during discovery.
export function planTripDiscovery(input = {}, existingTrip = null) {
  const known = Object.fromEntries(discoveryFields
    .filter((field) => typeof input[field] === "string" && input[field].trim())
    .map((field) => [field, input[field].trim()]));
  if (existingTrip) {
    known.destination ||= existingTrip.destinations || "";
    known.timing ||= `${existingTrip.start_date} to ${existingTrip.end_date} (${existingTrip.timezone})`;
  }
  const skipped = new Set((input.skipped || []).filter((field) => discoveryFields.includes(field)));
  const missing = discoveryFields.filter((field) => !known[field] && !skipped.has(field));
  const needs = (field) => missing.includes(field);
  const questions = [];
  const ask = (fields, question) => {
    const unanswered = fields.filter(needs);
    if (unanswered.length) questions.push({ fields: unanswered, question });
  };
  ask(["destination", "timing"], needs("destination") && needs("timing")
    ? "Where would you like to go, and what dates or how many days do you have? Flexible dates are fine."
    : needs("destination") ? "Where would you like to go? You can also ask for destination suggestions."
    : "What dates or how many days do you have? Include travel days if they’re part of that time. Flexible dates are fine.");
  ask(["group"], "How many people are travelling, and is this solo, a couple, friends or family? Mention any practical needs that affect the route or pace.");
  ask(["origin", "outbound_return"], needs("origin") && needs("outbound_return")
    ? "Where will you start and return to? Are those journeys booked, or would you like suitable travel options?"
    : needs("origin") ? "Which city will you start from and return to?"
    : "Are your outbound and return journeys booked, or would you like suitable travel options? Share arrival/departure times if known.");
  ask(["budget", "travel_style"], needs("budget") && needs("travel_style")
    ? "What budget and currency should I work with—per person or for the group—and do you prefer budget, comfortable or luxury travel, at a relaxed or busy pace?"
    : needs("budget") ? "What budget and currency should I work with? Is that per person or for the group, and does it include getting there and back?"
    : "What level of comfort and pace suits you: budget, comfortable or luxury, and relaxed, balanced or busy?");
  ask(["stays"], "Have you booked any stays? If so, which areas and nights? Otherwise, what kind of stay should I suggest? No booking reference numbers needed.");
  ask(["food", "interests"], needs("food") && needs("interests")
    ? "Any vegetarian, vegan or other food preferences, and what would you most like to see or do? Mention must-sees or things to avoid."
    : needs("food") ? "Any vegetarian, vegan or other food preferences I should account for when suggesting meals?"
    : "What would you most like to see or do? Mention must-sees, interests or things to avoid.");

  const draftRequested = input.draft_with_assumptions === true;
  // An open destination search is a valid answer; absence is a missing fact.
  const askFirst = questions.length > 0 && (!draftRequested || needs("destination"));
  const next = askFirst ? questions.slice(0, draftRequested ? 1 : 3) : [];
  return {
    workflow_version: "2.0",
    stage: askFirst ? "ask_questions" : missing.length || skipped.size ? "draft_with_assumptions" : "ready_to_research",
    known_preferences: known,
    questions: next,
    remaining_fields: missing.filter((field) => !next.some((q) => q.fields.includes(field))),
    deferred_fields: [...skipped].filter((field) => !known[field]),
    next_action: askFirst
      ? "Present these questions with the host's native interactive question/form tool when available, using suitable date inputs, choice buttons, multi-select or short fields. Adapt choices to known details; allow undecided, custom answers and skipping. If native controls are unavailable, ask short chat questions; do not simulate clickable controls with HTML or a question-and-answer transcript. Wait for the traveller's answers before drafting a day-by-day itinerary; never answer on their behalf. Reuse facts already given; adapt wording and omit anything already answered. Choose transport follow-ups from the actual route, season, budget and comfort, never a fixed brand or vehicle type. On the next call include the known answers. Undecided, no booking, and explicit preferences to skip are valid; do not silently substitute your own answers."
      : "Research and draft the plan using the known preferences. Label unresolved choices and assumptions; do not invent dates, group details, bookings, meal preferences or services. Include supported outstanding bookings and preparation in a priority-ordered checklist; dates are optional and reminders need agreement. A draft is not a saved itinerary.",
    ...(askFirst ? {} : { instructions: planningGuide, saving_reference: mcpWorkflow }),
    ...(existingTrip ? { existing_trip: { id: existingTrip.id, start_date: existingTrip.start_date, end_date: existingTrip.end_date, timezone: existingTrip.timezone }, save_constraint: "Keep the existing trip calendar unless the traveller explicitly asks to change it." } : {}),
    capabilities: { saves_data: false, live_travel_search: false, host_research_tools_needed: true, exact_dates_optional_for_planning: true, create_trip_requires_dates: true },
  };
}
