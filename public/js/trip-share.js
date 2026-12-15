export const INVITE_IMAGE = "/assets/share-andaman.jpg";
const IMAGE_TYPES = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);

export function tripInvitation(trip, code, origin = location.origin) {
  const name = String(trip.name || "our next adventure")
    .replace(/\s+/g, " ")
    .trim();
  const link = new URL("/join", origin);
  link.searchParams.set("code", code);
  const message = `Let’s make memories! Join ${name} on elsewhere ✈️`;
  return {
    title: `${name} · elsewhere`,
    message,
    link: link.href,
    text: `${message}\n${link.href}`,
  };
}

function abortable(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted)
    return Promise.reject(new DOMException("Cancelled", "AbortError"));
  return new Promise((resolve, reject) => {
    const cancel = () => reject(new DOMException("Cancelled", "AbortError"));
    signal.addEventListener("abort", cancel, { once: true });
    Promise.resolve(promise).then(
      (value) => {
        signal.removeEventListener("abort", cancel);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener("abort", cancel);
        reject(error);
      },
    );
  });
}

export async function invitationImage(
  trip,
  { loadUpload, signal, fetchImage = fetch } = {},
) {
  const fetchBlob = async (url) => {
    const response = await fetchImage(url, {
      signal,
      credentials: "omit",
      mode: "cors",
    });
    if (!response.ok) throw new Error("Cover unavailable.");
    const blob = await response.blob();
    if (
      !IMAGE_TYPES.has(blob.type) ||
      !blob.size ||
      blob.size > 10 * 1024 * 1024
    )
      throw new Error("Cover cannot be shared as an image.");
    return blob;
  };
  let blob,
    fallback = false;
  try {
    if (trip.banner?.kind === "upload") {
      blob = await abortable(loadUpload(trip.banner.document_id), signal);
      if (
        !IMAGE_TYPES.has(blob.type) ||
        !blob.size ||
        blob.size > 10 * 1024 * 1024
      )
        throw new Error("Cover cannot be shared as an image.");
    }
  } catch (error) {
    if (signal?.aborted) throw error;
    blob = null;
  }
  // Stock covers keep their attribution inside the trip. Invitations use our
  // branded image instead, so the exported caption needs no photo credit.
  if (!blob) {
    blob = await fetchBlob(INVITE_IMAGE);
    fallback = true;
  }
  if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
  const file = new File(
    [blob],
    `elsewhere-trip.${IMAGE_TYPES.get(blob.type)}`,
    { type: blob.type },
  );
  return { file, fallback };
}

export function invitationShareData(invitation, image, nav = navigator) {
  const basic = {
    title: invitation.title,
    text: invitation.message,
    url: invitation.link,
  };
  try {
    if (!image?.file || !nav.canShare?.({ files: [image.file] })) return basic;
  } catch {
    return basic;
  }
  return {
    title: invitation.title,
    text: invitation.text,
    files: [image.file],
  };
}
