import { config } from "/config.js";
import { RemoteStore } from "./store.js";
import { escapeHtml as e } from "./domain.js";
import { friendlyMessage } from "./errors.js";
import { attachmentTarget, documentUploadTargets } from "./document-upload-context.js";
const root = document.getElementById("upload-app"), params = new URLSearchParams(location.search);
async function start() {
  let snapshot, store, preview = false;
  if (!config.supabaseUrl || !config.supabasePublishableKey) {
    const { createTourDemo } = await import("./tour-demo.js");
    snapshot = createTourDemo().snapshot; preview = true;
  } else {
    if (!navigator.onLine) throw new Error("Connect to the internet to upload a document.");
    store = await new RemoteStore().init();
    // init() restores sign-in only; the main app prepares Drive separately.
    // This standalone page must check it before deciding to request consent.
    if (store.user) {
      root.innerHTML = '<section class="document-upload"><h1>Upload a document</h1><p role="status">Checking your Google Drive connection…</p></section>';
      await store.connectDriveSession();
    }
    if (!store.user || !store.driveConnected) {
      root.innerHTML = `<section class="document-upload"><h1>${store.user ? "Reconnect Google Drive" : "Sign in with Google"}</h1><p>${e(store.driveError || "Use your trip account to save files in your own Drive.")}</p><button id="sign-in">Continue with Google</button>${store.user ? '<button id="retry-drive">Check connection again</button>' : ''}<p><a class="upload-fallback" href="/trips">Your trips</a></p></section>`;
      root.querySelector("#sign-in").onclick = async () => { sessionStorage.setItem("elsewhere-return",location.pathname+location.search);await store.signIn(Boolean(store.user)); };
      root.querySelector("#retry-drive")?.addEventListener("click", () => location.reload());
      return;
    }
    const trip = params.get("trip");
    if (!/^[0-9a-f-]{36}$/i.test(trip || "")) throw new Error("Open the upload link from your AI to select a trip.");
    snapshot = await store.snapshot(trip);
  }
  const target = preview ? snapshot.places.find(p=>p.category==="stays") : attachmentTarget(snapshot,params.get("target_kind"),params.get("target"));
  const targets = documentUploadTargets(snapshot);
  const targetKind = preview ? "stay" : target?.display_kind;
  const context = { trip_start_date:snapshot.trip.start_date,trip_end_date:snapshot.trip.end_date,trip_id:snapshot.trip.id,trip_name:preview?"Demo trip · preview only":snapshot.trip.name,targets,target_kind:targetKind,target_id:target?.id,kind:["tickets","bookings","ids","other"].includes(params.get("kind"))?params.get("kind"):targetKind==="transport"?"tickets":targetKind==="stay"?"bookings":"other",private:params.get("private")==="1",upload_url:`/trips/${snapshot.trip.id}` };
  self.ElsewhereDocumentUpload.mount(root, context, { optimize:true, upload: async (file,meta,progress,signal) => {
    if (preview) throw new Error("Preview only. Uploads are available on the connected website.");
    return self.ElsewhereUploadTransport(file,meta,async args=>{
      const target = attachmentTarget(snapshot,args.target_kind,args.target_id);
      const {data,error} = await store.client.rpc("ew_mcp_begin_document_upload",{p_operation:args.operation_id,p_trip:snapshot.trip.id,p_data:{filename:args.filename,mime:args.mime,byte_size:args.byte_size,kind:args.kind,private:args.private,date:args.date||null},p_kind:target?.kind||null,p_target:target?.id||null});
      if(error)throw new Error(friendlyMessage(error));
      const {upload_token,...value}=data;
      return {structuredContent:value,_meta:{upload_token,upload_endpoint:`${config.supabaseUrl}/functions/v1/mcp-upload`}};
    },progress,signal);
  }});
}
const showError = error=>{root.innerHTML=`<section class="document-upload"><h1>Upload couldn’t open</h1><p>${e(friendlyMessage(error))}</p><a class="upload-fallback" href="/trips">Your trips ↗</a></section>`;};
start().catch(showError);
