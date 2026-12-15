import { applyDialogTripTheme } from "./dialog-theme.js";
import { icon } from "./icons.js";
import { escapeHtml as e } from "./domain.js";

const PREFIX = "elsewhere:tour:v3:";
export const tourKey = (user, scope = "site") =>
  `${PREFIX}${user?.id ? `account:${user.id}` : "visitor"}:${scope}`;
export function readTourState(storage, key) {
  try {
    const value = JSON.parse(storage.getItem(key));
    return ["completed", "skipped"].includes(value?.status) ? value : null;
  } catch {
    return null;
  }
}
export function saveTourState(storage, key, status) {
  if (!["completed", "skipped"].includes(status)) return false;
  try {
    storage.setItem(
      key,
      JSON.stringify({ status, at: new Date().toISOString() }),
    );
    return true;
  } catch {
    return false;
  }
}
const visibleTarget = (selectors) => {
  for (const selector of [selectors].flat()) {
    for (const element of document.querySelectorAll(selector)) {
      const rect = element.getBoundingClientRect();
      if (
        rect.width &&
        rect.height &&
        getComputedStyle(element).visibility !== "hidden"
      )
        return element;
    }
  }
  return null;
};

export function createSiteTour({
  getUser,
  getScope,
  canOpen,
  getPlan,
  prepare,
  onEnd,
  onGuide,
  onError,
}) {
  const seen = new Set();
  const storage = {
    getItem: (key) => window.localStorage.getItem(key),
    setItem: (key, value) => window.localStorage.setItem(key, value),
  };
  let dialog,
    plan,
    index = 0,
    active = false,
    busy = false,
    owner,
    timer,
    generation = 0,
    returnFocus,
    target,
    frame,
    observer,
    phase = "tour",
    invitationOptions;
  const currentOwner = () => getUser()?.id || "visitor";
  const wasSeen = (scope) =>
    seen.has(tourKey(getUser(), scope)) ||
    readTourState(storage, tourKey(getUser(), scope));
  function remember(status) {
    for (const scope of plan?.rememberScopes || [getScope()]) {
      const key = tourKey(owner === "visitor" ? null : { id: owner }, scope);
      seen.add(key);
      saveTourState(storage, key, status);
    }
  }
  function close(status = "skipped", restoreFocus = true) {
    clearTimeout(timer);
    if (!active) return;
    remember(status);
    active = false;
    busy = false;
    generation++;
    observer?.disconnect();
    cancelAnimationFrame(frame);
    target = null;
    dialog?.close();
    document.documentElement.classList.remove("site-tour-open");
    onEnd?.(plan);
    plan = null;
    invitationOptions = null;
    if (restoreFocus) {
      const candidates = [
        returnFocus,
        ...document.querySelectorAll(
          '.profile-trigger, a[href="/how-to-use"], #main',
        ),
      ];
      candidates
        .find(
          (el) =>
            el?.isConnected &&
            el !== document.body &&
            el.getClientRects().length,
        )
        ?.focus({ preventScroll: true });
    }
  }
  function position() {
    if (active && phase === "invite") {
      centerPopup();
      return;
    }
    if (!active || busy || !plan?.steps[index]) return;
    const item = plan.steps[index];
    target = visibleTarget(item.target);
    if (!target) {
      dialog.querySelector(".tour-spotlight").hidden = true;
      dialog.querySelector(".tour-pointer").hidden = true;
      return;
    }
    const rect = target.getBoundingClientRect();
    const width = dialog.clientWidth,
      height = dialog.clientHeight,
      padding = 14,
      gap = 15;
    const spotlight = dialog.querySelector(".tour-spotlight");
    spotlight.hidden = false;
    const left = Math.max(4, rect.left - 6),
      top = Math.max(4, rect.top - 6);
    Object.assign(spotlight.style, {
      left: `${left}px`,
      top: `${top}px`,
      width: `${Math.max(0, Math.min(width - 4, rect.right + 6) - left)}px`,
      height: `${Math.max(0, Math.min(height - 4, rect.bottom + 6) - top)}px`,
    });
    const popup = dialog.querySelector(".tour-popover");
    const pw = popup.offsetWidth,
      ph = popup.offsetHeight;
    const clamp = (value, max) =>
      Math.max(padding, Math.min(value, max - padding));
    const options = [
      {
        side: "right",
        x: rect.right + gap,
        y: clamp(rect.top + (rect.height - ph) / 2, height - ph),
      },
      {
        side: "left",
        x: rect.left - gap - pw,
        y: clamp(rect.top + (rect.height - ph) / 2, height - ph),
      },
      {
        side: "bottom",
        x: clamp(rect.left + (rect.width - pw) / 2, width - pw),
        y: rect.bottom + gap,
      },
      {
        side: "top",
        x: clamp(rect.left + (rect.width - pw) / 2, width - pw),
        y: rect.top - gap - ph,
      },
    ];
    const fitted = options.find(
      (p) =>
        p.x >= padding &&
        p.x + pw <= width - padding &&
        p.y >= padding &&
        p.y + ph <= height - padding,
    );
    const place = fitted || {
      side: "none",
      x: clamp(rect.left, width - pw),
      y:
        rect.top > height / 2
          ? padding
          : Math.max(padding, height - ph - padding),
    };
    popup.dataset.side = place.side;
    popup.style.left = `${place.x}px`;
    popup.style.top = `${place.y}px`;
    const horizontal = ["top", "bottom"].includes(place.side);
    const offset = horizontal
      ? rect.left + rect.width / 2 - place.x
      : rect.top + rect.height / 2 - place.y;
    popup.style.setProperty(
      "--tour-arrow-offset",
      `${Math.max(22, Math.min(offset, (horizontal ? pw : ph) - 22))}px`,
    );
    const pointer = dialog.querySelector(".tour-pointer");
    pointer.hidden = !fitted;
    const arrow = Math.max(22, Math.min(offset, (horizontal ? pw : ph) - 22));
    const arrowX =
      place.side === "right"
        ? place.x - 5
        : place.side === "left"
          ? place.x + pw - 5
          : place.x + arrow - 5;
    const arrowY =
      place.side === "bottom"
        ? place.y - 5
        : place.side === "top"
          ? place.y + ph - 5
          : place.y + arrow - 5;
    pointer.style.left = `${arrowX}px`;
    pointer.style.top = `${arrowY}px`;
  }
  function requestPosition() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(position);
  }
  function centerPopup() {
    const popup = dialog.querySelector(".tour-popover");
    popup.style.left = `${Math.max(14, (dialog.clientWidth - popup.offsetWidth) / 2)}px`;
    popup.style.top = `${Math.max(14, (dialog.clientHeight - popup.offsetHeight) / 2)}px`;
  }
  function paintInvitation() {
    dialog.dataset.step = "invitation";
    dialog.setAttribute("aria-busy", "false");
    dialog.querySelector(".tour-spotlight").hidden = true;
    dialog.querySelector(".tour-pointer").hidden = true;
    const popup = dialog.querySelector(".tour-popover");
    popup.classList.add("tour-loading");
    popup.dataset.side = "none";
    popup.innerHTML = `<div class="tour-popup-top"><span class="tour-step-label">Getting started</span><button class="tour-skip" type="button" data-tour="skip" aria-label="Skip tour">${icon("close")}</button></div><h2 id="site-tour-title" tabindex="-1">Take a quick tour?</h2><p id="site-tour-description">Explore a temporary demo trip. You don’t need to create one, and nothing is saved to your account.</p><div class="tour-invite-actions"><button class="btn secondary" type="button" data-tour="skip">Skip</button><button class="btn" type="button" data-tour="start">Start tour ${icon("arrow")}</button></div>`;
    centerPopup();
    popup.querySelector("h2").focus({ preventScroll: true });
  }
  function paint(item, { loading = false, error = false } = {}) {
    dialog.dataset.step = item.id || "";
    dialog.setAttribute("aria-busy", String(loading));
    const popup = dialog.querySelector(".tour-popover");
    popup.classList.toggle("tour-loading", loading);
    dialog.querySelector(".tour-spotlight").hidden = loading || error;
    dialog.querySelector(".tour-pointer").hidden = true;
    popup.dataset.side = "none";
    popup.innerHTML = `<div class="tour-popup-top"><span class="tour-step-label" role="status">${loading ? "Opening tour…" : `Step ${index + 1} of ${plan.steps.length}`}</span><button class="tour-skip" type="button" data-tour="skip">Skip tour ${icon("close")}</button></div><h2 id="site-tour-title" tabindex="-1">${e(item.title)}</h2><p id="site-tour-description">${e(item.text)}</p>${!loading ? `<div class="tour-popup-actions"><button type="button" class="tour-guide-link" data-tour="guide">How to use</button><div><button type="button" class="btn secondary" data-tour="back" ${index === 0 ? "disabled" : ""}>Back</button><button type="button" class="btn" data-tour="${error ? "retry" : "next"}">${error ? "Retry" : index === plan.steps.length - 1 ? "Done" : "Next"} ${icon(error ? "undo" : index === plan.steps.length - 1 ? "check" : "arrow")}</button></div></div>` : '<div class="tour-loading-line" role="progressbar" aria-label="Opening tour step"></div>'}`;
    popup.style.left = `${Math.max(14, (dialog.clientWidth - popup.offsetWidth) / 2)}px`;
    popup.style.top = `${Math.max(14, (dialog.clientHeight - popup.offsetHeight) / 2)}px`;
    popup.querySelector("h2").focus({ preventScroll: true });
  }
  async function showStep(next, direction = 1) {
    if (!active || busy) return;
    const token = ++generation;
    busy = true;
    index = next;
    try {
      while (index >= 0 && index < plan.steps.length) {
        const item = plan.steps[index];
        paint(
          {
            title: item.title,
            text: "Opening the part of the site this step explains.",
          },
          { loading: true },
        );
        await prepare(item, plan);
        if (!active || token !== generation) return;
        target = visibleTarget(item.target);
        if (!target) {
          index += direction;
          continue;
        }
        target.scrollIntoView({
          block: "center",
          inline: "nearest",
          behavior: "instant",
        });
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        );
        if (!active || token !== generation) return;
        paint(item);
        busy = false;
        position();
        return;
      }
      busy = false;
      close("completed");
    } catch {
      if (!active || token !== generation) return;
      busy = false;
      paint(
        {
          title: "This step couldn’t open",
          text: "Check your connection and retry, or skip the tour and continue using the site.",
        },
        { error: true },
      );
    }
  }
  function mount() {
    if (dialog) return;
    dialog = document.createElement("dialog");
    dialog.id = "site-tour";
    dialog.className = "site-tour";
    dialog.setAttribute("aria-labelledby", "site-tour-title");
    dialog.setAttribute("aria-describedby", "site-tour-description");
    dialog.innerHTML =
      '<div class="tour-spotlight" aria-hidden="true" hidden></div><span class="tour-pointer" aria-hidden="true" hidden></span><section class="tour-popover" aria-label="Site tour"></section>';
    document.body.append(dialog);
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      close();
    });
    dialog.addEventListener("click", (event) => {
      const action = event.target.closest("[data-tour]")?.dataset.tour;
      if (action === "skip") close();
      if (action === "start" && phase === "invite") {
        phase = "tour";
        start(invitationOptions);
        return;
      }
      if (action === "guide") {
        const topic = plan?.steps[index]?.topic;
        close("skipped", false);
        onGuide(topic);
      }
      if (busy) return;
      if (action === "back" && index > 0) showStep(index - 1, -1);
      if (action === "retry") showStep(index);
      if (action === "next") {
        if (index === plan.steps.length - 1) close("completed");
        else showStep(index + 1);
      }
    });
    // Native modal focus stays in these controls. The highlighted real control
    // remains visible but inert, preventing accidental edits during the tour.
    window.addEventListener("resize", requestPosition);
    window.addEventListener("scroll", requestPosition, true);
    window.visualViewport?.addEventListener("resize", requestPosition);
    observer = new MutationObserver(requestPosition);
  }
  async function open(options = {}) {
    clearTimeout(timer);
    if (active || document.querySelector("dialog[open]")) return false;
    if (options.automatic && !canOpen()) return false;
    mount();
    active = true;
    owner = currentOwner();
    returnFocus = document.activeElement;
    plan = null;
    index = 0;
    phase = options.automatic ? "invite" : "tour";
    if (phase === "invite") paintInvitation();
    else
      paint(
        { title: "Site tour", text: "Opening the temporary demo trip." },
        { loading: true },
      );
    applyDialogTripTheme(dialog); dialog.showModal();
    document.documentElement.classList.add("site-tour-open");
    centerPopup();
    if (phase === "invite") {
      invitationOptions = { scope: "site" };
      return true;
    }
    return start(options);
  }
  async function start(options = {}) {
    const token = ++generation;
    paint(
      { title: "Site tour", text: "Opening the temporary demo trip." },
      { loading: true },
    );
    try {
      const nextPlan = await getPlan(options);
      if (!active || token !== generation) return false;
      plan = nextPlan;
      if (!plan.steps.length) {
        close("skipped");
        return false;
      }
      observer.observe(document.getElementById("app"), {
        subtree: true,
        childList: true,
      });
      await showStep(0);
      return true;
    } catch {
      close("skipped");
      onError?.(
        "The tour couldn’t load. Reconnect and try again from How to use.",
      );
      return false;
    }
  }
  function maybeStart() {
    clearTimeout(timer);
    if (active) {
      if (owner !== currentOwner()) close("skipped", false);
      else return;
    }
    if (!getUser()?.id) return;
    const scope = getScope();
    if (wasSeen(scope)) return;
    const who = currentOwner();
    timer = setTimeout(() => {
      if (who === currentOwner() && !wasSeen(scope))
        open({ automatic: true, scope });
    }, 2500);
  }
  document.addEventListener("close", maybeStart, true);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) maybeStart();
  });
  window.addEventListener("popstate", () => close("skipped", false));
  return {
    maybeStart,
    open,
    close,
    get isOpen() {
      return active;
    },
  };
}
