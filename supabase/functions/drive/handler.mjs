import { isConflictError } from "../../../public/js/errors.js";

const API = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";
const SCOPE = "https://www.googleapis.com/auth/drive.file";
const MAX = 10 * 1024 * 1024;
const ID = /^[a-zA-Z0-9_-]{8,200}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
class FileError extends Error {
  constructor(message, status = 400, code = "FILE_ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}
const fail = (message, status, code) => {
  throw new FileError(message, status, code);
};
const b64 = (bytes) => btoa(String.fromCharCode(...bytes));
const unb64 = (value) => Uint8Array.from(atob(value), (c) => c.charCodeAt(0));

// AES-GCM binds the ciphertext to the Supabase user, preventing token swaps.
export async function tokenCipher(keyBase64, user, value, decrypt = false) {
  const raw = unb64(keyBase64);
  if (raw.length !== 32) throw new Error("Invalid encryption configuration");
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, [
    decrypt ? "decrypt" : "encrypt",
  ]);
  const aad = new TextEncoder().encode(`elsewhere-drive-v1:${user}`);
  if (decrypt) {
    const [version, iv, data] = value.split(".");
    if (version !== "v1") throw new Error("Invalid encrypted token");
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: unb64(iv), additionalData: aad },
      key,
      unb64(data),
    );
    return new TextDecoder().decode(plain);
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: aad },
    key,
    new TextEncoder().encode(value),
  );
  return `v1.${b64(iv)}.${b64(new Uint8Array(encrypted))}`;
}

export async function boundedBody(request, limit) {
  const declared = Number(request.headers.get("content-length"));
  if (declared > limit) fail("File is larger than the 10 MB limit.", 413);
  const reader = request.body?.getReader();
  if (!reader) fail("Choose a file first.");
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      fail("File is larger than the 10 MB limit.", 413);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  return bytes;
}

