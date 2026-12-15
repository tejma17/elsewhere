const resultsCache = new Map();
const commonsImage = (url = "") =>
  /^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(url);
const text = (html = "") => {
  const stripped = String(html).replace(/<[^>]*>/g, " ");
  if (typeof document !== "undefined") {
    const node = document.createElement("textarea");
    node.innerHTML = stripped;
    return node.value.replace(/\s+/g, " ").trim();
  }
  // MCP runs without a browser DOM. Keep provider attribution as plain text;
  // unknown named entities remain literal and the file's source link is kept.
  const named = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " ", copy: "©", ndash: "–", mdash: "—" };
  return stripped.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, name) => {
    if (name[0] !== "#") return Object.hasOwn(named, name.toLowerCase()) ? named[name.toLowerCase()] : entity;
    const code = Number.parseInt(name.slice(/^#x/i.test(name) ? 2 : 1), /^#x/i.test(name) ? 16 : 10);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : "�";
  }).replace(/\s+/g, " ").trim();
};
export async function searchBanners(keyword, signal, options = {}) {
  const query = keyword.replace(/\s+/g, " ").trim().slice(0, 180);
  if (query.length < 3)
    throw new Error(
      "Enter a destination or image keyword of at least three characters.",
    );
  const key = query.toLowerCase(), cached = resultsCache.get(key);
  if (cached && Date.now() - cached.at < 60 * 60 * 1000) return cached.rows;
  resultsCache.delete(key);
  const url = new URL("https://commons.wikimedia.org/w/api.php");
  url.search = new URLSearchParams({
    action: "query",
    generator: "search",
    gsrsearch: `${query} filetype:bitmap`,
    gsrnamespace: "6",
    gsrlimit: "10",
    prop: "imageinfo",
    iiprop: "url|mime|size|extmetadata",
    iiextmetadatafilter: "Artist|Credit|LicenseShortName|LicenseUrl",
    iiurlwidth: "1280",
    format: "json",
    origin: "*",
    uselang: "en",
  });
  const data = await fetchResults(url, signal, options);
  const rows = Object.values(data.query?.pages || {})
    .sort((a, b) => (a.index || 0) - (b.index || 0))
    .flatMap((page) => {
      const info = page.imageinfo?.[0],
        meta = info?.extmetadata || {};
      if (
        !info ||
        !["image/jpeg", "image/png", "image/webp"].includes(info.mime) ||
        info.width < 600 ||
        info.width < info.height
      )
        return [];
      const url = info.thumburl || info.url;
      if (!commonsImage(url) || !/^https:\/\/commons\.wikimedia\.org\//.test(info.descriptionurl || "")) return [];
      const artist = text(
        meta.Artist?.value ||
          meta.Credit?.value ||
          "Wikimedia Commons contributor",
      ).slice(0, 500);
      const license = text(meta.LicenseShortName?.value || "").slice(0, 120);
      if (
        !license ||
        (!meta.LicenseUrl?.value && !/public domain|cc0/i.test(license))
      )
        return [];
      return [
        {
          kind: "commons",
          url,
          source: info.descriptionurl,
          title: page.title.replace(/^File:/, ""),
          artist,
          license,
          license_url:
            /^https:\/\/(creativecommons\.org|commons\.wikimedia\.org)\//.test(
              meta.LicenseUrl?.value || "",
            )
              ? meta.LicenseUrl.value
              : info.descriptionurl,
        },
      ];
    })
    .slice(0, 6);
  if (rows.length) {
    resultsCache.set(key, { rows, at: Date.now() });
    if (resultsCache.size > 40) resultsCache.delete(resultsCache.keys().next().value);
  }
  return rows;
}
async function fetchResults(url, signal, { fetcher = fetch, headers, timeoutMs = 15000 } = {}) {
  const controller = new AbortController();
  let timedOut = false;
  const cancel = () => controller.abort();
  if (signal?.aborted) throw new DOMException("Search cancelled", "AbortError");
  signal?.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    const response = await fetcher(url, {
      signal: controller.signal,
      credentials: "omit",
      redirect: "error",
      ...(headers ? { headers } : {}),
    });
    if (!response.ok)
      throw new Error(
        response.status === 429
          ? "Photo search is busy. Wait a moment and try again."
          : "Photo search is unavailable. Try again or upload your own image.",
      );
    const data = await response.json();
    if (data.error)
      throw new Error(
        "Wikimedia could not complete this search. Try again or use another keyword.",
      );
    return data;
  } catch (error) {
    if (timedOut)
      throw new Error(
        "Photo search took too long. Check your connection and try again.",
      );
    if (signal?.aborted)
      throw new DOMException("Search cancelled", "AbortError");
    if (error instanceof TypeError)
      throw new Error(
        "Could not reach photo search. Check your connection and try again.",
      );
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}
export function bannerSource(trip) {
  if (trip.banner?.kind === "commons" && commonsImage(trip.banner.url))
    return trip.banner.url;
  return "/assets/landscape.svg";
}
export function bannerCredit(trip) {
  const banner = trip.banner;
  return banner?.kind === "commons" &&
    /^https:\/\/commons\.wikimedia\.org\//.test(banner.source || "")
    ? banner
    : null;
}
