# Test source map

See [Testing](../docs/TESTING.md) for commands, environment setup and limits.
Top-level `*.test.mjs` files use Node's test runner. Optional `*.cjs` files use
Playwright and are not included in `npm test`.

| Change area | Representative suites |
| --- | --- |
| Core domain/currency | `domain`, `trip-currency`, `expense-fields`, `spending-stories` |
| Store/startup/local planning | `startup`, `guest-plans`, `offline-trip`, `home-trips` |
| Home current-trip snapshot | `home-agenda`, `home-trips` |
| Itinerary timing/order/tickets | `day-itinerary`, `itinerary-moves`, `itinerary-time-edit`, `transport`, `beta-pocket-ticket` |
| Navigation, shell and motion | `pocket-live`, `beta-pocket-navigation`, `beta-pocket-title-motion`, `beta-pocket-shell`, `four-tab-window` |
| Maps and location lookup | `map-routes`, `map-completion`, `place-types`, `beta-pocket-pdf-locations` |
| PDF/sharing | `beta-pocket-pdf`, `itinerary-pdf`, `itinerary-sharing`, `trip-links` |
| Weather | `beta-weather-location`, `beta-weather-coverage`, `beta-weather-plan`, `beta-weather-notices` |
| Forms/documents | `document-details`, `document-viewer-zoom`, `beta-pocket-documents`, `drive` |
| Checklists/reminders | `checklist`, `beta-checklist-feedback` |
| MCP/planning | `mcp`, `mcp-progress`, `planning-discovery`, `itinerary-ai`, `quick-plan`, `plan-replacement` |
| Linked expenses | `sharepenny-shared-expenses`, `sharepenny-lifecycle`, `sharepenny-summary-cache`, `beta-pocket-expense-details` |
| Notifications/account | `activity-notifications`, `activity-email`, `connection-details`, `usage` |
| SQL/RLS/conflicts | `database`, `rpc-conflicts`, `rpc-conflict-migration`, plus feature DB suites |
| Packaging/privacy | `journey-beta`, `pocket-live`, `beta-weather-release`, `notification-release` |

Names above omit `.test.mjs`; use `rg --files tests` for the exact current list.
Some areas have multiple suites; choose by behavior, not just the filename.

## Fixtures

- [fixtures/supabase-platform.mjs](fixtures/supabase-platform.mjs): shared
  Supabase platform stubs and migration helper for ephemeral SQL tests.
- [fixtures/activity-db.mjs](fixtures/activity-db.mjs): activity-oriented
  database initialization with synthetic users and feature migrations.
- [fixtures/beta-pocket-linked-ticket.mjs](fixtures/beta-pocket-linked-ticket.mjs):
  synthetic linked-ticket UI data.
- `create_fixtures.py`: optional document fixture generation.

Keep fixtures small, synthetic and stable. Update explicit migration lists when
testing newer RPC definitions. Do not add a production database connection to
the test runner or use real user documents as fixtures.
