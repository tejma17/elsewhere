import { icon } from "./icons.js";

const types = {
  temple:["Temple / shrine","temple","#e1ad87"], church:["Church","church","#e1ad87"], mosque:["Mosque","mosque","#e1ad87"],
  station:["Railway station","train","#9bc3d1"], bus:["Bus station","bus","#9bc3d1"], airport:["Airport","plane","#9bc3d1"], ferry:["Ferry","ferry","#9bc3d1"], transport:["Transport","train","#9bc3d1"],
  food:["Food & drink","utensils","#eda586"], cafe:["Café","coffee","#eda586"], shopping:["Shopping","bag","#d5c185"],
  nature:["Nature","leaf","#9abfa4"], beach:["Beach","beach","#88c9bf"], viewpoint:["Viewpoint","mountain","#abbfb3"],
  museum:["Museum / gallery","landmark","#b4c2bb"], attraction:["Attraction","landmark","#c7b796"], stay:["Stay","bed","#a6b8ca"], nightlife:["Nightlife","glass","#dba6a2"], other:["Place","pin","#aab7ad"],
};
const definition = id => ({id,label:types[id][0],icon:types[id][1],color:`var(--place-${id},${types[id][2]})`});

// Presentation only. Explicit categories take precedence; use names/tags for
// subtypes, never a note mentioning a nearby station or an activity elsewhere.
export function placeType(place={}) {
  const category=place.category, title=String(place.title||""), tags=Array.isArray(place.tags)?place.tags.filter(tag=>typeof tag==="string"):[];
  const text=[title,...tags].join(" ").normalize("NFKD").replace(/\p{M}/gu,"");
  if(category==="stays")return definition("stay");
  if(category==="shopping")return definition("shopping");
  if(category==="food")return definition(/\b(caf[eé]|coffee|tea\s*(?:house|room)|bakery|patisserie)\b/i.test(text)?"cafe":"food");
  if(category==="nightlife")return definition("nightlife");
  if(category==="nature")return definition(/\b(beach|seaside|shore|cove)\b/i.test(text)?"beach":/\b(viewpoint|overlook|summit|hilltop|sunset\s+point)\b/i.test(text)?"viewpoint":"nature");
  if(/\b(airport|aerodrome|airfield)\b/i.test(text))return definition("airport");
  if(/\b(?:bus|coach)\s+(?:station|stand|terminal|depot)\b/i.test(text))return definition("bus");
  if(/\b(?:ferry\s*(?:terminal|port|jetty)|ferry)\b/i.test(text))return definition("ferry");
  if(!/\b(?:(?:police|fire|petrol|gas|service)\s+station|station\s+(?:road|street|rd|market))\b/i.test(text) && /\b(?:railway|railroad|train\s+station|metro\s+station|junction|terminus|station)\b/i.test(text))return definition("station");
  if(category==="transport")return {...definition("transport"),icon:/\b(bus|coach|volvo)\b/i.test(text)?"bus":/\b(flight|plane)\b/i.test(text)?"plane":/\b(cab|taxi|car)\b/i.test(text)?"cab":/\bwalk\b/i.test(text)?"walk":"train"};
  if(/\b(museum|gallery)\b/i.test(text))return definition("museum");
  if(/\b(temple|mandir|kovil|shrine|monastery|devasthan(?:a|am)?|gurudwara|gurdwara)\b/i.test(text))return definition("temple");
  if(/\b(church|cathedral|basilica|chapel)\b/i.test(text))return definition("church");
  if(/\b(mosque|masjid)\b/i.test(text))return definition("mosque");
  if(/\b(beach|seaside|shore|cove)\b/i.test(text))return definition("beach");
  if(/\b(viewpoint|overlook|summit|hilltop|sunset\s+point)\b/i.test(text))return definition("viewpoint");
  if(/\b(market|bazaar|bazar|mall|shopping)\b/i.test(text))return definition("shopping");
  if(category==="nature"||/\b(forest|garden|park|sanctuary|waterfall|lake|river|trek|hike)\b/i.test(text))return definition("nature");
  if(category==="attractions")return definition("attraction");
  return definition("other");
}
export const placeMarkerContent=(type,visited=false)=>`${icon(type.icon)}${visited?`<span class="place-marker-complete" aria-hidden="true">${icon("check")}</span>`:""}`;
