import {weatherCacheTtl,weatherTripVisible,forecastWindow,weatherPeriodDate,weatherLeadDays,rainfallRisk} from './weather-data.js';
import {weatherScopeForecast,weatherPlanKey} from './weather-plan.js';

// Product thresholds for forecast changes, not official warning classifications.
const steps={rain:20,wind:15,heat:3,snow:5,storm:1,ice:1};
const max=(hours,key)=>{const values=hours.map(row=>row[key]).filter(Number.isFinite);return values.length?Math.max(...values):null;};
function materialIncrease(notice,previous){
 if(!previous)return true;
 if(notice.value-previous.value>=steps[notice.kind])return true;
 return notice.kind==='rain'&&[['rainPeak',5],['rainTotal',15],['rainThreeHour',10],['rainWetRun',3]].some(([key,delta])=>Number.isFinite(previous[key])&&notice[key]-previous[key]>=delta);
}
function risks(forecast,date,now,scopes){
 const selected=scopes?weatherScopeForecast(forecast,scopes):null,absolute=scopes?.some(scope=>scope.kind==='coverage');
 if(scopes&&!selected)return [];
 // Keep the current hour, but never alert for conditions that have already passed.
 const hours=(scopes?selected.hours:forecast?.hours||[]).filter(row=>(absolute||row.date===date)&&row.at+3600>now/1000);
 const periodHours=(scopes?selected.periodHours:forecast?.hours||[]).filter(row=>(absolute||weatherPeriodDate(row,forecast.zone)===date)&&row.at>now/1000);
 if(!hours.length&&!periodHours.length)return [];
 const result=[],rain=max(periodHours,'rain'),wind=max(periodHours,'gusts'),temp=max(hours,'temp'),feels=max(hours,'feels');
 const add=(kind,value,title,detail,extra={})=>result.push({kind,value,title,detail,...extra});
 const rainfall=rainfallRisk(periodHours);
 if(rainfall)add('rain',rain??0,rainfall.label==='Rainy spell'?'Several hours of rain':'Rain may disrupt outdoor plans',rainfall.detail+(rain==null?'':` Highest hourly precipitation chance: ${Math.round(rain)}%.`),{rainDetail:rainfall.detail,rainPeak:rainfall.amount.peak,rainTotal:rainfall.amount.total,rainThreeHour:rainfall.amount.threeHour,rainWetRun:rainfall.amount.longest});
 const storm=max(hours.filter(row=>row.code>=95),'code');
 if(storm!=null)add('storm',storm,storm>95?'Thunderstorms with hail possible':'Thunderstorms possible','Check local advisories before exposed walks or outdoor activities.');
 if(hours.some(row=>[56,57,66,67].includes(row.code)))add('ice',1,'Freezing rain possible','Paths and roads may become slippery. Check local travel conditions.');
 if(wind>=60)add('wind',wind,'Strong gusts forecast',`Peak gusts of ${Math.round(wind)} km/h. Review exposed routes and water activities.`);
 if(temp>=40||feels>=42)add('heat',Math.max(temp??-Infinity,(feels??-Infinity)-2),'High heat forecast',`${temp==null?'':`Up to ${Math.round(temp)}°C`}${temp!=null&&feels!=null?' · ':''}${feels==null?'':`feels like ${Math.round(feels)}°C`}. Plan shade, water and breaks.`);
 const snow=periodHours.reduce((sum,row)=>sum+(Number.isFinite(row.snow)?row.snow:0),0);
 if(snow>=5)add('snow',snow,'Snow may affect travel',`${snow.toFixed(1)} cm across remaining forecast periods. Check road and path conditions.`);
 return result;
}
export function findWeatherNotices({owner,trip,dates,location,previous,forecast,scopes,now=Date.now()}){
 if(!owner||!trip?.id||!location?.key||!weatherTripVisible(trip,now)||!Number.isFinite(forecast?.fetchedAt)||forecast.stale||now-forecast.fetchedAt>=weatherCacheTtl(trip,now)||forecast.fetchedAt>now+60000)return [];
 const older=previous&&previous.fetchedAt<forecast.fetchedAt&&now-previous.fetchedAt<=48*3600000?previous:null;
 const result=[];
 for(const date of new Set(dates)){
  if(date<trip.start_date||date>trip.end_date||forecastWindow(date,location.zone,now)!=='available'||weatherLeadDays(date,location.zone,now)>3)continue;
  const planned=scopes?.[date],absolute=planned?.some(scope=>scope.kind==='coverage');if(scopes&&!planned?.length)continue;
  const before=risks(older,date,now,planned);
  for(const risk of risks(forecast,date,now,planned)){
   const old=before.find(item=>item.kind===risk.kind);
   const previousScope=planned?weatherScopeForecast(older,planned):null,oldHours=planned?previousScope?.hours||[]:older?.hours||[],oldPeriods=planned?previousScope?.periodHours||[]:older?.hours||[];
   const wasPresent=oldHours.some(row=>(absolute||row.date===date)&&row.at+3600>now/1000);
   const comparable=wasPresent&&(risk.kind!=='rain'||oldPeriods.some(row=>(absolute||weatherPeriodDate(row,older.zone)===date)&&row.at>now/1000&&Number.isFinite(row.rainMm)));
   const worsened=Boolean(comparable&&materialIncrease(risk,old));
   const oldRain=comparable&&risk.kind==='rain'?max(oldPeriods.filter(row=>(absolute||weatherPeriodDate(row,older.zone)===date)&&row.at>now/1000),'rain'):null;
   const detail=worsened&&oldRain!=null&&risk.value>oldRain?`Peak hourly precipitation chance rose from ${Math.round(oldRain)}% to ${Math.round(risk.value)}%. ${risk.rainDetail}`:risk.detail;
   const fullDay=planned&&weatherScopeForecast(forecast,planned)?.fullDay;
   result.push({...risk,detail:detail+(absolute&&planned.some(scope=>scope.estimated)?' Includes estimated stay or travel areas.':fullDay?' Full-day area outlook; some visit times are unknown.':''),worsened,owner,tripId:trip.id,date,location,planKey:planned?weatherPlanKey(planned):null,fetchedAt:forecast.fetchedAt,key:JSON.stringify([owner,trip.id,date,location.key,risk.kind]),ackKey:JSON.stringify([owner,trip.id,date,risk.kind])});
  }
 }
 return result;
}

