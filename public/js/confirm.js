import { applyDialogTripTheme } from "./dialog-theme.js";
import { escapeHtml as e } from "./domain.js";

// A separate dialog keeps the underlying edit form and its unsaved values intact.
export function confirmRemoval(title, message, label = "Remove") {
  return new Promise((resolve) => {
    const previous = document.activeElement;
    const dialog = document.createElement("dialog");
    dialog.className = "confirm-dialog";
    dialog.setAttribute("aria-label", title);
    dialog.innerHTML = `<div class="modal-header"><div><h2>${e(title)}</h2><p>${e(message)}</p></div></div><div class="modal-body"><div class="modal-actions"><button type="button" class="btn secondary" data-confirm="no" autofocus>Cancel</button><button type="button" class="btn danger" data-confirm="yes">${e(label)}</button></div></div>`;
    let accepted = false;
    dialog.addEventListener(
      "close",
      () => {
        dialog.remove();
        if (previous?.isConnected) previous.focus({ preventScroll: true });
        resolve(accepted);
      },
      { once: true },
    );
    dialog.querySelector('[data-confirm="no"]').onclick = () => dialog.close();
    dialog.querySelector('[data-confirm="yes"]').onclick = () => {
      accepted = true;
      dialog.close();
    };
    document.body.append(dialog);
    applyDialogTripTheme(dialog); dialog.showModal();
  });
}
