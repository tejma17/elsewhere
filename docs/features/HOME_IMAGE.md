# Home artwork

The island composition is generated artwork, not a photograph of a documented
Andaman landmark. It was created for Elsewhere without a supplied stock-photo
reference. No image-generation API is called when a visitor opens Home.
Original concept files are archived outside this source checkout.

## Runtime assets

- [public/assets/home-islands.jpg](../../public/assets/home-islands.jpg): base
  composition used by the underlying browser app.
- `public/beta-assets/home-islands-mobile.webp` and
  `public/beta-assets/home-islands-wide.webp`: responsive assets used by the
  approved live presentation.
- [beta/pocket-shell.css](../../beta/pocket-shell.css) and
  [pocket-layout-polish.css](../../beta/pocket-layout-polish.css): Home layout,
  colour transition and responsive overrides.
- [beta/home-agenda.js](../../beta/home-agenda.js): active-trip Home snapshot,
  which intentionally reduces the introductory hero when a trip is ongoing.

Mobile and desktop have different composition needs. Preserve the compact
mobile introduction and fade into the app surface while checking the wide
screen treatment independently. Trip cover photographs have separate owners;
changing Home artwork should not alter a trip's saved cover.

These are public static assets and may be cached with the shell; they contain
no uploaded trip files. Keep source attribution/provenance in
[third-party notices](../../THIRD_PARTY_NOTICES.md). Do not label generated
artwork CC0 or a real destination photograph.
