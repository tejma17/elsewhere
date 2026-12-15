import { tripTheme } from "./trip-context.js";

// Decorative only: keeps all workspace controls, positions and dimensions.
const definitions = `<defs>
  <pattern id="sketch-grain" width="29" height="31" patternUnits="userSpaceOnUse"><circle cx="2" cy="5" r=".7"/><circle cx="19" cy="24" r=".5"/></pattern>
  <pattern id="sketch-hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(30)"><path d="M0 0v8" opacity=".17"/></pattern>
  <symbol id="sketch-pine" viewBox="0 0 100 240"><path d="M50 226V29m0 28-29 25m29-9 32 27m-32-4-40 32m40-7 42 31m-42-4-47 34m47-9 47 30"/><path d="M50 8 27 57l9-2L17 95l15-5-25 49 20-8L1 185l34-7v48h29v-48l35 7-27-54 21 8-25-49 15 5-20-40 10 2Z" class="scene-wash"/><path d="m50 26 3 170m-8-71 7 2m-11 51 13-3" opacity=".5"/></symbol>
  <symbol id="sketch-fern" viewBox="0 0 100 180"><path d="M14 173Q31 85 84 9m-61 124C-3 127 1 107 1 107c22 0 30 11 22 26Zm10-28C8 99 11 80 11 80c20 0 29 11 22 25Zm12-27C24 71 30 54 30 54c18 2 25 13 15 24Zm16-26c-18-10-11-24-11-24 15 5 19 15 11 24Zm-40 90c26-1 43-19 43-19-3 24-19 34-43 19Zm12-29c26 0 42-18 42-18-3 23-20 32-42 18Zm14-28c24-1 39-16 39-16-4 20-20 30-39 16Zm15-27c20-1 32-16 32-16-2 19-17 27-32 16Z" class="scene-wash"/></symbol>
  <symbol id="sketch-palm" viewBox="0 0 260 440"><path d="M63 424c65-88 72-187 76-285l16-2c8 137-10 232-63 296Z" class="scene-wash"/><path d="m71 411 26 6m-16-24 26 5m-16-23 26 5m-17-24 25 5m-17-25 24 5m-18-25 24 5m-19-26 23 5m-20-27 23 5m-20-26 22 4m-21-27 22 4m-21-27 22 4m-22-27 21 4M147 139C93 117 36 127 1 189c62-40 97-21 146-50Zm0 0C87 75 25 72 4 102c62-10 104 18 143 37Zm0 0C116 46 64 15 27 34c60 17 88 59 120 105Zm0 0C151 63 183 25 218 30c-34 34-42 74-71 109Zm0 0c69-71 110-61 110-41-43 1-67 24-110 41Zm0 0c79-14 116 24 108 66-27-44-66-43-108-66Zm0 0c55 35 68 84 43 125 1-61-33-82-43-125Z" class="scene-wash"/><path d="M146 140 22 178m124-38L19 101m127 39L40 40m106 100 63-101m-62 101 96-39m-96 39 99 54m-99-54 38 108"/><circle cx="144" cy="147" r="8"/><circle cx="157" cy="148" r="7"/></symbol>
  <symbol id="sketch-compass" viewBox="0 0 150 150"><circle cx="75" cy="75" r="66"/><circle cx="75" cy="75" r="57" stroke-dasharray="1 6"/><path d="m75 25 12 43 38 7-38 12-12 38-7-38-43-12 43-7ZM75 25v100M25 75h100"/><path d="m75 25 12 43-12 7Z" class="scene-wash"/><circle cx="75" cy="75" r="5"/></symbol>
  <symbol id="sketch-cottage" viewBox="0 0 220 150"><path d="m10 74 70-55 69 55M30 60v78h99V60m-83 78v-40h28v40m17-42h23v21H91ZM82 20h82l45 54h-60m-20 64h62V73m-42 13h24v24h-24ZM49 54h40M55 62h29M160 39V6h17v49" class="scene-wash"/><path d="M13 141h195M35 82h89M39 90h85M81 22v61M132 112h57m-57 9h57" opacity=".5"/></symbol>
  <symbol id="sketch-snow" viewBox="0 0 100 100"><path d="M50 4v92M10 27l80 46M10 73l80-46M39 13l11 11 11-11M39 87l11-11 11 11M13 40l15-4-4-15m63 39-15 4 4 15M13 60l15 4-4 15m63-39-15-4 4-15"/></symbol>
</defs>`;

