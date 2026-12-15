/* Shared, loss-preserving optimizers for the worker and MCP upload panel. */
(()=> {
/* File bytes stay on this device. Libraries load only when uploading their type. */
const MAX_EXPANDED = 64 * 1024 * 1024;
const original = (
  reason = "Already compact. Uploading at original clarity…",
) => ({ reason });

async function jpeg(bytes) {
  if (!self.createImageBitmap || !self.OffscreenCanvas) return bytes;
  const image = await createImageBitmap(
    new Blob([bytes], { type: "image/jpeg" }),
  );
  try {
    if (image.width * image.height > 32_000_000) return bytes;
    // Keep every pixel: small barcode modules and ticket text must not shrink.
    const canvas = new OffscreenCanvas(image.width, image.height);
    canvas.getContext("2d").drawImage(image, 0, 0);
    const blob = await canvas.convertToBlob({
      type: "image/jpeg",
      quality: 0.9,
    });
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    image.close();
  }
}

function png(bytes) {
  // Recompress PNG's filtered pixels losslessly. Preserve transparency, colour
  // profiles and all non-image chunks; never resample QR codes or raster text.
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a)
    return bytes;
  const width = view.getUint32(16),
    height = view.getUint32(20),
    depth = bytes[24];
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[bytes[25]];
  if (!channels || bytes[28] !== 0) return bytes; // Preserve interlaced PNGs.
  const expanded = (Math.ceil((width * channels * depth) / 8) + 1) * height;
  if (!expanded || expanded > MAX_EXPANDED) return bytes;
  const chunks = [],
    data = [];
  let offset = 8,
    total = 0;
  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset),
      end = offset + length + 12;
    if (end > bytes.length) return bytes;
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    chunks.push({ type, bytes: bytes.subarray(offset, end) });
    if (type === "IDAT") {
      data.push(bytes.subarray(offset + 8, end - 4));
      total += length;
    }
    if (type === "acTL") return bytes; // Keep animated PNG frames untouched.
    offset = end;
    if (type === "IEND") break;
  }
  if (!total || offset !== bytes.length || chunks.at(-1)?.type !== "IEND")
    return bytes;
  const joined = new Uint8Array(total);
  offset = 0;
  for (const part of data) {
    joined.set(part, offset);
    offset += part.length;
  }
  const pixels = fflate.unzlibSync(joined, { out: new Uint8Array(expanded) });
  const packed = fflate.zlibSync(pixels, { level: 9 });
  if (packed.length >= total) return bytes;
  const idat = new Uint8Array(packed.length + 12),
    idatView = new DataView(idat.buffer);
  idatView.setUint32(0, packed.length);
  idat.set([73, 68, 65, 84], 4);
  idat.set(packed, 8);
  let crc = -1;
  for (const value of idat.subarray(4, -4)) {
    crc ^= value;
    for (let bit = 0; bit < 8; bit++)
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  idatView.setUint32(idat.length - 4, (crc ^ -1) >>> 0);
  const parts = [bytes.subarray(0, 8)];
  let inserted = false;
  for (const chunk of chunks) {
    if (chunk.type !== "IDAT") parts.push(chunk.bytes);
    else if (!inserted) {
      parts.push(idat);
      inserted = true;
    }
  }
  const result = new Uint8Array(
    parts.reduce((sum, part) => sum + part.length, 0),
  );
  offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

function docx(bytes) {
  let expanded = 0,
    count = 0;
  const entries = fflate.unzipSync(bytes, {
    filter(entry) {
      expanded += entry.originalSize;
      if (
        ++count > 2000 ||
        expanded > MAX_EXPANDED ||
        /(^|\/)\.{1,2}(\/|$)/.test(entry.name)
      )
        throw new Error("Document expansion limit");
      if (entry.name.toLowerCase().startsWith("_xmlsignatures/"))
        throw new Error("Preserve signed document");
      return true;
    },
  });
  if (!entries["[Content_Types].xml"] || !entries["word/document.xml"])
    return bytes;
  // Repack the original XML, fonts and images without changing any content.
  return fflate.zipSync(entries, { level: 9 });
}

async function pdf(bytes) {
  const { PDFDocument, PDFDict, PDFName, PDFRawStream } = PDFLib;
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  if (doc.isEncrypted || doc.getPageCount() > 300) return bytes;
  for (const [, value] of doc.context.enumerateIndirectObjects()) {
    const dict = value instanceof PDFDict ? value : value?.dict;
    if (
      dict?.has(PDFName.of("ByteRange")) ||
      dict?.get(PDFName.of("FT"))?.toString() === "/Sig"
    )
      return bytes; // A rewrite would invalidate a digital signature.
  }
  for (const [ref, value] of doc.context.enumerateIndirectObjects()) {
    if (
      !(value instanceof PDFRawStream) ||
      value.dict.has(PDFName.of("Filter"))
    )
      continue;
    const content = value.getContents();
    if (content.length < 256) continue;
    const packed = fflate.zlibSync(content, { level: 9 });
    if (packed.length >= content.length * 0.98) continue;
    const dict = value.dict.clone(doc.context);
    dict.set(PDFName.of("Filter"), PDFName.of("FlateDecode"));
    doc.context.assign(ref, PDFRawStream.of(dict, packed));
  }
  // Object streams reduce overhead. Text, fonts, forms, vector codes and page
  // images stay intact; no PDF-to-photo conversion or flattening is used.
  return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
}


self.ElsewhereFiles = { async optimize(bytes, mime) {
  try {
    let result = mime === "image/jpeg" ? await jpeg(bytes) : mime === "application/pdf" ? await pdf(bytes) : mime === "image/png" ? png(bytes) : docx(bytes);
    return result.byteLength < bytes.byteLength * 0.98 ? result : bytes;
  } catch { return bytes; }
} };
})();
