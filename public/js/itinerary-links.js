export const shareSlugPattern = /^[a-z0-9][a-z0-9-]{0,17}-[A-Za-z0-9_-]{16}$/;
export function sharedItineraryPath(share) {
  if (shareSlugPattern.test(share.slug || share.share_slug || "")) return `/s/${share.slug || share.share_slug}`;
  if (/^[a-f0-9]{64}$/.test(share.token || "")) return `/itinerary#${share.token}`;
  throw new Error("Create a read-only link first.");
}
export function sharedItineraryIdentifier({pathname,hash}) {
  const slug=pathname.match(/^\/s\/([^/]+)\/?$/)?.[1];
  if(shareSlugPattern.test(slug||""))return slug;
  const legacy=(hash||"").slice(1);
  return /^[a-f0-9]{64}$/.test(legacy)?legacy:null;
}
// Accept only this site's read-only routes, never a contributor code or an
// arbitrary URL received through the print-window handoff.
export function safeReadOnlyPath(value, origin) {
  try {
    const base = new URL(origin), url = new URL(value, base);
    if (!["https:", "http:"].includes(base.protocol) || url.origin !== base.origin || url.username || url.password || url.search) return "";
    const id = sharedItineraryIdentifier(url);
    return id ? sharedItineraryPath({ slug: id, token: id }) : "";
  } catch { return ""; }
}
