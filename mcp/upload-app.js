import { App } from "@modelcontextprotocol/ext-apps";

const app = new App({ name: "elsewhere document upload", version: "1.3.0" });
const root = document.getElementById("upload-app");
app.onhostcontextchanged = context => { if (context.theme) document.documentElement.dataset.theme = context.theme; };
app.ontoolresult = result => {
  const context = result._meta?.upload_context;
  if (!context) return;
  const source = result._meta?.source_file;
  self.ElsewhereDocumentUpload.mount(root, context, {
    optimize: true,
    openLink: url => app.openLink({ url }),
    chooseChatFile: source ? async () => {
      const url = new URL(source.download_url);
      if (url.protocol !== "https:" || url.username || url.password || !(url.hostname === "files.oaiusercontent.com" || url.hostname.endsWith(".oaiusercontent.com"))) throw new Error("Unsupported file transfer");
      const response = await fetch(url.href, { credentials: "omit", redirect: "error", signal: AbortSignal.timeout(20000) });
      if (!response.ok || Number(response.headers.get("content-length"))>10485760) throw new Error("File unavailable");
      const reader = response.body.getReader(), chunks = []; let size = 0;
      for (;;) { const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>10485760){await reader.cancel();throw new Error("File too large");}chunks.push(value); }
      return new File(chunks, source.file_name || "Document.pdf", { type: source.mime_type || response.headers.get("content-type")?.split(";")[0] || "application/pdf" });
    } : undefined,
    upload: async (file, meta, progress, signal) => {
      const result = await self.ElsewhereUploadTransport(file, meta, args => app.callServerTool({ name:"begin_document_upload", arguments:{ trip_id:context.trip_id,...args } }), progress, signal);
      if (["saved", "uploaded_not_attached"].includes(result.status)) {
        // Share the outcome on the next chat turn, without sending a message or file contents.
        void app.updateModelContext({ structuredContent: { trip_id:context.trip_id, document_id:result.document_id, status:result.status, attached:Boolean(result.attached), operation_id:meta.operation_id } }).catch(()=>{});
      }
      return result;
    },
  });
};
app.connect().catch(()=>{root.textContent="This AI app couldn’t open the upload panel. Open the upload link from the tool response instead.";});
