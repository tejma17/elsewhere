// Member links identify a trip; access still requires membership or its code.
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const memberPath = /^\/(?:beta\/)?trips\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i;

export function tripMemberLink(trip, origin = location.origin) {
  const id = String(trip?.id || "");
  if (!uuidPattern.test(id)) throw new Error("Choose a saved trip to share.");
  const site = new URL(origin);
  if (!["http:", "https:"].includes(site.protocol) || site.username || site.password)
    throw new Error("Use this website to share a trip link.");
  const name = String(trip.name || "our next adventure").replace(/\s+/g, " ").trim();
  const link = new URL(`/trips/${id.toLowerCase()}?join=1`, site.origin).href;
  const message = `Open ${name} on elsewhere`;
  return { title: `${name} · elsewhere`, message, link, text: `${message}\n${link}` };
}

export function isMemberTripShareLink({ pathname, search } = {}, expectedTrip) {
  if (typeof pathname !== "string" || typeof search !== "string") return false;
  const id = pathname.match(memberPath)?.[1];
  if (!id || (expectedTrip != null && id.toLowerCase() !== String(expectedTrip).toLowerCase())) return false;
  const query = new URLSearchParams(search);
  return query.getAll("join").length === 1 && query.get("join") === "1";
}
