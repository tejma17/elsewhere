const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const pair = touches => ({
  x: (touches[0].clientX + touches[1].clientX) / 2,
  y: (touches[0].clientY + touches[1].clientY) / 2,
  distance: Math.hypot(touches[1].clientX - touches[0].clientX, touches[1].clientY - touches[0].clientY),
});

// One lightweight visual preview while fingers move; commit the bounded viewer
// zoom once on release so PDFs do not rerender every page on each touch event.
export function documentPinchFrame(start, current, { min = .25, max = 4 } = {}) {
  const zoom = clamp(start.zoom * current.distance / Math.max(1, start.distance), min, max), scale = zoom / start.zoom;
  return { zoom, scale, x: current.x - start.x - start.originX * (scale - 1), y: current.y - start.y - start.originY * (scale - 1) };
}

export function installDocumentPinch(scroll, { getSurface, getZoom, setZoom, min = .25, max = 4 } = {}) {
  if (!scroll) return { destroy() {} };
  const win = scroll.ownerDocument.defaultView, listeners = [];
  let gesture = null, blockedRemainder = false, frame = 0, destroyed = false;
  let tapStart = null, lastTap = null;
  const listen = (name, handler, options) => { scroll.addEventListener(name, handler, options); listeners.push([name, handler, options]); };
  const prevent = event => { if (event.cancelable) event.preventDefault(); };
  const tapPoint = touch => ({ x: touch.clientX, y: touch.clientY });
  const tapDistance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const toggleZoom = anchor => setZoom(getZoom() > 1 ? 1 : Math.min(2, max), { anchor });
  const reset = () => {
    if (!gesture) return;
    Object.assign(gesture.surface.style, gesture.previous);
    scroll.classList.remove('pocket-document-pinching');
  };
  const paint = () => {
    frame = 0;
    if (!gesture) return;
    const { latest, surface } = gesture;
    surface.style.transformOrigin = '0 0';
    surface.style.transform = `translate(${latest.x}px,${latest.y}px) scale(${latest.scale})`;
  };
  const finish = commit => {
    if (!gesture) return;
    const current = gesture;
    win.cancelAnimationFrame(frame); frame = 0;
    reset(); gesture = null;
    if (commit && !destroyed) {
      setZoom(current.latest.zoom, { anchor: { x: current.start.x, y: current.start.y } });
      scroll.scrollLeft += current.start.x - current.current.x;
      scroll.scrollTop += current.start.y - current.current.y;
    }
  };
  listen('touchstart', event => {
    if (event.touches.length === 1) {
      if (!blockedRemainder && getSurface() && !event.target?.closest?.('button,a,input')) {
        tapStart = { ...tapPoint(event.touches[0]), time: event.timeStamp };
      }
      return;
    }
    tapStart = lastTap = null;
    prevent(event);
    if (gesture || destroyed) return;
    const surface = getSurface();
    if (!surface) return;
    // A remaining finger stays suppressed after a completed pinch, but adding
    // a second finger starts a fresh gesture without requiring both to lift.
    blockedRemainder = false;
    const touches = [...event.touches].slice(0, 2), centre = pair(touches), bounds = surface.getBoundingClientRect();
    const start = { ...centre, zoom: getZoom(), originX: centre.x - bounds.left, originY: centre.y - bounds.top };
    gesture = { surface, ids: touches.map(touch => touch.identifier), start, current: centre,
      latest: documentPinchFrame(start, centre, { min, max }),
      previous: { transform: surface.style.transform, transformOrigin: surface.style.transformOrigin, willChange: surface.style.willChange } };
    surface.style.willChange = 'transform';
    scroll.classList.add('pocket-document-pinching');
  }, { passive: false });
  listen('touchmove', event => {
    if (blockedRemainder) { prevent(event); return; }
    if (!gesture) {
      if (tapStart && event.touches.length === 1 && tapDistance(tapPoint(event.touches[0]), tapStart) > 10) tapStart = lastTap = null;
      return;
    }
    prevent(event);
    const touches = gesture.ids.map(id => [...event.touches].find(touch => touch.identifier === id));
    if (touches.some(touch => !touch)) return;
    gesture.current = pair(touches);
    gesture.latest = documentPinchFrame(gesture.start, gesture.current, { min, max });
    if (!frame) frame = win.requestAnimationFrame(paint);
  }, { passive: false });
  listen('touchend', event => {
    if (gesture && !gesture.ids.every(id => [...event.touches].some(touch => touch.identifier === id))) {
      prevent(event); finish(true); blockedRemainder = event.touches.length > 0;
    }
    if (event.touches.length) return;
    blockedRemainder = false;
    const ended = event.changedTouches?.[0];
    if (!tapStart || !ended || event.timeStamp - tapStart.time > 300 || tapDistance(tapPoint(ended), tapStart) > 10) {
      tapStart = lastTap = null;
      return;
    }
    const tap = { ...tapPoint(ended), time: event.timeStamp };
    if (lastTap && tap.time - lastTap.time <= 300 && tapDistance(tap, lastTap) <= 24) {
      prevent(event);
      toggleZoom({ x: tap.x, y: tap.y });
      lastTap = null;
    } else lastTap = tap;
    tapStart = null;
  }, { passive: false });
  listen('touchcancel', event => { tapStart = lastTap = null; finish(false); blockedRemainder = event.touches.length > 0; }, { passive: false });
  // Safari emits gesture events as well as touch events. Cancel only inside the
  // reader; the rest of the page keeps its browser accessibility zoom.
  for (const name of ['gesturestart', 'gesturechange', 'gestureend']) listen(name, prevent, { passive: false });
  listen('wheel', event => {
    if (!event.ctrlKey || destroyed) return;
    prevent(event);
    setZoom(clamp(getZoom() * Math.exp(-event.deltaY * .01), min, max), { anchor: { x: event.clientX, y: event.clientY } });
  }, { passive: false });
  return { destroy() { destroyed = true; finish(false); win.cancelAnimationFrame(frame); for (const args of listeners) scroll.removeEventListener(...args); } };
}
