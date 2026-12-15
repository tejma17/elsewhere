import {escapeHtml as e,dateLabel,placeTags} from '../public/js/domain.js';
import {clearLegacyDialogPalette} from './dialog-palette.js';
import {sectionPocketDetails} from './pocket-layout-polish.js';
import {createWeatherClient,weatherLocation,weatherZone,weatherClock,forecastWindow,weatherTripVisible,weatherCacheTtl,weatherLeadDays,rainfallAmount,forecastCondition,weatherRisk,forecastHour,visitForecast,temperature,temperatureRange} from './weather-data.js';
import {createWeatherLocator,weatherTarget} from './weather-location.js';
import {findWeatherNotices,createWeatherNoticeLedger,createWeatherNoticeQueue} from './weather-notices.js';
import {createWeatherDemoController} from './weather-demo.js';
import {weatherDayPlan,resolveWeatherPlan,weatherPlanGroups,weatherScopeForecast,weatherPlanKey,weatherDaySummary} from './weather-plan.js';
import {weatherCoveragePlan,weatherCoverageTargets,resolveWeatherCoverage} from './weather-coverage.js';
import {dayWeatherHours,placeWeatherHours,weatherImpactWindows} from './weather-timeline.js';
import {createAirQualityClient,airQualityAvailable,airQualityCategory,airQualityForHours,combineAirQuality} from './air-quality.js';
import {scheduleWeatherWork} from './weather-work.js';
export {captureItineraryViewport,restoreItineraryViewport} from './itinerary-viewport.js';

const paths={
 sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1"/>',
 moon:'<path d="M20 14A8 8 0 0 1 10 4a8 8 0 1 0 10 10Z"/>',
 cloud:'<path d="M6 18a4 4 0 1 1 .7-7.9 6 6 0 0 1 11.6 0A4 4 0 1 1 18 18Z"/>',
 partly:'<circle cx="8" cy="8" r="3"/><path d="M8 2v1M2 8h1m1-4 1 1m8-1-1 1M7 20a4 4 0 0 1-.5-8 5 5 0 0 1 9.6-.5A4.3 4.3 0 1 1 18 20Z"/>',
 'night-cloud':'<path d="M12 3a5 5 0 0 0 5 7M8 3a6 6 0 0 0-3 10M6 20a4 4 0 0 1 0-8 5 5 0 0 1 9.5-.7A4.4 4.4 0 1 1 18 20Z"/>',
 rain:'<path d="M6 14a4 4 0 1 1 1-7.9 5.5 5.5 0 0 1 10.5.9 3.5 3.5 0 1 1 .5 7M8 17l-1 3m6-3-1 3m6-3-1 3"/>',
 'rain-possible':'<path d="M6 13a4 4 0 1 1 1-7.9 5.5 5.5 0 0 1 10.5.9 3.5 3.5 0 1 1 .5 7H6Zm6 2.5c-1.5 1.8-2.5 3-2.5 4.2a2.5 2.5 0 0 0 5 0c0-1.2-1-2.4-2.5-4.2Z"/>',
 snow:'<path d="M6 13a4 4 0 1 1 1-7 5.5 5.5 0 0 1 10.5 1A3.5 3.5 0 0 1 18 14M7 17v5m-2-4 4 3m0-3-4 3m12-4v5m-2-4 4 3m0-3-4 3"/>',
 ice:'<path d="M6 13a4 4 0 1 1 1-7 5.5 5.5 0 0 1 10.5 1A3.5 3.5 0 0 1 18 14M8 16l-2 4h4m6-4-2 4h4"/>',
 storm:'<path d="M6 14a4 4 0 1 1 1-8 5.5 5.5 0 0 1 10.5 1A3.5 3.5 0 0 1 18 14M13 12l-5 6h4l-1 5 6-8h-5"/>',
 wind:'<path d="M3 7h12a3 3 0 1 0-3-3M2 12h17a3 3 0 1 0-3-3M4 17h9a3 3 0 1 1-3 3"/>',
 fog:'<path d="M6 11a4 4 0 1 1 1-7 5.5 5.5 0 0 1 10.5 1A3.5 3.5 0 0 1 18 12M3 16h18M5 20h14"/>',
 info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10h.01"/>',
 unknown:'<path d="M6 17a4 4 0 1 1 1-8 5.5 5.5 0 0 1 10.5 1A3.5 3.5 0 0 1 18 18M10 12a2 2 0 1 1 3 2v1M13 18h.01"/>'
};
export const weatherIcon = name => `<svg class="itinerary-weather-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name==='heat'?'sun':name] || paths.unknown}</svg>`;
const possibleRainLabel=condition=>condition.icon==='rain-possible'?`<span class="weather-possible-label">${e(condition.label)}</span>`:'';
let client,airClient;
let locator,context={};
export function configureWeatherContext(next){context=next;notices?.wake();queueMicrotask(()=>{if(betaOnly())weatherDemo().sync();});}
const areas=()=>locator ||= createWeatherLocator();
const forecasts=()=>client ||= createWeatherClient();
const airForecasts=()=>airClient ||= createAirQualityClient();
const betaOnly=()=>!globalThis.document?.documentElement?.hasAttribute('data-pocket-live');
const node=(doc,tag,cls,html='')=>{const n=doc.createElement(tag);n.className=cls;n.innerHTML=html;return n;};
let notices,demoController;
function currentNoticeScope(){
 const {store,snapshot}=context,main=globalThis.document?.querySelector('.beta-trip-main [data-beta-trip-id]');
 return betaOnly()&&store?.user?.id&&weatherTripVisible(snapshot?.trip)&&main?.dataset.betaTripId===snapshot.trip.id?{owner:store.user.id,tripId:snapshot.trip.id}:null;
}
export function weatherNoticeHtml(items){
 const groups=new Map(),demo=items.length>0&&items.every(item=>item.demo===true);
 const rank=item=>item.kind==='rain'?Math.max(item.rainPeak/7.5,item.rainTotal/30,item.rainThreeHour/15,item.rainWetRun/4):item.value;
 for(const item of items){const key=`${item.date}:${item.kind}`,group=groups.get(key)||{...item,areas:new Set()};group.areas.add(item.location.area||item.location.name);if(rank(item)>rank(group)||(rank(item)===rank(group)&&item.worsened))Object.assign(group,{...item,areas:group.areas});groups.set(key,group);}
 return `<section class="weather-notice-sheet"><p class="weather-notice-intro">${demo?'Demo only. This is sample weather to preview how a warning will appear.':'Weather may affect your next few days. These are model forecasts, not official weather warnings.'}</p><div class="weather-notice-list">${[...groups.values()].sort((a,b)=>a.date.localeCompare(b.date)).map(item=>`<article class="weather-notice-item">${weatherIcon(item.kind)}<div><p class="weather-notice-date">${demo?'Demo · ':''}${e(dateLabel(item.date,{weekday:'short',month:'short',day:'numeric'}))}${item.worsened?' · Forecast changed':''}</p><h3>${e(item.title)}</h3><p>${e(item.detail)}</p><small>${e([...item.areas].slice(0,3).join(' · '))}${item.areas.size>3?` · +${item.areas.size-3} more areas`:''}</small></div></article>`).join('')}</div><p class="weather-notice-source">${demo?'Sample data only. Your real forecast and itinerary are unchanged.':`Forecast by <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a> · ${retrievedText({fetchedAt:Math.max(...items.map(item=>item.fetchedAt))})}. Forecast estimates can change.`}</p></section>`;
}
const weatherNoticeBlocked=()=>document.hidden||Boolean(document.querySelector('dialog[open]'))||!context.dialogs;
async function presentWeatherNotices(items){
 const scope=currentNoticeScope();
 if(!scope||items.some(item=>item.tripId&&item.tripId!==scope.tripId))return false;
 const demo=items.every(item=>item.demo===true);
 const form=await context.dialogs.present({title:demo?'Demo weather warning':items.some(item=>item.worsened)?'Weather has changed':'Check the weather',allowOffline:true,body:weatherNoticeHtml(items),onMount:form=>{
  const modal=form.closest('dialog'),theme=document.querySelector('.beta-trip-main')?.dataset.travelTheme;
  const mountedScope=currentNoticeScope();if(!mountedScope||mountedScope.owner!==scope.owner||mountedScope.tripId!==scope.tripId){modal?.close();return;}
  if(modal){modal.classList.add('pocket-detail-modal');if(theme)modal.dataset.betaTripTheme=theme;clearLegacyDialogPalette(modal);}
  const close=form.querySelector('.modal-actions [data-action="close-modal"]');if(close)close.textContent='Got it';
 }});
 return Boolean(form?.isConnected&&form.closest('dialog')?.open);
}
function weatherDemo(){
 return demoController ||= createWeatherDemoController({current:()=>currentNoticeScope()?{owner:context.store.user.id,trip:context.snapshot.trip}:null,blocked:weatherNoticeBlocked,present:item=>presentWeatherNotices([item])});
}
function noticeQueue(){
 return notices ||= createWeatherNoticeQueue({ledger:createWeatherNoticeLedger(),current:currentNoticeScope,
  blocked:weatherNoticeBlocked,
  eligible:item=>forecastWindow(item.date,item.location.zone)==='available'&&weatherLeadDays(item.date,item.location.zone)<=3&&Date.now()-item.fetchedAt<weatherCacheTtl(context.snapshot?.trip)&&(!item.planKey||item.planKey===weatherPlanKey(currentWeatherScopes(item.date,item.location.key))),
  present:presentWeatherNotices
 });
}
const coverageBySnapshot=new WeakMap(),noticeChecks=new WeakMap();
function coverageFor(snapshot,date){
 let dates=coverageBySnapshot.get(snapshot);
 if(!dates){dates=new Map();coverageBySnapshot.set(snapshot,dates);}
 if(!dates.has(date))dates.set(date,weatherCoveragePlan(snapshot,date));
 return dates.get(date);
}
function currentWeatherScopes(date,key){return context.snapshot?resolveWeatherCoverage(coverageFor(context.snapshot,date),areas()).filter(row=>row.location?.key===key):[];}
async function loadTripForecast(location,options,previous=forecasts().read(location,options)){
 const snapshot=context.snapshot,owner=context.store?.user?.id;
 const forecast=previous&&!previous.stale?previous:await forecasts().load(location,options);
 if(!owner||!snapshot||snapshot.trip.id!==options.trip?.id||!currentNoticeScope())return forecast;
 let checks=noticeChecks.get(snapshot);
 if(!checks){checks=new Map();noticeChecks.set(snapshot,checks);}
 if(checks.get(location.key)===forecast.fetchedAt)return forecast;
 checks.set(location.key,forecast.fetchedAt);
 void scheduleWeatherWork(()=>{
  if(context.store?.user?.id!==owner||context.snapshot!==snapshot||!currentNoticeScope())return;
  const dates=[...new Set([options.date,...(snapshot.entries||[]).filter(row=>!row.deleted).flatMap(row=>[row.date,row.arrival_date]),...(snapshot.transports||[]).filter(row=>!row.deleted).flatMap(row=>[row.departure_date,row.arrival_date])].filter(Boolean))];
  const scopes=Object.fromEntries(dates.map(date=>[date,currentWeatherScopes(date,location.key)]));
  noticeQueue().offer(findWeatherNotices({owner,trip:snapshot.trip,dates,location,previous,forecast,scopes}),{owner,tripId:snapshot.trip.id,locationKey:location.key,dates,fetchedAt:forecast.fetchedAt});
 }).catch(()=>{});
 return forecast;
}
function config(button){try{
 const targets=JSON.parse(button.dataset.weatherTargets||'[]'),coverage=JSON.parse(button.dataset.weatherCoverage||'null'),plan=coverage?resolveWeatherCoverage(coverage,areas()):resolveWeatherPlan(JSON.parse(button.dataset.weatherPlan||'[]'),areas()),locations=new Map(JSON.parse(button.dataset.weatherLocations||'[]').map(x=>[x.key,x]));
 if(!coverage)for(const target of targets){const location=areas().read(target);if(location)locations.set(location.key,location);}
 for(const row of plan)if(row.location)locations.set(row.location.key,row.location);
 return {targets,plan,coverage,locations:[...locations.values()],trip:JSON.parse(button.dataset.weatherTrip||'null'),date:button.dataset.weatherDate,time:button.dataset.weatherTime||'',unlocated:plan.length?plan.filter(row=>!row.location).length:targets.filter(x=>!areas().read(x)).length};
 }catch{return {targets:[],plan:[],locations:[],trip:null,date:'',time:'',unlocated:0};}}

