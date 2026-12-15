// Real MCP handshakes with local-only auth fixtures. No live accounts or data.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { webcrypto } from "node:crypto";
import { createMcpEndpoint } from "../supabase/functions/mcp/handler.mjs";
import { createSharepennyMcp } from "../supabase/functions/sharepenny-mcp/handler.mjs";
import { tokenCipher } from "../supabase/functions/drive/handler.mjs";

globalThis.crypto ??= webcrypto;
const require = createRequire(`${process.env.MCP_TEST_MODULES}/../package.json`);
const sdk = await import(pathToFileURL(require.resolve("@modelcontextprotocol/server")));
const { z } = await import(pathToFileURL(require.resolve("zod")));
const bearer = "a".repeat(64); // Fake test credential, never sent to a service.
const request = (url, authorised = true) => new Request(url, {
  method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...(authorised ? { Authorization: `Bearer ${bearer}` } : {}) },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "branding-test", version: "1" } } }),
});
async function checkIcon(endpoint, url, { name, website, source }) {
  assert.equal((await endpoint(request(url, false))).status, 401);
  const response = await endpoint(request(url));
  assert.equal(response.status, 200);
  const text = await response.text();
  const result = response.headers.get("content-type").includes("event-stream")
    ? JSON.parse(text.split("\n").find(line => line.startsWith("data: ")).slice(6)).result
    : JSON.parse(text).result;
  assert.equal(result.serverInfo.name, name);
  assert.equal(result.serverInfo.websiteUrl, website);
  assert.equal(result.serverInfo.icons.length, 1);
  const icon = result.serverInfo.icons[0];
  assert.equal(icon.mimeType, "image/png");
  assert.deepEqual(icon.sizes, ["512x512"]);
  assert(icon.src.startsWith("data:image/png;base64,"));
  assert.deepEqual(Buffer.from(icon.src.split(",")[1], "base64"), await readFile(new URL(source, import.meta.url)));
}

test("Elsewhere MCP advertises its existing logo through the real handshake", async () => {
  const url = "https://mcp.test/functions/v1/mcp", website = "https://elsewhere.test";
  const endpoint = createMcpEndpoint({ ...sdk, z, resourceUrl: url, siteUrl: website,
    withAuthorization: handler => req => req.headers.get("authorization") === `Bearer ${bearer}`
      ? handler(req, { supabase: { auth: { getUser: async () => ({ data: { user: { id: "test", identities: [{ provider: "google" }] } } }) } } })
      : new Response(null, { status: 401 }),
  });
  await checkIcon(endpoint, url, { name: "elsewhere", website, source: "../public/assets/app-icon.png" });
});

test("Sharepenny MCP advertises its own logo after its existing auth checks", async () => {
  const url = "https://mcp.test/functions/v1/sharepenny-mcp", website = "https://sharepenny.test";
  const encryptionKey = Buffer.alloc(32, 1).toString("base64");
  const connection = { id: "test-connection", uid: "test-person", resource: url, scope: ["read"] };
  connection.cipher = await tokenCipher(encryptionKey, `sharepenny-mcp:${connection.id}:${connection.uid}`, "fake-refresh");
  const fetcher = async (target, options) => {
    if (target === "https://db.test/rest/v1/rpc/sp_mcp_store") {
      const input = JSON.parse(options.body);
      if (input.p_action === "authenticate") return Response.json(connection);
      if (input.p_action === "throttle") return Response.json({ allowed: true });
    }
    if (target.startsWith("https://securetoken.googleapis.com/v1/token?")) return Response.json({ user_id: connection.uid, id_token: "fake-id-token" });
    throw new Error("Unexpected service or financial request in branding test");
  };
  const endpoint = createSharepennyMcp({ ...sdk, z, fetcher, config: { supabaseUrl: "https://db.test", serviceKey: "fake-service", firebaseKey: "fake-key", firebaseProject: "test", encryptionKey, resourceUrl: url, siteUrl: website } });
  await checkIcon(endpoint, url, { name: "Sharepenny", website, source: "../mcp/assets/sharepenny-icon.png" });
});
