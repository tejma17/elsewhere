/* Receives a single-file capability only after explicit file selection. */
self.ElsewhereUploadTransport = async (file, meta, begin, progress, signal) => {
  signal.throwIfAborted(); progress(0, "Preparing upload…");
  const prepared = await begin({ ...meta, byte_size: file.size });
  const data = prepared?.structuredContent;
  if (!data) throw new Error("Your AI couldn’t start the upload. Open the website upload link instead.");
  if (prepared.isError) throw new Error(data?.error || "This upload couldn’t start. Reopen the panel and try again.");
  if (data.status === "removed") throw new Error(data.note || "This upload was removed. Choose a new upload if you want to add the file again.");
  if (data.status !== "upload_ready") return data;
  signal.throwIfAborted();
  const secret = prepared._meta;
  if (!secret?.upload_token || !secret.upload_endpoint) throw new Error("Your AI couldn’t pass the upload details through. Open the website upload link instead.");
  const endpoint = new URL(secret.upload_endpoint);
  if (endpoint.protocol !== "https:" || !endpoint.hostname.endsWith(".supabase.co") || endpoint.pathname !== "/functions/v1/mcp-upload" || endpoint.search || endpoint.hash)
    throw new Error("Reopen the upload panel to continue.");
  return new Promise((resolve,reject) => {
    const xhr = new XMLHttpRequest(); xhr.open("POST",endpoint.href); xhr.setRequestHeader("Authorization",`Bearer ${secret.upload_token}`); xhr.setRequestHeader("Content-Type",meta.mime); xhr.timeout=160000;
    const abort=()=>xhr.abort();signal.addEventListener("abort",abort,{once:true});
    const cleanup=()=>signal.removeEventListener("abort",abort);
    xhr.upload.onprogress=e=>{if(e.lengthComputable)progress(Math.round(e.loaded/e.total*100));};
    xhr.onload=()=>{cleanup();let value;try{value=JSON.parse(xhr.responseText);}catch{}if(xhr.status>=200&&xhr.status<300&&["saved","uploaded_not_attached"].includes(value?.status))resolve(value);else reject(new Error(value?.message||"Upload couldn’t finish. Retry this upload or check Documents first."));};
    xhr.onerror=xhr.ontimeout=()=>{cleanup();reject(new Error("Connection interrupted. Retry this upload or check Documents first."));};
    xhr.onabort=()=>{cleanup();reject(new DOMException("Upload cancelled","AbortError"));};
    xhr.send(file);if(signal.aborted)xhr.abort();
  });
};
