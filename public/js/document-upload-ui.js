/* Shared upload form for the website and the sandboxed MCP App. */
(() => {
  const e = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const types = { pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png" };
  const validFile = file => {
    const mime = file && types[file.name.split(".").at(-1).toLowerCase()];
    if (!mime || file.type && file.type !== mime) throw new Error("Choose a PDF, DOCX, JPEG or PNG file.");
    if (!file.size || file.size > 10485760) throw new Error("Choose a non-empty file up to 10 MB.");
    return mime;
  };
  self.ElsewhereDocumentUpload = {
    mount(root, context, { upload, optimize = false, chooseChatFile, openLink } = {}) {
      let file, operation, previousKey, controller, finished = false, dateEdited = false;
      const targets = context.targets || [];
      const selected = context.target_id ? `${context.target_kind}:${context.target_id}` : "";
      const targetType = kind => ({ bookings: "stay", tickets: "transport", other: "place", ids: "" })[kind] || "";
      const category = context.kind || "other", initialType = context.target_kind ?? targetType(category);
      const targetOptions = type => targets.filter(t => t.kind === type).map(t => `<option value="${e(t.kind+":"+t.id)}" ${selected===t.kind+":"+t.id?"selected":""}>${e(t.title)}</option>`).join("");
      const initialDate = context.date || targets.find(t => `${t.kind}:${t.id}` === selected)?.date || context.trip_start_date || "";
      root.innerHTML = `<section class="document-upload"><div class="upload-heading"><span class="upload-mark" aria-hidden="true">↥</span><div><p class="upload-brand">elsewhere</p><h1>Upload a document</h1><p>${e(context.trip_name)}</p></div></div><form><label class="upload-file-zone"><strong>Choose a file</strong><span>PDF, DOCX, JPEG or PNG · up to 10 MB</span><input type="file" name="file" accept=".pdf,.docx,.jpg,.jpeg,.png"></label>${chooseChatFile ? '<button type="button" class="upload-chat">Use chat attachment</button>' : ""}<label>Document name<input name="filename" maxlength="240" required placeholder="Choose a file first"></label><div class="upload-fields"><label>Category<select name="kind">${[["tickets","Ticket"],["bookings","Booking"],["ids","ID"],["other","Other"]].map(([id,label])=>`<option value="${id}" ${id===category?"selected":""}>${label}</option>`).join("")}</select></label><label>Related date · optional<input name="date" type="date" value="${e(initialDate)}"></label></div><div class="upload-fields"><label>Attach to<select name="target_kind">${[["place","Place"],["stay","Stay / hotel"],["transport","Transport"],["","Trip documents only"]].map(([id,label])=>`<option value="${id}" ${id===initialType?"selected":""}>${label}</option>`).join("")}</select></label><label>Choose item · optional<select name="target"><option value="">No attachment</option>${targetOptions(initialType)}</select></label></div><label class="upload-private"><input type="checkbox" name="private" ${context.private?"checked":""}><span>Keep private<small>Only you can view this file.</small></span></label><p class="upload-note">Saved in Google Drive. Shared unless you choose Keep private.</p><div class="upload-progress" hidden><progress max="100" value="0" aria-label="Upload progress"></progress></div><p class="upload-status" role="status" aria-live="polite"></p><div class="upload-actions"><button type="submit" class="upload-submit">Upload & attach</button><button type="button" class="upload-cancel" hidden>Cancel upload</button></div></form><a class="upload-fallback" href="${e(context.upload_url || "/trips")}" target="_blank" rel="noopener noreferrer">Open on elsewhere ↗</a></section>`;
      const form = root.querySelector("form"), status = root.querySelector(".upload-status"), submit = root.querySelector(".upload-submit"), cancel = root.querySelector(".upload-cancel");
      const progress = root.querySelector("progress"), progressBox = progress.parentElement;
      const updateTargets = () => {
        const input = form.elements.target, previous = input.value, type = form.elements.target_kind.value;
        input.innerHTML = '<option value="">No attachment</option>' + targetOptions(type);
        input.value = targets.some(t => t.kind === type && `${t.kind}:${t.id}` === previous) ? previous : "";
        input.disabled = !targets.some(t => t.kind === type);
        if (!dateEdited) form.elements.date.value = targets.find(t => `${t.kind}:${t.id}` === input.value)?.date || context.trip_start_date || "";
      };
      form.elements.kind.onchange = () => { form.elements.target_kind.value = targetType(form.elements.kind.value); updateTargets(); };
      form.elements.target_kind.onchange = updateTargets;
      form.elements.target.onchange = () => { if (!dateEdited) form.elements.date.value = targets.find(t => `${t.kind}:${t.id}` === form.elements.target.value)?.date || context.trip_start_date || ""; };
      form.elements.date.onchange = () => { dateEdited = true; };
      form.elements.date.onfocus = () => { if (!form.elements.date.value && context.trip_start_date) form.elements.date.value = context.trip_start_date; };
      form.elements.target.disabled = !targets.some(t => t.kind === initialType);

      const setFile = next => {
        try { validFile(next); file = next; form.elements.filename.value = next.name; status.textContent = `${next.name} · ${(next.size / 1048576).toFixed(2)} MB`; finished = false; submit.disabled = false; submit.textContent = "Upload & attach"; }
        catch (error) { file = null; status.textContent = error.message; }
      };
      form.elements.file.onchange = event => { if (event.target.files[0]) setFile(event.target.files[0]); };
      root.querySelector(".upload-chat")?.addEventListener("click", async () => {
        status.textContent = "Getting the attached file…";
        try { setFile(await chooseChatFile()); }
        catch { status.textContent = "Your AI couldn’t pass this file through. Choose the original file from your device instead."; }
      });
      root.querySelector(".upload-fallback").addEventListener("click", event => { if (openLink) { event.preventDefault(); openLink(context.upload_url); } });
      cancel.onclick = () => controller?.abort();
      form.onsubmit = async event => {
        event.preventDefault(); if (controller || finished) return;
        try {
          const mime = validFile(file), filename = form.elements.filename.value.trim();
          if (!filename) throw new Error("Give the document a name.");
          controller = new AbortController();
          const [target_kind, target_id] = form.elements.target.value.split(":");
          const meta = { filename, kind: form.elements.kind.value, private: form.elements.private.checked, ...(form.elements.date.value ? { date: form.elements.date.value } : {}), ...(target_id ? { target_kind, target_id } : {}) };
          const key = JSON.stringify([file.name,file.size,file.lastModified,meta]);
          if (key !== previousKey) { operation = crypto.randomUUID(); previousKey = key; }
          for (const input of form.querySelectorAll("input,select,button")) input.disabled = true;
          cancel.disabled = false; cancel.hidden = false; progressBox.hidden = false;
          let prepared = file;
          if (optimize) {
            status.textContent = "Preparing file…";
            const bytes = new Uint8Array(await file.arrayBuffer());
            const compact = await self.ElsewhereFiles.optimize(bytes, mime);
            controller.signal.throwIfAborted();
            prepared = new File([compact], file.name, { type: mime, lastModified: file.lastModified });
          }
          const result = await upload(prepared, { ...meta, mime, operation_id: operation }, (value, message) => { progress.value = value; status.textContent = message || (value===100 ? "Saving and attaching…" : `Uploading ${value}%`); }, controller.signal);
          status.textContent = result?.status === "uploaded_not_attached" ? result.note : "Document uploaded.";
          finished = true; submit.textContent = "Uploaded"; progress.value = 100;
        } catch (error) {
          status.textContent = error.name === "AbortError" ? "Upload cancelled. A file already being saved may still finish. Check Documents or retry this upload." : error.message || "Upload couldn’t finish. Check Documents, then retry.";
          submit.textContent = "Retry upload";
        } finally {
          controller = null; cancel.hidden = true;
          for (const input of form.querySelectorAll("input,select,button")) input.disabled = false;
          submit.disabled = finished;
        }
      };
      return { setFile, cancel: () => controller?.abort() };
    },
  };
})();
