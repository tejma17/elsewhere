// The modal lives outside #app, so it cannot inherit workspace variables.
// Use the visible workspace rather than a cached trip snapshot: library and
// account dialogs must return to the site's default colours.
export function applyDialogTripTheme(dialog) {
  const workspace = document.querySelector("#app.trip-page .workspace[data-travel-theme]");
  delete dialog.dataset.travelTheme;
  delete dialog.dataset.tripIllustrated;
  if(document.documentElement.hasAttribute('data-journey-beta')){
    const inTrip=Boolean(workspace);dialog.toggleAttribute('data-beta-trip-dialog',inTrip);
    const computed=getComputedStyle(document.documentElement);dialog.style.setProperty('--white','var(--paper)');dialog.style.setProperty('--teal','var(--theme-accent)');dialog.style.setProperty('--teal-light','var(--soft)');
    for(const key of ['--canvas','--paper','--soft','--ink','--muted','--line','--theme-accent','--theme-tint','--on-blue','--trip-radius'])dialog.style.setProperty(key,computed.getPropertyValue(key));
  }
  if (!workspace) return;
  dialog.dataset.travelTheme = workspace.dataset.travelTheme;
  if (workspace.hasAttribute("data-trip-illustrated")) dialog.dataset.tripIllustrated = "true";
}
