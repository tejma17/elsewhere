// Authenticated file copies stay in owner-scoped IndexedDB, never HTTP caches.
const fields = ["id", "trip_id", "uploader_id", "filename", "mime", "byte_size", "kind", "date", "place_id", "private", "status", "version", "created_at", "updated_at", "removed_from_trip"];
export const offlineDocumentMetadata = (doc) => Object.fromEntries(fields.filter(key => doc[key] !== undefined).map(key => [key, doc[key]]));
const signature = doc => JSON.stringify([doc.id, doc.version || 1, doc.updated_at || "", doc.mime, doc.byte_size, Boolean(doc.private), doc.uploader_id]);
const permitted = (doc, owner) => doc?.id && doc.status === "ready" && (!doc.private || doc.uploader_id === owner);
const tripReference = trip => trip && Object.fromEntries(["id", "start_date", "end_date", "timezone", "archived"].map(key => [key, trip[key]]));

export function createOfflineDocuments({ cache, prefix, owner, download, onReady }) {
  const loads = new Map(), preparing = new Map(), failures = new Map();
  let generation = 0;
  const key = (doc, account) => `${prefix(account)}@file:${doc.id}`;
  const current = (account, token) => owner() === account && token === generation;
  const matches = (record, doc) => record.blob instanceof Blob && record.signature === signature(doc);
  async function decorate(documents, account = owner()) {
    const result = await Promise.all(documents.filter(doc => permitted(doc, account)).map(async doc => {
      const record = await cache.get(key(doc, account));
      return { ...offlineDocumentMetadata(doc), _offlineAvailable: matches(record, doc), _offlineError: failures.get(key(doc, account)) || "" };
    }));
    return owner() === account ? result : [];
  }
  async function load(doc, trip = null) {
    const account = owner(), token = generation, recordKey = key(doc, account);
    if (!account || !permitted(doc, account)) throw new Error("This file is not available for this account.");
    const saved = await cache.get(recordKey);
    if (!current(account, token)) throw new Error("The signed-in account changed. Reopen the file.");
    if (matches(saved, doc)) {
      if (trip && JSON.stringify(saved.fileTrip) !== JSON.stringify(tripReference(trip))) {
        await cache.change(recordKey, record => current(account, token) ? { ...record, fileTrip: tripReference(trip) } : record);
      }
      if (!current(account, token)) throw new Error("The signed-in account changed. Reopen the file.");
      return saved.blob;
    }
    if (!navigator.onLine) throw new Error("This file hasn’t finished saving on this device. Reconnect and open the trip to save it for offline use.");
    const operation = `${recordKey}:${signature(doc)}`;
    if (loads.has(operation)) return loads.get(operation);
    const work = (async () => {
      const blob = await download(doc);
      if (!current(account, token)) throw new Error("The signed-in account changed. Reopen the file.");
      if (!(blob instanceof Blob)) throw new Error("This file could not be downloaded. Reconnect and try again.");
      if (blob.size <= 10 * 1024 * 1024 && (trip || saved.fileTrip)) {
        try {
          await cache.change(recordKey, record => current(account, token) ? {
            ...record, document: offlineDocumentMetadata(doc), fileTrip: tripReference(trip) || saved.fileTrip,
            signature: signature(doc), blob, savedAt: new Date().toISOString(),
          } : null);
          failures.delete(recordKey);
        } catch {
          failures.set(recordKey, "Device storage is full or unavailable. This file is available online but has not been saved offline.");
        }
      } else if (blob.size > 10 * 1024 * 1024) failures.set(recordKey, "Files over 10 MB are available online only.");
      if (!current(account, token)) throw new Error("The signed-in account changed. Reopen the file.");
      return blob;
    })();
    loads.set(operation, work);
    try { return await work; } finally { if (loads.get(operation) === work) loads.delete(operation); }
  }
  function prepare(trip, documents) {
    const account = owner(), token = generation, taskKey = `${account}:${trip.id}`;
    if (!account || !navigator.onLine || preparing.has(taskKey)) return preparing.get(taskKey) || Promise.resolve();
    const docs = documents.filter(doc => {
      if (!permitted(doc, account)) return false;
      if (doc.byte_size > 10 * 1024 * 1024) { failures.set(key(doc, account), "Files over 10 MB are available online only."); return false; }
      return true;
    });
    const work = (async () => {
      const allowed = new Map(docs.map(doc => [doc.id, doc]));
      for (const record of await cache.all(prefix(account))) {
        if (record.document?.trip_id === trip.id && (!allowed.has(record.document.id) || !matches(record, allowed.get(record.document.id))))
          await cache.change(record.key, () => null);
      }
      let index = 0, changed = false;
      await Promise.all([0, 1].map(async () => {
        while (current(account, token) && navigator.onLine && index < docs.length) {
          const doc = docs[index++], recordKey = key(doc, account);
          try {
            const before = await cache.get(recordKey);
            await load(doc, trip);
            if (!matches(before, doc) && matches(await cache.get(recordKey), doc)) changed = true;
          } catch {
            if (current(account, token)) failures.set(recordKey, "This file has not been saved offline yet. Reconnect and open the trip to retry.");
          }
        }
      }));
      if (changed && current(account, token)) onReady(trip.id);
    })();
    preparing.set(taskKey, work);
    work.catch(() => {}).finally(() => { if (preparing.get(taskKey) === work) preparing.delete(taskKey); });
    return work;
  }
  async function forgetTrip(trip) {
    generation++;
    for (const record of await cache.all(prefix(owner())))
      if (record.document?.trip_id === trip) await cache.change(record.key, () => null);
  }
  return { decorate, load, prepare, forgetTrip, ready: () => Promise.allSettled([...preparing.values()]), invalidate() { generation++; failures.clear(); } };
}
