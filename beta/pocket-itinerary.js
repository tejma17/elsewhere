// Pocket's compact reading order, over the original versioned trip records.
// This module changes presentation only. Existing action names and drag nodes
// remain attached to their original entry/document identifiers.
import {dateLabel,escapeHtml as e} from '../public/js/domain.js';
import {dayItinerary,linkedDocuments} from '../public/js/transport.js';
import {icon} from '../public/js/icons.js';
import {refineItineraryWeather} from './itinerary-weather.js';
import {refinePocketLayout} from './pocket-layout-polish.js';
import {refineItineraryAI} from './itinerary-ai.js';

const dayKey=date=>date&&date!=='unscheduled'?date:null;
const stageLabel=stage=>stage==='end'?'Check-out':stage==='continuing'?'Staying':'Check-in';
const notesFor=(entry,place)=>[...new Set([place?.notes,entry?.notes].map(value=>String(value||'').trim()).filter(Boolean))].join(' · ');

/** The raw entry/place references are retained, including separate hotel changes. */
export function getPocketDayStays(snapshot,date){
 const plan=dayItinerary(snapshot,dayKey(date)),rows=new Map();
 const append=(entry,stage)=>{
  const place=snapshot.places.find(value=>value.id===entry.place_id&&!value.deleted);
  if(!place||place.category!=='stays')return;
  if(!rows.has(entry.id))rows.set(entry.id,{entry,place,stages:[]});
  const row=rows.get(entry.id);
  if(!row.stages.includes(stage))row.stages.push(stage);
 };
 for(const row of plan.sequence)if(row.kind==='stay')append(row.entry,row.stage);
 for(const entry of plan.continuingStays)append(entry,'continuing');
 return [...rows.values()];
}

const staySummary=row=>row.stages.map(stage=>{
 const time=stage==='end'?row.entry.arrival_time:stage==='start'?row.entry.time:'';
 return `${stageLabel(stage)}${time?` · ${String(time).slice(0,5)}`:''}`;
}).join(' / ');

export function pocketDetailFiles(snapshot,kind,id){
 const documents=linkedDocuments(snapshot,kind,id);
 return documents.length?`<section class="pocket-stay-bookings" aria-label="${kind==='transport'?'Ticket':'Booking'} files">${documents.map(doc=>`<article class="pocket-stay-booking"><div class="pocket-stay-file-preview" ${!snapshot._offline||doc._offlineAvailable?`data-document-preview="${e(doc.id)}"`:''}><span>${icon('file')}<span>${e(doc.filename)}</span></span></div><button type="button" class="linked-document" data-action="open-document" data-id="${e(doc.id)}" ${snapshot._offline&&!doc._offlineAvailable?'disabled':''}>${icon('file')}<span>${e(doc.filename)}</span>${doc.private?icon('lock'):''}${icon('arrow')}</button></article>`).join('')}</section>`:'';
}

/** The caller owns the sheet/back stack and uses this list only for 2+ stays. */
export function pocketStayListBody(snapshot,date){
 return `<div class="pocket-stay-list">${getPocketDayStays(snapshot,date).map(row=>`<button type="button" class="pocket-stay-list-row" data-action="pocket-stay-details" data-id="${e(row.entry.id)}" data-day="${e(date||'unscheduled')}"><span class="pocket-stay-list-icon">${icon('bed')}</span><span><strong>${e(row.place.title)}</strong><small>${e(staySummary(row))}</small></span>${icon('chevron')}</button>`).join('')}</div>`;
}

/**
 * Booking previews precede the map. Hydrate [data-document-preview] with the
 * existing permission-aware preview module; open-document keeps real access.
 * Mount TripMap on #pocket-stay-map only when maps are enabled and pinned.
 */
