// Weather areas are estimates, never saved map pins or changes to trip data.
// Only Open-Meteo location search is permitted here. No POI/map quota is used.
import {weatherLocation,weatherZone} from './weather-data.js';
const norm=value=>String(value||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const contains=(text,name)=>(' '+norm(text)+' ').includes(' '+norm(name)+' ');
export const weatherDistance=(a,b)=>{const rad=Math.PI/180,dlat=(b.lat-a.lat)*rad,dlng=(b.lng-a.lng)*rad;return 12742*Math.asin(Math.min(1,Math.sqrt(Math.sin(dlat/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin(dlng/2)**2)));};
const hash=text=>{let n=2166136261;for(const c of text)n=Math.imul(n^c.charCodeAt(0),16777619);return (n>>>0).toString(36);};
// v2 intentionally ignores old Geoapify-derived area matches.
const PREFIX='elsewhere:weather-area:v2:',DAY=86400000,MAX=128;
const textFor=(place,entry)=>[place?.title,place?.address,entry?.notes,place?.notes,...(place?.tags||[])].join(' ');
export function weatherTarget(place,entry,snapshot,zone){
 const cities=[...new Set(String(snapshot.trip.destinations||'').split(/[,;·|\n]/).map(x=>x.trim()).filter(x=>x.length>2))].slice(0,8);
 const day=snapshot.days?.find(x=>x.date===entry.date),text=textFor(place,entry),rows=(snapshot.entries||[]).filter(x=>!x.deleted&&x.date===entry.date&&x.id!==entry.id);
 const hints=cities.filter(city=>contains(text,city));
 const dayText=[day?.notes,...rows.map(row=>textFor(snapshot.places.find(p=>p.id===row.place_id&&!p.deleted),row))].join(' ');
 const nearby=rows.map(x=>weatherLocation(snapshot.places.find(p=>p.id===x.place_id&&!p.deleted),zone)).filter(Boolean);
 const stays=(snapshot.entries||[]).filter(row=>!row.deleted&&row.date<=entry.date&&(row.arrival_date?entry.date<=row.arrival_date:row.date===entry.date)).map(row=>({entry:row,place:snapshot.places.find(p=>p.id===row.place_id&&!p.deleted&&p.category==='stays')})).filter(row=>row.place);
 const stayText=stays.map(row=>textFor(row.place,row.entry)).join(' '),stayPins=stays.map(row=>weatherLocation(row.place,zone)).filter(Boolean);
 const target={tripId:snapshot.trip.id,title:String(place.title||'').slice(0,160),cities,hints,dayHints:cities.filter(city=>contains(dayText,city)),nearby,stayHints:cities.filter(city=>contains(stayText,city)),stayPins,pin:weatherLocation(place,zone),zone:weatherZone(zone)};
 target.key=hash(JSON.stringify([norm(target.title),cities.map(norm),hints.map(norm),target.dayHints.map(norm),nearby.map(x=>x.key).sort(),target.stayHints,stayPins.map(x=>x.key).sort(),target.pin?.key,target.zone]));
 return target;
}
export function createWeatherLocator({fetcher=(...args)=>fetch(...args),storage=globalThis.localStorage,now=()=>Date.now(),online=()=>globalThis.navigator?.onLine!==false}={}){
 const cache=new Map(),pending=new Map();let tail=Promise.resolve(),lookups=0,unavailableUntil=0;
 const readKey=key=>{let row=cache.get(key);if(!row)try{row=JSON.parse(storage?.getItem(PREFIX+key)||'null');}catch{}return row&&row.until>now()?row:null;};
 const put=(key,value,ttl)=>{const row={value,until:now()+ttl};cache.set(key,row);while(cache.size>MAX)cache.delete(cache.keys().next().value);try{storage?.setItem(PREFIX+key,JSON.stringify(row));const keys=[];for(let i=0;i<(storage?.length||0);i++){const k=storage.key(i);if(k?.startsWith(PREFIX))keys.push(k);}while(keys.length>MAX)storage.removeItem(keys.shift());}catch{}return value;};
 const once=(key,work)=>{const cached=readKey(key);if(cached)return Promise.resolve(cached.value);if(pending.has(key))return pending.get(key);if(!online())return Promise.resolve(null);const task=Promise.resolve().then(async()=>{try{const value=await work();return !value&&unavailableUntil>now()?null:put(key,value,(Array.isArray(value)?value.length:Boolean(value))?30*DAY:3*3600000);}catch{return null;}});pending.set(key,task);void task.finally(()=>pending.delete(key));return task;};
 const city=async(name,target)=>{
  // Cache raw matches, so one trip's country hints cannot influence another.
  const rows=await once('city:'+hash(norm(name)),()=>{
   const task=tail.then(async()=>{
    if(!online()||lookups>=40||unavailableUntil>now())throw Error('Area lookup paused');lookups++;
    const url=new URL('https://geocoding-api.open-meteo.com/v1/search');url.search=new URLSearchParams({name,count:'10',language:'en',format:'json'}).toString();
    try{const response=await fetcher(url.href,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(10000)});if(!response.ok)throw Error('Area lookup unavailable');const data=await response.json();return (data.results||[]).filter(x=>weatherLocation({lat:x.latitude,lng:x.longitude},x.timezone));}catch(error){unavailableUntil=now()+5*60000;throw error;}
   });tail=task.catch(()=>{});return task;
  });
  // Open-Meteo searches towns/areas, not arbitrary businesses. Never accept a
  // fuzzy prefix as a confident city or use a country's capital as its area.
  let matches=(rows||[]).filter(x=>norm(x.name)===norm(name.split(',')[0])&&(!x.feature_code||/^(PPL|ADM[234])/.test(x.feature_code)));
  matches=matches.filter(x=>x.timezone===target.zone);
  const contextual=matches.filter(x=>target.cities.some(h=>[x.country,x.country_code,x.admin1,x.admin2].some(v=>norm(v)===norm(h))));if(contextual.length)matches=contextual;
  if(target.pin){const near=matches.filter(x=>weatherDistance(target.pin,{lat:x.latitude,lng:x.longitude})<20);if(near.length)matches=near;}
  matches.sort((a,b)=>(b.population||0)-(a.population||0));const best=matches[0];
  if(!best||matches[1]&&(best.population||0)<4*(matches[1].population||1)&&weatherDistance({lat:best.latitude,lng:best.longitude},{lat:matches[1].latitude,lng:matches[1].longitude})>40)return null;
  return {lat:best.latitude,lng:best.longitude,area:best.name,areaId:String(best.id||`${best.latitude},${best.longitude}`),elevation:best.elevation,zone:best.timezone};
 };
 const area=(point,target,method)=>({...weatherLocation({...point,title:target.title},target.zone),approximate:true,area:point.area,areaId:point.areaId,method,name:target.title});
 const read=target=>readKey('place:'+target.key)?.value||target.pin||null;
 const resolve=target=>once('place:'+target.key,async()=>{
  if(target.hints.length===1){const point=await city(target.hints[0],target);if(point){if(target.pin)return weatherDistance(target.pin,point)<20?{...target.pin,area:point.area,areaId:point.areaId,method:'saved-pin'}:target.pin;return area(point,target,'trip-city');}}
  if(!target.pin&&target.dayHints.length===1){const point=await city(target.dayHints[0],target);if(point&&!target.nearby.some(pin=>weatherDistance(pin,point)>25))return area(point,target,'day-city');}
  // Pins always win: area search may label them but must never move them.
  const points=(await Promise.all(target.cities.map(name=>city(name,target)))).filter(Boolean);
  if(target.pin){const near=points.filter(point=>weatherDistance(target.pin,point)<20).sort((a,b)=>weatherDistance(target.pin,a)-weatherDistance(target.pin,b));return near.length===1?{...target.pin,area:near[0].area,areaId:near[0].areaId,method:'saved-pin'}:target.pin;}
  if(target.nearby.length&&target.nearby.every(a=>target.nearby.every(b=>weatherDistance(a,b)<15))){const pin=target.nearby[0],near=points.filter(point=>target.nearby.every(p=>weatherDistance(p,point)<20));return near.length===1?area(near[0],target,'nearby-city'):{...pin,name:target.title,approximate:true,area:`near ${pin.name}`,method:'nearby'};}
  if(!target.dayHints.length&&target.stayHints.length===1){const point=await city(target.stayHints[0],target);if(point&&!target.stayPins.some(pin=>weatherDistance(pin,point)>25))return {...area(point,target,'stay-area'),area:`${point.area} · stay area`};}
  if(!target.dayHints.length&&target.stayPins.length===1)return {...target.stayPins[0],name:target.title,approximate:true,area:`near ${target.stayPins[0].name} · stay area`,method:'stay-area'};
  // A single destination is a labelled estimate, not a claim to identify a POI.
  if(target.cities.length===1&&points.length===1)return area(points[0],target,'trip-city');
  const point=await city(target.title,target);if(point)return area(point,target,'place-area');
  return null;
 });
 return {read,resolve};
}
