import { tripTheme } from "./trip-context.js";

// A small, fixed illustration library attached to actual UI components. No
// trip text is interpolated into SVG, and there is no enclosing artwork frame.
const THEMES = new Set(["classic", "tropical", "winter", "heritage", "alpine", "woodland", "urban", "countryside", "desert"]);
const leaf = '<path class="theme-leaf-fill" d="M14 49C3 34 5 13 26 5c10 16 6 34-12 44Z"/><path d="M14 49 25 12M17 36l-6-9m9-2 9-6"/>';
const palm = '<path d="M17 62Q35 37 46 8M26 48Q7 47 6 31q14 1 20 17Zm6-12Q15 34 14 20q13 2 18 16Zm7-14Q24 20 26 7q11 4 13 15Zm-10 20q2-17 24-17-4 15-24 17Zm8-15q5-15 25-12-7 12-25 12Zm8-15q4-11 17-9-4 9-17 9Z"/><path class="theme-leaf-fill" d="M26 48Q7 47 6 31q14 1 20 17Zm6-12Q15 34 14 20q13 2 18 16Zm7-14Q24 20 26 7q11 4 13 15Zm-10 20q2-17 24-17-4 15-24 17Zm8-15q5-15 25-12-7 12-25 12Z"/>';
const boat = '<path d="M11 34h54l-9 9H22Zm27-29v29M8 48q9-5 18 0t18 0 18 0 12 0"/><path d="M34 11 17 30h17Z" class="theme-leaf-fill"/><path d="m42 10 17 20H42Z" fill="var(--coral)" fill-opacity=".35" stroke="var(--coral)"/>';
const snow = '<path d="M24 4v40M7 14l34 20M7 34l34-20M18 8l6 6 6-6M18 40l6-6 6 6M8 22l8-2-2-8m20 24-2-8 8-2M8 26l8 2-2 8m20-24-2 8 8 2"/>';
const peaks = '<path class="theme-leaf-fill" d="m2 42 18-30 13 18L46 5l26 37Z"/><path d="m2 42 18-30 13 18L46 5l26 37M13 24l7 5 6-7m13-3 7 6 7-5"/>';
const rosette = '<path d="M27 7c12-14 26 0 15 12 16 1 16 21 0 22 11 12-3 26-15 12-12 14-26 0-15-12-16-1-16-21 0-22C1 7 15-7 27 7Z"/><circle cx="27" cy="30" r="9"/><path d="m27 16 14 14-14 14-14-14Z"/>';
const trees = '<path class="theme-leaf-fill" d="m5 48 16-24h-9L28 4l16 20h-9l16 24Zm29 6 12-19h-6L52 17l13 18h-7l13 19Z"/><path d="m5 48 16-24h-9L28 4l16 20h-9l16 24M28 48v14m6-8 12-19h-6L52 17l13 18h-7l13 19M52 54v8M3 62h68"/>';
const skyline = '<path class="theme-leaf-fill" d="M8 59V30h16v29m8 0V10h19v49m8 0V22h13v37Z"/><path d="M3 60h74M8 59V30h16v29m8 0V10h19v49m8 0V22h13v37M41 10V3M37 21h9m-9 10h9m-9 10h9m-24-3h3m46-6h3m-3 10h3M8 65h11m7 0h5m7 0h12m6 0h14"/>';
const cottage = '<path class="theme-leaf-fill" d="M9 38 31 20l23 18v23H9Z"/><path d="m3 38 28-23 28 23M9 34v27h45V34M25 61V44h12v17M14 43h6m23 0h6M3 65q35-8 71 0M65 56V25m0 11-8-7m8 15 8-8m-8-11-5-8m5 8 6-10"/><circle cx="60" cy="9" r="5"/>';
const dunes = '<path class="theme-leaf-fill" d="M2 47q21-27 39-8t35-1v23H2Z"/><path d="M2 47q21-27 39-8t35-1M2 59q35-24 74-3M53 44V22q0-5 4-5t4 5v23M53 33h-9V24m17 13h9V26"/><circle cx="19" cy="15" r="9"/>';
const route = '<path d="M8 50q15-32 30-14t31-21" stroke-dasharray="3 5"/><path d="m4 20 9-13 9 13m26 36q6-6 12 0t12 0M34 12v12h12V12Zm-3 0 9-7 9 7"/><circle cx="8" cy="50" r="4"/><circle cx="69" cy="15" r="4" fill="var(--coral)" stroke="var(--coral)"/>';
const forms = { tropical: palm, winter: snow, alpine: peaks, heritage: rosette, woodland: trees, urban: skyline, countryside: cottage, desert: dunes, classic: route };
const boxes = {alpine:"0 0 76 48",winter:"0 0 48 48",heritage:"-5 -5 64 70",woodland:"0 0 78 68",urban:"0 0 82 70",countryside:"0 0 80 70",desert:"0 0 80 68",classic:"0 0 80 68"};

