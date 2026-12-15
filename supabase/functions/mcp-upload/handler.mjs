import { createDriveHandler } from "../drive/handler.mjs";

export function createMcpUploadHandler(config, fetcher = fetch) {
  const headers = { "Content-Type": "application/json", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*", "X-Content-Type-Options": "nosniff" };
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers });
  return async (request) => {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...headers, "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type" } });
    if (request.method !== "POST") return reply({ message: "Use the upload panel to send a file." }, 405);
    const token = (request.headers.get("authorization") || "").replace(/^Bearer /, "");
    if (!/^[a-f0-9]{64}$/.test(token)) return reply({ message: "This upload link is invalid or expired. Retry from the upload panel." }, 401);
    const rpc = async (action) => {
      const response = await fetcher(`${config.supabaseUrl}/rest/v1/rpc/ew_mcp_document_upload_service`, { method: "POST", headers: { Authorization: `Bearer ${config.serviceKey}`, apikey: config.serviceKey, "Content-Type": "application/json" }, body: JSON.stringify({ p_token: token, p_action: action }) });
      if (!response.ok) throw new Error("This upload expired or the trip is unavailable. Retry from the upload panel.");
      return response.json();
    };
    try {
      const auth = await rpc("authorize");
      if (auth.completed) return reply(auth.result);
      if (!auth.ready) {
        const drive = createDriveHandler(config, fetcher, { authenticateUpload: async () => ({ document_id: auth.document_id, user: { id: auth.user_id, identities: [{ provider: "google", identity_data: { sub: auth.google_sub } }] } }) });
        const uploaded = await drive(request);
        if (!uploaded.ok) return uploaded;
      }
      return reply(await rpc("finish"));
    } catch {
      // Never echo the capability, URL, Google credentials or provider errors.
      return reply({ message: "Upload could not finish. Retry in the panel, or check Documents in your trip before starting another upload." }, 409);
    }
  };
}
