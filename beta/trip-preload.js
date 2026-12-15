import {tripClock} from '../public/js/domain.js';

// One RLS-protected request for the visible day, including overnight stays and
// travel endpoints. Attachments, invitations and finance wait for the real RPC.
const place = 'place:places!entries_place_id_trip_id_fkey(*)';
export const pocketFirstDaySelect = `*,days(*),entries!entries_trip_id_fkey(*,${place}),transports!transports_trip_id_fkey(*,from_entry:entries!transports_from_entry_id_trip_id_fkey(*,${place}),to_entry:entries!transports_to_entry_id_trip_id_fkey(*,${place}))`;
export function pocketInitialDay(trip, now = new Date()) {
  const today = tripClock(trip, now).date;
  return today >= trip.start_date && today <= trip.end_date ? today : trip.start_date;
}
export function pocketDayPreview(row, metadata, date) {
  if (!row || row.id !== metadata.id) return null;
  const entries = new Map(), places = new Map();
  const add = value => {
    if (!value || value.deleted || value.trip_id !== row.id) return;
    const {place, ...entry} = value;
    if (place && !place.deleted && place.trip_id === row.id) {
      entries.set(entry.id, entry); places.set(place.id, place);
    }
  };
  row.entries?.forEach(add);
  const transports = (row.transports || []).filter(leg => !leg.deleted && leg.trip_id === row.id).map(({from_entry, to_entry, ...leg}) => {
    add(from_entry); add(to_entry); return leg;
  });
  const {days, entries: ignoredEntries, transports: ignoredTransports, invite: ignoredInvite, expenses: ignoredExpenses, documents: ignoredDocuments, participants: ignoredPeople, settlements: ignoredSettlements, history: ignoredHistory, ...trip} = row;
  return {
    trip: {...trip, total_minor: metadata.total_minor, _totalsLoading: metadata._totalsLoading},
    days: (days || []).filter(day => day.date === date), entries: [...entries.values()],
    places: [...places.values()], transports, participants: [], expenses: [],
    settlements: [], documents: [], document_links: [], checklist: [], requests: [],
    guests: [], history: [], invite: {code: '', enabled: false},
    _pocketPartial: true, _pocketDay: date, _loading: true,
  };
}
export async function readPocketFirstDay(store, trip, {now = new Date()} = {}) {
  if (!store.client || store.local || !globalThis.navigator?.onLine) return null;
  const date = pocketInitialDay(trip, now);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return null;
  const {data, error} = await store.client.from('trips').select(pocketFirstDaySelect)
    .eq('id', trip.id).eq('days.date', date).eq('entries.deleted', false)
    .lte('entries.date', date)
    .or(`date.eq.${date},arrival_date.gte.${date}`, {referencedTable: 'entries'})
    .eq('transports.deleted', false)
    .or(`departure_date.eq.${date},arrival_date.eq.${date},and(departure_date.lt.${date},arrival_date.gt.${date})`, {referencedTable: 'transports'})
    .abortSignal(AbortSignal.timeout(2500)).maybeSingle();
  if (error) throw error;
  return pocketDayPreview(data, trip, date);
}