// Independent edge illustrations, rather than a border or bitmap over the UI.
const backgroundScenes = {
  woodland: [
    '<path class="trip-atmosphere__wash" d="m20 430 100-170H68L160 100l95 160h-52l104 170Z"/><path d="m20 430 100-170H68L160 100l95 160h-52l104 170M160 430v48m52-48 77-127h-37l69-114 68 114h-36l78 127M321 430v48M20 476h430"/>',
    '<path d="M74 450Q265 202 457 34M107 408q-57-3-64-72 60 8 64 72Zm40-50q-69-11-69-77 63 15 69 77Zm45-52q-70-13-65-79 64 21 65 79Zm48-51q-61-19-51-76 57 20 51 76Zm47-48q-54-23-41-75 51 24 41 75Zm-159 174q12-68 85-75-15 64-85 75Zm48-54q19-66 89-66-21 62-89 66Zm48-51q22-62 86-57-24 55-86 57Zm48-49q27-55 86-43-29 49-86 43Z"/>'],
  urban: [
    '<path d="M70 450V280q0-20 20-20h70q20 0 20-20V80m0 115h93q20 0 20-20V45M70 365h102q22 0 22-22v-12h78" stroke-dasharray="5 9"/><circle cx="180" cy="120" r="10"/><circle cx="70" cy="365" r="10"/><circle cx="293" cy="100" r="10"/><circle cx="194" cy="331" r="10"/>',
    '<path class="trip-atmosphere__wash" d="M28 395V196h100v199m30 0V77h114v318m35 0V151h84v244m31 0V244h107v151Z"/><path d="M10 398h580M28 395V196h100v199m30 0V77h114v318m35 0V151h84v244m31 0V244h107v151M215 77V29M183 117h61m-61 42h61m-61 42h61m-61 42h61m-61 42h61m-61 42h61M51 233h53m-53 42h53m-53 42h53m225-123h37m-37 42h37m-37 42h37m74 4h58m-58 42h58M10 434h580"/>'],
  countryside: [
    '<path d="M120 480V109m0 39-34-30m34 69-43-35m43 76-46-36m46 80-46-35m46-90 34-30m-34 69 43-35m-43 76 46-36m-46 80 46-35M190 480V260m0 50-24-23m24 57-31-24m31-10 25-24m-25 58 32-25"/><path class="trip-atmosphere__wash" d="m120 111-13-29 13-28 13 28Z"/>',
    '<path d="M-15 235q155-145 315-35t360-41M-20 279q158-123 320-35t360-22M-20 324q167-103 329-31t356-16M-20 370q173-81 338-26t350-10M-20 417q182-64 347-21t342-4M100 181v-53h61v56m-72-56 42-34 42 34m-51 55v-33h19v35M453 204v-49m-30 13q-9-39 29-49 40 10 30 49-18 22-59 0Z"/><circle cx="343" cy="74" r="27"/>'],
  desert: [
    '<path d="M111 445V183q0-25 17-25t17 25v262m-34-175H71q-13 0-13-15v-72m87 133h48q13 0 13-15v-68M34 461q102-27 216 0"/><circle cx="210" cy="81" r="29"/>',
    '<path class="trip-atmosphere__wash" d="M-20 317q134-207 312-80t362-34v290H-20Z"/><path d="M-20 317q134-207 312-80t362-34M-20 354q143-154 319-54t355-32M-20 396q153-108 325-34t349-16M-20 442q173-80 339-19t335-5M61 240q43-66 96-73"/><circle cx="413" cy="72" r="38"/>'],
  alpine: [
    '<path d="M-31 144q90-99 171 9t164-8M-31 181q90-99 171 9t164-8M-31 218q90-99 171 9t164-8M-31 255q90-99 171 9t164-8M-31 292q90-99 171 9t164-8M-31 329q90-99 171 9t164-8"/>',
    '<path class="trip-atmosphere__wash" d="m4 401 151-253 113 155L383 78l227 323Z"/><path d="m4 401 151-253 113 155L383 78l227 323M104 233l51 24 37-47m143-37 48 30 43-37M-18 440q172-37 318 0t322-10"/><circle cx="191" cy="64" r="25"/>'],
  winter: [
    '<path d="M109 30v160M40 70l138 80M40 150l138-80M84 43l25 25 25-25m-50 134 25-25 25 25M44 99l33-8-8-32m73 75-8-32 32-8M44 121l33 8-8 32m73-75-8 32 32 8M64 356v68m-29-51 58 34m-58 0 58-34"/>',
    '<path d="m4 364 141-228 107 142L368 56l244 308M94 218l51 22 30-36m143-61 50 30 41-32M-20 414q151-52 311-6t359-21M-20 453q151-52 311-6t359-21"/><path d="M489 65v77m-33-58 66 39m-66 0 66-39M238 61v38m-16-29 32 19m-32 0 32-19"/>'],
  heritage: [
    '<path d="M48 461V196q0-84 84-133 84 49 84 133v265M77 461V206q0-63 55-103 55 40 55 103v255M34 461h196M48 179h168M77 219h110M77 333h110"/>',
    '<path d="M74 426V228q0-109 186-186 186 77 186 186v198M110 426V237q0-83 150-155 150 72 150 155v189M47 426h429M74 229h372M110 268h300"/><path d="M260 196c27-35 62-1 35 29 39 1 39 48 0 50 27 29-8 64-35 29-28 35-62 0-36-29-38-2-38-49 0-50-26-30 8-64 36-29Z"/>'],
  classic: [
    '<path d="M40 430q150-98 67-192T209 49" stroke-dasharray="5 11"/><circle cx="107" cy="238" r="13"/><circle cx="209" cy="49" r="13"/><path d="m42 104 35-54 35 54m-19-29 23-41 44 70M-8 412q37-18 74 0t74 0"/>',
    '<path d="M46 352Q159 58 296 224T573 78" stroke-dasharray="5 11"/><circle cx="46" cy="352" r="13"/><circle cx="296" cy="224" r="13"/><circle cx="573" cy="78" r="13"/><path d="m29 171 47-72 46 72m211 210q30-18 60 0t60 0M405 168v-53h35v53m12 0V82h40v86m11 0v-38h28v38M389 169h159"/>'],
};
function landscapeBackground(theme) {
  const scene = backgroundScenes[theme];
  if(!scene) return "";
  return `<div class="trip-atmosphere trip-atmosphere--${theme}" aria-hidden="true">${scene.map((body,i)=>`<svg class="trip-atmosphere__scene trip-atmosphere__scene--${i ? "right" : "left"}" viewBox="0 0 ${i ? 640 : 460} 480" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" focusable="false">${body}</svg>`).join("")}</div>`;
}

