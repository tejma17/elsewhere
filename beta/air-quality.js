// Demand-driven model estimates. No polling, geocoding or database work.
import {weatherClock,weatherZone,weatherLeadDays,weatherCacheTtl,WEATHER_TTL} from './weather-data.js';
const PREFIX='elsewhere:air-quality:v1:',LIMIT=32,MAX_AGE=48*WEATHER_TTL;
const number=value=>value==null||value===''||!Number.isFinite(Number(value))||Number(value)<0?null:Number(value);
export const airQualityAvailable=(date,zone,now=Date.now())=>{const days=weatherLeadDays(date,zone,now);return days>=0&&days<=4;};
export function airQualityCategory(value){
 if(!Number.isFinite(value)||value<0)return null;
 return value<=50?{label:'Good',level:'good'}:value<=100?{label:'Moderate',level:'moderate'}:value<=150?{label:'Unhealthy for sensitive groups',level:'sensitive'}:value<=200?{label:'Unhealthy',level:'unhealthy'}:value<=300?{label:'Very unhealthy',level:'very-unhealthy'}:{label:'Hazardous',level:'hazardous'};
}
export function normaliseAirQuality(raw,zone,fetchedAt=Date.now()){
 const source=raw?.hourly;
 if(!Array.isArray(source?.time)||!source.time.length||source.time.length>180)throw Error('Invalid air quality response');
 const hours=source.time.map((time,i)=>{const at=number(time);return at==null?null:{at,...weatherClock(at,zone),aqi:number(source.us_aqi?.[i]),pm25:number(source.pm2_5?.[i]),pm10:number(source.pm10?.[i])};}).filter(Boolean).sort((a,b)=>a.at-b.at);
 if(!hours.length)throw Error('Invalid air quality timestamps');
 return {hours,zone:weatherZone(zone),fetchedAt};
}
export function airQualityForHours(forecast,date,hours,{absolute=false}={}){
 // Match actual instants, preserving repeated DST hours and scheduled visits.
 if(!hours?.length)return null;
 const requested=[...new Set(hours.map(row=>row.at).filter(Number.isFinite))];
 const rows=(forecast?.hours||[]).filter(row=>(absolute||row.date===date)&&requested.some(at=>row.at<=at&&at<row.at+3600));
 const valid=rows.filter(row=>Number.isFinite(row.aqi));if(!valid.length)return null;
 const max=key=>{const values=valid.map(row=>row[key]).filter(Number.isFinite);return values.length?Math.max(...values):null;};
 return {aqi:max('aqi'),pm25:max('pm25'),pm10:max('pm10'),count:valid.length,partial:requested.some(at=>!valid.some(row=>row.at<=at&&at<row.at+3600)),fetchedAt:forecast.fetchedAt,stale:forecast.stale};
}
export function combineAirQuality(readings){
 const valid=readings.filter(Boolean);if(!valid.length)return null;
 const max=key=>{const values=valid.map(row=>row[key]).filter(Number.isFinite);return values.length?Math.max(...values):null;};
 return {aqi:max('aqi'),pm25:max('pm25'),pm10:max('pm10'),count:valid.reduce((n,row)=>n+row.count,0),partial:valid.length<readings.length||valid.some(row=>row.partial),stale:valid.some(row=>row.stale),fetchedAt:Math.min(...valid.map(row=>row.fetchedAt))};
}
export function createAirQualityClient({fetcher=(...args)=>fetch(...args),storage=globalThis.localStorage,now=()=>Date.now(),online=()=>globalThis.navigator?.onLine!==false}={}){
 const cache=new Map(),pending=new Map(),failed=new Map();let queue=[],timer=null,active=0;
 const today=location=>weatherClock(now()/1000,location.zone).date;
 const keyFor=location=>`${location.key}:${today(location)}`;
 const read=(location,{trip,date}={})=>{
  let latest=null;const midnight=Date.parse(today(location)+'T00:00:00Z');
  for(let offset=0;offset<=2;offset++){
   const key=`${location.key}:${new Date(midnight-offset*86400000).toISOString().slice(0,10)}`;let value=cache.get(key);
   if(!value)try{value=JSON.parse(storage?.getItem(PREFIX+key)||'null');}catch{}
   if(!Array.isArray(value?.hours)||!value.hours.length||!Number.isFinite(value.fetchedAt)||value.fetchedAt>now()+60000||now()-value.fetchedAt>MAX_AGE)continue;
   if(!latest||value.fetchedAt>latest.fetchedAt)latest=value;
  }
  if(!latest)return null;
  return {...latest,stale:now()-latest.fetchedAt>=weatherCacheTtl(trip,now())||Boolean(date&&airQualityAvailable(date,location.zone,now())&&!latest.hours.some(row=>row.date===date))};
 };
 const write=(location,value)=>{
  cache.delete(keyFor(location));cache.set(keyFor(location),value);while(cache.size>LIMIT)cache.delete(cache.keys().next().value);
  try{
   storage?.setItem(PREFIX+keyFor(location),JSON.stringify(value));const keys=[];
   for(let i=0;i<(storage?.length||0);i++){const key=storage.key(i);if(key?.startsWith(PREFIX))keys.push(key);}
   keys.sort((a,b)=>{try{return JSON.parse(storage.getItem(a)).fetchedAt-JSON.parse(storage.getItem(b)).fetchedAt;}catch{return -1;}});while(keys.length>LIMIT)storage.removeItem(keys.shift());
  }catch{} // Private browsing/storage quota must not break the place sheet.
 };
 const pump=()=>{
  timer=null;
  while(active<2&&queue.length){
   const first=queue.shift(),batch=[first];for(let i=0;i<queue.length&&batch.length<6;)if(queue[i].location.zone===first.location.zone)batch.push(...queue.splice(i,1));else i++;
   active++;
   void(async()=>{
    try{
     const url=new URL('https://air-quality-api.open-meteo.com/v1/air-quality');
     url.search=new URLSearchParams({latitude:batch.map(row=>row.location.lat.toFixed(3)).join(','),longitude:batch.map(row=>row.location.lng.toFixed(3)).join(','),hourly:'us_aqi,pm2_5,pm10',forecast_days:'5',timezone:first.location.zone,timeformat:'unixtime'}).toString();
     const response=await fetcher(url.href,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(12000)});if(!response.ok)throw Error('Air quality temporarily unavailable');
     const json=await response.json(),rows=Array.isArray(json)?json:[json];if(rows.length!==batch.length)throw Error('Incomplete air quality response');
     batch.forEach((item,i)=>{try{const value=normaliseAirQuality(rows[i],item.location.zone,now());write(item.location,value);item.resolve(value);}catch(error){failed.set(item.key,now()+5*60000);item.reject(error);}});
    }catch(error){for(const item of batch){failed.set(item.key,now()+5*60000);item.reject(error);}}
    finally{for(const item of batch)pending.delete(item.key);active--;pump();}
   })();
  }
 };
 const load=(location,options={})=>{
  if(!airQualityAvailable(options.date,location.zone,now()))return Promise.resolve(null);
  const cached=read(location,options);if(cached&&!cached.stale)return Promise.resolve(cached);
  if(!online())return cached?Promise.resolve(cached):Promise.reject(Error('Connect to load air quality'));
  const key=keyFor(location);if(pending.has(key))return pending.get(key);if(failed.get(key)>now())return Promise.reject(Error('Air quality temporarily unavailable'));
  const request=new Promise((resolve,reject)=>queue.push({location,key,resolve,reject}));pending.set(key,request);if(!timer)timer=setTimeout(pump,20);return request;
 };
 return {read,load};
}
