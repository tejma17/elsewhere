const MAX_PHOTO = 5 * 1024 * 1024;
const participantPhotos = new Map(), fallbackDocuments = new WeakSet();
let photoOwner = "", photoGeneration = 0;

export function installAvatarFallback(doc = document) {
  if (fallbackDocuments.has(doc)) return;
  fallbackDocuments.add(doc);
  doc.addEventListener("error", event => {
    if (!event.target.matches?.(".avatar > img")) return;
    event.target.remove();
    // Avatar failures reveal initials instead of the generic landscape fallback.
    event.stopPropagation();
  }, true);
}

export function clearParticipantPhotos() {
  photoGeneration++;
  for (const pending of participantPhotos.values()) pending.then(url => URL.revokeObjectURL(url)).catch(() => {});
  participantPhotos.clear();
  photoOwner = "";
}

export function hydrateParticipantPhotos(root, store) {
  const owner = store.user?.id || "";
  if (photoOwner !== owner) { clearParticipantPhotos(); photoOwner = owner; }
  if (!owner || !store.client?.storage) return;
  const generation = photoGeneration;
  for (const avatar of root.querySelectorAll(".avatar[data-avatar-path]")) {
    const path = avatar.dataset.avatarPath;
    if (!path || avatar.querySelector("img")) continue;
    if (!participantPhotos.has(path)) {
      const pending = store.client.storage.from("profile-photos").download(path).then(({ data, error }) => {
        if (error || !data?.type?.startsWith("image/")) throw new Error("Profile photo unavailable.");
        return URL.createObjectURL(data);
      });
      participantPhotos.set(path, pending);
      pending.catch(() => { if (participantPhotos.get(path) === pending) participantPhotos.delete(path); });
    }
    participantPhotos.get(path).then(url => {
      if (generation !== photoGeneration || store.user?.id !== owner || !avatar.isConnected || avatar.dataset.avatarPath !== path || avatar.querySelector("img")) return;
      const image = avatar.ownerDocument.createElement("img");
      image.alt = "";
      image.decoding = "async";
      image.src = url;
      avatar.append(image);
    }).catch(() => {});
  }
}

export function validateProfilePhoto(file) {
  if (!file || !["image/jpeg", "image/png", "image/webp"].includes(file.type))
    throw new Error("Choose a JPEG, PNG or WebP photo.");
  if (!file.size || file.size > MAX_PHOTO)
    throw new Error("Choose a profile photo up to 5 MB.");
}
export async function prepareProfilePhoto(file) {
  validateProfilePhoto(file);
  let image;
  try {
    image = await createImageBitmap(file);
  } catch {
    throw new Error(
      "This photo could not be opened. Try another JPEG, PNG or WebP image.",
    );
  }
  try {
    const canvas = document.createElement("canvas"),
      side = Math.min(image.width, image.height);
    canvas.width = canvas.height = Math.min(512, side);
    if (!side) throw new Error("Choose a readable photo.");
    canvas
      .getContext("2d")
      .drawImage(
        image,
        (image.width - side) / 2,
        (image.height - side) / 2,
        side,
        side,
        0,
        0,
        canvas.width,
        canvas.height,
      );
    const blob = await new Promise((resolve) =>
      canvas.toBlob(resolve, "image/webp", 0.85),
    );
    if (!blob)
      throw new Error("This photo could not be prepared. Please retry.");
    return new File(
      [blob],
      blob.type === "image/webp" ? "profile.webp" : "profile.png",
      { type: blob.type },
    );
  } finally {
    image.close();
  }
}
