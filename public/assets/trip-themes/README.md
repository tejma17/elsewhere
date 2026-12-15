# Component illustrations

The active themes use a fixed SVG library in `js/trip-theme-art.js`, plus
`leaf-pattern.svg` and `wave-line.svg`. These are local, code-native illustrations.
They are placed in the actual cover divider, heading, day number and map edge.
Two independently placed background SVGs add an asymmetric palm and flowing
water lines. They extend across the full-width surface and sit behind content.
Dark Islands uses a deep ocean palette, distinct blue-teal cards and filtered
basemap tiles; pins and route colours remain unchanged.

Buttons have a small pattern; the page surface is full-width while content keeps
its original width. None of the art handles pointer events or adds screen-reader
content. Small transform animations stop with reduced motion and on touch devices.

`decor-atlas.png` and `heritage-atlas.png` are superseded bitmap experiments,
not referenced by the app or its offline shell. Do not use them as page frames.

The collection now includes Coast & islands, Mountains, Snow, Heritage, Forests,
City, Countryside, Desert and Mixed / travel notebook. Each has trip-scoped light
and dark colours, edge artwork and small heading/day/map details. Heritage uses
a general arch and rosette rather than claiming a region-specific identity.
The existing `classic` identifier serves the neutral mixed route.

See `docs/features/DESTINATION_THEMES.md` for local destination matching, manual overrides
and scope. The desktop/mobile collection is available from the sample server at
`/theme-preview/collection.html`. Its PNGs are review screenshots only and are
outside the deployed `public/` tree.
