import {escapeHtml as e,tripClock,tripStatus,localDateTime,dateLabel,googlePlaceUrl,validDate} from '../public/js/domain.js';
import {firstDayAgenda} from '../public/js/home-trips.js';
import {placeType} from '../public/js/place-types.js';
import {icon} from '../public/js/icons.js';
import {tripTheme} from '../public/js/trip-context.js';
import {forecastWindow,weatherLocation,weatherZone} from './weather-data.js';
import {weatherTarget} from './weather-location.js';
import {refineActiveHomeHeader} from './home-quick-access.js';

// A view of existing records, never a completion change or a saved ordering.
export function homeAgenda(snapshot,now=new Date()){
 if(!snapshot?.trip||tripStatus(snapshot.trip,now)!=='ongoing')return null;
 const clock=tripClock(snapshot.trip,now),minute=Math.floor(now.getTime()/60000)*60000,cutoff=minute-3600000;
 const timeFormat=new Intl.DateTimeFormat('en-GB',{timeZone:clock.timezone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const places=new Map((snapshot.places||[]).filter(place=>!place.deleted).map(place=>[place.id,place]));
 const today=[];
 for(const entry of snapshot.entries||[]){
  const place=places.get(entry.place_id);
  if(entry.deleted||entry.visited||!place||['stays','transport'].includes(place.category)||!entry.date)continue;
  const zone=entry.departure_timezone||snapshot.days?.find(day=>day.date===entry.date)?.timezone||clock.timezone;
  let at=null;
  if(entry.time){try{at=localDateTime(entry.date,entry.time,zone);}catch{continue;}}
  if(at==null?entry.date!==clock.date:tripClock({timezone:clock.timezone},new Date(at)).date!==clock.date)continue;
  const label=at==null?'Any time':timeFormat.format(at);
  today.push({entry,place,at,zone,label});
 }
 today.sort((a,b)=>(a.at??Infinity)-(b.at??Infinity)||(a.entry.position||0)-(b.entry.position||0)||a.entry.id.localeCompare(b.entry.id));
 const rows=today.filter(row=>row.at==null||row.at>=cutoff);
 const timed=rows.filter(row=>row.at!=null),current=timed.filter(row=>row.at<=minute).at(-1)||timed[0]||rows[0]||today.at(-1)||null;
 return {...clock,day:1+Math.round((Date.parse(clock.date)-Date.parse(snapshot.trip.start_date))/86400000),rows,target:current?.entry.id||null};
}
const prefix=()=>globalThis.document?.documentElement?.hasAttribute('data-pocket-live')?'':'/beta';
export function homeAgendaLink(trip,stop=null,base=prefix(),ongoing=true){
 const query=new URLSearchParams({tab:'itinerary'});
 if(stop){query.set('focus','stop');query.set('stop',stop);}
 else if(ongoing)query.set('focus','now');
 return `${base}/trips/${encodeURIComponent(trip.id)}?${query}`;
}
function weatherMarkup(snapshot,row,now){
 const zone=weatherZone(row.zone||row.entry.departure_timezone||snapshot.days?.find(day=>day.date===row.entry.date)?.timezone||snapshot.trip.timezone);
 if(forecastWindow(row.entry.date,zone,now.getTime())!=='available')return '';
 const location=weatherLocation(row.place,zone),target=weatherTarget(row.place,row.entry,snapshot,zone),trip=snapshot.trip;
 // The existing weather observer/client hydrates these controls. Home and the
 // complete itinerary share batching, cached forecasts and hourly freshness.
 const data={action:'itinerary-weather',weatherLocations:JSON.stringify(location?[location]:[]),weatherDate:row.entry.date,weatherTime:row.entry.time||'',weatherKind:'visit',weatherTargets:JSON.stringify(target?[target]:[]),weatherTrip:JSON.stringify({id:trip.id,start_date:trip.start_date,end_date:trip.end_date,timezone:trip.timezone,archived:Boolean(trip.archived)})};
 const attrs=Object.entries(data).map(([key,value])=>`data-${key.replace(/[A-Z]/g,char=>'-'+char.toLowerCase())}="${e(value)}"`).join(' ');
 return `<span class="home-stop-weather"><span class="home-weather-unavailable" aria-label="Weather unavailable">—</span><button type="button" class="itinerary-place-weather" ${attrs} hidden></button></span>`;
}
export function homeAgendaHtml(snapshot,{now=new Date(),loading=false,unavailable=false,base=prefix()}={}){
 if(!snapshot?.trip)return '';
 const trip=snapshot.trip,status=tripStatus(trip,now),ongoing=status==='ongoing';
 if(!ongoing&&status!=='upcoming')return '';
 if(!ongoing&&Date.parse(trip.start_date)-Date.parse(tripClock(trip,now).date)>3*86400000)return '';
 const agenda=ongoing?homeAgenda(snapshot,now):{...firstDayAgenda(snapshot),day:1};
 const href=homeAgendaLink(trip,null,base,ongoing),date=e(dateLabel(agenda.date,{weekday:'short',month:'short',day:'numeric'}));
 const rows=(unavailable?[]:agenda.rows).map(row=>{
  const type=placeType(row.place),maps=googlePlaceUrl(row.place),href=homeAgendaLink(trip,row.entry.id,base);
  const note=[...new Set([row.place.notes,row.entry.notes].map(value=>String(value||'').trim()).filter(Boolean))].join(' · ');
  const timing=row.entry.time?`<time class="home-stop-time">${e(row.label)}</time>`:`<span class="home-stop-time home-stop-untimed">Any time</span>`;
  return `<li class="home-agenda-stop" data-home-entry="${e(row.entry.id)}">
    <a class="home-stop-link" href="${e(href)}" data-nav aria-label="${e(row.place.title)}">
      <span class="home-stop-icon" style="--home-kind-color:${e(type.color)}" aria-hidden="true">${icon(type.icon)}</span>
      <span class="home-stop-name">${e(row.place.title)}</span>
      ${note?`<span class="home-stop-note">${e(note)}</span>`:''}
    </a>
    ${timing}
    ${weatherMarkup(snapshot,row,now)}
    <a class="home-stop-map" href="${e(maps)}" target="_blank" rel="noopener noreferrer" aria-label="View ${e(row.place.title)} on Google Maps" title="View on Google Maps">${icon('pin')}</a>
  </li>`;
 }).join('');
 const empty=unavailable?'Your itinerary couldn’t load. Open the trip to try again.':loading?'Loading your day…':ongoing?'Nothing else scheduled today.':'Nothing scheduled for day one yet.';
 return `<section class="home-current-agenda pocket-card-theme" data-pocket-theme="${tripTheme(trip)}" aria-labelledby="home-agenda-title"><header class="home-agenda-heading"><div><p>Day ${agenda.day} · ${date}</p><h3 id="home-agenda-title">A look at your day</h3></div><button type="button" class="home-agenda-docs" data-action="home-trip-documents" data-id="${e(trip.id)}" aria-haspopup="dialog">${icon('file')} Docs</button></header>${rows?`<ol class="home-agenda-list">${rows}</ol>`:`<p class="home-agenda-empty" ${loading?'role="status"':''}>${empty}</p>`}<a class="home-agenda-open" href="${e(href)}" data-nav>Full itinerary ${icon('arrow')}</a></section>`;
}
export function refineHomeAgenda(root,featured=[],now=new Date()){
 root.querySelectorAll('.home-current-agenda').forEach(node=>node.remove());
 const card=root.querySelector('.ongoing-trip-card'),banner=card?.querySelector('.beta-home-trip-banner');if(!card||!banner)return;
 const row=featured.find(row=>row.trip.id===banner.dataset.betaTripId),trip=row?.snapshot?.trip||row?.trip;
 if(!trip)return;
 card.querySelectorAll('.ongoing-agenda,.home-trip-more').forEach(node=>node.remove());
 if(tripStatus(trip,now)==='ongoing'){
  refineActiveHomeHeader(root,trip,now);
  root.querySelectorAll('.beta-home-welcome').forEach(node=>node.remove());
  const href=homeAgendaLink(trip);
  for(const link of banner.querySelectorAll('[data-beta-open-link],.beta-spending-link'))link.setAttribute('href',href);
 }
 const snapshot=row.snapshot||{trip,entries:[],places:[],days:[]};
 card.insertAdjacentHTML('afterend',homeAgendaHtml(snapshot,{now,loading:row.loading,unavailable:row.unavailable||snapshot._offline&&!snapshot._offlineItinerary}));
}

export function homeTripDocumentList(snapshot){
 const dateOf=doc=>validDate(doc.date)?doc.date:'';
 const docs=[...(snapshot.documents||[])].sort((a,b)=>(dateOf(a)||'9999-99-99').localeCompare(dateOf(b)||'9999-99-99')||a.filename.localeCompare(b.filename));
 if(!docs.length)return `<p>${snapshot._offline?'No trip documents are saved on this device.':'No documents added to this trip yet.'}</p>`;
 return `<ul class="home-trip-doc-list">${docs.map(doc=>{
  const date=dateOf(doc),offline=snapshot._offline||globalThis.navigator?.onLine===false;
  const unavailable=doc.status!=='ready'?'Upload incomplete':offline&&!doc._offlineAvailable?'Unavailable offline':'';
  return `<li><button type="button" ${unavailable?'disabled':`data-action="open-document" data-id="${e(doc.id)}"`}>${icon('file')}<span><strong>${e(doc.filename)}</strong><small>${date?e(dateLabel(date,{year:'numeric'})):'No travel date'}${unavailable?` · ${unavailable}`:''}</small></span>${doc.private?`<span class="home-trip-doc-private" title="Only you can see this document" aria-label="Only you can see this document">${icon('lock')}</span>`:''}</button></li>`;
 }).join('')}</ul>`;
}

export async function openHomeTripDocuments({dialogs,trip,snapshot,load}){
 const complete=snapshot&&!snapshot._pocketPartial;
 const body=complete?homeTripDocumentList(snapshot):'<div class="document-opening" data-home-documents-status role="status"><span class="document-opening-spinner" aria-hidden="true"></span><p>Loading trip documents…</p></div>';
 const form=await dialogs.present({title:'Trip documents',description:e(trip.name),body});
 if(complete||!form)return;
 const content=form.querySelector('.dialog-content');
 const isOpen=()=>content.isConnected&&form.closest('dialog')?.open;
 try{
  const plan=await load();
  if(!isOpen())return;
  if(!plan||plan._pocketPartial)throw Error('Trip documents are unavailable.');
  content.innerHTML=homeTripDocumentList(plan);
 }catch{
  if(isOpen())content.innerHTML='<p role="status">Trip documents couldn’t load. Close this dialog and try again.</p>';
 }
}

export function prepareHomeAgendaFocus(snapshot,state,{href=globalThis.location?.href,now=new Date()}={}){
 if(!snapshot?.trip||!href)return null;
 const url=new URL(href,'https://elsewhere.web.app'),focus=url.searchParams.get('focus');
 if(!['now','stop'].includes(focus)||!url.pathname.endsWith('/trips/'+snapshot.trip.id)||state.tab!=='itinerary'||state.betaRoute)return null;
 const requested=focus==='stop'&&url.searchParams.get('stop');
 const entry=requested&&snapshot.entries?.find(row=>row.id===requested&&!row.deleted&&validDate(row.date));
 if(requested&&!entry&&snapshot._pocketPartial)return null;
 const agenda=entry?null:homeAgenda(snapshot,now);
 const date=entry?.date||agenda?.date||(focus==='stop'&&snapshot.trip.start_date);
 if(!date||(snapshot._pocketPartial&&snapshot._pocketDay!==date))return null;
 const target=entry?.id||agenda?.target;
 const stay=entry&&snapshot.places?.some(place=>place.id===entry.place_id&&place.category==='stays');
 state.betaDay=date;state.collapsed?.delete(date);state.expandedDays?.add(date);
 const clean=new URL(url);clean.searchParams.delete('focus');clean.searchParams.delete('stop');
 return {trip:snapshot.trip.id,date,entry:target,stay,partial:Boolean(snapshot._pocketPartial),href:url.href,clean:clean.pathname+clean.search+clean.hash};
}
const queued=new WeakMap();
export function flushHomeAgendaFocus(root){return queued.get(root)?.apply()||false;}
export function queueHomeAgendaFocus(root,target,{replace=()=>{},win=globalThis.window}={}){
 queued.get(root)?.cancel();queued.delete(root);if(!target||!win)return;
 let observer,frame=0,cancelled=false;
 const cancel=()=>{cancelled=true;observer?.disconnect();if(frame)win.cancelAnimationFrame(frame);};
 const apply=()=>{
  if(cancelled)return;
  if(new URL(win.location.href).href!==target.href){cancel();return;}
  const main=root.querySelector('.beta-trip-main'),trip=main?.querySelector('[data-beta-trip-id]')?.dataset.betaTripId;if(trip!==target.trip)return;
  const day=[...main.querySelectorAll('.day[data-day]')].find(day=>day.dataset.day===target.date);
  const stop=target.stay?day?.querySelector('.pocket-day-stays'):target.entry&&[...(day?.querySelectorAll('.entry[data-entry],.transport-connector[data-entry]')||[])].find(node=>node.dataset.entry===target.entry);
  if(target.entry&&target.partial&&!stop)return;
  const node=stop||day?.querySelector('.day-heading');if(!node)return;
  node.scrollIntoView({block:stop?'center':'start',behavior:'instant'});
  if(stop){stop.setAttribute('tabindex','-1');stop.focus({preventScroll:true});}else day.querySelector('.day-toggle')?.focus({preventScroll:true});
  replace(target.clean);cancel();queued.delete(root);
  return true;
 };
 queued.set(root,{apply,cancel});
 const html=root.ownerDocument.documentElement;
 const whenVisible=()=>{
  if(cancelled)return;
  if(!html.hasAttribute('data-beta-trip-transition')){apply();return;}
  observer ||= new win.MutationObserver(()=>{
   if(html.hasAttribute('data-beta-trip-transition'))return;
   observer.disconnect();frame=win.requestAnimationFrame(whenVisible);
  });
  observer.observe(html,{attributes:true,attributeFilter:['data-beta-trip-transition']});
 };
 frame=win.requestAnimationFrame(whenVisible);
}