function weatherButton(doc,locations,date,time,day=false,targets=[],trip={}){
 const button=node(doc,'button',day?'itinerary-day-weather':'itinerary-place-weather');
 button.type='button';button.dataset.action='itinerary-weather';button.dataset.weatherLocations=JSON.stringify(locations);button.dataset.weatherDate=date;button.dataset.weatherTime=time || '';button.dataset.weatherKind=day?'day':'visit';
 button.dataset.weatherTargets=JSON.stringify(targets);
 button.dataset.weatherTrip=JSON.stringify({id:trip.id,start_date:trip.start_date,end_date:trip.end_date,timezone:trip.timezone,archived:Boolean(trip.archived)});
 button.hidden=true;return button;
}
/** Called only on the protected renderer, before its DOM is serialized. */
export function refineItineraryWeather(content,snapshot){
 if(!betaOnly())return;
 const doc=content.ownerDocument,trip=snapshot.trip,visible=weatherTripVisible(trip);
 const records=new Map(snapshot.entries.map(row=>[row.id,row])),places=new Map(snapshot.places.map(row=>[row.id,row]));
 for(const day of content.querySelectorAll('.journal-day-list>.day')){
  const date=day.dataset.day,zone=weatherZone(snapshot.days?.find(x=>x.date===date)?.timezone || trip.timezone);
  const hasWeather=visible&&date!=='unscheduled'&&forecastWindow(date,zone)!=='past';
  for(const entry of day.querySelectorAll('.day-route>.entry')){
   if(entry.classList.contains('pocket-weather-entry'))continue;
   entry.classList.add('pocket-weather-entry');
   const record=records.get(entry.dataset.entry),place=places.get(record?.place_id);
   // Ideas have no date: don't pretend to have a visit forecast for them.
   entry.classList.add('weather-empty');entry.classList.toggle('weather-with-time',Boolean(record?.time));
   if(!hasWeather)continue;
   const location=weatherLocation(place,zone);
   const target=place&&record?weatherTarget(place,record,snapshot,zone):null;
   const meta=entry.querySelector('.pocket-entry-meta');if(!meta)continue;
   const button=weatherButton(doc,location?[location]:[],date,record?.time,false,target?[target]:[],trip);meta.append(button);
   let tags=entry.querySelector(':scope>.pocket-place-tags');
   if(!tags){tags=node(doc,'div','pocket-place-tags');entry.append(tags);}
   if(!entry.querySelector('.pocket-place-note'))entry.querySelector('.entry-title')?.append(node(doc,'span','pocket-weather-note-spacer'));
   // The options retain their original IDs, handlers and permissions.
  }
  const heading=day.querySelector('.day-heading');
  if(hasWeather&&heading&&!heading.querySelector('.itinerary-day-weather')){
   const coverage=coverageFor(snapshot,date),button=weatherButton(doc,[],date,'',true,weatherCoverageTargets(coverage),trip),right=heading.querySelector('.pocket-day-stays,.pocket-day-art');button.dataset.weatherCoverage=JSON.stringify(coverage);
   if(right)heading.insertBefore(button,right);else heading.append(button);
  }
 }
}
const scopeTemperature=row=>Math.round(row.min)===Math.round(row.max)?temperature(row.min):temperatureRange(row);
const forecastTemperature=row=>row.average?scopeTemperature(row):temperature(row.temp);
const emptyText=(date,locations)=>forecastWindow(date,locations[0]?.zone||'UTC')==='past'?'Forecasts are shown for upcoming visits.':forecastWindow(date,locations[0]?.zone||'UTC')==='future'?'Forecast not available yet. Check again nearer departure.':!locations.length?'Weather area could not be identified confidently from this place and trip.':'Weather is temporarily unavailable. Try again later.';
function summary(button){
 const cfg=config(button);
 if(!weatherTripVisible(cfg.trip)||forecastWindow(cfg.date,cfg.locations[0]?.zone||cfg.trip?.timezone)==='past')return {...cfg,items:[],row:null,stale:false};
 const items=cfg.locations.map(location=>({location,forecast:forecasts().read(location,{trip:cfg.trip,date:cfg.date})}));
 if(button.dataset.weatherKind!=='day'){
  const item=items[0],row=item&&visitForecast(item.forecast,cfg.date,cfg.time);
  return {...cfg,items,row,stale:Boolean(item?.forecast?.stale)};
 }
 const groups=weatherPlanGroups(cfg.plan,location=>forecasts().read(location,{trip:cfg.trip,date:cfg.date})),combined=weatherDaySummary(groups),shown=combined.included;
 return {...cfg,items,groups,shown,...combined,stale:items.some(x=>x.forecast?.stale),partial:combined.partial||cfg.unlocated>0,route:shown.length>1};
}
function paint(button){
 const value=summary(button),day=button.dataset.weatherKind==='day',outlook=weatherLeadDays(value.date,value.locations[0]?.zone||value.trip?.timezone)>3;let html,label;
 if(value.row){
  const condition=forecastCondition(value.row),text=day?scopeTemperature(value.row):forecastTemperature(value.row);
  html=`${weatherIcon(condition.icon)}<span>${text}${value.stale?'<span class="weather-stale-mark" aria-hidden="true">·</span>':''}</span>${possibleRainLabel(condition)}`;
  label=day?`${text}, ${condition.label}, ${value.coverage?'full-day forecast':value.fullDay?'full-day outlook':'during scheduled plans'}`:`Weather${value.time?' at '+value.time.slice(0,5):''}: ${condition.label}, ${text}${value.row.average?', full-day forecast':''}`;
  label+=`${value.partial?', some locations unavailable':''}${value.stale?', cached forecast':''}. View details`;
 }else{html='';label='';}
 button.hidden=!value.row;
 if(!day&&value.row)html=`${value.time?`<time class="pocket-place-time">${e(value.time.slice(0,5))}</time>`:''}<span class="weather-reading">${html}</span>`;
 if(button.innerHTML!==html)button.innerHTML=html;
 const risk=value.row&&weatherRisk(value.row,day||Boolean(value.row.average));
 if(outlook&&value.row)label+='. Early outlook; details may change as the date approaches';
 if(risk)label+=`. ${risk.detail}`;
 if(label){button.setAttribute('aria-label',label);button.title=label;}else{button.removeAttribute('aria-label');button.removeAttribute('title');}
 button.classList.toggle('weather-cached',value.stale);button.classList.toggle('weather-has-risk',Boolean(risk)&&!outlook);
 if(!day){
  const entry=button.closest('.entry'),tags=entry?.querySelector(':scope>.pocket-place-tags');
  entry?.classList.toggle('weather-empty',!value.row);entry?.classList.toggle('weather-with-time',Boolean(value.time));
  const meta=entry?.querySelector(':scope>.pocket-entry-meta');let staticTime=meta?.querySelector(':scope>.pocket-place-time');
  if(!value.row&&value.time&&meta){if(!staticTime){staticTime=node(button.ownerDocument,'time','pocket-place-time');meta.prepend(staticTime);}const time=value.time.slice(0,5);if(staticTime.textContent!==time)staticTime.textContent=time;}else staticTime?.remove();
  let badge=tags?.querySelector('.itinerary-weather-risk');
  if(risk&&tags){if(!badge){badge=node(button.ownerDocument,'button','itinerary-weather-risk');badge.type='button';badge.dataset.action='itinerary-weather';tags.prepend(badge);}for(const key of ['weatherLocations','weatherTargets','weatherDate','weatherTime','weatherKind','weatherTrip'])if(badge.dataset[key]!==button.dataset[key])badge.dataset[key]=button.dataset[key];const riskLabel=outlook?`${{rain:'Rain',storm:'Storm',ice:'Ice',snow:'Snow',heat:'Heat',wind:'Wind'}[risk.kind]} outlook`:risk.label;badge.classList.toggle('weather-early-outlook',outlook);const badgeHtml=`${weatherIcon(risk.kind)}<span>${e(riskLabel)}</span>`;if(badge.innerHTML!==badgeHtml)badge.innerHTML=badgeHtml;badge.setAttribute('aria-label',`${outlook?'Early outlook. ':''}${risk.detail} View weather details`);badge.title=(outlook?'Early outlook; details may change. ':'')+risk.detail;}
  else badge?.remove();
  // At most three visible pills; all source tags remain in the real stop menu.
  [...(tags?.querySelectorAll('.pocket-place-tag') || [])].forEach((tag,i)=>tag.hidden=i>=(risk?2:3));
 }
}

