import {searchPlaces} from '../public/js/maps.js';

const cache=new Map();
const key=value=>String(value||'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const name=value=>key(value).replace(/^(?:explore|visit|the) /,'');
const valid=place=>Number.isFinite(place.lat)&&Number.isFinite(place.lng)&&Math.abs(place.lat)<=90&&Math.abs(place.lng)<=180;
function untilAborted(pending,signal){
 if(signal.aborted)return Promise.reject(signal.reason);
 return new Promise((resolve,reject)=>{
  const abort=()=>reject(signal.reason);
  signal.addEventListener('abort',abort,{once:true});
  Promise.resolve(pending).then(resolve,reject).finally(()=>signal.removeEventListener('abort',abort));
 });
}
function similarity(a,b){
 const previous=Array.from({length:b.length+1},(_,i)=>i);
 for(let i=1;i<=a.length;i++){let diagonal=previous[0];previous[0]=i;for(let j=1;j<=b.length;j++){const old=previous[j];previous[j]=Math.min(previous[j]+1,previous[j-1]+1,diagonal+(a[i-1]===b[j-1]?0:1));diagonal=old;}}
 return 1-previous[b.length]/Math.max(a.length,b.length,1);
}
export function approximatePdfMatch(title,region,results){
 const wanted=name(title),area=key(region);
 const ranked=results.filter(row=>valid(row)&&(row.confidence==null||row.confidence>=.5)&&[...(row.areas||[]),...(row.locality||[])].some(part=>key(part)===area)).map(row=>({row,score:Math.max(...[row.title,...(row.aliases||[])].map(label=>{const candidate=name(label);return candidate===wanted?1:similarity(wanted,candidate);}))})).filter(item=>item.score>=.74).sort((a,b)=>b.score-a.score);
 if(!ranked.length){
  // Administrative areas can have different transliterations (for example a
  // district's local and English names). Only a unique, high-confidence area
  // result in the requested region may be used, and remains labelled approximate.
  const areas=results.filter(row=>valid(row)&&row.confidence>=.85&&key(row.title)!==area&&(row.areas||[]).some(part=>key(part)===area)&&(row.areas||[]).some(part=>key(part)===key(row.title))&&similarity(wanted,name(row.title))>=.4);
  return areas.length===1?areas[0]:null;
 }
 // Equally plausible results in different areas remain unresolved.
 if(ranked[1]&&ranked[0].score-ranked[1].score<.05&&Math.hypot(ranked[0].row.lat-ranked[1].row.lat,ranked[0].row.lng-ranked[1].row.lng)>.04)return null;
 return ranked[0].row;
}
/** Temporary PDF-only matches. Never calls a place save RPC or changes a saved
 * pin; the existing provider/free-quota guard remains the only search path. */
export async function resolvePocketPdfLocations(snapshot,{search=searchPlaces,reserve,timeout=10000,includeStays=true,includeTransport=true}={}){
 const approximateIds=[],region=String(snapshot.trip.destinations||'').split(',').map(x=>x.trim()).filter(Boolean).at(-1)||'';
 const plan={...snapshot,places:snapshot.places.map(place=>({...place}))};
 if(!region||!snapshot.trip.maps_enabled||snapshot._offline||globalThis.navigator?.onLine===false)return{snapshot:plan,approximateIds};
 const used=new Set(snapshot.entries.map(entry=>entry.place_id)),pending=plan.places.filter(place=>used.has(place.id)&&!valid(place)&&place.category!=='transport'&&(includeStays||place.category!=='stays')).slice(0,10),controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeout);
 try{for(const place of pending){
  if(controller.signal.aborted)break;
  const title=place.title.replace(/^(?:explore|visit)\s+/i,''),id=key(title)+'|'+key(region),cached=cache.get(id);let match;
  if(cached&&cached.until>Date.now())match=cached.match;
  else{try{match=approximatePdfMatch(title,region,await untilAborted(search(`${title}, ${region}`,controller.signal,reserve,{limit:3}),controller.signal));cache.set(id,{match,until:Date.now()+600000});if(cache.size>200)cache.delete(cache.keys().next().value);}catch{break;}}
  if(match){place.lat=match.lat;place.lng=match.lng;approximateIds.push(place.id);}
 }}finally{clearTimeout(timer);}
 return{snapshot:plan,approximateIds};
}
