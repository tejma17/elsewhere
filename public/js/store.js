import { isTripAdmin, requireTripAdmin } from "./trip-permissions.js";
import {prepareTripDeparture} from './trip-departure.js';
import { config } from "../config.js";
import { normalizeChecklistItem, orderedChecklist, canSeeChecklistItem } from "./checklist.js";
import { appError as normalizeError, friendlyMessage } from "./errors.js";
import {
  uid,
  datesBetween,
  splitExpense,
  convertMinor,
  validateFile,
  validDate,
  balances,
} from "./domain.js";
import { loadScript } from "./runtime.js";
import { prepareUpload } from "./upload-preparation.js";
import { planPayload } from "./plan-payload.js";
import { hasItinerary, planRevision, replacementRows } from "./plan-replacement.js";
import { authStorage } from "./auth-storage.js";
import { validateTripContext, TRIP_THEMES } from "./trip-context.js";
import { TRIP_RESETS, resetCounts, demoResetToken } from "./trip-reset.js";
import { createGuestPlans, createPlanningSession } from "./guest-plans.js";
import {
  withOfflineFinance,
  offlineOwner,
  rememberOwner,
} from "./offline-finance.js";

const demoUser = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Alex Morgan",
  email: "alex@example.com",
};
const jamie = "22222222-2222-4222-8222-222222222222",
  noor = "33333333-3333-4333-8333-333333333333";
const sam = "44444444-4444-4444-8444-444444444444";
const clone = (v) => structuredClone(v);

