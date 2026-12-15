import test from 'node:test';
import assert from 'node:assert/strict';
import { dayItinerary } from '../public/js/transport.js';
import { readerDays, readerPage } from '../public/js/itinerary-reader.js';
import { itineraryDayView } from '../public/js/views.js';
import { mapDayRoutes } from '../public/js/map-routes.js';

const first='2030-01-01', today='2030-01-02';
const fixture=()=>({
  trip:{id:'trip',name:'Hills and cities',destinations:'India',start_date:first,end_date:'2030-01-04',timezone:'Asia/Kolkata',tags:[],maps_enabled:false},
  days:[],documents:[],document_links:[],participants:[],transports:[],
  places:[{id:'old',title:'First hotel',category:'stays'},{id:'new',title:'Next hotel',category:'stays'},{id:'station',title:'Railway station',category:'transport'},{id:'temple',title:'Temple',category:'attractions'},{id:'cafe',title:'Cafe',category:'food'}],
  entries:[],
});
const keys=(s,date=today)=>dayItinerary(s,date).sequence.map(row=>`${row.kind}:${row.entry?.id||row.leg.id}:${row.stage}`);
const state=()=>({collapsed:new Set(),expandedDays:new Set([first,today,'2030-01-03']),now:new Date('2029-12-31T12:00:00Z')});
function order(html,...markers){const positions=markers.map(marker=>html.indexOf(marker));assert(positions.every(pos=>pos>=0),markers.join(' / '));assert.deepEqual([...positions].sort((a,b)=>a-b),positions);}

test('overnight arrival precedes check-in and exploring; all renderers retain the same sequence',()=>{
 const s=fixture();
 s.entries=[{id:'station',place_id:'station',date:first,time:'22:00',arrival_date:today,arrival_time:'07:00',position:2},{id:'hotel',place_id:'new',date:today,time:'08:00',arrival_date:'2030-01-04',arrival_time:'11:00',position:0},{id:'temple',place_id:'temple',date:today,time:'10:00',position:1}];
 const before=JSON.stringify(s);
 assert.deepEqual(keys(s),['entry:station:end','stay:hotel:start','entry:temple:start']);
 const full=itineraryDayView(s,today,1,state());
 order(full,'data-entry="station"','data-stay="hotel"','data-entry="temple"');
 assert(!full.slice(0,full.indexOf('class="day-body"')).includes('class="day-stays"'));
 for(const html of [readerDays(s),readerPage(s,{print:true})])order(html,'data-place="station"','data-stay="hotel"','data-place="temple"');
 assert.equal(JSON.stringify(s),before);
});

test('checkout, successive travel, exploring and another check-in follow actual day times',()=>{
 const s=fixture();
 s.entries=[{id:'old',place_id:'old',date:first,time:'22:00',arrival_date:today,arrival_time:'08:00',position:9},{id:'new',place_id:'new',date:today,time:'19:00',position:0},{id:'temple',place_id:'temple',date:today,time:'15:00',position:1},{id:'cafe',place_id:'cafe',date:today,time:'17:00',position:2}];
 s.transports=[{id:'bus',from_entry_id:'old',to_entry_id:'temple',mode:'bus',departure_date:today,arrival_date:today,departure_time:'09:00',arrival_time:'13:00'},{id:'cab',from_entry_id:'old',to_entry_id:'temple',mode:'cab',departure_date:today,arrival_date:today,departure_time:'13:30',arrival_time:'14:30'}];
 assert.deepEqual(keys(s),['stay:old:end','transport:bus:start','transport:cab:start','entry:temple:start','entry:cafe:start','stay:new:start']);
 const full=itineraryDayView(s,today,1,state());
 order(full,'data-stay="old"','data-transport="bus"','data-transport="cab"','data-entry="temple"','data-stay="new"');
 assert.match(full,/Check-out/);
 for(const [index,place] of s.places.entries()){place.lat=15+index/100;place.lng=76;}
 assert.deepEqual(mapDayRoutes(s,today)[0].places.map(place=>place.id),['old','temple','cafe','new']);
});

test('an overnight connection uses its arrival time even when hotel check-in is much later',()=>{
 const s=fixture();
 s.entries=[{id:'station',place_id:'station',date:first,position:0},{id:'hotel',place_id:'new',date:today,time:'14:00',position:0},{id:'cafe',place_id:'cafe',date:today,time:'09:00',position:1},{id:'temple',place_id:'temple',date:today,time:'11:00',position:2}];
 s.transports=[{id:'train',from_entry_id:'station',to_entry_id:'hotel',mode:'train',departure_date:first,departure_time:'22:00',arrival_date:today,arrival_time:'07:00'}];
 assert.deepEqual(keys(s),['transport:train:end','entry:cafe:start','entry:temple:start','stay:hotel:start']);
});

test('missing times preserve saved order and transport anchors; continuing stays are context only',()=>{
 const s=fixture();
 s.entries=[{id:'temple',place_id:'temple',date:today,position:0},{id:'hotel',place_id:'new',date:today,arrival_date:'2030-01-04',position:1},{id:'cafe',place_id:'cafe',date:today,position:2}];
 s.transports=[{id:'cab',from_entry_id:'temple',to_entry_id:'hotel',mode:'cab',departure_date:today,arrival_date:today}];
 assert.deepEqual(keys(s),['entry:temple:start','transport:cab:start','stay:hotel:start','entry:cafe:start']);
 const middle=dayItinerary(s,'2030-01-03');
 assert.deepEqual(middle.sequence,[]);assert.equal(middle.continuingStays[0].id,'hotel');
 const html=itineraryDayView(s,'2030-01-03',2,state());assert.match(html,/Staying here/);assert.match(html,/day-stay-context/);
});

test('day-use stays show both boundaries and keep bookings reachable when collapsed',()=>{
 const s=fixture();
 s.entries=[{id:'hotel',place_id:'new',date:today,time:'06:00',arrival_date:today,arrival_time:'12:00',position:0},{id:'temple',place_id:'temple',date:today,time:'09:00',position:1},{id:'cafe',place_id:'cafe',date:today,time:'15:00',position:2}];
 s.documents=[{id:'booking',place_id:'new',filename:'Booking.pdf',status:'ready'}];
 assert.deepEqual(keys(s),['stay:hotel:start','entry:temple:start','stay:hotel:end','entry:cafe:start']);
 const viewState=state();viewState.collapsed.add(today);
 const full=itineraryDayView(s,today,1,viewState);
 const header=full.slice(0,full.indexOf('class="day-body"'));
 assert.match(header,/data-action="open-document" data-id="booking"/);
 const publicHtml=readerDays(s);assert.match(publicHtml,/Check-in/);assert.match(publicHtml,/Check-out/);assert(!publicHtml.includes('Booking.pdf'));
});