/** Demand-driven hydration survives tab changes; it never invokes app render. */
export function installItineraryWeather(root=document){
 if(!betaOnly()||root.documentElement?.dataset.weatherInstalled)return;
 if(root.documentElement)root.documentElement.dataset.weatherInstalled='true';
 installWeatherInfo(root);
 const selector='.itinerary-place-weather,.itinerary-day-weather';
 const registered=new Map(),inView=new Set(),pending=new WeakSet(),checkedAt=new WeakMap();
 const hydrate=async button=>{
  const initial=await scheduleWeatherWork(()=>{
   if(!button.isConnected)return;
   const {locations,targets,trip,date}=config(button),options={trip,date};
   if(!weatherTripVisible(trip)||forecastWindow(date,locations[0]?.zone||targets[0]?.zone||trip?.timezone)!=='available'){
    button.dataset.weatherLoaded='true';paint(button);return;
   }
   const cached=new Map(locations.map(location=>[location.key,forecasts().read(location,options)]));
   const hasCache=[...cached.values()].some(Boolean);
   if(hasCache){paint(button);if(!button.hidden)button.dataset.weatherLoaded='true';}
   return {options,cached,hasCache,areasReady:Promise.allSettled(targets.map(target=>areas().resolve(target)))};
  });
  if(!initial)return;
  await initial.areasReady;
  const requests=await scheduleWeatherWork(()=>button.isConnected?config(button).locations.map(location=>{
   const prior=forecasts().read(location,initial.options);
   return loadTripForecast(location,initial.options,prior).then(forecast=>({location,forecast}));
  }):[]);
  const updates=await Promise.allSettled(requests);
  if(!button.isConnected)return;
  const changed=updates.some(update=>{
   if(update.status!=='fulfilled')return false;
   const {location,forecast}=update.value,old=initial.cached.get(location.key);
   return old?.hours!==forecast.hours;
  });
  if(!initial.hasCache||changed||!button.dataset.weatherLoaded)await scheduleWeatherWork(()=>{
   if(button.isConnected){button.dataset.weatherLoaded='true';if(!initial.hasCache||changed)paint(button);}
  });
 };
 const queue=(button,force=false)=>{
  if(!button.isConnected||pending.has(button)||(!force&&checkedAt.has(button)&&Date.now()-checkedAt.get(button)<60000))return;
  pending.add(button);checkedAt.set(button,Date.now());
  void hydrate(button).catch(()=>{}).finally(()=>pending.delete(button));
 };
 // Observe the row because a weather control may be hidden until it has data.
 const observer=globalThis.IntersectionObserver?new IntersectionObserver(entries=>{
  for(const item of entries)for(const button of item.target.querySelectorAll(selector)){
   if(item.isIntersecting){inView.add(button);queue(button);}else inView.delete(button);
  }
 },{rootMargin:'200px'}):null;
 let queued=false;
 const scan=()=>{
  queued=false;
  for(const [button,row] of registered){if(!button.isConnected){observer?.unobserve(row);registered.delete(button);inView.delete(button);}}
  for(const button of root.querySelectorAll(selector)){
   if(registered.has(button))continue;
   const row=button.closest('.entry,.day-heading')||button.parentElement;
   registered.set(button,row);
   if(observer)observer.observe(row);else {inView.add(button);queue(button);}
  }
 };
 const schedule=()=>{if(!queued){queued=true;void scheduleWeatherWork(scan);}};
 const host=root.querySelector('#app') || root.body;
 if(host)new MutationObserver(records=>{
  if(records.some(record=>[...record.addedNodes,...record.removedNodes].some(n=>n.nodeType===1&&(n.matches(selector)||n.querySelector(selector)))))schedule();
 }).observe(host,{childList:true,subtree:true});
 const refreshVisible=()=>{for(const button of inView)queue(button,true);};
 root.defaultView?.addEventListener('online',refreshVisible);
 root.addEventListener('close',()=>{notices?.wake();demoController?.sync();},true);
 root.addEventListener('visibilitychange',()=>{if(!root.hidden){refreshVisible();notices?.wake();demoController?.sync();}});
 schedule();
}