export class DemoStore {
  demo = true;
  user = demoUser;
  snapshots = new Map();
  files = new Map();
  constructor() {
    const id = uid(),
      trip = {
        id,
        name: "Kyoto, at our own pace",
        destinations: "Kyoto, Japan",
        start_date: "2026-11-14",
        end_date: "2026-11-18",
        currency: "USD",
        timezone: "Asia/Tokyo",
        tags: ["City escape", "Slow travel"],
        maps_enabled: false,
        approval_required: true,
        archived: false,
        version: 1,
        created_at: new Date().toISOString(),
      };
    const places = [
      [
        "A quiet morning in Arashiyama",
        "nature",
        35.017,
        135.672,
        "Go early, take the little paths, and leave time for a riverside coffee.",
      ],
      [
        "Coffee & a little people-watching",
        "food",
        35.006,
        135.769,
        "Find a café that feels right. Ask about the house roast.",
      ],
      [
        "Wander through Nishiki Market",
        "shopping",
        35.005,
        135.765,
        "A few small bites, a little browsing. Bring some cash.",
      ],
      [
        "An afternoon around Kiyomizu",
        "attractions",
        34.995,
        135.785,
        "Comfortable shoes. Leave space for a detour through the lanes.",
      ],
      [
        "A walk along the river",
        "nature",
        35.009,
        135.773,
        "An unhurried end to the day.",
      ],
      [
        "Dinner, wherever we end up",
        "food",
        35.003,
        135.771,
        "Ask everyone what they are craving.",
      ],
      [
        "A tiny ceramics shop",
        "shopping",
        34.998,
        135.78,
        "A little something to bring the journey home.",
      ],
    ].map(([title, category, lat, lng, notes]) => ({
      id: uid(),
      trip_id: id,
      title,
      category,
      lat,
      lng,
      notes,
      address: "",
      link: "",
      tags: [],
      deleted: false,
      version: 1,
    }));
    const entries = places.slice(0, 5).map((p, i) => ({
      id: uid(),
      trip_id: id,
      place_id: p.id,
      date: i < 3 ? trip.start_date : "2026-11-15",
      time: ["08:30", "11:00", "13:00", "10:00", "17:00"][i],
      duration: 90,
      notes: i === 1 ? "Meet outside, then decide where to sit." : "",
      visited: i === 0,
      position: i,
      version: 1,
      deleted: false,
      arrival_time: "",
      arrival_date: "",
      departure_timezone: "",
      arrival_timezone: "",
    }));
    const participants = [
      { user_id: demoUser.id, display_name: demoUser.name },
      { user_id: jamie, display_name: "Jamie Chen" },
      { user_id: noor, display_name: "Noor Patel" },
    ].map((p) => ({ ...p, trip_id: id, active: true,role:p.user_id===demoUser.id?"admin":"user",version:1 }));
    const expense = {
      id: uid(),
      trip_id: id,
      title: "Our little Kyoto stay",
      category: "stays",
      date: trip.start_date,
      payer_id: demoUser.id,
      currency: "USD",
      original_minor: 42000,
      rate: "1",
      base_minor: 42000,
      method: "equal",
      split_input: Object.fromEntries(
        participants.map((p) => [p.user_id, "1"]),
      ),
      deleted: false,
      version: 1,
      notes: "Sample expense — try editing the split.",
    };
    expense.splits = splitExpense(
      expense.base_minor,
      "equal",
      expense.split_input,
      "USD",
    );
    this.snapshots.set(id, {
      trip,
      places,
      entries,
      participants,
      days: datesBetween(trip.start_date, trip.end_date).map((date) => ({
        trip_id: id,
        date,
        timezone: trip.timezone,
        notes: "",
        version: 1,
      })),
      expenses: [expense],
      settlements: [],
      documents: [],
      requests: [
        {
          id: uid(),
          user_id: sam,
          display_name: "Sam Rivera",
          status: "pending",
          trip_id: id,
        },
      ],
      history: [],
      invite: { code: "KYOTO8AM", enabled: true, version: 1 },
    });
  }
  async init() {
    return this;
  }
  async signIn() {
    throw new Error(
      "Google sign-in is available on the connected site. This preview uses temporary sample data.",
    );
  }
  profile = { version: 1, avatar_path: "" };
  driveConnected = true;
  driveError = "";
  async loadProfile() {
    return { ...this.profile, display_name: this.user.name };
  }
  async saveProfile({ name, photo, removePhoto }, version) {
    if (version !== this.profile.version)
      throw new Error("Your profile changed. Reopen it before saving.");
    if (photo || removePhoto) {
      if (this.user.avatar) URL.revokeObjectURL(this.user.avatar);
      this.user.avatar = photo ? URL.createObjectURL(photo) : "";
    }
    this.user.name = name.trim();
    this.profile.version++;
    for (const s of this.snapshots.values()) {
      const person = s.participants.find((p) => p.user_id === this.user.id);
      if (person) person.display_name = this.user.name;
    }
  }
  async revokeDrive() {
    this.driveConnected = false;
    this.driveError =
      "Google Drive access revoked. Reconnect when you want to use your files again.";
  }
  async signOut() {
    if (this.user.avatar) URL.revokeObjectURL(this.user.avatar);
    this.user = null;
  }
  async listTrips() {
    return [...this.snapshots.values()]
      .filter((s) =>
        s.participants.some((p) => p.user_id === this.user.id && p.active),
      )
      .map((s) => ({
        ...clone(s.trip),
        my_role:s.participants.find(p=>p.user_id===this.user.id)?.role || "admin",
        total_minor: s.expenses
          .filter((x) => !x.deleted)
          .reduce((n, x) => n + BigInt(x.base_minor), 0n)
          .toString(),
      }));
  }
  async pendingRequests() {
    return [];
  }
  async snapshot(id) {
    const s = this.snapshots.get(id);
    if(s && s.participants.every(p=>!p.role)) s.participants.forEach((p,i)=>Object.assign(p,{role:i===0?"admin":"user",version:p.version||1}));
    if (
      !s ||
      !s.participants.some((p) => p.user_id === this.user.id && p.active)
    )
      throw new Error("This trip is not available.");
    const snapshot = clone(s);
    snapshot.checklist = orderedChecklist(snapshot.checklist).filter(item => canSeeChecklistItem(item, this.user.id));
    snapshot.documents = snapshot.documents.filter((doc) => !doc.removed_from_trip && (doc.uploader_id === this.user.id || (doc.status === "ready" && !doc.private)));
    snapshot.expenses = snapshot.expenses.filter((row) => !row.reset_at);
    snapshot.settlements = snapshot.settlements.filter((row) => !row.reset_at);
    snapshot.document_links = (snapshot.document_links || []).filter((link) => snapshot.documents.some((doc) => doc.id === link.document_id && doc.status === "ready"));
    return snapshot;
  }
  async financeHistory(trip, entity = null) {
    return clone(
      this.data(trip).history.filter((h) => !entity || h.entity_id === entity),
    );
  }
  subscribe() {
    return () => {};
  }
  data(id) {
    const s = this.snapshots.get(id);
    if(s && s.participants.every(p=>!p.role)) s.participants.forEach((p,i)=>Object.assign(p,{role:i===0?"admin":"user",version:p.version||1}));
    if (
      !s ||
      !s.participants.some((p) => p.user_id === this.user.id && p.active)
    )
      throw new Error("Trip access required.");
    return s;
  }
  check(record, version) {
    if (!record || record.version !== version)
      throw new Error("This record changed. Reload and review your edit.");
  }
  async createTrip(data) {
    const id = uid(),
      trip = {
        ...clone(data),
        currency: data.currency || "INR",
        maps_enabled: data.maps_enabled ?? true,
        id,
        archived: false,
        approval_required: true,
        version: 1,
        created_at: new Date().toISOString(),
      };
    this.snapshots.set(id, {
      trip,
      places: [],
      entries: [],
      expenses: [],
      settlements: [],
      documents: [],
      requests: [],
      history: [],
      invite: {
        code: uid().replaceAll("-", "").slice(0, 8).toUpperCase(),
        enabled: true,
        version: 1,
      },
      participants: [
        {
          user_id: this.user.id,
          display_name: this.user.name,
          trip_id: id,
          active: true,role:"admin",version:1,
        },
      ],
      days: datesBetween(trip.start_date, trip.end_date).map((date) => ({
        trip_id: id,
        date,
        timezone: trip.timezone,
        notes: "",
        version: 1,
      })),
    });
    return id;
  }
  async saveTrip(id, data, version) {
    const s = this.data(id);
    this.check(s.trip, version);
    if((data.archived!==undefined && data.archived!==s.trip.archived) || (data.approval_required!==undefined && data.approval_required!==s.trip.approval_required))requireTripAdmin(s,this.user);
    if (
      data.currency !== s.trip.currency &&
      (s.expenses.length || s.settlements.length)
    )
      throw new Error(
        "Settlement currency is locked after the first expense or settlement.",
      );
    const dates = datesBetween(data.start_date, data.end_date);
    s.trip = { ...s.trip, ...clone(data), version: version + 1 };
    s.entries.forEach((e) => {
      if (e.date && !dates.includes(e.date)) {
        e.date = null;
        e.version++;
      }
    });
    dates.forEach((date) => {
      if (!s.days.some((d) => d.date === date))
        s.days.push({
          trip_id: id,
          date,
          timezone: data.timezone,
          notes: "",
          version: 1,
        });
    });
  }
  async setBanner(trip, banner, version) {
    const s = this.data(trip);
    this.check(s.trip, version);
    s.trip.banner = clone(banner);
    s.trip.version++;
  }
  async saveTripContext(trip, data, version) {
    const s = this.data(trip);
    this.check(s.trip, version);
    Object.assign(s.trip, clone(validateTripContext(data)), { version: version + 1 });
    return { id: trip, version: s.trip.version };
  }
  async bannerFile(id) {
    const file = this.files.get(id);
    if (!file) throw new Error("Banner is unavailable.");
    return file;
  }
  async reserveMapSearch() {
    const date = new Date().toISOString().slice(0, 10);
    if (this.mapDate !== date) {
      this.mapDate = date;
      this.mapRequests = 0;
    }
    this.mapRequests = (this.mapRequests || 0) + 1;
    return {
      allowed: this.mapRequests <= 100,
      remaining: Math.max(0, 100 - this.mapRequests),
      reason: "Sample search allowance reached for today.",
    };
  }
  async saveDay(trip, date, data, version) {
    const s = this.data(trip),
      d = s.days.find((d) => d.date === date);
    this.check(d, version);
    Object.assign(d, data, { version: version + 1 });
  }
  async savePlace(trip, data, old) {
    if(old?.deleted || (Object.hasOwn(data,"deleted") && data.deleted!==Boolean(old?.deleted)))requireTripAdmin(this.data(trip),this.user);
    const s = this.data(trip);
    data = { ...data, address: "", link: "" };
    if (!s.trip.maps_enabled) {
      data.lat = old?.lat ?? null;
      data.lng = old?.lng ?? null;
    }
    if (old) {
      const p = s.places.find((p) => p.id === old.id);
      this.check(p, old.version);
      Object.assign(p, clone(data), { version: p.version + 1 });
      return p.id;
    }
    const id = uid();
    s.places.push({
      ...clone(data),
      id,
      trip_id: trip,
      version: 1,
      deleted: false,
    });
    return id;
  }
  async saveEntry(trip, data, old) {
    if(old?.deleted || (Object.hasOwn(data,"deleted") && data.deleted!==Boolean(old?.deleted)))requireTripAdmin(this.data(trip),this.user);
    const s = this.data(trip);
    if (old) {
      const e = s.entries.find((e) => e.id === old.id);
      this.check(e, old.version);
      Object.assign(e, clone(data), { version: e.version + 1 });
      return e.id;
    }
    const id = uid();
    s.entries.push({
      id,
      trip_id: trip,
      visited: false,
      deleted: false,
      version: 1,
      ...clone(data),
    });
    return id;
  }
  async saveChecklist(trip, data, old) {
    if((old?.deleted || (Object.hasOwn(data,"deleted") && data.deleted!==Boolean(old?.deleted))) && !(old?.private && old.created_by === this.user.id))requireTripAdmin(this.data(trip),this.user);
    const s = this.data(trip), fields = normalizeChecklistItem({...old,...data}, s.trip.timezone);
    s.checklist ||= [];
    if (old) {
      const item = s.checklist.find(row => row.id === old.id);
      if (!item || !canSeeChecklistItem(item,this.user.id) || fields.private !== Boolean(item.private) && item.created_by !== this.user.id) throw new Error("This checklist item is no longer available.");
      this.check(item, old.version);
      const resetReminder = ["due_date", "due_time", "timezone", "remind_before_minutes", "completed", "private"].some(key => fields[key] !== item[key]) || (data.deleted ?? item.deleted) !== item.deleted;
      Object.assign(item, fields, { deleted: data.deleted ?? item.deleted, version: item.version + 1, updated_by: this.user.id, updated_at: new Date().toISOString(), ...(resetReminder ? { reminder_revision: uid() } : {}) });
      s.trip.content_version = (s.trip.content_version || 0) + 1;
      return item.id;
    }
    if (orderedChecklist(s.checklist).filter(item => canSeeChecklistItem(item,this.user.id)).length >= 500) throw new Error("Keep up to 500 checklist items in a trip.");
    const id = uid();
    s.checklist.push({ ...fields, id, trip_id: trip, position: Math.max(-1, ...s.checklist.map(row => row.position)) + 1, version: 1, deleted: false, reminder_revision: uid(), created_by: this.user.id, updated_by: this.user.id });
    s.trip.content_version = (s.trip.content_version || 0) + 1;
    return id;
  }
  async reorderChecklist(trip, rows) {
    const s = this.data(trip), current = orderedChecklist(s.checklist).filter(item => canSeeChecklistItem(item,this.user.id));
    if (rows.length !== current.length || new Set(rows.map(row => row.id)).size !== current.length) throw new Error("This checklist changed. Refresh it before reordering.");
    for (const row of rows) this.check(current.find(item => item.id === row.id), row.version);
    rows.forEach((row, index) => Object.assign(s.checklist.find(item => item.id === row.id), { position: index, version: row.version + 1 }));
    s.trip.content_version = (s.trip.content_version || 0) + 1;
  }
  async saveTransport(trip, data, old) {
    if(old?.deleted || (Object.hasOwn(data,"deleted") && data.deleted!==Boolean(old?.deleted)))requireTripAdmin(this.data(trip),this.user);
    const s = this.data(trip);
    const { validateTransport } = await import("./transport.js");
    validateTransport(data, s);
    s.transports ||= [];
    if (old) {
      const row = s.transports.find((leg) => leg.id === old.id);
      this.check(row, old.version);
      Object.assign(row, clone(data), { version: row.version + 1 });
      return row.id;
    }
    const id = uid();
    s.transports.push({ ...clone(data), id, trip_id: trip, version: 1, attachment_version: 0, deleted: false });
    return id;
  }
  async saveDocumentLinks(trip, kind, id, documents, version = 0) {
    const s = this.data(trip), target = (kind === "place" ? s.places : s.transports || []).find((row) => row.id === id);
    if (!target || (target.attachment_version || 0) !== version) throw new Error("These attachments changed. Reload before replacing them.");
    const current=[...(s.document_links||[]).filter(l=>l[kind==="place"?"place_id":"transport_id"]===id).map(l=>l.document_id),...(kind==="place"?s.documents.filter(d=>d.place_id===id).map(d=>d.id):[])];
    if(current.some(doc=>!documents.includes(doc)))requireTripAdmin(s,this.user);
    if (documents.length > 12 || documents.some((id) => !s.documents.some((doc) => doc.id === id && !doc.removed_from_trip && doc.status === "ready" && (!doc.private || doc.uploader_id === this.user.id)))) throw new Error("A document is unavailable or private.");
    const key = kind === "place" ? "place_id" : "transport_id";
    s.document_links = (s.document_links || []).filter((link) => link[key] !== id || s.documents.some((doc) => doc.id === link.document_id && doc.private && doc.uploader_id !== this.user.id));
    s.document_links.push(...[...new Set(documents)].map((doc) => ({ id: uid(), trip_id: trip, document_id: doc, [key]: id })));
    if (kind === "place") s.documents.forEach((doc) => {
      if (doc.place_id === id && !documents.includes(doc.id) && (!doc.private || doc.uploader_id === this.user.id)) {
        doc.place_id = null;
        doc.version = (doc.version || 1) + 1;
      }
    });
    return target.attachment_version = version + 1;
  }
  async reorder(trip, rows) {
    const s = this.data(trip);
    rows.forEach((r) =>
      this.check(
        s.entries.find((e) => e.id === r.id),
        r.version,
      ),
    );
    rows.forEach((r, i) =>
      Object.assign(
        s.entries.find((e) => e.id === r.id),
        { position: i + 1, version: r.version + 1 },
      ),
    );
  }
  async moveEntry(trip, move) {
    const s = this.data(trip),
      ids = new Set(move.rows.map((entry) => entry.id));
    for (const row of move.rows)
      this.check(
        s.entries.find((entry) => entry.id === row.id),
        row.version,
      );
    const current = s.entries.filter(
      (entry) =>
        !entry.deleted &&
        (entry.date === move.entry.date || entry.id === move.entry.id),
    );
    if (
      ids.size !== move.rows.length ||
      current.length !== ids.size ||
      current.some((entry) => !ids.has(entry.id))
    )
      throw new Error("The itinerary changed. Reload before moving this stop.");
    Object.assign(
      s.entries.find((entry) => entry.id === move.entry.id),
      clone(move.entry),
    );
    move.rows.forEach((row, index) =>
      Object.assign(
        s.entries.find((entry) => entry.id === row.id),
        { position: index + 1, version: row.version + 1 },
      ),
    );
  }
  audit(s, entity, before, after) {
    s.history.unshift({
      id: uid(),
      actor_id: this.user.id,
      entity,
      entity_id: after.id,
      before_data: clone(before),
      after_data: clone(after),
      created_at: new Date().toISOString(),
    });
  }
  async saveExpense(trip, data, old) {
    if(old?.deleted || (Object.hasOwn(data,"deleted") && data.deleted!==Boolean(old?.deleted)))requireTripAdmin(this.data(trip),this.user);
    const s = this.data(trip),
      id = old?.id || data.client_id || uid(),
      base_minor = convertMinor(
        data.original_minor,
        data.currency,
        s.trip.currency,
        data.rate,
      ),
      splits = splitExpense(
        base_minor,
        data.method,
        data.split_input,
        s.trip.currency,
      );
    const record = {
      ...clone(data),
      id,
      trip_id: trip,
      base_minor,
      splits,
      deleted: old?.deleted || false,
      version: (old?.version || 0) + 1,
    };
    const previous = s.expenses.find((e) => e.id === id);
    if ((data.finance_epoch || 0) !== (s.trip.finance_epoch || 0)) throw new Error("This trip’s expenses were reset. Review the new ledger before adding this expense.");
    if (previous?.reset_at) throw new Error("This record belongs to a cleared trip ledger. View its history or add a new record.");
    if (old) this.check(previous, old.version);
    this.audit(s, "expenses", previous || null, record);
    if (previous) Object.assign(previous, record);
    else s.expenses.unshift(record);
    return id;
  }
  async saveSettlement(trip, data) {
    const s = this.data(trip),
      record = {
        ...clone(data),
        id: data.client_id || uid(),
        trip_id: trip,
        version: 1,
        deleted: false,
      };
    s.settlements.unshift(record);
    this.audit(s, "settlements", null, record);
    return record.id;
  }
  async setDeleted(trip, kind, record, deleted) {
    requireTripAdmin(this.data(trip),this.user);
    const s = this.data(trip),
      r = s[kind].find((r) => r.id === record.id);
    this.check(r, record.version);
    if (r.reset_at) throw new Error("This record belongs to a cleared trip ledger. View its history or add a new record.");
    const before = clone(r);
    Object.assign(r, { deleted, version: r.version + 1 });
    if (kind === "entries" && deleted) for (const leg of s.transports || []) {
      if (!leg.deleted && [leg.from_entry_id, leg.to_entry_id].includes(r.id)) Object.assign(leg, { deleted: true, version: leg.version + 1 });
    }
    if (["expenses", "settlements"].includes(kind))
      this.audit(s, kind, before, r);
  }
  async previewTripReset(trip, scope) {
    requireTripAdmin(this.data(trip),this.user);
    const s = this.data(trip);
    if (!Object.hasOwn(TRIP_RESETS, scope)) throw new Error("Choose a reset option.");
    const visible = await this.snapshot(trip);
    return { token: demoResetToken(s), counts: resetCounts(visible) };
  }
  async resetTrip(trip, scope, token) {
    requireTripAdmin(this.data(trip),this.user);
    const s = this.data(trip);
    if (!Object.hasOwn(TRIP_RESETS, scope)) throw new Error("Choose a reset option.");
    if (token !== demoResetToken(s)) throw new Error("This trip changed while you were reviewing. Close this dialog and review the reset again.");
    for (const kind of ["entries", "transports"]) for (const row of s[kind] || []) {
      if (!row.deleted) Object.assign(row, { deleted: true, version: row.version + 1 });
    }
    if (scope !== "places") for (const day of s.days) {
      Object.assign(day, { notes: "", timezone: s.trip.timezone, version: day.version + 1 });
    }
    if (scope !== "itinerary") {
      for (const place of s.places) if (!place.deleted) Object.assign(place, { deleted: true, version: place.version + 1, attachment_version: (place.attachment_version || 0) + 1 });
      s.document_links = [];
      for (const doc of s.documents) if (doc.place_id) Object.assign(doc, { place_id: null, version: (doc.version || 1) + 1 });
    }
    if (scope === "all") {
      for (const item of s.checklist || []) if (!item.deleted && canSeeChecklistItem(item,this.user.id)) Object.assign(item,{deleted:true,version:item.version+1,reminder_revision:uid()});
      for (const doc of s.documents) if (!doc.removed_from_trip) Object.assign(doc, { removed_from_trip: true, version: (doc.version || 1) + 1 });
      const reset_at = new Date().toISOString();
      for (const kind of ["expenses", "settlements"]) for (const row of s[kind]) {
        if (row.reset_at) continue;
        const before = clone(row);
        Object.assign(row, { deleted: true, reset_at, version: row.version + 1 });
        this.audit(s, kind, before, row);
      }
      s.trip.finance_epoch = (s.trip.finance_epoch || 0) + 1;
    }
    this.audit(s, "trip_reset", null, { id: trip, scope });
    s.trip.version++;
  }
  async removeMember(trip,person) {
    const s=this.data(trip);requireTripAdmin(s,this.user);
    const target=s.participants.find(p=>p.user_id===person.user_id && p.active);this.check(target,person.version);
    if(target.user_id===this.user.id)throw new Error("Use Leave this trip to leave yourself.");
    Object.assign(target,{active:false,role:"user",removed_at:new Date().toISOString(),version:target.version+1});
  }
  async setMemberRole(trip,person,role) {
    const s=this.data(trip);requireTripAdmin(s,this.user);
    if(!["admin","user"].includes(role))throw new Error("Choose Admin or User.");
    const target=s.participants.find(p=>p.user_id===person.user_id && p.active);this.check(target,person.version);
    if(target.role==="admin" && role!=="admin" && !s.participants.some(p=>p.active && p.role==="admin" && p.user_id!==target.user_id))throw new Error("The last admin must make another participant an admin first.");
    Object.assign(target,{role,version:target.version+1});
  }
  async removeTripDocument(trip,doc) {
    const s=this.data(trip);requireTripAdmin(s,this.user);
    const target=s.documents.find(d=>d.id===doc.id && (!d.private || d.uploader_id===this.user.id));this.check(target,doc.version);
    Object.assign(target,{removed_from_trip:true,place_id:null,version:target.version+1});
    s.document_links=(s.document_links||[]).filter(l=>l.document_id!==doc.id);
  }
  async invitation(trip, rotate = false, enabled = null, version = null) {
    const s = this.data(trip);
    if (rotate || enabled !== null) {
      requireTripAdmin(s,this.user);
      this.check(s.invite, version);
      s.invite.version++;
    }
    if (rotate)
      s.invite.code = uid().replaceAll("-", "").slice(0, 8).toUpperCase();
    if (enabled !== null) s.invite.enabled = enabled;
    return clone(s.invite);
  }
  async joinTrip(code) {
    for (const s of this.snapshots.values())
      if (s.invite.code === code.toUpperCase() && s.invite.enabled)
        return { status: "joined", trip_id: s.trip.id };
    throw new Error(
      "This sample code is unavailable. Connect Supabase to join real trips.",
    );
  }
  async reviewJoin(trip, id, approve) {
    requireTripAdmin(this.data(trip),this.user);
    const s = this.data(trip),
      r = s.requests.find((r) => r.id === id);
    if (approve)
      s.participants.push({
        user_id: r.user_id,
        display_name: r.display_name,
        trip_id: trip,
        active: true,role:"user",version:1,
      });
    s.requests = s.requests.filter((r) => r.id !== id);
  }
  async deleteTrip(trip, version, contentVersion = 0) {
    requireTripAdmin(this.data(trip),this.user);
    const s = this.data(trip);
    this.check(s.trip, version);
    if ((s.trip.content_version || 0) !== contentVersion)
      throw new Error("This trip changed. Refresh it and review the deletion again.");
    Object.assign(s.trip, {
      deleted_at: new Date().toISOString(),
      archived: true,
      version: s.trip.version + 1,
    });
    s.invite.enabled = false;
    s.invite.version++;
    s.requests = [];
    s.document_links = [];
    for (const doc of s.documents) {
      doc.removed_from_trip = true;
      doc.place_id = null;
      doc.version = (doc.version || 1) + 1;
    }
    for (const participant of s.participants) participant.active = false;
  }
  async leaveTrip(trip) {
    const s = this.data(trip);
    if (s.participants.filter((p) => p.active).length <= 1)
      throw new Error(
        "The last participant cannot leave. Archive the trip instead.",
      );
    const person=s.participants.find(p=>p.user_id===this.user.id);
    if(person.role==="admin" && !s.participants.some(p=>p.active && p.role==="admin" && p.user_id!==this.user.id))throw new Error("Make another participant an admin before leaving.");
    if(BigInt(balances(s.expenses,s.settlements,s.participants)[this.user.id]||0)!==0n)throw new Error('Settle your outstanding balance before leaving this trip. Other travellers can settle theirs later.');
    person.active=false;person.version=(person.version||1)+1;
  }
  async commitPlan(trip, rows, transports = [], dates = null, checklist = [], replacement = null, appearance = null) {
    rows = planPayload(rows);
    const places = new Map(), entries = new Map();
    const backup = clone(this.data(trip));
    try {
      if (appearance) {
        this.check(this.data(trip).trip, appearance.version);
        if (appearance.theme!==null && !Object.hasOwn(TRIP_THEMES, appearance.theme)) throw new Error("Choose a supported trip theme.");
      }
      if(replacement){
        const s=this.data(trip);
        requireTripAdmin(s,this.user);
        if(planRevision(s)!==replacement.plan)throw new Error("This trip changed while you were reviewing. Reopen the AI import and review the latest itinerary before replacing it.");
        rows=replacementRows(rows);
        if(!s.trip.maps_enabled)Object.assign(s.trip,{maps_enabled:true,version:s.trip.version+1});
        if(hasItinerary(s)){
          await this.resetTrip(trip,"itinerary",demoResetToken(s));
        }
        if(dates)dates={...dates,version:s.trip.version};
      }
      if(appearance?.aiImport && !this.data(trip).trip.maps_enabled){const t=this.data(trip).trip;t.maps_enabled=true;t.version++;if(dates)dates={...dates,version:t.version};}
      if (dates) {
        const snapshot = this.data(trip);
        this.check(snapshot.trip, dates.version);
        const days = datesBetween(dates.start_date, dates.end_date);
        Object.assign(snapshot.trip, { start_date: dates.start_date, end_date: dates.end_date, version: snapshot.trip.version + 1 });
        for (const date of days) if (!snapshot.days.some((day) => day.date === date)) snapshot.days.push({trip_id:trip,date,timezone:snapshot.trip.timezone,notes:"",version:1});
      }
      for (const row of rows) {
        const s = this.data(trip);
        let place_id = places.get(row.place_ref) || row.place_id;
        if (!places.has(row.place_ref)) {
          const old = row.place_id ? s.places.find((p) => p.id === row.place_id && !p.deleted) : null;
          if (row.place_id && (!old || row.place_version && old.version !== row.place_version)) throw new Error("A saved place changed. Refresh the preview.");
          if (!place_id) place_id = await this.savePlace(trip, {title:row.title,category:row.category,notes:"",lat:row.lat,lng:row.lng,tags:row.tags});
          else if (row.place_version && (JSON.stringify(old.tags || []) !== JSON.stringify(row.tags) || old.lat !== row.lat || old.lng !== row.lng))
            await this.savePlace(trip, {...old,tags:row.tags,lat:row.lat,lng:row.lng}, old);
          places.set(row.place_ref, place_id);
        }
        const existing = s.entries.find(
          (e) => !e.deleted && !e.date && e.place_id === place_id && ![...entries.values()].includes(e.id),
        );
        if (
          row.entry_id &&
          (!existing ||
            existing.id !== row.entry_id ||
            existing.version !== row.entry_version)
        )
          throw new Error(
            "An unscheduled activity changed. Refresh the preview.",
          );
        const entryId = await this.saveEntry(
          trip,
          {
            ...(existing || {}),
            ...clone(row),
            place_id,
            date: row.date || null,
            time: row.time || null,
            duration: row.duration ?? null,
            notes: row.notes || "",
            position: s.entries.length,
          },
          existing,
        );
        entries.set(row.client_id, entryId);
      }
      for (const leg of transports) await this.saveTransport(trip, {...leg,from_entry_id:entries.get(leg.from),to_entry_id:entries.get(leg.to)});
      for (const item of checklist) await this.saveChecklist(trip, item);
      if (appearance?.theme) {
        const t=this.data(trip).trip;
        t.destination_profile={...(t.destination_profile||{}),theme:appearance.theme};
        t.version+=1;
      }
    } catch (e) {
      this.snapshots.set(trip, backup);
      throw e;
    }
  }
  async upload(trip, file, meta, onProgress, signal) {
    file = await prepareUpload(file, onProgress, signal);
    const mime = validateFile(file),
      s = this.data(trip),
      id = uid();
    if (signal.aborted)
      throw new DOMException("Upload cancelled", "AbortError");
    onProgress(100);
    this.files.set(id, file);
    s.documents.unshift({
      ...clone(meta),
      id,
      trip_id: trip,
      uploader_id: this.user.id,
      filename: meta.filename?.trim() || file.name,
      mime,
      byte_size: file.size,
      status: "ready",
      path: id,
      created_at: new Date().toISOString(),
    });
    return id;
  }
  async finishUpload() {
    throw new Error("No pending sample uploads.");
  }
  async myUploads() {
    return [...this.snapshots.values()]
      .flatMap((s) => s.documents.filter((d) => d.uploader_id === this.user.id))
      .map(clone);
  }
  async documentPlaces(trip) {
    const s = this.snapshots.get(trip);
    return s?.participants.some((p) => p.user_id === this.user.id && p.active)
      ? clone(s.places.filter((p) => !p.deleted && p.category !== "transport"))
      : [];
  }
  async updateDocument(doc, data) {
    const s = this.snapshots.get(doc.trip_id), record = s?.documents.find((d) => d.id === doc.id);
    if (!record || record.uploader_id !== this.user.id)
      throw new Error("Only the uploader can edit this document.");
    if ((record.version || 1) !== (doc.version || 1))
      throw new Error("This document changed. Close this editor, refresh the page and review its latest details.");
    const filename = data.filename?.trim(), place_id = data.place_id || null, date = data.date || null;
    if (!filename || filename.length > 240) throw new Error("Enter a document name of up to 240 characters.");
    if (!["tickets", "bookings", "ids", "other"].includes(data.kind)) throw new Error("Choose a document category.");
    if (date && !validDate(date)) throw new Error("Choose a valid document date.");
    if (typeof data.private !== "boolean") throw new Error("Choose whether to keep this document private.");
    if (record.removed_from_trip && place_id) throw new Error("This file was removed from the trip. Upload it again to attach it to the new plan.");
    if (place_id && place_id !== record.place_id && !(await this.documentPlaces(doc.trip_id)).some((p) => p.id === place_id))
      throw new Error("Choose an available place from this document’s trip.");
    const details = { filename, kind: data.kind, date, place_id, private: data.private };
    const changed = Object.entries(details).some(([key, value]) => (record[key] ?? null) !== value);
    Object.assign(record, details, { version: (record.version || 1) + Number(changed) });
    if (record.private && s.trip.banner?.document_id === record.id) {
      s.trip.banner = {};
      s.trip.version++;
    }
    return clone(record);
  }
  async download(doc) {
    const file = this.files.get(doc.id);
    if (!file) throw new Error("This sample file is no longer in memory.");
    return file;
  }
  async removeDocument(doc) {
    if(doc.status==="ready" && !doc.private && !doc.removed_from_trip)requireTripAdmin(this.data(doc.trip_id),this.user);
    if (doc.uploader_id !== this.user.id)
      throw new Error("Only the uploader can delete this file.");
    const s = this.snapshots.get(doc.trip_id);
    s.documents = s.documents.filter((d) => d.id !== doc.id);
    if (s.trip.banner?.document_id === doc.id) {
      s.trip.banner = {};
      s.trip.version++;
    }
    this.files.delete(doc.id);
  }
}

