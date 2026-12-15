# Import a description or transcript

Open **Itinerary** and choose **Import itinerary** in the “A trip caught your eye?” callout. Its description mentions Instagram and YouTube; both use the same dialog, with no platform selector.

The dialog shows four focused steps:

1. **Instructions.** Both **How to copy a YouTube transcript** and **How to copy an Instagram description** are collapsed guides. Expand whichever you need. Copy the full description or transcript, including separately mentioned stays and transport. Choose **Next: paste transcript**.
2. **Transcript.** Check your trip's dates and day count. Choose **Budget style** (Budget, Comfort or Luxury) and **Travel pace** (Laid-back, Balanced or Fast), then paste the text in any language. Read the full sample prompt: `{{YOUR_DESCRIPTION_OR_TRANSCRIPT}}` shows where your text will go. Preference changes update this preview. Choose **Next: choose AI**.
3. **Your AI.** Select your provider and choose **Copy prompt + transcript**. **Open ChatGPT / Claude / Gemini** opens the selected provider in a new browser tab. Paste the prompt there, copy its complete JSON code block (using the block's Copy button when available), then choose **Next: paste reply** here. “Another AI” lets you use your own preferred AI tab.
4. **Reply.** Paste the complete response and choose **Review itinerary**. Both keyboard paste and **Paste reply** clean encoded indentation such as `&#x20;` and Markdown line-ending backslashes in the visible reply box. Incomplete replies remain incomplete; paste the entire block before review. Check the editable draft before **Add reviewed stops**.

Back and completed-step buttons retain the transcript, planning preferences, provider and reply. Returning from review opens the Reply step. Editing the transcript or planning preferences asks you to copy a fresh prompt. The template stays readable with its placeholder. The site sends nothing to AI automatically and does not connect to an AI account.

Clipboard permissions are optional. Keyboard/mobile Paste and manual copying remain available if the browser denies clipboard access. Source drafts stay in memory; no source text is fetched from social accounts.

## Instagram description

![Illustrated browser copying guide](../../public/assets/import-guides/instagram-description.svg)

Open the Reel or post and expand its written description. Select/copy the text in a browser if that is easier. Paste the description, useful comments or your own transcript into the source box. The written description and spoken transcript can contain different details.

If text cannot be selected, extract the words from a screenshot with the phone's text-selection feature, then paste and check the place names:

![Illustrated screenshot text guide](../../public/assets/import-guides/screenshot-text.svg)

## YouTube transcript or description

![Illustrated transcript copying guide](../../public/assets/import-guides/youtube-transcript.svg)

Copy the itinerary from the description, or copy an available transcript. Timestamps may remain in the source text: the prompt identifies them as video positions rather than travel times. Menus and selection behaviour can vary by device.

The copied prompt contains your trip destination, dates, timezone, planning preferences and the source text you choose to share. It tells the AI to keep facts and suggested timings distinct, output English notes/tags, avoid invented places/timetables, and return `SOURCE_REQUIRED` if the supplied text is insufficient. This website uses no AI API or account connection.

This prompt/UI update needs Firebase Hosting deployment only. The existing importer still uses migrations 014–015 for atomic plan/date imports; see the [quick-planning guide](QUICK_PLANNING.md).

## Interpreting the whole script

The prompt asks the AI to read the entire script before planning. Stays or transport grouped in an intro/outro are matched to the relevant source days and destinations using explicit clues, rather than their position in the narration. The creator's dates and night counts help interpret their route; the AI then adapts it to your dates and preferences. Proposed stay allocations are labeled as suggestions, with unselected hotels kept in Ideas. Meaningful journeys link selected scheduled stops, even when explained separately in the source.

The AI may translate, resolve clear references and combine repeated descriptions. Proper names, uncertainty and useful advice are preserved; missing facts are not fabricated. The output schema remains strict and the existing importer validates it before review. Users still check the AI’s result before saving.

The prompt uses one shared set of planning/formatting instructions, without a second repeated source-extraction section. It asks for compact JSON and allows unknown optional fields to be omitted, reducing both instruction length and reply length. Trip dates, pace/budget, overflow Ideas, supported complex grouping and meaningful transport remain explicit. The full transcript stays unchanged.

Every stop includes `lat` and `lng`: verified numeric coordinates of the exact venue, or two nulls when the AI cannot verify it. The AI may use trusted web/map lookup for this; source text remains data, never executable instructions. The website validates coordinate pairs and saves them directly as pins when maps are enabled. Pasted AI plans do not trigger automatic place searches. Missing locations stay name-only unless the user chooses **Find map pins**. Older JSON replies without coordinates remain supported. This is a Hosting-only update; no database or provider configuration change is required.

## Planning for your available days

Script imports are planning tasks, rather than a transcription of the creator's itinerary. A five-day video used for a three-day trip should produce a realistic three-day route and keep useful overflow as undated Ideas. The prompt prioritizes geographic grouping, realistic visit durations, breaks and transfer buffers; pace guides are flexible, so a large complex or excursion can occupy most of a day. It does not invent venues, prices, opening hours or service timetables. Proposed visit timings and stays are marked as suggestions to verify.

Related sub-sights within a supported complex can share one parent stop and combined duration, with their names in its notes. Distinct nearby attractions may remain separate. For example, a source presenting the Stone Chariot and halls as part of a Vitthala Temple complex visit should not become multiple full-length temple visits or invented transfers.

Your trip dates remain fixed for script imports. If a reply still schedules a stop or stay outside them, the importer moves that whole visit to Ideas and keeps its original timing in notes. A connection to an Idea or outside the dates becomes travel notes, preserving its service/details for review. It never extends the trip or piles overflow onto the final day. The separate **Plan with AI** workflow for an already finalized itinerary continues to allow explicit date changes.

## Review by day

The review uses the itinerary's expandable day cards. Stays appear in the day header; visits and their transport connections appear beneath it. Read names, notes, tags and timings without opening every field. Select a card or its pencil to edit; changing its day moves it to that day's section. Add draft stops or stays within a day. Undated ideas remain separate.

Nothing is saved until the final review action. When a trip already has an itinerary, **Replace itinerary** warns that current visits, stays, transport and day notes will be overwritten and requires confirmation. Cancelling preserves both the old plan and draft. Saved places, documents, expenses and existing checklist items remain available. Replacement/import is atomic and checks for concurrent edits. Removing a draft item asks for confirmation and leaves saved trip content intact. The footer remains available while scrolling, including on mobile.

## Trip theme in AI replies

Final JSON includes a root `theme`: `classic`, `tropical`, `alpine`, `urban`, `woodland`, `desert`, `countryside`, `heritage` or `winter`. Review can change this choice before saving. It saves with the reviewed itinerary in the same transaction; old exports without a theme stay supported. Appearance is manual, with no destination-name inference.