let weatherInfoSerial=0;
function installWeatherInfo(root){
 const view=root.defaultView;let frame=null,activeOverlay=null;
 const position=overlay=>{
  const button=root.querySelector(`[popovertarget="${overlay.id}"]`);if(!button)return;
  const anchor=button.getBoundingClientRect(),box=overlay.getBoundingClientRect(),viewport=view.visualViewport;
  const left=viewport?.offsetLeft||0,top=viewport?.offsetTop||0,width=viewport?.width||view.innerWidth,height=viewport?.height||view.innerHeight;
  const x=Math.max(left+16,Math.min(anchor.right-box.width,left+width-box.width-16));
  const below=anchor.bottom+8,y=below+box.height<=top+height-16?below:anchor.top-box.height-8;
  overlay.style.left=`${x}px`;overlay.style.top=`${Math.max(top+16,Math.min(y,top+height-box.height-16))}px`;
 };
 const update=()=>{frame=null;if(activeOverlay?.isConnected)position(activeOverlay);else activeOverlay=null;};
 const schedule=()=>{if(activeOverlay&&frame==null)frame=view.requestAnimationFrame(update);};
 root.addEventListener('toggle',event=>{if(!event.target.matches?.('.weather-info-overlay'))return;if(event.newState==='open'){activeOverlay=event.target;position(activeOverlay);}else if(activeOverlay===event.target)activeOverlay=null;},true);
 root.addEventListener('scroll',schedule,{capture:true,passive:true});view.addEventListener('resize',schedule,{passive:true});
 view.visualViewport?.addEventListener('resize',schedule,{passive:true});view.visualViewport?.addEventListener('scroll',schedule,{passive:true});
}
export function weatherInfoHtml(note){
 const id=`weather-info-${++weatherInfoSerial}`;
 return `<span class="weather-info"><button type="button" class="weather-info-toggle" popovertarget="${id}" aria-label="About this forecast">${weatherIcon('info')}</button><span id="${id}" class="weather-info-overlay" popover role="note" data-dialog-swipe-ignore>${e(note)}</span></span>`;
}
/** Area labels only: never substitute a business or attraction name. */
export function weatherForecastAreas(groups){
 const names=new Map();
 for(const group of groups){
  const location=group.forecastLocation||group.location;
  let name=location?.area?.replace(/\s*·\s*stay area\s*$/i,'').trim();
  if(!name||/^near\s/i.test(name)){
   const hints=[...new Set((group.scopes||[]).flatMap(scope=>scope.target?.hints||[]))];name=hints.length===1?hints[0]:'';
  }
  if(name)names.set(name.normalize('NFKC').toLocaleLowerCase(),name);
 }
 return [...names.values()];
}
export function airQualityDetailsHtml({reading=null,loading=false,available=true,peak=false,partial=false}={}){
 const category=reading&&airQualityCategory(reading.aqi),value=x=>x==null?'—':Math.round(x);
 const note=reading?`${reading.stale?'Cached · ':''}${reading.partial||partial?'Partial forecast · ':''}${peak?'Peak in forecast hours':'Visit hour'} · Model estimate` :loading?'Loading air quality…':available?'Air quality unavailable.':'Available nearer your visit.';
 return `<section class="weather-air-quality" aria-label="Air quality" ${category?`data-aqi-level="${category.level}"`:''}><div class="weather-aqi-heading"><span>Air quality · US AQI</span>${reading?`<strong>${value(reading.aqi)}</strong>`:''}</div><p class="weather-aqi-condition">${category?e(category.label):e(note)}</p>${reading?`<small>${e(note)}</small><dl class="weather-aqi-pollutants"><div><dt>${peak?'Peak ':''}PM2.5</dt><dd>${value(reading.pm25)} <span>μg/m³</span></dd></div><div><dt>${peak?'Peak ':''}PM10</dt><dd>${value(reading.pm10)} <span>μg/m³</span></dd></div></dl><a class="weather-aqi-credit" href="https://open-meteo.com/en/docs/air-quality-api" target="_blank" rel="noopener noreferrer">CAMS via Open-Meteo</a>`:''}</section>`;
}
function forecastHours({forecast,date,time,scopes,selectedAt}){
 const row=selectedAt!=null?forecast?.hours.find(hour=>hour.at===selectedAt):scopes?weatherScopeForecast(forecast,scopes):visitForecast(forecast,date,time);
 return row?.hours|| (row?[row]:[]);
}
function airQualityView(contexts,options,loading=false){
 const reading=combineAirQuality(contexts.map(item=>airQualityForHours(airForecasts().read(item.location,options),options.date,item.hours,{absolute:Boolean(item.absolute)})));
 return {reading,loading,available:contexts.some(item=>airQualityAvailable(options.date,item.location.zone)),peak:contexts.length>1||contexts.some(item=>item.hours?.length>1)};
}
function impactTiming(window,{zone,date,outlook}){
 const start=weatherClock(window.start,zone),end=weatherClock(window.end,zone);
 const weekday=date=>dateLabel(date,{weekday:'short'});
 if(!outlook){
  const from=(start.date===date?'':weekday(start.date)+' ')+start.time;
  const to=(end.date===start.date?'':weekday(end.date)+' ')+end.time;
  return `${from}–${to}`;
 }
 const last=weatherClock(window.end-1,zone),part=clock=>['Overnight','Morning','Afternoon','Evening'][Math.floor(Number(clock.time.slice(0,2))/6)];
 const first=part(start),final=part(last),onDay=(clock,period)=>clock.date===date?period:`${weekday(clock.date)} ${period.toLowerCase()}`;
 return start.date===last.date&&first===final?onDay(start,first):`${onDay(start,first)} to ${onDay(last,final.toLowerCase())}`;
}
function impactLines(windows,context){
 if(!windows.length)return '';
 return `<ul class="weather-impact-list" aria-label="Weather that could affect your plans">${windows.map(window=>`<li${window.severe?' data-weather-severe':''}>${weatherIcon(window.kind)}<span><strong>${e(window.label)}</strong> · ${e(impactTiming(window,context))}</span></li>`).join('')}</ul>`;
}
function hourlyGraph(hours,severe,selectedAt){
 if(hours.length<2)return '';
 const first=hours[0].at,last=hours.at(-1).at,span=last-first;
 if(span<=0)return '';
 const temps=hours.map(hour=>hour.temp).filter(Number.isFinite);
 const low=Math.floor(Math.min(...temps)),high=Math.max(low+2,Math.ceil(Math.max(...temps)));
 const x=at=>40+272*(at-first)/span,y=temp=>48-32*(temp-low)/(high-low);
 const line=hours.map((hour,i)=>Number.isFinite(hour.temp)?`${Number.isFinite(hours[i-1]?.temp)&&hour.at-hours[i-1].at===3600?'L':'M'}${x(hour.at).toFixed(1)} ${y(hour.temp).toFixed(1)}`:'').join(' ');
 const barWidth=Math.min(14,272*3600/span*.58);
 const bars=hours.filter(hour=>Number.isFinite(hour.rain)&&hour.rain>0).map(hour=>{
  const height=Math.min(100,hour.rain)*.26;
  return `<rect x="${(x(hour.at)-barWidth/2).toFixed(1)}" y="${(85-height).toFixed(1)}" width="${barWidth.toFixed(1)}" height="${height.toFixed(1)}"${severe.has(hour.at)?' data-weather-severe':''}/>`;
 }).join('');
 const ticks=[hours[0],hours[Math.floor(hours.length/2)],hours.at(-1)];
 const labels=[...new Set(ticks)].map(hour=>`<text x="${x(hour.at)}" y="102" text-anchor="middle">${e(hour.time)}</text>`).join('');
 const selected=hours.find(hour=>hour.at===selectedAt);
 return `<div class="weather-hour-chart"><div><span>Temperature</span><span>Precipitation chance</span></div><svg viewBox="0 0 340 110" role="img" aria-label="Hourly temperature and precipitation chance"><path class="weather-graph-guide" d="M40 16h272M40 48h272M40 59h272M40 85h272"/>${selected?`<path class="weather-graph-selected" d="M${x(selected.at)} 12v73"/>`:''}${temps.length?`<text x="31" y="19" text-anchor="end">${high}°</text><text x="31" y="51" text-anchor="end">${low}°</text><path class="weather-graph-line" d="${line}"/>`:''}<text x="31" y="62" text-anchor="end">100%</text><text x="31" y="88" text-anchor="end">0%</text>${bars}${labels}</svg></div>`;
}
function hourlyWeatherHtml(hours,{title='Hourly forecast',date,selectedAt,plannedHours=new Set(),compact=false,windows=weatherImpactWindows(hours)}={}){
 if(!hours.length)return '';
 const severe=new Map(windows.filter(window=>window.severe).flatMap(window=>window.hours.map(hour=>[hour.at,window.label])));
 const cards=hours.map(hour=>{
  const condition=forecastCondition(hour),chance=percentage(hour.rain),severeLabel=severe.get(hour.at);
  const time=(hour.date===date?'':dateLabel(hour.date,{weekday:'short'})+' ')+hour.time;
  return `<button type="button" data-weather-hour="${hour.at}"${severeLabel?' data-weather-severe':''}${plannedHours.has(hour.at)?' data-weather-planned':''} aria-pressed="${hour.at===selectedAt}" aria-label="${e(time)}, ${temperature(hour.temp)}, ${e(severeLabel||condition.label)}, ${hour.rain==null?'precipitation chance unavailable':`${chance} precipitation chance`}"><small>${e(time)}</small>${weatherIcon(condition.icon)}<strong>${temperature(hour.temp)}</strong><small>${chance}</small>${severeLabel?`<span class="weather-possible-label">${e(severeLabel)}</span>`:possibleRainLabel(condition)}</button>`;
 }).join('');
 return `<section class="weather-hourly" aria-label="${e(title)}">${compact?'':`<h3>${e(title)}</h3>`}${hourlyGraph(hours,severe,selectedAt)}<div class="weather-hours" data-dialog-swipe-ignore>${cards}</div></section>`;
}
export function placeForecastHtml({location,date,time,forecast,selectedAt=null,expanded=false,airQuality,visitPicker=''}){
 const visit=visitForecast(forecast,date,time);if(!visit)return '';
 const hours=visit.average?[]:placeWeatherHours(forecast,date,visit),row=hours.find(hour=>hour.at===selectedAt)||visit;
 const condition=forecastCondition(row),reading=forecastTemperature(row),zone=location.zone,outlook=weatherLeadDays(date,zone)>3;
 const windows=weatherImpactWindows(visit.average?placeWeatherHours(forecast,date):hours);
 const hourly=hourlyWeatherHtml(hours,{title:'Hours around your visit',date,selectedAt:row.at,plannedHours:new Set([visit.at]),windows});
 const placeNote=[location.approximate&&`Approximate area${location.area?' · '+location.area:''}`,outlook&&'Early outlook'].filter(Boolean).join(' · ');
 return `${visitPicker}<details class="place-weather-disclosure"${expanded?' open':''}><summary aria-label="Weather: ${reading}, ${e(condition.label)}">${weatherIcon(condition.icon)}<span><strong>${visit.average?'Full-day forecast':`Weather · ${e(row.time)}`}</strong><small>${e(condition.label)}</small></span><b>${reading}</b><span class="place-weather-chevron" aria-hidden="true">⌄</span></summary><div class="place-weather-expanded">${forecastDetailsHtml({location,date,time,forecast,selectedAt,airQuality,showTimeline:false})}</div></details>${placeNote?`<p class="weather-impact-note">${e(placeNote)}</p>`:''}${impactLines(windows,{zone,date,outlook})}${hourly||'<p class="weather-impact-note">Set a visit time to see nearby hours.</p>'}`;
}
const percentage=value=>value==null?'—':`${Math.round(value)}%`;
function precipitationMetrics(row,{summary=false,day=false}={}){
 const chance=summary?'Highest hourly precipitation chance':'Precipitation chance';
 return `<dl class="weather-detail-metrics${day?' weather-day-metrics':''}"><div><dt>${chance}</dt><dd>${percentage(row.rain)}</dd></div><div><dt>Rainfall</dt><dd>${row.rainMm==null?'—':rainfallAmount(row.rainMm)+' mm'}</dd></div></dl>`;
}
export function forecastDetailsHtml({location,date,time,forecast,error='',selectedAt=null,compact=false,scopes=null,partial=false,airQuality,showTimeline=true}){
 const visit=visitForecast(forecast,date,time),scoped=scopes?.length?weatherScopeForecast(forecast,scopes):null;
 const row=selectedAt!=null?forecastHour(forecast,forecast?.hours.find(hour=>hour.at===selectedAt)):scopes?(scoped&&{...scoped,average:true}):visit;
 if(!row)return `<div class="itinerary-weather-empty">${weatherIcon('cloud')}<p>${e(error || emptyText(date,location?[location]:[]))}</p></div>${attribution(forecast,location)}`;
 const condition=forecastCondition(row),zone=location.zone,outlook=weatherLeadDays(date,zone)>3,planned=scopes&&selectedAt==null;
 const label=planned?(scoped.fullDay?'Full-day outlook':scopes.every(scope=>scope.kind==='stay')?'Stay forecast':'During your plans'):row.average?'Full-day forecast':row.time;
 const reading=forecastTemperature(row),subline=dateLabel(row.date||date,{weekday:'short',month:'short',day:'numeric'});
 const note=partial?'Partial forecast for matched stops.':selectedAt!=null?'Selected hour; may be outside your plans.':planned?(scoped.fullDay?'Full-day outlook; visit times not set.':scopes.every(scope=>scope.kind==='stay')?'Uses your stay’s scheduled hours.':'Uses scheduled visits and travel times.'):row.average?'Set a visit time to see the forecast for that hour.':`Forecast for the hour of your ${time?.slice(0,5)||row.time} visit.`;
 const visitHour=!scopes&&visit&&!visit.average?visit:null;
 const hours=showTimeline?placeWeatherHours(forecast,date,visitHour):[],windows=weatherImpactWindows(hours);
 const plannedHours=new Set(scoped&&!scoped.fullDay?scoped.hours.map(hour=>hour.at):visitHour?[visitHour.at]:[]);
 const hourly=hourlyWeatherHtml(hours,{title:scopes?'Full-day hourly forecast':visitHour?'Hours around your visit':'Hourly forecast',date,selectedAt:row.at,plannedHours,compact,windows});
 return `<div class="weather-overview-heading"><span>${e(label)}</span>${weatherInfoHtml(note)}</div><div class="weather-detail-overview"><div><p>${e(condition.label)}</p><strong>${reading}</strong><small>${e(subline)}${outlook?' · Early outlook':''}${partial?' · Partial forecast':''}</small></div>${weatherIcon(condition.icon)}</div>${impactLines(windows,{zone,date,outlook})}${precipitationMetrics(row,{summary:row.average})}${compact&&hourly?`<details class="place-weather-hours"><summary>Hourly forecast <span aria-hidden="true">⌄</span></summary>${hourly}</details>`:hourly}${airQualityDetailsHtml(airQuality)}${attribution(forecast,location)}`;
}
export function dayForecastHtml({groups,date,trip,zone=trip?.timezone,missing=0,read,airQuality,selectedAt=null}){
 const value=weatherDaySummary(groups),{row}=value;
 if(!row)return `<div class="itinerary-weather-empty">${weatherIcon('cloud')}<p>Weather is temporarily unavailable. Try again later.</p></div>`;
 const partial=value.partial||missing>0,condition=forecastCondition(row),outlook=weatherLeadDays(date,zone)>3;
 const note='Weather throughout your day, from morning to night.'+(partial?' Some forecast details are unavailable.':'');
 const forecasts=value.included.map(group=>read(group.forecastLocation||group.location)).filter(Boolean),latest=forecasts.length?{fetchedAt:Math.max(...forecasts.map(value=>value.fetchedAt)),stale:forecasts.some(value=>value.stale),stationComparison:forecasts.some(usedStationComparison)}:null;
 const hours=dayWeatherHours(value.included,read,zone),windows=weatherImpactWindows(hours),selected=hours.find(hour=>hour.at===selectedAt);
 const timed=impactLines(windows,{zone,date,outlook});
 const unclear=!timed&&['rain','rain-possible','snow','ice','storm'].includes(condition.icon)?'<p class="weather-impact-note">Timing is unclear in this forecast.</p>':'';
 const selectedReading=selected?`<p class="weather-hour-selection">${e(selected.time)} · ${e(forecastCondition(selected).label)} · ${temperature(selected.temp)}</p>`:'';
 return `<div class="weather-overview-heading"><span>${value.fullDay?'Full-day forecast':'Your day'}</span>${weatherInfoHtml(note)}</div><div class="weather-detail-overview"><div><p>${e(condition.label)}</p><strong>${scopeTemperature(row)}</strong>${outlook||partial?`<small>${[outlook?'Early outlook':'',partial?'Partial forecast':''].filter(Boolean).join(' · ')}</small>`:''}</div>${weatherIcon(condition.icon)}</div>${timed}${unclear}${hourlyWeatherHtml(hours,{date,selectedAt,windows})}${selectedReading}${precipitationMetrics(row,{summary:true,day:true})}${airQualityDetailsHtml(airQuality)}${attribution(latest,value.included.find(group=>group.location.areaId)?.location)}`;
}

