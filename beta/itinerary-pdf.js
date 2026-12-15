import {resolvePocketPdfLocations} from './pocket-pdf-locations.js';
import {paginatePocketPdf} from './pocket-pdf-pages.js';
import {itineraryOnly} from '../public/js/itinerary-reader.js';
import {escapeHtml as e,dateLabel,itineraryDates,googlePlaceUrl} from '../public/js/domain.js';
import {sharedItineraryPath,safeReadOnlyPath} from '../public/js/itinerary-links.js';
import {icon} from '../public/js/icons.js';
import {placeType,placeMarkerContent} from '../public/js/place-types.js';
import {dayItinerary,transportMode} from '../public/js/transport.js';
import {pocketCover,pocketThemeGround,pocketThemeDayArt} from './pocket-scenery.js';
import {pocketPdfThemeCss,pocketPdfThemeValues,resolvePocketPdfSvg} from './pocket-pdf-theme.js';

const MAP_WIDTH=760,MAP_HEIGHT=420,TILE=256,MAP_PADDING=48,MAP_MARKER_GAP=34;
export const POCKET_PDF_MAP_MAX_ZOOM=12,POCKET_PDF_SINGLE_MAX_ZOOM=10;
export function pocketPdfSnapshot(snapshot,{includeStays=true,includeTransport=true}={}){
 const plan=itineraryOnly(snapshot);
 // Preserve the existing public itinerary allowlist. Planning research, private
 // files, expenses, invitations and participants never enter the print model.
 const excluded=new Set(plan.places.filter(place=>!includeStays&&place.category==='stays'||!includeTransport&&place.category==='transport').map(place=>place.id));
 plan.places=plan.places.filter(place=>!excluded.has(place.id));
 plan.entries=plan.entries.filter(entry=>!excluded.has(entry.place_id)).map(entry=>({...entry,visited:false}));
 // A transport joining an omitted hotel still belongs to the travel plan. The
 // renderer uses a generic endpoint where its excluded stay used to be.
 if(!includeTransport)plan.transports=[];
 return plan;
}
const finitePoint=place=>Number.isFinite(place.lat)&&Number.isFinite(place.lng)&&Math.abs(place.lat)<=90&&Math.abs(place.lng)<=180;
const project=place=>{const lat=Math.max(-85.05112878,Math.min(85.05112878,place.lat))*Math.PI/180;return{x:((place.lng+180)/360)%1,y:(1-Math.log(Math.tan(lat)+1/Math.cos(lat))/Math.PI)/2};};
function mapCallouts(pins,width=MAP_WIDTH,height=MAP_HEIGHT){
 const margin=19,perPanel=96,result=[];
 // Reuse one fitted tile viewport across bounded groups. Very large plans get
 // another readable map panel instead of ever shrinking or overlapping badges.
 for(let offset=0;offset<pins.length;offset+=perPanel){
  const group=pins.slice(offset,offset+perPanel),occupied=[];
  for(const pin of group){
   const crowded=group.some(other=>other!==pin&&Math.hypot(other.x-pin.x,other.y-pin.y)<MAP_MARKER_GAP);
   const available=(x,y,allowNearAnchor=false)=>x>=margin&&x<=width-margin&&y>=margin&&y<=height-margin&&occupied.every(label=>Math.hypot(label.x-x,label.y-y)>=MAP_MARKER_GAP)&&(allowNearAnchor||!crowded||group.every(point=>Math.hypot(point.x-x,point.y-y)>=18));
   let label=!crowded&&available(pin.x,pin.y)?{x:pin.x,y:pin.y}:null;
   // Relocate only the number badge, never its geographic point. Leader lines retain the true
   // saved coordinate without introducing unnumbered dot markers.
   for(let radius=MAP_MARKER_GAP;!label&&radius<=Math.hypot(width,height);radius+=16){
    const count=Math.ceil(2*Math.PI*radius/16);
    for(let index=0;index<count;index++){
     const angle=-Math.PI/2+index/count*2*Math.PI,x=pin.x+Math.cos(angle)*radius,y=pin.y+Math.sin(angle)*radius;
     if(available(x,y)){label={x,y};break;}
    }
   }
   if(!label){outer:for(let y=margin;y<=height-margin;y+=4)for(let x=margin;x<=width-margin;x+=4){if(available(x,y)){label={x,y};break outer;}}}
   if(!label){outer:for(let y=margin;y<=height-margin;y+=4)for(let x=margin;x<=width-margin;x+=4){if(available(x,y,true)){label={x,y};break outer;}}}
   occupied.push(label);
   result.push({...pin,labelX:label.x,labelY:label.y,callout:Math.hypot(label.x-pin.x,label.y-pin.y)>.5,panel:Math.floor(offset/perPanel)});
  }
 }
 return result;
}
/** Bounded static composition of the app's existing OSM tiles, no searches or routes. */
function mapViewport(ordered,pinned,width=MAP_WIDTH,height=MAP_HEIGHT){
 const positions=pinned.map(project),xs=positions.map(point=>point.x).sort((a,b)=>a-b);let gap=-1,start=0;
 for(let index=0;index<xs.length;index++){const wraps=index+1===xs.length,next=wraps?xs[0]+1:xs[index+1];if(next-xs[index]>gap){gap=next-xs[index];start=wraps?xs[0]:xs[index+1];}}
 const points=positions.map(point=>({...point,x:point.x<start?point.x+1:point.x}));
 const minX=Math.min(...points.map(point=>point.x)),maxX=Math.max(...points.map(point=>point.x)),minY=Math.min(...points.map(point=>point.y)),maxY=Math.max(...points.map(point=>point.y));
 let zoom=pinned.length===1?POCKET_PDF_SINGLE_MAX_ZOOM:POCKET_PDF_MAP_MAX_ZOOM;while(zoom>0&&((maxX-minX)*TILE*2**zoom>width-MAP_PADDING*2||(maxY-minY)*TILE*2**zoom>height-MAP_PADDING*2))zoom--;
 const world=2**zoom,scale=TILE*world,left=(minX+maxX)/2*scale-width/2,top=(minY+maxY)/2*scale-height/2,tiles=[];
 for(let y=Math.max(0,Math.floor(top/TILE));y<=Math.min(world-1,Math.floor((top+height)/TILE));y++)for(let x=Math.floor(left/TILE);x<=Math.floor((left+width)/TILE);x++)tiles.push({url:`https://tile.openstreetmap.org/${zoom}/${(x%world+world)%world}/${y}.png`,x:x*TILE-left,y:y*TILE-top});
 const pins=points.map((point,index)=>({place:pinned[index],number:ordered.indexOf(pinned[index])+1,x:point.x*scale-left,y:point.y*scale-top}));
 return{width,height,zoom,tiles,pins:mapCallouts(pins,width,height)};
}
/** Separate nearby geographical groups before fitting detail views. Original
 * itinerary numbers survive every viewport, including dateline neighbours. */
