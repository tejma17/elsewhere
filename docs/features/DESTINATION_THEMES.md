# Destination themes

Trips have a saved appearance identifier. The approved live presentation uses
it for trip surfaces, cards, illustrations and the ground. Home and global
pages keep their own app palette; they are not recoloured as an open trip.

## Available styles

| Style | Saved identifier | Visual direction |
| --- | --- | --- |
| Coast & islands | `tropical` | Sea blue, palms and waves |
| Forests | `woodland` | Deeper greens, pines and foliage |
| Mountains | `alpine` | Sage/slate and mountain forms |
| Snow & winter | `winter` | Ice blue, snow crystals and frost |
| Heritage | `heritage` | Rose tones and architectural forms |
| City | `urban` | Lavender, ink and skyline |
| Countryside | `countryside` | Cream/olive and fields |
| Desert | `desert` | Sand/ochre and dunes |
| Mixed / travel notebook | `classic` | Neutral travel notebook and mixed landscape |

The public build currently uses **light mode only**. Dark palette source and
owner colour-studio tools remain available for development; their presence in
source does not mean the public appearance toggle is enabled.

## Saved contract

**People & settings → Trip appearance** saves the theme through the existing
version-checked trip-context action. Explicit saved appearance takes precedence.
AI may also supply an allowlisted `destination_profile.theme`. Unstyled trips
use `classic`; changing a destination name does not call a geographic service
to choose a new theme. Keep saved identifiers stable across browser, MCP and SQL.

## Source ownership

- [beta/pocket-shell.css](../../beta/pocket-shell.css): live palette tokens,
  including trip/card scope. Later feature/foundation styles may refine them.
- [beta/pocket-scenery.js](../../beta/pocket-scenery.js),
  [theme-scenes.js](../../beta/theme-scenes.js) and matching CSS: live artwork,
  cover treatment and full-width ground.
- [beta/theme.js](../../beta/theme.js): presentation theme integration.
- [public/js/trip-context.js](../../public/js/trip-context.js) and
  [trip-context-view.js](../../public/js/trip-context-view.js): validated saved
  context and its controls.
- [public/trip-themes.css](../../public/trip-themes.css),
  [trip-theme-art.js](../../public/js/trip-theme-art.js): base/shared-reader styles
  and artwork. These are not the only owners of the live Pocket presentation.
- [beta/pocket-pdf-theme.js](../../beta/pocket-pdf-theme.js): print palette/SVG
  resolution. Check exports separately after palette changes.

Artwork must remain decorative, ignore pointer events and stay clear of menus,
text and fields. Keep reduced-motion behavior and smaller mobile scenery.
A theme change must not alter trip data or permissions.

## Preview and checks

Run `npm run build` then `npm run dev`; open a synthetic local trip and use its
appearance control. Check a phone, desktop, long itinerary, menus and PDF export.
The old `design-previews/` galleries are archived and are not build inputs.

Use the `beta-pocket-scenery`, `trip-context`, `beta-pocket-pdf` and public-build
suites as appropriate; see [Testing](../TESTING.md). Migration 020 introduced
trip context, but a new backend needs its full reconciled schema history, not
that one file alone. Follow [Deployment](../DEPLOYMENT.md) for releases.
