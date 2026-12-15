// Keep launch recovery independent of the application module graph.
(() => {
  let timer, observer;
  const root = () => document.querySelector('#app, #reader-app');
  const loader = () => root()?.querySelector('.initial-loading');
  function message(failed = false) {
    const screen = loader(); if (!screen) return;
    let recovery = screen.querySelector('.boot-recovery');
    if (!recovery) {
      recovery = document.createElement('div'); recovery.className = 'boot-recovery';
      const copy = document.createElement('p'); copy.setAttribute('role', 'status');
      const retry = document.createElement('button'); retry.type = 'button'; retry.textContent = 'Try again';
      retry.addEventListener('click', () => location.reload());
      recovery.append(copy, retry); screen.querySelector('.initial-loading-content').append(recovery);
    }
    screen.dataset.failed = String(failed);
    recovery.querySelector('p').textContent = !navigator.onLine ? 'You’re offline. Connect and try again.' : failed ? 'Couldn’t open elsewhere. Please try again.' : 'Still loading…';
  }
  function fail() {
    clearTimeout(timer);
    const app = root(); if (!app) return;
    if (!loader()) app.innerHTML = '<main id="main" class="initial-loading" aria-label="elsewhere"><div class="initial-loading-content"><svg class="boot-loader-logo" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="68" height="68" aria-hidden="true" focusable="false"><rect x="1" y="1" width="46" height="46" rx="14" fill="#14243b"/><path class="boot-loader-track" d="M13 32V19a8 8 0 0 1 16 0v6a7 7 0 0 1-14 0h20" fill="none" stroke="#76f0c4" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><path class="boot-loader-route" pathLength="1" d="M13 32V19a8 8 0 0 1 16 0v6a7 7 0 0 1-14 0h20" fill="none" stroke="#76f0c4" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><circle class="boot-loader-destination" cx="35" cy="25" r="4" fill="#ff856e"/><circle cx="13" cy="33" r="3" fill="#f4f7ff"/></svg></div></main>';
    message(true);
  }
  function start() {
    if (!loader()) return;
    timer = setTimeout(() => message(), 10000);
    observer = new MutationObserver(() => {
      if (!loader()) { clearTimeout(timer); observer.disconnect(); }
    });
    observer.observe(root(), { childList: true, subtree: true });
  }
  window.elsewhereBoot = Object.freeze({ fail });
  window.addEventListener('error', event => {
    if (loader() && event.target?.matches?.('script[data-app-entry]')) fail();
  }, true);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();
})();
