import { requireTripAdmin } from "./trip-permissions.js";
import { config } from "../config.js";
import { friendlyMessage, isNetworkError } from "./errors.js";
import { uid, splitExpense, tripStatus } from "./domain.js";
import { createOfflineDocuments, offlineDocumentMetadata } from "./offline-documents.js";

const namespace = config.supabaseUrl || "sample";
const ownerKey = `elsewhere-finance-owner:${namespace}`;
export const offlineOwner = () => {
  try {
    return JSON.parse(localStorage.getItem(ownerKey));
  } catch {
    return null;
  }
};
export function rememberOwner(user) {
  if (user)
    localStorage.setItem(
      ownerKey,
      JSON.stringify({ id: user.id, name: user.name }),
    );
  else localStorage.removeItem(ownerKey);
}
const networkError = (error) => !navigator.onLine || isNetworkError(error);
const financialCopy = (s) => ({
  trip: {
    id: s.trip.id,
    name: s.trip.name,
    destinations: s.trip.destinations,
    start_date: s.trip.start_date,
    end_date: s.trip.end_date,
    currency: s.trip.currency,
    display_currency: s.trip.display_currency,
    inr_rate: s.trip.inr_rate,
    display_inr_rate: s.trip.display_inr_rate,
    timezone: s.trip.timezone,
    archived: s.trip.archived,
    version: s.trip.version,
    created_at: s.trip.created_at,
    updated_at: s.trip.updated_at,
    finance_epoch: s.trip.finance_epoch || 0,
    expense_provider: s.trip.expense_provider || "elsewhere",
    sharepenny_group_id: s.trip.sharepenny_group_id || null,
    sharepenny_linked_by: s.trip.sharepenny_linked_by || null,
    tags: s.trip.tags || [],
    banner: {},
    maps_enabled: false,
  },
  participants: s.participants,
  expenses: s.expenses,
  settlements: s.settlements,
  history: s.history || [],
});
function project(record, owner) {
  const s = structuredClone(record.snapshot);
  for (const op of record.operations) {
    if ((op.data.finance_epoch || 0) !== (s.trip.finance_epoch || 0)) continue;
    if (op.data.base_currency && op.data.base_currency !== s.trip.currency)
      continue;
    const key = op.action.includes("settlement") ? "settlements" : "expenses";
    const before = s[key].find((row) => row.id === op.entity);
    const after = op.action.startsWith("delete_")
      ? before && {
          ...before,
          deleted: op.data.deleted,
          version: before.version + 1,
        }
      : {
          ...before,
          ...op.data,
          id: op.entity,
          trip_id: s.trip.id,
          version: (before?.version || 0) + 1,
          deleted: before?.deleted || false,
        };
    if (!after) continue;
    after._pending = op.id;
    if (key === "expenses")
      after.splits = splitExpense(
        after.base_minor,
        after.method,
        after.split_input,
        s.trip.currency,
      );
    if (before) s[key][s[key].indexOf(before)] = after;
    else s[key].unshift(after);
    s.history.unshift({
      id: op.id,
      actor_id: owner,
      entity: key,
      entity_id: op.entity,
      before_data: before || null,
      after_data: after,
      created_at: op.created_at,
      pending: true,
    });
  }
  s._pending = record.operations;
  return s;
}
class FinanceCache {
  memory = new Map();
  constructor(demo) {
    this.demo = demo;
  }
  async db() {
    if (this.connection) return this.connection;
    this.connection = await new Promise((resolve, reject) => {
      const request = indexedDB.open("elsewhere-finance", 1);
      request.onupgradeneeded = () =>
        request.result.createObjectStore("trips", { keyPath: "key" });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () =>
        reject(
          new Error(
            "Device storage is unavailable. Allow site storage before saving an offline expense.",
          ),
        );
    });
    return this.connection;
  }
  async change(key, update) {
    if (this.demo) {
      const next = update(
        structuredClone(
          this.memory.get(key) || { key, snapshot: null, operations: [] },
        ),
      );
      if (next) this.memory.set(key, next);
      else this.memory.delete(key);
      return structuredClone(next);
    }
    const db = await this.db();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("trips", "readwrite"),
        table = tx.objectStore("trips");
      let next;
      const request = table.get(key);
      request.onsuccess = () => {
        try {
          next = update(
            request.result || { key, snapshot: null, operations: [] },
          );
          if (next) table.put(next);
          else table.delete(key);
        } catch (error) {
          tx.abort();
          reject(error);
        }
      };
      tx.oncomplete = () => resolve(next);
      tx.onerror = () =>
        reject(
          new Error(
            "Device storage is full or unavailable. The change was not saved; keep this form open and retry.",
          ),
        );
      tx.onabort = () =>
        reject(new Error("The local save was interrupted. Please retry."));
    });
  }
  async all(prefix) {
    if (this.demo)
      return [...this.memory.values()]
        .filter((r) => r.key.startsWith(prefix))
        .map((r) => structuredClone(r));
    const db = await this.db();
    return new Promise((resolve, reject) => {
      const request = db.transaction("trips").objectStore("trips").getAll();
      request.onsuccess = () =>
        resolve(request.result.filter((r) => r.key.startsWith(prefix)));
      request.onerror = () => reject(request.error);
    });
  }
  async get(key) {
    const empty = { key, snapshot: null, operations: [] };
    if (this.demo) return structuredClone(this.memory.get(key) || empty);
    const db = await this.db();
    return new Promise((resolve, reject) => {
      const request = db.transaction("trips").objectStore("trips").get(key);
      request.onsuccess = () => resolve(request.result || empty);
      request.onerror = () => reject(request.error);
    });
  }
}
export function withOfflineFinance(store) {
  const original = Object.fromEntries(
    [
      "snapshot",
      "download",
      "listTrips",
      "pendingRequests",
      "saveExpense",
      "saveSettlement",
      "setDeleted",
      "signOut",
      "leaveTrip",
      "deleteTrip",
      "financeHistory",
      "resetTrip",
    ].map((key) => [key, store[key]?.bind(store)]),
  );
  const cache = new FinanceCache(store.demo);
  const onlineSnapshots = new Map();
  const available = (trip) => trip && ["ongoing", "upcoming"].includes(tripStatus(trip));
  const prefix = (owner = store.user?.id) => `${namespace}|${owner}|`;
  const key = (trip) => prefix() + trip;
  const read = (trip) => cache.get(key(trip));
  const notify = (trip) =>
    window.dispatchEvent(new CustomEvent("finance-sync", { detail: { trip } }));
  const all = () => cache.all(prefix());
  const homeKey = () => key("@home");
  const planKey = (trip) => key(`@itinerary:${trip}`);
  const files = createOfflineDocuments({ cache, prefix, owner: () => store.user?.id, download: doc => original.download(doc), onReady: notify });
  store.download = doc => files.load(doc);
  store.offlineFilesReady = () => files.ready();
  store.offlineDocuments = async () => {
    await prune();
    const documents = (await all()).filter(record => record.plan && available(record.plan.trip)).flatMap(record => record.plan.documents || []);
    return files.decorate([...new Map(documents.map(doc => [doc.id, doc])).values()]);
  };
  async function prune() {
    for (const record of await all()) {
      if (
        record.snapshot &&
        !available(record.snapshot.trip) &&
        !record.operations.length
      )
        await cache.change(record.key, (current) =>
          current.operations.length ? current : null,
        );
      if (record.plan && !available(record.plan.trip))
        await cache.change(record.key, () => null);
      if (record.document && record.fileTrip && !available(record.fileTrip))
        await cache.change(record.key, () => null);
    }
  }
  let syncing;
  async function send(trip, op) {
    if (!store.demo && op.action === "save_expense")
      await store.requireExpenseCategories?.();
    if (!store.demo)
      return store.rpc("apply_finance_operation", {
        p_trip: trip,
        p_operation: op.id,
        p_action: op.action,
        p_data: { ...op.data, queue_owner: op.owner },
        p_id: op.entity,
        p_version: op.version,
      });
    const s = await original.snapshot(trip);
    if ((op.data.finance_epoch || 0) !== (s.trip.finance_epoch || 0)) throw new Error("This trip’s expenses were reset. Discard this old draft and add it again after reviewing the new ledger.");
    const list = op.action.includes("settlement") ? s.settlements : s.expenses;
    const old = list.find((r) => r.id === op.entity);
    if (op.action === "save_expense")
      return original.saveExpense(
        trip,
        { ...op.data, client_id: op.entity },
        op.version == null ? null : { ...old, version: op.version },
      );
    if (op.action === "save_settlement")
      return original.saveSettlement(trip, {
        ...op.data,
        client_id: op.entity,
      });
    return original.setDeleted(
      trip,
      op.action.includes("settlement") ? "settlements" : "expenses",
      { ...old, version: op.version },
      op.data.deleted,
    );
  }
  async function flush() {
    if (!store.user || !navigator.onLine) return;
    if (syncing) return syncing;
    const owner = store.user.id;
    const work = async () => {
      for (const item of await all()) {
        if (!item.snapshot) continue;
        const trip = item.key.split("|").at(-1);
        while (store.user?.id === owner && navigator.onLine) {
          const current = await read(trip),
            op = current.operations[0];
          if (!op || op.error) break;
          try {
            await send(trip, op);
            const snapshot = financialCopy(await original.snapshot(trip));
            if (store.user?.id !== owner) return;
            await cache.change(item.key, (r) => ({
              ...r,
              snapshot,
              operations: r.operations.filter((x) => x.id !== op.id),
            }));
            notify(trip);
          } catch (error) {
            if (networkError(error)) return;
            if (store.user?.id !== owner) return;
            await cache.change(item.key, (r) => ({
              ...r,
              operations: r.operations.map((x) =>
                x.id === op.id ? { ...x, error: friendlyMessage(error) } : x,
              ),
            }));
            notify(trip);
            break;
          }
        }
      }
      await prune();
    };
    syncing = (
      navigator.locks
        ? navigator.locks.request(
            `elsewhere-finance:${namespace}:${owner}`,
            work,
          )
        : work()
    ).finally(() => {
      syncing = null;
    });
    return syncing;
  }
  async function enqueue(trip, action, data, old) {
    const owner = store.user?.id;
    if (!owner) throw new Error("Sign in before adding expenses.");
    const currentPlan=onlineSnapshots.get(key(trip)) || (await read(trip)).snapshot;
    if(currentPlan?.trip.expense_provider === "sharepenny") throw new Error("This trip uses SharePenny. Open its Expenses tab while connected.");
    if(action.startsWith("delete_"))requireTripAdmin(await store.snapshot(trip),store.user);
    const op = {
      owner,
      id: uid(),
      entity: old?.id || uid(),
      version: old?.version ?? null,
      action,
      data: structuredClone(data),
      created_at: new Date().toISOString(),
    };
    await cache.change(key(trip), (r) => {
      if (store.user?.id !== owner)
        throw new Error("The signed-in account changed. Reopen the trip.");
      if (!r.snapshot)
        r.snapshot = navigator.onLine ? onlineSnapshots.get(key(trip)) : null;
      if (!r.snapshot)
        throw new Error(
          "Open this upcoming or ongoing trip online before recording expenses offline.",
        );
      if (!navigator.onLine && !available(r.snapshot.trip))
        throw new Error("Only saved upcoming and ongoing trip expenses are available offline.");
      op.data.finance_epoch ??= r.snapshot.trip.finance_epoch || 0;
      if (op.data.finance_epoch !== (r.snapshot.trip.finance_epoch || 0))
        throw new Error("This trip’s expenses were reset. Reopen the form after reviewing the new ledger.");
      return { ...r, operations: [...r.operations, op] };
    });
    notify(trip);
    if (navigator.onLine) await flush();
    return op.entity;
  }
  store.snapshot = async (trip, { cacheItinerary = true } = {}) => {
    if (syncing) await syncing;
    await prune();
    const owner = store.user?.id, recordKey = key(trip), itineraryKey = planKey(trip);
    let live;
    if (navigator.onLine) {
      try { live = await original.snapshot(trip); }
      catch (error) {
        if (store.user?.id !== owner) throw new Error("The signed-in account changed. Reopen the trip.");
        if (!networkError(error)) {
          onlineSnapshots.delete(recordKey);
          await cache.change(itineraryKey, () => null);
          await cache.change(recordKey, record => record.operations.length ? { ...record, offlineDisabled: true } : null);
          await files.forgetTrip(trip);
          throw error;
        }
      }
    }
    if (store.user?.id !== owner) throw new Error("The signed-in account changed. Reopen the trip.");
    if (live) {
      const financial = financialCopy(live);
      onlineSnapshots.set(recordKey, financial);
      try {
        await cache.change(recordKey, record => store.user?.id !== owner ? record : available(live.trip) || record.operations.length
          ? { ...record, snapshot: financial, offlineDisabled: false } : null);
        if (store.user?.id !== owner) throw new Error("The signed-in account changed. Reopen the trip.");
        if (available(live.trip)) {
          await cache.change(itineraryKey, record => store.user?.id !== owner ? record : ({ ...record, plan: {
            trip: financial.trip, places: live.places, entries: live.entries,
            transports: live.transports || [], days: live.days, checklist: live.checklist || [],
            documents: (live.documents || []).filter(doc => !doc.private || doc.uploader_id === owner).map(offlineDocumentMetadata),
            document_links: live.document_links || [], savedAt: new Date().toISOString(),
          } }));
          files.prepare(live.trip, live.documents || []).catch(() => {});
        } else {
          await cache.change(itineraryKey, () => null);
          await files.forgetTrip(trip);
        }
        store.offlineCacheError = "";
      } catch { store.offlineCacheError = "This trip could not be saved offline. Free some device storage and reopen it while connected."; }
    }
    let record;
    try { record = await cache.get(recordKey); }
    catch (error) { if (!live) throw error; record = { snapshot: financialCopy(live), operations: [] }; }
    if (store.user?.id !== owner) throw new Error("The signed-in account changed. Reopen the trip.");
    if (live && !record.snapshot) record.snapshot = financialCopy(live);
    if (!record.snapshot || (!live && (record.offlineDisabled || !available(record.snapshot.trip))))
      throw new Error("This trip is not saved on this device yet. Open an upcoming or ongoing trip once while connected, then use its saved plan offline.");
    const finance = project(record, owner);
    if (live) {
      let documents = live.documents || [];
      try {
        const saved = new Map((await files.decorate(documents, owner)).map(doc => [doc.id, doc]));
        documents = documents.map(doc => ({ ...doc, _offlineAvailable: saved.get(doc.id)?._offlineAvailable || false, _offlineError: saved.get(doc.id)?._offlineError || "" }));
      } catch {}
      if (store.user?.id !== owner) throw new Error("The signed-in account changed. Reopen the trip.");
      return { ...live, documents, expenses: finance.expenses, settlements: finance.settlements, history: finance.history, _pending: finance._pending, _offlineCacheError: store.offlineCacheError };
    }
    const saved = (await cache.get(itineraryKey)).plan || (await cache.get(key("@itinerary"))).plan;
    const plan = saved?.trip?.id === trip && available(saved.trip) ? saved : null;
    return { ...finance, places: plan?.places || [], entries: plan?.entries || [],
      transports: plan?.transports || [], days: plan?.days || [], checklist: plan?.checklist || [],
      documents: await files.decorate(plan?.documents || [], owner), document_links: plan?.document_links || [],
      requests: [], guests: [], invite: { code: "", enabled: false }, _offline: true,
      _offlineItinerary: Boolean(plan), _savedAt: plan?.savedAt,
    };
  };
  store.listTrips = async (options = {}) => {
    const owner = store.user?.id;
    let trips;
    if (navigator.onLine) {
      try {
        trips = await original.listTrips(options);
        if (store.user?.id !== owner)
          throw new Error("The signed-in account changed. Reopen home.");
        await cache.change(homeKey(), (r) => ({
          ...r,
          trips: trips.filter(available).map((trip) => {
            const previous = r.trips?.find(row => row.id === trip.id);
            const knownTotal = previous && !previous._totalsLoading;
            return {
              ...financialCopy({ trip }).trip,
              total_minor: trip._totalsLoading ? previous?.total_minor || "0" : trip.total_minor || "0",
              ...(trip._totalsLoading && !knownTotal ? { _totalsLoading: true } : {}),
            };
          }),
        }));
        if (store.user?.id !== owner) throw new Error("The signed-in account changed. Reopen home.");
        const current = new Map(trips.map((trip) => [trip.id, trip]));
        for (const record of await all()) {
          if (store.user?.id !== owner) throw new Error("The signed-in account changed. Reopen home.");
          const trip = record.snapshot?.trip || record.plan?.trip;
          if (!trip || available(current.get(trip.id))) continue;
          await cache.change(record.key, (r) =>
            r.operations.length ? { ...r, offlineDisabled: true } : null,
          );
          await files.forgetTrip(trip.id);
        }
      } catch (error) {
        if (!networkError(error)) throw error;
      }
    }
    await prune();
    const records = await all();
    store.offlineHome = !trips;
    if (!trips) {
      const cards = [
        ...((await cache.get(homeKey())).trips || []),
        ...records.filter((r) => r.snapshot).map((r) => r.snapshot.trip),
      ];
      trips = [
        ...new Map(
          cards.filter(available).map((trip) => [trip.id, trip]),
        ).values(),
      ];
    }
    return trips.map((trip) => {
      const record = records.find((r) => r.snapshot?.trip.id === trip.id);
      const snapshot = record?.snapshot && project(record, store.user.id);
      return snapshot && (record.operations.length || !navigator.onLine)
        ? {
            ...trip,
            total_minor: snapshot.expenses
              .filter((r) => !r.deleted)
              .reduce((n, r) => n + BigInt(r.base_minor), 0n)
              .toString(),
            _pending: record.operations.length,
            updated_at: record.operations.reduce((latest, op) => Date.parse(op.created_at) > (Date.parse(latest) || 0) ? op.created_at : latest, trip.updated_at || trip.created_at || ""),
          }
        : trip;
    });
  };
  store.pendingRequests = async () => {
    if (!navigator.onLine) return [];
    try {
      return await original.pendingRequests();
    } catch (error) {
      if (networkError(error)) return [];
      throw error;
    }
  };
  store.financeHistory = async (trip, entity = null) => {
    if (navigator.onLine && original.financeHistory) {
      try {
        return await original.financeHistory(trip, entity);
      } catch (error) {
        if (!networkError(error)) throw error;
      }
    }
    const record = await read(trip);
    if (!record.snapshot || !available(record.snapshot.trip))
      throw new Error("Connect to load this trip’s history.");
    return project(record, store.user.id).history.filter(
      (row) => !entity || row.entity_id === entity,
    );
  };
  store.saveExpense = (trip, data, old) =>
    enqueue(trip, "save_expense", data, old);
  store.saveSettlement = (trip, data) => enqueue(trip, "save_settlement", data);
  store.setDeleted = (trip, kind, record, deleted) =>
    ["expenses", "settlements"].includes(kind)
      ? enqueue(
          trip,
          kind === "expenses" ? "delete_expense" : "delete_settlement",
          { deleted },
          record,
        )
      : original.setDeleted(trip, kind, record, deleted);
  store.resetTrip = async (trip, scope, token) => {
    if (!navigator.onLine) throw new Error("Reconnect before resetting a trip.");
    if (syncing) await syncing;
    if (scope === "all" && (await read(trip)).operations.length) throw new Error("Sync or discard this trip’s local expense changes before clearing all its content.");
    await original.resetTrip(trip, scope, token);
    onlineSnapshots.delete(key(trip));
    if (scope === "all") await cache.change(key(trip), () => null);
    await cache.change(planKey(trip), () => null);
    if (scope === "all") await files.forgetTrip(trip);
    await cache.change(homeKey(), (r) => ({ ...r, trips: (r.trips || []).map((row) => row.id === trip && scope === "all" ? { ...row, total_minor: "0" } : row) }));
  };
  store.signOut = async () => {
    if ((await all()).some((r) => r.operations.length))
      throw new Error(
        "You have unsynced expenses. Sync them or discard the local changes before signing out.",
      );
    const records = await all();
    files.invalidate();
    await original.signOut();
    onlineSnapshots.clear();
    rememberOwner(null);
    for (const r of records) await cache.change(r.key, () => null);
  };
  store.leaveTrip = async (trip) => {
    if ((await read(trip)).operations.length)
      throw new Error(
        "Sync or discard this trip’s local expense changes before leaving.",
      );
    await original.leaveTrip(trip);
    await cache.change(key(trip), () => null);
    onlineSnapshots.delete(key(trip));
    await cache.change(planKey(trip), () => null);
    await files.forgetTrip(trip);
    await cache.change(homeKey(), (r) => ({
      ...r,
      trips: (r.trips || []).filter((row) => row.id !== trip),
    }));
  };
  store.deleteTrip = async (trip, version, contentVersion) => {
    if (!navigator.onLine) throw new Error("Reconnect before deleting a trip.");
    if (syncing) await syncing;
    if ((await read(trip)).operations.length)
      throw new Error("Sync or discard this trip’s local expense changes before deleting it.");
    await original.deleteTrip(trip, version, contentVersion);
    await cache.change(key(trip), () => null);
    onlineSnapshots.delete(key(trip));
    await cache.change(planKey(trip), () => null);
    await files.forgetTrip(trip);
    await cache.change(homeKey(), (r) => ({
      ...r,
      trips: (r.trips || []).filter((row) => row.id !== trip),
    }));
  };
  store.finance = {
    flush,
    async pending() {
      return (await all()).flatMap((r) =>
        r.operations.map((op) => ({ ...op, trip: r.snapshot?.trip })),
      );
    },
    async inspect(trip, id) {
      const record = await read(trip),
        op = record.operations.find((o) => o.id === id);
      if (!op) throw new Error("This change has already synced.");
      const current = await original.snapshot(trip);
      const list = op.action.includes("settlement")
        ? current.settlements
        : current.expenses;
      return {
        op,
        current: list.find((r) => r.id === op.entity),
        snapshot: current,
      };
    },
    async retry(trip, id, version) {
      await cache.change(key(trip), (r) => {
        const target = r.operations.find((o) => o.id === id);
        let next = version;
        return {
          ...r,
          operations: r.operations.map((o) => {
            if (
              o.entity !== target.entity ||
              r.operations.indexOf(o) < r.operations.indexOf(target)
            )
              return o;
            const updated = { ...o, version: next, error: null };
            next = (next ?? 0) + 1;
            return updated;
          }),
        };
      });
      await flush();
      notify(trip);
    },
    async discard(trip, id) {
      await cache.change(key(trip), (r) => {
        const target = r.operations.find((o) => o.id === id);
        return {
          ...r,
          operations: r.operations.filter((o) => o.entity !== target?.entity),
        };
      });
      notify(trip);
      await flush();
    },
  };
  window.addEventListener("online", () => flush().catch(() => {}));
  setInterval(() => {
    if (navigator.onLine) flush().catch(() => {});
  }, 30000);
  setTimeout(() => flush().catch(() => {}), 0);
  return store;
}
