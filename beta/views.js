// Real-data beta presentation. All mutations, permissions and file access use the existing app.
import * as live from '../public/js/views.js';
import {icon as pocketGlyph} from './icons.js';
import {preparePocketCover} from './pocket-cover-contrast.js';
import {hasCustomTripCover,pocketCover as scene,pocketThemeAtmosphere as themeAtmosphere,pocketThemeDayArt as themeDayArt,pocketThemeGround as themeGround} from './pocket-scenery.js';
import {placeType} from '../public/js/place-types.js';
import {icon as placeGlyph} from '../public/js/icons.js';
import {directDebts} from './native-expenses.js';
import {refineNativeExpenses} from './finance.js';
import {liveMoney} from '../public/js/live-money.js';
import {mapDayRoutes,navigationLinks} from '../public/js/map-routes.js';
import {tripTheme} from '../public/js/trip-context.js';
import {journeyLoader} from './loading.js';
import {welcomePage,welcomeOpened,shouldShowWelcome} from './welcome-page.js';
import {refineMobileItinerary} from './mobile-itinerary.js';
import {refineMobileCollections} from './mobile-collections.js';
import {refinePocketItinerary} from './pocket-itinerary.js';
import {refinePocketCollections} from './pocket-collections.js';
import {refinePocketFinance} from './pocket-finance.js';
import {initialisePocketDays} from './day-expansion.js';
import {TRIP_RESETS} from '../public/js/trip-reset.js';
import {isTripAdmin} from '../public/js/trip-permissions.js';
import {refineHomeAgenda} from './home-agenda.js';
import {pocketNativeHeader,pocketTripNotificationButton,pocketBottomNavigation,pocketYouPage,refinePocketTrips,refinePocketHome,refinePocketTripLibrary} from './pocket-shell.js';
import {escapeHtml as e,dateLabel,itineraryDates,tripMoney,sumMinor,datesBetween,tripStatus,tripCurrency,tripAmount} from '../public/js/domain.js';
export * from '../public/js/views.js';
let context=null;
const dom=html=>{const template=document.createElement('template');template.innerHTML=html;return template.content;};
const tripBack=(trip,state)=>state?.betaRoute||(state?.tab&&state.tab!=='itinerary')?`/beta/trips/${encodeURIComponent(trip.id)}?tab=itinerary`:state?.tripReturn==='/trips'?'/beta/trips':'/beta';
const glyph=name=>pocketGlyph(({dots:'more',key:'bed'})[name]||name).replace('<svg ','<svg class="icon" ');
const action=(label,name,extra='',cls='paper')=>`<button type="button" class="button ${cls}" data-action="${name}" ${extra}>${label}</button>`;
const nav=(name,icon,label,current,classes='')=>`<button type="button" class="${classes}" data-action="${name==='map'?'beta-route':'tab'}" ${name==='map'?'':`data-tab="${name}"`} aria-current="${current===name?'page':'false'}">${glyph(icon)}<span>${label}</span></button>`;
function appearance(t,inTrip){const root=document.documentElement,theme=inTrip?tripTheme(t):'classic',art=scene(theme);root.dataset.pocketBeta='true';root.dataset.page=inTrip?'trip':'site';root.dataset.tripTheme=theme;root.dataset.vibe='holiday';root.dataset.appearance=root.dataset.theme==='dark'?'dark':'light';root.style.setProperty('--holiday-photo',`url('${matchMedia('(max-width:760px)').matches?art.small:art.src}')`);root.style.removeProperty('--theme-motif');for(const name of ['brand','deep','tint','wash'])root.style.removeProperty('--journey-'+name);root.dataset.journeyBeta='true';return art;}
export function header(user,demo,path,offline){
 const inTrip=path==='trip'&&context,trip=inTrip?context.s.trip:null;appearance(trip,inTrip);document.documentElement.toggleAttribute('data-beta-home',path==='dashboard');
 const original=dom(live.header(user,false,path,offline)),profile=(original.querySelector('.profile-menu')?.outerHTML||(!user?action('Sign in','sign-in','','paper'):'')).replace('href="/connections"','href="/beta/connections" data-nav').replaceAll('href="/notifications"','href="/beta/notifications"'),bell=(original.querySelector('[data-activity-bell]')?.outerHTML||'').replace('href="/notifications"','href="/beta/notifications"');
 const global=`<nav class="beta-site-links" aria-label="Main navigation">${[['/','home','Home','dashboard'],['/trips','map','Trips','trips'],['/uploads','file','Documents','uploads']].map(([href,ic,label,page])=>`<a href="/beta${href==='/'?'':href}" data-nav aria-current="${path===page?'page':'false'}">${glyph(ic)}<span>${label}</span></a>`).join('')}</nav>`;
 return `<div class="canvas-area${inTrip?' beta-trip-frame':''}" ${inTrip?`data-trip-theme="${tripTheme(trip)}"`:""}>${inTrip?themeAtmosphere(tripTheme(trip)):""}<header class="canvas-topbar beta-page-header" data-beta-shell="topbar"><a class="brand" href="/beta" data-nav><img src="/assets/waypoint.svg" width="30" height="30" alt=""><span>elsewhere</span></a>${global}<span class="beta-label">Beta</span><div class="topbar-actions">${inTrip?pocketTripNotificationButton():bell}${profile}</div></header>${pocketNativeHeader({page:path,inTrip,back:inTrip?tripBack(trip,context.state):'/beta'})}<div id="offline-status" class="offline-bar" ${offline?'':'hidden'}>Offline · Reconnect to load the beta.</div>`;
}
export const footer=(theme=null)=>`<button type="button" class="beta-scroll-top" data-beta-scroll-top aria-label="Scroll to top" title="Scroll to top" hidden>${glyph('back')}</button>${theme?themeGround(theme):''}<div class="beta-footer-region"><footer class="canvas-footer"><span>elsewhere</span><nav><a href="/beta/you" data-nav>You</a><a href="/beta/connections" data-nav>Connections</a><a href="/legal/privacy">Privacy</a><a href="/legal/terms">Terms</a><a href="/">Exit beta</a></nav></footer></div>${pocketBottomNavigation()}</div>`;
function hero(s,state,original){const t=s.trip,art=scene(tripTheme(t)),cover=preparePocketCover(original.querySelector('.trip-cover-media')),credit=original.querySelector('.banner-credit,.trip-cover-credit'),photo=hasCustomTripCover(t)?cover?.innerHTML:`<picture><source media="(max-width:760px)" srcset="${art.small}"><img src="${art.src}" alt="" decoding="async" fetchpriority="high"></picture>`;
 const metadataTotal=t.total_minor==null?NaN:Number(t.total_minor),total=sumMinor(s.expenses.filter(x=>!x.deleted).map(x=>x.base_minor)),spend=t.expense_provider==='sharepenny'?original.querySelector('.trip-expense-summary strong')?.innerHTML||`<span data-sharepenny-total="${e(t.id)}">SharePenny</span>`:s._loading&&!Number.isSafeInteger(metadataTotal)?original.querySelector('.trip-expense-summary strong')?.innerHTML||'':liveMoney(`trip-total:${t.id}`,tripAmount(Number.isSafeInteger(metadataTotal)&&!s.expenses.length?metadataTotal:total,t),tripCurrency(t));
 return `<section class="trip-intro beta-live-hero" data-beta-shell="hero" data-beta-trip-id="${e(t.id)}" data-beta-cover-key="${e(JSON.stringify([t.banner||null,t.banner_url,t.banner_document_id,t.cover_url,t.cover_document_id,tripTheme(t)]))}" data-beta-banner-theme="${tripTheme(t)}" aria-labelledby="trip-name"><div class="holiday-scene holiday-only" data-beta-shared="cover" aria-hidden="true">${photo}</div><div class="trip-intro-copy"><a class="beta-trip-back" href="${tripBack(t,state)}" data-nav data-pocket-back aria-label="Back">${glyph('back')}</a><div class="trip-overline"><i></i> ${dateLabel(t.start_date)} – ${dateLabel(t.end_date,{year:'numeric'})}</div><h1 id="trip-name" data-beta-shared="title">${e(t.name)}</h1><p class="holiday-region" data-beta-shared="destinations">${e(t.destinations||'')}</p><p class="trip-subtitle" data-beta-shared="meta"><span>${glyph('calendar')} ${datesBetween(t.start_date,t.end_date).length} days</span><span>${e(t.timezone)}</span></p><div class="beta-trip-finance-row"><div class="beta-trip-spending" data-beta-shared="spending"><button type="button" class="beta-spending-link" data-action="view-expenses" data-tab="expenses" aria-label="View trip expenses"><span aria-label="Trip spending">${glyph('wallet')}</span><strong data-beta-total>${spend}</strong></button></div><aside class="beta-hero-side"><button type="button" class="beta-hero-share" data-action="beta-share-trip" aria-label="Trip link" title="Share member trip link">${glyph('share')}</button><div class="beta-hero-ai">${action(`${glyph('spark')} Plan with AI`,'ai-plan','','quiet')}</div></aside></div></div>${credit?.outerHTML||''}</section>`;
}
const tripSections=[['itinerary','route','Itinerary'],['map','map','Route'],['expenses','wallet','Expenses'],['places','pin','Places'],['documents','file','Documents'],['checklist','checklist','Checklist'],['people','people','People & settings']];
function tripTools(current){const mobileCurrent=['itinerary','map'].includes(current)?'expenses':current;return `<details class="beta-trip-tools"><summary aria-label="More trip sections">${glyph('dots')}<span>Trip tools</span>${glyph('chevron')}</summary><nav aria-label="More trip sections">${tripSections.slice(2).filter(([name])=>name!==mobileCurrent).map(([name,ic,label])=>nav(name,ic,label,current)).join('')}</nav></details>`;}
function commands(s,state){const back=tripBack(s.trip,state),current=state.betaRoute?'map':state.tab;return `<div class="beta-tabs-anchor" data-beta-tabs-anchor aria-hidden="true"></div><div class="beta-trip-chrome" data-beta-shell="chrome"><div class="beta-trip-actionbar" aria-hidden="true" inert><a href="${back}" data-nav data-pocket-back aria-label="Back">${glyph('back')}</a><strong>${e(s.trip.name)}</strong><span class="beta-title-flight" aria-hidden="true">${e(s.trip.name)}</span>${pocketTripNotificationButton()}</div><nav class="trip-commands beta-page-pills" aria-label="Trip views"><div class="beta-all-tabs">${tripSections.map(([name,ic,label])=>nav(name,ic,label,current)).join('')}</div></nav></div>`;}

