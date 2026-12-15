# Live acceptance checklist

Run these on a configured **free staging project** with three Google accounts and synthetic tickets/IDs, before sharing a production URL. This is a validation checklist, not an assertion that a live project has already passed it.

## Accounts and collaboration

1. Account A signs in with Google and allows app-created file access, creates a trip, and signs out. After reload and sign-in, its data remains. The Google provider refresh/access tokens must be absent from browser local/session storage; app session tokens are expected.
2. Account B signs in separately. The trip is absent from its dashboard, and directly opening its URL reveals no contents.
3. B enters the code and remains unable to read contents until approved. A approves it; B can now read and edit.
4. B changes dates, edits an expense, rotates the invite code, and toggles approval. Confirm there is no creator-only permission gate.
5. Account C cannot use the old code. With approval disabled, C joins with the current code. With invitations disabled, a new account cannot join.
6. Reject a pending request. Confirm no trip data becomes visible. Five failed code submissions should throttle further attempts for 15 minutes.
7. Make simultaneous edits in A and B. Verify the second stale submission reports a conflict and retains its form rather than overwriting the first change.
8. A leaves. Its trip access disappears; its own shared/private uploads remain in My uploads. Existing expenses and splits still reconcile. The final remaining participant cannot leave. Archive and restore remain available.

## Profiles

1. On mobile and desktop, open the top-right avatar menu. Verify View Profile and Logout are visible. Test arrow keys, Escape and outside-click dismissal.
2. Check the Google email is read-only. Save a changed name, sign out/in and confirm the app name persists. Concurrent profile edits must reject a stale version.
3. Select a JPEG, PNG or WebP up to 5 MB. Verify cropping, saving, reopening and removal. Reject oversized and malformed images. Another account must not read/delete its private photo or attach its storage path to their own profile.
4. Revoke Drive access from the profile confirmation. Existing files stay in Drive, shared downloads show a reconnect message, and reconnecting the same Google identity restores access. Provider failures retain the connection for retry. Sign-out alone must keep shared downloads working.

## Privacy and direct API access

1. A uploads one shared ticket, one shared ID (default), and one ID with **Keep private** checked. B/C see the shared files but neither private metadata nor private bytes.
2. In DevTools, repeat legitimate REST and `functions/v1/drive?action=download&id=…` requests using B's own session against the private document UUID. Do not copy anyone else's token. Reads must fail or return no row. Authenticated requests without membership must not return shared trip data. Direct calls to `ew_drive_service`, and reads of `elsewhere_private`, must be denied to browser roles. Forging an actor/user ID must not change the caller verified by the function.
3. Attempts to write directly to tables, elevate access, approve an unrelated request, alter the audit log, or upload to an unregistered storage path must be denied. Only the allowed database functions should mutate app records.
4. Upload a permitted file, cancel a larger transfer, disconnect during upload, and retry. Inspect My uploads for recoverable pending records. After an uncertain request, wait up to five minutes before finishing/deleting. A second concurrent operation must be rejected. Delete incomplete records and confirm their Drive files are removed before their app metadata. Never silently create a second file for the same upload record.
5. Oversized/empty files and unsupported MIME types are rejected by the app and function. New trip documents must appear in **their uploader's** Drive folder, not Supabase Storage or the site owner's Drive. Profile photos use their separate private Supabase bucket. No `anyone` or per-trip-member Drive permissions should be created. Older Supabase files retain private-bucket restrictions.
6. After leaving, A can view/delete its own files but cannot read other people's trip files. Only the uploader can delete a shared upload.
7. While A is signed out, B can open A's shared file through the planner. Revoke A's Google app access; B must see an uploader-reconnect message and no credentials. Reconnect as A using the same Google account and retry. A different Google identity must not replace A's stored authorization.
8. Simulate a full Drive quota, missing Drive permission, a deleted/trashed/changed file, and service limits. Errors must be recoverable; no paid upgrade is triggered. Do not fill real storage to test quotas. Independently sharing files in Drive is outside app privacy controls; document this behavior for travelers.

## Plans, import, maps, and international dates

1. With maps off, create an activity/place with no location fields. Confirm the currency control is a dropdown defaulting to INR on a new trip. Move it between scheduled/unscheduled states; reorder it with drag and keyboard buttons. Check and uncheck a visit, collapse/expand dates, and add day/place/visit notes.
2. Shrink trip dates. Activities outside the new range must appear in Unscheduled, with notes intact. Expand again and verify retained day notes.
3. Use different day timezones and a flight with different departure/arrival dates and zones. Confirm labels do not silently reinterpret local times.
4. Import a text PDF and DOCX with date headers, loose notes, and ambiguous dates. Review and change every row before confirmation. Existing entries must remain. Check malformed, encrypted, empty/scanned, oversized files, and cancellation.
5. Create a guided draft. Confirm it uses saved places, respects pace and existing visits, and lets you edit/remove proposals. No unconfirmed row should be saved.
6. Enable maps. Verify the street basemap shows roads and rail clearly in both themes, selecting a stop zooms closer, Route overview fits the trip again, basemap tiles load, attribution is visible, map clicks add pins, day filters and itinerary highlights match, and long navigation routes are split into mobile-friendly links.
7. Remove the optional Geoapify key or exhaust its search allowance. Named places with maps off and manual pinning must still work. Search results must never be silently accepted. Verify 2,500 shared / 100 per-person daily map/search credit cutoffs and recovery after the UTC reset. Selected pins persist, addresses/map URLs do not. Confirm the 60% stops / 40% map layout and mobile stacking. If migration 011 was previously applied, apply 012 and check replacement pins save correctly.

