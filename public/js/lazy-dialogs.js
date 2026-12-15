// Forms, document importers and place editors are not needed to paint a page.
export function createLazyDialogs(ctx, loader = () => import("./dialogs.js")) {
  let pending;
  const get = () =>
    (pending ||= loader()
      .then(({ createDialogs }) => createDialogs(ctx))
      .catch((error) => {
        pending = null;
        throw error;
      }));
  const methods = [
    "present",
    "invite",
    "confirm",
    "resetTrip",
    "trip",
    "place",
    "activity",
    "transport",
    "moveEntry",
    "day",
    "checklist",
    "expense",
    "settlement",
    "history",
    "syncQueue",
    "profile",
    "join",
    "upload",
    "openDocument",
    "editDocument",
    "importFile",
    "planWithAi",
    "quickPlan",
  ];
  return {
    preload: () => get().catch(() => {}),
    ...Object.fromEntries(
      methods.map((name) => [
        name,
        async (...args) => {
          const indicator = document.createElement("div");
          indicator.className = "loading-line";
          indicator.setAttribute("role", "progressbar");
          indicator.setAttribute("aria-label", "Opening dialog");
          document.getElementById("app")?.prepend(indicator);
          try {
            return await (await get())[name](...args);
          } catch (error) {
            ctx.toast(
              error.message || "This dialog couldn’t load. Please try again.",
              true,
            );
          } finally {
            indicator.remove();
          }
        },
      ]),
    ),
  };
}
