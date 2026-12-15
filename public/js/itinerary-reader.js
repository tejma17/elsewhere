import { escapeHtml as e, dateLabel, itineraryDates, entryDayRole, googlePlaceUrl } from "./domain.js";
import { icon } from "./icons.js";
import { safeReadOnlyPath } from "./itinerary-links.js";
import { dayItinerary, transportStage, transportMode } from "./transport.js";
import { placeType,placeMarkerContent } from "./place-types.js";
import { TRIP_THEMES,tripTheme } from "./trip-context.js";

const pick = (value, keys) => Object.fromEntries(keys.filter(key => value?.[key] != null).map(key => [key,value[key]]));
// The full workspace uses this same allowlist for PDF export. No account,
// expense, invitation, document or private-file metadata enters the print page.
export function itineraryOnly(snapshot) {
  const entries = snapshot.entries.filter(entry => !entry.deleted && snapshot.places.some(place => place.id === entry.place_id && !place.deleted));
  const ids = new Set(entries.map(entry=>entry.id)), places = new Set(entries.map(entry=>entry.place_id));
  const trip = pick(snapshot.trip,["id","name","destinations","start_date","end_date","timezone","tags","maps_enabled"]);
  trip.appearance_theme=Object.hasOwn(TRIP_THEMES,snapshot.trip.appearance_theme||"")?snapshot.trip.appearance_theme:tripTheme(snapshot.trip);
  if (snapshot.trip.banner?.kind === "commons") trip.banner = pick(snapshot.trip.banner,["kind","url","source","artist","license","license_url","title"]);
  return {
    trip,
    days: (snapshot.days||[]).map(day=>pick(day,["date","timezone","notes"])),
    places: snapshot.places.filter(place=>places.has(place.id)).map(place=>pick(place,["id","title","category","notes","tags","lat","lng"])),
    entries: entries.map(entry=>pick(entry,["id","place_id","date","time","duration","notes","arrival_time","arrival_date","departure_timezone","arrival_timezone","visited","position"])),
    transports: (snapshot.transports||[]).filter(leg=>!leg.deleted && ids.has(leg.from_entry_id) && ids.has(leg.to_entry_id)).map(leg=>pick(leg,["id","from_entry_id","to_entry_id","mode","service","departure_date","departure_time","arrival_date","arrival_time","departure_timezone","arrival_timezone","notes"])),
  };
}
function safeWebUrl(value) {
  try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password ? url.href : ""; } catch { return ""; }
}
export function readerCover(trip) {
  const banner = trip.banner, url = banner?.kind === "commons" && safeWebUrl(banner.url);
  const allowed = url && ["upload.wikimedia.org","thumb.wikimedia.org"].includes(new URL(url).hostname);
  const source = safeWebUrl(banner?.source);
  return `<div class="reader-cover"><img src="${e(allowed ? url : "/assets/home-islands.jpg")}" alt="" fetchpriority="high"><div class="reader-cover-shade"></div><div class="reader-cover-copy"><span class="reader-eyebrow">THE ITINERARY</span><h1>${e(trip.name)}</h1><p>${icon("pin")}${e(trip.destinations)}</p><p>${icon("calendar")}${e(dateLabel(trip.start_date))} — ${e(dateLabel(trip.end_date,{year:"numeric"}))}<span>${e(trip.timezone)}</span></p>${(trip.tags||[]).length?`<div class="reader-tags">${trip.tags.map(tag=>`<span>${e(tag)}</span>`).join("")}</div>`:""}</div>${allowed ? `<small class="reader-cover-credit">${source?`<a href="${e(source)}" target="_blank" rel="noopener">${e(banner.artist||"Wikimedia Commons")} · ${e(banner.license||"")}</a>`:e(banner.artist||"Wikimedia Commons")}</small>`:""}</div>`;
}
const time = value => value ? String(value).slice(0,5) : "";
const notes = values => [...new Set(values.filter(Boolean))].map(value=>`<p class="reader-note">${e(value)}</p>`).join("");
export function readerBookingTargets(snapshot) {
  const s=itineraryOnly(snapshot), seen=new Set();
  return (Array.isArray(snapshot.booking_targets)?snapshot.booking_targets:[]).flatMap(target=>{
    const items=target?.kind==="place"?s.places:target?.kind==="transport"?s.transports:[];
    const key=`${target?.kind}:${target?.id}`;
    if(!items.some(item=>item.id===target?.id)||seen.has(key))return [];
    seen.add(key);return [{kind:target.kind,id:target.id}];
  });
}
function bookingButton(targets,kind,id,label) {
  return targets.some(target=>target.kind===kind&&target.id===id)?`<div class="reader-bookings"><button type="button" class="reader-booking" data-reader-booking-kind="${kind}" data-reader-booking-id="${e(id)}" aria-label="View ${label.toLowerCase()} attachments">${icon(kind==="transport"?"ticket":"file")}<span>${label}</span>${icon("lock")}</button></div>`:"";
}
function stop(s,entry,targets) {
  const place=s.places.find(place=>place.id===entry.place_id), type=placeType(place);
  return `<article class="reader-stop ${entry.visited?"reader-visited":""}" data-place="${e(place.id)}" style="--place-color:${type.color}"><span class="reader-stop-marker place-type-marker" data-place-type="${type.id}" style="--place-color:${type.color}" role="img" aria-label="${type.label}${entry.visited?" · Visited":""}" title="${type.label}">${placeMarkerContent(type,entry.visited)}</span><div class="reader-stop-copy"><div class="reader-stop-meta">${entry.time?`<time>${e(time(entry.time))}</time>`:""}<span class="place-kind-label" style="--place-color:${type.color}">${e(type.label)}</span>${entry.duration?`<span>${entry.duration} min</span>`:""}${entry.visited?"<span>Visited</span>":""}</div><h3>${e(place.title)}</h3>${notes([place.notes,entry.notes])}${(place.tags||[]).length?`<div class="reader-place-tags">${place.tags.map(tag=>`<span>${e(tag)}</span>`).join("")}</div>`:""}${bookingButton(targets,"place",place.id,"Attachment")}</div>${s.trip.maps_enabled&&Number.isFinite(place.lat)&&Number.isFinite(place.lng)?`<a class="reader-location" href="${e(googlePlaceUrl(place))}" target="_blank" rel="noopener" aria-label="Open ${e(place.title)} in Google Maps">${icon("map")}</a>`:""}</article>`;
}
function stay(s,entry,date,targets,role=entryDayRole(entry,date,"stays")) {
  const place=s.places.find(place=>place.id===entry.place_id);
  const label=!entry.date?"Stay idea":role==="end"?"Check-out":role==="continuing"?"Staying here":"Check-in";
  return `<article class="reader-stay" data-stay="${e(entry.id)}" data-stage="${role}">${icon("bed")}<div><span class="reader-stay-label">Stay · ${e(label)}${(role==="end"?entry.arrival_time:role==="start"?entry.time:"")?` · ${e(time(role==="end"?entry.arrival_time:entry.time))}`:""}</span><strong>${e(place.title)}</strong>${notes([place.notes,entry.notes])}${bookingButton(targets,"place",place.id,"Booking")}</div></article>`;
}
function journey(s,leg,date,targets) {
  const [,label,ic]=transportMode(leg.mode), stage=transportStage(leg,date);
  const placeAt=id=>s.places.find(place=>place.id===s.entries.find(entry=>entry.id===id)?.place_id)?.title||"Stop";
  const zone = leg.departure_timezone || s.trip.timezone, arrivalZone = leg.arrival_timezone || zone;
  return `<article class="reader-journey">${icon(ic)}<div><span class="reader-journey-label">Transport · ${e(label)}${stage==="continuing"?" · continuing":stage==="end"?" · arrival":""}</span><h3>${e(leg.service||label)}</h3><p class="reader-journey-route">${e(placeAt(leg.from_entry_id))} <span>→</span> ${e(placeAt(leg.to_entry_id))}</p><p class="reader-journey-time">${e(dateLabel(leg.departure_date))}${leg.departure_time?` · ${e(time(leg.departure_time))}`:""} ${e(zone)} <span>→</span> ${e(dateLabel(leg.arrival_date))}${leg.arrival_time?` · ${e(time(leg.arrival_time))}`:""} ${e(arrivalZone)}</p>${notes([leg.notes])}${bookingButton(targets,"transport",leg.id,"Ticket")}</div></article>`;
}
export function readerDays(snapshot,{bookingTargets=[]}={}) {
  const s=itineraryOnly(snapshot), dates=itineraryDates(s);
  if(s.entries.some(entry=>!entry.date))dates.push(null);
  return dates.map(date=>{
    const {entries,sequence,continuingStays}=dayItinerary(s,date);
    const stops=entries.filter(entry=>s.places.find(place=>place.id===entry.place_id)?.category!=="stays");
    const day=s.days.find(day=>day.date===date), number=date?1+Math.round((Date.parse(date)-Date.parse(s.trip.start_date))/86400000):null;
    const body=sequence.map(({kind,entry,leg,stage})=>kind==="transport"?journey(s,leg,date,bookingTargets):kind==="stay"?stay(s,entry,date,bookingTargets,stage):stop(s,entry,bookingTargets)).join("");
    const stayContext=continuingStays.length?`<section class="reader-stay-context" aria-label="Staying here">${continuingStays.map(entry=>stay(s,entry,date,bookingTargets,"continuing")).join("")}</section>`:"";
    return `<details class="reader-day" id="reader-day-${date||"unscheduled"}" open data-date="${date||"unscheduled"}"><summary><span class="reader-day-number"><small>${date?number<1||date>s.trip.end_date?"EXTRA":"DAY":"IDEAS"}</small>${date?String(number).padStart(2,"0"):"∞"}</span><div><h2>${date?e(dateLabel(date,{weekday:"long",month:"long"})):"Ideas for later"}</h2><p>${stops.length} ${stops.length===1?"stop":"stops"}${day?.timezone&&day.timezone!==s.trip.timezone?` · ${e(day.timezone)}`:""}</p></div>${icon("down")}</summary><div class="reader-day-content">${day?.notes?`<p class="reader-day-note">${e(day.notes)}</p>`:""}<div class="reader-day-route">${body||'<p class="reader-open-day">No stops scheduled.</p>'}</div>${stayContext}</div></details>`;
  }).join("");
}
export function readerPage(snapshot,{print=false,readOnlyPath="",origin=globalThis.location?.origin}={}) {
  const s=itineraryOnly(snapshot), dates=itineraryDates(s), pinned=!print&&s.trip.maps_enabled&&s.places.some(place=>Number.isFinite(place.lat)&&Number.isFinite(place.lng));
  // A shared PDF is the complete plan, independent of the travellers' progress.
  if(print)s.entries=s.entries.map(entry=>({...entry,visited:false}));
  const path=safeReadOnlyPath(readOnlyPath,origin), onlineUrl=path?new URL(path,origin).href:"";
  return `<header class="reader-topbar"><a class="brand" href="/" aria-label="elsewhere home"><img src="/assets/waypoint.svg" alt="" width="32" height="32"><span class="brand-word">elsewhere</span></a><span class="reader-mode">${icon("lock")}Read-only itinerary</span></header><main id="main" class="reader-workspace" data-travel-theme="${s.trip.appearance_theme}">${readerCover(s.trip)}<div class="reader-main"><div class="reader-toolbar"><div><h2>Day by day</h2><p>Places, stays and the journeys in between.</p></div>${print?"":`<div class="reader-actions"><button type="button" class="btn secondary sm" id="export-pdf">${icon("file")} Export PDF</button><button type="button" class="btn sm" id="request-join">Request to join</button></div>`}</div>${print&&onlineUrl?`<div class="pdf-online-link"><a class="pdf-itinerary-link" href="${e(onlineUrl)}" target="_blank" rel="noopener">Open read-only itinerary ↗</a><p>View the latest plan and map online.</p></div>`:""}${print?"":'<p id="join-status" class="reader-join-status" role="status"></p>'}${print?"":`<nav class="reader-day-nav" aria-label="Itinerary days">${dates.map((date,index)=>`<a href="#reader-day-${date}" data-reader-day="reader-day-${date}">Day ${1+Math.round((Date.parse(date)-Date.parse(s.trip.start_date))/86400000)}<span>${e(dateLabel(date,{month:"short",day:"numeric"}))}</span></a>`).join("")}</nav>`}<div class="reader-layout ${pinned?"has-map":""}"><section class="reader-days" aria-label="Day-by-day itinerary">${readerDays(s,{bookingTargets:print?[]:readerBookingTargets(snapshot)})}</section>${pinned?`<aside class="reader-map-panel map-panel"><div class="reader-map-heading"><h2>Your route</h2><label><span class="sr-only">Map day</span><select id="reader-map-day" aria-label="Map day"><option value="all">All days</option>${dates.map(date=>`<option value="${date}">Day ${1+Math.round((Date.parse(date)-Date.parse(s.trip.start_date))/86400000)}</option>`).join("")}</select></label></div><div id="reader-map"></div><p class="reader-map-note">Numbered pins show visit order. Dotted lines connect stops within each day; they are not calculated roads.</p><p id="reader-map-status" role="status" hidden></p></aside>`:""}</div><footer class="reader-footer"><span>elsewhere</span><p>A little structure. A lot of possibility.</p><span>Itinerary · ${e(dateLabel(s.trip.start_date,{year:"numeric"}))}</span></footer></div></main>`;
}