export function placeDetailIntro(snapshot,place,entry){
 const tags=[...new Set(placeTags(place).map(tag=>String(tag).trim()).filter(Boolean))];
 const visits=(entry?[entry]:(snapshot.entries||[]).filter(row=>row.place_id===place.id&&!row.deleted)).filter(row=>row.date||row.time||row.duration).sort((a,b)=>`${a.date||''} ${a.time||''}`.localeCompare(`${b.date||''} ${b.time||''}`));
 const timing=visits.map(row=>{
  const date=row.date?dateLabel(row.date,{weekday:'short',month:'short',day:'numeric'}):'',end=[row.arrival_date&&dateLabel(row.arrival_date,{month:'short',day:'numeric'}),row.arrival_time?.slice(0,5)].filter(Boolean).join(' · ');
  return `<div class="place-detail-visit"><span>${e(date)}</span>${row.time?`<strong>${e(row.time.slice(0,5))}</strong>`:''}${end?`<span>– ${e(end)}</span>`:''}${Number(row.duration)>0?`<small>${e(row.duration)} min</small>`:''}</div>`;
 }).join('');
 return tags.length||timing?`<div class="place-detail-info">${tags.length?`<div class="place-detail-tags" aria-label="Place tags">${tags.map(tag=>`<span>${e(tag)}</span>`).join('')}</div>`:''}${timing?`<section class="place-detail-schedule" aria-label="Visit timing">${timing}</section>`:''}</div>`:'';
}

