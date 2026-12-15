# Destination themes

Themes live inside the open trip workspace. They colour the itinerary, tabs,
places, checklist, documents, expenses and settings inside that trip. Home,
the trip library, top navigation, profile and global uploads keep their existing
appearance. The destination photograph is retained.

## Available styles

| Style | Saved identifier | Colours and details |
| --- | --- | --- |
| Coast & islands | `tropical` | Sea-glass, palms, waves and a sailboat |
| Forests | `woodland` | Evergreen, pines and fern fronds |
| Mountains | `alpine` | Sage and slate, peaks and contour lines |
| Snow & winter | `winter` | Ice blue, snow crystals and frost |
| Heritage | `heritage` | Terracotta, arches and a small rosette |
| City | `urban` | Lavender and ink, skyline and transit lines |
| Countryside | `countryside` | Warm cream and olive, fields, wheat and a cottage |
| Desert | `desert` | Sand and ochre, sun and rolling dunes |
| Mixed / travel notebook | `classic` | Existing notebook surfaces, a route linking hills, coast and city |

Each has a light and dark version using the existing appearance toggle. There
is no seasonal or festive schedule: this choice belongs to the destination.

## Choosing a style

The existing **People & settings → Trip appearance** control saves a style with the
trip using the existing version-checked trip-context action. A saved style takes
precedence and stays consistent when editing other trip details.

Themes are selected manually, or explicitly by AI through the trip's saved
`destination_profile.theme`. Unstyled trips use `classic`; destination names,
itinerary text and external geographic services do not change appearance.

## Artwork and scope

- `public/js/trip-scenery.js` and `public/trip-scenery.css`: the approved sparse,
  fixed-size side artwork and mobile date-heading illustrations. Motifs vary in
  a stable sequence down longer itineraries, with the approved density reduction.
- `public/js/trip-theme-art.js`: fixed inline SVGs for background, cover edge,
  itinerary heading, day number and map edge. No trip text becomes SVG markup.
- `public/trip-themes.css`: trip-scoped palettes and responsive placements.
- `public/js/trip-context-view.js`: existing settings control and heading motif.
- `public/sw.js`: existing offline shell caches the same small code assets.

The new backgrounds do not handle pointer events and are hidden from assistive
technology. They sit behind opaque content surfaces. Mobile uses less visible,
smaller edge artwork. A short arrival effect honours reduced motion; existing
island leaf/boat movement remains limited to non-touch devices with motion allowed.
No image SDK, new package, geolocation, API key or destination lookup is added.

The `classic` identifier is deliberately retained for mixed trips so all styles
work with the existing browser, MCP and database allowlists. This visual update
adds no SQL migration. Existing trip-context migration 020 is still a prerequisite
for saving appearance on a server-backed installation; this change does not
install missing migrations. Shared read-only itineraries retain their existing
validated appearance contract and presentation.

## Preview and release

Run the sample-data server from the project directory:

```sh
python3 design-previews/destination-themes/current-ui/serve.py --port 4331
```

Open `/theme-preview/collection.html` for the desktop gallery or append
`?view=mobile` for mobile screenshots. Open `/trips?theme=woodland` for an
interactive sample, replacing `woodland` with any identifier in the table.
The sample preview uses only DemoStore data, no provider keys and no service
worker. The cover fallback is shared across examples so the themed UI remains
the comparison; real trips keep their existing destination cover.

`design-previews/destination-themes/current-ui/collection.html` is also a portable
file with every desktop/mobile screenshot embedded. Open it directly if a preview
surface cannot fetch local image files. The size controls need no JavaScript.
After replacing screenshots, regenerate the gallery with
`python3 design-previews/destination-themes/current-ui/build_collection.py`.

This project serves `public/` directly; it has no npm build step. Publish through
the existing Firebase Hosting release process when the local design is approved.
No deployment was performed as part of creating these samples.
