// A forecast describes known plans, not an inferred minute-by-minute journey.
import {localDateTime} from '../public/js/domain.js';
import {weatherZone,weatherLocation,dailyForecast,forecastConditionPriority,weatherRisk,rainfallSummary} from './weather-data.js';
import {weatherTarget,weatherDistance} from './weather-location.js';
const clock=value=>/^([01]\d|2[0-3]):[0-5]\d/.test(value||'')?value.slice(0,5):'';
const zoneFor=(snapshot,date)=>weatherZone(snapshot.days?.find(day=>day.date===date)?.timezone||snapshot.trip.timezone);
export function weatherDayPlan(snapshot,date){
 const entries=(snapshot.entries||[]).filter(row=>!row.deleted),places=new Map((snapshot.places||[]).filter(row=>!row.deleted).map(row=>[row.id,row])),rows=[];
 const add=(entry,kind,time,zone,duration=0)=>{
  const place=places.get(entry?.place_id);if(!place)return;
  const visit={...entry,date};
  rows.push({id:`${entry.id}:${kind}`,entryId:entry.id,date,kind,time:clock(time),duration:Number(duration)>0?Math.min(Number(duration),1440):0,zone,target:weatherTarget(place,visit,snapshot,zone),location:weatherLocation(place,zone)});
 };
 for(const entry of entries){
  const place=places.get(entry.place_id);if(!place)continue;
  const zone=weatherZone(entry.departure_timezone||zoneFor(snapshot,entry.date));
  if(place.category==='stays'){
   if(entry.date<=date&&(entry.arrival_date?date<=entry.arrival_date:date===entry.date)){
    add(entry,'stay','',zone);
    const row=rows.at(-1);row.start=entry.date===date?clock(entry.time):'00:00';row.end=entry.arrival_date===date?clock(entry.arrival_time):entry.arrival_date>date?'24:00':'';
   }
  }else if(entry.date===date)add(entry,place.category==='transport'?'departure':'visit',entry.time,zone,place.category==='transport'?0:entry.duration);
 }
 // Linked transport has two real endpoint places; don't invent intermediate
 // coordinates or put a legacy single-location ticket's arrival at its origin.
 for(const leg of (snapshot.transports||[]).filter(row=>!row.deleted)){
  if(leg.departure_date===date){const entry=entries.find(row=>row.id===leg.from_entry_id);add(entry,'departure',leg.departure_time,weatherZone(leg.departure_timezone||zoneFor(snapshot,date)));}
  if(leg.arrival_date===date){const entry=entries.find(row=>row.id===leg.to_entry_id);add(entry,'arrival',leg.arrival_time,weatherZone(leg.arrival_timezone||zoneFor(snapshot,date)));}
 }
 // An untimed endpoint gains a known hour from its linked transport; don't
 // keep a duplicate full-day version of that same stop in summaries or alerts.
 return rows.filter(row=>!(row.kind==='visit'&&rows.some(other=>other.entryId===row.entryId&&['departure','arrival'].includes(other.kind)&&other.time&&(!row.time||row.time===other.time&&!row.duration))));
}
export function resolveWeatherPlan(plan,locator){return plan.map(row=>({...row,location:locator.read(row.target)||row.location}));}
export const weatherPlanKey=rows=>JSON.stringify(rows.map(({id,time,duration,start,end,startAt,endAt,basis,estimated,location,target})=>[id,time,duration,start,end,startAt,endAt,basis,estimated,location?.key,target?.key]));
function interval(scope){
 try{
  if(scope.kind==='coverage')return [scope.startAt,scope.endAt];
  if(scope.kind==='stay'){
   if(!scope.start||!scope.end)return null;
   const next=new Date(Date.parse(scope.date+'T00:00:00Z')+86400000).toISOString().slice(0,10);
   return [localDateTime(scope.date,scope.start,scope.zone)/1000,(scope.end==='24:00'?localDateTime(next,'00:00',scope.zone):localDateTime(scope.date,scope.end,scope.zone))/1000];
  }
  if(!scope.time)return null;
  const start=localDateTime(scope.date,scope.time,scope.zone)/1000;
  return [start,start+(scope.duration>0?scope.duration*60:1)];
 }catch{return [];}
}
export function weatherScopeHours(forecast,scope){
 const range=interval(scope);
 if(!range)return {hours:dailyForecast(forecast,scope.date)?.hours||[],periodHours:dailyForecast(forecast,scope.date)?.periodHours||[],fullDay:true};
 if(range.length!==2||range[1]<=range[0])return {hours:[],periodHours:[],fullDay:false};
 const [start,end]=range;
 // Temperatures are hourly samples. Accumulations end at the shown timestamp.
 const coverage=scope.kind==='coverage';
 return {hours:(forecast?.hours||[]).filter(row=>(coverage||row.date===scope.date)&&row.at<end&&row.at+3600>start),periodHours:(forecast?.hours||[]).filter(row=>row.at>start&&row.at-3600<end).map(row=>{
  if(!coverage)return row;
  const coverageFraction=Math.max(0,Math.min(end,row.at)-Math.max(start,row.at-3600))/3600;
  return {...row,coverageFraction,...Object.fromEntries(['rainMm','precipMm','snow'].map(key=>[key,Number.isFinite(row[key])?row[key]*coverageFraction:row[key]]))};
 }),fullDay:false};
}
function combinePeriods(source,weighted=false){
 const grouped=new Map();for(const row of source){const rows=grouped.get(row.at)||[];rows.push(row);grouped.set(row.at,rows);}
 const values=(rows,key)=>rows.map(row=>row[key]).filter(Number.isFinite),max=(rows,key)=>values(rows,key).length?Math.max(...values(rows,key)):null;
 return [...grouped.values()].map(rows=>{
  const fraction=rows.reduce((n,row)=>n+(row.coverageFraction??1),0),result={...rows[0],rain:max(rows,'rain'),gusts:max(rows,'gusts')};
  for(const key of ['rainMm','precipMm','snow']){const valid=values(rows,key);result[key]=valid.length?weighted?valid.reduce((a,b)=>a+b,0)/Math.max(1,fraction):Math.max(...valid):null;}
  if(weighted)result.coverageFraction=Math.min(1,fraction);return result;
 }).sort((a,b)=>a.at-b.at);
}
export function weatherScopeForecast(forecast,scopes){
 const parts=scopes.map(scope=>weatherScopeHours(forecast,scope)),unique=key=>[...new Map(parts.flatMap(part=>part[key]).map(row=>[row.at,row])).values()].sort((a,b)=>a.at-b.at),hours=unique('hours'),periodHours=scopes.some(scope=>scope.kind==='coverage')?combinePeriods(parts.flatMap(part=>part.periodHours),true):unique('periodHours');
 if(!hours.length)return null;
 const values=(rows,key)=>rows.map(row=>row[key]).filter(Number.isFinite),max=(rows,key)=>values(rows,key).length?Math.max(...values(rows,key)):null,sum=(rows,key)=>values(rows,key).length?values(rows,key).reduce((a,b)=>a+b,0):null;
 const representative=hours.reduce((best,row)=>forecastConditionPriority(row)>forecastConditionPriority(best)?row:best,hours[0]);
 return {hours,periodHours,min:Math.min(...values(hours,'temp')),max:max(hours,'temp'),temp:sum(hours,'temp')/hours.length,code:representative.code,isDay:representative.isDay,rain:max(periodHours,'rain'),rainMm:rainfallSummary(periodHours).total,precipMm:sum(periodHours,'precipMm'),gusts:max(periodHours,'gusts'),snow:sum(periodHours,'snow'),fullDay:parts.some(part=>part.fullDay)};
}
export function weatherPlanGroups(rows,read){
 const groups=[];
 for(const row of rows){
  if(!row.location)continue;
  const {location}=row,stay=row.kind==='stay';
  // Shared city names never collapse distant towns or a whole district.
  let group=groups.find(group=>group.stay===stay&&group.location.zone===location.zone&&(group.location.areaId&&group.location.areaId===location.areaId||group.location.key===location.key)&&group.scopes.every(scope=>weatherDistance(scope.location,location)<20));
  if(!group){group={location,name:location.area||location.name,stay,scopes:[]};groups.push(group);}
  group.scopes.push(row);
 }
 const hasPlans=groups.some(group=>!group.stay);
 for(const group of groups){
  // Keep untimed outlooks separate from scheduled visits: never blend their
  // overnight minima into a range labelled "During your plans".
  const timed=group.scopes.filter(scope=>interval(scope)!==null),untimed=group.scopes.filter(scope=>interval(scope)===null);
  const select=scopes=>scopes.map(scope=>({scope,forecast:read(scope.location)}));
  const summarize=scopes=>{
   const available=select(scopes).find(item=>item.scope.kind==='coverage'?weatherScopeHours(item.forecast,item.scope).hours.length:dailyForecast(item.forecast,item.scope.date));if(!available)return null;
   group.forecastLocation=available.scope.location;
   const result=weatherScopeForecast(available.forecast,scopes);return result&&{...result,stale:Boolean(available.forecast.stale),partial:scopes.some(scope=>!weatherScopeHours(available.forecast,scope).hours.length)};
  };
  group.scheduled=timed.length?summarize(timed):null;
  // One representative local outlook per group, rather than extrema across POIs.
  const outlook=select(untimed).find(item=>dailyForecast(item.forecast,item.scope.date));
  group.outlook=outlook?weatherScopeForecast(outlook.forecast,[outlook.scope]):null;
  if(!group.forecastLocation&&outlook)group.forecastLocation=outlook.scope.location;
  group.row=group.scheduled||group.outlook;group.fullDay=!group.scheduled;group.inSummary=!hasPlans||!group.stay;
 }
 return groups;
}

