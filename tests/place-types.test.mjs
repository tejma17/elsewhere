import test from "node:test";
import assert from "node:assert/strict";
import {placeType} from "../public/js/place-types.js";
import {readerPage} from "../public/js/itinerary-reader.js";

test("place icons use categories and specific names/tags without taking directions from notes",()=>{
  for(const [place,type,icon]of[
    [{title:"Virupaksha Temple",category:"attractions"},"temple","temple"],
    [{title:"Hospet Junction",category:"other"},"station","train"],
    [{title:"Pune Railway Station",category:"other"},"station","train"],
    [{title:"Temple Tree Café",category:"food"},"cafe","coffee"],
    [{title:"Fish restaurant",category:"food"},"food","utensils"],
    [{title:"Station Road Market",category:"shopping"},"shopping","bag"],
    [{title:"Station Road Market",category:"other"},"shopping","bag"],
    [{title:"Police Station",category:"other"},"other","pin"],
    [{title:"Forest stay",category:"stays"},"stay","bed"],
    [{title:"Om Beach",category:"nature"},"beach","beach"],
    [{title:"Central Park",category:"nature"},"nature","leaf"],
    [{title:"Ancient complex",category:"attractions",tags:["Temple"]},"temple","temple"],
    [{title:"Museum",category:"attractions",notes:"Meet at the railway station"},"museum","landmark"],
    [{title:"Volvo bus to town",category:"transport"},"transport","bus"],
    [{title:"Flight home",category:"transport"},"transport","plane"],
  ]){const result=placeType(place);assert.equal(result.id,type,place.title);assert.equal(result.icon,icon,place.title);}
});
test("reader and PDF use colored SVG place icons, retain visited status only on screen and allow only the saved theme identifier",()=>{
  const snapshot={trip:{id:"trip",name:"Test",destinations:"Hampi",start_date:"2030-01-01",end_date:"2030-01-01",timezone:"Asia/Kolkata",tags:[],maps_enabled:false,destination_profile:{theme:"heritage",label:"PRIVATE"},planning_brief:{summary:"PRIVATE"}},days:[],places:[{id:"temple",title:"Temple",category:"attractions"},{id:"station",title:"Railway Station",category:"other"}],entries:[{id:"a",place_id:"temple",date:"2030-01-01",visited:true,position:0},{id:"b",place_id:"station",date:"2030-01-01",position:1}],transports:[]};
  for(const print of[false,true]){const html=readerPage(snapshot,{print});assert(html.includes('data-place-type="temple"'));assert(html.includes('data-place-type="station"'));assert.equal(html.includes('place-marker-complete'),!print);assert(html.includes('data-travel-theme="heritage"'));assert.equal(html.includes('reader-visited'),!print);assert(!html.includes('PRIVATE'));assert(!/reader-stop-marker[^>]*>\d/.test(html));}
});
