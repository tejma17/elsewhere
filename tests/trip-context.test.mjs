import test from "node:test";
import assert from "node:assert/strict";
import { validateTripContext, tripTheme } from "../public/js/trip-context.js";
import { planningBriefView } from "../public/js/trip-context-view.js";
import { createGateway } from "../mcp/gateway/worker.mjs";

test("destination hints and shared research cannot inject presentation or unsafe links", () => {
  const context = validateTripContext({ destination_profile: { theme: "tropical", environments: ["beach", "island", "beach"], label: "Coast" }, planning_brief: { summary: "<script>not markup</script>", assumptions: [], decisions: [], sources: [{ id: "weather", title: "Forecast source", url: "https://example.com/weather", checked_on: "2026-11-01" }] } });
  assert.equal(tripTheme(context), "tropical");
  assert.deepEqual(context.destination_profile.environments, ["beach", "island"]);
  assert.throws(() => validateTripContext({ destination_profile: { theme: "arbitrary-css", environments: [], label: "" } }));
  const brief = context.planning_brief;
  for (const url of ["javascript:alert(1)", "https://user:password@example.com/", "http://example.com/"]) assert.throws(() => validateTripContext({ planning_brief: { ...brief, sources: [{ id: "bad", title: "Bad", url }] } }));
  assert.throws(() => validateTripContext({ planning_brief: { ...brief, decisions: [{ label: "Choice", detail: "Missing citation", status: "researched", source_ids: ["absent"] }] } }));
  const html = planningBriefView(context);
  assert(!html.includes("<script>")); assert(html.includes("&lt;script&gt;"));
});

test("public gateway serves exact verification and discovery while retaining caller authentication", async () => {
  const env = { PUBLIC_MCP_URL: "https://elsewhere-worker.example/mcp", UPSTREAM_MCP_URL: "https://sampleproject.supabase.co/functions/v1/mcp", VERIFICATION_FILES_JSON: JSON.stringify({ "/.well-known/openai-apps-challenge": "exact-token", "/.well-known/google-connected-apps": '{"verification_tokens":["google-token"]}' }) };
  let calls = 0, sent;
  const gateway = createGateway(env, async (url, options) => { calls++; sent = { url, options }; return url.endsWith("oauth-protected-resource") ? Response.json({ resource: env.PUBLIC_MCP_URL, authorization_servers: ["https://sampleproject.supabase.co/auth/v1"] }) : new Response("Sign in", { status: 401, headers: { "WWW-Authenticate": 'Bearer resource_metadata="https://elsewhere-worker.example/mcp/oauth-protected-resource"' } }); });
  let response = await gateway(new Request("https://elsewhere-worker.example/.well-known/openai-apps-challenge"));
  assert.equal(await response.text(), "exact-token"); assert.equal(calls, 0);
  response = await gateway(new Request("https://elsewhere-worker.example/.well-known/google-connected-apps"));
  assert.deepEqual(await response.json(), { verification_tokens: ["google-token"] });
  response = await gateway(new Request("https://elsewhere-worker.example/.well-known/oauth-protected-resource/mcp"));
  assert.equal((await response.json()).resource, env.PUBLIC_MCP_URL);
  response = await gateway(new Request(env.PUBLIC_MCP_URL, { method: "POST", headers: { Authorization: "Bearer test-only", Cookie: "private-cookie", "Content-Type": "application/json" }, body: "{}" }));
  assert.equal(response.status, 401); assert(response.headers.has("www-authenticate"));
  assert.equal(sent.options.headers.get("Authorization"), "Bearer test-only"); assert(!sent.options.headers.has("Cookie"));
  const before = calls;
  assert.equal((await gateway(new Request("https://elsewhere-worker.example/mcp?target=https://other.example"))).status, 404); assert.equal(calls, before);
  assert.equal((await gateway(new Request(env.PUBLIC_MCP_URL, { method: "POST", body: "x".repeat(350001) }))).status, 413); assert.equal(calls, before);
});
