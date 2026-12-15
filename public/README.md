# Browser application and static files

This directory is the Hosting document root and contains browser source as
well as static pages. The approved live layout is composed with
[beta/](../beta/README.md) during the build; editing base views alone may not
change the final screen.

## Entry points

| Entry | Responsibility |
| --- | --- |
| [js/boot.js](js/boot.js) | Initial loader recovery, independent of the main module graph |
| [js/app.js](js/app.js) | Application controller, route state, delegated actions and render lifecycle |
| [js/store.js](js/store.js) | Remote/local stores and planning-session selection |
| [js/views.js](js/views.js) | Shared base markup; live build uses a presentation adapter |
| [js/dialogs.js](js/dialogs.js), [js/lazy-dialogs.js](js/lazy-dialogs.js) | Dialog forms and lazy loading |
| [manifest.webmanifest](manifest.webmanifest), [js/pwa.js](js/pwa.js) | PWA metadata, installation and notification integration |
| [beta.html](beta.html), [js/beta-gate.js](js/beta-gate.js) | Authenticated private-payload loader |
| [itinerary.html](itinerary.html), [js/shared-itinerary.js](js/shared-itinerary.js) | Read-only shared itinerary entry |
| [ai/](ai/) | Dedicated connection, consent, review and document fallback pages |
| [legal/](legal/) | Privacy and terms pages |

## Find a feature

Paths below are relative to `public/js/`.

| Feature | Start with |
| --- | --- |
| Domain rules, currencies and dates | `domain.js`, `trip-dates.js`, `plan-dates.js` |
| Permissions and trip lifecycle | `trip-permissions.js`, `trip-reset.js`, `trip-departure.js` |
| Browser-local plans | `guest-plans.js`, `guest-view.js`, `store.js` |
| Plan/import review | `quick-plan.js`, `plan-*.js`, `importer.js` |
| Place type and map links | `place-types.js`, `domain.js`, `maps.js`, `map-routes.js` |
| Itinerary and transport | `itinerary-flow.js`, `itinerary-drag.js`, `transport.js`, `shared-bookings.js` |
| Sharing | `trip-links.js`, `trip-share.js`, `itinerary-sharing.js`, `itinerary-reader.js` |
| Uploads and document text | `document-upload-*.js`, `upload-preparation.js`, `document-text.js`, `attachments.js` |
| File previews | `document-previews.js`, `pdf-document-viewer.js`, `image-document-viewer.js` |
| Expenses | `expense-fields.js`, `finance-history.js`, `live-money.js`, `sharepenny-*.js` |
| Checklists | `checklist.js`, `checklist-view.js`, `checklist-reminders.js` |
| AI account and handoff | `ai-account.js`, `ai-connect.js`, `ai-launch.js`, `ai-plan-flow.js` |
| Notifications and account pages | `activity-notifications.js`, `connection-details.js`, `profile-photo.js` |
| Offline isolation | `auth-storage.js`, `offline-documents.js`, `offline-finance.js` |

Home snapshots, live weather, current PDF styling and responsive shell behavior
have additional owners in [beta/](../beta/README.md).

## Source versus output

Edit source modules, CSS, assets and templates. Do not edit generated
`index.html`, `connections.html`, `sw.js` or `pocket-assets/`: the next build
replaces them. Their source templates are in `beta/`. `config.js` is ignored
local configuration; [config.example.js](config.example.js) documents its shape.

[vendor/](vendor/) contains pinned browser libraries, workers
and their licenses. They are runtime inputs, not disposable build output.
Follow [third-party notices](../THIRD_PARTY_NOTICES.md) when updating them.

Rebuild with `npm run build` and serve with `npm run dev` from the repository
root. See [development](../docs/DEVELOPMENT.md) and [testing](../docs/TESTING.md).
