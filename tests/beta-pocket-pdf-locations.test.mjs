import test from 'node:test';import assert from 'node:assert/strict';
import {approximatePdfMatch,resolvePocketPdfLocations} from '../beta/pocket-pdf-locations.js';
const row=(title,lat=23,lng=72.6,area='Gujarat')=>({title,lat,lng,areas:['Ahmedabad',area],locality:['Ahmedabad',area,'India'],confidence:.95});
test('PDF lookup accepts a close name in the requested region, never an unrelated or ambiguous region',()=>{
 assert.equal(approximatePdfMatch('Kakariya Lake','Gujarat',[row('Kankaria Lake')])?.title,'Kankaria Lake');
 assert.equal(approximatePdfMatch('Manek Chowk','Gujarat',[row('Manek Chowk',23,72,'Rajasthan')]),null);
 assert.equal(approximatePdfMatch('Old temple','Gujarat',[row('Old temple'),row('Old temple',24,73)]),null);
 assert.equal(approximatePdfMatch('Explore Kutch','Gujarat',[{...row('Kachchh'),areas:['Kachchh','Gujarat']}])?.title,'Kachchh');
});
test('temporary lookup preserves saved pins, honours choices and never mutates the input',async()=>{
 const s={trip:{maps_enabled:true,destinations:'Ahmedabad, Gujarat'},places:[{id:'a',title:'Manek Chowk',category:'food',lat:null,lng:null},{id:'b',title:'Saved pin',category:'nature',lat:21,lng:73},{id:'c',title:'Hidden stay',category:'stays',lat:null,lng:null},{id:'d',title:'Train',category:'transport',lat:null,lng:null}],entries:['a','b','c','d'].map(place_id=>({place_id}))};
 const before=JSON.stringify(s),calls=[];const result=await resolvePocketPdfLocations(s,{includeStays:false,search:async(query,_signal,reserve)=>{calls.push(query);assert.equal(typeof reserve,'function');return[row('Manek Chowk')];},reserve:()=>({allowed:true})});
 assert.equal(JSON.stringify(s),before);assert.deepEqual(result.approximateIds,['a']);assert.deepEqual(calls,['Manek Chowk, Gujarat']);assert.equal(result.snapshot.places[0].lat,23);assert.equal(result.snapshot.places[1].lat,21);assert.equal(result.snapshot.places[2].lat,null);
 s.trip.maps_enabled=false;let requested=false;await resolvePocketPdfLocations(s,{search:()=>{requested=true;}});assert.equal(requested,false);
});
test('an unresponsive quota check or provider cannot hold PDF preparation open',async()=>{
 const snapshot={trip:{maps_enabled:true,destinations:'Test timeout region'},places:[{id:'timeout',title:'Unresolved timeout area',lat:null,lng:null}],entries:[{place_id:'timeout'}]};
 const result=await resolvePocketPdfLocations(snapshot,{timeout:5,search:()=>new Promise(()=>{})});
 assert.deepEqual(result.approximateIds,[]);assert.equal(result.snapshot.places[0].lat,null);
});
