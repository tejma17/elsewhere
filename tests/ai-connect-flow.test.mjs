import test from "node:test";
import assert from "node:assert/strict";
import { mcpEndpoint, aiConnectionProviders, aiConnectPanel, aiConnectionSetup, bindAiConnect, aiStarters } from "../public/js/ai-connect.js";
import { mountItineraryFlow, toggleTransportDetails } from "../public/js/itinerary-flow.js";

test("connection links use only the public endpoint and prefill only supported providers", () => {
  const endpoint = mcpEndpoint({ supabaseUrl: "https://project.supabase.co/" });
  assert.equal(endpoint, "https://project.supabase.co/functions/v1/mcp");
  assert.equal(mcpEndpoint({ mcpUrl: "https://mcp.travel.test/mcp" }), "https://mcp.travel.test/mcp");
  for (const url of ["javascript:alert(1)", "https://user:secret@host.test/mcp", "https://host.test/mcp?token=secret", "https://host.test/mcp#token", "https://YOUR_PROJECT.supabase.co/mcp"])
    assert.equal(mcpEndpoint({ mcpUrl: url }), "");
  const providers = aiConnectionProviders(endpoint);
  const claude = new URL(providers[0].href);
  assert.equal(claude.searchParams.get("connectorName"), "elsewhere");
  assert.equal(claude.searchParams.get("connectorUrl"), endpoint);
  assert.equal(providers[1].href, "https://chatgpt.com/plugins");
  assert.equal(providers[2].href, "https://gemini.google.com/apps");
  for (const provider of providers.slice(1)) {
    assert(!provider.prefill);
    assert(!provider.href.includes(endpoint));
    assert(!new URL(provider.href).search);
  }
  const html = aiConnectPanel({ supabaseUrl: "https://project.supabase.co" });
  assert(html.includes("US personal accounts"));
  assert(html.includes('target="_blank" rel="noopener noreferrer"'));
  assert(!html.includes("Provider instructions"));
  const setup = aiConnectionSetup({ mcpUrl: endpoint });
  for (const provider of providers) assert(setup.includes(`data-connect-provider="${provider.id}"`));
  assert(!setup.includes('href="/connections"'));
  assert(!aiConnectPanel({}).includes("data-connect-provider="));
});

test("denied clipboard access keeps setup navigation and selects a manual fallback", async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { clipboard: { writeText: async () => { throw new Error("denied"); } } } });
  try {
    const handlers = {}, status = {}, input = { focus() { this.focused = true; }, select() { this.selected = true; } };
    const link = { dataset: { connectProvider: "chatgpt" }, addEventListener(name, fn) { handlers[name] = fn; } };
    const root = { querySelector: (selector) => selector === ".ai-connect-status" ? status : selector === "#ai-server-url" ? input : null, querySelectorAll: (selector) => selector === "[data-connect-provider]" ? [link] : [] };
    bindAiConnect(root, { supabaseUrl: "https://project.supabase.co" });
    handlers.click();
    await new Promise(setImmediate);
    assert(input.focused && input.selected);
    assert(status.textContent.includes("Copy the selected server URL"));
  } finally {
    if (original) Object.defineProperty(globalThis, "navigator", original);
    else delete globalThis.navigator;
  }
});

test("edit starter copies on request and offers manual copy when clipboard is denied", async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  let copied, denied = false;
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { clipboard: { writeText: async (value) => { if (denied) throw new Error("denied"); copied = value; } } } });
  try {
    const status = {}, field = { focus() { this.focused = true; }, select() { this.selected = true; } };
    const fallback = { hidden: true, querySelector: () => field };
    const button = { dataset: { aiStarter: "edit" }, addEventListener(name, fn) { this[name] = fn; } };
    const root = { querySelector: (selector) => selector === ".ai-connect-status" ? status : selector === ".ai-starter-fallback" ? fallback : null, querySelectorAll: (selector) => selector === "[data-ai-starter]" ? [button] : [] };
    bindAiConnect(root, {});
    assert.equal(copied, undefined);
    await button.click();
    assert.equal(copied, aiStarters[0].prompt);
    assert(status.textContent.includes("prompt copied"));
    denied = true;
    await button.click();
    assert.equal(fallback.hidden, false);
    assert.equal(field.value, aiStarters[0].prompt);
    assert(field.focused && field.selected);
  } finally {
    if (original) Object.defineProperty(globalThis, "navigator", original);
    else delete globalThis.navigator;
  }
});

test("journey expansion remains independent by day and survives rendering state", () => {
  const make = (key) => ({ open: false, isConnected: true, dataset: { transportKey: key }, addEventListener(type, fn) { this[type] = fn; } });
  const first = make("train:2030-01-01"), second = make("train:2030-01-02");
  const button = { setAttribute(name, value) { this[name] = value; } };
  const root = { querySelectorAll: () => [first, second], querySelector: () => button };
  const state = { expandedTransports: new Set() };
  mountItineraryFlow(root, state);
  first.open = true; first.toggle();
  assert(state.expandedTransports.has(first.dataset.transportKey));
  assert(!state.expandedTransports.has(second.dataset.transportKey));
  toggleTransportDetails(root, state);
  assert(first.open && second.open);
  assert.equal(button.textContent, "Collapse transport");
  toggleTransportDetails(root, state);
  assert(!first.open && !second.open);
  assert.equal(state.expandedTransports.size, 0);
});