export function pocketPdfMapModel(snapshot,options={}){
 const plan=pocketPdfSnapshot(snapshot,options),ordered=[...new Set(plan.entries.map(entry=>entry.place_id))].map(id=>plan.places.find(place=>place.id===id)).filter(Boolean);
 const pinned=ordered.filter(finitePoint),missing=ordered.filter(place=>!finitePoint(place));
 if(!pinned.length)return{places:ordered,pins:[],missing,tiles:[],panels:[],zoom:null,width:MAP_WIDTH,height:MAP_HEIGHT};
 const model=mapViewport(ordered,pinned),unseen=new Set(model.pins),groups=[];
 while(unseen.size){
  const seed=unseen.values().next().value,group=[seed];unseen.delete(seed);
  for(let index=0;index<group.length;index++)for(const pin of unseen){if(Math.hypot(pin.x-group[index].x,pin.y-group[index].y)<80){unseen.delete(pin);group.push(pin);}}
  groups.push(group.sort((a,b)=>a.number-b.number));
 }
 const clustered=groups.length>1&&groups.some(group=>group.length>1&&group.some(pin=>pin.callout));
 const panels=clustered?groups.flatMap(group=>{
  const chunks=[];for(let start=0;start<group.length;start+=48)chunks.push(mapViewport(ordered,group.slice(start,start+48).map(pin=>pin.place),360,280));return chunks;
 }):[...new Set(model.pins.map(pin=>pin.panel))].map(number=>({...model,pins:model.pins.filter(pin=>pin.panel===number)}));
 return{...model,places:ordered,missing,panels,clustered};
}
/** Resolve only the requested print viewport from the real app context. Browser
 * HTTP cache and origin-only Referer remain intact; no proxy, prefetch or retry. */
