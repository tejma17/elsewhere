import { validateFile, parseItinerary } from "./domain.js";
export async function extractItinerary(
  file,
  { signal, onProgress = () => {} } = {},
) {
  const mime = validateFile(file);
  const check = () => {
    if (signal?.aborted)
      throw new DOMException("Import cancelled", "AbortError");
  };
  check();
  const bytes = await file.arrayBuffer();
  check();
  if (mime === "application/pdf") {
    const pdfjs = await import("/vendor/pdfjs-dist/pdf.mjs");
    check();
    pdfjs.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs-dist/pdf.worker.mjs";
    const task = pdfjs.getDocument({
      data: bytes,
      isEvalSupported: false,
      cMapUrl: "/vendor/pdfjs-dist/cmaps/",
      cMapPacked: true,
      standardFontDataUrl: "/vendor/pdfjs-dist/standard_fonts/",
      useWasm: false,
    });
    const abort = () => {
      task.destroy().catch(() => {});
    };
    signal?.addEventListener("abort", abort, { once: true });
    try {
      const pdf = await task.promise;
      check();
      if (pdf.numPages > 100)
        throw new Error(
          "Import up to 100 pages at a time. Split this PDF before importing.",
        );
      const pages = [];
      for (let i = 1; i <= pdf.numPages; i++) {
        check();
        const page = await pdf.getPage(i),
          content = await page.getTextContent();
        let text = "",
          lastY = null;
        for (const item of content.items) {
          if (!("str" in item)) continue;
          if (
            lastY !== null &&
            Math.abs(item.transform[5] - lastY) > 4 &&
            !text.endsWith("\n")
          )
            text += "\n";
          text += item.str + (item.hasEOL ? "\n" : " ");
          lastY = item.transform[5];
        }
        pages.push(text);
        page.cleanup();
        onProgress(Math.round((i / pdf.numPages) * 100));
      }
      return pages.join("\n");
    } catch (error) {
      check();
      if (error.name === "PasswordException")
        throw new Error(
          "This PDF is password protected. Import an unlocked copy.",
        );
      throw error;
    } finally {
      signal?.removeEventListener("abort", abort);
      await task.destroy();
    }
  }
  if (
    mime ===
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    // DOCX parsing happens in a worker so cancel/timeout can stop decompression.
    return new Promise((resolve, reject) => {
      const worker = new Worker("/js/docx-worker.js");
      let timer;
      const cleanup = () => {
        clearTimeout(timer);
        worker.terminate();
        signal?.removeEventListener("abort", abort);
      };
      const abort = () => {
        cleanup();
        reject(new DOMException("Import cancelled", "AbortError"));
      };
      signal?.addEventListener("abort", abort, { once: true });
      timer = setTimeout(() => {
        cleanup();
        reject(
          new Error(
            "This document took too long to read. Try a smaller or simpler DOCX file.",
          ),
        );
      }, 20000);
      worker.onmessage = ({ data }) => {
        cleanup();
        if (data.error) reject(new Error(data.error));
        else {
          onProgress(100);
          resolve(data.text);
        }
      };
      worker.onerror = () => {
        cleanup();
        reject(
          new Error("Could not read this DOCX. Check the file and try again."),
        );
      };
      worker.postMessage(bytes, [bytes]);
    });
  }
  throw new Error(
    "Itinerary import supports PDF and DOCX. Images can be attached in Documents.",
  );
}
export { parseItinerary };
