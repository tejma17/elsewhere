import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { createMcpEndpoint } from "../supabase/functions/mcp/handler.mjs";
import { createTripService } from "../supabase/functions/mcp/service.mjs";
import { createToolProgress } from "../supabase/functions/mcp/progress.mjs";

const require = createRequire(`${process.env.MCP_TEST_MODULES}/../package.json`);
const sdk = await import(pathToFileURL(require.resolve("@modelcontextprotocol/server")));
const { z } = await import(pathToFileURL(require.resolve("zod")));
const user = { id: "11111111-1111-4111-8111-111111111111", identities: [{ provider: "google" }] };
const endpoint = rpc => createMcpEndpoint({ ...sdk, z, resourceUrl: "https://mcp.example/mcp", siteUrl: "https://planner.example",
  withAuthorization: handler => req => handler(req, { supabase: { auth: { getUser: async () => ({ data: { user } }) }, rpc } }),
});
const request = token => new Request("https://mcp.example/mcp", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-11-25" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_planning_guide", arguments: { topic: "planning" }, ...(token !== undefined ? { _meta: { progressToken: token } } : {}) } }) });
const frames = text => text.split("\n").filter(line => line.startsWith("data: ")).map(line => JSON.parse(line.slice(6)));

test("real HTTP transport streams progress before work completes, then one final result", { timeout: 10000 }, async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const handle = endpoint(async name => { if (name === "ew_mcp_reserve") await gate; return { data: {} }; });
  const response = await handle(request(0));
  try {
    assert.match(response.headers.get("content-type"), /event-stream/);
    const reader = response.body.getReader(), first = await reader.read();
    let text = new TextDecoder().decode(first.value);
    assert.match(text, /notifications\/progress/);
    assert.doesNotMatch(text, /"result":/);
    release();
    for (;;) { const part = await reader.read(); if (part.done) break; text += new TextDecoder().decode(part.value); }
    const messages = frames(text), progress = messages.filter(row => row.method === "notifications/progress");
    assert(progress.length >= 3);
    assert(progress.every(row => row.params.progressToken === 0));
    assert(progress.every((row, index) => row.params.progress === index + 1));
    assert.match(progress[1].params.message, /access checked/i);
    assert.match(progress.at(-1).params.message, /Finished/);
    assert.equal(messages.filter(row => row.result).length, 1);
    assert(messages.at(-1).result.structuredContent.instructions);
    assert.equal(messages.at(-1).result.isError, undefined);
  } finally { release(); }
});

test("progress stays request-scoped, is optional, and ends with errors rather than false success", async () => {
  const handle = endpoint(async () => ({ data: {} }));
  const texts = await Promise.all(["first", "second"].map(async token => (await handle(request(token))).text()));
  for (const [index, text] of texts.entries()) {
    const progress = frames(text).filter(row => row.method === "notifications/progress");
    assert(progress.length); assert(progress.every(row => row.params.progressToken === ["first", "second"][index]));
  }
  const plain = await (await handle(request())).text();
  assert.doesNotMatch(plain, /"method":"notifications\/progress"/);
  const failed = frames(await (await endpoint(async () => ({ error: { code: "42501", message: "Denied" } }))(request("failed"))).text());
  assert(failed.at(-1).result.isError);
  assert.match(failed.at(-2).params.message, /could not finish/);
  assert(!failed.some(row => row.params?.message?.startsWith("Finished")));
});

test("a disconnected progress stream cannot fail or repeat a committed mutation", async () => {
  let writes = 0;
  const progress = createToolProgress({ mcpReq: { _meta: { progressToken: "closed" }, notify: async () => { throw new Error("Disconnected"); } } });
  const service = createTripService({ user, siteUrl: "https://planner.example", progress, supabase: { rpc: async name => ({ data: name === "ew_mcp_write" ? (++writes, { id: user.id }) : {} }) } });
  const result = await service.call("create_trip", { operation_id: user.id, name: "Local sample", destinations: "Kyoto", start_date: "2030-01-01", end_date: "2030-01-02", timezone: "Asia/Tokyo", cover_mode: "illustration" });
  assert.equal(result.isError, undefined); assert.equal(result.structuredContent.id, user.id); assert.equal(writes, 1);
});
