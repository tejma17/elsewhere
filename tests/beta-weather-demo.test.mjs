import test from 'node:test';
import assert from 'node:assert/strict';
import {WEATHER_DEMO_TRIP,WEATHER_DEMO_DATE,tripWeatherDemo,createWeatherDemoController} from '../beta/weather-demo.js';
import {weatherNoticeHtml} from '../beta/itinerary-weather.js';

const trip={id:WEATHER_DEMO_TRIP,name:'Amritsar Dalhousie',start_date:'2026-12-01',end_date:'2026-12-07'};
function fixture(){
 let scope={owner:'owner',trip},blocked=false,shown=[];
 const jobs=[],controller=createWeatherDemoController({current:()=>scope,blocked:()=>blocked,present:async item=>{shown.push(item);return true;},schedule:job=>jobs.push(job)});
 return {controller,jobs,shown,setScope:value=>scope=value,setBlocked:value=>blocked=value};
}
test('only the requested Dalhousie trip and Tuesday date receive demo data',()=>{
 assert.equal(tripWeatherDemo(trip).date,WEATHER_DEMO_DATE);
 assert.equal(new Date(WEATHER_DEMO_DATE+'T12:00:00Z').getUTCDay(),2);
 for(const other of [{...trip,id:'other'},{...trip,archived:true},{...trip,start_date:'2026-12-02'},{...trip,end_date:'2026-11-30'},null])assert.equal(tripWeatherDemo(other),null);
 const before=structuredClone(trip);tripWeatherDemo(trip);assert.deepEqual(trip,before);
});
test('demo markup is unmistakably sample data and never claims provider retrieval',()=>{
 const html=weatherNoticeHtml([tripWeatherDemo(trip)]);
 assert.match(html,/Demo only/);assert.match(html,/Demo · Tue, Dec 1/);assert.match(html,/Sample data only/);assert.match(html,/35% to 85%/);
 assert.doesNotMatch(html,/Forecast by|Retrieved|Open-Meteo/);
});
test('demo shows once per trip entry, without repeating on tab changes or redraws',async()=>{
 const f=fixture();f.controller.sync();await f.controller.flush();assert.equal(f.shown.length,1);
 f.controller.sync();await f.controller.flush();f.controller.sync();await f.controller.flush();assert.equal(f.shown.length,1);
 f.setScope(null);f.controller.sync();f.setScope({owner:'owner',trip});f.controller.sync();await f.controller.flush();assert.equal(f.shown.length,2);
});
test('demo waits behind editors and cancels if the user leaves before it appears',async()=>{
 const f=fixture();f.setBlocked(true);f.controller.sync();await f.controller.flush();assert.equal(f.shown.length,0);
 f.setBlocked(false);f.controller.sync();await f.controller.flush();assert.equal(f.shown.length,1);
 const leaving=fixture();leaving.controller.sync();leaving.setScope(null);await leaving.controller.flush();assert.equal(leaving.shown.length,0);
});
test('account and trip changes reset eligibility without sharing demonstration state',async()=>{
 const f=fixture();await f.controller.flush();assert.equal(f.shown.length,1);
 f.setScope({owner:'owner',trip:{...trip,id:'other'}});f.controller.sync();await f.controller.flush();assert.equal(f.shown.length,1);
 f.setScope({owner:'another-owner',trip});f.controller.sync();await f.controller.flush();assert.equal(f.shown.length,2);
});
test('failed presentation can retry without a reload or saved trip changes',async()=>{
 let success=false,count=0;const controller=createWeatherDemoController({current:()=>({owner:'owner',trip}),blocked:()=>false,present:()=>{count++;return success;},schedule:()=>{}});
 await controller.flush();success=true;await controller.flush();await controller.flush();assert.equal(count,2);
});
