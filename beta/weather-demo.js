// Temporary owner-beta presentation only. Never enters forecasts, storage or exports.
export const WEATHER_DEMO_TRIP='67255c39-fa25-4d7f-b8fc-ee9a2a10b84b';
export const WEATHER_DEMO_DATE='2026-12-01';
export function tripWeatherDemo(trip){
 if(trip?.id!==WEATHER_DEMO_TRIP||trip.archived||trip.start_date>WEATHER_DEMO_DATE||trip.end_date<WEATHER_DEMO_DATE||!trip.start_date||!trip.end_date)return null;
 return {demo:true,kind:'rain',date:WEATHER_DEMO_DATE,title:'Rain may affect Tuesday’s plans',detail:'Example: rain chance rises from 35% to 85%, with 32 mm forecast and a peak of 9 mm/h.',value:85,rainPeak:9,rainTotal:32,rainThreeHour:18,rainWetRun:6,location:{name:'Sample weather for this trip'},tripId:trip.id};
}

/** One presentation per trip entry, with no persistent acknowledgement or polling. */
export function createWeatherDemoController({current,blocked,present,schedule=work=>setTimeout(work,600)}){
 let entry=null,shown=false,queued=false,presenting=false;
 const sync=()=>{
  const scope=current(),demo=scope?.owner&&tripWeatherDemo(scope.trip),key=demo?`${scope.owner}:${scope.trip.id}`:null;
  if(entry!==key){entry=key;shown=false;}
  if(entry&&!shown&&!queued){queued=true;schedule(()=>{queued=false;void flush();});}
 };
 const flush=async()=>{
  const scope=current(),demo=scope?.owner&&tripWeatherDemo(scope.trip),key=demo?`${scope.owner}:${scope.trip.id}`:null;
  if(key!==entry){entry=key;shown=false;}
  if(!demo||shown||presenting||blocked())return;
  presenting=true;
  try{if(await present(demo)!==false&&entry===key)shown=true;}catch{}finally{presenting=false;}
 };
 return {sync,flush};
}
