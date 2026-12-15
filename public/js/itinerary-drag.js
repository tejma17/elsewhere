import { planEntryMove } from "./domain.js";

export function installItineraryDrag({
  getSnapshot,
  openDay,
  onMove,
  onError,
  document: doc = document,
}) {
  let drag = null,
    hoverTimer = null,
    hoverDay = null,
    busy = false;
  const win = doc.defaultView;
  const animations = new Map();
  const previewRoutes = new Set();
  // FLIP keeps the existing rows interactive, and only animates their displacement.
  const animateLayout = (change) => {
    const reduced = win.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const rows = [...doc.querySelectorAll(".day-route > :not(.dragging):not(.itinerary-drop-slot)")];
    const before = new Map(reduced ? [] : rows.map(row => [row, row.getBoundingClientRect()]));
    for (const animation of animations.values()) animation.cancel();
    animations.clear();
    change();
    for (const [row, rect] of before) {
      if (!row.isConnected || !rect.height || !row.animate) continue;
      const next = row.getBoundingClientRect();
      const x = rect.left - next.left, y = rect.top - next.top;
      if (!next.height || Math.abs(x) + Math.abs(y) < 1) continue;
      const animation = row.animate([
        { transform: `translate(${x}px, ${y}px)` },
        { transform: "translate(0, 0)" },
      ], { duration: 220, easing: "cubic-bezier(.2,.8,.2,1)" });
      animations.set(row, animation);
      animation.onfinish = () => {
        if (animations.get(row) === animation) animations.delete(row);
      };
    }
  };
  const highlights = () =>
    doc
      .querySelectorAll(".drop-ready,.drag-over")
      .forEach((el) => el.classList.remove("drop-ready", "drag-over"));
  const cancelHover = () => {
    clearTimeout(hoverTimer);
    hoverTimer = null;
    hoverDay = null;
  };
  const clearPreviewRoutes = () => {
    for (const route of previewRoutes) if (!route.children.length) route.remove();
    previewRoutes.clear();
  };
  const finish = (commit = false) => {
    cancelHover();
    highlights();
    const source = drag;
    if (source) {
      win.cancelAnimationFrame(source.frame);
      animateLayout(() => {
        if (commit && source.slot.isConnected && source.entry.isConnected)
          source.slot.replaceWith(source.entry);
        source.slot.remove();
        source.entry.classList.remove("dragging", "drag-source-hidden");
        clearPreviewRoutes();
      });
    }
    doc.body.classList.remove("itinerary-dragging");
    drag = null;
  };
  const targetDay = (event) => {
    const day = event.target.closest(".day[data-day]"),
      date = day?.dataset.day;
    return drag &&
      day &&
      (date === "unscheduled" ||
        (date >= drag.snapshot.trip.start_date &&
          date <= drag.snapshot.trip.end_date))
      ? day
      : null;
  };
  const beforeEntry = (event, day) => {
    const entries = [...day.querySelectorAll('.entry[data-stage="start"]:not(.dragging)')];
    return entries.find(entry => {
      // Layout coordinates stay steady while a previous FLIP animation is running.
      const parent = entry.offsetParent;
      const top = parent
        ? parent.getBoundingClientRect().top + parent.clientTop + entry.offsetTop
        : entry.getBoundingClientRect().top;
      return event.clientY < top + entry.offsetHeight / 2;
    })?.dataset.entry || null;
  };
  const activatePreview = () => {
    if (!drag || !drag.entry.isConnected || drag.slot.isConnected) return;
    drag.entry.before(drag.slot);
    drag.entry.classList.add("drag-source-hidden");
  };
  const preview = (day, before) => {
    if (day.classList.contains("collapsed")) return;
    activatePreview();
    let route = day.querySelector(".day-route");
    if (!route) {
      const body = day.querySelector(".day-body > div");
      if (!body) return;
      route = doc.createElement("div");
      route.className = "day-route";
      body.insertBefore(route, body.querySelector(":scope > .day-stay-context, :scope > .day-add"));
      previewRoutes.add(route);
    }
    const target = [...route.children].find(row => row.dataset.entry === before) || null;
    const next = drag.slot.nextElementSibling;
    if (drag.slot.parentElement === route && (target ? next === target : !next)) return;
    animateLayout(() => route.insertBefore(drag.slot, target));
  };
  doc.addEventListener("dragstart", (event) => {
    const entry = event.target.closest(
        '.entry[data-stage="start"][draggable="true"]',
      ),
      snapshot = getSnapshot();
    if (!entry) return;
    if (
      busy ||
      !snapshot ||
      snapshot._offline ||
      event.target.closest("button,input,a,select,textarea,summary")
    ) {
      event.preventDefault();
      return;
    }
    const slot = doc.createElement("div");
    slot.className = "itinerary-drop-slot";
    slot.setAttribute("aria-hidden", "true");
    slot.style.setProperty("--drop-height", `${entry.getBoundingClientRect().height}px`);
    drag = {
      id: entry.dataset.entry,
      entry, slot,
      parent: entry.parentElement,
      next: entry.nextSibling,
      snapshot: {
        ...snapshot,
        entries: snapshot.entries.map((item) => ({ ...item })),
      },
    };
    event.dataTransfer.setData("text/plain", drag.id);
    event.dataTransfer.effectAllowed = "move";
    entry.classList.add("dragging");
    doc.body.classList.add("itinerary-dragging");
    // Let the browser capture the original row for its native drag image first.
    drag.frame = win.requestAnimationFrame(activatePreview);
  });
  doc.addEventListener("dragover", (event) => {
    const day = targetDay(event);
    highlights();
    if (!day) {
      cancelHover();
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    day.classList.add("drop-ready");
    const before = beforeEntry(event, day);
    preview(day, before);
    if (hoverDay !== day) {
      cancelHover();
      hoverDay = day;
      if (day.classList.contains("collapsed"))
        hoverTimer = setTimeout(() => openDay(day.dataset.day), 550);
    }
  });
  doc.addEventListener("dragleave", (event) => {
    const day = event.target.closest(".day");
    if (day && !day.contains(event.relatedTarget)) {
      day.classList.remove("drop-ready");
      cancelHover();
    }
  });
  doc.addEventListener("dragend", () => finish());
  doc.addEventListener("drop", async (event) => {
    const day = targetDay(event),
      current = getSnapshot();
    if (!day || !drag || current?.trip.id !== drag.snapshot.trip.id) {
      finish();
      return;
    }
    event.preventDefault();
    const source = drag,
      date = day.dataset.day === "unscheduled" ? null : day.dataset.day,
      before = beforeEntry(event, day);
    try {
      const move = planEntryMove(source.snapshot, source.id, date, before);
      if (!move) { finish(); return; }
      busy = true;
      preview(day, before);
      finish(true);
      await onMove(source.snapshot.trip.id, move);
    } catch (error) {
      finish();
      // Failed saves and cancelled drags restore the original order.
      if (source.entry.isConnected && source.parent.isConnected) animateLayout(() => {
        source.parent.insertBefore(source.entry, source.next?.parentNode === source.parent ? source.next : null);
        source.entry.classList.remove("dragging", "drag-source-hidden");
        clearPreviewRoutes();
      });
      onError(error);
    } finally {
      busy = false;
    }
  });
}
