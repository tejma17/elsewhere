import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {handleBetaAction} from '../beta/actions.js';
import {pocketStayDetailBody,pocketDetailFiles} from '../beta/pocket-itinerary.js';
import {canEditPocketDetail,pocketDetailActions,mountPocketDetailSheet,pocketTransportDetail,mountPocketDetailMap} from '../beta/pocket-detail-sheets.js';
import {linkedTicketSnapshot} from './fixtures/beta-pocket-linked-ticket.mjs';

const sample=()=>({...structuredClone(linkedTicketSnapshot),participants:[{user_id:'admin',active:true,role:'admin'},{user_id:'member',active:true,role:'user'},{user_id:'former',active:false,role:'user'}]});
test('detail editing preserves active-member permissions and offline restrictions',()=>{
 const s=sample();
 for(const id of ['admin','member'])assert.equal(canEditPocketDetail(s,{id}),true);
 for(const id of ['former','outsider'])assert.equal(canEditPocketDetail(s,{id}),false);
 assert.equal(canEditPocketDetail(s,null),false);assert.equal(canEditPocketDetail({...s,_offline:true},{id:'admin'}),false);
 const browser=Object.getOwnPropertyDescriptor(globalThis,'navigator');
 try{Object.defineProperty(globalThis,'navigator',{configurable:true,value:{onLine:false}});assert.equal(canEditPocketDetail(s,{id:'member'}),false);assert.equal(canEditPocketDetail(s,{id:'member'},{local:true}),true);assert.equal(canEditPocketDetail({...s,_offline:true},{id:'member'},{local:true}),false);}
 finally{if(browser)Object.defineProperty(globalThis,'navigator',browser);else delete globalThis.navigator;}
 const actions=pocketDetailActions({places:[{id:'one',title:'A temple',lat:18,lng:73}],editAction:'edit-entry',editId:'visit',canEdit:true});
 assert.match(actions,/View on Google Maps/);assert.match(actions,/data-action="edit-entry" data-id="visit"/);assert.doesNotMatch(actions,/maps\/dir|dir_action|close-modal/);
 assert.doesNotMatch(pocketDetailActions({editAction:'edit-entry',editId:'visit',canEdit:false}),/data-action="edit-entry"/);
});
test('place sheets place Google Maps and the real stop editor in the footer while keeping headers plain',async()=>{
 const s=sample();s.trip.maps_enabled=false;let dialog;
 await handleBetaAction({action:'beta-place-details',id:'station-visit',source:{dataset:{}},snapshot:s,store:{user:{id:'member'}},dialogs:{present:async value=>{dialog=value;}}});
 assert.equal(dialog.title,'Old Delhi Railway Station');assert.doesNotMatch(dialog.title,/<a|svg/);
 assert.match(dialog.actions,/View on Google Maps/);assert.match(dialog.actions,/Edit place/);assert.match(dialog.actions,/data-action="edit-entry" data-id="station-visit"/);
 await handleBetaAction({action:'locate-place',id:'hotel',source:{dataset:{}},snapshot:s,store:{user:{id:'member'}},dialogs:{present:async value=>{dialog=value;}}});
 assert.match(dialog.actions,/data-action="edit-place" data-id="hotel"/);
});
test('detail-sheet mounting removes only the redundant footer close and retains the existing header lifecycle',()=>{
 let removed=false;const selectors=[],classes=[];
 const form={closest:()=>({classList:{add:value=>classes.push(value)}}),querySelector:selector=>{selectors.push(selector);return{remove:()=>{removed=true;}};}};
 mountPocketDetailSheet(form);assert.equal(removed,true);assert.equal(selectors[0],'.modal-actions>[data-action="close-modal"]');assert.deepEqual(classes,['pocket-detail-modal']);
});
test('stay booking previews precede their map and footer offers the production stay editor',async()=>{
 const s=sample();s.places[1].lat=32;s.places[1].lng=76;s.entries[1].arrival_date='2026-12-02';s.entries[1].arrival_time='10:00';
 s.documents.push({id:'hotel-file',filename:'Hotel booking.pdf',status:'ready',private:false,mime:'application/pdf',place_id:'hotel'});
 const body=pocketStayDetailBody(s,'hotel-visit','2026-12-01');
 assert.ok(body.indexOf('data-document-preview="hotel-file"')<body.indexOf('id="pocket-stay-map"'));
 assert.match(body,/data-action="open-document" data-id="hotel-file"/);assert.doesNotMatch(body,/Edit stay|pocket-stay-detail-actions/);
 let dialog;await handleBetaAction({action:'pocket-day-stays',source:{dataset:{day:'2026-12-01'}},snapshot:s,store:{user:{id:'member'}},dialogs:{present:async value=>{dialog=value;}}});
 assert.match(dialog.actions,/View on Google Maps/);assert.match(dialog.actions,/data-action="edit-entry" data-id="hotel-visit"/);assert.match(dialog.actions,/Edit stay/);
});
test('native connection detail keeps endpoints full timings linked ticket access and the existing versioned editor',async()=>{
 const s=sample(),before=JSON.stringify(s),detail=pocketTransportDetail(s,'connection');
 assert.equal(detail.title,'Vande Bharat');assert.match(detail.body,/Old Delhi Railway Station/);assert.match(detail.body,/15:15/);assert.match(detail.body,/20:45/);assert.match(detail.body,/data-document-preview="train-file"/);assert.match(detail.body,/data-action="open-document" data-id="train-file"/);
 let dialog;await handleBetaAction({action:'pocket-transport-details',id:'connection',source:{dataset:{transportKind:'connection'}},snapshot:s,store:{user:{id:'member'}},dialogs:{present:async value=>{dialog=value;}}});
 assert.match(dialog.actions,/View arrival on Google Maps/);assert.match(dialog.actions,/Edit journey/);assert.equal((dialog.actions.match(/<a /g)||[]).length,1);assert.equal((dialog.actions.match(/<button /g)||[]).length,1);assert.match(dialog.actions,/query=The\+Hosteller%2C\+Amritsar/);assert.match(dialog.actions,/data-action="edit-transport" data-id="connection"/);assert.doesNotMatch(dialog.actions,/maps\/dir|dir_action/);assert.equal(JSON.stringify(s),before);
 const publicController=await readFile(new URL('../public/js/app.js',import.meta.url),'utf8');assert.match(publicController,/action === "edit-transport"[\s\S]*?dialogs\.transport\(snapshot\.transports\?\.find\(\(leg\) => leg\.id === id\)\)/);
});
test('legacy journey details use the original visit editor and unavailable file access stays disabled',()=>{
 const s=sample(),detail=pocketTransportDetail(s,'station-visit','entry');assert.equal(detail.editAction,'edit-entry');assert.equal(detail.editId,'station-visit');assert.match(detail.body,/15:15/);
 s.document_links.push({place_id:'station',document_id:'train-file'});s._offline=true;
 assert.match(pocketDetailFiles(s,'place','station'),/data-action="open-document" data-id="train-file" disabled/);
 assert.equal(pocketTransportDetail(s,'missing'),null);assert.equal(pocketTransportDetail(s,'hotel-visit','entry'),null);
});


