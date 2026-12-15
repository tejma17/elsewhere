export { attachmentTarget, uploadResourceUri, documentUploadTargets } from "../public/js/document-upload-context.js";

export function documentAttachments(snapshot, documentId) {
  const doc = snapshot.documents.find(x => x.id === documentId);
  const links = (snapshot.document_links || []).filter(x => x.document_id === documentId);
  if (doc?.place_id) links.push({ place_id: doc.place_id });
  const result = new Map();
  for (const link of links) {
    const place = snapshot.places.find(x => x.id === link.place_id && !x.deleted);
    const transport = snapshot.transports.find(x => x.id === link.transport_id && !x.deleted);
    if (place) result.set(`place:${place.id}`, { kind: place.category === "stays" ? "stay" : "place", target_id: place.id, title: place.title });
    if (transport) result.set(`transport:${transport.id}`, { kind: "transport", target_id: transport.id, title: transport.service || `${transport.mode} journey` });
  }
  return [...result.values()];
}
