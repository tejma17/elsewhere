import test from 'node:test';
import assert from 'node:assert/strict';
import { setMaxListeners } from 'node:events';
import { createImageDocumentViewer } from '../public/js/image-document-viewer.js';
import { createPdfDocumentViewer } from '../public/js/pdf-document-viewer.js';

// A small stateful reader layout: browser-like scroll clamping, a centred image,
// and PDF sheets separated by fixed captions/gaps. No viewer zoom math lives here.
function readerDom() {
  const rect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
  class Element extends EventTarget {
    constructor(tagName = 'div') {
      super();
      this.tagName = tagName.toUpperCase(); this.children = []; this.parentElement = null;
      this.style = {}; this.dataset = {}; this.attributes = {}; this.className = '';
      this._text = ''; this._left = 0; this._top = 0; this.disabled = false; this.hidden = false;
      this.classList = {
        contains: name => this.className.split(/\s+/).includes(name),
        toggle: (name, force) => {
          const names = new Set(this.className.split(/\s+/).filter(Boolean));
          (force ?? !names.has(name)) ? names.add(name) : names.delete(name);
          this.className = [...names].join(' ');
        },
        add: name => this.classList.toggle(name, true),
        remove: name => this.classList.toggle(name, false),
      };
    }
    addEventListener(type, listener, options) {
      // Browsers do not impose Node's ten-listener warning on shared abort signals.
      if (options?.signal) setMaxListeners(0, options.signal);
      super.addEventListener(type, listener, options);
    }
    setAttribute(name, value) {
      this.attributes[name] = String(value);
      if (name === 'class') this.className = String(value);
      if (name.startsWith('data-')) this.dataset[name.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = String(value);
      if (name === 'disabled' || name === 'hidden') this[name] = true;
    }
    getAttribute(name) { return this.attributes[name] ?? null; }
    removeAttribute(name) { delete this.attributes[name]; if (name === 'src') delete this.src; }
    append(...nodes) { for (const node of nodes) { node.remove(); node.parentElement = this; this.children.push(node); } }
    replaceChildren(...nodes) { for (const child of this.children) child.parentElement = null; this.children = []; this._text = ''; this.append(...nodes); }
    remove() { if (this.parentElement) { this.parentElement.children = this.parentElement.children.filter(node => node !== this); this.parentElement = null; } }
    set textContent(value) { this.replaceChildren(); this._text = String(value); }
    get textContent() { return this._text + this.children.map(node => node.textContent).join(''); }
    set innerHTML(html) {
      this.replaceChildren();
      const stack = [this];
      for (const token of html.match(/<[^>]+>|[^<]+/g) || []) {
        if (token.startsWith('</')) { stack.pop(); continue; }
        if (!token.startsWith('<')) { stack.at(-1)._text += token; continue; }
        const [, tagName, attrs] = token.match(/^<([\w-]+)([^>]*)>/) || [];
        if (!tagName) continue;
        const node = new Element(tagName);
        for (const match of attrs.matchAll(/([\w-]+)(?:="([^"]*)")?/g)) node.setAttribute(match[1], match[2] ?? '');
        stack.at(-1).append(node);
        if (!['img', 'input', 'br', 'hr'].includes(tagName)) stack.push(node);
      }
    }
    matches(selector) {
      if (selector.startsWith('.')) return this.classList.contains(selector.slice(1));
      const attribute = selector.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
      if (attribute) return attribute[2] === undefined ? this.getAttribute(attribute[1]) !== null : this.getAttribute(attribute[1]) === attribute[2];
      return this.tagName.toLowerCase() === selector;
    }
    querySelectorAll(selector) { return this.children.flatMap(node => [...(node.matches(selector) ? [node] : []), ...node.querySelectorAll(selector)]); }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    closestClass(name) { let node = this; while (node && !node.classList.contains(name)) node = node.parentElement; return node; }
    get isScroll() { return /(?:image|pdf)-document-scroll/.test(this.className); }
    get clientWidth() { return this.isScroll ? 360 : 0; }
    get clientHeight() { return this.isScroll ? 300 : 0; }
    get scrollWidth() {
      if (this.classList.contains('image-document-scroll')) return parseFloat(this.querySelector('.image-document-stage').style.width) || this.clientWidth;
      if (this.classList.contains('pdf-document-scroll')) return Math.max(this.clientWidth, ...this.children.map(figure => (parseFloat(figure.children[0]?.style.width) || 0) + 32));
      return this.clientWidth;
    }
    get scrollHeight() {
      if (this.classList.contains('image-document-scroll')) return (parseFloat(this.querySelector('img').style.height) || 0) + 24;
      if (this.classList.contains('pdf-document-scroll')) return 32 + this.children.reduce((height, figure) => height + (parseFloat(figure.children[0]?.style.height) || 0) + 44, 0);
      return this.clientHeight;
    }
    set scrollLeft(value) { this._left = Math.max(0, Math.min(Number(value), this.scrollWidth - this.clientWidth)); }
    get scrollLeft() { return this._left; }
    set scrollTop(value) { this._top = Math.max(0, Math.min(Number(value), this.scrollHeight - this.clientHeight)); }
    get scrollTop() { return this._top; }
    get offsetLeft() {
      if (this.tagName === 'IMG') return ((parseFloat(this.parentElement.style.width) || 360) - (parseFloat(this.style.width) || 0)) / 2;
      return 0;
    }
    get offsetTop() { return this.tagName === 'IMG' ? 12 : 0; }
    getBoundingClientRect() {
      if (this.isScroll) return rect(40, 100, this.clientWidth, this.clientHeight);
      if (this.tagName === 'IMG') {
        const scroll = this.closestClass('image-document-scroll');
        return rect(40 + this.offsetLeft - scroll.scrollLeft, 100 + this.offsetTop - scroll.scrollTop, parseFloat(this.style.width) || 0, parseFloat(this.style.height) || 0);
      }
      const figure = this.tagName === 'FIGURE' ? this : this.closestClass('pdf-document-page');
      if (figure) {
        const scroll = figure.parentElement, sheet = figure.children[0];
        const index = scroll.children.indexOf(figure);
        const top = 116 - scroll.scrollTop + scroll.children.slice(0, index).reduce((sum, previous) => sum + (parseFloat(previous.children[0].style.height) || 0) + 44, 0);
        const width = parseFloat(sheet.style.width) || 0, height = parseFloat(sheet.style.height) || 0;
        return rect(56 + Math.max(0, (328 - width) / 2) - scroll.scrollLeft, top, Math.max(this === figure ? 328 : 0, width), height + (this === figure ? 24 : 0));
      }
      return rect(0, 0, 0, 0);
    }
    click() { if (!this.disabled) this.dispatchEvent(new Event('click')); }
    getContext() { return {}; }
    setPointerCapture() {}
  }
  const saved = new Map(['document', 'ResizeObserver', 'IntersectionObserver', 'getComputedStyle', 'addEventListener', 'removeEventListener'].map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  const windowEvents = new EventTarget();
  globalThis.addEventListener = windowEvents.addEventListener.bind(windowEvents);
  globalThis.removeEventListener = windowEvents.removeEventListener.bind(windowEvents);
  globalThis.document = { createElement: tag => new Element(tag) };
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
  globalThis.IntersectionObserver = undefined;
  globalThis.getComputedStyle = () => ({ paddingLeft: '16px', paddingRight: '16px' });
  return {
    host: new Element(),
    restore() { for (const [name, descriptor] of saved) descriptor ? Object.defineProperty(globalThis, name, descriptor) : delete globalThis[name]; },
  };
}

const closeTo = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < .001, `${message}: ${actual} versus ${expected}`);
const pointIn = (element, anchor) => { const bounds = element.getBoundingClientRect(); return { x: (anchor.x - bounds.left) / bounds.width, y: (anchor.y - bounds.top) / bounds.height }; };
const checkPoint = (element, point, anchor) => {
  const bounds = element.getBoundingClientRect();
  closeTo(bounds.left + point.x * bounds.width, anchor.x, 'horizontal document point stays under fingers');
  closeTo(bounds.top + point.y * bounds.height, anchor.y, 'vertical document point stays under fingers');
};

test('image zoom API preserves loading, buttons, keyboard and fit defaults', () => {
  const dom = readerDom(); let viewer;
  try {
    viewer = createImageDocumentViewer(dom.host, 'blob:private-image', { filename: 'Booking.png' });
    const image = dom.host.querySelector('img'), scroll = dom.host.querySelector('.image-document-scroll');
    const out = dom.host.querySelector('[data-image-zoom="out"]'), fit = dom.host.querySelector('[data-image-zoom="fit"]'), into = dom.host.querySelector('[data-image-zoom="in"]');
    assert.equal(viewer.getZoom(), 1); assert.equal(viewer.setZoom(2), 1); assert.equal(into.disabled, true);
    image.naturalWidth = 1200; image.naturalHeight = 1800; image.dispatchEvent(new Event('load'));
    assert.equal(image.style.width, '336px'); assert.equal(scroll.scrollTop, 0); assert.equal(into.disabled, false);
    assert.equal(image.alt, 'Booking.png'); assert.equal(image.src, 'blob:private-image');
    scroll.scrollTop = 60;
    const centre = { x: 220, y: 250 }, before = pointIn(image, centre);
    into.click(); assert.equal(viewer.getZoom(), 1.25); checkPoint(image, before, centre);
    out.click(); assert.equal(viewer.getZoom(), 1);
    const key = new Event('keydown', { cancelable: true }); Object.defineProperty(key, 'key', { value: '+' });
    scroll.dispatchEvent(key); assert.equal(key.defaultPrevented, true); assert.equal(viewer.getZoom(), 1.25);
    fit.click(); assert.equal(viewer.getZoom(), 1); assert.equal(scroll.scrollLeft, 0); assert.equal(scroll.scrollTop, 0); assert.equal(fit.textContent, 'Fit width');
    assert.equal(viewer.setZoom(Infinity), 1); assert.equal(viewer.setZoom(NaN), 1);
    assert.equal(viewer.setZoom(99), 4); assert.equal(into.disabled, true);
    assert.equal(viewer.setZoom(-1), .25); assert.equal(out.disabled, true);
    viewer.destroy(); assert.equal(viewer.setZoom(2), .25); into.click(); assert.equal(viewer.getZoom(), .25); assert.equal(image.src, undefined);
  } finally { viewer?.destroy(); dom.restore(); }
});

test('image anchored zoom retains the chosen document point independently of viewport centre', () => {
  const dom = readerDom(); let viewer;
  try {
    viewer = createImageDocumentViewer(dom.host, 'blob:image');
    const image = dom.host.querySelector('img'), scroll = dom.host.querySelector('.image-document-scroll');
    image.naturalWidth = 1200; image.naturalHeight = 1800; image.dispatchEvent(new Event('load'));
    scroll.scrollTop = 90;
    const anchor = { x: 150, y: 205 }, point = pointIn(image, anchor);
    assert.equal(viewer.setZoom(2, { anchor }), 2); checkPoint(image, point, anchor);
    assert.equal(dom.host.querySelector('.image-document-status').textContent, '200%');
    assert.equal(viewer.setZoom(1.5, { anchor }), 1.5); checkPoint(image, point, anchor);
  } finally { viewer?.destroy(); dom.restore(); }
});

async function loadedPdf(dom) {
  let destroyed = 0;
  const pdf = { numPages: 3, async getPage() { return { getViewport: ({ scale }) => ({ width: 600 * scale, height: 900 * scale }), render: () => ({ promise: Promise.resolve(), cancel() {} }) }; } };
  const viewer = createPdfDocumentViewer(dom.host, new Blob(['private PDF']), {
    filename: 'Tickets.pdf',
    loadPdfJs: async () => ({ GlobalWorkerOptions: {}, getDocument: () => ({ promise: Promise.resolve(pdf), destroy: async () => { destroyed++; } }) }),
  });
  assert.equal(viewer.setZoom(2), 1, 'loading viewer ignores premature zoom');
  await viewer.ready; await new Promise(setImmediate);
  return { viewer, destroyed: () => destroyed };
}

test('PDF zoom buttons and fit retain their existing limits and scroll behavior', async () => {
  const dom = readerDom(); let viewer;
  try {
    ({ viewer } = await loadedPdf(dom));
    const scroll = dom.host.querySelector('.pdf-document-scroll'), first = scroll.children[0].children[0];
    const out = dom.host.querySelector('[data-pdf-zoom="out"]'), fit = dom.host.querySelector('[data-pdf-zoom="fit"]'), into = dom.host.querySelector('[data-pdf-zoom="in"]');
    assert.equal(scroll.getAttribute('aria-busy'), 'false'); assert.equal(first.style.width, '328px'); assert.equal(into.disabled, false);
    scroll.scrollTop = 200; into.click(); assert.equal(viewer.getZoom(), 1.25); assert.equal(scroll.scrollTop, 250);
    fit.click(); assert.equal(viewer.getZoom(), 1); assert.equal(scroll.scrollTop, 200); assert.equal(fit.textContent, 'Fit width');
    assert.equal(viewer.setZoom(Infinity), 1); assert.equal(viewer.setZoom(NaN), 1);
    assert.equal(viewer.setZoom(100), 2.5); assert.equal(into.disabled, true);
    assert.equal(viewer.setZoom(-10), .25); assert.equal(out.disabled, true);
    out.click(); assert.equal(viewer.getZoom(), .25);
    viewer.destroy(); assert.equal(viewer.setZoom(2), .25); into.click(); assert.equal(viewer.getZoom(), .25);
  } finally { viewer?.destroy(); dom.restore(); }
});

test('PDF anchored zoom preserves a point on page two despite fixed page captions and gaps', async () => {
  const dom = readerDom(); let viewer;
  try {
    const loaded = await loadedPdf(dom); viewer = loaded.viewer;
    const scroll = dom.host.querySelector('.pdf-document-scroll'), second = scroll.children[1].children[0];
    scroll.scrollTop = 580;
    const anchor = { x: 180, y: 200 }, point = pointIn(second, anchor);
    assert.equal(viewer.setZoom(1.5, { anchor }), 1.5); checkPoint(second, point, anchor);
    assert.equal(scroll.scrollTop, 890, 'fixed caption/gap is not multiplied by the zoom ratio');
    assert.equal(viewer.setZoom(2, { anchor }), 2); checkPoint(second, point, anchor);
    await new Promise(setImmediate);
    assert.equal(dom.host.querySelector('.pdf-document-status').textContent, '3 pages · Scroll to read');
    viewer.destroy(); viewer.destroy(); assert.equal(loaded.destroyed(), 1, 'worker is destroyed once');
  } finally { viewer?.destroy(); dom.restore(); }
});
