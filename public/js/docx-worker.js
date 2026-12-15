/* Plain text only: never render untrusted document HTML. */
importScripts("/vendor/mammoth/mammoth.browser.min.js");
self.onmessage = async ({ data }) => {
  try {
    const result = await mammoth.extractRawText({ arrayBuffer: data });
    if (result.value.length > 1_000_000)
      throw new Error(
        "Extracted text is too large. Split this document before importing.",
      );
    self.postMessage({ text: result.value });
  } catch {
    self.postMessage({
      error:
        "Could not read this DOCX. Try saving it again as a standard .docx document.",
    });
  }
};