export function createDriveHandler(config, fetcher = fetch, { authenticateUpload, authenticateDownload, transformDownload } = {}) {
  // Only the separate MCP upload endpoint supplies this resolver. It verifies
  // a short-lived capability bound to one uploader and one pending document.
  const uploadOnly = typeof authenticateUpload === "function";
  const downloadOnly = typeof authenticateDownload === "function";
  const capabilityOnly = uploadOnly || downloadOnly;
  const json = (value, headers, status = 200) =>
    new Response(JSON.stringify(value), {
      status,
      headers: { ...headers, "Content-Type": "application/json" },
    });
  return async (request) => {
    const origin = request.headers.get("origin");
    const cors = {
      "Access-Control-Allow-Origin": capabilityOnly ? "*" : origin || "",
      Vary: "Origin",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    };
    if (!capabilityOnly && (!origin || !config.origins?.includes(origin)))
      return json(
        { message: "Website origin is not allowed." },
        { "Cache-Control": "no-store" },
        403,
      );
    if (request.method === "OPTIONS")
      return new Response(null, {
        status: 204,
        headers: {
          ...cors,
          "Access-Control-Allow-Methods": "POST, OPTIONS",
          "Access-Control-Allow-Headers": "authorization, apikey, content-type",
          "Access-Control-Max-Age": "600",
        },
      });
    let lease = null;
    let fileWriteStarted = false;
    let rpc;
    try {
      if (request.method !== "POST") fail("Use POST for file requests.", 405);
      if (
        ![
          config.supabaseUrl,
          config.publishableKey,
          config.serviceKey,
          config.clientId,
          config.clientSecret,
          config.encryptionKey,
        ].every(Boolean)
      )
        fail(
          "File service is being connected by the site owner. Please try again later.",
          503,
        );
      const bearer = request.headers.get("authorization") || "";
      if (!/^Bearer [A-Za-z0-9._-]+$/.test(bearer))
        fail("Sign in with Google to access files.", 401);
      const uploadIdentity = uploadOnly ? await authenticateUpload(request) : downloadOnly ? await authenticateDownload(request) : null;
      let user = uploadIdentity?.user;
      if (!capabilityOnly) {
        const auth = await fetcher(`${config.supabaseUrl}/auth/v1/user`, {
          headers: { Authorization: bearer, apikey: config.publishableKey },
        });
        if (!auth.ok) fail("Your sign-in expired. Sign in with Google again.", 401);
        user = await auth.json();
      }
      const googleSubs = (user.identities || [])
        .filter((i) => i.provider === "google")
        .map((i) => i.identity_data?.sub || i.id);
      if (!UUID.test(user.id) || !googleSubs.length)
        fail("Google sign-in is required.", 403);
      rpc = async (action, id = null, data = {}, actor = user.id) => {
        const res = await fetcher(
          `${config.supabaseUrl}/rest/v1/rpc/ew_drive_service`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${config.serviceKey}`,
              apikey: config.serviceKey,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              p_action: action,
              p_user: actor,
              p_id: id,
              p_data: data,
            }),
          },
        );
        if (!res.ok) {
          const error = await res.json().catch(() => ({}));
          if (error.code === "42501")
            fail("File unavailable or you do not have access.", 403);
          if (isConflictError(error))
            fail(
              "This upload is still being processed. Wait a few minutes, refresh, and try again.",
              409,
            );
          // Database diagnostics must never echo credential arguments.
          fail(
            "The file record could not be updated. Refresh and try again.",
            409,
          );
        }
        return res.json();
      };
      const url = new URL(request.url),
        action = uploadOnly ? "upload" : downloadOnly ? "download" : url.searchParams.get("action"),
        id = capabilityOnly ? uploadIdentity.document_id : url.searchParams.get("id");
      const refresh = async (refreshToken, own = true) => {
        const response = await fetcher("https://oauth2.googleapis.com/token", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            client_id: config.clientId,
            client_secret: config.clientSecret,
            refresh_token: refreshToken,
            grant_type: "refresh_token",
          }),
        });
        if (!response.ok)
          fail(
            own
              ? "Reconnect your Google Drive, then try again."
              : "The uploader needs to reconnect their Google Drive before this file can be opened.",
            409,
            "DRIVE_RECONNECT",
          );
        const result = await response.json();
        if (!result.access_token)
          fail(
            "Google Drive did not authorize file access.",
            409,
            "DRIVE_RECONNECT",
          );
        return result;
      };
      const drive = async (path, token, options = {}, allowMissing = false) => {
        const response = await fetcher(`${API}${path}`, {
          ...options,
          headers: { ...options.headers, Authorization: `Bearer ${token}` },
        });
        if (allowMissing && response.status === 404) return null;
        if (!response.ok) {
          if ([401, 403].includes(response.status)) {
            const body = await response.json().catch(() => ({}));
            const reason = body.error?.errors?.[0]?.reason;
            if (/quota|limit/i.test(reason || ""))
              fail(
                "Google Drive's storage or request allowance is full. Free some space or try again later.",
                429,
                "DRIVE_QUOTA",
              );
            fail(
              "Google Drive access was denied. The uploader may need to reconnect Drive.",
              409,
              "DRIVE_RECONNECT",
            );
          }
          if (response.status === 429)
            fail(
              "Google Drive is busy. Try again later; no paid upgrade is requested.",
              429,
              "DRIVE_QUOTA",
            );
          if (response.status === 404)
            fail(
              "This file was moved out of app access or removed from Google Drive.",
              404,
            );
          fail("Google Drive is temporarily unavailable. Please retry.", 503);
        }
        return response;
      };
      const accountToken = async (owner) => {
        const account = await rpc("account-get", null, {}, owner);
        if (!account)
          fail(
            owner === user.id
              ? "Reconnect your Google Drive before uploading."
              : "The uploader needs to connect Google Drive.",
            409,
            "DRIVE_RECONNECT",
          );
        const refreshToken = await tokenCipher(
          config.encryptionKey,
          owner,
          account.encrypted_token,
          true,
        );
        const token = await refresh(refreshToken, owner === user.id);
        return { account, token: token.access_token };
      };
      if (action === "connect") {
        const input = JSON.parse(
          new TextDecoder().decode(await boundedBody(request, 20000)),
        );
        if (
          typeof input.refreshToken !== "string" ||
          input.refreshToken.length < 10 ||
          input.refreshToken.length > 12000
        )
          fail(
            "Google Drive permission is missing. Sign in again and allow file access.",
            409,
            "DRIVE_RECONNECT",
          );
        const token = await refresh(input.refreshToken);
        if (token.scope && !token.scope.split(" ").includes(SCOPE))
          fail(
            "Allow access to files created by elsewhere when signing in.",
            409,
            "DRIVE_RECONNECT",
          );
        const identity = await fetcher(
          "https://openidconnect.googleapis.com/v1/userinfo",
          { headers: { Authorization: `Bearer ${token.access_token}` } },
        );
        if (!identity.ok)
          fail("Google account could not be verified. Sign in again.", 403);
        const google = await identity.json();
        if (!googleSubs.includes(google.sub))
          fail(
            "Use the same Google account for sign-in and file storage.",
            403,
          );
        // Probe Drive with this token before retaining it. No broad Drive scope.
        await drive("/about?fields=storageQuota", token.access_token);
        await rpc("account-put", null, {
          google_sub: google.sub,
          encrypted_token: await tokenCipher(
            config.encryptionKey,
            user.id,
            input.refreshToken,
          ),
        });
        return json({ connected: true }, cors);
      }
      if (action === "disconnect") {
        const account = await rpc("account-get");
        if (account) {
          const refreshToken = await tokenCipher(
            config.encryptionKey,
            user.id,
            account.encrypted_token,
            true,
          );
          const revoked = await fetcher(
            "https://oauth2.googleapis.com/revoke",
            {
              method: "POST",
              headers: { "Content-Type": "application/x-www-form-urlencoded" },
              body: new URLSearchParams({ token: refreshToken }),
            },
          );
          if (!revoked.ok) {
            const result = await revoked.json().catch(() => ({}));
            if (revoked.status !== 400 || result.error !== "invalid_token")
              fail(
                "Google did not confirm revocation. Your connection was retained; try again or manage access in your Google account.",
                503,
              );
          }
          await rpc("account-remove");
        }
        return json({ connected: false, revoked: true }, cors);
      }
      if (action === "status") {
        const a = await rpc("account-get");
        if (!a) return json({ connected: false }, cors);
        const { token } = await accountToken(user.id);
        const quota = await (
          await drive("/about?fields=storageQuota", token)
        ).json();
        return json(
          { connected: true, storageQuota: quota.storageQuota },
          cors,
        );
      }
      if (
        !["upload", "finish", "delete", "download"].includes(action) ||
        !UUID.test(id || "")
      )
        fail("Unknown file request.");
      if (action === "download") {
        const record = await rpc("read", id);
        const { token, account } = await accountToken(record.document.uploader_id);
        if (!ID.test(record.file_id)) fail("File mapping is unavailable.", 409);
        // Validate the mapping and type/size before streaming. A modified Drive
        // file must not bypass the site's size/type limits or impersonate a PDF.
        const info = await (
          await drive(
            `/files/${record.file_id}?fields=id,size,mimeType,trashed,appProperties`,
            token,
          )
        ).json();
        verifyFile(info, record.document);
        const response = await drive(
          `/files/${record.file_id}?alt=media`,
          token,
        );
        // A trusted server-only reader may process this authorised file. This
        // callback cannot be supplied by a browser or an ordinary Drive action.
        if(downloadOnly&&typeof transformDownload==='function')return await transformDownload({response,document:record.document,accessToken:token,folderId:account.folder_id});
        return new Response(response.body, {
          headers: {
            ...cors,
            "Content-Type": record.document.mime,
            "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(record.document.filename).replace(/'/g, "%27")}`,
            "Content-Length": String(record.document.byte_size),
          },
        });
      }
      // All writes are serialized per document for longer than the function's
      // 150-second free-plan lifetime. An uncertain network failure retains the
      // mapping, so My uploads can finish/delete it without orphaning a file.
      let newId = null;
      let connection = null;
      if (action === "upload") {
        connection = await accountToken(user.id);
        const ids = await (
          await drive(
            "/files/generateIds?count=1&space=drive&type=files",
            connection.token,
          )
        ).json();
        newId = ids.ids?.[0];
        if (!ID.test(newId || ""))
          fail("Google Drive could not reserve a file.", 503);
      }
      const leaseId = crypto.randomUUID();
      const record = await rpc("claim", id, {
        operation: action,
        lease_id: leaseId,
        file_id: newId,
      });
      lease = { id, lease_id: leaseId };
      const doc = record.document;
      if (!connection && record.file_id)
        connection = await accountToken(user.id);
      if (!record.file_id && action === "delete") {
        await rpc("delete-complete", id, lease);
        lease = null;
        return json({ deleted: true }, cors);
      }
      if (!ID.test(record.file_id || ""))
        fail(
          "No file has arrived yet. Remove this incomplete record and retry.",
          409,
        );
      const token = connection.token;
      if (action === "delete") {
        fileWriteStarted = true;
        await drive(
          `/files/${record.file_id}`,
          token,
          { method: "DELETE" },
          true,
        );
        await rpc("delete-complete", id, lease);
        lease = null;
        return json({ deleted: true }, cors);
      }
      if (action === "upload") {
        if (request.headers.get("content-type")?.split(";")[0] !== doc.mime)
          fail("The file type does not match this upload.");
        const bytes = await boundedBody(request, MAX);
        if (bytes.length !== Number(doc.byte_size))
          fail("The file size does not match this upload.");
        const quota = await (
          await drive("/about?fields=storageQuota", token)
        ).json();
        if (
          quota.storageQuota?.limit &&
          BigInt(quota.storageQuota.limit) -
            BigInt(quota.storageQuota.usage || 0) <
            BigInt(bytes.length)
        )
          fail(
            "Your Google Drive is full. Free some space and retry.",
            409,
            "DRIVE_QUOTA",
          );
        let folder = connection.account.folder_id;
        if (folder) {
          const check = await drive(
            `/files/${encodeURIComponent(folder)}?fields=id,trashed,mimeType`,
            token,
            {},
            true,
          );
          const existing = check && (await check.json());
          if (
            !existing ||
            existing.trashed ||
            existing.mimeType !== "application/vnd.google-apps.folder"
          )
            folder = null;
        }
        if (!folder) {
          const created = await (
            await drive("/files?fields=id", token, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                name: "elsewhere Travel Documents",
                mimeType: "application/vnd.google-apps.folder",
              }),
            })
          ).json();
          folder = created.id;
          if (!ID.test(folder || ""))
            fail("Google Drive could not create the document folder.", 503);
          await rpc("folder", null, { folder_id: folder });
        }
        // A generated ID is saved before creation. Retrying cannot create a
        // second file, even if Google completed an earlier interrupted request.
        const existing = await drive(
          `/files/${record.file_id}?fields=id`,
          token,
          {},
          true,
        );
        if (!existing) {
          fileWriteStarted = true;
          await drive("/files?fields=id", token, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              id: record.file_id,
              name: doc.filename,
              mimeType: doc.mime,
              parents: [folder],
              appProperties: { elsewhereDocument: doc.id },
            }),
          });
        }
        fileWriteStarted = true;
        const initiated = await fetcher(
          `${UPLOAD}/files/${record.file_id}?uploadType=resumable`,
          {
            method: "PATCH",
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
              "X-Upload-Content-Type": doc.mime,
              "X-Upload-Content-Length": String(bytes.length),
            },
            body: "{}",
          },
        );
        if (!initiated.ok || !initiated.headers.get("location"))
          fail(
            "Google Drive could not start the transfer. Try again later.",
            503,
          );
        const session = new URL(initiated.headers.get("location"));
        if (
          session.origin !== "https://www.googleapis.com" ||
          !session.pathname.startsWith("/upload/drive/")
        )
          fail("Google Drive returned an invalid transfer address.", 503);
        const response = await fetcher(session.href, {
          method: "PUT",
          headers: { "Content-Type": doc.mime },
          body: bytes,
        });
        if (!response.ok)
          fail(
            "Upload to Google Drive did not finish. Use My uploads to try finishing or remove it before retrying.",
            503,
          );
      }
      const info = await (
        await drive(
          `/files/${record.file_id}?fields=id,size,mimeType,trashed,appProperties`,
          token,
        )
      ).json();
      verifyFile(info, doc);
      await rpc("complete", id, {
        ...lease,
        size: info.size,
        mime: info.mimeType,
      });
      lease = null;
      return json({ ready: true }, cors);
    } catch (error) {
      // Do not log requests, provider responses, credentials or file contents.
      // Validation/quota/read failures before a file write can release now.
      if (lease && !fileWriteStarted) {
        try {
          await rpc("release", lease.id, lease);
        } catch {}
      }
      // Leave the lease in place on uncertain writes: the platform might
      // still be completing an outbound write. It safely expires in 5 minutes.
      return json(
        {
          message:
            error instanceof FileError
              ? error.message
              : "File service could not finish this request. Try again later.",
          code: error instanceof FileError ? error.code : "FILE_SERVICE_ERROR",
        },
        cors,
        error instanceof FileError ? error.status : 503,
      );
    }
  };
}
function verifyFile(info, doc) {
  if (
    info.trashed ||
    info.size !== String(doc.byte_size) ||
    info.mimeType !== doc.mime ||
    info.appProperties?.elsewhereDocument !== doc.id
  )
    fail(
      "The Drive file is incomplete or has changed. Ask its uploader to upload it again.",
      409,
    );
}
