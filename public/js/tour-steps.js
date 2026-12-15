// Show complete features in the normal UI using temporary demo records.
// Avoid explaining individual create/edit buttons; no controls save real data.
const feature = (id, topic, view, target, title, text, options = {}) => ({
  id,
  topic,
  view,
  target,
  title,
  text,
  ...options,
});

export function siteTourSteps() {
  return [
    feature(
      "trip-library",
      "start",
      "trips",
      ".trip-card",
      "Your trip collection",
      "Keep trip dates, status and costs together. Start your own plan, join friends with a code, and archive trips after travelling.",
    ),
  ];
}
export function tripTourSteps() {
  return [
    feature(
      "trip-workspace",
      "essentials",
      "itinerary",
      ".workspace-tabs",
      "Everything for one trip",
      "The itinerary, places, documents, expenses and people live in one shared workspace. You don’t need separate notes for each part.",
    ),
    feature(
      "daily-plan",
      "itinerary",
      "itinerary",
      '.day:not([data-day="unscheduled"]) .entry',
      "Your day-by-day plan",
      "Stops keep their times, notes, categories and visit status with the day. Reorder the plan as needed and tick off places as you go.",
    ),
    feature(
      "stay",
      "journeys",
      "itinerary",
      ".day-stay",
      "Stays belong to the day",
      "Check-in and checkout appear in the day's sequence, alongside travel and places. Your booking stays attached to the hotel.",
    ),
    feature(
      "transport",
      "journeys",
      "itinerary",
      ".transport-connector",
      "Transport between stops",
      "Journeys sit between the relevant stops, with departure and arrival details, timezones and a linked ticket. Overnight connections can span days.",
    ),
    feature(
      "planning-methods",
      "inspiration",
      "itinerary",
      ".journal-tools .tool-actions",
      "Different ways to plan",
      "Build the days yourself, connect your AI with MCP, or use a prompt to plan and import its reply. Review imported suggestions before saving.",
    ),
    feature(
      "video-import",
      "inspiration",
      "itinerary",
      ".itinerary-import-hint",
      "Plan from YouTube or Instagram",
      "Use a transcript or description with the supplied AI prompt. It fits your trip dates, budget and pace; extra suggestions stay in Ideas.",
    ),
    feature(
      "route",
      "map",
      "itinerary",
      [".journal-map-card", ".journal-map-mobile"],
      "See the route",
      "Optional maps connect numbered stops for each day. Pins and navigation help with the route; connecting lines show order, not travel times.",
    ),
    feature(
      "documents",
      "documents",
      "documents",
      ".document-card",
      "Tickets, bookings and IDs together",
      "Files stay in the uploader’s Google Drive and can link to stays or journeys. They’re trip-shared by default; Keep private limits a file to its uploader.",
    ),
    feature(
      "invite-contributors",
      "people",
      "people",
      ".settings-sharing-column > .panel:first-child",
      "Invite contributors",
      "Friends join immediately with this code after Google sign-in. Contributors can edit the trip. Rotate or disable the code to stop new joins.",
      { manualOnly: true },
    ),
    feature(
      "share-read-only",
      "people",
      "people",
      ".settings-sharing-column > .panel:last-child",
      "Share a read-only itinerary",
      "Anyone with this link can view the itinerary and map. Joining needs approval. Guests stay read-only; documents, expenses and participant details remain private.",
      { manualOnly: true },
    ),
    feature(
      "shared-costs",
      "expenses",
      "expenses",
      ".expense-layout > div > .panel",
      "One shared expense record",
      "See who paid and who shares each cost. Equal, exact and percentage splits feed the balances automatically; the trip uses one currency.",
    ),
    feature(
      "settlements",
      "expenses",
      "expenses",
      ".expense-layout > aside > .panel:nth-child(2)",
      "Settle with fewer transfers",
      "Simplify suggests fewer payments while preserving everyone’s balance. Pay outside the app, then record the settlement. Only its two parties can reverse it.",
    ),
    feature(
      "category-chart",
      "expenses",
      "expenses",
      ".story-category-layout",
      "Spending by category",
      "Charts show where the money went: stays, food, transport, shopping and more. Switch between the whole trip and your own share.",
      { expenseTab: "stories" },
    ),
  ];
}