function dayIndex(s,state,map=false){
 const days=itineraryDates(s),focus=map?state.mapDay||'all':state.betaDay||days.find(d=>!state.collapsed.has(d))||days[0],page=Math.max(0,Math.min(Number.isInteger(state.betaDayPage)?state.betaDayPage:Math.floor(Math.max(0,days.indexOf(focus))/7),Math.floor((days.length-1)/7))),visible=days.slice(page*7,page*7+7),label=date=>date==='all'?'All days':date==='unscheduled'?'Ideas':date<s.trip.start_date||date>s.trip.end_date?'Extra date':`Day ${1+Math.round((Date.parse(date)-Date.parse(s.trip.start_date))/86400000)}`;
 const dayAction=map?'beta-map-day':'jump-day';
 return `<aside class="day-index beta-day-index" data-beta-day-page="${page}" aria-label="${map?'Route days':'Jump to a day'}"><label class="beta-day-select"><span>${map?'Route for':'Choose a day'}</span><select data-beta-day-select="${map?'map':'itinerary'}" aria-label="${map?'Route day':'Choose a day'}">${map?`<option value="all" ${focus==='all'?'selected':''}>All days</option>`:''}${days.map(d=>`<option value="${d}" ${focus===d?'selected':''}>${label(d)} · ${dateLabel(d)}</option>`).join('')}<option value="unscheduled" ${focus==='unscheduled'?'selected':''}>Ideas</option></select></label>${map?action('All days','beta-map-day','data-day="all" aria-current="'+(focus==='all'?'step':'false')+'"','quiet beta-day-overview'):''}<div class="beta-day-window">${visible.map(d=>`<button type="button" data-action="${dayAction}" data-day="${d}" aria-current="${focus===d?'step':'false'}"><span class="index-dot">${label(d).replace('Day ','')}</span><span>${label(d)}<small>${dateLabel(d)}</small></span></button>`).join('')}</div>${days.length>7?`<div class="beta-day-pagination">${action(glyph('back'),'beta-day-page',`data-page="${page-1}" ${page===0?'disabled':''} aria-label="Previous seven days"`,'quiet')}<span>${page*7+1}–${Math.min(days.length,page*7+7)} / ${days.length}</span>${action(glyph('arrow'),'beta-day-page',`data-page="${page+1}" ${(page+1)*7>=days.length?'disabled':''} aria-label="Next seven days"`,'quiet')}</div>`:''}${action(`${glyph('spark')} Ideas`,dayAction,'data-day="unscheduled" aria-current="'+(focus==='unscheduled'?'step':'false')+'"','quiet beta-day-ideas')}${map?`<div class="beta-route-links">${navigationLinks(mapDayRoutes(s,state.mapDay||'all').filter(route=>state.mapDay!=='all'&&state.mapDay?true:visible.includes(route.date)))}</div>`:''}</aside>`;
}
// Filled underlays give the existing recognisable category symbols a consistent
// duotone treatment without changing the taxonomy or visit behaviour.
function placeSymbol(type){
 const fills={temple:'M5 21V18H7V14H9V10H15V14H17V18H19V21Z',church:'M5 21V11L12 5L19 11V21Z',mosque:'M5 21V12H7C7 8 12 6 12 6S17 8 17 12H19V21Z',station:'M5 4Q12 1 19 4V18H5Z',bus:'M4 5Q12 2 20 5V19H4Z',airport:'M3 12L10 10L12 3L14 10L21 12L14 14L12 21L10 14Z',ferry:'M4 12L12 8L20 12L18 20H6Z',food:'M4 4H10V10H4ZM15 4H19V14H15Z',cafe:'M3 8H16V16Q16 21 11 21H8Q3 21 3 16Z',shopping:'M5 8H19L21 21H3Z',nature:'M4 17Q2 3 21 3Q22 20 8 20Z',beach:'M5 7Q12-1 21 8ZM3 18Q8 14 12 18Q17 21 22 18V22H3Z',viewpoint:'M2 21L9 7L13 13L17 5L23 21Z',museum:'M3 8L12 2L21 8ZM5 10H19V21H5Z',attraction:'M3 8L12 2L21 8ZM5 10H19V21H5Z',stay:'M3 10H21V20H3Z',nightlife:'M5 3H19L17 11L12 15L7 11Z',other:'M5 10A7 7 0 0 1 19 10Q19 15 12 21Q5 15 5 10Z'};
 return placeGlyph(type.icon,'beta-place-symbol').replace(/(<svg[^>]*>)/,`$1<path d="${fills[type.id]||fills.other}" fill="currentColor" stroke="none" opacity=".19"/>`);
}
function refineJourneys(content,s){
 content.querySelectorAll('.transport-connector').forEach(card=>{
  card.classList.add('beta-journey');
  const main=card.querySelector('.transport-main');
  if(main&&!main.querySelector('.transport-details')){const detail=document.createElement('details');detail.className='transport-details';const summary=document.createElement('summary'),body=document.createElement('div');body.className='transport-expanded';main.querySelectorAll(':scope>.transport-heading,:scope>.transport-route').forEach(node=>summary.append(node));const leg=s.transports?.find(row=>row.id===card.dataset.transport);summary.insertAdjacentHTML('beforeend',`<span class="transport-summary-meta">${e([leg?.departure_time?.slice(0,5),leg?.arrival_time?.slice(0,5)].filter(Boolean).join(' → '))}</span><span class="transport-chevron">${glyph('chevron')}</span>`);[...main.childNodes].forEach(node=>body.append(node));detail.append(summary,body);main.append(detail);card.classList.add('transport-compact');}

  const route=card.querySelector('.transport-route'),from=route?.querySelector('.transport-from'),to=route?.querySelector('.transport-to'),transportGlyph=card.querySelector('.transport-glyph');
  if(from&&to){const middle=document.createElement('span');middle.className='beta-journey-mode';middle.setAttribute('aria-hidden','true');middle.innerHTML=transportGlyph?.innerHTML||'';route.querySelector('.transport-route-arrow')?.replaceWith(middle);transportGlyph?.setAttribute('hidden','');from.insertAdjacentHTML('afterbegin','<small>From</small>');to.insertAdjacentHTML('afterbegin','<small>To</small>');}
 });
 content.querySelectorAll('.day-stay').forEach(card=>{card.classList.add('beta-stay-row');const icon=card.querySelector('.day-stay-icon');if(icon)icon.innerHTML=glyph('key');});
 content.querySelectorAll('.day-route>.entry').forEach(entry=>{
  const main=entry.querySelector('.entry-main');if(!main)return;
  const record=s.entries.find(row=>row.id===entry.dataset.entry),place=s.places.find(row=>row.id===record?.place_id),type=placeType(place||{}),marker=entry.querySelector('.place-type-marker');
  entry.dataset.placeType=type.id;
  if(marker){const complete=marker.querySelector('.place-marker-complete')?.outerHTML||'';marker.innerHTML=placeSymbol(type)+complete;}
  const schedule=entry.querySelector('.entry-time');if(schedule){schedule.classList.add('beta-entry-schedule');main.prepend(schedule);}
  let footer=entry.querySelector('.entry-footer');if(!footer){footer=document.createElement('div');footer.className='entry-footer';main.append(footer);}
  const moves=document.createElement('span');moves.className='beta-entry-moves';moves.setAttribute('role','group');moves.setAttribute('aria-label','Move this stop');
  entry.querySelectorAll('[data-action="move-entry"]').forEach(button=>{button.title=button.textContent.trim();button.setAttribute('aria-label',button.title);button.querySelector('span')?.remove();moves.append(button);});
  if(moves.childElementCount)footer.append(moves);
 });
 content.querySelectorAll('.transport-connector').forEach(card=>{const files=card.querySelector('.transport-tickets');if(files){files.classList.add('beta-ticket-action');files.querySelectorAll('.linked-document>span').forEach(span=>{if(/^Ticket/.test(span.textContent))span.textContent='View '+span.textContent.toLowerCase();});card.append(files);}});
 content.querySelectorAll('.day').forEach(day=>{
  const heading=day.querySelector('.day-heading'),date=day.dataset.day,title=day.querySelector('.day-title');
  day.classList.add('beta-day-chapter');
  if(heading){const art=document.createElement('span');art.className='beta-day-art';art.setAttribute('aria-hidden','true');art.innerHTML=themeDayArt(tripTheme(s.trip));heading.append(art);}
  day.querySelector('.day-number .trip-theme-art')?.remove();
  if(title&&date!=='unscheduled'){
   const today=title.querySelector('.today-badge')?.outerHTML||'';
   title.innerHTML=`<strong class="beta-day-date">${e(dateLabel(date,{month:'long',day:'numeric'}))}</strong><span class="beta-day-weekday">${e(dateLabel(date,{weekday:'long',month:undefined,day:undefined}))}</span>${today}`;
  }
  const stays=[...day.querySelectorAll('.day-stay')],group=document.createElement('section');group.className='beta-day-stays';group.setAttribute('aria-label','Stays and check-in details');
  stays.forEach(stay=>{group.append(stay);const notes=stay.querySelector('.day-stay-notes');if(notes){const detail=document.createElement('details');detail.className='beta-stay-notes';detail.innerHTML='<summary>Notes</summary>';notes.replaceWith(detail);detail.append(notes);}const label=stay.querySelector('.day-stay-label');if(label)label.innerHTML=label.innerHTML.replace('Stay · ','').replace('Staying here','Staying');});
  if(stays.length)day.querySelector('.day-details').append(group);
  // Stay bookings already remain in the heading. Keep transport shortcuts there
  // too: the ticket inside a collapsed day is otherwise not reachable.
  const visible=new Set([...group.querySelectorAll('[data-action="open-document"]')].map(button=>button.dataset.id));
  day.querySelectorAll('.day-tickets .day-ticket').forEach(row=>{row.querySelectorAll('[data-action="open-document"]').forEach(button=>{if(visible.has(button.dataset.id))button.remove();});if(!row.querySelector('[data-action="open-document"]'))row.remove();});
  day.querySelectorAll('.day-stay-context:empty,.day-tickets:empty,.day-route:empty').forEach(node=>node.remove());
 });
}
function tripFrame(s,state,original,body){
 const view=state.betaRoute?'map':state.tab;
 const html=`<main id="main" class="beta-main beta-trip-main workspace" data-travel-theme="${tripTheme(s.trip)}" data-beta-view="${view}" tabindex="-1">${hero(s,state,original)}${commands(s,state)}<section class="beta-live-surface trip-surface" aria-label="${state.betaRoute?'Route':e(state.tab)}">${body}</section></main>`;
 if(!s._pocketPartial)return html+footer(tripTheme(s.trip));
 const fragment=dom(html);
 // A preview is never an editable snapshot. Only navigation remains active;
 // all real action/data identifiers return with the authoritative full plan.
 for(const node of fragment.querySelectorAll('[data-action]'))if(!['tab','beta-route','view-expenses'].includes(node.dataset.action)){
  if(node.tagName==='BUTTON')node.disabled=true;else{node.removeAttribute('data-action');node.setAttribute('aria-disabled','true');}
 }
 fragment.querySelectorAll('[draggable]').forEach(node=>node.removeAttribute('draggable'));
 fragment.querySelectorAll('.entry-drag-handle,.day-add,.beta-plan-actions,.beta-plan-view-actions,.entry-actions').forEach(node=>node.remove());
 const box=document.createElement('div');box.append(fragment);return box.innerHTML+footer(tripTheme(s.trip));
}
export function workspace(s,state,user){
 context={s,state,user};const days=itineraryDates(s);
 initialisePocketDays(s,state,user);
 const fragment=dom(live.workspace(s,s._pocketPartial?{...state,tab:'itinerary'}:state,user)),original=fragment.querySelector('main'),content=original.querySelector('.trip-content'),map=original.querySelector('.map-panel');
 if(s._pocketPartial&&(state.tab!=='itinerary'||state.betaRoute||(state.betaDay&&state.betaDay!==s._pocketDay)))return tripFrame(s,state,original,journeyLoader({label:'Loading this trip section'}));
 if(s._pocketPartial)content.querySelectorAll('.day[data-day]').forEach(day=>{if(day.dataset.day!==s._pocketDay)day.remove();});
 // Bulk reset actions belong only to the existing Trip settings disclosure.
 if(state.tab!=='people')content.querySelectorAll('.reset-section').forEach(node=>node.remove());
 else {
  const settings=content.querySelector('#maps-toggle')?.closest('.panel');
  if(settings){
   content.querySelectorAll('.reset-section').forEach(node=>node.remove());
   const summaries={itinerary:'Clear scheduled stops. Keep saved places.',places:'Remove saved places and their scheduled stops.',all:'Clear plans, places, checklist, documents and expenses.'};
   if(!s._offline&&isTripAdmin(s,user))settings.insertAdjacentHTML('beforeend',['itinerary','places','all'].map(scope=>{const reset=TRIP_RESETS[scope];return `<section class="reset-section pocket-reset-section" aria-label="${e(reset.title)}"><div class="reset-option"><div><h3>${e(reset.title)}</h3><p>${summaries[scope]}</p></div>${action(`${glyph('trash')} Review`,'reset-trip',`data-scope="${scope}" aria-label="Review: ${e(reset.title)}"`,'quiet')}</div></section>`;}).join(''));
  }
 }
 // Retain existing actions and chronological records; adapt only their presentation.
 refineJourneys(content,s);
 content.querySelectorAll('[data-action="schedule-place"]').forEach(node=>node.remove());
 content.querySelectorAll('[data-action="share-itinerary"]').forEach(node=>{if(state.tab==='people')node.closest('section')?.remove();});
 content.querySelectorAll('.content-toolbar h2').forEach(node=>node.remove());
 if(state.tab==='expenses'&&s.trip.expense_provider!=='sharepenny'){
   content.querySelector('.content-toolbar')?.insertAdjacentHTML('beforeend',action(`${glyph('settings')} Settings`,'beta-expense-settings','','paper'));
   if(s.trip.expense_simplify===false&&(!state.expenseTab||state.expenseTab==='overview')){
    const panel=content.querySelector('.expense-layout>aside>section:last-child');
    if(panel){const rows=directDebts(s.expenses,s.settlements),name=id=>s.participants.find(p=>p.user_id===id)?.display_name||'Traveller';panel.innerHTML=`<h3>Direct debts</h3>${rows.map(row=>`<div class="settlement"><strong>${e(name(row.from_id))} → ${e(name(row.to_id))}</strong><p>${tripMoney(row.amount_minor,s.trip)}</p>${action('Record transfer','settle',`data-from="${row.from_id}" data-to="${row.to_id}" data-amount="${row.amount_minor}"`,'quiet')}</div>`).join('')||'<p>All settled.</p>'}`;}
   }
 }
 if(state.tab==='expenses'&&s.trip.expense_provider!=='sharepenny')refineNativeExpenses(content,s,user);
 content.querySelectorAll('.trip-illustration,.trip-atmosphere').forEach(node=>node.remove());
 const heading=content.querySelector('.itinerary-heading-block');
 if(heading){heading.className='beta-plan-toolbar';heading.innerHTML=`<div class="beta-plan-actions">${action(`${glyph('plus')} Add stop`,'add-entry',`data-day="${e(state.betaDay||days[0]||'unscheduled')}"`,'primary')}${action(`${glyph('train')} Add transport`,'add-transport',`data-day="${e(state.betaDay||days[0]||'unscheduled')}"`)}</div><div class="beta-plan-view-actions">${action(days.every(d=>state.expandedDays?.has(d)&&!state.collapsed.has(d))?'Collapse all':'Expand all','beta-toggle-days','aria-expanded="'+String(days.every(d=>state.expandedDays?.has(d)&&!state.collapsed.has(d)))+'"','quiet')}${action(glyph('share'),'beta-share','aria-label="Share itinerary" title="Share read-only itinerary"','quiet')}</div>`;content.querySelector('.itinerary-controls')?.remove();}
 content.querySelectorAll('.places-transports .transport-connector').forEach(card=>card.classList.add('beta-journey'));
 if(state.betaRoute&&!s.trip.maps_enabled){content.innerHTML=`<div class="subview-head"><div><h2>Your route</h2><p>See your saved places on the map.</p></div>${action('Enable map','toggle-map','','primary')}</div>`;}
 refineMobileItinerary(content,s,state);
 if(state.tab==='places'&&!s.places?.length&&!s.transports?.length)content.querySelector('.category-tabs')?.remove();
 refineMobileCollections(content,s,state);
 refinePocketItinerary(content,s,state,user);
 refinePocketCollections(content,s,state,user);
 if(state.tab==='expenses'&&s.trip.expense_provider!=='sharepenny')refinePocketFinance(content,s,state,user);
 if(state.tab==='itinerary'&&!state.betaRoute)content.querySelector('.beta-plan-toolbar')?.prepend(dom(dayIndex(s,state)));
 return tripFrame(s,state,original,`${state.betaRoute?`<div class="beta-day-board beta-map-board">${dayIndex(s,state,true)}<div class="beta-route-workspace">${map?.outerHTML||content.innerHTML}</div></div>`:state.tab==='itinerary'?`<div class="beta-day-board"><div class="beta-itinerary-days">${content.innerHTML}</div></div>${s._pocketPartial?journeyLoader({label:'Loading the rest of your trip'}):''}`:content.innerHTML}`);
}
export function workspaceLoading(t,state){
 if(state.preview)return workspace(state.preview,state,{id:''});
 const s={trip:t,participants:[],expenses:[],_loading:true};context={s,state:{...state,tab:'itinerary'},user:null};appearance(t,true);
 const original=dom(live.workspaceLoading(t,state));
 original.append(dom(`<div class="trip-expense-summary"><strong>${t.expense_provider==='sharepenny'?`<span data-sharepenny-total="${e(t.id)}"><span class="beta-money-pending" aria-label="Loading total"></span></span>`:(Number.isSafeInteger(Number(t.total_minor))&&t.total_minor!=null?tripMoney(Number(t.total_minor),t):'<span class="beta-money-pending" aria-label="Loading total"></span>')}</strong></div>`));
 const preview=dom(hero(s,state,original));
 const box=document.createElement('div');box.append(preview);
 return `<main id="main" class="beta-main beta-trip-main workspace" data-travel-theme="${tripTheme(t)}" data-beta-view="itinerary" tabindex="-1" aria-busy="true">${box.innerHTML}${journeyLoader({label:"Opening your itinerary"})}</main>${footer(tripTheme(t))}`;
}
function globalPage(html,kind){context=null;appearance(null,false);const fragment=dom(html),main=fragment.querySelector('main');refineMobileCollections(main||fragment);refinePocketCollections(main||fragment);if(kind==='trips')refinePocketTripLibrary(main||fragment);return `<main id="main" class="beta-main beta-${kind}" tabindex="-1">${main?.innerHTML||html}</main>${footer()}`;}
export function tripsPage(...args){
 const fragment=dom(live.tripsPage(...args));
 if(!args[0]?.length)fragment.querySelector('.trip-filters')?.remove();
 fragment.querySelectorAll('.trip-card-total>span').forEach(node=>node.innerHTML=glyph('wallet'));
 for(const card of fragment.querySelectorAll('.trip-card')){
  const cover=card.querySelector('.trip-cover'),status=card.querySelector('.trip-status'),label=cover?.querySelector(':scope>.pill');
  if(label){label.classList.add('beta-trip-card-label');card.querySelector('.trip-card-chips')?.append(label);}
  if(cover&&status){status.classList.add('beta-trip-card-status');status.textContent=status.classList.contains('status-upcoming')?'Upcoming':status.classList.contains('status-past')?'Completed':status.classList.contains('status-ongoing')?'Ongoing':'Archived';cover.prepend(status);}
 }
 refinePocketTrips(fragment,args[0]||[]);
 const box=document.createElement('div');box.append(fragment);return globalPage(box.innerHTML,'trips');
}
function homeSharePennyTotal(trip){
 return `<span data-sharepenny-total="${e(trip.id)}" data-home-sharepenny-total role="status"></span>`;
}

