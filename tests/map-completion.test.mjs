import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {tripMapStatus} from '../mcp/place-coordinates.mjs';
import {createTripService} from '../supabase/functions/mcp/service.mjs';
globalThis.crypto ??= webcrypto;

const tripId='11111111-1111-4111-8111-111111111111',userId='22222222-2222-4222-8222-222222222222';
const snapshot=()=>({trip:{id:tripId,maps_enabled:true,destinations:'Hampi',version:1},places:[],entries:[],participants:[]});

test('coverage includes stays and Ideas, counts repeated visits once and respects map-off',()=>{
  const s=snapshot();
  s.places=[{id:'zero',title:'Valid zero pin',lat:0,lng:0,version:1},{id:'stay',title:'Stay',category:'stays',version:3},{id:'idea',title:'Idea',category:'food',version:4},{id:'deleted',deleted:true}];
  s.entries=[{place_id:'stay',date:'2031-01-02'},{place_id:'stay',date:'2031-01-01'},{place_id:'stay',date:'2031-01-01'},{place_id:'idea',date:'2031-01-03',deleted:true}];
  const map=tripMapStatus(s);
  assert.equal(map.status,'needs_coordinates');assert.equal(map.total_places,3);assert.equal(map.located_places,1);
  assert.deepEqual(map.unlocated_places.map(p=>[p.place_id,p.expected_version,p.dates]),[['stay',3,['2031-01-01','2031-01-02']],['idea',4,[]]]);
  s.trip.maps_enabled=false;assert.equal(tripMapStatus(s).status,'map_disabled');assert.equal(tripMapStatus(s).follow_up_required,false);
  assert.equal(tripMapStatus(snapshot()).status,'no_places');
});

test('individual writes and receipt retries expose missing pins without repeating a saved write on read failure',async()=>{
  const s=snapshot(),receipts=new Map();let writes=0,denyRead=false,failAfterWrite=false;
  const supabase={rpc:async(name,a={})=>{
    if(name==='ew_snapshot')return denyRead?{error:{code:'42501',message:'Trip access changed.'}}:{data:structuredClone(s)};
    if(name==='ew_mcp_receipt')return {data:receipts.get(a.p_operation)||{}};
    if(name==='ew_mcp_write'){
      writes++;const row={id:crypto.randomUUID(),version:1,...a.p_data};s.places.push(row);
      const receipt={id:row.id};receipts.set(a.p_operation,receipt);if(failAfterWrite)denyRead=true;
      return {data:receipt};
    }
    return {data:{}};
  }};
  const service=createTripService({supabase,user:{id:userId},siteUrl:'https://example.test',resourceUrl:'https://example.test/mcp'});
  const args={trip_id:tripId,operation_id:crypto.randomUUID(),title:'Unresolved cafe',category:'food'};
  const first=(await service.call('save_place',args)).structuredContent;
  assert.equal(first.workflow_status,'saved_with_missing_pins');assert.equal(first.map.unlocated_places[0].place_id,first.id);
  const retry=(await service.call('save_place',args)).structuredContent;
  assert.equal(retry.map.status,'needs_coordinates');assert.equal(writes,1);
  failAfterWrite=true;
  const saved=await service.call('save_place',{...args,operation_id:crypto.randomUUID(),title:'Another unresolved stop'});
  assert(!saved.isError);assert.equal(saved.structuredContent.workflow_status,'saved_map_check_required');assert.equal(writes,2);
  assert.match(saved.structuredContent.map.next_action,/Do not repeat the save/);
  assert((await service.call('check_trip_map',{trip_id:tripId})).isError,'Membership denial never returns coverage');
  denyRead=false;const check=await service.call('check_trip_map',{trip_id:tripId});
  assert.equal(check.structuredContent.map.unlocated_places.length,2);assert.equal(writes,2,'Final check is read-only');
});
