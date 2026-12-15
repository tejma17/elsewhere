const transitions = new WeakMap();
const CARD_SELECTOR =
  ".trip-card, .place-card, .document-card, .ongoing-trip-card, .day, .panel, .how-chapter";
const MOTION_WINDOW = 600;
const itineraryStates = new WeakMap();

export function animateItineraryChanges(root, scope) {
  if (!scope) return;
  const entries = [...root.querySelectorAll(".journal-day-list .entry[data-entry]")];
  const current = new Map(entries.map((entry) => [entry.dataset.entry, entry.classList.contains("visited")]));
  const previous = itineraryStates.get(root);
  itineraryStates.set(root, { scope, entries: current });
  if (!previous || previous.scope !== scope || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  for (const entry of entries) {
    const id = entry.dataset.entry;
    if (!previous.entries.has(id)) entry.classList.add("entry-added");
    else if (previous.entries.get(id) !== current.get(id))
      entry.classList.add(current.get(id) ? "entry-completed" : "entry-restored");
  }
}

// Continue an entrance across data redraws instead of replaying it on every edit.
export function animatePageChange(root, { pageKey, viewKey }) {
  const main = root.querySelector("#main");
  if (!main) return;

  const now = performance.now();
  let transition = transitions.get(root);
  const pageChanged = !transition || transition.pageKey !== pageKey;
  if (pageChanged || transition.viewKey !== viewKey) {
    transition = { pageKey, viewKey, startedAt: now, pageChanged };
    transitions.set(root, transition);
  }

  const elapsed = now - transition.startedAt;
  if (
    elapsed >= MOTION_WINDOW ||
    matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return;

  // Trip cover art spans the header, so fade its content area independently.
  const content =
    (transition.pageChanged
      ? main.querySelector(".workspace-content")
      : main.querySelector(".workspace-body")) || main;
  content.classList.add("page-arrive");
  content.style.setProperty("--page-arrive-delay", `${-elapsed}ms`);

  const cards = [...content.querySelectorAll(CARD_SELECTOR)].filter((card) => {
    const parentCard = card.parentElement.closest(CARD_SELECTOR);
    return !parentCard || !content.contains(parentCard);
  });
  cards.slice(0, 12).forEach((card, index) => {
    card.classList.add("card-arrive");
    card.style.setProperty(
      "--card-arrive-delay",
      `${20 + Math.min(index * 24, 160) - elapsed}ms`,
    );
  });
}
