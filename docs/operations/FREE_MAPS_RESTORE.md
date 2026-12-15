# Restored Geoapify/OpenStreetMap maps

This records the historical 011 → 012 map-provider restoration. For a current
backend, follow the [migration guide](../../supabase/migrations/README.md) and
apply only reconciled pending files; do not replay this restoration on an
already updated database. Use [Deployment](../DEPLOYMENT.md) for releases.

The website again uses Leaflet, the existing Geoapify key for place search and the road/transit style, and OpenStreetMap as the fallback. Google Maps is only opened externally for navigation. The website does not load Google's Maps SDK or Places API and needs no Maps billing setup or payment card.

Your existing `geoapifyKey` remains in `public/config.js`. The Google Maps configuration fields and network permissions have been removed. The shared 2,500-credit daily application guard and 100-credit per-traveler allowance are restored. Search starts after three characters; denied search still allows saving the typed place name. Manual pins, selected-day routes, numbered markers and the 60% stops / 40% map layout remain.

## Database compatibility

If you **did not apply migration 011**, the earlier database already supports the restored map and no database update is required for this website change.

If you **did apply `011_google_maps.sql`**, run `supabase/migrations/012_restore_free_maps.sql` in Supabase SQL Editor before adding or replacing pins. It restores the free-map place writer, disables the Google usage switch, and allows a new Geoapify/manual pin to replace a former Google identifier without conflicting with its old constraint. Trips, places, notes, expenses, transport connections, documents and historical identifiers are preserved. It is safe to apply 012 directly after migrations 001–010 as well; it does not require enabling Google.

Migration 011 remains in source history for compatibility with databases where it was already applied. Do not apply it alone for this restored app. New migration runners that apply all migrations in order must include 012.

## Deployment

Redeploy Firebase Hosting using the existing standalone CLI. The updated service-worker cache restores the free-map modules while keeping the recent startup and lazy-dialog improvements. Check one trip on desktop and mobile after refreshing.

No Google Cloud resources were created or modified by this local revert. If you manually enabled Maps APIs in a separate Cloud project, you can disable **Maps JavaScript API** and **Places API (New)** there. Keep Google sign-in and Drive enabled in the project that supplies those services.
