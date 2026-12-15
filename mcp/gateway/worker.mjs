// Optional Cloudflare Worker: a controlled public hostname for MCP and provider
// verification files. No credentials, database access, account bypass or AI API.
export function createGateway(env, fetcher = fetch) {
  const publicUrl = new URL(env.PUBLIC_MCP_URL);
  const upstream = new URL(env.UPSTREAM_MCP_URL);
  if (publicUrl.protocol !== "https:" || publicUrl.search || publicUrl.hash || publicUrl.pathname !== "/mcp" || publicUrl.username || publicUrl.password) throw new Error("Configure a canonical HTTPS PUBLIC_MCP_URL ending in /mcp.");
  if (upstream.protocol !== "https:" || !/^[a-z0-9]+\.supabase\.co$/.test(upstream.hostname) || upstream.pathname !== "/functions/v1/mcp" || upstream.search || upstream.hash || upstream.username || upstream.password) throw new Error("Configure the exact project's HTTPS Supabase MCP endpoint.");
  const files = JSON.parse(env.VERIFICATION_FILES_JSON || "{}");
  const reply = (body, status, type = "application/json") => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
  return async (request) => {
    const url = new URL(request.url);
    if (url.origin !== publicUrl.origin || url.search) return reply({ error: "Use the published connector URL." }, 404);
    if (Object.hasOwn(files, url.pathname) && /^\/\.well-known\/[a-zA-Z0-9._-]+$/.test(url.pathname) && !url.pathname.includes("oauth")) {
      if (request.method !== "GET") return reply({ error: "Use GET." }, 405);
      const file = files[url.pathname];
      if (typeof file !== "string" || !file || file.length > 16000) return reply({ error: "Verification is not configured." }, 503);
      return reply(file, 200, url.pathname === "/.well-known/google-connected-apps" ? "application/json" : "text/plain; charset=utf-8");
    }
    const metadata = ["/mcp/oauth-protected-resource", "/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp"].includes(url.pathname);
    if (url.pathname !== "/mcp" && !metadata) return reply({ error: "Not found." }, 404);
    if (metadata && !["GET", "OPTIONS"].includes(request.method) || !["GET", "POST", "DELETE", "OPTIONS"].includes(request.method)) return reply({ error: "Unsupported method." }, 405);
    if (Number(request.headers.get("content-length")) > 350000) return reply({ error: "This plan is too large. Save fewer stops at a time." }, 413);
    try {
      const headers = new Headers();
      for (const name of ["Authorization", "Content-Type", "Accept", "Origin", "MCP-Protocol-Version", "MCP-Session-Id"]) if (request.headers.has(name)) headers.set(name, request.headers.get(name));
      let body;
      if (request.method === "POST") {
        const reader = request.body?.getReader(), chunks = []; let size = 0;
        if (reader) for (;;) {
          const { done, value } = await reader.read(); if (done) break;
          size += value.byteLength;
          if (size > 350000) { await reader.cancel(); return reply({ error: "This plan is too large. Save fewer stops at a time." }, 413); }
          chunks.push(value);
        }
        body = new Uint8Array(size); let offset = 0; for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.length; }
      }
      const target = upstream.href + (metadata ? "/oauth-protected-resource" : "");
      const response = await fetcher(target, { method: request.method, headers, body, redirect: "manual", signal: AbortSignal.timeout(30000) });
      // Never follow redirects while forwarding a traveller's bearer token.
      if (response.status >= 300 && response.status < 400) return reply({ error: "The connector endpoint needs an owner update." }, 503);
      const resultHeaders = new Headers(response.headers); resultHeaders.set("Cache-Control", "no-store"); resultHeaders.set("X-Content-Type-Options", "nosniff");
      if (metadata && request.method === "GET" && response.ok) {
        const value = await response.json();
        if (value.resource !== publicUrl.href) return reply({ error: "The connector's public URL needs an owner update." }, 503);
        return new Response(JSON.stringify(value), { status: response.status, headers: resultHeaders });
      }
      return new Response(response.body, { status: response.status, headers: resultHeaders });
    } catch { return reply({ error: "The connector is temporarily unavailable. Check your previous request status before retrying a change." }, 503); }
  };
}
export default {
  async fetch(request, env) {
    try { return await createGateway(env)(request); }
    catch { return new Response(JSON.stringify({ error: "The connector is not configured yet." }), { status: 503, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } }); }
  },
};
