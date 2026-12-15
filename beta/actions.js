import {jumpPocketDay} from './pocket-day-navigation.js';
import {TripMap} from '../public/js/maps.js';
import {handleWeatherAction,placeDetailIntro,mountPlaceDetailWeather} from './itinerary-weather.js';
import {isTripAdmin} from '../public/js/trip-permissions.js';
import {escapeHtml as e,tripCurrency} from '../public/js/domain.js';
import {openPocketItinerarySharing} from './itinerary-sharing.js';
import {exportPocketTripPdf} from './itinerary-pdf.js';
import {friendlyMessage} from '../public/js/errors.js';
import {tripInvitation} from '../public/js/trip-share.js';
import {icon} from './icons.js';
import {icon as appIcon} from '../public/js/icons.js';
import {loadTripNotifications,tripNotificationsBody} from './trip-notifications.js';
import {getPocketDayStays,pocketStayListBody,pocketStayDetailBody,pocketDetailFiles} from './pocket-itinerary.js';
import {hydrateDocumentPreviews} from '../public/js/document-previews.js';
import {canEditPocketDetail,pocketDetailActions,mountPocketDetailSheet,pocketTransportDetail,mountPocketDetailMap} from './pocket-detail-sheets.js';
import {nativeExpenseSummary,presentPocketExpenseDetails} from './pocket-expense-details.js';
import {backPocketDialog} from './dialog-navigation.js';
import {openMemberTripSharing} from './trip-sharing.js';
function syncDayToggle(expanded){
 for(const button of document.querySelectorAll('[data-action="beta-toggle-days"]')){
  button.setAttribute('aria-expanded',String(expanded));
  if(!button.classList.contains('beta-mobile-icon-action')){button.textContent=expanded?'Collapse all':'Expand all';continue;}
  const label=expanded?'Collapse all days':'Expand all days';button.setAttribute('aria-label',label);button.title=label;
  const svg=button.querySelector('svg');if(svg)svg.innerHTML=expanded?'<path d="m8 4 4 4 4-4M8 20l4-4 4 4M4 12h16"/>':'<path d="m8 8 4-4 4 4M8 16l4 4 4-4M4 12h16"/>';
 }
}
const allDaysExpanded=()=>[...document.querySelectorAll('.journal-day-list>.day:not([data-day="unscheduled"])')].every(day=>!day.classList.contains('collapsed'));
export async function handleBetaAction({action,id,source,snapshot:s,state,store,dialogs,render,refresh,mutate,openItineraryDay,toast=()=>{}}){
 if(await handleWeatherAction({action,source,dialogs}))return true;
 if(action==='pocket-expense-details'&&s){
  const record=s.expenses.find(row=>row.id===id&&!row.deleted);
  const canEdit=!store.local&&Boolean(store.user?.id&&s.participants.some(person=>person.active&&person.user_id===store.user.id));
  await presentPocketExpenseDetails({present:options=>dialogs.present(options),summary:nativeExpenseSummary(s,record,store.user?.id),edit:canEdit?()=>{const current=s.expenses.find(row=>row.id===id&&!row.deleted);if(current)dialogs.expense(current);}:null});return true;
 }
 if(action==='beta-trip-notifications'&&s){
  const owner=store.user?.id;source.disabled=true;source.setAttribute?.('aria-busy','true');
  try{const offline=s._offline||globalThis.navigator?.onLine===false,items=offline?[]:await loadTripNotifications(store,s.trip.id);if(source.isConnected===false||store.user?.id!==owner)return true;await dialogs.present({title:'Trip notifications',description:e(s.trip.name),body:tripNotificationsBody(items,{offline})});}
  catch(error){toast(friendlyMessage(error),true);}finally{if(source.isConnected!==false){source.disabled=false;source.removeAttribute?.('aria-busy');}}return true;
 }
 if(action==='invite'&&s){
  const enabled=Boolean(s.invite?.enabled&&!s.trip.archived&&!s._offline&&!store.local&&!store.demo),invitation=tripInvitation(s.trip,s.invite?.code||'');
  await dialogs.present({title:'Invite friends',description:e(s.trip.name),body:`<div class="invite-dialog pocket-invite-dialog"><div class="invite-code">${e(s.invite?.code||'')}</div><label class="field">Invitation link<input readonly id="pocket-invite-link" value="${e(invitation.link)}" aria-label="Invitation link"></label><div class="invite-share-actions"><button type="button" class="btn" id="pocket-invite-copy" ${enabled?'':'disabled'}>${appIcon('copy')} Copy link</button><button type="button" class="btn secondary" id="pocket-invite-share" ${enabled?'':'disabled'}>${icon('share')} Share</button></div><p class="settings-help">${enabled?'Google sign-in required. Anyone with this invitation can join without approval.':'Invitations are unavailable. Review invitations in People & settings.'}</p><p class="settings-help" id="pocket-invite-status" role="status"></p></div>`,onMount:form=>{
   const input=form.querySelector('#pocket-invite-link'),status=form.querySelector('#pocket-invite-status');input.onclick=()=>input.select();
   const copy=async()=>{try{await navigator.clipboard.writeText(invitation.link);status.textContent='Link copied.';}catch{input.focus();input.select();status.textContent='Select Copy from your browser to copy this link.';}};
   form.querySelector('#pocket-invite-copy').onclick=copy;
   form.querySelector('#pocket-invite-share').onclick=async()=>{try{if(navigator.share)await navigator.share({title:invitation.title,text:invitation.message,url:invitation.link});else window.open(`https://wa.me/?text=${encodeURIComponent(invitation.text)}`,'_blank','noopener,noreferrer');}catch(error){if(error.name!=='AbortError')await copy();}};
  }});return true;
 }
 if((action==='pocket-day-stays'||action==='pocket-stay-details')&&s){
  const date=source.dataset.day,stays=getPocketDayStays(s,date);if(!stays.length)return true;
  const selected=action==='pocket-stay-details'?stays.find(row=>row.entry.id===id):stays.length===1?stays[0]:null;
  if(!selected){await dialogs.present({title:'Stays',body:pocketStayListBody(s,date)});return true;}
  const body=pocketStayDetailBody(s,selected.entry.id,date);if(!body)return true;
  let map;
  await dialogs.present({title:e(selected.place.title),body,actions:pocketDetailActions({places:[selected.place],editAction:'edit-entry',editId:selected.entry.id,editLabel:'Edit stay',canEdit:canEditPocketDetail(s,store.user,{local:store.local})}),onClose:()=>map?.destroy(),onMount:form=>{
   mountPocketDetailSheet(form);
   if(stays.length>1){const back=document.createElement('button');back.type='button';back.className='pocket-icon';back.onclick=()=>void backPocketDialog();back.setAttribute('aria-label','Back to stays');back.innerHTML='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="m14 6-6 6 6 6M8 12h13"/></svg>';form.closest('dialog')?.querySelector('.modal-header')?.prepend(back);}
   hydrateDocumentPreviews(store,s.documents||[]);
   const host=form.querySelector('#pocket-stay-map');if(!host||globalThis.navigator?.onLine===false)return;
   map=new TripMap();const message=form.querySelector('.pocket-stay-map-status');
   mountPocketDetailMap(form,map,()=>map.mount(host,{tripId:s.trip.id,places:[selected.place],reserve:store.reserveMapSearch?()=>store.reserveMapSearch(s.trip.id):undefined,onTileError:()=>{if(message?.isConnected){message.textContent='Map tiles are unavailable. Your saved location is retained.';message.hidden=false;}}}).catch(()=>{if(host.isConnected){host.textContent='The map couldn’t load. Your booking is still available.';}}));
  }});return true;
 }
 if(action==='pocket-transport-details'&&s){
  const detail=pocketTransportDetail(s,id,source.dataset.transportKind);if(!detail)return true;
  await dialogs.present({title:e(detail.title),body:detail.body,actions:pocketDetailActions({...detail,editLabel:'Edit journey',canEdit:canEditPocketDetail(s,store.user,{local:store.local})}),onMount:form=>{mountPocketDetailSheet(form);hydrateDocumentPreviews(store,s.documents||[]);}});return true;
 }
 if(action==='beta-day-page'){state.betaDayPage=Math.max(0,Number(source.dataset.page)||0);render();return true;}
 if(action==='beta-map-day'){state.mapDay=source.dataset.day;state.betaDayPage=undefined;render();return true;}
 if(action==='jump-day'){jumpPocketDay(source.dataset.day,{openDay:openItineraryDay});return true;}
 if(action==='collapse-day'){
  const day=source.closest('.day');if(!day)return true;
  const collapse=!day.classList.contains('collapsed'),key=day.dataset.day;
  if(collapse){state.collapsed.add(key);state.expandedDays.delete(key);}else{state.collapsed.delete(key);state.expandedDays.add(key);}
  day.classList.toggle('collapsed',collapse);source.setAttribute('aria-expanded',String(!collapse));day.querySelector('.day-body').inert=collapse;
  syncDayToggle(allDaysExpanded());return true;
 }
 if(action==='beta-toggle-days'){
  const expand=!allDaysExpanded();
  document.querySelectorAll('.journal-day-list>.day').forEach(day=>{const key=day.dataset.day;expand?state.collapsed.delete(key):state.collapsed.add(key);expand?state.expandedDays.add(key):state.expandedDays.delete(key);day.classList.toggle('collapsed',!expand);day.querySelector('.day-toggle')?.setAttribute('aria-expanded',String(expand));if(day.querySelector('.day-body'))day.querySelector('.day-body').inert=!expand;});
  syncDayToggle(expand);return true;
 }
 if(action==='settle'&&s&&![source.dataset.from,source.dataset.to].includes(store.user?.id)){toast('Only the people making or receiving this payment can record it.',true);return true;}
 if(action==='beta-expense-settings'&&s){
  const admin=isTripAdmin(s,store.user);
  await dialogs.present({title:'Expense settings',body:`<div class="row between"><span>Currency · ${e(tripCurrency(s.trip))}</span><button type="button" class="btn secondary" data-action="edit-trip">Change currency</button></div><label class="check-field"><input type="checkbox" name="simplify" ${s.trip.expense_simplify!==false?'checked':''} ${admin?'':'disabled'}>Simplify debts</label><p>Combine balances into fewer transfers. Turn off to keep original person-to-person debts.</p>`,label:'Save settings',submit:async form=>{if(admin){if(store.local)s.trip.expense_simplify=form.elements.simplify.checked;else await store.rpc('expense_preferences',{p_trip:s.trip.id,p_simplify:form.elements.simplify.checked,p_version:s.trip.version});await refresh();}}});return true;
 }
 if(action==='beta-share-trip'&&s){
  if(source.disabled)return true;source.disabled=true;source.setAttribute('aria-busy','true');
  try{await openMemberTripSharing({store,snapshot:s,dialogs});}catch(error){toast(friendlyMessage(error),true);}finally{if(source.isConnected){source.disabled=false;source.removeAttribute('aria-busy');}}return true;
 }
 if(action==='beta-share'){
  if(source.disabled)return true;source.disabled=true;source.setAttribute('aria-busy','true');
  try{const exportPdf=choices=>exportPocketTripPdf(s,{store,...choices});await openPocketItinerarySharing({store,snapshot:s,dialogs,toast,exportPdf});}catch(error){toast(friendlyMessage(error),true);}finally{if(source.isConnected){source.disabled=false;source.removeAttribute('aria-busy');}}return true;
 }
 if(['beta-place-details','locate-place','select-place'].includes(action)&&s){
  const entryId=action==='beta-place-details'?id:source?.dataset.entry||source?.closest?.('.entry')?.dataset.entry;
  const entry=s.entries.find(row=>row.id===entryId&&!row.deleted),place=s.places.find(p=>p.id===(entry?.place_id||id)&&!p.deleted);if(!place)return true;
  const notes=[...new Set([place.notes,entry?.notes].map(value=>String(value||'').trim()).filter(Boolean))];
  const located=place.lat!=null&&place.lng!=null&&Number.isFinite(Number(place.lat))&&Number.isFinite(Number(place.lng))&&Math.abs(Number(place.lat))<=90&&Math.abs(Number(place.lng))<=180;
  const canMap=s.trip.maps_enabled&&located&&!s._offline&&globalThis.navigator?.onLine!==false;
  const map=canMap?new TripMap():null,status=!s.trip.maps_enabled?'Maps are switched off for this trip.':!located?'Location not added yet.':'Connect to load the map.';
  const files=pocketDetailFiles(s,'place',place.id);
  await dialogs.present({title:e(place.title),description:e(place.address||''),wide:canMap,actions:pocketDetailActions({places:[place],editAction:entry?'edit-entry':'edit-place',editId:entry?.id||place.id,canEdit:canEditPocketDetail(s,store.user,{local:store.local})}),body:`<div class="beta-place-details">${placeDetailIntro(s,place,entry)}${files}${notes.length?`<section class="beta-place-detail-notes" aria-label="Place notes">${notes.map(text=>`<p>${e(text)}</p>`).join('')}</section>`:''}<section data-place-weather hidden aria-label="Visit weather"></section>${canMap?'<div class="beta-place-map" id="beta-place-map" aria-label="Place map"></div><p class="beta-place-map-status" role="status" hidden></p>':`<p class="beta-place-map-unavailable">${e(status)}</p>`}</div>`,onClose:()=>map?.destroy(),onMount:form=>{
   mountPocketDetailSheet(form);mountPlaceDetailWeather(form,s,place,entry);if(files)hydrateDocumentPreviews(store,s.documents||[]);if(!map)return;const host=form.querySelector('#beta-place-map'),message=form.querySelector('.beta-place-map-status');
   // The one-place map fits its pin immediately. Avoid starting a second zoom
   // animation that could still be running when the reader closes the dialog.
   mountPocketDetailMap(form,map,()=>map.mount(host,{tripId:s.trip.id,places:[place],routes:[],reserve:store.reserveMapSearch?()=>store.reserveMapSearch(s.trip.id):undefined,onTileError:()=>{if(message?.isConnected){message.textContent='Map tiles are unavailable. Your saved location is still shown.';message.hidden=false;}}}).catch(()=>{if(host?.isConnected){host.textContent='The map couldn’t load. Try again in a moment.';host.classList.add('beta-place-map--unavailable');}}));
  }});return true;
 }
 if(action==='visit'&&s){
  const entry=s.entries.find(row=>row.id===id);if(!entry)return true;const before={...entry},visited=!entry.visited;
  source.closest('.entry')?.classList.toggle('visited',visited);source.setAttribute('aria-pressed',String(visited));source.disabled=true;
  try{await mutate(()=>store.saveEntry(s.trip.id,{...before,visited},before));}catch(error){source.closest('.entry')?.classList.toggle('visited',before.visited);source.setAttribute('aria-pressed',String(before.visited));source.disabled=false;throw error;}return true;
 }
 return false;
}
