// Native disclosure menus keep their original actions, focus and Escape
// handling, but choose the side with space instead of falling under the ground.
export function mountPocketStopMenus(doc = document) {
  const win = doc.defaultView;
  const position = menu => {
    if (!menu.open) { delete menu.dataset.pocketMenuUp; return; }
    const trigger = menu.querySelector('summary'), body = menu.querySelector('.entry-controls');
    if (!trigger || !body) return;
    const rect = trigger.getBoundingClientRect(), chrome = doc.querySelector('.beta-trip-chrome')?.getBoundingClientRect();
    const top = chrome && chrome.bottom < rect.top ? Math.max(12, chrome.bottom + 8) : 12;
    const below = win.innerHeight - rect.bottom - 12, above = rect.top - top;
    const up = body.scrollHeight > below && above > below;
    menu.toggleAttribute('data-pocket-menu-up', up);
    body.style.maxHeight = `${Math.max(80, Math.floor(up ? above : below))}px`;
  };
  doc.addEventListener('toggle', event => {
    if (event.target.matches?.('.pocket-itinerary .entry-actions')) position(event.target);
  }, true);
  win.addEventListener('resize', () => doc.querySelectorAll('.pocket-itinerary .entry-actions[open]').forEach(position), { passive: true });
  let frame = 0;
  win.addEventListener('scroll', () => {
    if (!doc.querySelector('.pocket-itinerary .entry-actions[open]')) return;
    win.cancelAnimationFrame(frame);
    frame = win.requestAnimationFrame(() => doc.querySelectorAll('.pocket-itinerary .entry-actions[open]').forEach(position));
  }, { passive: true });
}
