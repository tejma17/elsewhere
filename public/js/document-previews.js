// Preview images stay in memory; store.download supplies owner-scoped offline file copies.
const previews = new Map();
let observer,
  generation = 0;
export function clearDocumentPreviews() {
  generation++;
  observer?.disconnect();
  for (const pending of previews.values())
    pending
      .then((preview) => {
        if (preview.url) URL.revokeObjectURL(preview.url);
      })
      .catch(() => {});
  previews.clear();
}
async function makePreview(store, doc) {
  const blob = await store.download(doc);
  if (doc.mime.startsWith("image/")) return { url: URL.createObjectURL(blob) };
  if (doc.mime === "application/pdf") {
    const pdfjs = await import("/vendor/pdfjs-dist/pdf.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs-dist/pdf.worker.mjs";
    const task = pdfjs.getDocument({
      data: await blob.arrayBuffer(),
      isEvalSupported: false,
      useWasm: false,
      cMapUrl: "/vendor/pdfjs-dist/cmaps/",
      cMapPacked: true,
      standardFontDataUrl: "/vendor/pdfjs-dist/standard_fonts/",
    });
    try {
      const pdf = await task.promise,
        page = await pdf.getPage(1);
      const viewport = page.getViewport({
        scale: Math.min(1.5, 700 / page.getViewport({ scale: 1 }).width),
      });
      const canvas = document.createElement("canvas");
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await page.render({ canvasContext: canvas.getContext("2d"), viewport })
        .promise;
      const image = await new Promise((resolve) =>
        canvas.toBlob(resolve, "image/png"),
      );
      if (!image) throw new Error("Preview unavailable");
      return { url: URL.createObjectURL(image) };
    } finally {
      await task.destroy();
    }
  }
  if (doc.mime.endsWith("document")) {
    const { extractItinerary } = await import("./importer.js");
    const result = await extractItinerary(
      new File([blob], doc.filename, { type: doc.mime }),
      {},
    );
    return {
      text: (typeof result === "string"
        ? result
        : result.text || result.sourceText || "Document preview"
      ).slice(0, 1400),
    };
  }
  throw new Error("Preview unavailable");
}
export function hydrateDocumentPreviews(store, documents) {
  observer?.disconnect();
  const activeGeneration = generation;
  observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const host = entry.target;
        observer.unobserve(host);
        const doc = documents.find(
          (d) => d.id === host.dataset.documentPreview,
        );
        if (!doc || doc.status !== "ready" || (!navigator.onLine && !doc._offlineAvailable)) continue;
        const key = `${store.user.id}:${doc.id}`;
        if (!previews.has(key))
          previews.set(
            key,
            makePreview(store, doc).catch((error) => {
              previews.delete(key);
              throw error;
            }),
          );
        previews
          .get(key)
          .then((preview) => {
            if (!host.isConnected || activeGeneration !== generation) return;
            host.replaceChildren();
            if (preview.url) {
              const image = document.createElement("img");
              image.src = preview.url;
              image.alt = "";
              host.append(image);
            } else {
              const text = document.createElement("div");
              text.className = "document-text-preview";
              text.textContent = preview.text;
              host.append(text);
            }
          })
          .catch(() => {
            if (host.isConnected)
              host.textContent = "Preview unavailable · open the original";
          });
      }
    },
    { rootMargin: "100px" },
  );
  document
    .querySelectorAll("[data-document-preview]")
    .forEach((host) => observer.observe(host));
}
