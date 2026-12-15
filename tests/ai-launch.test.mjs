import test from "node:test";
import assert from "node:assert/strict";
import { AI_CHAT_PROVIDERS, aiProviderForGrant, connectedAiProviders, aiPlanningPrompt, aiLaunchTarget, connectedAiOptions, bindAiLaunch, openAiChat } from "../public/js/ai-launch.js";
import { createPlanningSession } from "../public/js/guest-plans.js";

const grant = name => ({ client: { name } });
const store = result => ({ user: { id: "one" }, client: { auth: { oauth: { listGrants: async () => result } } } });
const trip = { id: "11111111-1111-4111-8111-111111111111", name: "A private trip name" };

test("real account grants choose connected AI chats, without a repeated setup link", async () => {
  const result = await connectedAiProviders(store({ data: [grant("Gemini"), grant("Claude"), grant("Claude")], error: null }));
  assert.deepEqual(result.providers.map(provider => provider.id), ["claude", "gemini"]);
  const html = connectedAiOptions(result, aiPlanningPrompt(trip));
  assert(html.includes("Open Gemini") && html.includes("Open Claude"));
  assert(!html.includes("Open ChatGPT"));
  assert(!html.includes(">Connect your AI"));
  assert(aiProviderForGrant(grant("OpenAI ChatGPT"))?.id === "chatgpt");
  assert.equal(aiProviderForGrant(grant("Other app")), null);
});

test("empty, unavailable and unrecognised grants do not become false connection claims", async () => {
  const empty = await connectedAiProviders(store({ data: [], error: null }));
  const setup = connectedAiOptions(empty, "", { mcpUrl: "https://mcp.travel.test/mcp" });
  assert(setup.includes('data-connect-provider="chatgpt"'));
  assert(!setup.includes('href="/connections"'));
  const failed = await connectedAiProviders(store({ error: Error("internal service details") }));
  const html = connectedAiOptions(failed, aiPlanningPrompt());
  assert(html.includes("couldn’t be checked") && html.includes("Open Gemini"));
  assert(!html.includes("internal service details"));
  const custom = await connectedAiProviders(store({ data: [grant("My MCP app")], error: null }));
  assert.equal(custom.hasGrants, true);
  assert(connectedAiOptions(custom, "").includes("Open the AI you connected"));
  assert.equal((await connectedAiProviders({ guest: true, user: null })).status, "guest");
});

test("connection reads use the authenticated client even on the browser-planning route", async () => {
  const remote = store({ data: [grant("Gemini")], error: null });
  const planning = createPlanningSession(remote, { snapshots: new Map(), client: null });
  assert.equal(planning.authClient, remote.client);
  assert.deepEqual((await connectedAiProviders(planning)).providers.map(provider => provider.id), ["gemini"]);
});

test("account switches discard an in-flight connection lookup", async () => {
  let resolve;
  const source = store(null);
  source.client.auth.oauth.listGrants = () => new Promise(done => { resolve = done; });
  const pending = connectedAiProviders(source);
  source.user = { id: "two" };
  resolve({ data: [grant("Claude")], error: null });
  assert.deepEqual(await pending, { status: "guest", providers: [] });
});

test("short prompts let the MCP tool fetch guidance and preserve selected trips", () => {
  assert(aiPlanningPrompt().includes("plan_trip") && aiPlanningPrompt().includes("get_planning_guide"));
  const prompt = aiPlanningPrompt(trip);
  assert(prompt.includes(trip.id) && prompt.includes("plan_trip") && prompt.includes("preserve"));
  assert(prompt.length < 300 && !prompt.includes(trip.name));
  assert.equal(aiPlanningPrompt({ id: "javascript:bad" }), aiPlanningPrompt());
});

test("mobile handoff uses app intents or same-tab universal links with a web fallback", () => {
  const prompt = aiPlanningPrompt();
  for (const provider of AI_CHAT_PROVIDERS) {
    const android = aiLaunchTarget(provider.id, prompt, { userAgent: "Mozilla Android Chrome" });
    assert(android.href.startsWith("intent://"));
    assert(android.href.includes(`package=${provider.android}`));
    const fallback = android.href.match(/S\.browser_fallback_url=([^;]+);/)[1];
    assert.equal(decodeURIComponent(fallback), android.webUrl);
    assert.equal(android.target, "_self");
    const ios = aiLaunchTarget(provider.id, prompt, { userAgent: "iPhone Safari" });
    assert(ios.href.startsWith("https://"));
    assert.equal(ios.target, "_self");
    assert.equal(aiLaunchTarget(provider.id, prompt, {}).target, "_blank");
  }
  assert.equal(aiLaunchTarget("chatgpt", prompt, {}).webUrl, `https://chatgpt.com/?q=${encodeURIComponent(prompt).replace(/%20/g, "+")}`);
  assert.equal(new URL(aiLaunchTarget("gemini", prompt, {}).webUrl).search, "");
  assert.equal(aiLaunchTarget("chatgpt", "", { platform: "MacIntel", maxTouchPoints: 5 }).target, "_self");
  assert.equal(aiLaunchTarget("unknown", prompt, {}), null);
});

test("manual-prompt launches keep mobile navigation in the current user gesture", () => {
  const opened = [], assigned = [];
  const window = { open: (...args) => opened.push(args), location: { assign: url => assigned.push(url) } };
  assert(openAiChat("gemini", { window, navigator: { userAgent: "iPhone Safari" } }));
  assert.deepEqual(assigned, ["https://gemini.google.com/app"]);
  assert.equal(opened.length, 0);
  openAiChat("chatgpt", { window, navigator: {} });
  assert.equal(opened.length, 1);
  assert.equal(openAiChat("other", { window, navigator: {} }), false);
});

test("launch copying never delays navigation, and denied clipboard has a visible fallback", async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { userAgent: "iPhone", clipboard: { writeText: async () => { throw Error("denied"); } } } });
  try {
    const details = { open: false }, field = { closest: () => details, focus() { this.focused = true; }, select() { this.selected = true; } };
    const link = { dataset: { aiLaunch: "chatgpt" }, addEventListener(type, handler) { this[type] = handler; } };
    const status = {};
    const root = { querySelector: selector => selector === "[data-ai-launch-prompt]" ? field : null, querySelectorAll: () => [link] };
    bindAiLaunch(root, { prompt: aiPlanningPrompt(), status });
    assert.equal(link.target, "_self");
    assert.equal(link.click(), undefined);
    await new Promise(setImmediate);
    assert(details.open && field.focused && field.selected);
    assert(status.textContent.includes("Copy the short prompt"));
  } finally {
    if (original) Object.defineProperty(globalThis, "navigator", original);
    else delete globalThis.navigator;
  }
});
