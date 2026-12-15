import { friendlyMessage } from "./errors.js";

const key = "elsewhere:browser-plans:v1";
const browserLock = work => globalThis.navigator?.locks ? navigator.locks.request(key, work) : work();
const identity = { id: "00000000-0000-4000-8000-000000000001", name: "Local planner", email: "" };
const writes = new Set(["createTrip", "saveTrip", "setBanner", "saveTripContext", "saveDay", "savePlace", "saveEntry", "saveTransport", "saveChecklist", "reorderChecklist", "reorder", "moveEntry", "setDeleted", "resetTrip", "commitPlan", "deleteTrip"]);
const accountOnly = new Set(["upload", "finishUpload", "download", "removeDocument", "saveDocumentLinks", "saveExpense", "saveSettlement", "joinTrip", "invitation", "reviewJoin", "leaveTrip", "removeMember", "setMemberRole", "removeTripDocument", "saveProfile", "revokeDrive", "rpc"]);

export function createGuestPlans(Base, { storage = localStorage, signIn } = {}) {
  class BrowserPlans extends Base {
    guest = true;
    demo = false;
    user = { ...identity };
    driveConnected = false;
    storageError = "";
    jobs = {};
    savedTrips = {};
    constructor() {
      super();
      this.snapshots.clear();
      this.files.clear();
      this.reload();
    }
    reload() {
      try {
        const saved = JSON.parse(storage.getItem(key) || "null");
        if (saved?.version === 1 && Array.isArray(saved.snapshots)) {
          this.snapshots = new Map(saved.snapshots.map(s => [s.trip.id, s]));
          this.jobs = saved.jobs || {};
          this.savedTrips = saved.savedTrips || {};
        } else if (saved === null) {
          this.snapshots.clear(); this.jobs = {}; this.savedTrips = {};
        }
      } catch { this.storageError = "Browser storage isn’t available. Keep this tab open and export your itinerary to keep a copy."; }
    }
    persist() {
      try { storage.setItem(key, JSON.stringify({ version: 1, snapshots: [...this.snapshots.values()], jobs: this.jobs, savedTrips: this.savedTrips })); this.storageError = ""; }
      catch { this.storageError = "Browser storage is full or unavailable. Export your itinerary before closing this tab."; throw new Error(this.storageError); }
    }
    async signIn() {
      if (!signIn) throw new Error("Sign-in is unavailable in this local preview. Your plan stays in this browser.");
      return signIn();
    }
    async signOut() { return this.signIn(); }
    async myUploads() { return []; }
    async snapshot(id) { return { ...await super.snapshot(id), _guest: true }; }
    async listTrips() {
      return (await super.listTrips()).filter(t => !t.deleted_at).map(t => ({...t,_guest:true}));
    }
  }
  const local = new BrowserPlans();
  return new Proxy(local, {
    get(target, prop) {
      if (accountOnly.has(prop)) return async () => { throw new Error("Sign in to use documents, shared expenses and account features. Your browser plan will be saved to your account."); };
      const value = target[prop];
      if (typeof value !== "function") return value;
      if (!writes.has(prop)) return ["snapshot","listTrips"].includes(prop)
        ? async (...args) => { target.reload(); return value.apply(target,args); } : value.bind(target);
      return (...args) => browserLock(async () => {
        target.reload();
        if (prop !== "createTrip" && Object.values(target.jobs).some(job => job.payload?.trip.id === args[0]))
          throw new Error("This plan is waiting to save to your account. Retry saving before editing it, or export a copy.");
        const before = structuredClone(target.snapshots);
        try {
          const result = await value.apply(target, args);
          for (const s of target.snapshots.values()) {
            s.transports ||= []; s.document_links ||= [];
            if (s.trip.id === (prop === "createTrip" ? result : args[0])) s.trip.updated_at = new Date().toISOString();
          }
          target.persist();
          return result;
        } catch (error) { target.snapshots = before; throw error; }
      });
    },
  });
}

export function guestPlanPayload(snapshot) {
  const { trip, places, entries, transports = [], days, checklist = [] } = snapshot;
  return {
    trip: { ...trip, banner: trip.banner?.kind === "upload" ? {} : trip.banner || {} },
    places: places.filter(p => !p.deleted), entries: entries.filter(e => !e.deleted),
    transports: transports.filter(t => !t.deleted), days, checklist: checklist.filter(item => !item.deleted).sort((a,b) => a.position-b.position),
  };
}

export function createPlanningSession(remote, local) {
  let onAuthChange, syncing = null, syncError = "";
  const migrated = new Map();
  const localRoute = () => {
    const id = location.pathname.match(/^\/trips\/([0-9a-f-]{36})\/?$/i)?.[1];
    return !remote?.user || local.snapshots.has(id) || new URLSearchParams(location.search).get("local") === "1";
  };
  const selected = () => localRoute() ? local : remote;
  const sync = () => syncing ||= browserLock(async () => {
    syncError = "";
    if (!remote?.user || globalThis.navigator?.onLine === false) return;
    const owner = remote.user.id;
    local.reload();
    for (const s of [...local.snapshots.values()]) {
      if (s.trip.deleted_at) continue;
      if (remote.user?.id !== owner) break;
      const jobKey = `${owner}:${s.trip.id}`;
      const job = local.jobs[jobKey] ||= { operation: s.trip.id, payload: guestPlanPayload(s) };
      local.persist(); // Retain the identical retry payload before any cloud write.
      try {
        const id = await remote.rpc("import_browser_plan", { p_operation: job.operation, p_data: job.payload });
        if (remote.user?.id !== owner) break;
        migrated.set(s.trip.id, id);
        local.savedTrips[jobKey] = id;
        local.snapshots.delete(s.trip.id);
        for (const [key, pending] of Object.entries(local.jobs)) if (pending.payload.trip.id === s.trip.id) delete local.jobs[key];
        local.persist();
      } catch (error) { syncError = friendlyMessage(error); break; }
    }
  }).catch(error => { syncError = friendlyMessage(error); }).finally(() => { syncing = null; });
  if (remote) remote.onAuthChange = async () => { await sync(); onAuthChange?.(); };
  return new Proxy({}, {
    get(_, prop) {
      if (prop === "guest") return !remote?.user;
      if (prop === "local") return localRoute();
      if (prop === "authUser") return remote?.user || null;
      if (prop === "authClient") return remote?.client || null;
      if (prop === "localPlans") return local;
      if (prop === "syncLocalPlans") return sync;
      if (prop === "localSyncError") return syncError;
      if (prop === "syncedTrip") return id => migrated.get(id) || local.savedTrips[`${remote?.user?.id}:${id}`];
      if (prop === "onAuthChange") return onAuthChange;
      if (prop === "prepareAccount") return remote?.prepareAccount?.bind(remote);
      if (prop === "onProfileChange") return remote?.onProfileChange;
      if (prop === "signIn") return remote ? remote.signIn.bind(remote) : local.signIn;
      const value = selected()[prop];
      return typeof value === "function" ? value.bind(selected()) : value;
    },
    set(_, prop, value) { if (prop === "onAuthChange") onAuthChange = value; else if (prop === "onProfileChange" && remote) remote.onProfileChange = value; else selected()[prop] = value; return true; },
  });
}
