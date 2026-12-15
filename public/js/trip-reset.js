// Shared descriptions keep destructive actions explicit in settings and review.
export const TRIP_RESETS = {
  itinerary: {
    title: "Reset itinerary",
    description:
      "Remove every scheduled and unscheduled visit, stay, transport connection and day note. Saved places, documents and expenses stay available.",
    label: "Reset itinerary",
  },
  places: {
    title: "Remove all places",
    description:
      "Remove all saved places and their itinerary visits, stays and transport connections. Day notes, documents and expenses stay available.",
    label: "Remove all places",
  },
  all: {
    title: "Clear all trip content",
    description:
      "Clear the itinerary, saved places, checklist and day notes. Remove documents from the trip and start expenses and balances from zero. Trip details, cover, participants and invitation settings stay.",
    label: "Clear trip content",
  },
};

export function resetCounts(s) {
  return {
    checklist: (s.checklist || []).filter(row => !row.deleted).length,
    entries: s.entries.filter((row) => !row.deleted).length,
    places: s.places.filter((row) => !row.deleted).length,
    transports: (s.transports || []).filter((row) => !row.deleted).length,
    documents: s.documents.filter((row) => !row.removed_from_trip).length,
    expenses: s.expenses.filter((row) => !row.deleted).length,
    settlements: s.settlements.filter((row) => !row.deleted).length,
  };
}

// Sample-workspace optimistic guard. The connected service uses a server revision.
export function demoResetToken(s) {
  return JSON.stringify([
    s.trip,
    s.days,
    s.places,
    s.entries,
    s.transports,
    s.documents,
    s.document_links,
    s.expenses,
    s.settlements,
    s.checklist,
  ]);
}