export function pocketStayDetailBody(snapshot,entryId,date){
 const entry=snapshot.entries.find(row=>row.id===entryId&&!row.deleted);
 const place=snapshot.places.find(row=>row.id===entry?.place_id&&!row.deleted);
 if(!entry||!place||place.category!=='stays')return '';
 const row=getPocketDayStays(snapshot,date).find(item=>item.entry.id===entryId);
 const notes=notesFor(entry,place);
 const located=place.lat!=null&&place.lng!=null&&Number.isFinite(Number(place.lat))&&Number.isFinite(Number(place.lng))&&Math.abs(Number(place.lat))<=90&&Math.abs(Number(place.lng))<=180;
 const canMap=snapshot.trip.maps_enabled&&located&&!snapshot._offline&&globalThis.navigator?.onLine!==false;
 const checkIn=[entry.date&&dateLabel(entry.date),entry.time?.slice(0,5)].filter(Boolean).join(' · ');
 const checkOut=[entry.arrival_date&&dateLabel(entry.arrival_date),entry.arrival_time?.slice(0,5)].filter(Boolean).join(' · ');
 return `<div class="pocket-stay-detail" data-pocket-stay-entry="${e(entry.id)}"><p class="pocket-stay-stage">${e(row?staySummary(row):'Stay details')}</p><dl class="pocket-stay-dates"><div><dt>Check-in</dt><dd>${e(checkIn||'Not scheduled')}</dd></div>${checkOut?`<div><dt>Check-out</dt><dd>${e(checkOut)}</dd></div>`:''}</dl>${notes?`<p class="pocket-stay-note">${e(notes)}</p>`:''}${pocketDetailFiles(snapshot,'place',place.id)}${canMap?'<div id="pocket-stay-map" class="pocket-stay-map" aria-label="Stay location"></div><p class="pocket-stay-map-status" role="status" hidden></p>':`<p class="pocket-stay-map-unavailable">${!snapshot.trip.maps_enabled?'Maps are switched off for this trip.':!located?'Location not added yet.':'Connect to load the map.'}</p>`}</div>`;
}

function wireTransportDetails(card){
 const summary=card.querySelector('.transport-details>summary'),details=summary?.parentElement;
 const id=card.dataset.transport||card.dataset.entry;if(!summary||!id)return;
 summary.removeAttribute('data-action');summary.removeAttribute('data-id');summary.removeAttribute('data-transport-kind');summary.removeAttribute('aria-haspopup');
 summary.setAttribute('aria-label','Journey times and details');
 details?.querySelector('.transport-expanded')?.setAttribute('data-pocket-collapse-transport','');
}

function element(doc,name,className,html=''){
 const value=doc.createElement(name);value.className=className;if(html)value.innerHTML=html;return value;
}
function actionKey(node){return [node.tagName,node.dataset.action||'',node.dataset.id||'',node.dataset.direction||'',node.getAttribute('href')||'',node.textContent.trim()].join('|');}
function dedupeActions(controls){
 const seen=new Set();
 for(const node of controls.querySelectorAll('button[data-action],a[href]')){
  // The mobile beta copied the same move controls for its previous layout.
  const key=node.dataset.action==='move-entry'?[node.dataset.action,node.dataset.id,node.dataset.direction].join('|'):actionKey(node);
  if(seen.has(key))node.remove();else seen.add(key);
 }
}

function refineEntry(entry,snapshot){
 if(entry.dataset.pocketEntry)return;entry.dataset.pocketEntry='true';
 const doc=entry.ownerDocument,main=entry.querySelector('.entry-main');if(!main)return;
 const record=snapshot.entries.find(row=>row.id===entry.dataset.entry),place=snapshot.places.find(row=>row.id===record?.place_id);
 if(!record||!place)return;
 const title=main.querySelector('.entry-title');
 if(title){
  title.replaceChildren(element(doc,'span','pocket-place-name',e(place.title)));
  const note=notesFor(record,place);if(note)title.append(element(doc,'span','pocket-place-note',e(note)));
 }
 const customTags=[...main.querySelectorAll('.entry-tags .entry-custom-tag')];
 if(customTags.length){
  const visibleTags=element(doc,'div','pocket-place-tags');visibleTags.setAttribute('aria-label','Place tags');
  for(const tag of customTags.slice(0,3)){const chip=element(doc,'span','pocket-place-tag',e(tag.textContent.trim()));chip.title=tag.textContent.trim();visibleTags.append(chip);}
  entry.append(visibleTags);
 }
 let actions=main.querySelector('.entry-actions');
 if(!actions){actions=element(doc,'details','entry-actions',`<summary aria-label="Options for ${e(place.title)}">${icon('more')}</summary><div class="entry-controls" role="group" aria-label="Actions for ${e(place.title)}"></div>`);}
 const controls=actions.querySelector('.entry-controls');
 if(controls){
  const footer=main.querySelector('.entry-footer');
  for(const node of footer?.querySelectorAll('a[href],button[data-action]')||[])controls.append(node);
  for(const button of main.querySelectorAll(':scope>.assign-day'))controls.append(button);
  if(customTags.length){const tags=element(doc,'div','pocket-entry-menu-tags');customTags.forEach(tag=>tags.append(tag));controls.append(tags);}
  if(record.duration)controls.append(element(doc,'p','pocket-entry-duration',`${e(record.duration)} min`));
  dedupeActions(controls);
  controls.querySelectorAll('[data-action="move-entry"][disabled]').forEach(node=>node.remove());
 }
 const schedule=main.querySelector('.beta-entry-schedule'),time=entry.dataset.stage==='end'?record.arrival_time:record.time;
 const meta=element(doc,'div','pocket-entry-meta',time?`<time class="pocket-place-time">${e(String(time).slice(0,5))}</time>`:'');
 if(controls?.children.length)meta.append(actions);else actions.remove();
 schedule?.remove();
 main.querySelectorAll(':scope>.entry-tags,:scope>.entry-footer,:scope>.entry-period,:scope>.entry-note-slot,:scope>.beta-mobile-note').forEach(node=>node.remove());
 entry.append(meta);
 // Keep the original grip as the native drag source, styled as the timeline dot.
 const grip=entry.querySelector(':scope>.entry-drag-handle');
 if(grip){grip.classList.add('pocket-timeline-point');grip.title='Drag to reorder, or use Move in the stop menu';}
 else entry.prepend(element(doc,'span','pocket-timeline-point pocket-timeline-static'));
}