export class RemoteStore {
  demo = false;
  user = null;
  client = null;
  providerRefreshToken = null;
  driveError = "";
  driveConnected = false;
  profile = null;
  avatarUrl = "";
  async init() {
    await loadScript("/vendor/supabase-js/supabase.js");
    this.client = globalThis.supabase.createClient(
      config.supabaseUrl,
      config.supabasePublishableKey,
      {
        auth: {
          flowType: "pkce",
          detectSessionInUrl: true,
          persistSession: true,
          storage: authStorage(localStorage, (token) => {
            this.providerRefreshToken = token;
          }),
        },
      },
    );
    if (!navigator.onLine && offlineOwner()) this.user = offlineOwner();
    else {
      const { data, error } = await this.client.auth.getSession();
      if (error) throw normalizeError(error);
      this.setUser(data.session?.user);
    }
    this.client.auth.onAuthStateChange((event, session) => {
      if (!navigator.onLine && !session) return;
      this.setUser(session?.user);
      if (["SIGNED_IN", "SIGNED_OUT"].includes(event))
        setTimeout(() => this.onAuthChange?.(), 0);
    });
    return this;
  }
  // Trip reads need the app session, not Drive availability or a profile photo.
  // Start these services after the first useful screen has been painted.
  prepareAccount() {
    const owner = this.user?.id;
    if (!owner || !navigator.onLine) return Promise.resolve();
    if (this.accountPreparation?.owner === owner) return this.accountPreparation.promise;
    const promise = Promise.allSettled([this.loadProfile(), this.connectDriveSession()]).then(results => {
      if (this.user?.id !== owner) return;
      if (results[0].status === "rejected") this.profileError = friendlyMessage(results[0].reason);
      this.onProfileChange?.();
    });
    this.accountPreparation = { owner, promise };
    return promise;
  }
  setUser(user) {
    const previous = this.user;
    if (previous?.id !== user?.id) {
      this.accountPreparation = null;
      this.driveConnected = false;
      this.driveError = "";
      this.profile = null;
      if (this.avatarUrl) URL.revokeObjectURL(this.avatarUrl);
      this.avatarUrl = "";
    }
    this.user = user
      ? {
          id: user.id,
          email: user.email || "",
          name:
            this.profile?.id === user.id
              ? this.profile.display_name
              : user.user_metadata?.full_name ||
                user.user_metadata?.name ||
                "Traveller",
          avatar: previous?.id === user.id ? previous.avatar || "" : "",
        }
      : null;
    rememberOwner(this.user);
  }
  async loadProfile() {
    if (!this.user) return;
    const owner = this.user.id,
      record = await this.rpc("my_profile", {});
    if (owner !== this.user?.id || record.id !== owner)
      throw new Error("The signed-in account changed. Reopen your profile.");
    const previous = this.profile;
    if (previous?.id === owner && previous.version > record.version) return previous;
    this.profile = record;
    this.user.name = record.display_name;
    rememberOwner(this.user);
    if (
      record.avatar_path === previous?.avatar_path &&
      (this.user.avatar || !record.avatar_path)
    )
      return record;
    let next = "";
    if (record.avatar_path) {
      const { data, error } = await this.client.storage
        .from("profile-photos")
        .download(record.avatar_path);
      if (!error && owner === this.user?.id) next = URL.createObjectURL(data);
    }
    if (owner !== this.user?.id || this.profile !== record) {
      if (next) URL.revokeObjectURL(next);
      return;
    }
    const old = this.avatarUrl;
    this.avatarUrl = this.user.avatar = next;
    if (old) setTimeout(() => URL.revokeObjectURL(old), 1000);
    return record;
  }
  async saveProfile({ name, photo, removePhoto }, version) {
    const owner = this.user.id,
      previous = this.profile?.avatar_path || "";
    let uploaded = "",
      path = removePhoto ? "" : null;
    if (photo) {
      if (
        photo.size > 5 * 1024 * 1024 ||
        !["image/jpeg", "image/png", "image/webp"].includes(photo.type)
      )
        throw new Error("Choose a JPEG, PNG or WebP photo up to 5 MB.");
      uploaded = `${owner}/${uid()}.${photo.type === "image/webp" ? "webp" : photo.type === "image/png" ? "png" : "jpg"}`;
      const { error } = await this.client.storage
        .from("profile-photos")
        .upload(uploaded, photo, { contentType: photo.type, upsert: false });
      if (error) throw normalizeError(error);
      path = uploaded;
    }
    try {
      await this.rpc("update_profile", {
        p_name: name.trim(),
        p_version: version,
        p_avatar_path: path,
      });
    } catch (error) {
      // Never remove a photo after an uncertain response if the profile references it.
      let current;
      try {
        current = await this.rpc("my_profile", {});
      } catch {}
      if (uploaded && current && current.avatar_path !== uploaded)
        await this.client.storage
          .from("profile-photos")
          .remove([uploaded])
          .catch(() => {});
      if (
        !current ||
        current.display_name !== name.trim() ||
        (path !== null && current.avatar_path !== path)
      )
        throw error;
    }
    await this.loadProfile();
    if (previous && path !== null && previous !== path)
      await this.client.storage
        .from("profile-photos")
        .remove([previous])
        .catch(() => {});
  }
  async revokeDrive() {
    this.driveRevision = (this.driveRevision || 0) + 1;
    await this.driveRequest("disconnect");
    this.providerRefreshToken = null;
    this.driveConnected = false;
    this.driveError =
      "Google Drive access revoked. Reconnect when you want to use your files again.";
  }
  async financeHistory(trip, entity = null) {
    return this.rpc("finance_history", { p_trip: trip, p_entity: entity });
  }
  async rpc(name, args) {
    const { data, error } = await this.client.rpc(`ew_${name}`, args);
    if (error) throw normalizeError(error, { action: name });
    return data;
  }
  async signIn(reconnect = false) {
    const { error } = await this.client.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${location.origin}/auth/callback`,
        scopes:
          "openid email profile https://www.googleapis.com/auth/drive.file",
        queryParams: {
          access_type: "offline",
          prompt: reconnect ? "select_account consent" : "select_account",
        },
      },
    });
    if (error) throw normalizeError(error);
  }
  async signOut() {
    this.providerRefreshToken = null;
    const { error } = await this.client.auth.signOut();
    if (error) throw normalizeError(error);
    if (this.avatarUrl) URL.revokeObjectURL(this.avatarUrl);
    this.avatarUrl = "";
    this.profile = null;
  }
  async listTrips({ onPreview } = {}) {
    const details = Promise.allSettled([this.rpc("trip_totals", {}), this.rpc("my_trip_roles", {})]);
    const { data, error } = await this.client.from("trips").select("*").order("updated_at", { ascending: false });
    if (error) throw normalizeError(error);
    // Unknown roles default to user. Never enable admin controls from a preview.
    onPreview?.(data.map(trip => ({ ...trip, my_role: "user", _totalsLoading: true })));
    const [amounts, permissions] = await details;
    const totals = amounts.status === "fulfilled" ? amounts.value : {}, roles = permissions.status === "fulfilled" ? permissions.value : {};
    return data.map((trip) => ({
      ...trip,my_role:roles[trip.id] || "user",
      total_minor: totals[trip.id] || "0",
      _totalsLoading: amounts.status !== "fulfilled",
    }));
  }
  async tripSummary(id) {
    const { data, error } = await this.client.from("trips").select("*").eq("id", id).single();
    if (error) throw normalizeError(error);
    return data;
  }
  async pendingRequests() {
    const { data, error } = await this.client
      .from("join_requests")
      .select("id,trip_id,status,created_at")
      .eq("user_id", this.user.id)
      .eq("status", "pending")
      .order("created_at", { ascending: false });
    if (error) throw normalizeError(error);
    return data;
  }
  async snapshot(id) {
    const [snapshot, guests] = await Promise.all([
      this.rpc("snapshot", { p_trip: id }),
      this.rpc("trip_guests", { p_trip: id }),
    ]);
    return { ...snapshot, guests };
  }
  subscribe(trip, callback, onStatus) {
    let timer;
    const channel = this.client.channel(`trip-${trip}-${uid()}`);
    for (const table of [
      "trips",
      "participants",
      "join_requests",
      "guest_join_requests",
      "days",
      "places",
      "entries",
      "transports",
      "checklist_items",
      "document_links",
      "documents",
      "expenses",
      "expense_splits",
      "settlements",
    ])
      channel.on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table,
          filter: `${table === "trips" ? "id" : "trip_id"}=eq.${trip}`,
        },
        () => {
          clearTimeout(timer);
          timer = setTimeout(callback, 350);
        },
      );
    channel.on(
      "postgres_changes",
      { event: "UPDATE", schema: "public", table: "profiles" },
      () => {
        clearTimeout(timer);
        timer = setTimeout(callback, 350);
      },
    );
    channel.subscribe((status) => onStatus?.(status));
    return () => {
      clearTimeout(timer);
      this.client.removeChannel(channel);
    };
  }
  async requireTripCurrency() {
    if (this.tripCurrencyReady) return;
    const { error } = await this.client
      .from("trips")
      .select("display_currency,inr_rate,display_inr_rate")
      .limit(0);
    if (error) {
      if (["42703", "PGRST204"].includes(error.code))
        throw new Error(
          "Trip currency changes are unavailable until the site owner completes the latest update. Your changes have not been saved.",
        );
      throw normalizeError(error);
    }
    this.tripCurrencyReady = true;
  }
  async createTrip(data) {
    await this.requireTripCurrency();
    return this.rpc("save_trip_design", { p_data: data });
  }
  async saveTrip(id, data, version) {
    await this.requireTripCurrency();
    return this.rpc("save_trip_design", {
      p_trip: id,
      p_data: data,
      p_version: version,
    });
  }
  setBanner(trip, banner, version) {
    return this.rpc("set_trip_banner", {
      p_trip: trip,
      p_banner: banner,
      p_version: version,
    });
  }
  saveTripContext(trip, data, version) {
    return this.rpc("save_trip_context", { p_trip: trip, p_version: version, p_data: validateTripContext(data) });
  }
  reserveMapSearch(trip) {
    return this.rpc("reserve_map_search", { p_trip: trip });
  }
  async bannerFile(id) {
    const { data, error } = await this.client
      .from("documents")
      .select("*")
      .eq("id", id)
      .single();
    if (error) throw normalizeError(error);
    return this.download(data);
  }
  saveDay(trip, date, data, version) {
    return this.rpc("save_day", {
      p_trip: trip,
      p_date: date,
      p_timezone: data.timezone,
      p_notes: data.notes,
      p_version: version,
    });
  }
  savePlace(trip, data, old) {
    return this.rpc("save_place", {
      p_trip: trip,
      p_data: data,
      p_id: old?.id || null,
      p_version: old?.version || null,
    });
  }
  saveEntry(trip, data, old) {
    return this.rpc("save_entry", {
      p_trip: trip,
      p_data: data,
      p_id: old?.id || null,
      p_version: old?.version || null,
    });
  }
  saveChecklist(trip, data, old) {
    const fields = normalizeChecklistItem({...old,...data}, data.timezone || old?.timezone || "UTC");
    if (!data.timezone) delete fields.timezone;
    return this.rpc("save_checklist", { p_trip: trip, p_data: { ...fields, ...(data.deleted !== undefined ? { deleted: data.deleted } : {}) }, p_id: old?.id || null, p_version: old?.version || null });
  }
  reorderChecklist(trip, rows) {
    return this.rpc("reorder_checklist", { p_trip: trip, p_ids: rows.map(row => row.id), p_versions: rows.map(row => row.version) });
  }
  saveTransport(trip, data, old) {
    return this.rpc("save_transport", { p_trip: trip, p_data: data, p_id: old?.id || null, p_version: old?.version || null });
  }
  saveDocumentLinks(trip, kind, id, documents, version = 0) {
    return this.rpc("save_document_links", { p_trip: trip, p_kind: kind, p_id: id, p_documents: documents, p_version: version });
  }
  reorder(trip, rows) {
    return this.rpc("reorder_entries", {
      p_trip: trip,
      p_ids: rows.map((r) => r.id),
      p_versions: rows.map((r) => r.version),
    });
  }
  moveEntry(trip, move) {
    return this.rpc("move_entry", {
      p_trip: trip,
      p_id: move.entry.id,
      p_version: move.entry.version,
      p_data: move.entry,
      p_ids: move.rows.map((entry) => entry.id),
      p_versions: move.rows.map((entry) => entry.version),
    });
  }
  async requireExpenseCategories() {
    if (this.expenseCategoriesReady) return;
    const { error } = await this.client.from("expenses").select("category").limit(0);
    if (error?.code === "42703" || /column.+category|category.+column/i.test(error?.message || ""))
      throw new Error("Saving expenses needs a site update. Keep your draft and try again later.");
    if (error) throw normalizeError(error);
    this.expenseCategoriesReady = true;
  }
  async saveExpense(trip, data, old) {
    await this.requireExpenseCategories();
    return this.rpc("save_expense", {
      p_trip: trip,
      p_data: data,
      p_id: old?.id || null,
      p_version: old?.version || null,
    });
  }
  saveSettlement(trip, data) {
    return this.rpc("save_settlement", { p_trip: trip, p_data: data });
  }
  setDeleted(trip, kind, record, deleted) {
    if (kind === "transports") return this.rpc("set_transport_deleted", { p_trip: trip, p_id: record.id, p_version: record.version, p_deleted: deleted });
    return this.rpc("set_deleted", {
      p_trip: trip,
      p_kind: kind,
      p_id: record.id,
      p_version: record.version,
      p_deleted: deleted,
    });
  }
  previewTripReset(trip, scope) {
    return this.rpc("preview_trip_reset", { p_trip: trip, p_scope: scope });
  }
  resetTrip(trip, scope, token) {
    return this.rpc("reset_trip", { p_trip: trip, p_scope: scope, p_token: token });
  }
  invitation(trip, rotate = false, enabled = null, version = null) {
    return this.rpc("invitation", {
      p_trip: trip,
      p_rotate: rotate,
      p_enabled: enabled,
      p_version: version,
    });
  }
  async joinTrip(code) {
    const result = await this.rpc("join_trip", { p_code: code });
    if (result.error) throw normalizeError(result.error, { action: "join_trip" });
    return result;
  }
  removeMember(trip,person) {return this.rpc("remove_member",{p_trip:trip,p_user:person.user_id,p_version:person.version});}
  setMemberRole(trip,person,role) {return this.rpc("set_member_role",{p_trip:trip,p_user:person.user_id,p_version:person.version,p_role:role});}
  removeTripDocument(trip,doc) {return this.rpc("remove_trip_document",{p_trip:trip,p_id:doc.id,p_version:doc.version});}
  reviewJoin(trip, id, approve) {
    return this.rpc("review_join", {
      p_trip: trip,
      p_request: id,
      p_approve: approve,
    });
  }
  deleteTrip(trip, version, contentVersion = 0) {
    return this.rpc("delete_trip", {
      p_trip: trip,
      p_version: version,
      p_content_version: contentVersion,
    });
  }
  async leaveTrip(trip) {
    await prepareTripDeparture(this.client,trip);
    return this.rpc("leave_trip", { p_trip: trip });
  }
  async commitPlan(trip, rows, transports = [], dates = null, checklist = [], replacement = null, appearance = null) {
    if (appearance) return this.rpc(appearance.aiImport?"commit_ai_plan":"commit_plan_with_theme",{p_trip:trip,p_rows:planPayload(replacement?replacementRows(rows):rows),p_transports:transports,p_dates:dates,p_checklist:checklist,p_theme:appearance.theme,p_version:appearance.version,p_content_version:appearance.content_version,p_replace:!!replacement});
    if(replacement)return this.rpc("commit_plan_replacement",{p_trip:trip,p_rows:planPayload(replacementRows(rows)),p_transports:transports,p_dates:dates,p_checklist:checklist,p_version:replacement.version,p_content_version:replacement.content_version});
    if (checklist.length) return this.rpc("commit_plan_v4", { p_trip: trip, p_rows: planPayload(rows), p_transports: transports, p_dates: dates, p_checklist: checklist });
    const method = dates ? "commit_plan_v3" : "commit_plan_v2";
    return this.rpc(method, { p_trip: trip, p_rows: planPayload(rows), p_transports: transports, ...(dates ? { p_dates: dates } : {}) });
  }
  async myUploads() {
    const { data, error } = await this.client
      .from("documents")
      .select("*")
      .eq("uploader_id", this.user.id)
      .order("created_at", { ascending: false });
    if (error) throw normalizeError(error);
    const roles=await this.rpc("my_trip_roles",{});
    // Only membership-visible trip names are fetched; former trips remain unnamed.
    const ids=[...new Set(data.map(row=>row.trip_id).filter(id=>roles[id]))];
    const names=new Map();
    if(ids.length){const result=await this.client.from("trips").select("id,name").in("id",ids);if(!result.error)for(const row of result.data||[])names.set(row.id,row.name);}
    return data.map(d=>({...d,my_role:roles[d.trip_id] || "user",trip_name:names.get(d.trip_id)||"Previous trip"}));
  }
  async documentPlaces(trip) {
    const { data, error } = await this.client.from("places")
      .select("id,title,category,deleted").eq("trip_id", trip).eq("deleted", false).order("title");
    if (error) throw normalizeError(error);
    return data.filter((place) => place.category !== "transport");
  }
  async updateDocument(doc, data) {
    const { data: saved, error } = await this.client.rpc("ew_update_document", {
      p_id: doc.id, p_version: doc.version || 1, p_data: data,
    });
    if (error?.code === "PGRST202")
      throw new Error("Editing documents needs a site update. Keep your changes and try again later.");
    if (error) throw normalizeError(error);
    return saved;
  }
  async download(doc) {
    if (doc.backend === "drive") {
      return (await this.driveRequest("download", doc.id)).blob();
    }
    const { data, error } = await this.client.storage
      .from("trip-documents")
      .download(doc.path);
    if (error) throw normalizeError(error);
    return data;
  }
  async removeDocument(doc) {
    if (doc.backend === "drive") {
      await this.driveRequest("delete", doc.id);
      return;
    }
    const { error } = await this.client.storage
      .from("trip-documents")
      .remove([doc.path]);
    if (error) throw normalizeError(error);
    await this.rpc("delete_document", { p_id: doc.id });
  }
  async finishUpload(id) {
    const { data, error } = await this.client
      .from("documents")
      .select("backend")
      .eq("id", id)
      .single();
    if (error) throw normalizeError(error);
    if (data.backend === "drive") await this.driveRequest("finish", id);
    else await this.rpc("finish_document", { p_id: id });
  }
  async connectDriveSession() {
    const owner = this.user?.id;
    const revision = this.driveRevision = (this.driveRevision || 0) + 1;
    const token = this.providerRefreshToken;
    this.providerRefreshToken = null;
    if (!this.user) {
      this.driveError = "";
      return;
    }
    try {
      if (token) {
        await this.driveRequest("connect", null, { refreshToken: token });
        if (owner !== this.user?.id || revision !== this.driveRevision) return;
        this.driveConnected = true;
        this.driveError = "";
      } else {
        const status = await (await this.driveRequest("status")).json();
        if (owner !== this.user?.id || revision !== this.driveRevision) return;
        this.driveConnected = status.connected;
        this.driveError = status.connected
          ? ""
          : "Connect your Google Drive to upload files. Choose Reconnect Google Drive below and allow app file access.";
      }
    } catch (error) {
      if (owner !== this.user?.id || revision !== this.driveRevision) return;
      this.driveConnected = false;
      this.driveError = friendlyMessage(error);
    }
  }
  async driveRequest(action, id = null, body = {}) {
    const owner = this.user?.id;
    const { data, error } = await this.client.auth.getSession();
    if (error || !data.session || data.session.user.id !== owner || this.user?.id !== owner)
      throw new Error("Sign in with Google to access files.");
    const url = new URL(`${config.supabaseUrl}/functions/v1/drive`);
    url.searchParams.set("action", action);
    if (id) url.searchParams.set("id", id);
    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${data.session.access_token}`,
        apikey: config.supabasePublishableKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw normalizeError({ message: result.message, code: result.code, status: response.status });
    }
    return response;
  }
  async upload(trip, file, meta, onProgress, signal) {
    if (this.driveError)
      throw new Error(
        `${this.driveError} Use Reconnect Google Drive in Documents, then retry.`,
      );
    file = await prepareUpload(file, onProgress, signal);
    const mime = validateFile(file),
      doc = await this.rpc("register_document", {
        p_trip: trip,
        p_data: {
          ...meta,
          filename: meta.filename?.trim() || file.name,
          mime,
          byte_size: file.size,
        },
      });
    try {
      if (signal.aborted)
        throw new DOMException("Upload cancelled", "AbortError");
      const { data, error } = await this.client.auth.getSession();
      if (error || !data.session)
        throw new Error("Sign in again before uploading.");
      await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open(
          "POST",
          `${config.supabaseUrl}/functions/v1/drive?action=upload&id=${encodeURIComponent(doc.id)}`,
        );
        xhr.setRequestHeader(
          "Authorization",
          `Bearer ${data.session.access_token}`,
        );
        xhr.setRequestHeader("apikey", config.supabasePublishableKey);
        xhr.setRequestHeader("Content-Type", mime);
        xhr.timeout = 160000;
        const abort = () => xhr.abort();
        signal.addEventListener("abort", abort, { once: true });
        const cleanup = () => signal.removeEventListener("abort", abort);
        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable)
            onProgress(Math.round((e.loaded / e.total) * 100));
        };
        xhr.onload = () => {
          cleanup();
          if (xhr.status >= 200 && xhr.status < 300) resolve();
          else {
            let message =
              "Upload failed. Check your connection or free storage allowance.";
            try {
              message = JSON.parse(xhr.responseText).message || message;
            } catch {}
            reject(normalizeError({ message, status: xhr.status }));
          }
        };
        xhr.onerror = () => {
          cleanup();
          reject(
            new Error("Upload connection lost. Retry when you are online."),
          );
        };
        xhr.ontimeout = () => {
          cleanup();
          reject(
            new Error(
              "Upload took too long. Check My uploads before retrying.",
            ),
          );
        };
        xhr.onabort = () => {
          cleanup();
          reject(new DOMException("Upload cancelled", "AbortError"));
        };
        xhr.send(file);
        if (signal.aborted) xhr.abort();
      });
      return doc.id;
    } catch (error) {
      // A disconnected request may still finish in Drive. Preserve its record
      // and private mapping so the uploader can verify or remove it safely.
      if (error.name === "AbortError") throw error;
      error.message +=
        " Check My uploads to finish or remove the incomplete record before uploading again. Processing can take up to five minutes.";
      throw normalizeError(error);
    }
  }
}
export async function createStore({ deferLocalSync = false } = {}) {
  if (Boolean(config.supabaseUrl) !== Boolean(config.supabasePublishableKey))
    throw new Error(
      "The site is not ready yet. Please try again later; the site owner needs to finish connecting it.",
    );
  const remote = config.supabaseUrl ? withOfflineFinance(await new RemoteStore().init()) : null;
  const local = createGuestPlans(DemoStore, { signIn: remote ? () => remote.signIn() : undefined });
  const session = createPlanningSession(remote, local);
  if (!deferLocalSync) await session.syncLocalPlans();
  return session;
}
