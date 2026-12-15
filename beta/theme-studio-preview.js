import {header,workspace} from './views.js';

// Fictional, local-only records exercise the actual beta renderers. The studio
// never starts the app controller, store, subscriptions or mutation handlers.
export function studioSnapshot(theme) {
 const names={winter:['A little winter escape','Snow trails · mountain cafés'],alpine:['Into the mountains','High trails · slow mornings'],woodland:['A forest weekend','Quiet trails · lakeside stays'],classic:['Along the coast','Sea air · hidden coves'],tropical:['An island interlude','Palm shade · turquoise water'],urban:['A city to get lost in','Old streets · new favourites'],desert:['Under desert skies','Golden dunes · starry nights'],countryside:['The scenic way round','Rolling fields · village walks'],heritage:['Stories in stone','Old courtyards · timeless streets']};
 const [name,destinations]=names[theme];
 return {
  trip:{id:'studio-trip',name,destinations,theme,destination_profile:{theme},start_date:'2026-12-01',end_date:'2026-12-02',timezone:'Asia/Kolkata',currency:'INR',inr_rate:1,expense_provider:'native',maps_enabled:false,expense_simplify:true,version:1,created_by:'studio-you',tags:[]},
  participants:[{user_id:'studio-you',display_name:'You',role:'admin',active:true},{user_id:'studio-sam',display_name:'Sam',role:'user',active:true},{user_id:'studio-mia',display_name:'Mia',role:'user',active:true}],
  places:[
   {id:'studio-station',title:'Central station',category:'transport',tags:[],notes:''},
   {id:'studio-old-town',title:'The old quarter',category:'attractions',type:'heritage',tags:['architecture','local favourite'],notes:'Wander through the quiet lanes before the crowds arrive.'},
   {id:'studio-cafe',title:'A café with a view',category:'food',type:'cafe',tags:['coffee','breakfast'],notes:'A slow breakfast, fresh coffee and a window seat.'},
   {id:'studio-trail',title:'The scenic trail',category:'nature',tags:['views','easy walk'],notes:'Follow the path along the ridge for the best evening light.'},
   {id:'studio-hotel',title:'The little hillside stay',category:'stays',tags:[],notes:'A peaceful place to come back to.'},
  ],
  entries:[
   {id:'studio-e0',place_id:'studio-station',date:'2026-12-01',time:'08:10',position:0,version:1},
   {id:'studio-e1',place_id:'studio-old-town',date:'2026-12-01',time:'09:30',position:1,version:1},
   {id:'studio-e2',place_id:'studio-cafe',date:'2026-12-01',time:'11:00',position:2,version:1},
   {id:'studio-e3',place_id:'studio-trail',date:'2026-12-01',time:'16:30',position:3,version:1},
   {id:'studio-eh',place_id:'studio-hotel',date:'2026-12-01',time:'14:00',arrival_date:'2026-12-02',arrival_time:'10:00',position:4,version:1},
   {id:'studio-e4',place_id:'studio-cafe',date:'2026-12-02',time:'09:00',position:1,version:1},
  ],
  transports:[{id:'studio-train',from_entry_id:'studio-e0',to_entry_id:'studio-e1',mode:'train',service:'Morning Express · 22487',departure_date:'2026-12-01',departure_time:'08:10',arrival_date:'2026-12-01',arrival_time:'09:05',version:1}],
  days:[{date:'2026-12-01',title:'Take the scenic route'},{date:'2026-12-02',title:'One more slow morning'}],
  expenses:[
   {id:'studio-x1',title:'Our hillside stay',amount_minor:720000,base_minor:720000,payer_id:'studio-you',currency:'INR',date:'2026-12-01',category:'stays',splits:[{user_id:'studio-you',amount_minor:240000},{user_id:'studio-sam',amount_minor:240000},{user_id:'studio-mia',amount_minor:240000}]},
   {id:'studio-x2',title:'Coffee & breakfast',amount_minor:126000,base_minor:126000,payer_id:'studio-sam',currency:'INR',date:'2026-12-01',category:'food',splits:[{user_id:'studio-you',amount_minor:42000},{user_id:'studio-sam',amount_minor:42000},{user_id:'studio-mia',amount_minor:42000}]},
   {id:'studio-x3',title:'Train to the old quarter',amount_minor:225000,base_minor:225000,payer_id:'studio-mia',currency:'INR',date:'2026-12-01',category:'transport',splits:[{user_id:'studio-sam',amount_minor:112500},{user_id:'studio-mia',amount_minor:112500}]},
  ],
  checklist:[{id:'studio-c1',title:'Download tickets',completed:true,position:1},{id:'studio-c2',title:'Pack a warm layer',notes:'The evenings get chilly.',completed:false,position:2},{id:'studio-c3',title:'Save the café recommendations',completed:false,position:3}],
  documents:[],document_links:[],settlements:[],history:[],requests:[],guests:[],invite:{enabled:false},_pending:[],
 };
}
export function studioTripMarkup(theme,tab='itinerary') {
 const snapshot=studioSnapshot(theme),user={id:'studio-you',name:'You'},state={tab,betaRoute:tab==='route',collapsed:new Set(),expandedDays:new Set(),expenseTab:'overview',filter:'all',category:'all',search:'',sort:'time',placesCategory:'all',placesSort:'title',checklistFilter:'all'};
 if(tab==='route')state.tab='itinerary';
 const content=workspace(snapshot,state,user);
 return header(user,false,'trip',false)+content;
}