// Each motif has a fixed drawing size. Only its order and surrounding whitespace vary.
const motif = (id, height, drawing) => ({ id, height, drawing });
const motifs = {
  palm: motif("palm", 370, '<use href="#sketch-palm" x="-12" width="220" height="370"/>'),
  sail: motif("sail", 190, '<g transform="translate(92 4) scale(.9)"><path d="m0 143 139-2-22 28H23ZM65 134V4L6 126h59Zm10-111 57 104H75Z" class="scene-wash"/><path d="M6 178c12-7 23 7 35 0s23 7 35 0 23 7 35 0 23 7 35 0"/></g>'),
  shore: motif("shore", 125, '<path class="scene-wash" d="M-20 33q91-45 181-10t139-6v106H-20Z"/><path d="M-20 46q97-30 182-5t138-7M-20 67q98-23 184-1t136-4M-20 88q103-15 185 2t135-1"/>'),
  shell: motif("shell", 110, '<g transform="translate(86 15) rotate(-12 45 40)"><path class="scene-wash" d="M0 0q60-19 88 21T50 83-5 36 0 0Z"/><path d="m6 9 65 41m-56-42 9 62m11-64 6 68m13-57L7 35m62-2L17 54"/></g>'),
  compass: motif("compass", 135, '<use href="#sketch-compass" x="23" width="132" height="132"/>'),
  birds: motif("birds", 52, '<path d="m101 18 21-8 18 8m25 16 15-6 15 6m-70 12 18-7 16 7"/>'),
  pines: motif("pines", 420, '<use href="#sketch-pine" x="-32" width="150" height="360"/><use href="#sketch-pine" x="91" y="110" width="122" height="300"/>'),
  fern: motif("fern", 195, '<use href="#sketch-fern" x="65" width="105" height="190"/>'),
  trail: motif("trail", 180, '<path d="M61 8c136 34 132 90 62 119s-57 39 52 45" stroke-dasharray="3 9"/><circle cx="61" cy="8" r="4"/>'),
  hills: motif("hills", 140, '<path class="scene-wash" d="M-20 56q116-99 320-16v94H-20Z"/><path d="M-20 76q145-74 320-14M-20 99q151-55 320-9M-20 121q155-35 320-3"/>'),
  ridge: motif("ridge", 255, '<path class="scene-wash" d="m-20 208 80-137 46 68L170 4l126 211v35H-20Z"/><path d="m38 108 22-37 46 68L170 4l75 126m-89-96 14 42 20-19 23 29m-43-81-25 140m-53-24-6 53 22 36M-20 224q146-42 320-8M-20 244q147-31 320-3"/>'),
  flags: motif("flags", 75, '<path d="M-12 5q147 47 299 0"/><g class="scene-flags"><path d="m17 14 27 5-3 38-26-4Z"/><path d="m64 24 27 2-1 38-27-1Z"/><path d="m112 29 27-1 2 38-27 1Z"/><path d="m160 25 27-3 4 38-27 3Z"/><path d="m209 17 26-6 7 38-26 6Z"/></g>'),
  snow: motif("snow", 125, '<use href="#sketch-snow" x="52" width="85" height="85"/><use href="#sketch-snow" x="174" y="77" width="39" height="39"/>'),
  cabin: motif("cabin", 145, '<use href="#sketch-cottage" x="39" width="195" height="140"/>'),
  arch: motif("arch", 380, '<path class="scene-wash" d="M15 365V132a112 112 0 0 1 224 0v233ZM41 364V137a86 86 0 0 1 172 0v227Z"/><path d="M2 374h250M41 364V137a86 86 0 0 1 172 0v227M65 164h124m-124 10h124"/>'),
  lattice: motif("lattice", 210, '<path d="M61 200V60q0-43 70-55 70 12 70 55v140Zm0-120 140 97m-140-47 106 73M61 177l140-97m-140 47 106-73M83 37v163m48-195v195m48-163v163"/>'),
  border: motif("border", 70, '<path d="M-10 18h294M-10 29h294m-274 0 24 22 24-22 24 22 24-22 24 22 24-22 24 22 24-22 24 22 24-22"/>'),
  skyline: motif("skyline", 280, '<path class="scene-wash" d="M-10 270V134h45v136m13 0V9h71v261m15 0V91h63v179m15 0V165h60v105Z"/><path d="M-10 278h290M61 32h45m-45 24h45m-45 24h45m-45 24h45m-45 24h45m-45 24h45m-45 24h45m-45 24h45m-45 24h45m-45 24h45"/>'),
  transit: motif("transit", 185, '<path d="M9 32h98q32 0 32 32v71q0 32 32 32h103M75 1v184" class="scene-transit"/><circle cx="75" cy="32" r="6"/><circle cx="139" cy="100" r="6"/>'),
  bridge: motif("bridge", 130, '<path d="M-10 110h290M25 109V12m208 97V12M25 27q105 108 208 0M55 54v55m33-28v28m34-15v15m35-20v20m36-37v37M25 12l-31 86m239-86 41 86"/>'),
  fields: motif("fields", 165, '<path class="scene-wash" d="M-20 50q150-101 320-12v126H-20Z"/><path d="M-20 77q115-75 320-22M-20 108q120-59 320-22M-20 140q142-43 320-15M47 37l88 123m40-129 38 129"/>'),
  wheat: motif("wheat", 150, '<path d="M99 143 120 8m-16 96-20-23m23 2 26-22m-21 0L94 40m22 0 22-17M155 143l17-99m-14 67-18-19m22 2 22-19m-18 1-14-18"/>'),
  dunes: motif("dunes", 170, '<path class="scene-wash" d="M-20 43q87-65 169-1t151-11v138H-20Z"/><path d="M-20 73q99-48 170-1t150-12M-20 104q110-31 173 3t147-6M-20 137q110-18 176 8t144-1"/>'),
  sun: motif("sun", 110, '<circle class="scene-wash" cx="114" cy="52" r="44"/><path d="M114 0v-9m0 121v-9M62 52H51m126 0h-11M77 15l-8-8m90 90-8-8m-74 0-8 8m90-90-8 8"/>'),
  postcard: motif("postcard", 165, '<g transform="translate(31 8) rotate(-5 100 75)"><rect width="210" height="148" rx="4" class="scene-wash"/><rect x="13" y="13" width="184" height="105"/><path d="m13 104 53-53 39 32 37-50 55 66M31 133h54"/><circle cx="46" cy="37" r="10"/></g>'),
};

