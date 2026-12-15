# Manual acceptance checklist

Use an isolated configured staging environment, synthetic trips/files and test
accounts you control. These are checks to perform, not claims of completed
production verification. Automated coverage and limitations are in
[Testing](../TESTING.md). Build the current public UI before checking layout.

## Startup, navigation and layout

- [ ] Fresh local setup builds without a sibling checkout or machine-specific path.
- [ ] Signed-out first visit opens the landing flow; signed-in Home handles no
  trips, upcoming trips and an ongoing trip without overlapping sections.
- [ ] An ongoing trip shows today's time-relevant itinerary snapshot; selecting
  it opens the full trip at the intended itinerary position.
- [ ] Check compact phone, tablet and wide desktop sizes. Content has no
  horizontal overflow; the wide layout is not simply a stretched mobile view.
- [ ] Safe areas, title collapse, tabs and notifications do not overlap. There
  is one notification action while the title transitions.
- [ ] Trip tabs, Back and dialog Back/close return to the intended parent.
  Dialog scrolling does not scroll the background; swipe dismiss avoids maps.
- [ ] Touch targets, keyboard focus, labels and reduced motion remain usable.
  The public app stays in light mode while dark mode is disabled.

## Membership and roles

Use A as a trip admin, B as a member, and C as a nonmember.

- [ ] C cannot read the member workspace or its metadata via a direct URL/API.
- [ ] Contributor-code joining and public itinerary guest requests follow their
  distinct flows. A name-only guest never becomes an authenticated member.
- [ ] Member editing respects the current [role contract](../features/TRIP_ROLES.md).
  B cannot invoke admin-only actions by calling a hidden action/RPC directly.
- [ ] Invite disable/rotation, removed-member rejoin and join-request review
  preserve their current rules. Old codes/links no longer grant access.
- [ ] Leaving/removing members preserves required expense-departure checks.
  Do not force-delete financial obligations to make the flow pass.

## Plans, dates and maps

- [ ] Empty itinerary shows Plan with AI; populated itinerary places it in Add.
  Connected and prompt/import flows lead to the appropriate planning path.
- [ ] Import review does not silently replace existing work. Confirmed replacement
  and retries preserve their revision/receipt contracts.
- [ ] Changing a stop's time updates order as intended. Manual moves, ideas,
  day collapse, transport tickets and stays remain reachable.
- [ ] Trip/day timezones, overnight travel and date-range changes preserve the
  intended local dates and times. Check a stale edit from two sessions.
- [ ] Saved pins, search/manual-location fallbacks, route fit and attribution
  work. External place links search the intended place name.
- [ ] Theme changes affect the intended trip/cards, not unrelated global pages.
  Ground reaches the bottom and never covers the last row's options.

## Weather

- [ ] Current/future eligible trips show a compact forecast; day and place
  details expand correctly with area/time context and AQI where available.
- [ ] Test time edits, stay/transport context, provider/cache failure and distant
  forecast dates. A low rain chance is not presented as a definite severe event.
- [ ] Forecast notices are not represented as official emergency bulletins.
- [ ] Past trips, read-only links and PDFs do not expose the interactive weather UI.

## Files and privacy

- [ ] Upload valid synthetic PDF/DOCX/images; reject unsupported, malformed,
  empty and oversized files. Do not use real identity/travel documents.
- [ ] Shared files are accessible only through the current permitted flow.
  Private metadata and bytes remain owner-only, including after account changes.
- [ ] Upload cancellation/uncertain completion offers recovery without silently
  creating duplicate files. Only the uploader can delete the underlying upload.
- [ ] Preview zoom, download placement, attachments and offline handling work.
  Reconnect/revocation failures show recovery, not credentials or raw provider data.
- [ ] Profile identity/email information is displayed consistently. Connections
  and settings keep the same typography, spacing and dialog behavior.

## Expenses and checklists

- [ ] Native amounts, splits, balances, settlements and currencies agree;
  stale writes roll back and report conflict without repeated loops.
- [ ] Linked SharePenny data obeys explicit group/trip visibility settings.
  Trip membership alone does not expose private balances, receipts or history.
- [ ] Expense details, totals and compact rows align with long titles and values.
- [ ] Shared and private checklist items preserve visibility through website,
  RPC and MCP reads. Checking an item gives prompt feedback and recovers on error.
- [ ] Reminder permissions, due times and disabled/revoked devices behave as
  configured. Local tests must not send real push/email.

## Sharing, PDF and release

- [ ] Header Share trip and itinerary Share have distinct behavior. A member link
  does not itself grant membership; the public reader receives only its allowlist.
- [ ] Link enable/disable/replace and archive/delete revocation work. Anonymous
  output excludes expenses, private files, participant data and invite secrets.
- [ ] Export with stays/transport on and off. Check long notes, linked titles,
  cover loading, every numbered map pin, clustered/distant locations, bounded
  zoom and labelled approximate locations where used.
- [ ] Inspect actual printed pages: legible text, no clipped tickets or maps,
  no planning research, and ground at the bottom of each page.
- [ ] After an authorized release, verify active version/hashes and relevant
  routes on the deployed origin. Record untested integrations and rollback base.

Follow [Deployment](../DEPLOYMENT.md) for publication. A local pass does not
prove provider-host compatibility, worker delivery or remote configuration.
