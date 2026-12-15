// The public dialog helper snapshots the root palette inline. Pocket owns its
// palette through the selected trip/account CSS scope, so discard only those
// legacy snapshots while retaining sizing, positions and other inline styles.
export function clearLegacyDialogPalette(dialog) {
  if (!dialog?.style) return;
  for (const property of ['--canvas', '--paper', '--soft', '--ink', '--muted', '--line', '--theme-accent', '--theme-tint', '--on-blue', '--white', '--teal', '--teal-light', '--trip-radius']) {
    dialog.style.removeProperty(property);
  }
}
