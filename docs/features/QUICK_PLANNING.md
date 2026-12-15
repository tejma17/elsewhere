# Type or bring your own AI plan

In Itinerary, **Plan with AI** formats a plan finalized in your own AI account. The “A trip caught your eye?” callout has one **Import itinerary** button for Instagram or YouTube, with expandable copying guides for both in the same dialog. **Guided plan** arranges saved places.

1. **Instructions:** read the visible guide. For a video source, copy its description or transcript; for your own AI, finalize the trip in its chat.
2. **Transcript / Prompt:** for a script, check the trip day count and choose budget style and travel pace before pasting the source. Inspect the full prompt template; preferences update it immediately. The visible `{{YOUR_DESCRIPTION_OR_TRANSCRIPT}}` placeholder is replaced only when copying.
3. **Your AI:** select a provider, copy the complete prompt, then open the selected AI in a new tab. Paste the prompt into the chat and copy the complete JSON code block. Choose **Next: paste reply**.
4. **Reply:** paste into **Final AI reply** and choose **Review itinerary**. Check names, dates, notes, tags, schedules, transport and proposed pins. **Add reviewed stops** saves ordinary itinerary records without replacing existing visits.

Clipboard denial reveals a complete prompt for manual copying. Back and completed-step controls retain drafts and the selected provider; returning from review opens Reply. Editing the transcript requires copying an updated prompt. Nothing is sent to an AI automatically.

For “go to Dallasi for sunset,” the title is **Dallasi** and the context belongs in notes with a Sunset tag. Common narrative prefixes are removed without silently correcting the proper name to another place.

## Dates and clipboard compatibility

The prompt asks for actual `YYYY-MM-DD` values in `start_date`, `end_date`, each stop's `date`/`end_date`, and each connection's `departure_date`/`arrival_date`. For the ordinary **Plan with AI** finalized-plan import, explicit itinerary dates take precedence over the current trip range. A notice in review shows the proposed trip dates; confirming applies them with the imported records as one transaction. Existing dated visits retain their original dates and appear as Extra dates when outside the new range.

