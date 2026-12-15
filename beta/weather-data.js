// Forecast client. No account data, database jobs or polling.
import {createWeatherModelSelector} from './weather-model.js';
import {scheduleWeatherWork} from './weather-work.js';
export const WEATHER_TTL = 60 * 60 * 1000;
export const WEATHER_PLANNING_TTL = 24 * WEATHER_TTL;
const MAX_AGE = 48 * WEATHER_TTL, PREFIX = 'elsewhere:forecast:v1:', LIMIT = 32;
const METRICS_VERSION=3;
const fields = ['temperature_2m','apparent_temperature','precipitation_probability','precipitation','rain','showers','weather_code','snowfall','wind_gusts_10m','is_day'];
const number = value => value == null || value === '' || !Number.isFinite(Number(value)) ? null : Number(value);
const formatters = new Map();
const zones = new Map();
const dailyCache = new WeakMap();

export function weatherZone(zone) {
 if(!zone)return 'UTC';
 if(zones.has(zone))return zones.get(zone);
 let valid='UTC';
 try { new Intl.DateTimeFormat('en', {timeZone:zone}); valid=zone; } catch {}
 if(zones.size>=64)zones.delete(zones.keys().next().value);
 zones.set(zone,valid);
 return valid;
}
export function weatherClock(seconds, zone) {
 zone = weatherZone(zone);
 if (!formatters.has(zone)) formatters.set(zone, new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}));
 const p = Object.fromEntries(formatters.get(zone).formatToParts(new Date(seconds * 1000)).map(x => [x.type,x.value]));
 return {date:`${p.year}-${p.month}-${p.day}`,time:`${p.hour}:${p.minute}`};
}
export function weatherCacheTtl(trip, now = Date.now()) {
 const date = weatherClock(now/1000,trip?.timezone).date;
 return !trip?.archived && /^\d{4}-\d{2}-\d{2}$/.test(trip?.start_date || '') && /^\d{4}-\d{2}-\d{2}$/.test(trip?.end_date || '') && trip.start_date<=date && date<=trip.end_date ? WEATHER_TTL : WEATHER_PLANNING_TTL;
}
export function weatherTripVisible(trip, now = Date.now()) {
 const today=weatherClock(now/1000,trip?.timezone).date;
 return Boolean(trip&&!trip.archived&&/^\d{4}-\d{2}-\d{2}$/.test(trip.end_date||'')&&trip.end_date>=today);
}
export function weatherLocation(place, zone) {
 const lat = number(place?.lat), lng = number(place?.lng);
 if (lat == null || lng == null || Math.abs(lat)>90 || Math.abs(lng)>180) return null;
 zone = weatherZone(zone);
 return {lat,lng,zone,key:`${lat.toFixed(3)},${lng.toFixed(3)}:${zone}`,name:String(place.title || 'This location')};
}
export function forecastWindow(date, zone, now = Date.now()) {
 if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return 'unscheduled';
 const today = weatherClock(now / 1000, zone).date, distance = Math.round((Date.parse(date)-Date.parse(today))/86400000);
 return distance < 0 ? 'past' : distance > 15 ? 'future' : 'available';
}
export function weatherLeadDays(date,zone,now=Date.now()){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date||''))return Infinity;
 return Math.round((Date.parse(date)-Date.parse(weatherClock(now/1000,zone).date))/86400000);
}
// Accumulations and gust maxima describe the hour ENDING at the API timestamp.
export const weatherPeriodDate=(row,zone)=>row.periodDate||weatherClock(row.at-1,zone).date;
export const rainfallAmount=value=>Number.isFinite(value)?value.toFixed(1).replace(/\.0$/,''):'—';
export function rainfallSummary(hours){
 const rows=[...hours].sort((a,b)=>a.at-b.at),valid=rows.filter(row=>Number.isFinite(row.rainMm)&&row.rainMm>=0);
 let longest=0,run=0,last=null,threeHour=0;
 for(let i=0;i<rows.length;i++){
  const row=rows[i],wet=Number.isFinite(row.rainMm)&&row.rainMm>=1;
  run=wet?(last!=null&&row.at-last===3600?run+1:1):0;longest=Math.max(longest,run);last=row.at;
  const window=rows.slice(Math.max(0,i-2),i+1);
  if(window.every((item,j)=>Number.isFinite(item.rainMm)&&item.rainMm>=0&&(!j||item.at-window[j-1].at===3600)))threeHour=Math.max(threeHour,window.reduce((sum,item)=>sum+item.rainMm,0));
 }
 return {total:valid.length?valid.reduce((sum,row)=>sum+row.rainMm,0):null,peak:valid.length?Math.max(...valid.map(row=>row.rainMm)):null,longest,threeHour,complete:valid.length===rows.length&&Boolean(rows.length)};
}
export function rainfallRisk(hours){
 const amount=rainfallSummary(hours);
 // Travel-planning thresholds, not official heavy-rain classifications.
 if(!(amount.peak>=7.5||amount.threeHour>=15||amount.total>=30||amount.longest>=4))return null;
 return {kind:'rain',label:amount.longest>=4&&amount.peak<7.5&&amount.threeHour<15&&amount.total<30?'Rainy spell':'Rain risk',amount,
  detail:`${amount.complete?'':'At least '}${rainfallAmount(amount.total)} mm across forecast periods; peak ${rainfallAmount(amount.peak)} mm/h.${amount.longest>=4?` ${amount.longest} consecutive hours with at least 1 mm.`:''}`};
}
export function weatherCondition(code, gusts = 0, isDay = 1) {
 if (code == null) return {icon:'unknown',label:'Forecast unavailable'};
 if (code >= 95) return {icon:'storm',label:'Thunderstorms'};
 if ([71,73,75,77,85,86].includes(code)) return {icon:'snow',label:'Snow'};
 if ([56,57,66,67].includes(code)) return {icon:'ice',label:'Freezing rain'};
 if ([51,53,55,61,63,65,80,81,82].includes(code)) return {icon:'rain',label:'Rain'};
 if (gusts >= 45) return {icon:'wind',label:'Windy'};
 if ([45,48].includes(code)) return {icon:'fog',label:'Fog'};
 if (code === 3) return {icon:'cloud',label:'Cloudy'};
 if (code === 1 || code === 2) return {icon:isDay?'partly':'night-cloud',label:'Partly cloudy'};
 return {icon:isDay?'sun':'moon',label:isDay?'Sunny':'Clear night'};
}
// Presentation rule, not an official warning classification. Reconcile the
// instantaneous WMO code with the rain periods actually shown in this view.
export function forecastCondition(row){
 if(!row)return weatherCondition(null);
 const base=weatherCondition(row.code,row.gusts,row.isDay),periods=row.periodHours?.length?row.periodHours:row.hours?.length?row.hours:[row];
 if(['storm','ice','snow'].includes(base.icon))return base;
 if(periods.some(hour=>hour.snow>0))return {icon:'snow',label:'Snow'};
 const amounts=periods.map(hour=>hour.rainMm).filter(Number.isFinite),peak=amounts.length?Math.max(...amounts):null;
 const probabilities=periods.map(hour=>hour.rain).filter(Number.isFinite),chance=probabilities.length?Math.max(...probabilities):null;
 // Trace amounts with a very low ensemble probability should not dominate
 // the day. Substantial model rain still matters when probability is low.
 const wet=peak!=null&&(peak>=.5||peak>=.1&&chance>=40);
 if(chance!=null&&chance<40&&(wet||peak==null&&base.icon==='rain'))return {icon:'rain-possible',label:'Rain possible'};
 if(wet)return {icon:'rain',label:peak<.5?'Light rain possible':'Rain'};
 if(base.icon==='rain'&&peak!=null)return row.gusts>=45?{icon:'wind',label:'Windy'}:{icon:'cloud',label:'Mostly dry'};
 return base;
}
const conditionPriority={storm:8,ice:7,snow:6,rain:5,'rain-possible':5,wind:4,fog:3,cloud:2,partly:1};
export const forecastConditionPriority=row=>conditionPriority[forecastCondition(row).icon]||0;
export function weatherRisk(row, daily = false) {
 if (!row) return null;
 if (row.code >= 95) return {kind:'storm',label:daily?'Storms possible':'Storm risk',detail:'Thunderstorms may affect outdoor plans.'};
 if ([56,57,66,67].includes(row.code)) return {kind:'ice',label:'Ice risk',detail:'Freezing precipitation may affect paths and roads.'};
 if (row.snow > 0 || [71,73,75,77,85,86].includes(row.code)) return {kind:'snow',label:'Snow',detail:'Snow may affect paths and travel. Check local conditions.'};
 const heat=row.max??row.temp,feels=row.hours?.length?Math.max(...row.hours.map(hour=>hour.feels??-Infinity)):row.feels;
 if(heat>=40||feels>=42)return {kind:'heat',label:'High heat',detail:'High heat is forecast. Plan shade, water and breaks; check local advisories.'};
 if (row.gusts >= 45) return {kind:'wind',label:'Strong wind',detail:`Wind gusts up to ${Math.round(row.gusts)} km/h.`};
 const rainfall=rainfallRisk(row.periodHours||row.hours||[row]);
 if(rainfall)return rainfall;
 return null;
}
export function normaliseForecast(raw, zone, fetchedAt = Date.now()) {
 if (!raw?.hourly || !Array.isArray(raw.hourly.time) || !raw.hourly.time.length || raw.hourly.time.length > 430) throw Error('Invalid forecast response');
 const h = raw.hourly, hours = h.time.map((timestamp,i) => {
  const at = number(timestamp); if (at == null) return null;
  const rain=number(h.rain?.[i]),showers=number(h.showers?.[i]),precipMm=number(h.precipitation?.[i]),snow=number(h.snowfall?.[i]);
  return {at,...weatherClock(at,zone),periodDate:weatherClock(at-1,zone).date,temp:number(h.temperature_2m?.[i]),feels:number(h.apparent_temperature?.[i]),rain:number(h.precipitation_probability?.[i]),rainMm:rain!=null&&showers!=null?rain+showers:snow===0?precipMm:null,precipMm,code:number(h.weather_code?.[i]),snow,gusts:number(h.wind_gusts_10m?.[i]),isDay:number(h.is_day?.[i]) ?? 1};
 }).filter(row => row && row.temp != null).sort((a,b) => a.at-b.at);
 if (!hours.length) throw Error('Temperature is unavailable');
 return {hours,fetchedAt,zone:weatherZone(zone),metricsVersion:METRICS_VERSION};
}
export function dailyForecast(forecast, date) {
 if(!forecast?.hours)return null;
 let days=dailyCache.get(forecast.hours);
 if(!days){days=new Map();dailyCache.set(forecast.hours,days);}
 const key=forecast.zone+':'+date;
 if(days.has(key))return days.get(key);
 const hours = forecast?.hours?.filter(row => row.date === date) || [];
 if (!hours.length) return null;
 // Aggregate real hourly values in the visit timezone, including 23/25-hour DST days.
 const values = key => hours.map(row=>row[key]).filter(value=>value!=null);
 const sum = key => values(key).length?values(key).reduce((total,value)=>total+value,0):null;
 const max = key => values(key).length?Math.max(...values(key)):null;
 let representative=hours[0],priority=forecastConditionPriority(representative);
 for(const hour of hours.slice(1)){const next=forecastConditionPriority(hour);if(next>priority){representative=hour;priority=next;}}
 const periodHours=forecast.hours.filter(row=>weatherPeriodDate(row,forecast.zone)===date),periodValues=key=>periodHours.map(row=>row[key]).filter(Number.isFinite),periodMax=key=>periodValues(key).length?Math.max(...periodValues(key)):null;
 const day={hours,periodHours,min:Math.min(...hours.map(x=>x.temp)),max:max('temp'),temp:sum('temp')/hours.length,code:representative.code,rain:periodMax('rain'),rainMm:rainfallSummary(periodHours).total,precipMm:periodValues('precipMm').length?periodValues('precipMm').reduce((a,b)=>a+b,0):null,gusts:periodMax('gusts'),snow:periodValues('snow').length?periodValues('snow').reduce((a,b)=>a+b,0):null,isDay:1};
 days.set(key,day);return day;
}
export function forecastHour(forecast,sample){
 if(!sample)return null;
 // The hour starts at the temperature sample. Open-Meteo reports rain and
 // gusts at the end of that hour, including the last hour's midnight value.
 const period=forecast.hours.find(row=>row.at===sample.at+3600);
 return {...sample,periodDate:sample.date,rain:period?.rain??null,rainMm:period?.rainMm??null,precipMm:period?.precipMm??null,snow:period?.snow??null,gusts:period?.gusts??null};
}
export function visitForecast(forecast, date, time) {
 const day = dailyForecast(forecast,date); if (!day) return null;
 if (!/^([01]\d|2[0-3]):[0-5]\d/.test(time || '')) return {...day,average:true,day};
 const row = forecastHour(forecast,day.hours.find(hour => hour.time.slice(0,2) === time.slice(0,2)));
 return row ? {...row,average:false,day} : null;
}
export const temperature = value => value == null ? '—' : `${Math.round(value)}°`;
export const temperatureRange = day => `${Math.round(day.min)}–${Math.round(day.max)}°`;