## Expenses

1. Create separate trips in INR/USD/EUR, zero-decimal JPY and three-decimal KWD. Expenses must inherit the trip currency without a currency/rate field. Existing converted records retain their stored totals and history.
2. Verify equal splits with a remainder (for example, USD 1.00 among three people), exact splits, and percentages that sum precisely to 100. Invalid totals must be rejected by both UI and database functions.
3. Try changing an amount, payer, notes and split. Check per-record history and the History tab. Confirm history contains actor, time, old values, and new values. Remove and restore an expense; balances must update both times.
4. Apply simplified transfers on paper. They must zero all balances without changing net debt. Recording, reversing, and restoring a settlement must affect the ledger correctly. A third participant must be denied reversal and restoration both in the UI and by a direct database request. No real transfer should be sent.
5. Changing the displayed currency after ledger activity must convert amounts using manual INR quotes without changing saved expense/split/settlement records. Concurrent expense edits must conflict. A forged browser `base_minor` must be ignored and recomputed in the database.

## Hosting, access, and limits

1. Open deep links and `/auth/callback` directly on Firebase Hosting. Sign in on the final production origin. No OAuth secret or service-role key may appear in hosted files/network configuration.
2. Verify desktop and mobile Chrome, Firefox, and Safari. Test keyboard-only navigation, focus restoration, native dialog focus trapping, 200% zoom, and reduced motion.
3. Open a trip online, then go offline. Add/edit/remove an expense and reload; pending changes must persist on that device. Reconnect and confirm each syncs once. Simulate a lost response, conflicting shared edit and account switch; no duplicates or silent overwrites are allowed. Other edits and document uploads still require a connection.
4. Disable Realtime or simulate a network error. The UI must indicate unavailable live updates; reopening/refreshing should fetch current contents and stale writes must remain protected.
5. Confirm Firebase **Spark**, Supabase **Free**, and optional Geoapify **Free**, with no billing account or payment method. Review actual free usage in provider consoles. If a project pauses or reaches limits, restore/reduce usage rather than enabling billing.

## Covers and appearance

Search Wikimedia Commons by a destination keyword and choose a cover; verify its author/license/source credits. Upload a JPEG/PNG banner and confirm it is shared within the trip and stored in the uploader’s Drive. Remove its underlying document and check the illustrated fallback. Test the default dark palette, optional light palette, currency and timezone dropdowns, start + four-day end-date suggestion, place search and cover selection on mobile.

## Cards and removal confirmations

Open a trip by clicking its cover, title, dates or expense total on mobile and desktop; verify keyboard activation and that archive/credit links retain their separate actions. Check duration/status chips and the absence of the old heading/live-status line. Cancel each deletion/removal confirmation and verify the item remains, then confirm using sample data. Include documents, visits, places, expenses, settlements, profile photo, cover, tags, draft rows, offline draft discard and trip archival. Nested removal dialogs must preserve the underlying form’s edits.

## Cinematic headers

On Home, check the approved generated image fills the current viewport after resizing/rotating, remains static during scrolling, and 320/390px layouts retain create/join/profile access. “Your Trips” must appear when any trips exist; “Your travel journal” appears only with no trips. No motion button or place caption remains. Verify the signed-out and empty-journal states. On a trip, confirm the saved cover spans the viewport, all trip heading details stay inside it, and tabs begin below the image. Test an uploaded cover, Commons attribution, long titles, small screens, both themes and switching tabs.

## Free-photo search recovery

Open Edit trip (the only cover-edit entry point in the trip header). Search a destination and confirm photos from both `upload.wikimedia.org` and `thumb.wikimedia.org` load, can be selected, save successfully and retain credits on the trip. Pressing Enter in the keyword box must search without saving the form. Simulate an API error, offline request or timeout and retry; the existing selected cover must stay intact and the search button must recover. Close the dialog or upload a personal cover while search is pending; a stale result must not override that action.


### Trip currency conversion

Create an INR trip, record ₹100, then select USD with 1 USD = 100 INR. Home, the trip header and expenses must show $1 with a ₹100 equivalent; balances, suggestions, settlements and history use the selected currency too. Switch back to INR and confirm ₹100 remains. Add a $2 expense in USD view and confirm the total becomes $3 / ₹300. Check exact splits, a notes-only correction, offline entry and resync. Legacy foreign-currency trips must request their original INR quote before conversion. Invalid/zero rates, unsupported currencies, stale versions and direct nonmember writes must be rejected.