**YouTube / Instagram scripts keep the current trip dates fixed.** The AI plans a feasible route for the inclusive day count, selected budget style and pace. Useful excess places become Ideas, with grouped sub-sights kept within a parent complex when supported by the source. Proposed visit times/stays are marked as suggestions. Out-of-range visits are moved to Ideas during parsing; related unschedulable transport is preserved in notes. See [the script-planning guide](VIDEO_IMPORT.md#planning-for-your-available-days).

When calendar dates are absent, existing trip dates remain the default. Legacy `elsewhere-plan-v1` replies using day numbers still work. Recommendations with no agreed day remain unscheduled. The importer never uses a video timestamp or publication date as a travel date.

Example reply shape (the copied prompt defines every field):

```json
{
  "format": "elsewhere-plan-v2",
  "start_date": "2027-01-10",
  "end_date": "2027-01-13",
  "stops": [{
    "id": "s1", "date": "2027-01-10", "title": "Dallasi", "category": "attractions",
    "time": "17:00", "duration": null, "end_date": null, "end_time": null,
    "timezone": null, "notes": "Visit for sunset. Verify the exact place before pinning.",
    "tags": ["Sunset"], "location_hint": "", "lat": null, "lng": null
  }],
  "transports": []
}
```

Paste using **Paste reply**, your keyboard, or the phone's Paste action. Encoded indentation such as `&#x20;` / `&#32;` / `&nbsp;` and Markdown backslashes at line endings are cleaned immediately in the visible reply box. JSON/JavaScript code-block wrappers are accepted as copied text; no code is run. During review, the parser also repairs smart/Unicode quote delimiters and common HTML quote entities. Spacing artifacts are repaired outside quoted text only; punctuation, local-script names, literal entities and escaped paths inside ordinary JSON notes are preserved. Partial pastes are cleaned without adding missing content; review requires the complete reply. Invalid dates/times and broken references produce a correction message.

Prompts request compact JSON in one code block, with unknown optional properties omitted. Planning instructions are shared once, while the original transcript is retained. The v2 schema and review/confirmation flow remain compatible with older full-field replies.

## Meaningful transport

The prompt excludes routine walking/cycling between every attraction. Imports keep useful notes from those routine connections with the destination visit instead. Significant city/destination transfers, planned cabs/taxis, trains, buses, flights/ferries and booked journeys remain separate connections.

The AI is explicitly instructed to include a connection whenever one named hotel/stay changes to another. If its mode is unknown, the connection uses Other with an uncertainty note, without fabricating a cab booking or timetable. Hotel check-in/checkout dates stay on the compact day-level stay rows.

## Map pins

The AI prompt requires `lat` and `lng` on each stop. It asks your AI to verify the exact venue with its web/map tools or use a user-provided pin; unknown pins use two null values. Imported numeric pairs must be finite and within latitude/longitude bounds. Partial or invalid pairs produce a correction message. Existing replies without coordinates still import by name.

Supplied coordinates pass directly through review into the saved place and map. **Pasted AI plans make no automatic place-search calls**, including for missing pins. Review labels supplied pins and shows the located/remaining counts. All new trips default maps on; the form still offers the map toggle. An AI import enables maps within the same save transaction, including for a trip that previously had maps off, so its coordinates are retained. Cancelled or failed imports do not change the map setting.

Use **Find map pins** only if you want to search for missing locations. It makes up to **20 unique searches**, one query per place name and area, reusing duplicates and skipping supplied/saved pins. Empty search hints fall back to the trip destination. A specific area is required; a country alone is insufficient for automatic pinning. Wrong-city matches, uncertain names and multiple branches remain unpinned for review.

Review shows how many stops have pins and how many still need locating. Each query returns at most three candidates. There are no fuzzy retry loops, reverse searches, extra place-detail requests or AI calls. Searches time out after 12 seconds and respect the existing quota guard. Provider/quota failures stop the batch without blocking name-only import.

Coordinates save with the ordinary place record and render through the same map/navigation links as manual additions. Provider addresses, labels and candidate lists stay transient. Manual/file imports still follow an explicitly disabled trip setting; AI imports turn maps on before saving pins.

## YouTube and Instagram

Choose **Import itinerary** in the top itinerary callout. Expand the YouTube or Instagram copying guide if needed, then paste the **Description or transcript** in its original language. No platform selection, link, language selector or attachment checkbox is requested. The prompt asks your AI to detect mixed/source languages automatically and return English notes and tags while preserving proper place names. Instructions, source text, the AI handoff and the final reply each have a focused screen. [Copying guide](VIDEO_IMPORT.md).

The app does not fetch videos or connect to social/AI accounts. Source drafts stay in memory while you use the dialog; moving between prompt and reply retains the script and response. If the source contains too little travel information, `SOURCE_REQUIRED` asks for a fuller description/transcript. Only reviewed records are saved.

## Owner deployment

Apply [030_maps_enabled_by_default.sql](../../supabase/migrations/030_maps_enabled_by_default.sql) for map defaults and atomic AI-import enablement. It enables maps on existing account trips once, makes new database-created trips default maps on, and preserves the reviewed-state/conflict checks around imports. No map-provider configuration or paid service is added.

AI imports now replace an existing itinerary **only after confirmation**. The review uses **Replace itinerary** and explains that current visits, stays, transport connections and day notes will be overwritten. Cancel keeps both the current plan and the unsaved draft. Saved places, documents, expenses and existing checklist items stay available; selected imported checklist tasks are added. Empty itineraries do not need a replacement warning. File imports and ordinary typed plans keep their existing append behaviour.

Apply [029_confirmed_plan_replacement.sql](../../supabase/migrations/029_confirmed_plan_replacement.sql) before deploying this update. The new member-only operation checks the reviewed trip/content revisions and performs the itinerary reset, date changes and import in one transaction. Invalid drafts roll back everything; concurrent edits require reopening and reviewing the import. Browser-local plans use the same confirmation and rollback behaviour. The new static module is included in the service-worker shell for offline startup.

Apply **[015_plan_dates.sql](../../supabase/migrations/015_plan_dates.sql)** after migration 014, then redeploy Firebase Hosting. The new authenticated import function checks membership and the trip version, updates calendar dates, preserves existing visits and commits the reviewed plan in one transaction. Failed imports roll back their date changes. Existing v2/legacy import RPCs remain compatible. No Drive function change, new API key or AI service is required.

Focused checks: `node --test tests/quick-plan.test.mjs tests/plan-inspiration.test.mjs tests/transport.test.mjs`. Local browser checks use mocked search results; database checks use ephemeral PostgreSQL.

## Transparent prompt update

The source prompt now reconstructs chronology from the whole narration: hotels or journeys mentioned in separate opening/closing sections are matched using explicit days, city changes, night counts and unambiguous references. Hotel shortlists stay unscheduled options. General transport advice stays in notes; actual journeys and hotel changes keep separate connections. Uncertain details stay null or unscheduled for review. These interpretation freedoms do not relax the JSON schema or add AI tools/account access.

This update needs Firebase Hosting deployment only. No new database migration, provider key or Edge Function deployment is required.

## Review by day

The review uses the itinerary's expandable day cards. Stays appear in the day header; visits and their transport connections appear beneath it. Read names, notes, tags and timings without opening every field. Select a card or its pencil to edit; changing its day moves it to that day's section. Add draft stops or stays within a day. Undated ideas remain separate.

Nothing is saved until Add reviewed stops. Removing a draft item asks for confirmation and leaves saved trip content intact. The footer remains available while scrolling, including on mobile.


AI JSON may also contain a `checklist` array. Items have title, notes, priority (high/normal/low), optional due_date (YYYY-MM-DD), due_time (HH:MM), timezone and remind_before_minutes (null, 0, 1440, or custom hours × 60). Due dates may be before the trip. Review and deselect tasks before the atomic import. The generated prompts request outstanding booking and preparation tasks in priority order, without inventing deadlines or treating a task as an itinerary place. Checklist reminder delivery requires the owner setup described in [CHECKLIST_REMINDERS.md](../operations/CHECKLIST_REMINDERS.md).

## Trip theme in AI replies

Final JSON includes a root `theme`: `classic`, `tropical`, `alpine`, `urban`, `woodland`, `desert`, `countryside`, `heritage` or `winter`. Review can change this choice before saving. It saves with the reviewed itinerary in the same transaction; old exports without a theme stay supported. Appearance is manual, with no destination-name inference.

## Trip permissions

Admins can confirm replacement of an existing itinerary. For Users, an AI import adds the reviewed stops alongside the existing plan. Other trip content stays available. Only admins can reset or delete trip content.