export async function resolvePocketPdfMapTiles(snapshot,{fetchTile=globalThis.fetch,timeout=6000,includeStays=true,includeTransport=true}={}){
 const enabled=snapshot.trip.maps_enabled&&!snapshot._offline&&globalThis.navigator?.onLine!==false;
 const urls=enabled?[...new Set(pocketPdfMapModel(snapshot,{includeStays,includeTransport}).panels.flatMap(panel=>panel.tiles.map(tile=>tile.url)))]:[],sources=new Map(),controller=new AbortController();
 let failed=0,released=false;const timer=setTimeout(()=>controller.abort(),timeout);
 const release=()=>{if(released)return;released=true;for(const source of sources.values())URL.revokeObjectURL(source);};
 let cursor=0;
 try{await Promise.all(Array.from({length:Math.min(4,urls.length)},async()=>{while(cursor<urls.length&&!controller.signal.aborted){const url=urls[cursor++];
  try{
   const response=await fetchTile(url,{credentials:'omit',cache:'default',referrerPolicy:'strict-origin',signal:controller.signal});
   if(!response.ok||response.headers.get('content-type')?.split(';')[0].trim()!=='image/png')throw new Error('Map tile unavailable');
   const blob=await response.blob();if(controller.signal.aborted)throw new Error('Map tile timed out');
   sources.set(url,URL.createObjectURL(blob));
  }catch{failed++;}
 }}));}finally{clearTimeout(timer);failed+=urls.length-cursor;}
 return{sources,failed,release};
}
export function pocketPdfOverview(snapshot,{offline=false,mapTiles,includeStays=true,includeTransport=true,approximateIds=[]}={}){
 const approximate=new Set(approximateIds);
 const palette=pocketPdfThemeValues(snapshot.trip.appearance_theme||snapshot.trip.destination_profile?.theme),model=pocketPdfMapModel(snapshot,{includeStays,includeTransport}),enabled=snapshot.trip.maps_enabled&&!offline,draw=enabled&&model.pins.length;
 const panels=model.panels.map((panel,index,all)=>{
  const {pins,width,height}=panel;
  const tileImages=panel.tiles.flatMap(tile=>{const source=mapTiles?mapTiles.sources.get(tile.url):tile.url;return source?[`<img class="pocket-pdf-map-tile" src="${e(source)}" width="256" height="256" style="left:${(tile.x/width*100).toFixed(4)}%;top:${(tile.y/height*100).toFixed(4)}%;width:${(256/width*100).toFixed(6)}%;height:${(256/height*100).toFixed(6)}%" referrerpolicy="strict-origin" alt="">`]:[];}).join('');
  const numbers=pins.map(pin=>pin.number),continuous=numbers.every((number,i)=>!i||number===numbers[i-1]+1),locations=continuous?`${numbers[0]} - ${numbers.at(-1)}`:numbers.join(', ');
  const markers=pins.filter(pin=>pin.callout).map(pin=>`<path class="pocket-pdf-map-leader" fill="none" stroke="${palette.accent}" stroke-width="1.15" opacity=".8" d="M${pin.x.toFixed(2)} ${pin.y.toFixed(2)}L${pin.labelX.toFixed(2)} ${pin.labelY.toFixed(2)}"/>`).join('')+pins.map(pin=>`<g transform="translate(${pin.labelX.toFixed(2)},${pin.labelY.toFixed(2)})"><circle r="13" fill="${palette.accent}" stroke="${palette.paper}" stroke-width="2"${approximate.has(pin.place.id)?' stroke-dasharray="3 2"':''}/><text fill="${palette.paper}" font-family="Sora,system-ui,sans-serif" font-size="11" font-weight="600" text-anchor="middle" dominant-baseline="central">${pin.number}</text></g>`).join('');
  return `<div class="pocket-pdf-map-panel">${all.length>1?`<p>Map ${index+1} of ${all.length} · Locations ${locations}</p>`:''}<div class="pocket-pdf-map" role="img" aria-label="${model.clustered?'Detail':'Overview'} map of saved locations ${e(locations)}"><div class="pocket-pdf-map-tiles">${tileImages}</div><svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" aria-hidden="true">${markers}</svg><a class="pocket-pdf-map-credit" href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a></div></div>`;
 }).join('');
 return `<section class="pocket-pdf-overview" aria-labelledby="overview-title"><header><span>THE WHOLE JOURNEY</span><h2 id="overview-title">Every place, at a glance</h2></header>${draw?`<div class="pocket-pdf-map-grid${model.clustered?' is-clustered'+(model.panels.length<=4?' is-small-gallery':''):''}">${panels}</div><p class="pocket-pdf-map-note">Numbers match the list below. ${model.pins.some(pin=>pin.callout)?'Fine lines connect separated numbers to their locations.':'Each number marks its saved location.'}</p><p class="pocket-pdf-map-status" data-pdf-map-status${mapTiles?.failed?'':' hidden'}>Some map tiles could not load. Saved place pins are retained.</p>`:`<p class="pocket-pdf-map-status">${offline?'Map tiles are unavailable offline.':!snapshot.trip.maps_enabled?'Maps are switched off for this trip.':'Add saved locations to show this overview map.'} Every planned place is listed below.</p>`}<ol class="pocket-pdf-map-key">${model.places.map((place,index)=>`<li><span>${index+1}</span>${e(place.title)}${approximate.has(place.id)?'<small>Approximate area</small>':finitePoint(place)?'':'<small>Location not added</small>'}</li>`).join('')}</ol>${approximate.size?'<p class="pocket-pdf-map-note">Dashed numbered badges are approximate area matches, used only in this PDF. © OpenStreetMap · Powered by <a href="https://www.geoapify.com/">Geoapify</a>.</p>':''}${model.missing.length?`<p class="pocket-pdf-map-missing"><strong>Locations not added:</strong> ${model.missing.map(place=>e(place.title)).join(' · ')}.</p>`:''}</section>`;
}