const themeMotifs = {
  tropical: ["palm", "sail", "shore", "shell", "compass", "birds"],
  woodland: ["pines", "fern", "hills", "trail", "cabin"],
  alpine: ["ridge", "cabin", "flags", "pines", "trail", "compass"],
  winter: ["ridge", "snow", "cabin", "pines", "trail"],
  heritage: ["arch", "lattice", "border", "postcard", "compass"],
  urban: ["skyline", "transit", "bridge", "postcard", "compass"],
  countryside: ["cabin", "fields", "wheat", "hills", "birds"],
  desert: ["dunes", "sun", "palm", "trail", "compass"],
  classic: ["postcard", "compass", "trail", "birds", "bridge"],
};

function sceneRandom(seed) {
  let state = 2166136261;
  for (const char of seed) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
  return () => {
    state += 0x6d2b79f5;
    let value = Math.imul(state ^ state >>> 15, state | 1);
    value ^= value + Math.imul(value ^ value >>> 7, value | 61);
    return ((value ^ value >>> 14) >>> 0) / 4294967296;
  };
}

function scene(theme, side, height, tripId) {
  const pool = themeMotifs[theme] || themeMotifs.classic;
  const random = sceneRandom(`${tripId}:${theme}:${side}`);
  const shuffle = values => {
    for (let index = values.length - 1; index > 0; index--) {
      const other = Math.floor(random() * (index + 1));
      [values[index], values[other]] = [values[other], values[index]];
    }
    return values;
  };
  const opening = pool[side === "left" ? 0 : 1];
  let previous = opening;
  let queue = [previous, ...shuffle(pool.filter(id => id !== previous))];
  let y = side === "left" ? 80 : 160;
  const drawing = [];
  while (y < height) {
    if (!queue.length) {
      queue = shuffle([...pool]);
      if (queue[0] === previous || queue[0] === opening) {
        const next = queue.findIndex(id => id !== previous && id !== opening);
        [queue[0], queue[next]] = [queue[next], queue[0]];
      }
    }
    const item = motifs[queue.shift()];
    const x = Math.round(random() * 16) - 8;
    drawing.push(`<g class="scene-motif" data-motif="${item.id}" transform="translate(${x} ${Math.round(y)})">${item.drawing}</g>`);
    // Keep motif sizes fixed; 25% more vertical space gives 20% lower density.
    y += Math.round((item.height + 160 + Math.round(random() * 95)) / .8);
    previous = item.id;
  }
  // No repeating SVG tile, viewport scaling or random changes during scrolling.
  return `<svg class="trip-scenery-art trip-scenery-art--${side}" width="280" height="100%" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">${definitions}<g stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${drawing.join("")}</g></svg>`
    .replaceAll('id="sketch-', `id="sketch-${side}-`)
    .replaceAll('href="#sketch-', `href="#sketch-${side}-`)
    .replaceAll('url(#sketch-', `url(#sketch-${side}-`);
}

