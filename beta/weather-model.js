import {scheduleWeatherWork} from './weather-work.js';

const FORECAST_API = 'https://api.open-meteo.com';
const PREVIOUS_RUNS = 'https://previous-runs-api.open-meteo.com/v1/forecast';
const IEM = 'https://mesonet.agron.iastate.edu';
const BASELINE = 'best_match';
const MODELS = [BASELINE, 'gfs_seamless', 'icon_seamless'];
const LEADS = [1, 3].map(day => `temperature_2m_previous_day${day}`);
const DAY = 86_400_000;
const RUGGED_RELIEF = 300;
const DEFAULT_CHOICE = {model:BASELINE, evidence:'default'};

const radians = degrees => degrees * Math.PI / 180;
const wrapLongitude = degrees => ((degrees + 180) % 360 + 360) % 360 - 180;
const utcDate = time => new Date(time).toISOString().slice(0,10);
const pointParams = points => ({
 latitude:points.map(point=>point.lat.toFixed(3)).join(','),
 longitude:points.map(point=>point.lng.toFixed(3)).join(','),
});

function distanceKm(a,b) {
 const x=Math.sin(radians(b.lat-a.lat)/2),y=Math.sin(radians(b.lng-a.lng)/2);
 const h=x*x+Math.cos(radians(a.lat))*Math.cos(radians(b.lat))*y*y;
 return 12_742*Math.asin(Math.min(1,Math.sqrt(h)));
}

function terrainPoints({lat,lng}) {
 // Sample roughly 4 km east, west, north and south of the forecast point.
 const offset=.036, longitudeOffset=offset/Math.max(.05,Math.cos(radians(lat)));
 return [{lat,lng},{lat:Math.min(90,lat+offset),lng},{lat:Math.max(-90,lat-offset),lng},
  {lat,lng:wrapLongitude(lng+longitudeOffset)},{lat,lng:wrapLongitude(lng-longitudeOffset)}];
}

function parseStations(csv) {
 if(!csv.startsWith('stid,station_name,lat,lon,elev,begints,endts,iem_network'))return [];
 return csv.split(/\r?\n/).slice(1).flatMap(line=>{
  const columns=line.split(','),id=columns[0];
  // Station names can contain commas. The six metadata columns follow the name.
  const [latText,lngText,elevationText,,end,network]=columns.slice(-6);
  if(!/^[A-Z0-9]{3,5}$/.test(id)||columns.length<8||end||!latText||!lngText||!elevationText||!/^[A-Z0-9_]+$/.test(network))return [];
  const lat=Number(latText),lng=Number(lngText),elevation=Number(elevationText);
  return Math.abs(lat)<=90&&Math.abs(lng)<=180&&elevation>=-450&&elevation<=8900?[{id,network,lat,lng,elevation}]:[];
 });
}

function nearbyStation(point,stations) {
 const rugged=point.relief>=RUGGED_RELIEF;
 let best=null,bestCost=Infinity;
 for(const station of stations){
  const heightGap=Math.abs(station.elevation-point.elevation);
  if(heightGap>(rugged?100:150))continue;
  const radius=rugged?8:25;
  if(Math.abs(station.lat-point.lat)>radius/110)continue;
  const distance=distanceKm(point,station);
  const cost=distance+heightGap/25;
  if(distance<=radius&&cost<bestCost){best=station;bestCost=cost;}
 }
 return best;
}

function stationTemperatures(csv,id) {
 if(!csv.startsWith('station,valid,tmpf'))return [];
 const reports=new Map();
 for(const line of csv.split(/\r?\n/).slice(1)){
  const [name,valid,value]=line.split(',');
  if(name!==id||!value?.trim()||!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(valid))continue;
  const at=Date.parse(`${valid.replace(' ','T')}:00Z`)/1000,temperature=(Number(value)-32)*5/9;
  if(!Number.isFinite(at)||!Number.isFinite(temperature)||temperature< -95||temperature>65)continue;
  // Keep one report per hour, even when a station also reports specials.
  const hour=Math.round(at/3600)*3600,offset=Math.abs(at-hour);
  if(!reports.has(hour)||offset<reports.get(hour).offset)reports.set(hour,{at,temperature,offset});
 }
 return [...reports.values()];
}

function compareStation(archive,reports) {
 const hourly=archive?.hourly;
 if(!Array.isArray(hourly?.time)||reports.length<96)return null;
 const indices=new Map(hourly.time.map((at,i)=>[at,i]));
 const matches=reports.map(({at,temperature})=>{
  const from=Math.floor(at/3600)*3600,part=(at-from)/3600;
  const low=indices.get(from),high=indices.get(from+3600);
  const errors=Object.fromEntries(MODELS.map(model=>{
   const values=LEADS.map(field=>{
    const series=hourly[`${field}_${model}`],first=series?.[low],second=series?.[high];
    if(!Number.isFinite(first)||part&&!Number.isFinite(second))return null;
    return Math.abs((part?first+(second-first)*part:first)-temperature);
   });
   return [model,values.every(Number.isFinite)?(values[0]+values[1])/2:null];
  }));
  return {day:utcDate(at*1000),errors};
 });
 const models=MODELS.filter(model=>matches.filter(row=>Number.isFinite(row.errors[model])).length>=.8*reports.length);
 if(!models.includes(BASELINE)||models.length<2)return null;
 const shared=matches.filter(row=>models.every(model=>Number.isFinite(row.errors[model])));
 if(shared.length<96||new Set(shared.map(row=>row.day)).size<7)return null;
 const scores=models.map(model=>({model,error:shared.reduce((total,row)=>total+row.errors[model],0)/shared.length}));
 const best=scores.reduce((a,b)=>a.error<=b.error?a:b),baseline=scores.find(score=>score.model===BASELINE);
 // Small differences in a recent sample do not justify switching the default.
 return {model:baseline.error-best.error>=Math.max(.4,baseline.error*.1)?best.model:BASELINE,evidence:'stations'};
}