test('journey Maps uses the actual arrival place with a departure fallback and never invents a service location',()=>{
 const s=sample();s.places.find(row=>row.id==='hotel').lat=32;s.places.find(row=>row.id==='hotel').lng=76;
 let detail=pocketTransportDetail(s,'connection'),actions=pocketDetailActions({...detail,editLabel:'Edit journey',canEdit:true});
 assert.match(actions,/View arrival on Google Maps/);assert.match(actions,/query=The\+Hosteller%2C\+Amritsar/);assert.equal((actions.match(/<a /g)||[]).length,1);assert.equal((actions.match(/<button /g)||[]).length,1);assert.doesNotMatch(actions,/query=32%2C76|query=Vande|maps\/dir|dir_action/);
 s.entries.find(row=>row.id==='hotel-visit').deleted=true;detail=pocketTransportDetail(s,'connection');actions=pocketDetailActions({...detail,editLabel:'Edit journey',canEdit:true});
 assert.match(actions,/View departure on Google Maps/);assert.match(actions,/query=Old\+Delhi\+Railway\+Station/);assert.equal((actions.match(/<a /g)||[]).length,1);
 s.entries.find(row=>row.id==='station-visit').deleted=true;detail=pocketTransportDetail(s,'connection');actions=pocketDetailActions({...detail,editLabel:'Edit journey',canEdit:true});
 assert.doesNotMatch(actions,/<a |Google Maps/);assert.match(actions,/Edit journey/);
});


test('returning to a retained map resizes the same live map and retries only an unfinished initial mount',()=>{
 let restored,mounts=0;const sizes=[],map={map:null},form={isConnected:true,addEventListener:(event,work)=>{assert.equal(event,'pocket-dialog-restored');restored=work;}};
 mountPocketDetailMap(form,map,()=>mounts++);assert.equal(mounts,1);
 restored();assert.equal(mounts,2);
 map.map={invalidateSize:options=>sizes.push(options)};restored();assert.equal(mounts,2);assert.deepEqual(sizes,[{animate:false,pan:false}]);
 form.isConnected=false;restored();assert.equal(sizes.length,1);
});
