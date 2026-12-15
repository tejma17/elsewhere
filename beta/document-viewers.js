import { createPdfDocumentViewer as createPdf } from '../public/js/pdf-document-viewer.js';
import { createImageDocumentViewer as createImage } from '../public/js/image-document-viewer.js';
import { installDocumentPinch } from './document-pinch.js';

// The Pocket readers share the existing viewer zoom and scroll APIs.
export function createPdfDocumentViewer(host, blob, options) {
  const viewer = createPdf(host, blob, options), scroll = host.querySelector('.pdf-document-scroll');
  let surface = null, destroyed = false;
  scroll.classList.add('pocket-document-scroll');
  const pinch = installDocumentPinch(scroll, { getSurface: () => surface, getZoom: viewer.getZoom, setZoom: viewer.setZoom, max: 2.5 });
  const ready = viewer.ready.then(() => {
    if (destroyed || !scroll.querySelector('.pdf-document-page')) return;
    surface = host.ownerDocument.createElement('div'); surface.className = 'pocket-pdf-pages';
    while (scroll.firstChild) surface.append(scroll.firstChild);
    scroll.append(surface);
  });
  return { ...viewer, ready, destroy() { destroyed = true; pinch.destroy(); viewer.destroy(); } };
}

export function createImageDocumentViewer(host, src, options) {
  const viewer = createImage(host, src, options), scroll = host.querySelector('.image-document-scroll');
  scroll.classList.add('pocket-document-scroll');
  const pinch = installDocumentPinch(scroll, { getSurface: () => host.querySelector('.image-document-stage:not([hidden])'), getZoom: viewer.getZoom, setZoom: viewer.setZoom, max: 4 });
  return { ...viewer, destroy() { pinch.destroy(); viewer.destroy(); } };
}
