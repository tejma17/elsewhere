import { itineraryOnly } from "./itinerary-reader.js";
import { sharedItineraryPath } from "./itinerary-links.js";

class SharingDisabledError extends Error {}

// Open during the click, before any share lookup, so browsers allow the preview.
// Only the itinerary allowlist and its public-view path enter the print window.
export function exportItineraryPdf(snapshot, { share, resolveShare } = {}) {
  const printable = itineraryOnly(snapshot);
  const nonce = crypto.randomUUID(), target = window.open(`/itinerary#print-${nonce}`, "_blank");
  if (!target) throw new Error("Allow a new tab to export your itinerary as a PDF.");
  return new Promise((resolve, reject) => {
    let finished = false;
    const cleanup = () => { window.removeEventListener("message", receive); clearTimeout(timeout); };
    const fail = error => { if (finished) return; finished = true; cleanup(); target.close(); reject(error); };
    const payload = Promise.resolve().then(() => resolveShare ? resolveShare() : share).then(link => ({
      type: "elsewhere-print-itinerary", nonce, snapshot: printable,
      readOnlyPath: link ? sharedItineraryPath(link) : "",
    }));
    const receive = async event => {
      if (event.origin !== location.origin || event.source !== target || event.data?.type !== "elsewhere-print-ready" || event.data.nonce !== nonce) return;
      try {
        const data = await payload;
        if (finished) return;
        if (target.closed) throw new Error("The PDF preview was closed. Export again when you’re ready.");
        target.postMessage(data, location.origin);
        finished = true; cleanup(); resolve();
      } catch (error) { fail(error); }
    };
    window.addEventListener("message", receive);
    const timeout = setTimeout(() => fail(new Error("The PDF preview took too long. Please try exporting again.")), 30000);
    payload.catch(fail);
  });
}

export async function exportTripPdf({ snapshot, store, dialogs, exporter = exportItineraryPdf }) {
  if (store.local || snapshot._guest) return exporter(snapshot);
  const run = (enable = false) => exporter(snapshot, { resolveShare: async () => {
    let share = await store.rpc("itinerary_share", { p_trip: snapshot.trip.id });
    if (enable || !share.token) share = await store.rpc("itinerary_share", { p_trip: snapshot.trip.id, p_enabled: true });
    if (!share.enabled) throw new SharingDisabledError("Read-only sharing is off.");
    return share;
  } });
  const unavailable = snapshot.trip.archived || snapshot._offline || store.demo;
  if (!unavailable) {
    try { await run(); return; }
    catch (error) { if (!(error instanceof SharingDisabledError)) throw error; }
  }
  let withoutLink = Boolean(unavailable);
  return dialogs.present({
    title: "Export itinerary",
    description: unavailable ? "Export the plan without an online link." : "Read-only sharing is currently off.",
    body: unavailable
      ? "<p>Restore the trip and reconnect to include a working read-only link. The PDF still includes the full itinerary.</p>"
      : "<p>Enable a read-only link to include an Open itinerary button in the PDF. Anyone with that link can view the plan. Documents, expenses and participant details stay private.</p>",
    label: unavailable ? "Export PDF" : "Enable link & export PDF",
    actions: unavailable ? "" : '<button type="button" class="btn ghost" id="pdf-without-link">Export without link</button>',
    onMount: form => {
      const button = form.querySelector("#pdf-without-link");
      if (button) button.onclick = () => { withoutLink = true; form.requestSubmit(); };
    },
    submit: () => { const omit = withoutLink; withoutLink = Boolean(unavailable); return omit ? exporter(snapshot) : run(true); },
  });
}
