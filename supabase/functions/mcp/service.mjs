import { isTripAdmin, tripPermissions, requireTripAdmin } from "../../../public/js/trip-permissions.js";
import { themeGuide, tripCapabilities, personalActions } from "../../../mcp/trip-capabilities.mjs";
import { sharedItineraryPath } from "../../../public/js/itinerary-links.js";
import {
  datesBetween, validDate, tripClock, planEntryMove, validateEntrySchedule,
  currencyDigits, validateInrRate, tripCurrency, tripEntryRate, toMinor,
  convertMinor, splitExpense, allocateMinor, minorDecimal, tripAmount,
  sumMinor, balances, simplifyBalances, validateFile,
} from "../../../public/js/domain.js";
import { parseQuickPlan } from "../../../public/js/quick-plan.js";
import { normalizeChecklistItem, orderedChecklist } from "../../../public/js/checklist.js";
import { planPayload } from "../../../public/js/plan-payload.js";
import { validateTransport } from "../../../public/js/transport.js";
import { appError } from "../../../public/js/errors.js";
import { TRIP_THEMES, validateTripContext } from "../../../public/js/trip-context.js";
import { planningGuide, managementGuide, mcpWorkflow } from "../../../mcp/planning-guide.mjs";
import { planTripDiscovery } from "../../../mcp/planning-discovery.mjs";
import { pickTripCover, searchTripCovers } from "../../../mcp/trip-covers.mjs";
import { placeCoordinates, tripMapStatus } from "../../../mcp/place-coordinates.mjs";
import { attachmentTarget, documentAttachments, documentUploadTargets } from "../../../mcp/document-upload.mjs";
import { rpcProgress, sharePennyProgress } from "./progress.mjs";

const pick = (record, keys) => Object.fromEntries(keys.filter((key) => record?.[key] !== undefined).map((key) => [key, record[key]]));
const active = (rows = []) => rows.filter((row) => !row.deleted);
const tripKeys = ["id", "name", "destinations", "start_date", "end_date", "timezone", "currency", "display_currency", "display_inr_rate", "inr_rate", "tags", "maps_enabled", "approval_required", "archived", "version", "content_version", "destination_profile", "banner", "expense_provider", "sharepenny_group_id"];
const placeKeys = ["id", "title", "category", "notes", "tags", "lat", "lng", "version", "attachment_version"];
const entryKeys = ["id", "place_id", "date", "time", "duration", "notes", "position", "visited", "arrival_date", "arrival_time", "departure_timezone", "arrival_timezone", "version"];
const legKeys = ["id", "from_entry_id", "to_entry_id", "mode", "service", "departure_date", "departure_time", "arrival_date", "arrival_time", "departure_timezone", "arrival_timezone", "notes", "version", "attachment_version"];
const checklistKeys = ["id","title","notes","priority","position","completed","due_date","due_time","timezone","remind_before_minutes","remind_at","version"];
const docKeys = ["id", "filename", "kind", "date", "place_id", "private", "uploader_id", "mime", "byte_size", "version"];
const person = (p) => pick(p, ["user_id", "display_name", "active", "role", "version", "removed_at"]);
const requireValue = (value, message) => { if (value == null || value === "") throw new Error(message); return value; };
const zone = (value) => { try { new Intl.DateTimeFormat("en", { timeZone: value }).format(); } catch { throw new Error("Choose a valid IANA timezone, such as Asia/Kolkata."); } return value; };
const versioned = (record, version) => {
  if (!record || record.deleted) throw new Error("This item is no longer available. Read the trip again.");
  if (record.version !== version) throw Object.assign(new Error("This item changed. Read the latest version and review your edit."), { code: "40001" });
  return record;
};
const withinTrip = (date, trip) => {
  if (date != null && (!validDate(date) || date < trip.start_date || date > trip.end_date)) throw new Error("Choose a date within the trip, or leave it unscheduled.");
};
const toolName = Symbol("toolName");