export function refinePocketTicket(card){
 wireTransportDetails(card);
 if(card.dataset.pocketTicket)return;
 const doc=card.ownerDocument,main=card.querySelector('.transport-main');if(!main)return;
 card.dataset.pocketTicket='true';card.classList.add('pocket-ticket','transport-connector','beta-journey','beta-ticket-inline');
 const details=main.querySelector('.transport-details'),summary=details?.querySelector('summary'),expanded=details?.querySelector('.transport-expanded');
 const route=card.querySelector('.transport-route');if(route&&route.parentElement!==card)card.prepend(route);
 if(summary&&!summary.querySelector('.beta-ticket-meta')){
  const meta=element(doc,'div','beta-ticket-meta');
  for(const child of summary.querySelectorAll(':scope>.transport-summary-meta,:scope>.transport-heading'))meta.append(child);
  const glyph=card.querySelector(':scope>.transport-glyph');if(glyph){glyph.className='beta-ticket-kind-icon';glyph.removeAttribute('hidden');meta.prepend(glyph);}
  summary.prepend(meta);
 }
 const meta=summary?.querySelector('.beta-ticket-meta');
 if(meta){
  const timing=element(doc,'span','pocket-ticket-timing');
  const glyph=meta.querySelector('.beta-ticket-kind-icon'),times=meta.querySelector('.transport-summary-meta'),heading=meta.querySelector('.transport-heading');
  if(glyph)timing.append(glyph);
  if(times)timing.append(times);
  if(timing.childElementCount)meta.prepend(timing);
  // The mode is already represented by its icon. Keep the service name on its
  // own line; full dates, continuation context and edit actions stay below.
  heading?.querySelectorAll('.transport-kind,.transport-stage').forEach(node=>node.remove());
  if(heading&&!heading.querySelector('strong'))heading.remove();
  if(summary)summary.title=[route?.textContent,times?.textContent,heading?.textContent].map(value=>String(value||'').trim()).filter(Boolean).join(' · ');
 }
 let side=card.querySelector(':scope>.beta-ticket-side'),files=card.querySelector('.beta-ticket-action,.transport-tickets');
 const attachments=[...card.querySelectorAll('.linked-document[data-action="open-document"]')];
 if(attachments.length){
  card.classList.add('pocket-ticket-has-files');
  if(!files)files=element(doc,'div','entry-documents transport-tickets beta-ticket-action');
  files.classList.add('beta-ticket-action');
  // Keep original file controls outside the disclosure, including older
  // connection markup where attachment buttons lived inside expanded details.
  for(const attachment of attachments)if(!files.contains(attachment))files.append(attachment);
  if(!side){side=element(doc,'div','beta-ticket-side');card.append(side);}side.append(files);
 }
 // The direct file action occupies the top of the stub, with its original
 // versioned editor below. Full schedule and notes remain a native disclosure.
 for(const edit of card.querySelectorAll('[data-action="edit-transport"],[data-action="edit-entry"]')){
  if(!side){side=element(doc,'div','beta-ticket-side');card.append(side);}
  edit.classList.add('pocket-ticket-edit');
  if(!edit.querySelector('span'))edit.append(element(doc,'span','pocket-ticket-edit-label','Edit'));
  side.append(edit);
 }
 if(side)card.classList.add('pocket-ticket-has-side');
 if(side&&!side.childElementCount)side.remove();
 for(const label of card.querySelectorAll('.transport-route .transport-from>small,.transport-route .transport-to>small'))label.remove();
 const buttons=[...card.querySelectorAll('.beta-ticket-action .linked-document')];
 for(const [index,button] of buttons.entries()){
  const label=button.querySelector(':scope>span');
  if(label){label.classList.add('pocket-ticket-file-label');label.innerHTML=`<span>View</span><span>ticket${buttons.length>1?` ${index+1}`:''}</span>`;}
 }
 if(details){details.querySelector('summary')?.setAttribute('aria-label','Journey times and details');details.querySelector('.transport-expanded')?.classList.add('pocket-ticket-details');}
}