function mergeModelTemperatures(forecast, alternate) {
 const temperatures=new Map(alternate.hours.map(hour=>[hour.at,hour]));
 const missingDates=new Set(forecast.hours.filter(hour=>!temperatures.has(hour.at)).map(hour=>hour.date));
 // A missing hour filled from a different model can distort the daily low.
 const hours=forecast.hours.map(hour=>{
  if(missingDates.has(hour.date))return hour;
  const {temp,feels}=temperatures.get(hour.at);
  return {...hour,temp,feels};
 });
 return {...forecast,hours};
}

export function createWeatherClient({fetcher = (...args)=>fetch(...args),storage = globalThis.localStorage,now = ()=>Date.now(),online = ()=>globalThis.navigator?.onLine !== false} = {}) {
 const cache = new Map(), pending = new Map(), failed = new Map(); let queue = [], timer = null, active = 0;
 const release = item => {
  if(pending.get(item.key)!==item.request)return false;
  pending.delete(item.key);return true;
 };
 const fail = (item,error) => {
  if(release(item)){failed.set(item.key,now()+5*60000);item.reject(error);}
 };
 const selectModels=createWeatherModelSelector(fetcher,now);
 const today = location => weatherClock(now()/1000,location.zone).date;
 const keyFor = location => `${location.key}:${today(location)}`;
 const read = (location,{trip,date}={}) => {
  // Read the previous local dates too: a 24-hour cache must survive midnight.
  // Retain the existing storage keys so installed clients reuse their forecasts.
  const midnight=Date.parse(today(location)+'T00:00:00Z');let latest=null;
  for(let offset=0;offset<=2;offset++){
   const key=`${location.key}:${new Date(midnight-offset*86400000).toISOString().slice(0,10)}`;let value=cache.get(key);
   if (!value) try { value=JSON.parse(storage?.getItem(PREFIX+key)||'null'); } catch {}
   if (!Array.isArray(value?.hours)||!value.hours.length||!Number.isFinite(value.fetchedAt)||now()-value.fetchedAt>MAX_AGE||value.fetchedAt>now()+60000)continue;
   if(!latest||value.fetchedAt>latest.value.fetchedAt)latest={key,value};
  }
  if(!latest)return null;
  const {key,value}=latest;
  cache.delete(key);cache.set(key,value);while(cache.size>LIMIT)cache.delete(cache.keys().next().value);
  return {...value,stale:value.metricsVersion!==METRICS_VERSION||now()-value.fetchedAt>=weatherCacheTtl(trip,now())||Boolean(date&&!value.hours.some(hour=>hour.date===date))};
 };
 const write = (location,value) => {
  const key = keyFor(location);cache.set(key,value);
  try {
   storage?.setItem(PREFIX+key,JSON.stringify(value));
   const keys=[];for(let i=0;i<(storage?.length || 0);i++){const key=storage.key(i);if(key?.startsWith(PREFIX))keys.push(key);}
   if(keys.length>LIMIT){
    const ordered=keys.map(key=>{let at=0;try{at=JSON.parse(storage.getItem(key))?.fetchedAt||0;}catch{}return {key,at};}).sort((a,b)=>a.at-b.at);
    for(const {key} of ordered.slice(0,keys.length-LIMIT))storage.removeItem(key);
   }
  } catch {} // Quota/private browsing must never break a trip.
 };
 const fetchBatch = async (batch,selection,signal=AbortSignal.timeout(12000)) => {
  const url=new URL('https://api.open-meteo.com/v1/forecast');
  url.search=new URLSearchParams({latitude:batch.map(x=>x.location.lat.toFixed(3)).join(','),longitude:batch.map(x=>x.location.lng.toFixed(3)).join(','),hourly:fields.join(','),forecast_days:'16',timezone:batch[0].location.zone,timeformat:'unixtime',temperature_unit:'celsius',wind_speed_unit:'kmh',precipitation_unit:'mm'}).toString();
  if(selection){
   url.searchParams.set('models',selection.model);
   url.searchParams.set('hourly','temperature_2m,apparent_temperature');
   url.searchParams.set('forecast_days','7');
   if(selection.cellSelection)url.searchParams.set('cell_selection',selection.cellSelection);
  }
  const response=await fetcher(url.href,{credentials:'omit',referrerPolicy:'no-referrer',signal});
  if(!response.ok)throw Error('Weather temporarily unavailable');
  const data=await response.json(),rows=Array.isArray(data)?data:[data];
  if(rows.length!==batch.length)throw Error('Incomplete forecast response');
  return rows;
 };
 const improveTemperatures = async entries => {
  const signal=AbortSignal.timeout(6500);
  const eligible=entries.filter(({forecast})=>[forecast.latitude,forecast.longitude,forecast.elevation].every(Number.isFinite));
  const needsChoice=[];
  for(const entry of eligible){
   const previous=read(entry.location)?.temperatureSelection;
   if(previous?.checkedAt<=now()&&now()-previous.checkedAt<WEATHER_PLANNING_TTL)entry.selection=previous;
   else needsChoice.push(entry);
  }
  if(needsChoice.length){
   const choices=await selectModels(needsChoice,signal).catch(()=>new Map());
   for(const entry of needsChoice){
    const choice=choices.get(entry.location.key);
    if(choice)entry.selection={...choice,checkedAt:now()};
   }
  }
  const groups=new Map();
  for(const entry of eligible){
   const choice=entry.selection;
   if(!choice)continue;
   entry.value.temperatureSelection=choice;
   if(choice.model==='best_match')continue;
   const key=`${choice.model}:${choice.cellSelection??''}`,group=groups.get(key)??[];
   group.push(entry);groups.set(key,group);
  }
  await Promise.all([...groups.values()].map(async group=>{
   const selection=group[0].selection;
   const rows=await fetchBatch(group,selection,signal).catch(()=>[]);
   await Promise.all(group.map((entry,i)=>scheduleWeatherWork(()=>{
    if(!rows[i])return;
    try{
     const alternate=normaliseForecast(rows[i],entry.location.zone,entry.value.fetchedAt);
     entry.value=mergeModelTemperatures(entry.value,alternate);
    }catch{} // Incomplete optional temperature feeds leave the base forecast usable.
   })));
  }));
 };
 const pump = () => {
  timer = null;
  while(active<2 && queue.length){
   const first=queue.shift(),batch=[first];
   for(let i=0;i<queue.length && batch.length<6;)if(queue[i].location.zone===first.location.zone)batch.push(...queue.splice(i,1));else i++;
   active++;
   void (async()=>{
    try {
     const rows=await fetchBatch(batch);
     const entries=(await Promise.all(batch.map((item,i)=>scheduleWeatherWork(()=>{try{
      const forecast=rows[i],value=normaliseForecast(forecast,item.location.zone,now());
      return {...item,forecast,value};
     }catch(error){fail(item,error);return null;}})))).filter(Boolean);
     await improveTemperatures(entries);
     await Promise.all(entries.map(entry=>scheduleWeatherWork(()=>{
      write(entry.location,entry.value);if(release(entry))entry.resolve(entry.value);
     })));
    }catch(error){for(const item of batch)fail(item,error);}
    finally{active--;pump();}
   })();
  }
 };
 const load = (location,options={}) => {
  const value=read(location,options);if(value&&!value.stale)return Promise.resolve(value);
  if(!online())return value?Promise.resolve(value):Promise.reject(Error('Connect to load the forecast'));
  const key=keyFor(location);if(pending.has(key))return pending.get(key);
  if(failed.get(key)>now())return Promise.reject(Error('Weather temporarily unavailable. Try again in a few minutes.'));
  let item;
  const request=new Promise((resolve,reject)=>{item={location,key,resolve,reject};});
  item.request=request;queue.push(item);pending.set(key,request);
  if(!timer)timer=setTimeout(pump,20);return request;
 };
 return {read,load};
}