/** Combine selected windows; full-day coverage already assigns each hour once. */
export function weatherDaySummary(groups){
 const visible=groups.filter(group=>group.inSummary),scheduled=visible.filter(group=>group.scheduled),included=scheduled.length?scheduled:visible.filter(group=>group.outlook);
 const rows=included.map(group=>scheduled.length?group.scheduled:group.outlook);
 if(!rows.length)return {row:null,fullDay:!scheduled.length,included,partial:visible.length>0};
 const priority=row=>10*({storm:6,ice:5,snow:4,heat:3,wind:2,rain:1}[weatherRisk(row,true)?.kind]||0)+forecastConditionPriority(row);
 const representative=rows.reduce((best,row)=>priority(row)>priority(best)?row:best,rows[0]);
 // Keep each location's real samples; never copy all rain/wind metrics from
 // just the location with the strongest WMO code. Deduplicate local periods.
 const unique=key=>[...new Map(included.flatMap((group,i)=>(rows[i][key]||[]).map(hour=>[`${(group.forecastLocation||group.location).key}:${hour.at}`,hour]))).values()];
 const hours=unique('hours'),values=(source,key)=>source.map(row=>row[key]).filter(Number.isFinite),max=(source,key)=>values(source,key).length?Math.max(...values(source,key)):null;
 // Overlapping visits can select the same forecast period in nearby areas.
 // Use the greatest forecast in that period once, rather than adding the same
 // elapsed hour repeatedly as if the traveller could be in both places.
 const coverageScopes=included.flatMap(group=>group.scopes.filter(scope=>scope.kind==='coverage')),hasCoverage=coverageScopes.length>0;
 const periodHours=combinePeriods(unique('periodHours'),hasCoverage);
 const rain=rainfallSummary(periodHours),snow=values(periodHours,'snow');
 const covered=hasCoverage?included.reduce((n,group)=>n+group.scopes.filter(scope=>scope.kind==='coverage'&&group.row.hours.some(hour=>hour.at<scope.endAt&&hour.at+3600>scope.startAt)).length,0):0;
 const coverage=hasCoverage?{total:coverageScopes[0].totalHours,covered,estimated:coverageScopes.filter(scope=>scope.estimated).length}:null;
 return {row:{...representative,hours,periodHours,min:Math.min(...rows.map(row=>row.min)),max:Math.max(...rows.map(row=>row.max)),rain:max(periodHours,'rain'),rainMm:rain.total,gusts:max(periodHours,'gusts'),snow:snow.length?snow.reduce((a,b)=>a+b,0):null},coverage,fullDay:hasCoverage||!scheduled.length,included,partial:visible.length>included.length||rows.some(row=>row.partial)||Boolean(coverage&&coverage.covered<coverage.total)};
}