/** Enrich the existing permission-aware place sheet; never enable its map. */
export function mountPlaceDetailWeather(form,snapshot,place,entry){
 const slot=form.querySelector('[data-place-weather]');if(!slot||!betaOnly()||!weatherTripVisible(snapshot.trip))return;
 const modal=form.closest?.('dialog'),theme=form.ownerDocument?.querySelector('.beta-trip-main')?.dataset.travelTheme;
 if(modal&&theme){modal.dataset.betaTripTheme=theme;clearLegacyDialogPalette(modal);}
 const visits=(entry?[entry]:(snapshot.entries||[]).filter(row=>row.place_id===place.id&&!row.deleted)).map(row=>({entry:row,zone:weatherZone(snapshot.days?.find(day=>day.date===row.date)?.timezone||snapshot.trip.timezone)})).filter(row=>forecastWindow(row.entry.date,row.zone)==='available').sort((a,b)=>`${a.entry.date} ${a.entry.time||''}`.localeCompare(`${b.entry.date} ${b.entry.time||''}`));
 if(!visits.length)return;
 let index=0,serial=0,selectedAt=null,location=null,forecast=null,expanded=false,airLoading=false,resetStrip=true;const airRequested=new Set();
 const loadAir=async()=>{
  if(!expanded||!location)return;
  const visit=visits[index].entry,point=location,stamp=serial,key=point.key+':'+visit.date;
  if(airRequested.has(key)||!airQualityAvailable(visit.date,point.zone))return;
  airRequested.add(key);airLoading=true;render();
  try{await airForecasts().load(point,{trip:snapshot.trip,date:visit.date});}catch{}
  if(stamp!==serial||!form.isConnected)return;airLoading=false;render();
 };
 const render=()=>{
  if(!form.isConnected||!visitForecast(forecast,visits[index].entry.date,visits[index].entry.time))return;
  const visit=visits[index].entry,previousStrip=slot.querySelector('.weather-hours'),scroll=resetStrip?null:previousStrip?.scrollLeft,summaryFocused=slot.querySelector('.place-weather-disclosure>summary')===form.ownerDocument?.activeElement;
  const picker=visits.length>1?`<label class="place-weather-heading">Visit<select aria-label="Weather for visit">${visits.map((row,i)=>`<option value="${i}" ${i===index?'selected':''}>${e(dateLabel(row.entry.date,{month:'short',day:'numeric'}))}${row.entry.time?' · '+e(row.entry.time.slice(0,5)):''}</option>`).join('')}</select></label>`:'';
  const airQuality=airQualityView([{location,hours:forecastHours({forecast,date:visit.date,time:visit.time,selectedAt}),absolute:true}],{trip:snapshot.trip,date:visit.date},airLoading);
  slot.hidden=false;slot.className='itinerary-place-forecast';
  slot.innerHTML=placeForecastHtml({location,date:visit.date,time:visit.time,forecast,selectedAt,expanded,airQuality,visitPicker:picker});
  const disclosure=slot.querySelector('.place-weather-disclosure');
  disclosure?.addEventListener('toggle',()=>{if(!disclosure.isConnected)return;expanded=disclosure.open;if(expanded)void loadAir();});
  if(summaryFocused)disclosure?.querySelector('summary')?.focus({preventScroll:true});
  const strip=slot.querySelector('.weather-hours'),active=strip?.querySelector('[aria-pressed=true]');
  if(strip)strip.scrollLeft=scroll??(active?Math.max(0,active.offsetLeft-strip.offsetLeft-strip.clientWidth/2+active.offsetWidth/2):0);
  resetStrip=false;
 };
 const load=async()=>{
  const stamp=++serial,{entry:visit,zone}=visits[index];selectedAt=null;airLoading=false;resetStrip=true;slot.hidden=true;
  let point=weatherLocation(place,zone);
  if(!point){const target=weatherTarget(place,visit,snapshot,zone);point=areas().read(target)||await areas().resolve(target);}
  if(stamp!==serial||!form.isConnected||!point)return;
  const options={trip:snapshot.trip,date:visit.date};
  location=point;forecast=forecasts().read(point,options);render();
  try{await loadTripForecast(point,options);}catch{}if(stamp!==serial||!form.isConnected)return;
  forecast=forecasts().read(point,options);render();if(expanded)void loadAir();
 };
 slot.addEventListener('change',event=>{if(event.target.matches('[aria-label="Weather for visit"]')){index=Number(event.target.value);void load();}});
 slot.addEventListener('click',event=>{const button=event.target.closest('[data-weather-hour]');if(!button)return;selectedAt=Number(button.dataset.weatherHour);render();slot.querySelector(`[data-weather-hour="${selectedAt}"]`)?.focus({preventScroll:true});});
 form.addEventListener('pocket-dialog-restored',()=>void load());void load();
}

