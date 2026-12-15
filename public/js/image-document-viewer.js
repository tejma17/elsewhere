// View authenticated/device-saved images locally, using the original blob URL.
export function createImageDocumentViewer(host, src, { filename = "Document" } = {}) {
  host.innerHTML = `<div class="image-document-toolbar"><span class="image-document-status" role="status">Opening image…</span><div class="image-document-zoom" role="group" aria-label="Image zoom"><button type="button" class="btn secondary sm" data-image-zoom="out" aria-label="Zoom out" disabled>−</button><button type="button" class="btn secondary sm" data-image-zoom="fit" aria-label="Reset image zoom to fit width" disabled>Fit width</button><button type="button" class="btn secondary sm" data-image-zoom="in" aria-label="Zoom in" disabled>+</button></div></div><div class="image-document-scroll" role="region" tabindex="0"><div class="document-opening"><span class="document-opening-spinner" aria-hidden="true"></span><p>Preparing preview…</p></div><div class="image-document-stage" hidden><img class="image-document-image" draggable="false"></div></div>`;
  const scroll = host.querySelector(".image-document-scroll"), image = host.querySelector("img"), stage = host.querySelector(".image-document-stage"), status = host.querySelector(".image-document-status");
  const out = host.querySelector('[data-image-zoom="out"]'), fit = host.querySelector('[data-image-zoom="fit"]'), into = host.querySelector('[data-image-zoom="in"]');
  image.alt = filename;
  scroll.setAttribute("aria-label", `${filename} — scroll or drag to move around the image`);
  const controller = new AbortController(), options = { signal: controller.signal };
  let zoom = 1, renderedWidth = 0, loaded = false, destroyed = false, drag = null;
  function layout(keepPosition = true) {
    if (!loaded || destroyed) return;
    const x = renderedWidth ? (scroll.scrollLeft + scroll.clientWidth / 2 - image.offsetLeft) / renderedWidth : .5;
    const y = renderedWidth ? (scroll.scrollTop + scroll.clientHeight / 2 - image.offsetTop) / (renderedWidth * image.naturalHeight / image.naturalWidth) : 0;
    const available = Math.max(1, scroll.clientWidth - 24);
    renderedWidth = Math.max(1, Math.round(Math.min(image.naturalWidth, available) * zoom));
    const height = Math.round(renderedWidth * image.naturalHeight / image.naturalWidth);
    image.style.width = `${renderedWidth}px`;
    image.style.height = `${height}px`;
    stage.style.width = `${Math.max(scroll.clientWidth, renderedWidth + 24)}px`;
    scroll.classList.toggle("can-pan", renderedWidth > available || height + 24 > scroll.clientHeight);
    if (keepPosition) {
      scroll.scrollLeft = image.offsetLeft + x * renderedWidth - scroll.clientWidth / 2;
      scroll.scrollTop = image.offsetTop + y * height - scroll.clientHeight / 2;
    } else { scroll.scrollLeft = 0; scroll.scrollTop = 0; }
    out.disabled = zoom <= .25;
    into.disabled = zoom >= 4;
    fit.disabled = false;
    fit.textContent = zoom === 1 ? "Fit width" : `${Math.round(zoom * 100)}% · Fit`;
    status.textContent = `${Math.round(zoom * 100)}%`;
  }
  function setZoom(value, { anchor = null, fitWidth = false } = {}) {
    if (!loaded || destroyed || !Number.isFinite(value)) return zoom;
    const before = anchor && image.getBoundingClientRect();
    const point = before && { x: (anchor.x - before.left) / before.width, y: (anchor.y - before.top) / before.height };
    zoom = Math.max(.25, Math.min(4, value));
    layout(!fitWidth);
    if (point) {
      const after = image.getBoundingClientRect();
      scroll.scrollLeft += after.left + point.x * after.width - anchor.x;
      scroll.scrollTop += after.top + point.y * after.height - anchor.y;
    }
    return zoom;
  }
  function changeZoom(action) {
    setZoom(action === "fit" ? 1 : zoom + (action === "in" ? .25 : -.25), { fitWidth: action === "fit" });
  }
  for (const button of [out, fit, into]) button.addEventListener("click", () => changeZoom(button.dataset.imageZoom), options);
  scroll.addEventListener("keydown", event => {
    const action = ["+", "="].includes(event.key) ? "in" : event.key === "-" ? "out" : event.key === "0" ? "fit" : null;
    if (action && !event.ctrlKey && !event.metaKey && !event.altKey) { event.preventDefault(); changeZoom(action); }
  }, options);
  scroll.addEventListener("pointerdown", event => {
    if (event.pointerType !== "mouse" || event.button !== 0 || !scroll.classList.contains("can-pan")) return;
    drag = { x: event.clientX, y: event.clientY, left: scroll.scrollLeft, top: scroll.scrollTop };
    scroll.setPointerCapture(event.pointerId);
    scroll.classList.add("is-panning");
    event.preventDefault();
  }, options);
  scroll.addEventListener("pointermove", event => {
    if (!drag) return;
    scroll.scrollLeft = drag.left - (event.clientX - drag.x);
    scroll.scrollTop = drag.top - (event.clientY - drag.y);
  }, options);
  const stopDrag = () => { drag = null; scroll.classList.remove("is-panning"); };
  scroll.addEventListener("pointerup", stopDrag, options);
  scroll.addEventListener("pointercancel", stopDrag, options);
  scroll.addEventListener("lostpointercapture", stopDrag, options);
  const timer = setTimeout(() => {
    if (!destroyed && !loaded) status.textContent = "Still loading. You can download the original below.";
  }, 15000);
  const finishLoading = () => { clearTimeout(timer); host.querySelector(".document-opening")?.remove(); };
  image.addEventListener("load", () => {
    if (destroyed) return;
    loaded = true;
    finishLoading();
    stage.hidden = false;
    layout(false);
  }, { ...options, once: true });
  image.addEventListener("error", () => {
    finishLoading();
    status.textContent = "Preview unavailable. Download the original below.";
    stage.hidden = true;
    out.disabled = fit.disabled = into.disabled = true;
  }, { ...options, once: true });
  const observer = new ResizeObserver(() => layout());
  observer.observe(scroll);
  image.src = src;
  return { getZoom: () => zoom, setZoom, destroy() { destroyed = true; clearTimeout(timer); controller.abort(); observer.disconnect(); image.removeAttribute("src"); } };
}
