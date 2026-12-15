# Trip links, read-only itineraries and PDF export

There are two sharing contracts. Keep their actions, URLs and authorization
separate.

| Action | Recipient experience | Access |
| --- | --- | --- |
| Share trip from the header | Opens the trip; a nonmember must join through the normal flow | Does not grant membership by itself |
| Share itinerary | Opens a published read-only plan | Narrow public itinerary projection, no full workspace |

## Read-only link

The itinerary sharing dialog has **Read-only link** and **Export PDF** tabs.
The link flow can create a link on first use. Disabled links remain disabled
until explicitly enabled; replacement invalidates the old link. Archiving or
deleting the trip makes its public itinerary unavailable. Link names use a
friendly destination prefix plus an independent random suffix, not a contributor
invite code. Older supported link forms are normalized by the reader.

The public projection is owned by the sharing SQL functions and
[the itinerary reader](../../public/js/itinerary-reader.js). It excludes expenses,
participants, invitation secrets, planning research and private file metadata.
Do not pass a complete authenticated snapshot to the public renderer.

Guest access is itinerary-only. A name-only request never creates authenticated
membership. Contributor and booking access require the server's current
identity/membership checks. Where an attachment shortcut is available, it must
not expose a private filename, storage path or file ID to an anonymous viewer.
See [trip roles](TRIP_ROLES.md) and [Google Drive](../integrations/GOOGLE_DRIVE.md).

Revocation prevents future retrieval; it cannot recall downloaded copies.
Shared responses are not service-worker-cached as private trip data. Map tiles
use the origin-only referrer policy required by the existing map integration;
never leak a private itinerary URL to a tile provider.

## Current full-workspace PDF

The approved live build uses [beta/itinerary-pdf.js](../../beta/itinerary-pdf.js),
not only the older base print renderer. The export tab defaults **Stays** and
**Transport** to included; either can be unticked. The export uses the itinerary
allowlist, expands visit notes, omits planning research and keeps private file
metadata out. Place titles link to Google Maps searches.

The document has a cover followed by themed day sections, itinerary connectors,
transport tickets and numbered map panels near the end when maps are enabled
and locations are available. Clustered locations can produce multiple panels;
zoom is bounded to preserve context. Missing pins may use labelled approximate
area matches without changing the saved trip. The pagination helper places the
ground at each printed page's bottom.

The exporter opens a print view; choose **Save as PDF** in the browser dialog.
Browser printing settings affect page size, margins and backgrounds. Offline,
missing-location and failed-tile states must remain usable without exposing
credentials or embedding an error response as an image. The shared reader's
base export path has its own rendering owner, so test it separately rather than
assuming every entry uses the live workspace exporter.

## Source and tests

| Concern | Source |
| --- | --- |
| Member trip link | [trip-links.js](../../public/js/trip-links.js), [trip-sharing.js](../../beta/trip-sharing.js) |
| Share dialog | [itinerary-sharing.js](../../beta/itinerary-sharing.js) and the base sharing module |
| Public contract | Sharing migrations 022/023/024/026 and later applicable redefinitions |
| Current print UI | [itinerary-pdf.js](../../beta/itinerary-pdf.js), [pocket-pdf-theme.js](../../beta/pocket-pdf-theme.js) |
| Location/cluster logic | [pocket-pdf-locations.js](../../beta/pocket-pdf-locations.js) and the map model in the exporter |
| Pagination | [pocket-pdf-pages.js](../../beta/pocket-pdf-pages.js) |

Run `npm run test:database` for SQL sharing boundaries and focused
`beta-pocket-pdf`, `beta-pocket-pdf-locations`, `trip-links` and PDF suites for
rendering contracts. Verify actual exported pages with clustered/distant places,
long notes and optional stays/transport. Follow [Deployment](../DEPLOYMENT.md)
for releases; historical feature migration names are not a fresh-project recipe.
