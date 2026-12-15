import { validateFile } from "./domain.js";

// All document paths (including bookings, tickets and covers) enter here before
// reserving metadata. The source cap applies before any compression takes place.
export async function prepareUpload(file, onProgress = () => {}, signal) {
  const mime = validateFile(file);
  signal?.throwIfAborted();
  onProgress(0, "Preparing file…");
  let worker, timeout, abort;
  try {
    const bytes = await file.arrayBuffer();
    signal?.throwIfAborted();
    const result = await new Promise((resolve, reject) => {
      worker = new Worker("/js/upload-worker.js");
      abort = () => reject(new DOMException("Upload cancelled", "AbortError"));
      signal?.addEventListener("abort", abort, { once: true });
      worker.onmessage = ({ data }) => resolve(data);
      worker.onerror = (event) => {
        event.preventDefault();
        resolve({ reason: "Optimization unavailable; keeping the original." });
      };
      // Unusual/malformed documents must not hang an upload or the page.
      timeout = setTimeout(
        () =>
          resolve({ reason: "Keeping the original to preserve readability." }),
        20000,
      );
      worker.postMessage({ bytes, mime }, [bytes]);
      if (signal?.aborted) abort();
    });
    signal?.throwIfAborted();
    if (
      result.bytes?.byteLength &&
      result.bytes.byteLength < file.size * 0.98
    ) {
      const optimized = new File([result.bytes], file.name, {
        type: mime,
        lastModified: file.lastModified,
      });
      validateFile(optimized);
      onProgress(
        0,
        "Starting upload…",
      );
      return optimized;
    }
    onProgress(
      0,
      "Starting upload…",
    );
  } catch (error) {
    if (signal?.aborted || error.name === "AbortError") throw error;
    onProgress(
      0,
      "Starting upload…",
    );
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abort);
    worker?.terminate();
  }
  return file;
}
