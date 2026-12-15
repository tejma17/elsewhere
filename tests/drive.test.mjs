import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { webcrypto } from "node:crypto";
import {
  createDriveHandler,
  tokenCipher,
  boundedBody,
} from "../supabase/functions/drive/handler.mjs";
import { createMcpUploadHandler } from "../supabase/functions/mcp-upload/handler.mjs";
import { createDocumentReadHandler } from "../supabase/functions/document-read/handler.mjs";
globalThis.crypto ??= webcrypto;
const storageSource = await readFile(
  new URL("../public/js/auth-storage.js", import.meta.url),
  "utf8",
);
const { authStorage } = await import(
  `data:text/javascript;base64,${Buffer.from(storageSource).toString("base64")}`
);
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const D = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const origin = "https://planner.example";
const config = {
  supabaseUrl: "https://project.supabase.co",
  publishableKey: "public-key",
  serviceKey: "server-only-key",
  clientId: "client-id",
  clientSecret: "server-client-secret",
  encryptionKey: Buffer.alloc(32, 42).toString("base64"),
  origins: [origin],
};
const response = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });

function fixture() {
  const state = {
    accounts: new Map(),
    files: new Map(),
    requests: [],
    quota: "15000000000",
    usage: "0",
    sub: "google-a",
    scope: "openid https://www.googleapis.com/auth/drive.file",
    revoked: false,
    revokeFailure: false,
    denyRead: false,
    failAfterWrite: false,
    lease: null,
    leaseConflictCode: "PT409",
  };
  state.doc = {
    id: D,
    trip_id: "trip-id",
    uploader_id: A,
    backend: "drive",
    filename: "ticket.pdf",
    byte_size: 5,
    mime: "application/pdf",
    private: false,
    status: "pending",
  };
  let seq = 0;
  const fetcher = async (url, options = {}) => {
    url = String(url);
    state.requests.push({ url, options });
    if (url.endsWith("/auth/v1/user")) {
      const bearer = options.headers.Authorization;
      const id =
        bearer === "Bearer user-a" ? A : bearer === "Bearer user-b" ? B : null;
      return id
        ? response({
            id,
            identities: [
              {
                provider: "google",
                identity_data: { sub: id === A ? "google-a" : "google-b" },
              },
            ],
          })
        : response({}, 401);
    }
    if (url.endsWith("/rpc/ew_drive_service")) {
      assert.equal(
        options.headers.Authorization,
        `Bearer ${config.serviceKey}`,
      );
      const {
        p_action: action,
        p_user: actor,
        p_id: id,
        p_data: data,
      } = JSON.parse(options.body);
      if (action === "account-get")
        return response(state.accounts.get(actor) || null);
      if (action === "account-put") {
        state.accounts.set(actor, { ...data, folder_id: null });
        return response({ connected: true });
      }
      if (action === "account-remove") {
        state.accounts.delete(actor);
        return response({ connected: false });
      }
      if (action === "folder") {
        state.accounts.get(actor).folder_id = data.folder_id;
        return response({});
      }
      if (
        id !== D ||
        !state.doc ||
        (actor !== A &&
          (action !== "read" ||
            state.doc.private ||
            state.doc.status !== "ready" ||
            state.denyRead))
      )
        return response({ code: "42501" }, 403);
      if (action === "read")
        return response({ document: state.doc, file_id: state.fileId });
      if (action === "claim") {
        if (state.lease) return response({ code: state.leaseConflictCode }, 409);
        state.lease = data.lease_id;
        state.fileId ||= data.file_id;
        return response({ document: state.doc, file_id: state.fileId });
      }
      assert.equal(data.lease_id, state.lease);
      if (action === "complete") {
        assert.equal(data.size, "5");
        assert.equal(data.mime, "application/pdf");
        state.doc.status = "ready";
        state.lease = null;
        return response({});
      }
      if (action === "delete-complete") {
        state.doc = null;
        state.lease = null;
        return response({});
      }
      if (action === "release") {
        state.lease = null;
        return response({});
      }
      throw new Error(`Unexpected RPC action ${action}`);
    }
    if (url === "https://oauth2.googleapis.com/revoke") {
      assert.equal(options.method, "POST");
      assert.equal(options.body.get("token"), "synthetic-refresh-a");
      if (state.revokeFailure) return response({ error: "server_error" }, 503);
      state.revoked = true;
      return response({});
    }
    if (url === "https://oauth2.googleapis.com/token") {
      assert.equal(options.body.get("client_secret"), config.clientSecret);
      assert.equal(options.body.get("refresh_token"), "synthetic-refresh-a");
      return state.revoked
        ? response({ error: "invalid_grant" }, 400)
        : response({
            access_token: "synthetic-google-access",
            scope: state.scope,
          });
    }
    if (url === "https://openidconnect.googleapis.com/v1/userinfo")
      return response({ sub: state.sub });
    if (options.method !== "PUT")
      assert.equal(
        options.headers.Authorization,
        "Bearer synthetic-google-access",
      );
    const parsed = new URL(url);
    if (parsed.pathname === "/drive/v3/about")
      return response({
        storageQuota: { limit: state.quota, usage: state.usage },
      });
    if (parsed.pathname === "/drive/v3/files/generateIds")
      return response({ ids: [`reserved-file-${++seq}`] });
    if (parsed.pathname === "/drive/v3/files" && options.method === "POST") {
      const metadata = JSON.parse(options.body);
      if (metadata.mimeType === "application/vnd.google-apps.folder") {
        state.files.set("folder-created", {
          id: "folder-created",
          ...metadata,
        });
        return response({ id: "folder-created" });
      }
      state.files.set(metadata.id, {
        ...metadata,
        size: "0",
        bytes: new Uint8Array(),
      });
      return response({ id: metadata.id });
    }
    const match = parsed.pathname.match(
      /^\/(upload\/)?drive\/v3\/files\/([a-zA-Z0-9_-]+)$/,
    );
    assert(match, `Unexpected endpoint ${parsed.pathname}`);
    const file = state.files.get(match[2]);
    if (!file) return response({}, 404);
    if (options.method === "PATCH") {
      assert.equal(parsed.searchParams.get("uploadType"), "resumable");
      assert.equal(options.headers["X-Upload-Content-Length"], "5");
      return new Response(null, {
        headers: {
          location: `https://www.googleapis.com/upload/drive/v3/files/${match[2]}?upload_id=synthetic-session`,
        },
      });
    }
    if (options.method === "PUT") {
      file.bytes = options.body;
      file.size = String(file.bytes.length);
      if (state.failAfterWrite)
        throw new Error(
          "simulated connection lost after Google saved the bytes",
        );
      return response(file);
    }
    if (options.method === "DELETE") {
      state.files.delete(match[2]);
      return new Response(null, { status: 204 });
    }
    if (parsed.searchParams.get("alt") === "media")
      return new Response(file.bytes);
    return response(file);
  };
  const handler = createDriveHandler(config, fetcher);
  const call = (action, actor = "a", body = {}, id = null, overrides = {}) => {
    const url = new URL("https://project.supabase.co/functions/v1/drive");
    url.searchParams.set("action", action);
    if (id) url.searchParams.set("id", id);
    return handler(
      new Request(url, {
        method: "POST",
        headers: {
          origin,
          Authorization: `Bearer user-${actor}`,
          "Content-Type":
            body instanceof Uint8Array ? "application/pdf" : "application/json",
          ...overrides,
        },
        body: body instanceof Uint8Array ? body : JSON.stringify(body),
      }),
    );
  };
  const connect = () =>
    call("connect", "a", { refreshToken: "synthetic-refresh-a" });
  const upload = () =>
    call("upload", "a", new TextEncoder().encode("%PDF-"), D);
  return { state, handler, call, connect, upload, fetcher };
}