export function createTripService({ supabase, user, siteUrl, resourceUrl, uploadUrl, findCovers = searchTripCovers,sharepennyApi,prepareDocument, progress = async () => {} }) {
  const origin = new URL(siteUrl).origin;
  const link = (trip) => `${origin}/trips/${encodeURIComponent(trip)}`;
  const rpc = async (name, args = {}) => {
    const { data, error } = await supabase.rpc(`ew_${name}`, args);
    if (error) throw appError(error, { action: name });
    if (rpcProgress[name]) await progress(rpcProgress[name]);
    return data;
  };
  const snapshot = (id) => rpc("snapshot", { p_trip: id });
  const sp=async(action,data={})=>{if(!sharepennyApi)throw new Error('Open Connections in elsewhere to connect SharePenny.');const result=await sharepennyApi(action,data);await progress(sharePennyProgress[action] || 'SharePenny step completed.');return result;};
  const spLedger=a=>sp('ledger',{trip_id:a.trip_id});
  const finish = (result, trip) => ({ ...result, ...(trip ? { trip_url: link(trip) } : {}), ...(result?.review_id ? { review_url: `${origin}/ai/review?request=${result.review_id}` } : {}) });
  const write = async (a, action, data, id = null, version = null) => {
    const result = await rpc("mcp_write", { p_operation: a.operation_id, p_action: action, p_trip: a.trip_id || null, p_data: { ...data, _mcp_tool: a[toolName], _mcp_arguments: a }, p_id: id ?? null, p_version: version ?? null });
    if (result?.error) throw new Error(typeof result.error === "string" ? result.error : "The trip could not be joined. Check the code and try again.");
    await progress(result?.review_id ? "Review prepared. Confirm it on the website to apply the action." : "The requested change was saved.");
    return finish(result, a.trip_id || (action === "create_trip" ? result.id : result.trip_id));
  };
  const moneyValue = (minor, trip) => ({ amount: minorDecimal(tripAmount(minor, trip), tripCurrency(trip)), currency: tripCurrency(trip), recorded_minor: String(minor), recorded_currency: trip.currency });
  const ledger = (s, includeDeleted = false) => ({
    trip: pick(s.trip, tripKeys), participants: s.participants.map(person),
    expenses: s.expenses.filter((x) => includeDeleted || !x.deleted).map((x) => ({ ...pick(x, ["id", "title", "date", "payer_id", "method", "split_input", "notes", "category", "version", "deleted", "original_minor", "currency", "rate", "base_minor"]), ...moneyValue(x.base_minor, s.trip), splits: x.splits.map((share) => ({ user_id: share.user_id, ...moneyValue(share.amount_minor, s.trip) })) })),
    settlements: s.settlements.filter((x) => includeDeleted || !x.deleted).map((x) => ({ ...pick(x, ["id", "from_id", "to_id", "date", "notes", "version", "deleted"]), ...moneyValue(x.amount_minor, s.trip) })),
  });
  const shareResult = (share, archived=false) => ({enabled:Boolean(share.enabled && !archived),sharing_version:share.version || 0,read_only_url:share.enabled && !archived ? new URL(sharedItineraryPath(share),origin).href : null,join_approval_required:true,private_sections_excluded:["documents","expenses","participants"]});
  const methods = {
    async get_sharepenny_connection(args){const status=await sp(args.trip_id?'membership':'connection',args.trip_id?{trip_id:args.trip_id}:{});return {...status,connection_url:args.trip_id?`${origin}/trips/${args.trip_id}?tab=expenses&connect_sharepenny=1`:`${origin}/connections`,note:'Sign in on SharePenny and join through the website. New Google sign-ins create an account. Existing named people and balances are kept; no credentials are handled in chat.'};},
    async sync_sharepenny_people(args){return {...await sp('sync_people',{trip_id:args.trip_id}),connection_url:`${origin}/trips/${args.trip_id}?tab=expenses&connect_sharepenny=1`};},
    async list_sharepenny_groups(){return sp('list_groups');},
    async create_sharepenny_group(a){requireTripAdmin(await snapshot(a.trip_id),user);const result=await sp('create_group',{trip_id:a.trip_id,operation_id:a.operation_id,name:a.name,kind:a.kind||'Trip',currency:a.currency||'INR',avatar:a.avatar||0});return {...result,link_url:`${link(a.trip_id)}?tab=expenses&sp_group=${encodeURIComponent(result.group.id)}`,note:'The SharePenny group was created. Open link_url to review people and permanently link it; the trip is not linked yet.'};},
    async link_sharepenny_group(a){const s=await snapshot(a.trip_id);if(s.trip.expense_provider!=='sharepenny')requireTripAdmin(s,user);const preview=await sp('preview_link',{trip_id:a.trip_id,group_id:a.group_id});return {group:preview.group,people:preview.people,review_url:`${link(a.trip_id)}?tab=expenses&sp_group=${encodeURIComponent(a.group_id)}`,note:'Nothing has been linked or matched. Initial linking requires a trip admin; matching an already-linked group requires its SharePenny admin. The person must review matching and confirm on the website.'};},
    async recover_sharepenny_group(a){requireTripAdmin(await snapshot(a.trip_id),user);const status=await sp('group_status',{trip_id:a.trip_id});if(!status.can_recover)throw new Error(status.message||'This group is active or its deletion cannot be verified.');return {...status,status:'needs_user_confirmation',review_url:`${link(a.trip_id)}?tab=expenses&sp_recover=1`,note:'Nothing changed. Open Expenses to confirm disconnecting this verified deleted/missing group. Its original data stays in SharePenny; no balances are moved or forgiven.'};},
    async get_trip_permissions(a) {return {...tripPermissions(await snapshot(a.trip_id),user),trip_url:link(a.trip_id)};},
    async set_member_role(a) {return write(a,"set_member_role",{role:a.role},a.user_id,a.expected_version);},
    async remove_trip_member(a) {return write(a,"prepare_member_removal",{},a.user_id,a.expected_version);},
    async list_trip_themes() { return {themes:Object.entries(TRIP_THEMES).map(([id,name])=>({id,name})),default:"classic",automatic_matching:false,instructions:themeGuide}; },
    async get_trip_capabilities() { return {tools:tripCapabilities,personal_steps:personalActions,themes:Object.entries(TRIP_THEMES).map(([id,name])=>({id,name}))}; },
    async set_trip_theme(a) {
      const s=await snapshot(a.trip_id);versioned(s.trip,a.expected_version);
      const previous=s.trip.destination_profile || {};
      const data=validateTripContext({destination_profile:{theme:a.theme,environments:previous.environments || [],label:previous.label || ""}});
      return finish(await rpc("save_trip_context",{p_trip:a.trip_id,p_version:a.expected_version,p_operation:a.operation_id,p_data:{...data,_mcp_tool:a[toolName],_mcp_arguments:a}}),a.trip_id);
    },
    async get_itinerary_share(a) { const s=await snapshot(a.trip_id);return shareResult(await rpc("itinerary_share",{p_trip:a.trip_id}),s.trip.archived); },
    async set_itinerary_sharing(a) {
      const result=await write(a,"set_itinerary_sharing",{enabled:a.enabled,rotate:Boolean(a.rotate),sharing_version:a.expected_sharing_version});
      return {...shareResult(result),trip_url:link(a.trip_id)};
    },
    async get_trip_people(a) {const s=await snapshot(a.trip_id);return {permissions:tripPermissions(s,user),participants:s.participants.map(person),contributor_requests:(s.requests || []).map(r=>pick(r,["id","display_name","status","created_at"])),guests:await rpc("trip_guests",{p_trip:a.trip_id}),note:"Guests are read-only and itinerary-only."};},
    async review_guest_request(a) {return write(a,"review_guest_request",{approve:a.approve},a.request_id);},
    async update_document(a) {
      const s=await snapshot(a.trip_id),old=versioned(s.documents.find(d=>d.id===a.document_id && d.status==="ready"),a.expected_version);
      if(old.uploader_id!==user.id)throw new Error("Only the uploader can edit this document.");
      const data={...pick(old,["filename","kind","date","place_id","private"]),...pick(a,["filename","kind","date","place_id","private"])};
      const result=await write(a,"update_document",data,old.id,old.version);
      return {document:pick(result.document,docKeys),trip_url:link(a.trip_id)};
    },
    async unlink_documents(a) {
      const s=await snapshot(a.trip_id),target=attachmentTarget(s,a.kind,a.target_id),kind=target.kind;
      if((target.attachment_version || 0)!==a.expected_attachment_version)throw new Error("These attachments changed. Read the trip again.");
      if(a.document_ids.some(id=>!s.documents.some(d=>d.id===id && d.status==="ready")))throw new Error("A document is unavailable or private.");
      const current=[...(s.document_links || []).filter(l=>l[kind==="place"?"place_id":"transport_id"]===target.id).map(l=>l.document_id),...(kind==="place"?s.documents.filter(d=>d.place_id===target.id && d.status==="ready").map(d=>d.id):[])];
      if(a.document_ids.some(id=>!current.includes(id)))throw new Error("One of these files is not attached to the selected item. Read its attachments again.");
      return write(a,"link_documents",{kind,document_ids:[...new Set(current)].filter(id=>!a.document_ids.includes(id))},target.id,a.expected_attachment_version);
    },
    async enable_invitation(a) {return write(a,"enable_invitation",{invitation_version:a.expected_invitation_version});},
    async plan_trip(a) {
      const current = a.trip_id ? await snapshot(a.trip_id) : null;
      return planTripDiscovery(a, current?.trip);
    },
    async get_planning_guide(a) {
      return { instructions: a.topic === "managing" ? managementGuide : planningGuide, ...(a.topic !== "managing" ? { saving_reference: mcpWorkflow } : {}), theme_instructions:themeGuide, capabilities: { live_travel_search: false, host_research_tools_needed: true, booking_or_payment_processing: false, exact_dates_optional_for_planning: true, create_trip_requires_dates: true } };
    },
    async list_trips(a) {
      let query = supabase.from("trips").select(tripKeys.join(",")).order("created_at", { ascending: false });
      if (a.archived !== undefined) query = query.eq("archived", a.archived);
      const offset = a.offset || 0, limit = a.limit || 30;
      const { data, error } = await query.range(offset, offset + limit - 1);
      if (error) throw appError(error);
      const totals = await rpc("trip_totals"),roles=await rpc("my_trip_roles");
      return { trips: data.map((t) => ({ ...t, my_role:roles[t.id] || "user", total: t.expense_provider==='sharepenny'?{provider:'sharepenny',note:'Use get_expenses for authorised live SharePenny totals.'}:moneyValue(totals[t.id] || 0, t), trip_url: link(t.id) })), offset, limit };
    },
    async get_trip(a) {
      const s = await snapshot(a.trip_id);
      return {
        permissions:tripPermissions(s,user),
        trip: { ...pick(s.trip, tripKeys), planning_brief: s.trip.planning_brief || {} }, days: s.days.map((d) => pick(d, ["date", "timezone", "notes", "version"])), participants: s.participants.map(person),
        places: active(s.places).map((p) => pick(p, placeKeys)), entries: active(s.entries).map((x) => pick(x, entryKeys)), map: tripMapStatus(s),
        checklist: orderedChecklist(s.checklist).map(item => pick(item,checklistKeys)),
        transports: active(s.transports).map((x) => pick(x, legKeys)), join_requests: (s.requests || []).map((r) => pick(r, ["id", "display_name", "status", "created_at"])), trip_url: link(a.trip_id),
        document_links: (s.document_links || []).filter(l => s.documents.some(d => d.id === l.document_id && d.status === "ready" && !d.private)).map(l => pick(l, ["document_id", "place_id", "transport_id"])),
        editing: {
          strategy: "Patch existing IDs; never delete/recreate the trip or reimport unchanged stops. Execute clearly requested edits without duplicate chat approval; host permissions still apply.",
          tools: { trip_details: "update_trip", place: "save_place", map_pin: "update_place_location", visit_or_stay: "save_stop", date_or_order: "move_stop", journey: "save_transport", day_notes: "save_day", expense: "save_expense", theme:"set_trip_theme", sharing:"set_itinerary_sharing", documents:"update_document", checklist:"save_checklist", checklist_order:"reorder_checklist" },
          versions: "Use each record's returned version. Omit fields to preserve them. For expenses, read get_expenses first. On conflict reread; do not overwrite another participant's work.",
        },
      };
    },
    async check_trip_map(a) {
      const s = await snapshot(a.trip_id);
      return { trip_id: a.trip_id, trip_url: link(a.trip_id), map: tripMapStatus(s) };
    },
    async create_trip(a) {
      datesBetween(a.start_date, a.end_date); zone(a.timezone);
      const currency = a.currency || "INR"; currencyDigits(currency);
      const rate = currency === "INR" ? "1" : validateInrRate(requireValue(a.inr_rate, "Provide a manual INR conversion rate for the selected currency."));
      await progress("Trip dates, timezone and currency validated. Selecting the cover photo.");
      const cover = a.cover_mode === "illustration" ? { status: "illustration" } : await pickTripCover(a.cover_keyword || a.destinations, findCovers, { tripName: a.name });
      await progress("Cover selection finished. Saving the new trip.");
      const result = await write(a, "create_trip", { name: a.name, destinations: a.destinations, start_date: a.start_date, end_date: a.end_date, timezone: a.timezone, currency, display_currency: currency, inr_rate: rate, display_inr_rate: rate, tags: a.tags || [], maps_enabled: a.maps_enabled ?? true, approval_required: true, archived: false, banner: cover.photo || {}, ...(a.theme ? {theme:a.theme} : {}) });
      return { ...result, cover };
    },
    async update_trip(a) {
      const s = await snapshot(a.trip_id), old = versioned(s.trip, a.expected_version);
      const data = { ...old, ...pick(a, ["name", "destinations", "start_date", "end_date", "timezone", "tags", "maps_enabled", "approval_required", "archived"]) };
      datesBetween(data.start_date, data.end_date); zone(data.timezone);
      const selected = a.currency || tripCurrency(old); currencyDigits(selected);
      data.display_currency = selected;
      if (selected === "INR") data.display_inr_rate = "1";
      else if (a.inr_rate !== undefined) {
        data.display_inr_rate = validateInrRate(a.inr_rate);
        if (selected === old.currency) data.inr_rate = data.display_inr_rate;
      } else if (selected !== tripCurrency(old)) data.display_inr_rate = selected === old.currency ? old.inr_rate : null;
      if (selected !== "INR" && !data.display_inr_rate) throw new Error("Provide the INR rate for the selected currency (1 unit = X INR).");
      let cover;
      if (a.cover_mode === "illustration") { data.banner = {}; cover = { status: "illustration" }; }
      else if (a.cover_keyword || a.cover_mode === "photo") {
        cover = await pickTripCover(a.cover_keyword || data.destinations, findCovers, { tripName: data.name });
        if (cover.photo) data.banner = cover.photo;
      }
      const result = await write(a, "update_trip", {...data,...(a.theme ? {theme:a.theme} : {})}, null, a.expected_version);
      return { ...result, ...(cover ? { cover } : {}) };
    },
    async import_itinerary(a) {
      const s = await snapshot(a.trip_id); versioned(s.trip, a.expected_version);
      if (Number(s.trip.content_version) !== a.expected_content_version) throw Object.assign(new Error("The itinerary changed. Read it again before importing."), { code: "40001" });
      const pins = new Map(a.stops.map((stop, index) => [stop.id || `s${index + 1}`, placeCoordinates(stop, stop.title)]));
      // Validate MCP coordinate pairs independently, then reattach by stop ID,
      // never by array position.
      const stops = a.stops.map(({ lat, lng, ...stop }) => stop);
      const draft = parseQuickPlan(JSON.stringify({ format: "elsewhere-plan-v2", stops, transports: a.transports || [], checklist:a.checklist || [] }), s.trip, { structuredOnly: true, fixedTripDates: true });
      for (const row of draft.rows) {
        Object.assign(row, pins.get(row.client_id));
        if (row.departure_timezone) zone(row.departure_timezone);
        if (row.category !== "stays" || row.arrival_date) validateEntrySchedule(row, row.category, s.trip.timezone);
      }
      const temp = { trip: s.trip, entries: draft.rows.map((r) => ({ id: r.client_id, place_id: r.client_id })), places: draft.rows.map((r) => ({ id: r.client_id, category: r.category })) };
      for (const leg of draft.transports) validateTransport({ ...leg, from_entry_id: leg.from, to_entry_id: leg.to }, temp);
      await progress(`Validated ${draft.rows.length} stops, ${draft.transports.length} journeys and ${draft.checklist.length} checklist items. Saving the plan together.`);
      const result = await write(a, "import_itinerary", { rows: planPayload(draft.rows), transports: draft.transports, checklist:draft.checklist, ...(a.theme ? {theme:a.theme} : {}), content_version: a.expected_content_version }, null, a.expected_version);
      const unlocated = draft.rows.filter(row => row.lat == null || row.lng == null).map(row => ({ id: row.client_id, title: row.title }));
      return { ...result, stops_added: draft.rows.length, journeys_added: draft.transports.length, checklist_added:draft.checklist.length, warnings: draft.warnings,
        map: { enabled: s.trip.maps_enabled, located_stops: draft.rows.length - unlocated.length, unlocated_stops: unlocated },
        map_note: !s.trip.maps_enabled ? "Coordinates were retained, but this trip's map is disabled. Enable it with update_trip if requested." : unlocated.length ? "Provided coordinates were saved as map pins. Resolve the listed unlocated stops using exact place search, then correct their saved place IDs with update_place_location and verified lat/lng; do not reimport the itinerary." : "Every imported stop has a saved map pin. Open the trip to see its day-by-day route." };
    },
    async get_checklist(a) {
      const s=await snapshot(a.trip_id), items=orderedChecklist(s.checklist).map(item=>pick(item,checklistKeys));
      return { items, completed:items.filter(item=>item.completed).length, remaining:items.filter(item=>!item.completed).length, trip_timezone:s.trip.timezone, notifications:"Reminder dates are shared; each participant must enable notifications on their device. No notification credentials are exposed.", trip_url:`${link(a.trip_id)}?tab=checklist` };
    },
    async save_checklist(a) {
      const s=await snapshot(a.trip_id), old=a.task_id ? versioned((s.checklist || []).find(item=>item.id===a.task_id),a.expected_version) : null;
      const fields=normalizeChecklistItem({...old,...pick(a,["title","notes","priority","completed","due_date","due_time","timezone","remind_before_minutes"])},s.trip.timezone);
      return write(a,"save_checklist",fields,old?.id || null,old?.version || null);
    },
    async reorder_checklist(a) {
      const s=await snapshot(a.trip_id), current=orderedChecklist(s.checklist);
      if(a.rows.length!==current.length || new Set(a.rows.map(row=>row.id)).size!==current.length) throw new Error("Include all current checklist items once, in the new order.");
      a.rows.forEach(row=>versioned(current.find(item=>item.id===row.id),row.version));
      return write(a,"reorder_checklist",{rows:a.rows});
    },
    async save_place(a) {
      const s = await snapshot(a.trip_id), old = a.place_id ? versioned(s.places.find((p) => p.id === a.place_id), a.expected_version) : null;
      const data = { title: "", category: "other", notes: "", tags: [], lat: null, lng: null, ...old, ...pick(a, ["title", "category", "notes", "tags"]), ...placeCoordinates(a, a.title || old?.title), address: "", link: "" };
      requireValue(data.title.trim(), "Give the place a proper name.");
      return write(a, "save_place", pick(data, ["title", "category", "notes", "tags", "lat", "lng", "address", "link"]), old?.id, old?.version);
    },
    async update_place_location(a) {
      requireValue(a.place_id, "Choose an existing place from the trip first.");
      requireValue(a.expected_version, "Read the place's latest version before correcting its pin.");
      const pin = placeCoordinates(a);
      if (pin.lat == null || pin.lng == null) throw new Error("Provide both verified latitude and longitude to set this place's map pin.");
      return methods.save_place({ ...a, ...pin });
    },
    async save_trip_context(a) {
      const data = validateTripContext(pick(a, ["destination_profile", "planning_brief"]));
      const result = await rpc("save_trip_context", { p_trip: a.trip_id, p_version: a.expected_version, p_operation: a.operation_id, p_data: { ...data, _mcp_tool: a[toolName], _mcp_arguments: a } });
      return finish(result, a.trip_id);
    },
    async save_stop(a) {
      const s = await snapshot(a.trip_id), old = a.entry_id ? versioned(s.entries.find((x) => x.id === a.entry_id), a.expected_version) : null;
      const data = { date: null, time: null, duration: null, notes: "", visited: false, position: Math.max(0, ...s.entries.map((x) => x.position || 0)) + 1, arrival_date: null, arrival_time: null, departure_timezone: "", arrival_timezone: "", ...old, ...pick(a, ["place_id", "date", "time", "duration", "notes"]) };
      const place = s.places.find((p) => p.id === data.place_id && !p.deleted);
      if (!place) throw new Error("Choose an existing saved place from this trip first.");
      if (a.checkout_date !== undefined) data.arrival_date = a.checkout_date;
      if (a.checkout_time !== undefined) data.arrival_time = a.checkout_time;
      if (a.timezone !== undefined) data.departure_timezone = data.arrival_timezone = zone(a.timezone);
      withinTrip(data.date, s.trip);
      if (place.category !== "stays" || data.arrival_date) validateEntrySchedule(data, place.category, s.trip.timezone);
      if (!data.date && (data.time || data.arrival_date || data.arrival_time)) throw new Error("Assign a day before adding visit times or a checkout.");
      return write(a, "save_stop", data, old?.id, old?.version);
    },
    async move_stop(a) {
      const s = await snapshot(a.trip_id); versioned(s.entries.find((x) => x.id === a.entry_id), a.expected_version);
      const move = planEntryMove(s, a.entry_id, a.date, a.before_entry_id || null);
      if (!move) return { status: "unchanged", trip_url: link(a.trip_id) };
      return write(a, "move_stop", move, a.entry_id, a.expected_version);
    },
    async mark_visited(a) {
      const s = await snapshot(a.trip_id), old = versioned(s.entries.find((x) => x.id === a.entry_id), a.expected_version);
      return write(a, "save_stop", { ...old, visited: a.visited }, old.id, old.version);
    },
    async save_transport(a) {
      const s = await snapshot(a.trip_id), old = a.transport_id ? versioned(s.transports.find((x) => x.id === a.transport_id), a.expected_version) : null;
      const data = { mode: "other", service: "", departure_time: null, arrival_time: null, notes: "", ...old, ...pick(a, ["from_entry_id", "to_entry_id", "mode", "service", "departure_date", "arrival_date", "departure_time", "arrival_time", "departure_timezone", "arrival_timezone", "notes"]) };
      const from = s.entries.find((x) => x.id === data.from_entry_id && !x.deleted), to = s.entries.find((x) => x.id === data.to_entry_id && !x.deleted);
      const fromStay = s.places.find((p) => p.id === from?.place_id)?.category === "stays";
      data.departure_date ||= (fromStay ? to?.date : from?.date) || to?.date;
      data.arrival_date ||= to?.date || data.departure_date;
      data.departure_timezone ||= s.days.find((d) => d.date === data.departure_date)?.timezone || s.trip.timezone;
      data.arrival_timezone ||= s.days.find((d) => d.date === data.arrival_date)?.timezone || s.trip.timezone;
      zone(data.departure_timezone); zone(data.arrival_timezone); validateTransport(data, s);
      return write(a, "save_transport", data, old?.id, old?.version);
    },
    async save_day(a) {
      const s = await snapshot(a.trip_id), old = versioned(s.days.find((d) => d.date === a.date), a.expected_version);
      return write(a, "save_day", { date: a.date, timezone: zone(a.timezone || old.timezone), notes: a.notes ?? old.notes }, null, old.version);
    },
    async get_expenses(a) { const s=await snapshot(a.trip_id);if(s.trip.expense_provider==='sharepenny'){const data=await spLedger(a);return {...data,expenses:data.expenses.filter(x=>a.include_deleted||!x.deleted),settlements:data.settlements.filter(x=>a.include_deleted||!x.deleted),note:'SharePenny owns this ledger. Integer amounts are minor units (100 = 1 currency unit). Use the group currency unless correcting a record in its original currency. People use SharePenny person IDs; matches maps Elsewhere participant IDs. Equal splits only; imported net balances remain unchanged.'};}return ledger(s,a.include_deleted); },
    async save_expense(a) {
      const s = await snapshot(a.trip_id);
      if(s.trip.expense_provider==='sharepenny'){
        const data=await spLedger(a),old=a.expense_id?versioned(data.expenses.find(x=>x.id===a.expense_id),a.expected_version):null;
        if(a.method&&a.method!=='equal')throw new Error('Linked SharePenny groups currently support equal splits. Exact and percentage splits must not be converted silently.');
        const currency=a.currency||old?.currency||data.group.currency;
        if(!['INR','USD','EUR','GBP','CAD','AUD','SGD','AED','CHF','NZD'].includes(currency))throw new Error('Choose a supported SharePenny currency.');
        const participants=a.shares?a.shares.map(x=>x.user_id):old?.participants;
        if(!participants?.length)throw new Error('Choose the SharePenny people sharing this expense.');
        const cat={food:'Food & drinks',groceries:'Groceries',transport:'Transport',stay:'Hotel & stay',accommodation:'Hotel & stay',shopping:'Shopping',activities:'Entertainment',uncategorised:'Other'};
        const result=await sp('save_expense',{trip_id:a.trip_id,operation_id:a.operation_id,record_id:old?.id,expected_version:old?.version,data:{description:a.title??old?.description,amount:a.amount!==undefined?toMinor(a.amount,currency):old?.amount,currency,payer:a.payer_id||old?.payer,participants,date:a.date||old?.date||tripClock(s.trip).date,notes:a.notes??old?.notes??'',category:a.sharepenny_category||cat[a.category]||old?.category||'Other'}});
        return {...result,provider:'sharepenny',history_preserved:true,trip_url:link(a.trip_id)};
      }
      const old = a.expense_id ? versioned(s.expenses.find((x) => x.id === a.expense_id), a.expected_version) : null;
      const shown = tripCurrency(s.trip), amount = a.amount ?? (old ? minorDecimal(tripAmount(old.base_minor, s.trip), shown) : null);
      requireValue(amount, "Provide the expense amount in the trip currency.");
      const entered = toMinor(amount, shown), unchanged = old && (a.amount === undefined || entered === tripAmount(old.base_minor, s.trip));
      const original_minor = unchanged ? old.original_minor : entered, currency = unchanged ? old.currency : shown, rate = unchanged ? old.rate : tripEntryRate(s.trip);
      const base_minor = unchanged ? old.base_minor : convertMinor(original_minor, currency, s.trip.currency, rate);
      const method = a.method || old?.method || "equal";
      const payer_id = a.payer_id || old?.payer_id;
      if (!s.participants.some((p) => p.user_id === payer_id)) throw new Error("Choose the participant who paid this expense.");
      let split_input;
      if (a.shares) {
        if (new Set(a.shares.map((x) => x.user_id)).size !== a.shares.length) throw new Error("Include each participant only once in the split.");
        if (a.shares.some((x) => !s.participants.some((p) => p.user_id === x.user_id))) throw new Error("A split participant does not belong to this trip.");
        split_input = Object.fromEntries(a.shares.map((x) => [x.user_id, method === "equal" ? "1" : requireValue(x.value, "Provide each exact share or percentage.")]));
        if (method === "exact") {
          const shares = splitExpense(entered, method, split_input, shown);
          split_input = Object.fromEntries(allocateMinor(base_minor, Object.fromEntries(shares.map((x) => [x.user_id, x.amount_minor]))).map((x) => [x.user_id, minorDecimal(x.amount_minor, s.trip.currency)]));
        }
      } else if (old && method === old.method && (a.amount === undefined || unchanged || method !== "exact")) split_input = old.split_input;
      else throw new Error("Choose the people sharing this expense and provide their shares.");
      splitExpense(base_minor, method, split_input, s.trip.currency);
      const title = requireValue(a.title ?? old?.title, "Describe the expense.");
      const data = { title, payer_id, date: a.date || old?.date || tripClock(s.trip).date, notes: a.notes ?? old?.notes ?? "", category: a.category || old?.category || "uncategorised", original_minor, currency, rate, base_currency: s.trip.currency, base_minor, method, split_input, finance_epoch: s.trip.finance_epoch || 0 };
      const result = await write(a, "save_expense", data, old?.id || a.operation_id, old?.version);
      return { ...result, amount: moneyValue(base_minor, s.trip), history_preserved: true };
    },
    async record_settlement(a) {
      const s = await snapshot(a.trip_id);
      if(s.trip.expense_provider==='sharepenny'){
        const data=await spLedger(a),currency=a.currency||data.group.currency;
        return {...await sp('record_settlement',{trip_id:a.trip_id,operation_id:a.operation_id,data:{from:a.from_id,to:a.to_id,amount:toMinor(a.amount,currency),currency,date:a.date||tripClock(s.trip).date,notes:a.notes||''}}),provider:'sharepenny',trip_url:link(a.trip_id)};
      }
      if (a.from_id === a.to_id || [a.from_id, a.to_id].some((id) => !s.participants.some((p) => p.user_id === id))) throw new Error("Choose two different trip participants.");
      const original = toMinor(a.amount, tripCurrency(s.trip)), amount_minor = convertMinor(original, tripCurrency(s.trip), s.trip.currency, tripEntryRate(s.trip));
      return write(a, "record_settlement", { from_id: a.from_id, to_id: a.to_id, amount_minor, base_currency: s.trip.currency, finance_epoch: s.trip.finance_epoch || 0, date: a.date || tripClock(s.trip).date, notes: a.notes || "" }, a.operation_id);
    },
    async get_balances(a) {
      const s = await snapshot(a.trip_id);
      if(s.trip.expense_provider==='sharepenny'){const data=await spLedger(a);return {provider:'sharepenny',group:data.group,matches:data.matches,balances:data.balances,currencies:data.currencies,suggested_transfers:data.transfers,note:'Values are exact integer minor units. Currencies stay separate. Suggestions do not record payments.'};}
      const net = balances(s.expenses, s.settlements, s.participants);
      return { trip: pick(s.trip, tripKeys), participants: s.participants.map(person), balances: Object.entries(net).map(([user_id, minor]) => ({ user_id, ...moneyValue(minor, s.trip) })), suggested_transfers: simplifyBalances(net).map((t) => ({ from_id: t.from_id, to_id: t.to_id, ...moneyValue(t.amount_minor, s.trip) })), note: "Suggestions only. No money was sent or settlement recorded. Positive balances are owed money; negative balances owe money. Selected-currency display may round; recorded minor units reconcile exactly." };
    },
    async get_spending_summary(a) {
      const s = await snapshot(a.trip_id);
      if(s.trip.expense_provider==='sharepenny'){const data=await spLedger(a);return {provider:'sharepenny',totals:data.totals,currencies:data.currencies,expense_count:data.expenses.filter(x=>!x.deleted).length,note:'Totals are minor units per currency, never combined across currencies.'};}
      const expenses = active(s.expenses);
      const group = (key) => [...new Set(expenses.map((x) => x[key] || "uncategorised"))].sort().map((label) => ({ [key]: label, ...moneyValue(sumMinor(expenses.filter((x) => (x[key] || "uncategorised") === label).map((x) => x.base_minor)), s.trip) }));
      return { total: moneyValue(sumMinor(expenses.map((x) => x.base_minor)), s.trip), by_day: group("date"), by_category: group("category"), expense_count: expenses.length };
    },
    async get_expense_history(a) {
      if((await snapshot(a.trip_id)).trip.expense_provider==='sharepenny')return {provider:'sharepenny',...await sp('history',{trip_id:a.trip_id,record_id:a.record_id})};
      const rows = await rpc("finance_history", { p_trip: a.trip_id, p_entity: a.record_id || null });
      return { events: rows.slice(0, a.limit || 30).map((r) => pick(r, ["id", "entity", "entity_id", "action", "actor_id", "created_at", "before_data", "after_data"])) };
    },
    async list_documents(a) {
      const s = await snapshot(a.trip_id);
      return { documents: s.documents.filter((d) => d.status === "ready" && (!a.kind || d.kind === a.kind) && (!d.private || a.include_my_private && d.uploader_id === user.id)).map((d) => ({ ...pick(d, docKeys), attachments: documentAttachments(s, d.id) })), open_url: link(a.trip_id), note: "Use read_trip_document to read relevant shared file contents in the background for the requested task. Open Documents only for a user-requested preview/download. No reading preparation or extra read permission is needed; credentials stay private." };
    },
    async read_trip_document(a) {
      const section={p_trip:a.trip_id,p_document:a.document_id,p_offset:a.offset??0,p_limit:a.limit??12000};
      const readable=value=>({...value,page_count_known:value.pages!==null,empty:value.total_characters===0,note:value.note+(value.method==='drive'?' Text was read in the background using Google Drive conversion/OCR; the source page count is unknown.':'')+' An empty result is not evidence of an amount or payment.'});
      const result=await rpc('read_document_text',section);
      if(result.status==='ready')return readable(result);
      const prepared=await rpc('begin_document_read',{p_trip:a.trip_id,p_document:a.document_id});
      if(!prepareDocument)throw new Error('Background document reading is unavailable. Please retry shortly.');
      await progress("Document access checked. Extracting its text in the background.");
      try{await prepareDocument(prepared.read_token);}
      catch(error){
        // A concurrent read may have prepared the same file and consumed this
        // capability. Recheck as the caller before reporting a recoverable failure.
        const fresh=await rpc('read_document_text',section);
        if(fresh.status==='ready')return readable(fresh);
        throw error;
      }
      const ready=await rpc('read_document_text',section);
      if(ready.status!=='ready')throw new Error('The document changed while being read. Retry with its current details.');
      await progress("Document text is ready.");
      return readable(ready);
    },
    async upload_document(a) {
      const s = await snapshot(a.trip_id), target = attachmentTarget(s, a.target_kind, a.target_id);
      const url = new URL(`${origin}/ai/upload`);
      url.searchParams.set("trip", a.trip_id);
      if (target) { url.searchParams.set("target_kind", target.display_kind); url.searchParams.set("target", target.id); }
      if (a.private) url.searchParams.set("private", "1");
      if (a.kind) url.searchParams.set("kind", a.kind);
      const context = { trip_id: a.trip_id, trip_name: s.trip.name, target_kind: target?.display_kind || null, target_id: target?.id || null, target_title: target?.title || "Trip documents", kind: a.kind || (target?.display_kind === "transport" ? "tickets" : target?.display_kind === "stay" ? "bookings" : "other"), private: Boolean(a.private), upload_url: url.href, trip_start_date: s.trip.start_date, trip_end_date: s.trip.end_date, targets: documentUploadTargets(s) };
      return { status: "choose_file", trip_name: s.trip.name, target: target?.title || "Trip documents", upload_url: url.href, note: "Use the inline upload panel if your AI supports MCP Apps; otherwise open upload_url. Choose a file and upload it to your own Google Drive. It is not uploaded yet.", _meta: { upload_context: context, ...(a.file ? { source_file: a.file } : {}) } };
    },
    async begin_document_upload(a) {
      validateFile({ name: `upload.${({ "application/pdf":"pdf", "image/png":"png", "image/jpeg":"jpg", "application/vnd.openxmlformats-officedocument.wordprocessingml.document":"docx" })[a.mime]}`, type: a.mime, size: a.byte_size });
      const s = await snapshot(a.trip_id), target = attachmentTarget(s, a.target_kind, a.target_id);
      const data = { filename: a.filename, mime: a.mime, byte_size: a.byte_size, kind: a.kind, private: Boolean(a.private), date: a.date || null };
      const result = await rpc("mcp_begin_document_upload", { p_operation: a.operation_id, p_trip: a.trip_id, p_data: data, p_kind: target?.kind || null, p_target: target?.id || null });
      const { upload_token, ...publicResult } = result;
      return { ...publicResult, trip_url: link(a.trip_id), ...(upload_token ? { _meta: { upload_token, upload_endpoint: uploadUrl || new URL("/functions/v1/mcp-upload", resourceUrl).href } } : {}) };
    },
    async link_documents(a) {
      const s = await snapshot(a.trip_id), target = attachmentTarget(s, a.kind, a.target_id), kind = target.kind;
      if (!target || (target.attachment_version || 0) !== a.expected_attachment_version) throw new Error("These attachments changed. Read the trip again before adding files.");
      const current = (s.document_links || []).filter((l) => l[kind === "place" ? "place_id" : "transport_id"] === target.id).map((l) => l.document_id);
      if (kind === "place") current.push(...s.documents.filter((d) => d.place_id === target.id && d.status === "ready").map((d) => d.id));
      const document_ids = [...new Set([...current, ...a.document_ids])];
      if (document_ids.length > 12) throw new Error("A place or journey can have up to 12 attached documents.");
      return write(a, "link_documents", { kind, document_ids }, target.id, a.expected_attachment_version);
    },
    async get_invitation(a) {
      const invite = await rpc("invitation", { p_trip: a.trip_id });
      return { enabled: invite.enabled, invitation_version:invite.version, code: invite.code, join_url: invite.enabled ? `${origin}/join?code=${encodeURIComponent(invite.code)}` : null, note: "No invitation was sent." };
    },
    async join_trip(a) { return write(a, "join_trip", { code: a.code.toUpperCase() }); },
    async review_join_request(a) { return write(a, "review_join_request", { approve: a.approve }, a.request_id); },
    async prepare_removal(a) {
      const s = await snapshot(a.trip_id);
      if(s.trip.expense_provider==='sharepenny'&&['expenses','settlements'].includes(a.kind)){
        if(!['remove_record','restore_record'].includes(a.action))throw new Error('Choose the exact SharePenny expense or settlement to review.');
        requireTripAdmin(s,user);
        const data=await spLedger(a),row=data[a.kind].find(x=>x.id===a.record_id);
        if(!data.can_delete||!row||row.version!==a.expected_version)throw new Error('Read the current SharePenny record and check your admin permissions before reviewing this action.');
        return {status:'needs_review',review_url:`${link(a.trip_id)}?tab=expenses&sp_review=${encodeURIComponent(row.id)}&sp_kind=${a.kind}&sp_version=${row.version}&sp_delete=${a.action==='remove_record'?'1':'0'}`,note:'Nothing changed. Open the website to review and confirm the SharePenny removal or restoration yourself.'};
      }
      if (["remove_record", "restore_record"].includes(a.action) && (!a.kind || !a.record_id || !a.expected_version)) throw new Error("Choose the exact record and its current version first.");
      const result = await write(a, "prepare_removal", { action: a.action, kind: a.kind || null, invitation_version: s.invite?.version || null }, a.record_id || null, a.expected_version || null);
      return { ...result, note: "Nothing has been removed or reversed. Open review_url, sign in with the same Google account and confirm the change yourself. The review expires in 15 minutes and rejects intervening edits." };
    },
    async get_request_status(a) {
      if(a.trip_id&&(await snapshot(a.trip_id)).trip.expense_provider==='sharepenny')return sp('operation_status',{trip_id:a.trip_id,operation_id:a.operation_id});
      const receipt = await rpc("mcp_receipt", { p_operation: a.operation_id });
      return finish(Object.keys(receipt).length ? receipt : await rpc("mcp_document_upload_status", { p_operation: a.operation_id }));
    },
  };
  return {
    async call(name, args) {
      try {
        await progress(`Starting ${name.replaceAll("_", " ")}.`);
        await rpc("mcp_reserve");
        const administration=["set_member_role","remove_trip_member","set_itinerary_sharing","review_join_request","review_guest_request","enable_invitation","unlink_documents"].includes(name)
          || name==="prepare_removal" && args.action!=="leave_trip"
          || name==="update_trip" && (args.archived!==undefined || args.approval_required!==undefined);
        if(administration){requireTripAdmin(await snapshot(args.trip_id),user);await progress("Your trip admin role was verified.");}
        let data;
        if (args.operation_id && name !== "get_request_status") {
          const receipt = await rpc("mcp_receipt", { p_operation: args.operation_id, p_tool: name, p_arguments: args });
          if (Object.keys(receipt).length) { data = finish(receipt, args.trip_id || (name === "create_trip" ? receipt.id : receipt.trip_id)); await progress("Found the saved result of this request; no duplicate change was made."); }
        }
        data ??= await methods[name]({ ...args, [toolName]: name });
        // Report current coverage on new saves and receipt retries alike. A
        // follow-up read failure must not disguise a successfully committed save.
        if (["import_itinerary", "save_place", "update_place_location", "save_stop"].includes(name)) {
          try {
            const map = tripMapStatus(await snapshot(args.trip_id));
            await progress(map.follow_up_required ? "Map coverage checked. Some places still need verified locations." : "Map coverage checked.");
            data = { ...data, map: { ...data.map, ...map }, map_note: map.next_action,
              workflow_status: map.follow_up_required ? "saved_with_missing_pins" : map.enabled ? "saved" : "saved_map_disabled" };
          } catch {
            data = { ...data, workflow_status: "saved_map_check_required", map: { status: "check_required", follow_up_required: true,
              check_tool: "check_trip_map", check_arguments: { trip_id: args.trip_id },
              next_action: "The change was saved, but map coverage could not be checked. Do not repeat the save. Call check_trip_map before reporting the plan complete." },
              map_note: "Saved successfully. The final map check is still required; do not repeat this write." };
          }
        }
        if (name === "set_itinerary_sharing" && data.sharing_version === undefined) data={...shareResult(data),trip_url:link(args.trip_id)};
        // Count completed tool activity without prompts/arguments. Database saves
        // also record their feature atomically; operation retries deduplicate.
        const usageFeature=['plan_trip','get_planning_guide'].includes(name)?'ai_planning':name!=='get_request_status'?'mcp_read':null;
        if(usageFeature){
          const usageTask=Promise.resolve(supabase.rpc('ew_usage_mcp',{p_feature:usageFeature,p_operation:args.operation_id||null})).catch(()=>{});
          globalThis.EdgeRuntime?.waitUntil?.(usageTask);
        }
        const { _meta, ...publicData } = data;
        await progress(publicData.workflow_status === "saved_map_check_required" ? "Saved. The final map check still needs to be retried; do not repeat the save." : `Finished ${name.replaceAll("_", " ")}.`);
        return { content: [{ type: "text", text: JSON.stringify(publicData) }], structuredContent: publicData, ...(_meta ? { _meta } : {}) };
      } catch (error) {
        const safe = appError(error);
        await progress("This step could not finish. Check the returned error before retrying a change.");
        return { isError: true, content: [{ type: "text", text: safe.message }], structuredContent: { error: safe.message, kind: safe.kind, retry: safe.kind === "network" ? "Check get_request_status before retrying writes. Reuse the original operation_id and arguments." : "Review the current details before trying again." }, ...(safe.kind === "auth" && resourceUrl ? { _meta: { "mcp/www_authenticate": [`Bearer resource_metadata="${resourceUrl}/oauth-protected-resource", error="invalid_token", error_description="Reconnect elsewhere to continue."`] } } : {}) };
      }
    },
  };
}
