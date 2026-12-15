// Native details keep journeys keyboard accessible; this state only remembers
// disclosure choices across shared-data redraws. No trip records are changed.
const optionRoots = new WeakSet();
function mountViewOptions(root) {
  if (!root.addEventListener || optionRoots.has(root)) return;
  optionRoots.add(root);
  root.addEventListener("click", event => {
    for (const menu of root.querySelectorAll(".itinerary-view-options[open]")) {
      const picked = menu.contains(event.target) && event.target.closest("button[data-action]");
      if (!menu.contains(event.target) || picked) menu.open = false;
      if (picked) menu.querySelector("summary")?.focus({ preventScroll: true });
    }
  });
  root.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    const menu = event.target.closest?.(".itinerary-view-options[open]");
    if (!menu) return;
    menu.open = false;
    menu.querySelector("summary")?.focus();
    event.preventDefault();
  });
}
export function mountItineraryFlow(root, state) {
  mountViewOptions(root);
  const details = [...root.querySelectorAll(".itinerary-view details[data-transport-key]")];
  const button = root.querySelector('[data-action="toggle-transport-details"]');
  const refresh = () => {
    if (!button) return;
    const allOpen = details.length > 0 && details.every((node) => node.open);
    button.textContent = allOpen ? "Collapse transport" : "Expand transport";
    button.setAttribute("aria-expanded", String(allOpen));
  };
  for (const node of details) node.addEventListener("toggle", () => {
    if (!node.isConnected) return;
    if (node.open) state.expandedTransports.add(node.dataset.transportKey);
    else state.expandedTransports.delete(node.dataset.transportKey);
    refresh();
  });
  refresh();
}

export function toggleTransportDetails(root, state) {
  const details = [...root.querySelectorAll(".itinerary-view details[data-transport-key]")];
  const open = details.some((node) => !node.open);
  for (const node of details) {
    node.open = open;
    if (open) state.expandedTransports.add(node.dataset.transportKey);
    else state.expandedTransports.delete(node.dataset.transportKey);
  }
  const button = root.querySelector('[data-action="toggle-transport-details"]');
  if (button) { button.textContent = open ? "Collapse transport" : "Expand transport"; button.setAttribute("aria-expanded", String(open)); }
}
