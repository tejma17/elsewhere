import test from 'node:test';
import assert from 'node:assert/strict';
import {planEntryTimeEdit} from '../public/js/domain.js';
import {dayItinerary} from '../public/js/transport.js';
import {readerDays} from '../public/js/itinerary-reader.js';
import {mapDayRoutes} from '../public/js/map-routes.js';

const date='2030-01-02';
const fixture=()=>({
 trip:{start_date:date,end_date:'2030-01-04',timezone:'Asia/Kolkata'},days:[],transports:[],
 places:['a','b','c','untimed','stay'].map((id,i)=>({id,title:id,category:id==='stay'?'stays':'attractions',lat:23+i/100,lng:72})),
 entries:[{id:'a',place_id:'a',date,time:'09:00:00',position:1,version:2,visited:true,notes:'Keep this note'},{id:'untimed',place_id:'untimed',date,time:null,position:2,version:3},{id:'b',place_id:'b',date,time:'12:00:00',position:3,version:4},{id:'stay',place_id:'stay',date,time:'14:00',arrival_date:'2030-01-04',arrival_time:'10:00',position:4,version:2},{id:'c',place_id:'c',date,time:'17:00:00',position:5,version:5}],
});
const plan=(s,id,patch)=>{const previous=s.entries.find(x=>x.id===id);return planEntryTimeEdit(s,{...previous,...patch},previous);};
function apply(s,move){return {...s,entries:s.entries.map(row=>{const index=move.rows.findIndex(x=>x.id===row.id);return index<0?row:{...row,...(row.id===move.entry.id?move.entry:{}),position:index+1,version:row.version+1};})};}

test('moving a visit earlier or later sorts timed visits without moving untimed or stay slots',()=>{
 const s=fixture(),before=JSON.stringify(s);
 const earlier=plan(s,'c',{time:'08:00'});
 assert.deepEqual(earlier.rows.map(x=>x.id),['c','untimed','a','stay','b']);
 assert.equal(earlier.entry.time,'08:00');assert.equal(earlier.entry.version,5);
 assert.deepEqual(earlier.rows.map(x=>x.version),[5,3,2,2,4]);
 const later=plan(s,'a',{time:'19:00'});
 assert.deepEqual(later.rows.map(x=>x.id),['b','untimed','c','stay','a']);
 assert.equal(later.entry.notes,'Keep this note');assert.equal(later.entry.visited,true);
 assert.equal(JSON.stringify(s),before);
 const saved=apply(s,earlier);
 assert.deepEqual(dayItinerary(saved,date).sequence.filter(x=>x.kind==='entry').map(x=>x.entry.id),['c','untimed','a','b']);
 const html=readerDays(saved);assert(html.indexOf('data-place="c"')<html.indexOf('data-place="a"'));
 assert.deepEqual(mapDayRoutes(saved,date)[0].places.filter(x=>x.id!=='stay').map(x=>x.id),['c','untimed','a','b']);
});

test('notes-only edits and equivalent clock formats preserve manual order; ties stay stable',()=>{
 const s=fixture();s.entries.find(x=>x.id==='c').position=0;
 assert.equal(plan(s,'c',{notes:'Only a note',time:'17:00'}),null);
 assert.equal(plan(s,'c',{time:null}),null);
 assert.equal(plan(s,'c',{time:'09:00'}),null);
 const tied=fixture();tied.entries.find(x=>x.id==='b').time='09:00';
 assert.deepEqual(plan(tied,'c',{time:'08:00'}).rows.filter(x=>['a','b'].includes(x.id)).map(x=>x.id),['a','b']);
 assert.equal(plan(s,'stay',{time:'16:00'}),null);
 const idea={...s.entries[0],date:null};
 assert.equal(planEntryTimeEdit(s,{...idea,time:'08:00'},idea),null);
});

test('time edits compare actual timezones and date moves include all destination versions',()=>{
 const s=fixture();
 const zoned=plan(s,'c',{time:'05:00',departure_timezone:'UTC'});
 assert.deepEqual(zoned.rows.filter(x=>['a','b','c'].includes(x.id)).map(x=>x.id),['a','c','b']);
 assert.equal(plan(s,'c',{time:'08:00',departure_timezone:'UTC'}),null);
 s.entries.push({id:'future',place_id:'a',date:'2030-01-03',time:'11:00',position:1,version:8});
 const moved=plan(s,'c',{date:'2030-01-03',time:'08:00'});
 assert.deepEqual(moved.rows.map(x=>[x.id,x.version]),[['c',5],['future',8]]);
 assert.equal(moved.entry.date,'2030-01-03');assert.equal(moved.entry.position,1);
});
