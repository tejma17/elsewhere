import {forecastCondition,forecastHour,rainfallRisk,weatherClock,weatherRisk} from './weather-data.js';
import {weatherScopeHours} from './weather-plan.js';

export function placeWeatherHours(forecast,date,visit){
 const hours=forecast?.hours||[];
 return hours.filter(hour=>visit?Math.abs(hour.at-visit.at)<=3*3600:hour.date===date)
  .map(hour=>forecastHour(forecast,hour));
}

// A coverage slot belongs to one planned or estimated area. Keep that area's
// temperature and precipitation together, even when its clock is different.
export function dayWeatherHours(groups,read,zone){
 const slots=new Map();
 for(const group of groups){
  const forecast=read(group.forecastLocation||group.location);
  if(!forecast)continue;
  const coverage=group.scopes.filter(scope=>scope.kind==='coverage');
  if(!coverage.length){
   const forecastRow=group.scheduled||group.outlook;
   const ends=new Set(forecastRow?.periodHours?.map(hour=>hour.at));
   for(const sample of forecastRow?.hours||[]){
    if(!ends.has(sample.at+3600))continue;
    const hour=forecastHour(forecast,sample);
    slots.set(hour.at,{...hour,...weatherClock(hour.at,zone)});
   }
  }
  for(const scope of coverage){
   const {hours,periodHours}=weatherScopeHours(forecast,scope);
   if(!hours.length&&!periodHours.length)continue;
   const start=scope.startAt,sample=hours.find(hour=>hour.at<=start)||hours[0];
   const metric=(key,combine)=>{
    const values=periodHours.map(hour=>hour[key]).filter(Number.isFinite);
    return values.length?combine(values):null;
   };
   slots.set(start,{...sample,at:start,endAt:scope.endAt,...weatherClock(start,zone),
    rain:metric('rain',values=>Math.max(...values)),rainMm:metric('rainMm',values=>values.reduce((a,b)=>a+b)),
    gusts:metric('gusts',values=>Math.max(...values)),snow:metric('snow',values=>values.reduce((a,b)=>a+b))});
  }
 }
 return [...slots.values()].sort((a,b)=>a.at-b.at);
}

function hourImpact(hour){
 const risk=weatherRisk(hour),condition=forecastCondition(hour);
 if(risk?.kind==='snow'){
  const severe=[75,86].includes(hour.code),label=severe?'Heavy snow':[71,77,85].includes(hour.code)?'Light snow':hour.code===73?'Moderate snow':'Snow';
  return {kind:'snow',label,severe};
 }
 if(risk&&risk.kind!=='rain')return {kind:risk.kind,label:risk.label,severe:true};
 if(risk||['rain','rain-possible'].includes(condition.icon)){
  const heavy=Boolean(risk)||[65,82].includes(hour.code),light=condition.label==='Light rain possible'||(hour.rainMm!=null&&hour.rainMm<1);
  const label=heavy?'Heavy rain':light?'Light rain':'Rain';
  return {kind:'rain',label,severe:heavy,possible:hour.rain==null||hour.rain<40};
 }
 return null;
}

export function weatherImpactWindows(hours){
 const windows=[];
 for(const hour of hours){
  const impact=hourImpact(hour);
  if(!impact)continue;
  const end=hour.endAt??hour.at+3600,prev=windows.at(-1);
  if(prev?.end===hour.at&&prev.kind===impact.kind&&prev.label===impact.label){
   prev.end=end;prev.hours.push(hour);prev.possible||=impact.possible;
  }else windows.push({...impact,start:hour.at,end,hours:[hour]});
 }
 return windows.map(window=>{
  const sustained=window.kind==='rain'&&!window.severe&&rainfallRisk(window.hours);
  return {...window,severe:window.severe||Boolean(sustained),label:(sustained?'Sustained rain':window.label)+(window.possible?' possible':'')};
 });
}