let landscapeObserver;
let landscapeSurface;
function mountLandscape(surface, theme, tripId) {
  if (surface === landscapeSurface) return;
  landscapeObserver?.disconnect();
  landscapeSurface = surface;
  if (!surface) return;
  const layer = document.createElement("div");
  layer.className = "trip-scenery";
  layer.setAttribute("aria-hidden", "true");
  surface.prepend(layer);
  let previousHeight = 0;
  const paint = () => {
    const height = Math.ceil(surface.getBoundingClientRect().height);
    if (height === previousHeight) return;
    previousHeight = height;
    layer.innerHTML = ["left", "right"].map(side => `<div class="trip-scenery-art-rail trip-scenery-art-rail--${side}">${scene(theme, side, height, tripId)}</div>`).join("");
  };
  paint();
  landscapeObserver = new ResizeObserver(paint);
  landscapeObserver.observe(surface);
}

function dateArtwork(theme) {
  const drawings = {
    tropical: `<path class="trip-date-wash" d="M142 96c22-21 29-48 33-69h7c1 29-10 55-24 69Z"/><path d="M178 29c-32-20-55-10-66 9 29-10 43-1 66-9Zm0 0c-18-26-36-29-48-23 25 7 32 16 48 23Zm0 0c11-25 30-29 40-21-23 5-28 16-40 21Zm0 0c31-7 48 4 48 22-21-17-35-12-48-22Zm0 0c22 12 28 32 20 48-3-25-13-35-20-48ZM65 75q29-12 55 0t55 0 55 0M43 88q29-12 55 0t55 0 55 0"/>`,
    woodland: `<path class="trip-date-wash" d="m139 70 18-21h-8l16-22h-7l16-24 16 24h-7l16 22h-8l18 21h-28v25h-14V70Zm58 7 14-17h-6l13-18h-5l13-20 13 20h-5l13 18h-6l14 17h-23v18h-12V77Z"/><path d="M174 17v71m-10-37 10 7 9-8M97 90q67-14 141-1m-142-8 12-20m-7 9-8-7m12 2 9-4"/>`,
    alpine: `<path class="trip-date-wash" d="m70 94 48-60 24 29 34-54 62 85Z"/><path d="m118 34 1 22 14-8m32-22 11 20 12-9 13 11M70 93q72-17 165 0M111 12q60 17 122-1m-104 5-1 14 12 1 1-13m9 2v14h12V21m10 0 1 14 12-1-1-14m9-2 2 14 12-2-2-14"/>`,
    winter: `<path class="trip-date-wash" d="m102 95 41-57 23 30 33-54 47 81Z"/><path d="m143 38 4 20 10-5m34-27 8 16 10-5M87 9v42M69 19l36 21m-36 0 36-21M80 14l7 6 7-6m-7 30-7 6m7-6 7 6M220 4v24m-10-18 20 12m-20 0 20-12"/>`,
    heritage: `<path class="trip-date-wash" d="M143 96V43q0-29 32-37 32 8 32 37v53ZM154 96V47q0-21 21-27 21 6 21 27v49Z"/><path d="M133 94h84m-64-27 42 21m-42-5 42-21m-35-25v54m15-62v62m15-54v54M80 18h45M80 24h45m-40 0 9 9 9-9 9 9 9-9"/>`,
    urban: `<path class="trip-date-wash" d="M108 93V48h25v45m7 0V16h39v77m7 0V37h30v56m7 0V60h20v33Z"/><path d="M147 29h24m-24 10h24m-24 10h24m-24 10h24m-24 10h24m-24 10h24M91 94h155M82 16v35q0 9 9 9h13"/><circle cx="82" cy="32" r="4"/>`,
    countryside: `<path class="trip-date-wash" d="m149 54 30-23 31 23v31h-61Z"/><path d="m141 55 38-29 38 29m-53 29V63h17v21m9-20h10v10h-10ZM76 73q61-32 163 4M56 85q85-27 191 3M91 96q75-16 153 0M113 55V13m0 26-9-9m9-1 9-9m-9 1-7-7m7 33 12-9"/>`,
    desert: `<circle class="trip-date-wash" cx="195" cy="28" r="20"/><path class="trip-date-wash" d="M89 78q35-34 82-6t76-8v32H89Z"/><path d="M69 84q44-24 92-1t83-5M64 94q52-18 99-1t82-3M122 65l4-34m0 0c-13-12-26-5-29 2 13-3 22 1 29-2Zm0 0c13-14 27-10 31-3-14-1-23 4-31 3Z"/>`,
    classic: `<g transform="translate(141 12) rotate(10)"><rect width="74" height="63" rx="2"/><rect x="7" y="7" width="60" height="40"/><path d="m8 42 15-18 13 10 15-21 16 27M9 55h25"/><circle cx="20" cy="17" r="4"/></g><path d="M76 17c53 4 8 49 49 65s63-1 112 8" stroke-dasharray="2 5"/>`,
  };
  return `<svg class="trip-date-art" viewBox="0 0 250 100" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${drawings[theme] || drawings.classic}</svg>`;
}

export function mountTripScenery(root, snapshot) {
  if (!snapshot || !root.classList.contains("trip-page")) { mountLandscape(null); return; }
  const theme = tripTheme(snapshot.trip);
  mountLandscape(root.querySelector(".trip-theme-surface"), theme, snapshot.trip.id);
  for (const heading of root.querySelectorAll(".day-details")) {
    if (!heading.querySelector(".trip-date-art")) heading.insertAdjacentHTML("beforeend", dateArtwork(theme));
  }
}