function retrievedText(forecast){
 const minutes=forecast?Math.max(0,Math.floor((Date.now()-forecast.fetchedAt)/60000)):null;
 return minutes==null?'Forecast unavailable':`Retrieved ${minutes>=60?Math.floor(minutes/60)+'h ago':minutes<1?'just now':minutes+'m ago'}`;
}
function usedStationComparison(forecast){
 return forecast?.stationComparison||forecast?.temperatureSelection?.evidence==='stations';
}
function attribution(forecast,location){
 const elevation=forecast?' · <a href="https://doi.org/10.5270/ESA-c5d3d65" target="_blank" rel="noopener noreferrer">Copernicus DEM</a>':'';
 const stations=usedStationComparison(forecast)?' · <a href="https://mesonet.agron.iastate.edu/info/datasets/metar.html" target="_blank" rel="noopener noreferrer">Iowa Environmental Mesonet</a>':'';
 return `<p class="weather-attribution"><a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a>${elevation}${stations}${location?.areaId?' · <a href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer">GeoNames</a>':''}${forecast?.stale?' · Cached forecast':''}${forecast?` · ${retrievedText(forecast)}`:''}</p>`;
}

export async function handleWeatherAction({action,source,dialogs}){
 if(action!=='itinerary-weather'||!betaOnly())return false;
 const initial=config(source),{trip,date,time}=initial,options={trip,date},day=source.dataset.weatherKind==='day';let index=day?-1:0,selectedAt=null,closed=false,expanded=true;
 if(!weatherTripVisible(trip)||forecastWindow(date,initial.locations[0]?.zone||trip?.timezone)==='past')return true;
 const read=location=>forecasts().read(location,options);
 const airPending=new Set();
 const choices=()=>day?weatherPlanGroups(config(source).plan,read).map(group=>({...group,location:group.forecastLocation||group.location})):config(source).locations.map(location=>({location,name:location.area||location.name}));
 const optionsHtml=()=>{if(day)return '';const rows=choices();return rows.length>1?`<label class="weather-location-picker">Forecast<select aria-label="Forecast location">${day?`<option value="-1" ${index===-1?'selected':''}>Day forecast</option>`:''}${rows.map((row,i)=>`<option value="${i}" ${i===index?'selected':''}>${e(row.name)}${row.stay?' · stay':''}</option>`).join('')}</select></label>`:'';};
 const theme=source.closest('.beta-trip-main')?.dataset.travelTheme||source.closest('[data-pocket-theme]')?.dataset.pocketTheme||'';
 const placeTitle=!day&&source.closest('.home-agenda-stop,.entry')?.querySelector('.home-stop-name,.pocket-place-name')?.textContent.trim();
 const controls='<div data-weather-options></div><p class="weather-detail-location"></p>';
 const forecastBody=day
  ?`<div class="itinerary-weather-sheet" data-dialog-trip-theme="${e(theme)}">${controls}<div class="weather-detail-content" aria-live="polite"></div></div>`
  :`<div class="beta-place-details" data-dialog-trip-theme="${e(theme)}">${controls}<section data-place-weather class="weather-detail-content itinerary-place-forecast" aria-label="Visit weather" aria-live="polite"></section></div>`;
 await dialogs.present({title:e(placeTitle||'Weather forecast'),description:e(dateLabel(date,{weekday:'short',month:'short',day:'numeric'})),allowOffline:true,body:forecastBody,onClose:()=>{closed=true;},onMount:form=>{
  const modal=form.closest('dialog');
  if(modal){modal.classList.add('pocket-detail-modal');if(theme)modal.dataset.betaTripTheme=theme;clearLegacyDialogPalette(modal);}
  if(!day)sectionPocketDetails(form);
  form.querySelector('.modal-actions')?.remove();
  const container=form.querySelector('.weather-detail-content'),heading=form.querySelector('.weather-detail-location'),picker=form.querySelector('[data-weather-options]');
  modal?.querySelector('.modal-header>div')?.append(heading);
  const updateOptions=()=>{picker.innerHTML=optionsHtml();picker.hidden=!picker.innerHTML;};
  const render=(error='')=>{
   if(closed||!form.isConnected)return;
   const rows=choices(),overall=day,selected=rows[Math.max(0,index)],location=selected?.location,forecast=location&&read(location);
   const labels=weatherForecastAreas(overall?weatherDaySummary(rows).included:selected?[selected]:[]);
   heading.hidden=!labels.length;heading.textContent=labels.join(' · ');
   if(overall){const included=weatherDaySummary(rows).included,airQuality=airQualityView(included.map(group=>({location:group.location,hours:group.row?.hours||[],absolute:group.scopes.some(scope=>scope.kind==='coverage')})),options,airPending.size>0);container.innerHTML=dayForecastHtml({groups:rows,date,trip,zone:initial.coverage?.zone||trip?.timezone,missing:config(source).unlocated,read,selectedAt,airQuality:{...airQuality,partial:config(source).unlocated>0}});return;}
   const scopes=day?selected?.scopes.filter(scope=>selected.scheduled?Boolean(scope.time)||(scope.kind==='stay'&&scope.start&&scope.end):true):null;
   const airQuality=location?airQualityView([{location,hours:forecastHours({forecast,date,time,scopes,selectedAt}),absolute:!day}],options,airPending.size>0):undefined;
   const disclosure=container.querySelector('.place-weather-disclosure');if(disclosure)expanded=disclosure.open;
   container.innerHTML=(!day&&location?placeForecastHtml({location,date,time,forecast,selectedAt,expanded,airQuality}):'')||forecastDetailsHtml({location,date,time,forecast,error,selectedAt,scopes,airQuality,partial:config(source).unlocated>0||Boolean(selected?.row?.partial)});
   if(day&&selected?.scheduled&&selected.outlook&&selectedAt==null)container.querySelector('.weather-detail-overview')?.insertAdjacentHTML('afterend',`<p class="weather-outlook-reading">Untimed stops <strong>${scopeTemperature(selected.outlook)}</strong> · Full day</p>`);
   const active=container.querySelector('.weather-hours [aria-pressed=true]')||container.querySelector('.weather-hours [data-weather-planned]'),strip=container.querySelector('.weather-hours');if(active&&strip)strip.scrollLeft=Math.max(0,active.offsetLeft-strip.offsetLeft-strip.clientWidth/2+active.clientWidth/2);
  };
  const load=async()=>{
   const rows=choices(),selected=rows[Math.max(0,index)],current=index,visible=day&&index===-1?rows:selected?[selected]:[];
   render();
   const locations=day?[...new Map(visible.flatMap(group=>group.scopes||[]).map(row=>[row.location.key,row.location])).values()]:selected?[selected.location]:[];
   if(!locations.length)return;
   if(!locations.some(location=>read(location)))container.innerHTML='<p class="weather-loading" role="status">Fetching forecast…</p>';
   const airLocations=[...new Map(visible.map(group=>group.location).filter(Boolean).map(location=>[location.key,location])).values()].filter(location=>airQualityAvailable(date,location.zone));
   const airLoads=airLocations.map(async location=>{airPending.add(location.key);try{await airForecasts().load(location,options);}finally{airPending.delete(location.key);if(current===index)render();}});
   render();
   await Promise.allSettled([...locations.filter(location=>forecastWindow(date,location.zone)==='available').map(async location=>{await loadTripForecast(location,options);if(current===index){render();source.isConnected&&paint(source);}}),...airLoads]);
   if(current===index)render();
  };
  picker.addEventListener('change',event=>{if(!event.target.matches('select'))return;index=Number(event.target.value);selectedAt=null;void load();});
  container.addEventListener('click',event=>{
   const button=event.target.closest('[data-weather-hour]');if(!button)return;const scroll=container.querySelector('.weather-hours')?.scrollLeft || 0;selectedAt=Number(button.dataset.weatherHour);render();const strip=container.querySelector('.weather-hours');if(strip)strip.scrollLeft=scroll;container.querySelector(`[data-weather-hour="${selectedAt}"]`)?.focus({preventScroll:true});
  });
  updateOptions();
  void (async()=>{
   if(initial.targets.length&&forecastWindow(date,initial.targets[0].zone)==='available'){
    container.innerHTML='<p class="weather-loading" role="status">Finding forecast…</p>';
    await Promise.allSettled(initial.targets.map(target=>areas().resolve(target)));
    if(closed||!form.isConnected)return;
    updateOptions();
   }
   await load();
  })();
 }});return true;
}
