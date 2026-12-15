export const uploadResourceUri = "ui://elsewhere/document-upload-v1.html";

export const documentTargetKind = kind => ({ bookings: "stay", tickets: "transport", other: "place", ids: "" })[kind] || "";

export function documentUploadTargets(snapshot) {
  if (!snapshot) return [];
  return [
    ...(snapshot.places || []).filter(p => !p.deleted && p.category !== "transport").map(p => ({
      kind: p.category === "stays" ? "stay" : "place", id: p.id, title: p.title,
      date: (snapshot.entries || []).filter(entry => !entry.deleted && entry.place_id === p.id && entry.date)
        .map(entry => entry.date).sort()[0] || snapshot.trip.start_date,
    })),
    ...(snapshot.transports || []).filter(t => !t.deleted).map(t => ({
      kind: "transport", id: t.id, title: t.service || `${t.mode} journey`,
      date: t.departure_date || snapshot.trip.start_date,
    })),
  ];
}

export function attachmentTarget(snapshot, kind, id) {
  if (!kind && !id) return null;
  let target;
  if (kind === "transport") target = snapshot.transports.find(x => x.id === id && !x.deleted);
  else {
    target = snapshot.places.find(x => x.id === id && !x.deleted);
    if (!target && kind === "stay") {
      const visit = snapshot.entries.find(x => x.id === id && !x.deleted);
      target = snapshot.places.find(x => x.id === visit?.place_id && !x.deleted);
    }
  }
  if (!target || !["place", "stay", "transport"].includes(kind) || kind === "stay" && target.category !== "stays")
    throw new Error("Choose an existing place, stay or journey from this trip.");
  return { kind: kind === "transport" ? "transport" : "place", display_kind: kind === "transport" ? "transport" : target.category === "stays" ? "stay" : "place", id: target.id, title: target.title || target.service || `${target.mode} journey`, attachment_version: target.attachment_version || 0 };
}