export function dashboard(...args){
 if(shouldShowWelcome({user:args[6],tripCount:args[0]?.length||0,opened:welcomeOpened()})){context=null;return welcomePage()+'</div>';}
 const fragment=dom(live.dashboard(...args)),main=fragment.querySelector('main'),section=fragment.querySelector('.ongoing-trip-section'),trips=args[0]||[],now=args[4]||new Date();
 main.querySelectorAll('.home-hero,.home-ai-section,.home-library-link,main>h1').forEach(node=>node.remove());
 const ongoing=section&&section.getAttribute('aria-label')?.startsWith('Ongoing'),card=section?.querySelector('.ongoing-trip-card');
 if(!ongoing)main.insertAdjacentHTML('afterbegin',`<section class="beta-home-welcome"><p class="pocket-home-greeting">Hi, ${e(String(args[6]?.name||'traveller').trim().split(/\s+/)[0]||'traveller')}</p><h1>Where to next<span>?</span></h1><div class="beta-home-plan-box">${action(`${glyph('spark')} Plan with AI`,'home-ai-plan','','quiet')}<div>${action(`${glyph('plus')} Create a trip`,'new-trip','','primary')}${action('Join a trip','join','','paper')}</div></div></section>`);
 if(card){
  const id=card.querySelector('h2 a')?.getAttribute('href')?.split('/').pop(),row=(args[3]||[]).find(row=>row.trip.id===id),t=row?.snapshot?.trip||trips.find(row=>row.id===id);
  if(t){
   const original=dom(live.workspaceLoading(t,{})),sample=row?.snapshot||{trip:t,expenses:[],participants:[]};
   card.dataset.betaBannerTheme=tripTheme(t);
   const total=t.expense_provider==='sharepenny'?homeSharePennyTotal(t):card.querySelector('.ongoing-trip-total strong')?.innerHTML||tripMoney(t.total_minor||0,t);
   original.append(dom(`<div class="trip-expense-summary"><strong>${total}</strong></div>`));
   const banner=dom(hero(sample,{tripReturn:'/'},original)).firstElementChild;
   banner.classList.add('beta-home-trip-banner');banner.removeAttribute('data-beta-shell');banner.removeAttribute('aria-labelledby');const back=banner.querySelector('.beta-trip-back');if(back){back.className='beta-home-trip-status';back.outerHTML=`<div class="beta-home-trip-status">${card.querySelector('.ongoing-trip-label')?.outerHTML||''}</div>`;}banner.querySelector('[data-action=invite]')?.remove();banner.querySelector('.beta-hero-ai')?.remove();banner.querySelector('.beta-hero-side')?.remove();
   const title=banner.querySelector('h1'),heading=document.createElement('h2');heading.dataset.betaShared='title';heading.innerHTML=`<a href="/beta/trips/${e(t.id)}" data-nav>${e(t.name)}</a>`;title.replaceWith(heading);
   card.querySelector('.ongoing-trip-footer')?.remove();card.dataset.betaOpenTrip=t.id;
   const spending=banner.querySelector('.beta-spending-link');if(spending){const link=document.createElement('a');link.className=spending.className;link.href=`/beta/trips/${t.id}?tab=itinerary`;link.dataset.nav='';link.setAttribute('aria-label','Open trip itinerary');link.innerHTML=spending.innerHTML;spending.replaceWith(link);}banner.querySelector('h2 a').dataset.betaOpenLink='';
   card.querySelectorAll('.ongoing-trip-heading,.home-trip-progress').forEach(node=>node.remove());
   card.prepend(banner);
  }
  card.classList.add(ongoing?'beta-home-ongoing':'beta-home-upcoming');
 }
 refinePocketHome(fragment,trips);
 refineHomeAgenda(fragment,args[3]||[],now);
 const box=document.createElement('div');box.append(fragment);return globalPage(box.innerHTML,'home');
}
export function documentsView(...args){
 context=null;const fragment=dom(live.documentsView(...args)),[s,,own]=args;
 if(!s.documents?.length)fragment.querySelector('.document-filters')?.remove();
 if(own){const rows=s.documents||[],key=row=>row.trip_id||'previous',trips=[...new Map([...(s.trips||[]).map(trip=>[trip.id,trip.name]),...rows.map(row=>[key(row),key(row)==='previous'?'Previous trips':(s.trips||[]).find(trip=>trip.id===row.trip_id)?.name||row.trip_name||'Trip'])]).entries()],visible=rows.filter(row=>args[5]==='all'||!args[5]||row.kind===args[5]);
  fragment.querySelectorAll('.document-card').forEach((node,i)=>node.dataset.betaDocumentTrip=key(visible[i]||{}));
  if(trips.length)fragment.querySelector('.document-filters')?.insertAdjacentHTML('afterend',`<label class="beta-document-trip-filter">Trip<select data-beta-document-trip aria-label="Filter documents by trip"><option value="all">All trips</option>${trips.map(([id,name])=>`<option value="${e(id)}">${e(name)}</option>`).join('')}</select></label>`);
 }
 refineMobileCollections(fragment,s);
 refinePocketCollections(fragment,s);
 const box=document.createElement('div');box.append(fragment);return box.innerHTML;
}
export function connectionsPage(){context=null;appearance(null,false);return `<main id="main" class="beta-main beta-connections" tabindex="-1"><div class="beta-global-heading"><a class="beta-connections-back" href="/beta/you" data-nav data-pocket-back>${glyph('back')} Back</a></div><div id="ai-page" data-view="connections">${journeyLoader({label:'Opening connections'})}</div></main>`;}
export function youPage(user,offline=false){context=null;appearance(null,false);return pocketYouPage(user,offline)+footer();}
export function signedOut(){context=null;return dashboard([], 'all');}