// Private memory only: no new subscriptions, polling or persisted trip copies.
// Normal refreshes bypass this warm cache, so writes/realtime keep their usual
// authoritative conflict and permissions checks.
export function createPocketTripPreload({getStore, onPreview = () => {}, now = Date.now, readDay = readPocketFirstDay, ttl = 120000, priorityMs = 180} = {}) {
  const records = new Map();
  let owner = '', local = false, online = false, revision = 0, identityRevision = 0;
  const reset = () => { records.clear(); revision++; };
  const scope = () => {
    const store = getStore(), next = store?.user?.id || '', nextLocal = Boolean(store?.local), nextOnline = Boolean(globalThis.navigator?.onLine);
    if (next !== owner || nextLocal !== local || nextOnline !== online) {
      if(next !== owner || nextLocal !== local)identityRevision++;
      reset(); owner = next; local = nextLocal; online = nextOnline;
    }
    return store;
  };
  const valid = (id, record, stamp) => { scope(); return revision === stamp && records.get(id) === record; };
  // Connectivity can replace a pending opening with a usable offline read.
  // Discard the old response quietly, while retaining strict identity isolation.
  const scopeError = identityStamp => identityRevision !== identityStamp
    ? new Error('The signed-in account changed. Reopen the trip to continue.')
    : Object.assign(new Error('A newer trip refresh is being prepared.'), {kind:'pocket-superseded'});
  const entry = id => {
    let record = records.get(id);
    if (!record) {
      if (records.size >= 3) records.delete(records.keys().next().value);
      record = {full: null, partial: null, metadata: {}, at: 0, pending: null, epoch: 0, warming: null}; records.set(id, record);
    }
    return record;
  };
  const usable = record => record && now() - record.at < ttl;
  const peek = id => {
    scope(); const record = records.get(id);
    return usable(record) ? structuredClone(record.full || record.partial) : null;
  };
  const updateMetadata = trip => {
    scope(); const record = records.get(trip.id);
    if(record){record.metadata={total_minor:trip.total_minor,_totalsLoading:trip._totalsLoading};if(record.partial)record.partial.trip={...record.partial.trip,...record.metadata};}
  };
  const full = (id, record, options, stamp) => {
    const store = scope(), epoch = ++record.epoch, identityStamp = identityRevision;
    const pending = Promise.resolve().then(() => store.snapshot(id, options)).then(plan => {
      if (!valid(id, record, stamp)) {
        if(revision!==stamp)throw scopeError(identityStamp);
        const latest=records.get(id);if(latest?.pending)return latest.pending;if(latest?.full)return structuredClone(latest.full);
        const error=new Error('A newer trip refresh is being prepared.');error.kind='pocket-superseded';throw error;
      }
      if (record.epoch !== epoch) {
        if(record.pending && record.pending!==pending)return record.pending;
        if(record.full)return structuredClone(record.full);
        const error=new Error('A newer trip refresh is being prepared.');error.kind='pocket-superseded';throw error;
      }
      record.full = structuredClone(plan); record.partial = null; record.warming=null; record.at = now(); return plan;
    }).catch(error => {
      const current = valid(id, record, stamp);
      if(!current && revision!==stamp)throw scopeError(identityStamp);
      if (current && record.epoch === epoch) { record.full = null; record.partial = null; record.warming=null; record.at = 0; }
      throw error;
    }).finally(() => { if (record.pending === pending) record.pending = null; });
    record.pending = pending; return pending;
  };
  const load = (id, {reuse = false, ...options} = {}) => {
    scope(); const record = entry(id);
    if (reuse && record.pending) return record.pending.then(structuredClone);
    // The caller already painted peek() immediately. Revalidate its complete
    // cached screen in the background, including current access and roles.
    record.warming=null;return full(id, record, options, revision);
  };
  const warm = (trip, {onDay, opening = false} = {}) => {
    const store = scope();
    if (!owner || !trip?.id) return Promise.resolve(null);
    const record = entry(trip.id), stamp = revision, identityStamp = identityRevision;
    updateMetadata(trip);
    if (record.pending) return record.pending.then(structuredClone);
    if (usable(record) && record.full) return Promise.resolve(structuredClone(record.full));
    const token=record.warming=Symbol('day preload');
    const day = Promise.resolve().then(() => readDay(store, trip, {now: new Date(now())})).then(preview => {
      if (preview && valid(trip.id, record, stamp) && record.warming===token && !record.full) {
        record.partial = {...structuredClone(preview),trip:{...preview.trip,...record.metadata}}; record.at = now();
        onPreview(trip.id, structuredClone(record.partial)); onDay?.(structuredClone(record.partial));
      }
    }).catch(() => {});
    // Background preloads give the day response a head start. An explicit
    // opening starts both requests immediately and reuses the same full read.
    const headStart = opening ? Promise.resolve() : new Promise(resolve => { const timer = setTimeout(resolve, priorityMs); day.finally(() => { clearTimeout(timer); resolve(); }); });
    const pending = headStart.then(() => {
      if (!valid(trip.id, record, stamp)) throw scopeError(identityStamp);
      if(record.warming!==token){const error=new Error('A newer trip refresh is being prepared.');error.kind='pocket-superseded';throw error;}
      return full(trip.id, record, {cacheItinerary: true}, stamp);
    }).finally(()=>{if(record.pending===pending)record.pending=null;});
    record.pending = pending;
    return pending;
  };
  const invalidate=id=>{scope();const record=records.get(id);if(record){record.epoch++;record.warming=null;record.at=0;record.full=null;record.partial=null;record.pending=null;}};
  return {peek, load, warm, updateMetadata, invalidate, clear: reset};
}
