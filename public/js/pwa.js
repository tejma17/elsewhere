import { icon } from './icons.js';
import { applyDialogTripTheme } from './dialog-theme.js';

const INSTALL_KEY = 'elsewhere:pwa-installed';
const OFFER_KEY = 'elsewhere:pwa-offer:';
const appleMobile = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
const standalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone), (display-mode: minimal-ui), (display-mode: window-controls-overlay)').matches;
const read = key => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key, value) => { try { value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value); } catch {} };

export function createPwa({ getDeviceState, enableNotifications, beforeOpen = () => {}, toast = () => {} }) {
  let deferred, installing = false, dialog, offer, offerTimer, owner, demo = false;
  const dismissed = new Set();
  const mode = matchMedia('(display-mode: standalone), (display-mode: minimal-ui), (display-mode: window-controls-overlay)');
  const supported = () => isSecureContext && 'serviceWorker' in navigator && window.top === window.self &&
    (Boolean(deferred) || appleMobile() || /Android/.test(navigator.userAgent) || /Chrome|Chromium|Edg|Safari/.test(navigator.userAgent) && !/Firefox|FxiOS/.test(navigator.userAgent));
  const available = () => supported() && !standalone() && !read(INSTALL_KEY) && !demo;
  const state = () => getDeviceState?.() || {};

  function refresh() {
    if (standalone()) write(INSTALL_KEY, '1');
    const canInstall = available();
    document.documentElement.classList.toggle('can-install', canInstall);
    for (const button of document.querySelectorAll('[data-pwa-install]')) {
      // Notification settings can explain installation even when it was done in another window.
      button.hidden = button.hasAttribute('data-pwa-install-help') ? standalone() : !canInstall;
      button.disabled = installing;
    }
    if (offer && !offer.hidden) paintOffer();
  }

  function rememberInstalled() {
    deferred = null; installing = false; write(INSTALL_KEY, '1');
    dialog?.close(); refresh();
    window.dispatchEvent(new Event('elsewhere-pwa-installed'));
  }

  function instructions() {
    if (appleMobile()) return '<li>Tap <strong>Share</strong> in your browser.</li><li>Choose <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</li><li>Open <strong>elsewhere</strong> from its icon.</li>';
    if (/Safari/.test(navigator.userAgent) && !/Chrome|Chromium|Edg/.test(navigator.userAgent))
      return '<li>Open Safari’s <strong>File</strong> menu.</li><li>Choose <strong>Add to Dock</strong>.</li><li>Open <strong>elsewhere</strong> from the Dock.</li>';
    return '<li>Open your browser’s <strong>menu</strong>.</li><li>Choose <strong>Install app</strong> or <strong>Add to Home Screen</strong>.</li><li>Confirm, then open <strong>elsewhere</strong> from its icon.</li>';
  }

  function showInstallHelp({ notifications = false } = {}) {
    beforeOpen();
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.className = 'pwa-install-dialog';
      dialog.setAttribute('aria-labelledby', 'pwa-install-title');
      dialog.addEventListener('click', event => {
        if (event.target.closest('[data-pwa-close]')) dialog.close();
        if (event.target.closest('[data-pwa-installed]')) rememberInstalled();
        if (event.target === dialog) {
          const box = dialog.getBoundingClientRect();
          if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
        }
      });
      document.body.append(dialog);
    }
    dialog.innerHTML = `<button type="button" class="icon-btn pwa-dialog-close" data-pwa-close aria-label="Close">${icon('close')}</button><img class="pwa-app-icon" src="/assets/app-icon-192.png" alt="" width="64" height="64"><h2 id="pwa-install-title">${notifications ? 'Enable notifications' : 'Install elsewhere'}</h2>${notifications ? '<p>Install elsewhere, then open it from your Home Screen to enable notifications.</p>' : ''}<ol>${instructions()}</ol>${appleMobile() ? '<p class="pwa-install-tip">If the option is missing, open this page in Safari.</p>' : ''}<div class="pwa-dialog-actions"><button type="button" class="btn ghost" data-pwa-installed>Already installed</button><button type="button" class="btn secondary" data-pwa-close>Got it</button></div>`;
    applyDialogTripTheme(dialog);
    if (!dialog.open) dialog.showModal();
  }

  async function install() {
    if (installing || standalone()) return;
    beforeOpen();
    if (!deferred) { showInstallHelp(); return; }
    const prompt = deferred; deferred = null; installing = true; refresh();
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice.outcome === 'accepted') rememberInstalled();
    } catch { showInstallHelp(); }
    finally { installing = false; refresh(); }
  }

  function dismissOffer() {
    clearTimeout(offerTimer);
    if (owner) { dismissed.add(owner); write(OFFER_KEY + owner, '1'); }
    if (offer) offer.hidden = true;
  }

  async function enable() {
    beforeOpen(); dismissOffer();
    if (state().needsInstall) { showInstallHelp({ notifications: true }); return; }
    try { await enableNotifications(); }
    catch { toast('Notifications couldn’t be enabled. Please try again.', true); }
    refresh();
  }

  function paintOffer() {
    const device = state();
    const canInstall = available();
    const canNotify = Boolean(device.owner && device.ready && device.configured && !device.enabled && !device.busy && device.permission !== 'denied' && (device.supported || device.needsInstall && canInstall));
    if (!canInstall && !canNotify || demo || device.owner !== owner) { offer.hidden = true; return; }
    offer.innerHTML = `<img src="/assets/app-icon-192.png" alt="" width="42" height="42"><div><strong>${canInstall ? 'Install elsewhere' : 'Trip notifications'}</strong><p>${canInstall ? 'Open your trips from your home screen.' : 'Get trip updates on this device.'}</p></div><div class="pwa-offer-actions">${canInstall ? '<button type="button" class="btn secondary sm" data-pwa-install>Install app</button>' : ''}${canNotify && !device.needsInstall ? '<button type="button" class="btn secondary sm" data-pwa-notifications>Enable notifications</button>' : ''}</div><button type="button" class="icon-btn pwa-offer-close" data-pwa-dismiss aria-label="Not now">${icon('close')}</button>`;
  }

  function scheduleOffer() {
    clearTimeout(offerTimer);
    const device = state();
    if (!owner || demo || dismissed.has(owner) || read(OFFER_KEY + owner) || !navigator.onLine || !device.ready) return;
    const expected = owner;
    offerTimer = setTimeout(() => {
      if (owner !== expected || document.hidden) return;
      // The first-use tour and editing dialogs take priority over this optional offer.
      if (document.querySelector('dialog[open], .tour-popover, .tour-overlay')) { scheduleOffer(); return; }
      if (!offer) {
        offer = document.createElement('aside');
        offer.className = 'pwa-offer'; offer.setAttribute('aria-label', 'App options');
        document.body.append(offer);
      }
      offer.hidden = false; paintOffer();
    }, 5000);
  }

  function mount({ preview = false } = {}) {
    demo = preview;
    const next = state().owner || null;
    if (owner !== next) { owner = next; if (offer) offer.hidden = true; }
    refresh(); scheduleOffer();
  }

  document.addEventListener('click', event => {
    if(event.target.closest('[data-pwa-reload]')){location.reload();return;}
    const target = event.target.closest('[data-pwa-install], [data-pwa-notifications], [data-pwa-dismiss]');
    if (!target || target.disabled) return;
    if (target.hasAttribute('data-pwa-dismiss')) dismissOffer();
    else if (target.hasAttribute('data-pwa-notifications')) void enable();
    else { dismissOffer(); void install(); }
  });
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    if (standalone()) return;
    deferred = event; write(INSTALL_KEY, null); refresh(); scheduleOffer();
  });
  window.addEventListener('appinstalled', rememberInstalled);
  window.addEventListener('elsewhere-push-status', () => { refresh(); scheduleOffer(); });
  window.addEventListener('pageshow', refresh);
  window.addEventListener('storage', event => { if (event.key === INSTALL_KEY) refresh(); });
  mode.addEventListener('change', refresh);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { refresh(); scheduleOffer(); } });
  return { mount, install };
}
