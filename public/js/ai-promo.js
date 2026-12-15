import { icon } from "./icons.js";

const dismissedUsers = new Set();
const owner = (user) => user || "guest";
const dismissalKey = (user) => `elsewhere:ai-promo:dismissed:${owner(user)}`;
export function tripAiPromoDismissed(trip, user) {
  if (dismissedUsers.has(owner(user))) return true;
  try {
    if (localStorage.getItem(dismissalKey(user)) === "1") {
      dismissedUsers.add(owner(user));
      return true;
    }
    // Honour an earlier dismissal on any trip when upgrading this preference.
    const prefix = `elsewhere:ai-promo:${owner(user)}:`;
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index);
      if (key?.startsWith(prefix) && localStorage.getItem(key) === "1") {
        dismissTripAiPromo(trip, user);
        return true;
      }
    }
  } catch {}
  return false;
}
export function dismissTripAiPromo(trip, user) {
  dismissedUsers.add(owner(user));
  try { localStorage.setItem(dismissalKey(user), "1"); } catch {}
}

// Open the in-place AI picker; provider buttons lead straight to connection setup.
export function aiPromo(context = "trip") {
  const home = context === "home";
  const title = home ? "Start planning with your AI" : "Manage this trip with your AI";
  if (!home) return `<aside class="ai-promo ai-promo--trip" aria-label="${title}"><span class="ai-promo-symbol" aria-hidden="true">${icon("sparkle")}</span><div class="ai-promo-copy"><h2>${title}</h2><p>Connect ChatGPT, Claude or Gemini to plan and update your trip.</p></div><button type="button" class="btn ai-promo-link" data-action="ai-plan">Connect your AI ${icon("arrow")}</button><button type="button" class="icon-btn ai-promo-close" data-action="dismiss-trip-ai" aria-label="Dismiss AI banner" title="Dismiss AI banner">${icon("close")}</button></aside>`;
  return `<aside class="ai-promo ai-promo--home" aria-label="Plan with AI"><button type="button" class="home-ai-plan" data-action="home-ai-plan">${icon("sparkle")} Plan with AI ${icon("arrow")}</button><p>Plan in ChatGPT, Claude or Gemini.</p></aside>`;
}
