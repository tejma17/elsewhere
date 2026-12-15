import {escapeHtml as e,googlePlaceUrl,dateLabel} from '../public/js/domain.js';
import {transportMode} from '../public/js/transport.js';
import {tripPermissions} from '../public/js/trip-permissions.js';
import {icon} from '../public/js/icons.js';
import {pocketDetailFiles} from './pocket-itinerary.js';
import {sectionPocketDetails} from './pocket-layout-polish.js';

export function canEditPocketDetail(snapshot,user,{local=false}={}){
 return !snapshot._offline&&(local||globalThis.navigator?.onLine!==false)&&Boolean(user?.id&&snapshot.participants?.some(person=>person.active&&person.user_id===user.id))&&tripPermissions(snapshot,user).can_edit;
}
export function pocketDetailActions({places=[],mapLabel='View on Google Maps',editAction='',editId='',editLabel='Edit place',canEdit=false}={}){
 const place=places.find(Boolean);
 return `<div class="pocket-detail-actions">${place?`<a class="btn secondary" href="${e(googlePlaceUrl(place))}" target="_blank" rel="noopener noreferrer">${icon('external')} ${e(mapLabel)}</a>`:''}${canEdit&&editAction&&editId?`<button type="button" class="btn" data-action="${e(editAction)}" data-id="${e(editId)}">${icon('edit')} ${e(editLabel)}</button>`:''}</div>`;
}
export function mountPocketDetailSheet(form){
 form.closest?.('dialog')?.classList.add('pocket-detail-modal');
 // The original header X, Escape, focus and close lifecycle remain untouched.
 form.querySelector('.modal-actions>[data-action="close-modal"]')?.remove();
 sectionPocketDetails(form);
}
export function pocketTransportDetail(snapshot,id,kind='connection'){
 const entryById=value=>snapshot.entries.find(entry=>entry.id===value&&!entry.deleted),placeFor=entry=>snapshot.places.find(place=>place.id===entry?.place_id&&!place.deleted);
 const timing=(date,time,zone)=>[date&&dateLabel(date,{year:'numeric'}),time&&String(time).slice(0,5),zone].filter(Boolean).map(e).join(' · ')||'Not scheduled';
 if(kind==='entry'){
  const entry=entryById(id),place=placeFor(entry);if(!entry||place?.category!=='transport')return null;
  const notes=[...new Set([place.notes,entry.notes].filter(Boolean))];
  return {title:place.title,places:[place],editAction:'edit-entry',editId:entry.id,body:`<div class="pocket-transport-detail"><dl class="pocket-transport-dates"><div><dt>Departure</dt><dd>${timing(entry.date,entry.time,entry.departure_timezone||snapshot.trip.timezone)}</dd></div><div><dt>Arrival</dt><dd>${timing(entry.arrival_date,entry.arrival_time,entry.arrival_timezone||snapshot.trip.timezone)}</dd></div></dl>${notes.map(note=>`<p class="pocket-transport-note">${e(note)}</p>`).join('')}${pocketDetailFiles(snapshot,'place',place.id)}</div>`};
 }
 const leg=snapshot.transports?.find(row=>row.id===id&&!row.deleted);if(!leg)return null;
 const from=placeFor(entryById(leg.from_entry_id)),to=placeFor(entryById(leg.to_entry_id));
 return {title:leg.service||transportMode(leg.mode)[1],places:[to||from].filter(Boolean),mapLabel:to?'View arrival on Google Maps':'View departure on Google Maps',editAction:'edit-transport',editId:leg.id,body:`<div class="pocket-transport-detail"><p class="pocket-transport-endpoints"><strong>${e(from?.title||'Removed departure stop')}</strong><span aria-hidden="true"> → </span><strong>${e(to?.title||'Removed arrival stop')}</strong></p><dl class="pocket-transport-dates"><div><dt>Departure</dt><dd>${timing(leg.departure_date,leg.departure_time,leg.departure_timezone||snapshot.trip.timezone)}</dd></div><div><dt>Arrival</dt><dd>${timing(leg.arrival_date,leg.arrival_time,leg.arrival_timezone||snapshot.trip.timezone)}</dd></div></dl>${leg.notes?`<p class="pocket-transport-note">${e(leg.notes)}</p>`:''}${pocketDetailFiles(snapshot,'transport',leg.id)}</div>`};
}

// A child sheet temporarily detaches this map's original DOM. Reuse a live
// Leaflet map on return; retry only an initial mount paused during library load.
export function mountPocketDetailMap(form,map,mount){
 const refresh=()=>{
  if(!form.isConnected)return;
  if(map.map)map.map.invalidateSize({animate:false,pan:false});
  else void mount();
 };
 form.addEventListener('pocket-dialog-restored',refresh);
 void mount();
}
