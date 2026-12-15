import { isTripAdmin } from "./trip-permissions.js";
import { escapeHtml as e, validateFile } from "./domain.js";
import { icon } from "./icons.js";
import { linkedDocuments } from "./transport.js";
import { confirmRemoval } from "./confirm.js";

export function createAttachmentPicker({
  store,
  snapshot,
  kind = "place",
  target = null,
}) {
  if (store.local) return {
    body: '<p class="settings-help">Save this stop, then sign in to attach tickets, bookings and other documents.</p>',
    setTarget() {}, mount() {}, validate() {}, async save() {}, close() {},
  };
  let form,
    controller,
    uploaded = null,
    initial = [],
    selected = [],
    targetId = target?.id;
  const revisions = new Map();
  const documents = new Map(
    (snapshot.documents || [])
      .filter((doc) => doc.status === "ready")
      .map((doc) => [doc.id, doc]),
  );
  const body = `<section class="inline-attachments" aria-label="${kind === "transport" ? "Tickets" : "Bookings and vouchers"}"><div class="attachment-tools"><span>${icon(kind === "transport" ? "ticket" : "file")} ${kind === "transport" ? "Ticket" : "Booking / voucher"}</span><label class="attachment-upload">${icon("upload")} Upload<input type="file" name="attachment_file" accept=".pdf,.docx,.jpg,.jpeg,.png" class="sr-only"></label><select name="attachment_existing" aria-label="Attach an existing document"><option value="">Attach existing…</option>${[...documents.values()].map((doc) => `<option value="${doc.id}">${e(doc.filename)}${doc.private ? " · private" : ""}</option>`).join("")}</select></div><ul class="attachment-chips" aria-label="Attached files"></ul><div class="attachment-upload-fields" hidden><label class="field">File name<input name="attachment_filename" maxlength="240"></label><label class="check-field"><input type="checkbox" name="attachment_private">Keep private · only you</label><small>Shared with the trip by default · PDF, DOCX or image · 10 MB max · optimised before upload</small></div><p class="attachment-status" role="status" hidden></p></section>`;
  const draw = () => {
    if (!form) return;
    form.querySelector(".attachment-chips").innerHTML = selected
      .map(
        (id) =>
          `<li><span title="${e(documents.get(id)?.filename)}">${icon("file")}${e(documents.get(id)?.filename || "Attached file")}${documents.get(id)?.private ? icon("lock") : ""}</span>${!initial.includes(id) || isTripAdmin(snapshot,store.user) ? `<button type="button" data-unlink-document="${id}" aria-label="Detach ${e(documents.get(id)?.filename)}">${icon("close")}</button>` : ""}</li>`,
      )
      .join("");
  };
  const setTarget = (next) => {
    if (next?.id === targetId && initial.length) return;
    const staged = selected.filter((id) => !initial.includes(id));
    targetId = next?.id;
    revisions.set(targetId, next?.attachment_version || 0);
    initial = targetId
      ? linkedDocuments(snapshot, kind, targetId).map((doc) => doc.id)
      : [];
    selected = [...new Set([...initial, ...staged])];
    draw();
  };
  setTarget(target);
  return {
    body,
    setTarget,
    mount(node) {
      form = node;
      draw();
      form.elements.attachment_existing.onchange = (event) => {
        const id = event.target.value;
        if (id && !selected.includes(id)) selected.push(id);
        event.target.value = "";
        draw();
      };
      form.querySelector(".attachment-chips").onclick = async (event) => {
        const button = event.target.closest("[data-unlink-document]");
        if (
          !button ||
          !(await confirmRemoval(
            "Detach this file?",
            "The original file stays in Documents. Save this form to detach it here.",
            "Detach file",
          ))
        )
          return;
        selected = selected.filter(
          (id) => id !== button.dataset.unlinkDocument,
        );
        draw();
      };
      form.elements.attachment_file.onchange = () => {
        uploaded = null;
        const file = form.elements.attachment_file.files[0];
        form.elements.attachment_filename.value = file?.name || "";
        form.querySelector(".attachment-upload-fields").hidden = !file;
        form.elements.attachment_file.setCustomValidity("");
        if (file)
          try {
            validateFile(file);
          } catch (error) {
            form.elements.attachment_file.setCustomValidity(error.message);
            form.elements.attachment_file.reportValidity();
          }
      };
    },
    validate() {
      const file = form.elements.attachment_file.files[0];
      if (file) validateFile(file);
      if (selected.length + (file && !uploaded ? 1 : 0) > 12)
        throw new Error("Attach up to 12 files here.");
    },
    async save(id, { date = null } = {}) {
      if (!form.isConnected) throw new DOMException("Attachment cancelled", "AbortError");
      this.validate();
      const file = form.elements.attachment_file.files[0];
      const status = form.querySelector(".attachment-status");
      if (file && !uploaded) {
        controller = new AbortController();
        status.hidden = false;
        const filename =
          form.elements.attachment_filename.value.trim() || file.name;
        const docId = await store.upload(
          snapshot.trip.id,
          file,
          {
            filename,
            kind: kind === "transport" ? "tickets" : "bookings",
            private: form.elements.attachment_private.checked,
            date,
            place_id: null,
          },
          (progress, message) => {
            status.textContent =
              message || (progress === 100 ? "Finishing upload…" : `Uploading ${progress}%`);
          },
          controller.signal,
        );
        uploaded = docId;
        controller = null;
        if (!form.isConnected)
          throw new DOMException("Attachment cancelled", "AbortError");
        documents.set(docId, {
          id: docId,
          filename,
          private: form.elements.attachment_private.checked,
        });
        selected.push(docId);
        draw();
      }
      if (selected.join() === initial.join() && !uploaded) return;
      status.hidden = false;
      status.textContent = "Attaching files…";
      const revision = await store.saveDocumentLinks(
        snapshot.trip.id,
        kind,
        id,
        [...new Set(selected)],
        revisions.get(id) || 0,
      );
      revisions.set(id, revision);
      initial = [...selected];
      uploaded = null;
      // A retry of another part of the form must not upload this file again.
      form.elements.attachment_file.value = "";
      form.querySelector(".attachment-upload-fields").hidden = true;
      status.textContent = "Files attached.";
    },
    close() {
      controller?.abort();
    },
  };
}
