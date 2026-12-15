// Render authenticated online or device-saved PDFs locally.
export function createPdfDocumentViewer(
  host,
  blob,
  { filename = "Document", loadPdfJs = () => import("/vendor/pdfjs-dist/pdf.mjs") } = {},
) {
  host.innerHTML = `<div class="pdf-document-toolbar"><span class="pdf-document-status" role="status">Opening PDF…</span><div class="pdf-document-zoom" role="group" aria-label="PDF zoom"><button type="button" class="btn secondary sm" data-pdf-zoom="out" aria-label="Zoom out" disabled>−</button><button type="button" class="btn secondary sm" data-pdf-zoom="fit" aria-label="Fit PDF to width" disabled>Fit width</button><button type="button" class="btn secondary sm" data-pdf-zoom="in" aria-label="Zoom in" disabled>+</button></div></div><div class="pdf-document-scroll" role="region" tabindex="0"><div class="document-opening"><span class="document-opening-spinner" aria-hidden="true"></span><p>Preparing pages…</p></div></div>`;
  const scroll = host.querySelector(".pdf-document-scroll"),
    status = host.querySelector(".pdf-document-status"),
    buttons = [...host.querySelectorAll("[data-pdf-zoom]")],
    pages = [],
    queue = [];
  scroll.setAttribute("aria-label", `${filename} — scroll to read all pages`);
  scroll.setAttribute("aria-busy", "true");
  let closed = false, task, pdf, observer, resizeObserver,
    rendering = false, zoom = 1, width = 0;

  const discardCanvas = (canvas) => {
    if (!canvas) return;
    canvas.width = canvas.height = 0;
    canvas.remove();
  };
  const release = (item) => {
    item.revision++;
    item.renderTask?.cancel();
    discardCanvas(item.canvas);
    item.canvas = null;
    if (!item.failed) item.surface.textContent = "Loading page…";
  };
  const sizePage = (item) => {
    item.surface.style.width = `${width}px`;
    item.surface.style.height = `${Math.round(width * item.ratio)}px`;
  };
  const enqueue = (item) => {
    if (closed || !item.visible || item.canvas || item.failed || item.queued) return;
    item.queued = true;
    queue.push(item);
    void renderPages();
  };
  async function renderPages() {
    if (rendering || closed) return;
    rendering = true;
    try {
      while (queue.length && !closed) {
        const item = queue.shift();
        item.queued = false;
        if (!item.visible || item.canvas || item.failed) continue;
        const revision = item.revision;
        let canvas, renderTask;
        const current = () => !closed && item.visible && revision === item.revision;
        try {
          const page = await pdf.getPage(item.number);
          if (!current()) continue;
          const natural = page.getViewport({ scale: 1 });
          item.ratio = natural.height / natural.width;
          sizePage(item);
          const viewport = page.getViewport({ scale: width / natural.width });
          // Keep small text sharp while bounding memory for large/zoomed pages.
          const pixels = Math.min(
            globalThis.devicePixelRatio || 1,
            2,
            Math.sqrt(5_000_000 / (viewport.width * viewport.height)),
          );
          canvas = document.createElement("canvas");
          canvas.width = Math.ceil(viewport.width * pixels);
          canvas.height = Math.ceil(viewport.height * pixels);
          canvas.setAttribute("role", "img");
          canvas.setAttribute("aria-label", `Page ${item.number} of ${pdf.numPages}`);
          renderTask = item.renderTask = page.render({
            canvasContext: canvas.getContext("2d"),
            viewport,
            transform: [pixels, 0, 0, pixels, 0, 0],
            background: "#ffffff",
          });
          await renderTask.promise;
          if (!current()) { discardCanvas(canvas); continue; }
          item.surface.replaceChildren(canvas);
          item.canvas = canvas;
        } catch (error) {
          discardCanvas(canvas);
          if (!current() || error?.name === "RenderingCancelledException") continue;
          item.failed = true;
          item.surface.textContent = "This page couldn’t be displayed. ";
          const retry = document.createElement("button");
          retry.type = "button";
          retry.className = "btn secondary sm";
          retry.textContent = "Try again";
          retry.addEventListener("click", () => {
            item.failed = false;
            item.surface.textContent = "Loading page…";
            enqueue(item);
          });
          item.surface.append(retry);
        } finally {
          if (item.renderTask === renderTask) item.renderTask = null;
        }
      }
    } finally { rendering = false; }
  }
  const layout = () => {
    if (closed || !pages.length) return;
    const style = getComputedStyle(scroll);
    const padding = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
    const nextWidth = Math.max(1, scroll.clientWidth - padding) * zoom;
    if (Math.abs(nextWidth - width) < 1) return;
    const previousWidth = width, previousTop = scroll.scrollTop;
    width = nextWidth;
    for (const item of pages) {
      release(item);
      sizePage(item);
      enqueue(item);
    }
    if (previousWidth) scroll.scrollTop = previousTop * width / previousWidth;
  };
  const setVisible = (item, visible) => {
    if (item.visible === visible) return;
    item.visible = visible;
    if (visible) enqueue(item);
    else release(item);
  };
  // Fallback for browsers without IntersectionObserver; still render near the viewport only.
  const checkVisible = () => {
    const bounds = scroll.getBoundingClientRect();
    for (const item of pages) {
      const rect = item.element.getBoundingClientRect();
      setVisible(item, rect.bottom >= bounds.top - 500 && rect.top <= bounds.bottom + 500);
    }
  };
  const setZoom = (value, { anchor = null } = {}) => {
    if (closed || !pages.length || !Number.isFinite(value)) return zoom;
    let point;
    if (anchor) {
      const page = pages.reduce((closest, item) => {
        const bounds = item.surface.getBoundingClientRect(), distance = Math.max(bounds.top - anchor.y, anchor.y - bounds.bottom, 0);
        return !closest || distance < closest.distance ? { item, bounds, distance } : closest;
      }, null);
      if (page) point = { item: page.item, x: (anchor.x - page.bounds.left) / page.bounds.width, y: (anchor.y - page.bounds.top) / page.bounds.height };
    }
    zoom = Math.max(0.25, Math.min(2.5, value));
    buttons[0].disabled = zoom === 0.25;
    buttons[1].textContent = zoom === 1 ? "Fit width" : `${Math.round(zoom * 100)}% · Fit`;
    buttons[2].disabled = zoom === 2.5;
    layout();
    if (point) {
      const bounds = point.item.surface.getBoundingClientRect();
      scroll.scrollLeft += bounds.left + point.x * bounds.width - anchor.x;
      scroll.scrollTop += bounds.top + point.y * bounds.height - anchor.y;
    }
    checkVisible();
    return zoom;
  };
  const changeZoom = (event) => {
    const action = event.currentTarget.dataset.pdfZoom;
    setZoom(action === "fit" ? 1 : zoom + (action === "in" ? 0.25 : -0.25));
  };
  buttons.forEach((button) => button.addEventListener("click", changeZoom));

  const ready = (async () => {
    try {
      const pdfjs = await loadPdfJs();
      if (closed) return;
      pdfjs.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs-dist/pdf.worker.mjs";
      const data = await blob.arrayBuffer();
      if (closed) return;
      task = pdfjs.getDocument({
        data, isEvalSupported: false, useWasm: false,
        cMapUrl: "/vendor/pdfjs-dist/cmaps/", cMapPacked: true,
        standardFontDataUrl: "/vendor/pdfjs-dist/standard_fonts/",
      });
      pdf = await task.promise;
      if (closed) return;
      const first = await pdf.getPage(1);
      if (closed) return;
      const natural = first.getViewport({ scale: 1 });
      scroll.replaceChildren();
      for (let number = 1; number <= pdf.numPages; number++) {
        const element = document.createElement("figure"),
          surface = document.createElement("div"),
          caption = document.createElement("figcaption");
        element.className = "pdf-document-page";
        element.dataset.pdfPage = number;
        surface.className = "pdf-document-sheet";
        surface.textContent = "Loading page…";
        caption.textContent = `Page ${number} of ${pdf.numPages}`;
        element.append(surface, caption);
        scroll.append(element);
        pages.push({ element, surface, number, ratio: natural.height / natural.width,
          revision: 0, visible: false, queued: false, failed: false, canvas: null });
      }
      status.textContent = `${pdf.numPages} ${pdf.numPages === 1 ? "page" : "pages"} · Scroll to read`;
      scroll.setAttribute("aria-busy", "false");
      buttons.forEach((button) => { button.disabled = false; });
      layout();
      if (typeof IntersectionObserver !== "undefined") {
        observer = new IntersectionObserver((entries) => {
          if (closed) return;
          for (const entry of entries)
            setVisible(pages[Number(entry.target.dataset.pdfPage) - 1], entry.isIntersecting);
        }, { root: scroll, rootMargin: "500px" });
        pages.forEach((item) => observer.observe(item.element));
      } else scroll.addEventListener("scroll", checkVisible, { passive: true });
      checkVisible();
      if (typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver(() => { layout(); checkVisible(); });
        resizeObserver.observe(scroll);
      } else globalThis.addEventListener("resize", layout);
    } catch (error) {
      if (closed) return;
      status.textContent = "Preview unavailable";
      scroll.setAttribute("aria-busy", "false");
      const message = document.createElement("p");
      message.className = "document-opening";
      message.textContent = error?.name === "PasswordException"
        ? "This PDF is password protected. Download the original to open it."
        : "This PDF couldn’t be displayed. Download the original below to open it.";
      scroll.replaceChildren(message);
    }
  })();

  return {
    ready,
    getZoom: () => zoom,
    setZoom,
    destroy() {
      if (closed) return;
      closed = true;
      observer?.disconnect();
      resizeObserver?.disconnect();
      scroll.removeEventListener("scroll", checkVisible);
      globalThis.removeEventListener("resize", layout);
      buttons.forEach((button) => button.removeEventListener("click", changeZoom));
      queue.length = 0;
      pages.forEach(release);
      // Destroy also aborts outstanding parsing/worker work when the dialog closes.
      if (task) Promise.resolve(task.destroy()).catch(() => {});
    },
  };
}