function gridFit(point,grid) {
 if(!Number.isFinite(grid?.elevation)||!Number.isFinite(grid.latitude)||!Number.isFinite(grid.longitude))return Infinity;
 const distance=distanceKm(point,{lat:grid.latitude,lng:grid.longitude});
 // 200 m of elevation mismatch and 10 km of displacement count equally.
 return Math.abs(point.elevation-grid.elevation)/200+distance/10;
}

export function createWeatherModelSelector(fetcher,now) {
 let stationCatalog, catalogRetryAt=0;
 const stationComparisons=new Map();
 const request=async(base,params,format='json',signal=AbortSignal.timeout(4500))=>{
  const url=new URL(base);
  for(const [key,value] of Object.entries(params))url.searchParams.set(key,value);
  const response=await fetcher(url.href,{credentials:'omit',referrerPolicy:'no-referrer',signal});
  if(!response.ok)throw Error('Weather model data unavailable');
  return response[format]();
 };
 const stations=()=>{
  if(!stationCatalog&&now()>=catalogRetryAt){
   stationCatalog=request(`${IEM}/sites/networks.php`,{format:'csv',nohtml:'',special:'allasos'},'text').then(csv=>scheduleWeatherWork(()=>parseStations(csv))).catch(()=>{
    stationCatalog=null;
    catalogRetryAt=now()+300_000;
    return [];
   });
  }
  return stationCatalog??[];
 };

 const stationComparison=(station,signal)=>{
  const end=utcDate(now()),start=utcDate(now()-14*DAY),key=`${station.network}:${station.id}:${end}`;
  if(!stationComparisons.has(key)){
   const [year1,month1,day1]=start.split('-'),[year2,month2,day2]=end.split('-');
   const pending=Promise.all([
    request(`${IEM}/cgi-bin/request/asos.py`,{station:station.id,network:station.network,data:'tmpf',year1,month1,day1,year2,month2,day2,tz:'Etc/UTC',format:'onlycomma',missing:'M',report_type:'3'},'text',signal),
    request(PREVIOUS_RUNS,{...pointParams([station]),elevation:station.elevation,start_date:start,end_date:utcDate(now()-DAY),timezone:'UTC',timeformat:'unixtime',models:MODELS.join(','),hourly:LEADS.join(',')},'json',signal),
   ]).then(([csv,archive])=>scheduleWeatherWork(()=>compareStation(archive,stationTemperatures(csv,station.id)))).catch(()=>null);
   stationComparisons.set(key,pending);
   if(stationComparisons.size>32)stationComparisons.delete(stationComparisons.keys().next().value);
  }
  return stationComparisons.get(key);
 };

 const nativeGrids=async(points,model,signal)=>{
  const data=await request(`${FORECAST_API}/v1/forecast`,{...pointParams(points),elevation:points.map(()=> 'nan').join(','),cell_selection:'nearest',models:model,hourly:'temperature_2m',forecast_hours:'1'},'json',signal);
  const rows=Array.isArray(data)?data:[data];
  return rows.length===points.length?rows:[];
 };

 return async (entries,signal)=>{
  const choices=new Map();
  const [terrain,stationList]=await Promise.all([
   request(`${FORECAST_API}/v1/elevation`,pointParams(entries.flatMap(({location})=>terrainPoints(location))),'json',signal).catch(()=>null),
   stations(),
  ]);
  if(signal?.aborted||!Array.isArray(terrain?.elevation)||terrain.elevation.length!==entries.length*5)return choices;
  const points=entries.flatMap(({location,forecast},i)=>{
   const heights=terrain.elevation.slice(i*5,i*5+5);
   if(!heights.every(Number.isFinite))return [];
   return [{...location,forecast,elevation:heights[0],relief:Math.max(...heights)-Math.min(...heights)}];
  });
  await Promise.all(points.map(async point=>{
   const station=nearbyStation(point,stationList);
   const comparison=station?await stationComparison(station,signal):null;
   if(comparison)choices.set(point.key,comparison);
  }));

  if(signal?.aborted)return choices;
  const rugged=points.filter(point=>point.relief>=RUGGED_RELIEF&&!choices.has(point.key));
  if(rugged.length){
   // Probe the default at its served grid centre, and alternatives at the same
   // nearest cell that would be used for the temperature request.
   const centres=rugged.map(({forecast})=>({lat:forecast.latitude,lng:forecast.longitude}));
   const grids=await Promise.all(MODELS.map(model=>nativeGrids(model===BASELINE?centres:rugged,model,signal).catch(()=>[])));
   if(signal?.aborted)return choices;
   rugged.forEach((point,i)=>{
    const baseline=gridFit(point,grids[0][i]);
    if(!Number.isFinite(baseline))return;
    let choice=DEFAULT_CHOICE,score=baseline-.75;
    for(let m=1;m<MODELS.length;m++){
     const grid=grids[m][i];
     if(!grid?.elevation)continue; // A sea-level cell is a poor terrain match here.
     const candidate=gridFit(point,grid);
     if(candidate<score){score=candidate;choice={model:MODELS[m],evidence:'terrain',cellSelection:'nearest'};}
    }
    choices.set(point.key,choice);
   });
  }
  for(const point of points)if(!choices.has(point.key))choices.set(point.key,DEFAULT_CHOICE);
  return choices;
 };
}