const pdfPlaceTitle=place=>`<a class="reader-place-link" href="${e(googlePlaceUrl(finitePoint(place)?place:{...place,lat:null,lng:null}))}" aria-label="Open ${e(place.title)} in Google Maps">${e(place.title)}</a>`;
const shortTime=value=>value?String(value).slice(0,5):'';
const pdfNotes=values=>[...new Set(values.filter(value=>typeof value==='string'&&value.trim()))].map(value=>`<p class="reader-note">${e(value)}</p>`).join('');
const safeOrigin=value=>{try{const url=new URL(value);if(/^https?:$/.test(url.protocol)&&!url.username&&!url.password)return url.origin;}catch{}return 'https://elsewhere.web.app';};
function pdfCover(trip,origin){
 const fallback=new URL(pocketCover(trip.appearance_theme).src,origin).href,banner=trip.banner;
 let src=fallback,source='';
 try{const url=new URL(banner?.url);if(banner?.kind==='commons'&&url.protocol==='https:'&&!url.username&&!url.password&&['upload.wikimedia.org','thumb.wikimedia.org'].includes(url.hostname))src=url.href;}catch{}
 if(src!==fallback){try{const url=new URL(banner.source);if(url.protocol==='https:'&&!url.username&&!url.password)source=url.href;}catch{}}
 const credit=src!==fallback?e([banner.artist||'Wikimedia Commons',banner.license].filter(Boolean).join(' · ')):'';
 return `<header class="reader-cover"><div class="pocket-pdf-cover-photo"><img data-pdf-cover data-pdf-cover-fallback="${e(fallback)}" src="${e(src)}" alt="" loading="eager" fetchpriority="high" referrerpolicy="strict-origin">${credit?`<small class="reader-cover-credit">${source?`<a href="${e(source)}">${credit}</a>`:credit}</small>`:''}</div><div class="reader-cover-copy"><span class="reader-eyebrow">YOUR JOURNEY</span><h1>${e(trip.name)}</h1>${trip.destinations?`<p class="reader-cover-destinations">${e(trip.destinations)}</p>`:''}<p class="reader-cover-dates">${e(dateLabel(trip.start_date))} - ${e(dateLabel(trip.end_date,{year:'numeric'}))}<span>${e(trip.timezone)}</span></p></div></header>`;
}
function pdfStop(plan,entry){
 const place=plan.places.find(place=>place.id===entry.place_id),type=placeType(place);
 const tags=(place.tags||[]).slice(0,3),marker=resolvePocketPdfSvg(placeMarkerContent(type),plan.trip.appearance_theme,{color:pocketPdfThemeValues(plan.trip.appearance_theme)[`place-${type.id}`]});
 return `<article class="reader-stop" data-place="${e(place.id)}" style="--place-color:${type.color}"><span class="reader-stop-marker" data-place-type="${type.id}" role="img" aria-label="${type.label}">${marker}</span><div class="reader-stop-meta">${entry.time?`<time>${e(shortTime(entry.time))}</time>`:''}${entry.duration?`<span>${e(entry.duration)} min</span>`:''}${plan.trip.maps_enabled&&finitePoint(place)?`<a class="reader-location" href="${e(googlePlaceUrl(place))}" aria-label="Open ${e(place.title)} in Google Maps">${icon('map')}</a>`:''}</div><div class="reader-stop-copy"><h3>${pdfPlaceTitle(place)}</h3>${pdfNotes([place.notes,entry.notes])}${tags.length?`<div class="reader-place-tags">${tags.map(tag=>`<span>${e(tag)}</span>`).join('')}</div>`:''}</div></article>`;
}
function pdfStay(plan,entry,stage){
 const place=plan.places.find(place=>place.id===entry.place_id),label=!entry.date?'Stay idea':stage==='end'?'Check-out':stage==='continuing'?'Staying':'Check-in',time=stage==='end'?entry.arrival_time:stage==='start'?entry.time:'';
 return `<article class="reader-stay" data-stay="${e(entry.id)}" data-stage="${stage}"><span class="reader-stay-icon">${icon('bed')}</span><div><span class="reader-stay-label">${label}${time?` · ${e(shortTime(time))}`:''}</span><h3>${pdfPlaceTitle(place)}</h3>${pdfNotes([place.notes,entry.notes])}</div></article>`;
}
function pdfJourney(plan,leg,stage){
 const [,label,glyph]=transportMode(leg.mode),at=(id,fallback)=>plan.places.find(place=>place.id===plan.entries.find(entry=>entry.id===id)?.place_id)?.title||fallback;
 const zone=leg.departure_timezone||plan.trip.timezone,arrivalZone=leg.arrival_timezone||zone,overnight=leg.arrival_date!==leg.departure_date;
 return `<article class="reader-journey" data-journey="${e(leg.id)}"><div class="reader-ticket-main"><p class="reader-journey-route">${e(at(leg.from_entry_id,'Departure stop'))} <span aria-hidden="true">→</span> ${e(at(leg.to_entry_id,'Arrival stop'))}</p><div class="reader-journey-time">${icon(glyph)}<strong>${e(shortTime(leg.departure_time)||'Time TBC')} <span>→</span> ${e(shortTime(leg.arrival_time)||'Time TBC')}</strong>${overnight?`<span class="reader-ticket-arrival">${e(dateLabel(leg.departure_date))} - ${e(dateLabel(leg.arrival_date))}</span>`:''}</div><h3>${e(leg.service||label)}</h3>${stage==='continuing'||stage==='end'?`<p class="reader-journey-stage">${stage==='end'?'Arriving today':'Journey continues'}</p>`:''}<p class="reader-ticket-zone">${e(zone)}${arrivalZone!==zone?` → ${e(arrivalZone)}`:''}</p>${pdfNotes([leg.notes])}</div><span class="reader-ticket-stub" role="img" aria-label="${e(label)} ticket">${icon('ticket')}<span>TICKET</span></span></article>`;
}
function pdfDays(plan){
 const dates=itineraryDates(plan);if(plan.entries.some(entry=>!entry.date))dates.push(null);
 return dates.map(date=>{
  const {entries,sequence,continuingStays}=dayItinerary(plan,date),day=plan.days.find(day=>day.date===date),number=date?1+Math.round((Date.parse(date)-Date.parse(plan.trip.start_date))/86400000):null;
  const stops=entries.filter(entry=>plan.places.find(place=>place.id===entry.place_id)?.category!=='stays');
  const stayContext=continuingStays.map(entry=>pdfStay(plan,entry,'continuing')).join('');
  const body=sequence.map(({kind,entry,leg,stage})=>kind==='transport'?pdfJourney(plan,leg,stage):kind==='stay'?pdfStay(plan,entry,stage):pdfStop(plan,entry)).join('');
  return `<section class="reader-day" data-date="${date||'unscheduled'}"><header class="reader-day-heading"><span class="reader-day-number"><small>${date?number<1||date>plan.trip.end_date?'EXTRA':'DAY':'IDEAS'}</small>${date?String(number).padStart(2,'0'):'∞'}</span><div class="reader-day-date"><h2>${date?e(dateLabel(date,{weekday:'short',month:'short'})):'Ideas for later'}</h2><p>${stops.length} ${stops.length===1?'stop':'stops'}${day?.timezone&&day.timezone!==plan.trip.timezone?` · ${e(day.timezone)}`:''}</p></div><span class="pocket-pdf-chapter-art" aria-hidden="true">${pocketThemeDayArt(plan.trip.appearance_theme)}</span></header><div class="reader-day-content">${day?.notes?`<p class="reader-day-note">${e(day.notes)}</p>`:''}<div class="reader-day-route">${stayContext}${body||(!stayContext?'<p class="reader-open-day">A little room for discovery. No stops scheduled.</p>':'')}</div></div></section>`;
 }).join('');
}
function pdfPageScenery(theme){
 const terrain=pocketThemeGround(theme).match(/<svg\b[\s\S]*?<\/svg>/)?.[0]||'';
 // Fixed, low-contrast SVG repeats on printed pages without adding whitespace
 // or placing network-loaded artwork beneath the traveller's itinerary.
 return `<div class="pocket-pdf-page-scenery" aria-hidden="true"><span class="pocket-pdf-page-scene pocket-pdf-page-scene-top">${pocketThemeDayArt(theme)}</span><span class="pocket-pdf-page-scene pocket-pdf-page-scene-bottom">${terrain.replace(/preserveAspectRatio="[^"]*"/,'preserveAspectRatio="none"')}</span></div>`;
}
const printCss=`
.pocket-pdf-pages{width:210mm;margin:0 auto}.pocket-pdf-page{position:relative;width:210mm;height:297mm;margin:0;overflow:hidden;background:var(--paper);break-after:page;page-break-after:always}.pocket-pdf-page:last-child{break-after:auto;page-break-after:auto}.pocket-pdf-page-body{position:absolute;inset:11mm 11mm 30mm;z-index:1;overflow:visible}.pocket-pdf-page>.pocket-pdf-page-scenery{position:absolute;inset:0;overflow:hidden}.pocket-pdf-page .pocket-pdf-page-scene-bottom{left:0;right:0;bottom:0;width:100%;height:29mm}.pocket-pdf-map-key.pocket-pdf-map-key-row{margin:4px 0}
@media screen{body[data-pdf-paginated]{background:var(--page)}.pocket-pdf-page{margin-bottom:18px;box-shadow:0 2px 12px var(--line)}}

*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);font:11pt/1.5 Sora,system-ui,sans-serif}
.pocket-pdf-page-scenery{position:fixed;inset:0;z-index:0;overflow:visible;pointer-events:none}.pocket-pdf-page-scene{position:absolute;display:block;pointer-events:none}.pocket-pdf-page-scene>svg{position:static;display:block;width:100%;height:100%}.pocket-pdf-page-scene-top{right:-28px;top:24%;width:156px;height:104px;opacity:.065}.pocket-pdf-page-scene-bottom{left:0;right:0;bottom:0;width:100%;height:105px;opacity:.24}.pocket-pdf-page-scene-bottom>svg{width:100%;height:100%}
a{color:var(--accent);text-decoration:none}svg.icon{width:19px;height:19px;flex:none}
.pocket-pdf-sheet{position:relative;z-index:1;max-width:820px;margin:auto}.pocket-pdf-brand{display:flex;align-items:center;justify-content:space-between;padding:16px 28px 12px;font-size:8pt;color:var(--muted)}.pocket-pdf-brand>a{display:inline-flex;align-items:baseline;gap:6px;color:var(--ink);white-space:nowrap;flex-shrink:0}.pocket-pdf-brand small{font-size:8pt;white-space:nowrap;flex-shrink:0}.pocket-pdf-brand strong{font-size:17pt;letter-spacing:-.8px}.pocket-pdf-brand>span{letter-spacing:1.4px;font-size:7.5pt}
.reader-cover{background:var(--page);break-inside:avoid}.pocket-pdf-cover-photo{height:158px;position:relative;overflow:hidden;background:var(--secondary)}.pocket-pdf-cover-photo>img{display:block;width:100%;height:100%;object-fit:cover;object-position:center 45%}.pocket-pdf-cover-photo[data-pdf-cover-unavailable]{display:none}.reader-cover-credit{position:absolute;bottom:5px;right:8px;padding:1px 5px;background:var(--ink);border-radius:4px;font-size:6.5pt;color:var(--paper)}.reader-cover-credit a{color:var(--paper)}.reader-cover-copy{padding:18px 28px 20px}.reader-eyebrow{display:block;color:var(--accent);font-size:7.5pt;letter-spacing:1.8px;font-weight:600}.reader-cover h1{font:400 27pt/1.12 Georgia,serif;letter-spacing:-.7px;margin:7px 0}.reader-cover-destinations{font-size:10pt;color:var(--muted);margin:6px 0 10px}.reader-cover-dates{display:flex;flex-wrap:wrap;gap:5px 18px;margin:8px 0 0;color:var(--ink);font-size:9pt}.reader-cover-dates>span{color:var(--muted)}
.pocket-pdf-content{padding:12px 28px 0}.pocket-pdf-online{margin:0 0 20px;font-size:8.5pt}.pocket-pdf-online a{font-weight:550}
.reader-day{margin:0 0 20px;break-inside:auto}.reader-day-heading{position:relative;display:flex;align-items:center;gap:13px;padding:10px 14px 10px 10px;min-height:66px;border:1px solid var(--line);border-radius:13px;background:var(--page);break-after:avoid}.reader-day-number{display:flex;flex-direction:column;align-items:center;justify-content:center;min-width:32px;font-size:17pt;font-weight:650;line-height:1.1;color:var(--accent)}.reader-day-number small{font-size:7pt;letter-spacing:1px;font-weight:500;margin-bottom:4px}.reader-day-date{flex:1;min-width:0;padding-right:72px}.reader-day h2{font:600 14pt/1.25 Sora,system-ui,sans-serif;margin:0}.reader-day-heading p{font-size:8pt;margin:4px 0 0;color:var(--muted)}.pocket-pdf-chapter-art{position:absolute;right:10px;bottom:6px;width:76px;height:49px;opacity:.72;pointer-events:none}.pocket-pdf-chapter-art>svg{display:block;width:100%;height:100%}.reader-day-content{padding:4px 0 0}.reader-day-note{margin:10px 0 8px 48px;font-size:10.5pt;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--muted)}
.reader-day-route{position:relative;display:block;margin-left:22px;padding:4px 0 0;border-left:2px dotted var(--line);box-decoration-break:clone;-webkit-box-decoration-break:clone}.reader-stop{position:relative;display:block;padding:12px 69px 12px 47px;min-height:63px;margin-left:22px;break-inside:auto;overflow:visible}.reader-stop:before{content:'';position:absolute;width:7px;height:7px;border:2px solid var(--accent);background:var(--paper);border-radius:50%;left:-27px;top:27px}.reader-stop-marker{position:absolute;left:0;top:12px;display:grid;place-items:center;width:36px;height:39px;background:var(--secondary);border-radius:11px;color:var(--place-color,var(--accent))}.reader-stop-marker>.icon{width:23px;height:23px}.reader-stop-copy{min-width:0}.reader-place-link{color:var(--ink);text-decoration:underline;text-decoration-color:var(--line);text-underline-offset:3px}.reader-stop h3{break-after:avoid;font:600 12pt/1.35 Sora,system-ui,sans-serif;margin:0 0 4px;overflow-wrap:anywhere}.reader-stop-meta{position:absolute;right:0;top:12px;display:flex;flex-direction:column;align-items:flex-end;gap:4px;font-size:8pt;color:var(--muted)}.reader-stop-meta time{font-size:11.5pt;font-weight:600;font-variant-numeric:tabular-nums;color:var(--ink)}.reader-location{display:inline-flex;margin-top:4px}.reader-location>.icon{width:17px;height:17px}.reader-note{white-space:pre-wrap;overflow-wrap:anywhere;margin:4px 0;font-size:11pt;line-height:1.48;color:var(--muted);orphans:2;widows:2;break-inside:auto;overflow:visible}.reader-stop-copy>.reader-note:last-of-type{break-after:avoid}.reader-place-tags{break-before:avoid;break-inside:avoid;display:flex;flex-wrap:wrap;gap:4px;margin-top:6px}.reader-place-tags span{font-size:7.5pt;line-height:1.25;padding:3px 6px;border-radius:5px;background:var(--page);color:var(--muted)}
.reader-stay{position:relative;display:block;padding:11px 13px 11px 53px;margin:7px 0 9px 22px;border-radius:11px;background:var(--page);break-inside:auto;overflow:visible}.reader-stay-icon{position:absolute;left:13px;top:11px;display:grid;place-items:center;background:var(--secondary);color:var(--place-stay);width:30px;height:33px;border-radius:8px;flex:none}.reader-stay>div{min-width:0}.reader-stay h3{break-after:avoid;font-size:11pt;line-height:1.4;margin:2px 0 4px}.reader-stay-label{font-size:8.5pt;color:var(--muted)}
.reader-journey{position:relative;display:block;padding-right:61px;margin:9px 0 11px 22px;border:1px solid var(--accent);border-radius:12px;background:var(--paper);break-inside:auto;overflow:visible}.reader-journey:before,.reader-journey:after{content:'';position:absolute;top:calc(50% - 8px);width:9px;height:16px;background:var(--paper);border:1px solid var(--accent)}.reader-journey:before{left:-1px;border-left:0;border-radius:0 9px 9px 0}.reader-journey:after{right:-1px;border-right:0;border-radius:9px 0 0 9px}.reader-ticket-main{min-width:0;flex:1;padding:10px 14px 11px}.reader-journey-route{margin:0 0 5px;font-size:10pt;line-height:1.4;color:var(--ink);overflow-wrap:anywhere}.reader-journey-route>span{margin:0 3px;color:var(--accent)}.reader-journey-time{display:flex;align-items:center;gap:7px;flex-wrap:wrap;color:var(--accent)}.reader-journey-time>.icon{width:18px;height:18px}.reader-journey-time strong{font-size:12pt;line-height:1.4;font-weight:600;font-variant-numeric:tabular-nums}.reader-journey-time strong>span{font-size:10pt;font-weight:400;margin:0 4px}.reader-ticket-arrival{font-size:8pt;color:var(--muted)}.reader-journey h3{font-size:10pt;font-weight:500;margin:3px 0;line-height:1.4;color:var(--ink)}.reader-journey-stage,.reader-ticket-zone{font-size:7.5pt;margin:2px 0;color:var(--muted)}.reader-journey .reader-note{font-size:10pt;margin-top:6px}.reader-ticket-stub{position:absolute;right:0;top:0;bottom:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;flex:none;width:61px;margin:8px 0;padding:6px;border-left:1px dashed var(--line);color:var(--accent)}.reader-ticket-stub>.icon{width:22px;height:22px}.reader-ticket-stub>span{font-size:6.5pt;letter-spacing:1px}.reader-open-day{margin:12px 0 12px 22px;font-size:10pt;color:var(--muted)}
.pocket-pdf-overview{margin:20px 0 8px;break-inside:auto}.pocket-pdf-overview header{break-after:avoid;break-inside:avoid}.pocket-pdf-overview header>span{font-size:7.5pt;letter-spacing:1.5px;color:var(--accent);font-weight:600}.pocket-pdf-overview h2{font:400 21pt/1.2 Georgia,serif;margin:6px 0 15px}.pocket-pdf-map-grid{display:block}.pocket-pdf-map-grid.is-small-gallery{break-inside:avoid}.pocket-pdf-map-grid.is-clustered{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px 14px;align-items:start}.pocket-pdf-map-grid.is-clustered .pocket-pdf-map-panel{margin:0;break-inside:avoid}.pocket-pdf-map-panel{margin:0 0 14px;break-inside:avoid}.pocket-pdf-map-panel>p{margin:0 0 7px;font-size:8pt;color:var(--muted)}.pocket-pdf-map{position:relative;width:100%;max-width:100%;height:auto;overflow:hidden;border-radius:13px;background:var(--page);border:1px solid var(--line);break-inside:avoid}.pocket-pdf-map-tiles{position:absolute;inset:0}.pocket-pdf-map-tile{position:absolute;display:block;width:33.684211%;height:60.952381%;max-width:none}.pocket-pdf-map>svg{position:relative;z-index:1;display:block;width:100%;height:auto}.pocket-pdf-map circle{fill:var(--accent);stroke:var(--paper);stroke-width:2}.pocket-pdf-map-leader{fill:none;stroke:var(--accent);stroke-width:1.15;opacity:.8}.pocket-pdf-map .pocket-pdf-map-anchor{stroke-width:1;fill:var(--ink)}.pocket-pdf-map text{fill:var(--paper);font:600 11px Sora,system-ui,sans-serif}.pocket-pdf-map-credit{position:absolute;z-index:2;bottom:0;right:0;padding:2px 5px;background:var(--paper);font-size:7pt}.pocket-pdf-map-key{display:grid;grid-template-columns:1fr 1fr;gap:7px 15px;list-style:none;margin:13px 0;padding:0}.pocket-pdf-map-key li{display:flex;align-items:baseline;gap:7px;min-width:0;font-size:9pt;break-inside:avoid}.pocket-pdf-map-key li>span{font-weight:600;color:var(--accent)}.pocket-pdf-map-key small{color:var(--muted);font-size:7.5pt}.pocket-pdf-map-note,.pocket-pdf-map-status,.pocket-pdf-map-missing{font-size:9pt;line-height:1.5;color:var(--muted)}[hidden]{display:none!important}
.pocket-theme-ground{position:relative;height:126px;overflow:hidden;margin-top:4px;break-inside:avoid}.pocket-ground-scene{position:absolute;inset:0;width:100%;height:100%}.pocket-ground-bank{display:none}.pocket-ground-brand{position:absolute;bottom:9px;left:28px;color:var(--ink);font:500 20pt Sora,system-ui,sans-serif;letter-spacing:-1px}.reader-note,.reader-stop h3{text-decoration:none!important;opacity:1!important}.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
@page{size:A4;margin:0}@media print{.pocket-pdf-page-scene-bottom{left:0;right:0;bottom:0;width:100%;height:29mm}.pocket-pdf-sheet>.pocket-theme-ground{display:none}body{background:var(--paper);print-color-adjust:exact;-webkit-print-color-adjust:exact}.pocket-pdf-sheet{max-width:none}.pocket-pdf-content{padding-inline:0}.pocket-pdf-brand{padding-inline:0}.reader-cover-copy{padding-inline:18px}.pocket-pdf-map{width:100%}.pocket-pdf-map-tiles,.pocket-pdf-map>svg{left:0;transform:none;width:100%;max-width:none}}@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
`;
export function pocketPdfDocument(snapshot,{readOnlyPath='',origin=globalThis.location?.origin,offline=false,mapTiles,includeStays=true,includeTransport=true,approximateIds=[]}={}){
 const plan=pocketPdfSnapshot(snapshot,{includeStays,includeTransport}),theme=plan.trip.appearance_theme,base=safeOrigin(origin),path=safeReadOnlyPath(readOnlyPath,base);
 const font=new URL('/assets/fonts/sora-variable.ttf',base).href;
 return resolvePocketPdfSvg(`<!doctype html><html lang="en" data-trip-theme="${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>${e(plan.trip.name)} · Itinerary</title><style>@font-face{font-family:Sora;src:url('${font}') format('truetype');font-weight:100 900;font-display:swap}${pocketPdfThemeCss(theme)}${printCss}</style></head><body>${pdfPageScenery(theme)}<main class="pocket-pdf-sheet"><header class="pocket-pdf-brand"><a href="https://elsewhere.web.app/" aria-label="Made with Elsewhere"><small>Made with</small><strong>elsewhere</strong></a><span>YOUR ITINERARY</span></header>${pdfCover(plan.trip,base)}<div class="pocket-pdf-content">${path?`<p class="pocket-pdf-online"><a href="${e(new URL(path,base).href)}">Open the latest read-only itinerary ↗</a></p>`:''}<section class="pocket-pdf-days" aria-label="Complete day-by-day itinerary">${pdfDays(plan)}</section>${pocketPdfOverview(plan,{offline,mapTiles,approximateIds})}</div>${pocketThemeGround(theme)}</main></body></html>`,theme);
}
/** PDF export reuses an enabled link, without enabling sharing or another modal. */
export function exportPocketTripPdf(snapshot,{store,includeStays=true,includeTransport=true}={}){
 const options={includeStays,includeTransport};
 const unavailable=store.local||store.demo||snapshot._guest||snapshot._offline||snapshot.trip.archived||globalThis.navigator?.onLine===false;
 return exportPocketItineraryPdf(snapshot,unavailable?options:{...options,resolveLocations:store.reserveMapSearch?plan=>resolvePocketPdfLocations(plan,{reserve:()=>store.reserveMapSearch(snapshot.trip.id),includeStays,includeTransport}):undefined,resolveShare:async()=>{
  const link=await store.rpc('itinerary_share',{p_trip:snapshot.trip.id});
  return link.enabled?link:null;
 }});
}
/** Print remains user initiated; the window receives only the itinerary allowlist. */
export function exportPocketItineraryPdf(snapshot,{share,resolveShare,resolveLocations,includeStays=true,includeTransport=true}={}){
 const options={includeStays,includeTransport},plan=pocketPdfSnapshot(snapshot),offline=Boolean(snapshot._offline||globalThis.navigator?.onLine===false),target=window.open('about:blank','_blank');
 if(!target)throw new Error('Allow a new tab to export your itinerary as a PDF.');
 const write=html=>{target.document.open();target.document.write(html);target.document.close();};
 write('<!doctype html><html lang="en"><head><title>Preparing itinerary</title></head><body><p>Preparing your itinerary…</p></body></html>');
 let releaseTiles=()=>{};
 const bounded=(pending,duration)=>{let timer;return Promise.race([pending,new Promise(resolve=>{timer=setTimeout(resolve,duration);})]).finally(()=>clearTimeout(timer));};
 return Promise.resolve().then(()=>resolveShare?resolveShare():share).then(async link=>{
  if(target.closed)throw new Error('The PDF preview was closed. Export again when you’re ready.');
  const located=resolveLocations&&!offline&&plan.trip.maps_enabled?await resolveLocations(plan):{snapshot:plan,approximateIds:[]};
  const printable=located.snapshot;
  const mapTiles=!offline&&plan.trip.maps_enabled?await resolvePocketPdfMapTiles(printable,options):undefined;
  if(mapTiles)releaseTiles=mapTiles.release;
  if(target.closed)throw new Error('The PDF preview was closed. Export again when you’re ready.');
  // Render from the original allowlisted input with the same choices. Reusing
  // the already-filtered plan would drop journeys whose stay endpoint was
  // deliberately omitted by the traveller.
  write(pocketPdfDocument(printable,{...options,approximateIds:located.approximateIds,readOnlyPath:link?sharedItineraryPath(link):'',origin:location.origin,offline,mapTiles}));
  target.addEventListener?.('afterprint',releaseTiles,{once:true});target.addEventListener?.('pagehide',releaseTiles,{once:true});
  try{target.opener=null;}catch{}
  await bounded(target.document.fonts?.ready||Promise.resolve(),2500);
  const decode=img=>{let timer;return Promise.race([img.decode?img.decode():img.complete?img.naturalWidth?Promise.resolve():Promise.reject(new Error('Image unavailable')):new Promise((resolve,reject)=>{img.addEventListener('load',resolve,{once:true});img.addEventListener('error',reject,{once:true});}),new Promise((_resolve,reject)=>{timer=setTimeout(()=>reject(new Error('Image timed out')),3000);})]).finally(()=>clearTimeout(timer));};
  await Promise.all([...target.document.images].map(async img=>{
   try{await decode(img);return;}catch{}
   if(img.hasAttribute?.('data-pdf-cover')){
    const fallback=img.getAttribute('data-pdf-cover-fallback');
    if(fallback&&img.src!==fallback){img.src=fallback;const credit=img.closest('.pocket-pdf-cover-photo')?.querySelector?.('.reader-cover-credit');if(credit)credit.hidden=true;try{await decode(img);return;}catch{}}
    // Never print a broken-image glyph or a blank photo-sized hole.
    img.closest('.pocket-pdf-cover-photo')?.setAttribute('data-pdf-cover-unavailable','');
   }else if(img.classList?.contains('pocket-pdf-map-tile')){
    img.style.visibility='hidden';const status=target.document.querySelector('[data-pdf-map-status]');if(status)status.hidden=false;
   }
  }));
  if(target.closed)throw new Error('The PDF preview was closed. Export again when you’re ready.');
  paginatePocketPdf(target.document);
  target.focus();target.print();
 }).catch(error=>{releaseTiles();target.close();throw error;});
}
