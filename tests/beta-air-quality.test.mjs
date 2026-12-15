import test from 'node:test';
import assert from 'node:assert/strict';
import {airQualityAvailable,airQualityCategory,normaliseAirQuality,airQualityForHours,combineAirQuality,createAirQualityClient} from '../beta/air-quality.js';
import {weatherLocation,WEATHER_TTL,WEATHER_PLANNING_TTL} from '../beta/weather-data.js';
const now=Date.parse('2026-11-22T00:00:00Z'),location=weatherLocation({lat:31.62,lng:74.88,title:'Private place'},'Asia/Kolkata');
const raw=(start='2026-11-21T18:30:00Z',count=120)=>({hourly:{time:Array.from({length:count},(_,i)=>Date.parse(start)/1000+i*3600),us_aqi:Array.from({length:count},(_,i)=>40+i%24),pm2_5:Array(count).fill(22),pm10:Array(count).fill(30)}});
const storage=()=>{const data=new Map();return {get length(){return data.size;},key:i=>[...data.keys()][i],getItem:key=>data.get(key),setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)};};
test('AQI horizon is five local days; past or more distant requests never fetch',async()=>{
 assert.equal(airQualityAvailable('2026-11-21',location.zone,now),false);assert.equal(airQualityAvailable('2026-11-26',location.zone,now),true);assert.equal(airQualityAvailable('2026-11-27',location.zone,now),false);
 const client=createAirQualityClient({now:()=>now,fetcher:()=>assert.fail('outside horizon'),storage:storage()});
 assert.equal(await client.load(location,{date:'2026-12-01'}),null);assert.equal(await client.load(location,{date:'2026-11-21'}),null);
});
test('AQI uses provider US categories at each boundary, not Indian AQI labels',()=>{
 for(const [n,label] of [[0,'Good'],[50,'Good'],[51,'Moderate'],[100,'Moderate'],[101,'Unhealthy for sensitive groups'],[150,'Unhealthy for sensitive groups'],[151,'Unhealthy'],[200,'Unhealthy'],[201,'Very unhealthy'],[300,'Very unhealthy'],[301,'Hazardous']])assert.equal(airQualityCategory(n).label,label);
 assert.equal(airQualityCategory(null),null);assert.equal(airQualityCategory(-1),null);
});
test('null/negative AQI is not good air; only scheduled instants contribute to the peak',()=>{
 const data=raw();data.hourly.us_aqi[1]=450;data.hourly.us_aqi[12]=75;data.hourly.us_aqi[19]=85;
 const forecast=normaliseAirQuality(data,location.zone,now),hours=[forecast.hours[12],forecast.hours[19]];
 const day=airQualityForHours(forecast,'2026-11-22',hours);assert.equal(day.aqi,85);assert.equal(day.count,2);assert.equal(day.partial,false);
 assert.equal(airQualityForHours(forecast,'2026-11-23',hours),null);
 data.hourly.us_aqi[12]=null;data.hourly.us_aqi[19]=-1;
 assert.equal(airQualityForHours(normaliseAirQuality(data,location.zone,now),'2026-11-22',hours),null);
 data.hourly.us_aqi[19]=90;assert.equal(airQualityForHours(normaliseAirQuality(data,location.zone,now),'2026-11-22',hours).partial,true);
});
test('repeated DST hours remain distinct and missing areas never become zero in a combined summary',()=>{
 const forecast=normaliseAirQuality(raw('2026-11-01T04:00:00Z',25),'America/New_York',now),repeated=forecast.hours.filter(row=>row.time==='01:00');
 assert.equal(repeated.length,2);assert.notEqual(airQualityForHours(forecast,'2026-11-01',[repeated[0]]).aqi,airQualityForHours(forecast,'2026-11-01',[repeated[1]]).aqi);
 const joined=combineAirQuality([{aqi:80,pm25:20,pm10:30,count:1,fetchedAt:now},null,{aqi:120,pm25:15,pm10:40,count:2,fetchedAt:now}]);
 assert.equal(joined.aqi,120);assert.equal(joined.partial,true);assert.equal(joined.pm25,20);assert.equal(combineAirQuality([null]),null);
});
test('AQI batches/deduplicates locations and reuses a 24-hour cache across clients and time edits',async()=>{
 let calls=0,url,requestOptions;const saved=storage(),fetcher=async(input,options)=>{calls++;url=new URL(input);requestOptions=options;const count=url.searchParams.get('latitude').split(',').length;return {ok:true,json:async()=>count===1?raw():Array.from({length:count},()=>raw())};};
 const client=createAirQualityClient({fetcher,storage:saved,now:()=>now}),options={date:'2026-11-22'};
 const request=client.load(location,options);assert.equal(client.load(location,options),request);
 await Promise.all([request,client.load({...location,key:'other',lat:28.65,lng:77.23},options)]);assert.equal(calls,1);
 assert.equal(url.origin,'https://air-quality-api.open-meteo.com');assert.equal(url.searchParams.get('hourly'),'us_aqi,pm2_5,pm10');assert.equal(url.searchParams.get('forecast_days'),'5');assert.equal(url.searchParams.has('name'),false);assert.equal(url.searchParams.has('trip'),false);assert.equal(requestOptions.credentials,'omit');
 const reopened=createAirQualityClient({fetcher,storage:saved,now:()=>now+WEATHER_PLANNING_TTL-1});await reopened.load(location,options);assert.equal(calls,1);
 const cached=reopened.read(location,options);assert.equal(airQualityForHours(cached,'2026-11-22',[cached.hours[12]]).aqi,52);assert.equal(airQualityForHours(cached,'2026-11-22',[cached.hours[19]]).aqi,59);assert.equal(calls,1);
});
test('active trips use hourly freshness while planning stays daily, including local midnight',async()=>{
 let time=now,calls=0;const saved=storage(),client=createAirQualityClient({storage:saved,now:()=>time,fetcher:async()=>{calls++;return {ok:true,json:async()=>raw()};}}),active={trip:{start_date:'2026-11-22',end_date:'2026-11-25',timezone:location.zone},date:'2026-11-23'},planning={trip:{start_date:'2026-11-25',end_date:'2026-11-27',timezone:location.zone},date:'2026-11-23'};
 await client.load(location,planning);time+=WEATHER_TTL;assert.equal(client.read(location,active).stale,true);assert.equal(client.read(location,planning).stale,false);
 await client.load(location,active);assert.equal(calls,2);time=now+WEATHER_PLANNING_TTL;
 assert.equal(client.read(location,planning).stale,false,'a newer hourly refresh is reusable the next local date');
});
test('offline stale readings survive and failed requests back off without retry loops',async()=>{
 let time=now,calls=0;const saved=storage(),options={date:'2026-11-23',trip:{start_date:'2026-11-22',end_date:'2026-11-25',timezone:location.zone}},client=createAirQualityClient({storage:saved,now:()=>time,fetcher:async()=>({ok:true,json:async()=>raw()})});
 await client.load(location,options);time+=WEATHER_TTL+1;
 const offline=createAirQualityClient({storage:saved,now:()=>time,online:()=>false,fetcher:()=>assert.fail()});assert.equal((await offline.load(location,options)).stale,true);
 const failed=createAirQualityClient({storage:storage(),now:()=>time,fetcher:async()=>{calls++;return {ok:false};}});await assert.rejects(failed.load(location,options));await assert.rejects(failed.load(location,options));assert.equal(calls,1);
 time+=5*60000+1;await assert.rejects(failed.load(location,options));assert.equal(calls,2);
});
test('invalid or incomplete multi-location responses do not become valid cached AQI',async()=>{
 assert.throws(()=>normaliseAirQuality({},location.zone));
 const client=createAirQualityClient({storage:storage(),now:()=>now,fetcher:async()=>({ok:true,json:async()=>[]})});await assert.rejects(client.load(location,{date:'2026-11-22'}));assert.equal(client.read(location),null);
});