export function hasTripIllustrations(trip) { return THEMES.has(tripTheme(trip)); }

export function tripThemeArtwork(trip, slot = "heading") {
  const theme = tripTheme(trip);
  if(slot === "background" && theme !== "tropical") return landscapeBackground(theme);
  if (slot === "background" && theme === "tropical") {
    // Independent illustrations in the full-width page surface. The palm and
    // water can move/scale separately; there is no image framing the content.
    return `<div class="trip-atmosphere" aria-hidden="true"><svg class="trip-atmosphere__palm" viewBox="0 0 240 320" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" focusable="false"><path d="M-8 302C67 239 135 133 179 14"/><g class="trip-atmosphere__leaves"><path d="M29 266C-29 249-30 200-25 177c41 8 67 42 54 89Zm32-40C1 207-1 163 9 134c39 12 65 46 52 92Zm29-44C38 164 38 118 48 93c38 14 54 48 42 89Zm28-48C72 115 75 76 89 52c30 14 44 45 29 82Zm27-50c-37-20-30-53-17-72 26 16 34 43 17 72Zm-98 160c-5-52 41-85 104-88-5 47-46 83-104 88Zm32-51c5-51 49-75 111-71-14 45-52 74-111 71Zm30-51c10-43 52-62 104-54-17 40-50 61-104 54Zm28-51c13-37 50-49 94-38-18 32-49 48-94 38Zm27-53c10-27 35-37 68-29-12 25-38 37-68 29Z"/></g><path class="trip-atmosphere__veins" d="M27 258-16 191m71 26L17 148m68 26L57 107m56 20L96 65m47 12-10-50M54 234l83-66m-51 15 90-49m-61-1 83-35m-54-17 72-19"/></svg><svg class="trip-atmosphere__water" viewBox="0 0 900 600" fill="none" stroke="currentColor" stroke-width="1.2" focusable="false"><path class="trip-atmosphere__water-wash" d="M102 97C213-2 343 16 467 57s242 5 330 75 92 204-20 265-188-37-310-7-305 110-371-18S-9 196 102 97Z"/><path d="M-53 468C97 221 264 506 450 318S704 168 949 275M-41 443C112 198 266 483 454 294S710 145 951 250M-29 418C125 175 273 461 461 272S719 124 959 230M-16 393C136 152 277 438 468 249S725 100 964 205M-3 368C150 129 284 415 475 226S732 78 973 185M10 343C164 106 292 392 483 203S740 55 980 162M23 318C179 84 301 371 492 181S748 31 988 139M36 293C193 61 307 347 498 158S754 9 993 116"/></svg></div>`;
  }
  if (!THEMES.has(theme) || !["banner", "heading", "map", "day"].includes(slot)) return "";
  if (slot === "banner") {
    // The divider belongs to the full-width cover edge, not centred content.
    const edge = theme === "tropical"
      ? 'M0 19C180 1 300 33 480 17S780 2 960 18s300 16 480-7V40H0Z'
      : theme === "winter" ? 'M0 22q120-18 240-4t240 0 240 0 240 0 240 0 240-4V40H0Z'
      : 'M0 24 130 17l130 9 150-8 130 6 180-10 160 12 150-10 150 8 160-7v23H0Z';
    return `<svg class="trip-illustration trip-illustration--banner" viewBox="0 0 1440 40" preserveAspectRatio="none" fill="none" aria-hidden="true" focusable="false"><path d="${edge}" fill="var(--paper)"/><path d="M0 12c180-18 300 14 480-2s300-15 480 1 300 16 480-7" stroke="var(--teal-light)" stroke-width="1.5" opacity=".55"/></svg>`;
  }
  const art = theme === "tropical" ? (slot === "day" ? leaf : slot === "map" ? boat : forms[theme]) : forms[theme];
  const box = boxes[theme] || (slot === "day" ? "0 0 38 54" : slot === "map" ? "0 0 80 55" : "0 0 68 68");
  return `<svg class="trip-illustration trip-illustration--${slot}" viewBox="${box}" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${art}</svg>`;
}