/** Per account and trip, stored on this device only. No server jobs or new requests. */
export function createWeatherNoticeLedger({storage=globalThis.localStorage,now=()=>Date.now()}={}){
 const key='elsewhere:weather-notices:v1';let entries={};
 try{const parsed=JSON.parse(storage?.getItem(key)||'{}');if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))entries=parsed;}catch{}
 const select=notices=>notices.filter(notice=>{
  // Nearby stops in later batches must not trigger the same day's alert again.
  const previous=entries[notice.ackKey||notice.key];
  return !previous||!Number.isFinite(previous.value)||(notice.kind==='rain'&&previous.rainPeak==null)||materialIncrease(notice,previous);
 });
 const acknowledge=notices=>{
  for(const notice of notices){const id=notice.ackKey||notice.key,previous=entries[id];entries[id]={value:Math.max(previous?.value??-Infinity,notice.value),at:now(),date:notice.date};if(notice.kind==='rain')for(const key of ['rainPeak','rainTotal','rainThreeHour','rainWetRun'])entries[id][key]=Math.max(previous?.[key]??0,notice[key]??0);}
  entries=Object.fromEntries(Object.entries(entries).filter(([,entry])=>Number.isFinite(entry.at)&&now()-entry.at<32*86400000).sort((a,b)=>b[1].at-a[1].at).slice(0,400));
  try{storage?.setItem(key,JSON.stringify(entries));}catch{}
 };
 return {select,acknowledge};
}

/** Flush only when the caller's existing modal stack and route are safe. */
export function createWeatherNoticeQueue({ledger,current,blocked,present,eligible=()=>true,schedule=callback=>setTimeout(callback,600)}){
 const pending=new Map();let queued=false,showing=false;
 const offer=(notices,update)=>{
  // A calmer refresh supersedes an unshown warning too.
  if(update)for(const [key,notice]of pending)if(notice.owner===update.owner&&notice.tripId===update.tripId&&notice.location.key===update.locationKey&&update.dates.includes(notice.date)&&notice.fetchedAt<=update.fetchedAt)pending.delete(key);
  for(const notice of ledger.select(notices)){
  const before=pending.get(notice.key);if(!before||before.fetchedAt<=notice.fetchedAt)pending.set(notice.key,notice);
 }wake();};
 const wake=()=>{if(queued||!pending.size)return;queued=true;schedule(()=>{queued=false;void flush();});};
 const flush=async()=>{
  if(showing)return;
  const scope=current();
  for(const [key,notice]of pending)if(!scope||notice.owner!==scope.owner||notice.tripId!==scope.tripId||!eligible(notice))pending.delete(key);
  if(!pending.size||blocked())return;
  const notices=ledger.select([...pending.values()]);
  if(!notices.length){pending.clear();return;}
  showing=true;
  try{
   if(await present(notices)!==false){ledger.acknowledge(notices);for(const notice of notices)if(pending.get(notice.key)?.fetchedAt<=notice.fetchedAt)pending.delete(notice.key);}
  }catch{}finally{showing=false;}
 };
 return {offer,wake,flush};
}
