// A complete local day, using saved plans first and explicit area estimates
// for gaps. No route interpolation, new POI search or saved-record mutation.
import {localDateTime} from '../public/js/domain.js';
import {weatherClock,weatherLocation,weatherZone} from './weather-data.js';
import {weatherTarget,weatherDistance} from './weather-location.js';
const validDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(value||'');
const clock=value=>/^([01]\d|2[0-3]):[0-5]\d/.test(value||'')?value.slice(0,5):'';
const tomorrow=date=>new Date(Date.parse(date+'T00:00:00Z')+86400000).toISOString().slice(0,10);
const instant=(date,time,zone)=>{try{return validDate(date)&&clock(time)?localDateTime(date,clock(time),zone)/1000:null;}catch{return null;}};
const overlap=(row,start,end)=>row.start<end&&row.end>start;
export function weatherCoveragePlan(snapshot,date){
 const trip=snapshot?.trip;if(!trip||!validDate(date)||date<trip.start_date||date>trip.end_date)return null;
 const zoneFor=day=>weatherZone(snapshot.days?.find(row=>row.date===day)?.timezone||trip.timezone),zone=zoneFor(date);
 const start=instant(date,'00:00',zone),end=instant(tomorrow(date),'00:00',zone);if(start==null||end==null||end<=start)return null;
 const places=new Map((snapshot.places||[]).filter(row=>!row.deleted).map(row=>[row.id,row])),entries=(snapshot.entries||[]).filter(row=>!row.deleted&&places.has(row.place_id)&&validDate(row.date));
 const refs=new Map(entries.map(entry=>[entry.id,{place:places.get(entry.place_id),entry,zone:weatherZone(entry.departure_timezone||zoneFor(entry.date))}])),events=[],visits=[],stays=[],journeys=[];
 const addEvent=(ref,at,kind='visit')=>{if(ref&&at!=null)events.push({ref,at,kind});};
 for(const ref of refs.values()){
  const {entry,place}=ref,at=instant(entry.date,entry.time,ref.zone);
  if(place.category==='stays'){
   const from=at??instant(entry.date,'00:00',ref.zone),checkout=validDate(entry.arrival_date)?entry.arrival_date:entry.date;
   const to=instant(checkout,entry.arrival_time,weatherZone(entry.arrival_timezone||zoneFor(checkout)))??instant(tomorrow(checkout),'00:00',ref.zone);
   if(from!=null&&to>from){stays.push({ref,start:from,end:to,estimated:!clock(entry.time)||!clock(entry.arrival_time)});addEvent(ref,at,'stay');}
   continue;
  }
  if(at!=null){
   addEvent(ref,at,place.category==='transport'?'departure':'visit');
   visits.push({ref,start:at,end:at+Math.min(Number(entry.duration)>0?Number(entry.duration)*60:3600,86400),kind:'visit'});
  }
  // Legacy single-place tickets can supply an origin-area estimate, never an
  // invented arrival pin. Linked transport below provides both endpoints.
  if(place.category==='transport'&&at!=null){
   const arrival=instant(entry.arrival_date||entry.date,entry.arrival_time,weatherZone(entry.arrival_timezone||ref.zone));
   if(arrival>at)journeys.push({start:at,end:arrival,from:ref,to:null});
  }
 }
 for(const leg of (snapshot.transports||[]).filter(row=>!row.deleted)){
  const from=refs.get(leg.from_entry_id),to=refs.get(leg.to_entry_id),departure=instant(leg.departure_date,leg.departure_time,weatherZone(leg.departure_timezone||zoneFor(leg.departure_date))),arrival=instant(leg.arrival_date||leg.departure_date,leg.arrival_time,weatherZone(leg.arrival_timezone||zoneFor(leg.arrival_date||leg.departure_date)));
  addEvent(from,departure,'departure');addEvent(to,arrival,'arrival');
  for(const [ref,at]of [[from,departure],[to,arrival]])if(ref&&at!=null)visits.push({ref,start:at,end:at+3600,kind:'endpoint'});
  if(departure!=null&&arrival>departure&&(from||to))journeys.push({start:departure,end:arrival,from,to});
 }
 events.sort((a,b)=>a.at-b.at);
 const relevantEvents=[events.filter(row=>row.at<start).at(-1),...events.filter(row=>row.at>=start&&row.at<end),events.find(row=>row.at>=end)].filter(Boolean);
 const relevantStays=[...new Set([...stays.filter(row=>overlap(row,start,end)),stays.filter(row=>row.end<=start).sort((a,b)=>b.end-a.end)[0],stays.filter(row=>row.start>=end).sort((a,b)=>a.start-b.start)[0]].filter(Boolean))];
 const points=[],pointIds=new Map();
 const point=ref=>{
  if(!ref)return null;const key=`${ref.place.id||ref.place.title}:${ref.zone}`;if(pointIds.has(key))return pointIds.get(key);
  const id=String(points.length),target=weatherTarget(ref.place,{...ref.entry,date},snapshot,ref.zone);
  points.push({id,target,location:weatherLocation(ref.place,ref.zone)});pointIds.set(key,id);return id;
 };
 const visitRows=visits.filter(row=>overlap(row,start,end)).map(({ref,...row})=>({...row,point:point(ref)}));
 const stayRows=relevantStays.map(({ref,...row})=>({...row,point:point(ref)}));
 const eventRows=relevantEvents.map(({ref,...row})=>({...row,point:point(ref)}));
 const journeyRows=journeys.filter(row=>overlap(row,start,end)).map(({from,to,...row})=>({...row,from:point(from),to:point(to)}));
 const fallback=entries.filter(entry=>entry.date===date&&places.get(entry.place_id).category!=='stays'&&!clock(entry.time)).map(entry=>point(refs.get(entry.id)));
 const day=snapshot.days?.find(row=>row.date===date),cities=String(trip.destinations||'').split(/[,;·|\n]/).map(value=>value.trim()).filter(value=>value.length>2),mentioned=cities.filter(city=>String(day?.notes||'').toLowerCase().includes(city.toLowerCase()));
 const area=day?.city||day?.district||day?.taluka||day?.area||(mentioned.length===1?mentioned[0]:cities[0]);
 if(area)fallback.push(point({place:{title:String(area)},entry:{date},zone}));
 return {version:1,date,zone,start,end,points,visits:visitRows,stays:stayRows,events:eventRows,journeys:journeyRows,fallback:[...new Set(fallback)]};
}
export const weatherCoverageTargets=plan=>plan?.points.map(row=>row.target)||[];
export function resolveWeatherCoverage(plan,locator){
 if(!plan)return [];
 const points=new Map(plan.points.map(row=>[row.id,locator.read(row.target)||row.location])),known=id=>id!=null&&points.get(id),rows=[],totalHours=Math.ceil((plan.end-plan.start)/3600);
 for(let start=plan.start;start<plan.end;start+=3600){
  const end=Math.min(plan.end,start+3600),middle=(start+end)/2,past=plan.events.filter(row=>row.at<=middle&&known(row.point)),anchor=past.at(-1)||plan.events.find(row=>known(row.point)),move=past.filter(row=>['arrival','departure'].includes(row.kind)).at(-1);
  const activeVisit=plan.visits.filter(row=>overlap(row,start,end)&&known(row.point)).sort((a,b)=>b.start-a.start)[0];
  let selected=activeVisit&&{point:activeVisit.point,basis:'visit',estimated:false};
  if(!selected){
   const journey=plan.journeys.filter(row=>overlap(row,start,end)&&(known(row.from)||known(row.to))).sort((a,b)=>b.start-a.start)[0];
   if(journey){const preferred=middle<(journey.start+journey.end)/2?journey.from:journey.to;selected={point:known(preferred)?preferred:known(journey.from)?journey.from:journey.to,basis:'journey-area',estimated:true};}
  }
  if(!selected){
   const stay=plan.stays.filter(row=>overlap(row,start,end)&&known(row.point)&&(!move||move.at<=row.start||weatherDistance(known(move.point),known(row.point))<=40)).sort((a,b)=>b.start-a.start)[0];
   if(stay)selected={point:stay.point,basis:'stay',estimated:stay.estimated};
  }
  if(!selected){
   const nearby=plan.stays.filter(row=>known(row.point)&&(!anchor||weatherDistance(known(anchor.point),known(row.point))<=40)).sort((a,b)=>Math.min(Math.abs(middle-a.start),Math.abs(middle-a.end))-Math.min(Math.abs(middle-b.start),Math.abs(middle-b.end)))[0];
   if(nearby)selected={point:nearby.point,basis:'stay-area',estimated:true};
  }
  if(!selected&&anchor)selected={point:anchor.point,basis:'day-area',estimated:true};
  if(!selected){const point=plan.fallback.find(id=>known(id));if(point!=null)selected={point,basis:'day-area',estimated:true};}
  const location=selected&&known(selected.point),clock=weatherClock(start,plan.zone);
  rows.push({id:`coverage:${plan.date}:${start}`,kind:'coverage',date:plan.date,zone:plan.zone,time:clock.time,startAt:start,endAt:end,totalHours,basis:selected?.basis||'unavailable',estimated:Boolean(selected?.estimated||location?.approximate),target:plan.points.find(row=>row.id===selected?.point)?.target,location:location?selected.estimated?{...location,approximate:true,method:selected.basis}:location:null});
 }
 return rows;
}
