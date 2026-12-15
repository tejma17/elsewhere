import test from 'node:test';
import assert from 'node:assert/strict';
import {transform} from 'esbuild';
import {extendWeatherHooks,extendPlaceDetailHook,weatherCsp} from '../scripts/package-weather-beta.mjs';
const fixture=`\nfunction plan(e, t, a, n) {\n  if (!e || !t?.trip) return e;\n  let r = e.querySelector(".itinerary-view");\n  return r && (r.classList.add("pocket-itinerary"), e.querySelectorAll(".day-route>.entry").forEach(i=>place(i,t)), e.querySelectorAll(".journal-day-list>.day").forEach(i=>day(i,t))), e;\n}\nasync function actions({ action: e, id: t, source: a, snapshot: n, state: r, store: i, dialogs: o, render: s }) {\n  if (e === "pocket-expense-details" && n) return true;\n}\nfunction runtime() {document.documentElement.dataset.theme = "light";}
function capture(root) {
 return { trip: trip, view: view, account: account, focus: focus, tabsTop: top };
}
function restore(root, previous) {
 let trip = id(root), view = tab(root), account = owner(root);
 if (previous?.trip === trip && previous.account === account && trip) { if (previous.view !== view) update(); }
 root.querySelector('.beta-all-tabs');
}
function render() {
 let shell = capture(root);
 restore(root, shell); usage.page();
}
async function click() {
 if (await actions({ action: action, id: id, source: source, snapshot: snapshot, state: state, store: store, dialogs: dialogs, render: render, refresh: refresh })) return;
}\n`;
const placeFixture="\n  if ([\"beta-place-details\", \"locate-place\", \"select-place\"].includes(e) && n) {\n    let u = n.entries[0], y = n.places[0], w = n.trip.maps_enabled;\n    return await o.present({ title: h(y.title), wide: w, actions: Ji({editAction: u ? \"edit-entry\" : \"edit-place\"}), body: `<div class=\"beta-place-details\">${w ? '<div class=\"beta-place-map\" id=\"beta-place-map\"></div>' : ''}</div>`, onMount: (_) => {\n      mountMap(_);\n    }}), true;\n  }\n  if (e === \"visit\") return true;\n";
const completeFixture=fixture.replace('  if (e === "pocket-expense-details" && n) return true;','  if (e === "pocket-expense-details" && n) return true;'+placeFixture);
test('place detail release hook preserves the original action and map lifecycle',()=>{
 const changed=extendPlaceDetailHook(completeFixture);
 const original=changed.replace(', description: h(y.address || "")','')
  .replace('${__elsewhereWeatherBeta.placeDetailIntro(n,y,u)}','')
  .replace('<section data-place-weather hidden aria-label="Visit weather"></section>','')
  .replace('\n      __elsewhereWeatherBeta.mountPlaceDetailWeather(_,n,y,u);','');
 assert.equal(original,completeFixture);
});
test('isolated release adds only the audited weather and viewport bridges and refuses an unknown baseline',async()=>{
 const changed=extendWeatherHooks(completeFixture);
 assert.match(changed,/refineItineraryWeather\(e, t\)/);assert.match(changed,/action:e,source:a,dialogs:o/);assert.match(changed,/installItineraryWeather\(\)/);
 assert.match(changed,/configureWeatherContext/);assert.match(changed,/captureItineraryViewport/);assert.match(changed,/restoreItineraryViewport/);
 assert.match(changed,/description: h\(y.address/);assert.match(changed,/placeDetailIntro\(n,y,u\)/);assert.match(changed,/mountPlaceDetailWeather\(_,n,y,u\)/);
 assert.equal((await transform(changed,{loader:'js'})).warnings.length,0);
 assert.throws(()=>extendWeatherHooks(changed),/original reviewed beta/);assert.throws(()=>extendWeatherHooks(completeFixture.replace('.day-route>.entry','.changed')),/changed/);
 assert.throws(()=>extendPlaceDetailHook(completeFixture.replace('wide: w','expanded: w')),/changed/);
});
test('weather origin and release hash are confined to the beta CSP',()=>{
 const before="script-src 'self' 'sha256-old'; connect-src 'self' https://*.supabase.co; frame-src 'none'";
 assert.equal(weatherCsp(before,"'sha256-old'","'sha256-new'"),"script-src 'self' 'sha256-new'; connect-src 'self' https://*.supabase.co https://api.open-meteo.com https://geocoding-api.open-meteo.com https://air-quality-api.open-meteo.com https://previous-runs-api.open-meteo.com https://mesonet.agron.iastate.edu; frame-src 'none'");
 assert.throws(()=>weatherCsp(before,'missing','new'),/do not match/);
});