function refineDay(day,snapshot){
 if(day.dataset.pocketDay)return;day.dataset.pocketDay='true';
 const doc=day.ownerDocument,date=day.dataset.day,header=day.querySelector('.day-details'),heading=day.querySelector('.day-heading'),toggle=day.querySelector('.day-toggle');
 if(!header||!heading||!toggle)return;
 // Count actual visible place visits; stays and transport have their own UI.
 // Saved day notes remain available in the expandable day body.
 const caption=String(snapshot.days?.find(row=>row.date===date)?.notes||'').split(/\r?\n/,1)[0].trim();
 const stops=day.querySelectorAll('.day-route>.entry').length;
 const outside=date!=='unscheduled'&&(date<snapshot.trip.start_date||date>snapshot.trip.end_date);
 const number=date==='unscheduled'?'∞':outside?'↔':String(1+Math.round((Date.parse(date)-Date.parse(snapshot.trip.start_date))/86400000)).padStart(2,'0');
 const label=date==='unscheduled'?'Ideas':outside?'Extra':'Day';
 const dateText=date==='unscheduled'?'Ideas for later':dateLabel(date,{weekday:'short',month:'short',day:'numeric'});
 toggle.innerHTML=`<span class="day-number"><small>${label}</small><strong>${e(number)}</strong></span><span class="pocket-day-date"><strong class="pocket-day-date-text">${e(dateText)}</strong><span class="pocket-day-subline"><small class="pocket-day-stop-count">${stops} ${stops===1?'stop':'stops'}</small>${caption?`<span class="pocket-day-caption">${e(caption)}</span>`:''}</span></span><span class="pocket-day-chevron" aria-hidden="true">${icon('down')}</span>`;
 const stays=getPocketDayStays(snapshot,date),art=heading.querySelector('.beta-day-art');
 if(stays.length){
  const button=element(doc,'button','pocket-day-stays',icon('bed')+(stays.length>1?`<span class="pocket-stay-count">${stays.length}</span>`:''));
  button.type='button';button.dataset.action='pocket-day-stays';button.dataset.day=date;button.setAttribute('aria-label',stays.length===1?`Stay details: ${stays[0].place.title}`:`${stays.length} stays for ${dateText}`);
  heading.append(button);art?.remove();
 }else if(art){const holder=element(doc,'span','pocket-day-art');holder.setAttribute('aria-hidden','true');holder.append(art);heading.append(holder);}
 // Retain original stay and document nodes for a handler/fallback to inspect.
 // The visible representation is the day stay button and its nested sheet.
 const source=element(doc,'div','pocket-day-stay-source');source.hidden=true;
 for(const group of header.querySelectorAll(':scope>.beta-day-stays'))source.append(group);
 if(source.childElementCount)header.append(source);
 const add=day.querySelector('.day-add'),edit=heading.querySelector(':scope>[data-action="edit-day"]');
 if(add){
  const menu=element(doc,'details','pocket-day-add');menu.innerHTML=`<summary>${icon('plus')} Add to day</summary><div></div>`;
  const body=menu.lastElementChild;while(add.firstChild)body.append(add.firstChild);if(edit)body.append(edit);add.replaceWith(menu);
 }else if(edit){const menu=element(doc,'details','pocket-day-add',`<summary>${icon('more')} Day options</summary><div></div>`);menu.lastElementChild.append(edit);day.querySelector('.day-body>div')?.append(menu);}
}

/** Run after refineJourneys and refineMobileItinerary, before serialization. */
export function refinePocketItinerary(content,snapshot,state,user){
 if(!content||!snapshot?.trip)return content;
 content.querySelectorAll('.transport-connector').forEach(refinePocketTicket);
 const view=content.matches?.('.itinerary-view')?content:content.querySelector('.itinerary-view');
 if(!view)return content;
 // beta/views serializes content.innerHTML, so the inner view owns the class.
 view.classList.add('pocket-itinerary');
 content.querySelectorAll('.day-route>.entry').forEach(entry=>refineEntry(entry,snapshot));
 content.querySelectorAll('.day-route>.transport-connector,.day-route>.connection').forEach(refinePocketTicket);
 content.querySelectorAll('.journal-day-list>.day').forEach(day=>refineDay(day,snapshot));
 refineItineraryWeather(content,snapshot);
 refinePocketLayout(content);
 refineItineraryAI(content,snapshot);
 return content;
}
