import test from 'node:test';
import assert from 'node:assert/strict';
import {handleBetaAction} from '../beta/actions.js';

test('the itinerary title opens saved place and visit notes together without enabling maps',async()=>{
  const snapshot={trip:{id:'trip',maps_enabled:false},entries:[{id:'visit',place_id:'place',notes:'Arrive before 9.\nKeep the ticket ready.',date:'2026-12-01',time:'09:00',duration:60}],places:[{id:'place',title:'Fort <Gate>',address:'Old city <Gate 2>',tags:['heritage','outdoors','walking','history'],notes:'Use the east entrance <not the west>.',lat:18,lng:73}],documents:[{id:'private-ticket',access_token:'never-render'}]};
  let dialog,opened=0;
  const handled=await handleBetaAction({action:'beta-place-details',id:'visit',source:{dataset:{}},snapshot,store:{reserveMapSearch(){throw new Error('Must not enable or search the map.');}},dialogs:{present:async value=>{dialog=value;opened++;},place(){throw new Error('Read details must not open the editor.');}}});
  assert.equal(handled,true);assert.equal(opened,1);assert.equal(dialog.title,'Fort &lt;Gate&gt;');assert.match(dialog.actions,/View on Google Maps/);assert.match(dialog.actions,/https:\/\/www\.google\.com\/maps\/search\//);assert.doesNotMatch(dialog.title+dialog.actions,/beta-place-external|maps\/dir|dir_action/);
  assert.match(dialog.body,/east entrance &lt;not the west&gt;/);assert.match(dialog.body,/Arrive before 9\.\nKeep the ticket ready\./);
  assert.match(dialog.body,/Maps are switched off/);assert.doesNotMatch(dialog.body,/toggle-map|private-ticket|never-render|data-action=/);
  assert.equal(dialog.description,'Old city &lt;Gate 2&gt;');assert.match(dialog.body,/aria-label="Place tags"/);assert.match(dialog.body,/history/);assert.match(dialog.body,/Tue, Dec 1/);assert.match(dialog.body,/09:00/);assert.match(dialog.body,/60 min/);
  assert.ok(dialog.body.indexOf('data-place-weather')<dialog.body.indexOf('beta-place-map-unavailable'));
  assert.ok(dialog.body.indexOf('aria-label="Place notes"')<dialog.body.indexOf('beta-place-map-unavailable'),'notes precede the map or its fallback');
  await dialog.onMount({querySelector:()=>null});dialog.onClose();
});

test('missing coordinates keep the complete notes readable and do not launch place search',async()=>{
  const snapshot={trip:{id:'trip',maps_enabled:true},entries:[{id:'visit',place_id:'place',notes:'Same saved note'}],places:[{id:'place',title:'A viewpoint',notes:'Same saved note',lat:null,lng:null}]};
  let dialog;
  await handleBetaAction({action:'beta-place-details',id:'visit',source:{dataset:{}},snapshot,store:{},dialogs:{present:async value=>{dialog=value;},place(){throw new Error('Unexpected editor');}}});
  assert.match(dialog.actions,/query=A\+viewpoint/);assert.doesNotMatch(dialog.actions,/maps\/dir|dir_action/);assert.match(dialog.body,/Location not added yet/);assert.equal(dialog.body.split('Same saved note').length-1,1);assert.equal(dialog.wide,false);
});
