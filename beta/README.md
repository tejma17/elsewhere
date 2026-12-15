# Live presentation layer

Despite its historical name, `beta/` contains the approved **public** mobile
and desktop UI as well as private preview tools. Keep it in the main build.
The Pocket/Journey names in modules are implementation history, not separate
applications.

## Main modules

| Concern | Owners |
| --- | --- |
| View composition | [views.js](views.js), [actions.js](actions.js) |
| Shell, Home, Trips, You | [pocket-shell.js](pocket-shell.js), `pocket-shell.css` |
| Runtime and route transitions | [runtime.js](runtime.js), [pocket-navigation.js](pocket-navigation.js) |
| Active-trip Home snapshot | [home-agenda.js](home-agenda.js), `home-quick-access.js`, `build-home-agenda.mjs` |
| Itinerary rows, days, tickets and menus | `pocket-itinerary.js`, `mobile-itinerary.js`, `day-expansion.js`, `pocket-stop-menus.js` |
| Drag/reorder | `pocket-touch-drag.js` and its CSS |
| Collapsing trip title and cover contrast | `pocket-title-motion.js`, `pocket-cover-contrast.js` and matching CSS |
| Documents and dialogs | `pocket-documents.js`, `document-viewers.js`, `pocket-detail-sheets.js`, `dialog-swipe.js` |
| Forms | `pocket-forms.js`, `pocket-forms.css`, `build-form-presentation.mjs` |
| Expenses | `finance.js`, `native-expenses.js`, `pocket-finance.js`, `pocket-expense-details.js` |
| Trip/member share and itinerary share | `trip-sharing.js`, `itinerary-sharing.js` |
| PDF export | `itinerary-pdf.js`, `pocket-pdf-pages.js`, `pocket-pdf-locations.js`, `pocket-pdf-theme.js` |
| Theme artwork and ground | `theme.js`, `theme-scenes.js`, `pocket-scenery.js` and matching CSS |
| Landing page | `welcome-page.js`, `welcome-runtime.js`, `welcome-page.css` |
| Owner-only colour studio | `theme-studio*.js`, `theme-studio.css` |

`public/js/` still owns the underlying store, permissions, business actions and
base views. UI adapters must preserve those contracts.

## CSS ownership

The packager wraps base `public/` CSS in a lower-priority `journeyLegacy`
cascade layer, then appends the approved Pocket styles in a defined order.
See the CSS list in [package-journey-beta.mjs](../scripts/package-journey-beta.mjs)
when checking precedence.

- Start with the matching feature stylesheet: itinerary, collections,
  documents, finance, forms or shell.
- Desktop adaptation is in `pocket-desktop.css`; later foundation/polish rules
  may override it. Inspect the final cascade before appending a fix.
- Scope theme changes to their intended wrapper. Shared or global pages may
  reuse base markup without trip scope.
- Keep scenery decorative, behind content and clear of menus. Preserve
  reduced-motion and safe-area rules.

## Build adapters

[package-journey-beta.mjs](../scripts/package-journey-beta.mjs) uses esbuild to:

1. Start from `public/js/app.js`.
2. Substitute live views, page motion and document-viewer adapters.
3. Apply `build-*.mjs` transforms for navigation, preloading, Home, dialogs,
   checklists, forms, finance and connections.
4. Package private tools only in the private entry; `build-public.mjs` removes
   private behavior and adapts paths for the public build.

Some transforms match source text. When changing the controller, read the
matching adapter and its tests, then build both public and private outputs.
Do not rename or move source files without updating the packager and imports.
Do not patch minified generated bundles.

## Weather

| Modules | Purpose |
| --- | --- |
| `itinerary-weather.js`, `itinerary-weather.css` | Compact forecast UI, detail dialog and mounting |
| `weather-data.js`, `air-quality.js` | Provider data and caching |
| `weather-location.js`, `weather-coverage.js`, `weather-plan.js` | Resolve known areas and scheduled/day coverage |
| `weather-model.js`, `weather-timeline.js`, `weather-work.js` | Forecast models, timeline and shared work |
| `weather-notices.js` | Forecast-derived warning presentation |
| `weather-demo.js` | Private demo behavior; excluded from the public build |

Forecast-derived notices are not an official-alert integration. Preserve the
current trip/date/timezone and cache rules when changing calculations. Weather
does not belong in public shared itineraries or exported PDFs. Use the
`beta-weather*` tests and current source as the detailed calculation contract.

## Preview and verify

Run `npm run build` then `npm run dev` from the root for the public design.
The `/beta` route needs its authenticated backend; a static local server does
not emulate that service. The public build currently locks appearance to
light mode while dark palettes are being refined.

For UI changes check at least a compact phone and wide desktop, plus touch,
keyboard, long titles, empty states and reduced motion where relevant. See the
[test map](../tests/README.md) and [acceptance guide](../docs/operations/ACCEPTANCE.md).
