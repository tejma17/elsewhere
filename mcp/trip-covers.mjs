import { searchBanners } from "../public/js/banners.js";

const excluded = /\b(?:logo|flag|diagram|map|screenshot|coat of arms|chart|scan)\b/i;
const freeLicense = /^(?:CC BY(?:-SA)?\b|CC0\b|public domain\b)/i;
const normal = value => String(value || "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/&/g, " and ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const compoundPlaces = new Set([
  "Andaman and Nicobar Islands", "Andaman and Nicobar", "Jammu and Kashmir",
  "Dadra and Nagar Haveli", "Daman and Diu", "Bosnia and Herzegovina",
  "Trinidad and Tobago", "Antigua and Barbuda", "Saint Kitts and Nevis",
  "Saint Vincent and the Grenadines", "Turks and Caicos Islands", "Sao Tome and Principe",
].map(normal));

export function coverPlaceName(value, tripName = "") {
  const parts = String(value || "").normalize("NFKC")
    .replace(/&#(?:0*44|x0*2c);|&comma;|%2c/gi, ",")
    .split(/[,;|/→⇒>\r\n،、؛]+/)
    .flatMap(part => compoundPlaces.has(normal(part)) ? [part] : part.split(/\s*[&+]\s*|\s+(?:and|to|then|[-–—])\s+/i))
    .map(part => part.replace(/^\s*(?:[-*•]\s+|\d+[.)]\s+)/, "").replace(/\s+/g, " ").trim()).filter(Boolean);
  const title = ` ${normal(tripName)} `;
  const inTitle = parts.filter(part => title.includes(` ${normal(part)} `));
  // The AI supplies the main destination explicitly. For older callers with a
  // full route, prefer the sole destination named in the title, then the first.
  return (inTitle.length === 1 ? inTitle[0] : parts[0] || "").slice(0, 180);
}

// Enforce this at the provider boundary too, including callers that bypass
// pickTripCover and older hosts that still send a combined destination list.
export const searchTripCovers = (keyword, { fetcher } = {}) => {
  const query = coverPlaceName(keyword);
  if (query.length < 3) return Promise.resolve([]);
  return searchBanners(query, undefined, {
    timeoutMs: 6500,
    ...(fetcher ? { fetcher } : {}),
    headers: { "User-Agent": "elsewhere-trip-planner/1.3.3 (https://elsewhere.web.app; destination cover search)" },
  });
};

export async function pickTripCover(keyword, findCovers = searchTripCovers, { tripName = "" } = {}) {
  const query = coverPlaceName(keyword, tripName);
  if (query.length < 3) return { status: "unavailable", message: "No suitable cover keyword was available. The trip keeps its illustration or existing cover." };
  try {
    const rows = await findCovers(query);
    const photo = rows.find((row) => row.kind === "commons" && freeLicense.test(row.license || "") && !excluded.test(row.title || ""));
    if (photo) return { status: "selected", keyword: query, photo };
    return { status: "unavailable", keyword: query, message: "No suitable destination photo was found. The trip keeps its illustration or existing cover." };
  } catch {
    // Optional photo lookup must not fail an otherwise valid trip write, and
    // provider errors/URLs must not leak into the assistant's error message.
    return { status: "unavailable", keyword: query, message: "Photo search is unavailable right now. The trip keeps its illustration or existing cover. You can choose a photo later in Edit trip." };
  }
}
