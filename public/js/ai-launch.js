import { escapeHtml as e } from "./domain.js";
import { icon } from "./icons.js";
import { aiConnectionSetup } from "./ai-connect.js";

export const AI_CHAT_PROVIDERS = [
  { id: "chatgpt", name: "ChatGPT", url: "https://chatgpt.com/", android: "com.openai.chatgpt" },
  { id: "claude", name: "Claude", url: "https://claude.ai/new", android: "com.anthropic.claude" },
  { id: "gemini", name: "Gemini", url: "https://gemini.google.com/app", android: "com.google.android.apps.bard" },
];

// Only a successful grant lookup can establish a connection or its absence.
export function aiPlanningRoute(result){
  if(result.status==='guest'||result.status==='ready'&&!result.hasGrants)return 'prompt';
  if(result.status==='ready'&&result.hasGrants)return 'connected';
  return 'choice';
}

export function aiProviderForGrant(grant) {
  const name = String(grant?.client?.name || "");
  const id = /\b(?:chatgpt|openai)\b/i.test(name) ? "chatgpt"
    : /\b(?:claude|anthropic)\b/i.test(name) ? "claude"
    : /\b(?:gemini|google)\b/i.test(name) ? "gemini" : null;
  return AI_CHAT_PROVIDERS.find(provider => provider.id === id) || null;
}

// Grants are read afresh for the signed-in account. A failed read is not evidence
// of disconnection, and a previous account's choices must never be reused.
export async function connectedAiProviders(store) {
  const owner = (store.authUser || store.user)?.id;
  const oauth = (store.authClient || store.client)?.auth?.oauth;
  if (!owner || store.guest) return { status: "guest", providers: [] };
  if (!oauth?.listGrants) return { status: "unavailable", providers: [] };
  try {
    const { data, error } = await oauth.listGrants();
    if (error || !Array.isArray(data)) throw error || new Error("Unavailable");
    if ((store.authUser || store.user)?.id !== owner) return { status: "guest", providers: [] };
    const ids = new Set(data.map(grant => aiProviderForGrant(grant)?.id).filter(Boolean));
    return { status: "ready", providers: AI_CHAT_PROVIDERS.filter(provider => ids.has(provider.id)), hasGrants: data.length > 0 };
  } catch {
    return { status: "unavailable", providers: [] };
  }
}

export function aiPlanningPrompt(trip = null) {
  const id = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(trip?.id || "") ? trip.id : null;
  return id
    ? `@elsewhere Help me plan trip ${id}. Start with plan_trip for this trip; read and preserve its existing plan and theme. Follow get_planning_guide, including a theme in the final paste export.`
    : "@elsewhere Plan a trip. Start with plan_trip and follow get_planning_guide, including the available themes and a selected theme in the final paste export.";
}

export function aiLaunchTarget(id, prompt = "", environment = globalThis.navigator || {}) {
  const provider = AI_CHAT_PROVIDERS.find(item => item.id === id);
  if (!provider) return null;
  const url = new URL(provider.url);
  // ChatGPT explicitly associates q links with its mobile app. Claude accepts q
  // in a new-chat composer. Gemini has no documented prompt-prefill URL: copy it.
  if (prompt && id !== "gemini") url.searchParams.set("q", prompt);
  const android = /Android/i.test(environment.userAgent || "");
  const ios = /iPhone|iPad|iPod/i.test(environment.userAgent || "") ||
    environment.platform === "MacIntel" && environment.maxTouchPoints > 1;
  return {
    webUrl: url.href,
    href: android
      ? `intent://${url.host}${url.pathname}${url.search}#Intent;scheme=https;package=${provider.android};S.browser_fallback_url=${encodeURIComponent(url.href)};end`
      : url.href,
    target: android || ios ? "_self" : "_blank",
  };
}

export function aiLaunchLink(provider, prompt) {
  const destination = aiLaunchTarget(provider.id, prompt);
  return `<a class="btn secondary sm" href="${e(destination.href)}" target="${destination.target}" rel="noopener noreferrer" data-ai-launch="${provider.id}">Open ${provider.name} ${icon("arrow")}</a>`;
}

export function connectedAiOptions(result, prompt, config = {}) {
  if (result.status === "guest" || result.status === "ready" && !result.hasGrants)
    return aiConnectionSetup(config);
  const providers = result.providers.length ? result.providers : AI_CHAT_PROVIDERS;
  const intro = result.status === "unavailable"
    ? "Connections couldn’t be checked right now. If you’ve already connected, open your AI below."
    : result.providers.length ? "Your AI is connected. Open it to continue planning." : "Open the AI you connected to elsewhere.";
  return `<p>${intro}</p><div class="row wrap">${providers.map(provider => aiLaunchLink(provider, prompt)).join("")}</div><p class="field-hint">The short prompt is copied when you open your AI. Paste it if the chat is empty, and select @elsewhere if it isn’t selected.</p><details><summary>Short prompt</summary><label class="field"><span class="sr-only">Prompt for your connected AI</span><textarea readonly rows="3" data-ai-launch-prompt>${e(prompt)}</textarea></label><button type="button" class="btn ghost sm" data-ai-copy-launch>${icon("copy")} Copy prompt</button></details><p class="field-hint"><a href="/connections" target="_blank" rel="noopener noreferrer">Manage AI connections</a></p><p class="field-hint" data-ai-launch-status role="status" aria-live="polite"></p>`;
}

export function bindAiLaunch(root, { prompt = "", status = root.querySelector("[data-ai-launch-status]") } = {}) {
  const copy = async () => {
    if (!prompt) return;
    try {
      await navigator.clipboard.writeText(prompt);
      if (status) status.textContent = "Short prompt copied. Paste it if needed and choose @elsewhere in your AI.";
    } catch {
      const field = root.querySelector("[data-ai-launch-prompt]");
      if (field) { field.closest("details").open = true; field.focus(); field.select(); }
      if (status) status.textContent = "Copy the short prompt shown here, then paste it into your AI and choose @elsewhere.";
    }
  };
  for (const link of root.querySelectorAll("[data-ai-launch]")) {
    const destination = aiLaunchTarget(link.dataset.aiLaunch, prompt);
    if (!destination) continue;
    link.href = destination.href; link.target = destination.target;
    // Native anchor navigation stays in the user gesture. Do not await clipboard
    // access or window.open here: that can prevent mobile app handoff.
    link.addEventListener("click", () => { void copy(); });
  }
  root.querySelector("[data-ai-copy-launch]")?.addEventListener("click", () => { void copy(); });
}

export function openAiChat(id, { window: targetWindow = window, navigator: environment = navigator } = {}) {
  const destination = aiLaunchTarget(id, "", environment);
  if (!destination) return false;
  if (destination.target === "_self") targetWindow.location.assign(destination.href);
  else targetWindow.open(destination.href, "_blank", "noopener,noreferrer");
  return true;
}
