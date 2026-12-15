import { searchPlaces } from "./maps.js";

export const MAX_PLAN_SEARCHES = 20;
const normalized = (text) =>
  String(text || "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

const contextKey = (text) =>
  normalized(text)
    .replace(/\b(?:united states of america|united states|usa|u s a)\b/g, "us")
    .replace(/\b(?:united kingdom|great britain|uk|u k)\b/g, "gb")
    .replace(/\b(?:india|bharat)\b/g, "in");
const nameKey = (text) =>
  normalized(text).replace(/^(?:the|shri|shree|sri)\s+/, "");
export function confidentPlanMatch(title, hint, results) {
  const context = [...new Set(hint.split(",").map(contextKey).filter(Boolean))];
  if (!context.length) return null;
  const matches = results.filter((row) => {
    const countries = (row.countries || row.locality?.slice(-1) || []).map(
      contextKey,
    );
    const labels = (row.locality || []).map(contextKey);
    const areas = (row.areas || row.locality || [])
      .map(contextKey)
      .filter((part) => !countries.includes(part));
    // Older cached results lack separate area fields; country-only labels must
    // still never be enough to pin a venue.
    const specific = areas;
    const combined = specific.flatMap((part) =>
      countries.map((country) => `${part} ${country}`),
    );
    const localityMatch = context.every(
      (part) =>
        labels.includes(part) ||
        areas.includes(part) ||
        countries.includes(part) ||
        combined.includes(part),
    );
    const specificMatch = context.some(
      (part) => specific.includes(part) || combined.includes(part),
    );
    return (
      Number.isFinite(row.lat) &&
      Number.isFinite(row.lng) &&
      [row.title, ...(row.aliases || [])].some(
        (name) => nameKey(name) === nameKey(title),
      ) &&
      (row.confidence == null || row.confidence >= 0.5) &&
      localityMatch &&
      specificMatch
    );
  });
  if (
    !matches.length ||
    matches.some(
      (row) =>
        Math.abs(row.lat - matches[0].lat) > 0.00005 ||
        Math.abs(row.lng - matches[0].lng) > 0.00005,
    )
  )
    return null;
  return matches[0];
}

export function createPlanLocator({
  search = searchPlaces,
  reserve,
  destination = "",
} = {}) {
  const cache = new Map();
  let requests = 0,
    stopped = false;
  return {
    get requests() {
      return requests;
    },
    async find(row, signal) {
      signal?.throwIfAborted();
      const title = row.title.trim(),
        hint = (row.location_hint || destination || "").trim();
      if (row.lat != null && row.lng != null)
        return { message: "Saved pin", candidates: [] };
      if (
        !hint ||
        title.length < 3 ||
        row.category === "transport" ||
        /location not specified/i.test(row.notes || "")
      )
        return {
          message: "Name only · add a town or region to find its pin",
          candidates: [],
        };
      const key = `${normalized(title)}|${normalized(hint)}`;
      if (cache.has(key)) return cache.get(key);
      if (stopped || requests >= MAX_PLAN_SEARCHES)
        return {
          message: "Name only · search allowance preserved",
          candidates: [],
        };
      requests++;
      const controller = new AbortController();
      const cancel = () => controller.abort();
      signal?.addEventListener("abort", cancel, { once: true });
      const timer = setTimeout(cancel, 12000);
      try {
        // One query per distinct name/context, three candidates, no fuzzy retry
        // loops, reverse geocoding, place-detail calls or AI/API tokens.
        const candidates = await search(
          `${title}, ${hint}`,
          controller.signal,
          reserve,
          {
            limit: 3,
          },
        );
        signal?.throwIfAborted();
        const match = confidentPlanMatch(title, hint, candidates);
        const result = {
          candidates,
          match,
          message: match
            ? "Matched name and area · pin ready"
            : candidates.length
              ? "Choose a match, or keep name only"
              : "Name only · no confident match",
        };
        cache.set(key, result);
        return result;
      } catch (error) {
        if (signal?.aborted)
          throw new DOMException("Search cancelled", "AbortError");
        stopped = true; // Provider/quota failures must not create a retry storm.
        const result = {
          candidates: [],
          message: "Search unavailable · keeping name only",
        };
        cache.set(key, result);
        return result;
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", cancel);
      }
    },
  };
}
