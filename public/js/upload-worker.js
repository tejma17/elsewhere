/* File bytes stay on this device. Libraries load only for the selected type. */
self.onmessage = async ({ data: { bytes: buffer, mime } }) => {
  try {
    if (mime === "application/pdf") importScripts("/vendor/pdf-lib/pdf-lib.min.js");
    if (mime !== "image/jpeg") importScripts("/vendor/fflate/fflate.js");
    importScripts("/js/file-optimization.js");
    const bytes = new Uint8Array(buffer), result = await self.ElsewhereFiles.optimize(bytes, mime);
    if (result.byteLength < bytes.byteLength * 0.98) self.postMessage({ bytes: result.buffer }, [result.buffer]);
    else self.postMessage({ reason: "Keeping the original clarity. Starting upload…" });
  } catch {
    self.postMessage({ reason: "Keeping the original to preserve the document. Starting upload…" });
  }
};