test("inline upload capabilities cannot choose another document or invoke Drive downloads", async () => {
  const f=fixture();await f.connect();const token="a".repeat(64);let completed=false,checks=0;
  const handler=createMcpUploadHandler(config,async(url,options)=>{
    if(String(url).endsWith("/rpc/ew_mcp_document_upload_service")){
      checks++;const args=JSON.parse(options.body);
      if(args.p_token!==token)return response({},403);
      if(args.p_action==="authorize")return response(completed?{completed:true,result:{status:"saved",document_id:D,attached:true}}:{user_id:A,google_sub:"google-a",document_id:D,ready:f.state.doc.status==="ready"});
      assert.equal(f.state.doc.status,"ready");completed=true;return response({status:"saved",document_id:D,attached:true});
    }
    return f.fetcher(url,options);
  });
  const request=()=>new Request("https://project.supabase.co/functions/v1/mcp-upload?action=download&id=some-other-file",{method:"POST",headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/pdf"},body:new TextEncoder().encode("%PDF-")});
  const uploaded=await handler(request());assert.equal(uploaded.status,200);assert.equal((await uploaded.json()).document_id,D);
  assert.equal(uploaded.headers.get("access-control-allow-origin"),"*");
  const count=f.state.requests.length;
  assert.equal((await handler(request())).status,200);assert.equal(f.state.requests.length,count);
  assert.equal((await handler(new Request("https://project.supabase.co/functions/v1/mcp-upload",{method:"POST",headers:{Authorization:"Bearer invalid"}}))).status,401);
  assert.equal(checks,3);
  assert(!f.state.requests.some(r=>r.options.method==="DELETE"));
});

test("Google tokens are removed before browser auth persistence, including old sessions", () => {
  const values = new Map();
  const captured = [];
  const local = {
    getItem: (k) => values.get(k) ?? null,
    setItem: (k, v) => values.set(k, v),
    removeItem: (k) => values.delete(k),
  };
  const adapter = authStorage(local, (t) => captured.push(t));
  adapter.setItem(
    "session",
    JSON.stringify({
      access_token: "app-session",
      refresh_token: "app-refresh",
      provider_token: "google-access",
      provider_refresh_token: "google-refresh",
      user: { id: A },
    }),
  );
  assert(!values.get("session").includes("google-"));
  assert.equal(
    JSON.parse(adapter.getItem("session")).refresh_token,
    "app-refresh",
  );
  assert.deepEqual(captured, ["google-refresh"]);
  values.set(
    "old",
    JSON.stringify({
      provider_token: "old-access",
      provider_refresh_token: "old-refresh",
      access_token: "app",
    }),
  );
  adapter.getItem("old");
  assert(!values.get("old").includes("old-"));
  adapter.setItem("pkce", "a-verifier/plain");
  assert.equal(adapter.getItem("pkce"), "a-verifier/plain");
});
test("encrypted provider authorization is authenticated and bound to its user", async () => {
  const encrypted = await tokenCipher(
    config.encryptionKey,
    A,
    "synthetic-refresh-a",
  );
  assert(!encrypted.includes("synthetic"));
  assert.equal(
    await tokenCipher(config.encryptionKey, A, encrypted, true),
    "synthetic-refresh-a",
  );
  await assert.rejects(() =>
    tokenCipher(config.encryptionKey, B, encrypted, true),
  );
  const parts = encrypted.split(".");
  parts[2] = (parts[2][0] === "A" ? "B" : "A") + parts[2].slice(1);
  await assert.rejects(() =>
    tokenCipher(config.encryptionKey, A, parts.join("."), true),
  );
});
test("gateway requires an allowed origin and verifies the app session", async () => {
  const f = fixture();
  assert.equal((await f.call("status", "unknown")).status, 401);
  assert.equal(
    (
      await f.call("status", "a", {}, null, {
        origin: "https://untrusted.example",
      })
    ).status,
    403,
  );
  const before = f.state.requests.length;
  const preflight = await f.handler(
    new Request("https://project.supabase.co/functions/v1/drive", {
      method: "OPTIONS",
      headers: { origin },
    }),
  );
  assert.equal(preflight.status, 204);
  assert.equal(f.state.requests.length, before);
  assert.deepEqual(await (await f.call("status")).json(), { connected: false });
});
test("connection rejects another Google identity and missing Drive scope", async () => {
  const f = fixture();
  f.state.sub = "google-someone-else";
  assert.equal((await f.connect()).status, 403);
  assert.equal(f.state.accounts.size, 0);
  f.state.sub = "google-a";
  f.state.scope = "openid email";
  assert.equal((await f.connect()).status, 409);
  assert.equal(f.state.accounts.size, 0);
});
test("owner upload and member download use a private Drive file without exposing credentials", async () => {
  const f = fixture();
  assert.equal((await f.connect()).status, 200);
  const account = f.state.accounts.get(A);
  assert(!account.encrypted_token.includes("synthetic-refresh"));
  const uploaded = await f.upload();
  assert.equal(uploaded.status, 200);
  assert.deepEqual(await uploaded.json(), { ready: true });
  assert.equal(f.state.doc.status, "ready");
  const downloaded = await f.call("download", "b", {}, D);
  assert.equal(downloaded.status, 200);
  assert.equal(await downloaded.text(), "%PDF-");
  assert.equal(downloaded.headers.get("cache-control"), "no-store");
  assert.equal(downloaded.headers.get("content-type"), "application/pdf");
  assert(!f.state.requests.some((r) => r.url.includes("permissions")));
  assert.equal(f.state.files.size, 2); // one private folder and one file
  assert.equal((await f.call("delete", "a", {}, D)).status, 200);
  assert.equal(f.state.files.size, 1);
  assert.equal(f.state.doc, null);
});
test("denied reads never fetch uploader authorization, and changed Drive metadata is rejected", async () => {
  const f = fixture();
  await f.connect();
  await f.upload();
  f.state.denyRead = true;
  let start = f.state.requests.length;
  assert.equal((await f.call("download", "b", {}, D)).status, 403);
  assert(
    !f.state.requests
      .slice(start)
      .some((r) => r.url.includes("oauth2.googleapis.com")),
  );
  f.state.denyRead = false;
  f.state.doc.private = true;
  assert.equal((await f.call("download", "b", {}, D)).status, 403);
  f.state.files.get(f.state.fileId).size = "100000000";
  assert.equal((await f.call("download", "a", {}, D)).status, 409);
});
test("quota and revocation produce recoverable messages without upgrades or leaked tokens", async () => {
  const f = fixture();
  await f.connect();
  f.state.usage = f.state.quota;
  const full = await f.upload();
  assert.equal(full.status, 409);
  assert.equal((await full.json()).code, "DRIVE_QUOTA");
  assert.equal(f.state.files.size, 0);
  assert.equal(f.state.lease, null);
  f.state.revoked = true;
  const revoked = await f.call("status");
  assert.equal(revoked.status, 409);
  const body = await revoked.text();
  assert(body.includes("Reconnect"));
  assert(!body.includes("synthetic"));
  assert(!body.includes(config.clientSecret));
});
test("an uncertain upload retains its file mapping for safe finish/delete recovery", async () => {
  const f = fixture();
  await f.connect();
  f.state.failAfterWrite = true;
  const upload = await f.upload();
  assert.equal(upload.status, 503);
  const id = f.state.fileId;
  assert.equal(f.state.doc.status, "pending");
  assert.equal(f.state.files.get(id).size, "5");
  assert(!f.state.requests.some((r) => r.options.method === "DELETE"));
  assert.equal((await f.call("finish", "a", {}, D)).status, 409);
  f.state.lease = null; // SQL expires it after five minutes; actual SQL tested separately.
  assert.equal((await f.call("finish", "a", {}, D)).status, 200);
  assert.equal(f.state.fileId, id);
  assert.equal(f.state.files.size, 2);
});

test("new and legacy lease conflicts retain upload recovery guidance without retrying", async () => {
  for (const code of ["PT409", "40001"]) {
    const f = fixture();
    await f.connect();
    f.state.lease = "another-upload";
    f.state.leaseConflictCode = code;
    const result = await f.upload();
    assert.equal(result.status, 409);
    const body = await result.text();
    assert.match(body, /still being processed/);
    assert.doesNotMatch(body, /PT409|40001|server-only|synthetic-refresh/);
    const claims = f.state.requests.filter(r => r.url.endsWith("/rpc/ew_drive_service") && JSON.parse(r.options.body).p_action === "claim");
    assert.equal(claims.length, 1);
    assert.equal(f.state.doc.status, "pending");
  }
});
test("revocation removes only the caller's grant and keeps Drive files intact", async () => {
  const f = fixture();
  await f.connect();
  await f.upload();
  const before = f.state.files.size;
  assert.equal((await f.call("disconnect", "b")).status, 200);
  assert(f.state.accounts.has(A));
  assert(!f.state.revoked);
  const result = await f.call("disconnect");
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { connected: false, revoked: true });
  assert(f.state.revoked);
  assert(!f.state.accounts.has(A));
  assert.equal(f.state.files.size, before);
  assert.equal((await f.call("disconnect")).status, 200);
  assert.equal((await f.call("download", "b", {}, D)).status, 409);
});
test("a failed provider revocation retains the encrypted grant for retry", async () => {
  const f = fixture();
  await f.connect();
  f.state.revokeFailure = true;
  const result = await f.call("disconnect");
  assert.equal(result.status, 503);
  assert((await result.text()).includes("retained"));
  assert(f.state.accounts.has(A));
  assert(!f.state.revoked);
});
test("streamed request bounds cannot be bypassed with missing content-length", async () => {
  const req = new Request("https://example.test", {
    method: "POST",
    body: new Uint8Array(11),
  });
  await assert.rejects(() => boundedBody(req, 10), /limit/);
  const ok = new Request("https://example.test", {
    method: "POST",
    body: new Uint8Array(5),
  });
  assert.equal((await boundedBody(ok, 10)).length, 5);
});

test('document reader capabilities download only the authorised shared file and return safe errors',async()=>{
  const f=fixture();await f.connect();await f.upload();
  const capability='a'.repeat(64);let denied=false,saved;
  const gateway=createDocumentReadHandler(config,async(url,options={})=>{
    if(String(url).endsWith('/rpc/ew_document_read_service')){
      assert.equal(options.headers.Authorization,`Bearer ${config.serviceKey}`);
      const args=JSON.parse(options.body);
      if(denied||args.p_token!==capability)return response({message:'private internal diagnostics'},403);
      if(args.p_action==='save'){saved=args.p_data;return response({status:'ready',document_id:D});}
      return response({user_id:B,document_id:D});
    }
    return f.fetcher(url,options);
  });
  const call=(action,token=capability,body)=>gateway(new Request(`https://project.supabase.co/functions/v1/document-read?action=${action}`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}));
  assert.equal((await call('download','not-a-capability')).status,401);
  assert.equal((await call('delete')).status,400);
  const file=await call('download');assert.equal(file.status,200);assert.equal((await file.arrayBuffer()).byteLength,5);
  assert(!f.state.requests.some(r=>r.url.endsWith('/auth/v1/user')&&r.options.headers.Authorization===`Bearer ${capability}`));
  assert.equal((await call('save',capability,{text:'Booking AB123',method:'pdf',pages:1,truncated:false})).status,200);
  assert.equal(saved.text,'Booking AB123');
  denied=true;const blocked=await call('download');assert.equal(blocked.status,409);assert(!(await blocked.text()).includes('internal diagnostics'));
});

