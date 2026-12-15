const mounted = new WeakMap();
const active = doc => doc.documentElement.hasAttribute('data-pocket-beta');
const toggle = (node, name, value) => { if (node.classList.contains(name) !== value) node.classList.toggle(name, value); };

export function refinePocketDocumentDialog(modal) {
  if (!modal || !active(modal.ownerDocument)) return;
  const reader = modal.classList.contains('document-viewer-modal');
  const editor = Boolean(modal.querySelector('input[name="filename"]')) && /^(Upload document|Edit document details)$/.test(modal.querySelector('#modal-title')?.textContent.trim() || '');
  toggle(modal, 'pocket-document-dialog', reader);
  toggle(modal, 'pocket-document-editor', editor);
  if (!reader) return;
  // Readers already have the header close control and native Escape handling.
  modal.querySelector('.modal-actions > [data-action="close-modal"]')?.remove();
  const download = modal.querySelector('.dialog-content > a[download]'), actions = modal.querySelector('.modal-actions');
  if (download && actions) {
    download.classList.add('pocket-document-download');
    download.setAttribute('aria-label', `Download ${download.getAttribute('download') || 'original document'}`);
    const icon = download.querySelector('svg');
    download.replaceChildren();
    if (icon) download.append(icon);
    download.append(modal.ownerDocument.createTextNode('Download'));
    actions.prepend(download);
  }
}

// One observer for the real shared dialog: keep its original files, actions,
// permissions and close handling, adding only the Pocket presentation.
export function mountPocketDocumentDialogs(doc = globalThis.document) {
  if (!doc || mounted.has(doc)) return;
  const modal = doc.querySelector('#modal');
  if (!modal) return;
  const update = () => refinePocketDocumentDialog(modal);
  const selectName = event => {
    if (!active(doc) || !modal.classList.contains('pocket-document-editor')) return;
    const input = event.target;
    if (input.matches?.('input[name="filename"]') && !input.disabled && !input.readOnly) input.select();
  };
  modal.addEventListener('focusin', selectName);
  modal.addEventListener('click', selectName);
  const Observer = doc.defaultView?.MutationObserver || globalThis.MutationObserver;
  const observer = new Observer(update);
  observer.observe(modal, { childList: true, subtree: true, attributes: true, attributeFilter: ['open', 'class'] });
  mounted.set(doc, { observer });
  update();
}