test('background reading converts one authorised file, cleans temporary Docs and preserves the original',async()=>{
 const f=fixture();await f.connect();await f.upload();
 const capability='b'.repeat(64),original=f.state.fileId;let saved,deny=false,invalidSession=false,exportFails=false,quota=false,cleanup=0,conversions=0;
 const metadata={id:'temporary-reader-file',mimeType:'application/vnd.google-apps.document',appProperties:{elsewhereReaderTemporary:'true',elsewhereReadDocument:D}};
 const gateway=createDocumentReadHandler(config,async(url,options={})=>{
  url=String(url);
  if(url.endsWith('/rpc/ew_document_read_service')){
   const args=JSON.parse(options.body);assert.equal(args.p_token,capability);
   if(deny)return response({message:'private internals'},403);
   if(args.p_action==='save'){saved=args.p_data;return response({status:'ready',document_id:D});}
   return response({user_id:B,document_id:D});
  }
  const parsed=new URL(url);
  if(parsed.pathname==='/drive/v3/files'&&parsed.searchParams.has('q')){assert(parsed.searchParams.get('q').includes("elsewhereReaderTemporary"));return response({files:[]});}
  if(parsed.pathname==='/upload/drive/v3/files'&&options.method==='POST'){
   conversions++;assert.equal(options.headers.Authorization,'Bearer synthetic-google-access');
   if(quota)return response({error:{errors:[{reason:'storageQuotaExceeded'}],message:'private provider diagnostics'}},403);
   const meta=JSON.parse(options.body);assert.equal(meta.mimeType,metadata.mimeType);assert.equal(meta.appProperties.elsewhereReadDocument,D);
   return new Response(null,{headers:{location:invalidSession?'https://evil.test/upload':'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=synthetic-read'}});
  }
  if(parsed.pathname==='/upload/drive/v3/files'&&options.method==='PUT'){assert.equal(options.body.byteLength,5);return response(metadata);}
  if(parsed.pathname==='/drive/v3/files/'+metadata.id+'/export')return exportFails?response({error:'provider diagnostics'},500):new Response('Paid INR 1,250 for booking AB123.');
  if(parsed.pathname==='/drive/v3/files/'+metadata.id&&options.method==='DELETE'){cleanup++;return new Response(null,{status:204});}
  assert.notEqual(parsed.hostname,'evil.test','Tokens and bytes never follow an untrusted conversion address');
  return f.fetcher(url,options);
 });
 const prepare=()=>gateway(new Request('https://project.supabase.co/functions/v1/document-read?action=prepare',{method:'POST',headers:{Authorization:'Bearer '+capability}}));
 const result=await prepare();assert.equal(result.status,200);assert.equal(saved.text,'Paid INR 1,250 for booking AB123.');assert.equal(saved.method,'drive');assert.equal(saved.pages,null);assert.equal(cleanup,1);assert(f.state.files.has(original));
 assert(!JSON.stringify(await result.json()).includes('synthetic-google-access'));
 exportFails=true;const failed=await prepare();assert.equal(failed.status,503);assert.equal(cleanup,2);assert(!(await failed.text()).includes('provider diagnostics'));assert(f.state.files.has(original));
 invalidSession=true;assert.equal((await prepare()).status,503);assert.equal(cleanup,2);
 quota=true;const limited=await prepare();assert.equal(limited.status,429);assert.match((await limited.json()).message,/allowance/);
 deny=true;const before=conversions;assert.equal((await prepare()).status,409);assert.equal(conversions,before,'Denied file access never starts conversion');
});
