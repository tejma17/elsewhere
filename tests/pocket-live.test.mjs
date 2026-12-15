import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {transform} from 'esbuild';
import {publicPocketSource} from '../beta/build-public.mjs';
import {createPocketNavigation,pocketLocation,pocketPageChain} from '../beta/pocket-navigation.js';
const read=path=>readFile(new URL('../'+path,import.meta.url),'utf8'),id='11111111-1111-4111-8111-111111111111',trip='/trips/'+id;

test('public deep links have Home and Itinerary parents and never acquire the protected beta prefix',()=>{
 assert.equal(pocketLocation('/uploads','https://elsewhere.web.app',''),'/uploads');
 assert.equal(pocketLocation('/beta','https://elsewhere.web.app',''),null);
 assert.equal(pocketLocation('https://external.test/trips','https://elsewhere.web.app',''),null);
 assert.deepEqual(pocketPageChain(trip+'?tab=places',[],''),[{kind:'page',url:'/'},{kind:'page',url:trip+'?tab=itinerary'},{kind:'page',url:trip+'?tab=places'}]);
 assert.deepEqual(pocketPageChain('/you',[],''),[{kind:'page',url:'/'},{kind:'page',url:'/you'}]);
});
test('public native Back closes dialogs, returns from tabs to itinerary, then Home',async()=>{
 const location={origin:'https://elsewhere.web.app'},entries=[{url:'/',state:null}];let index=0,nav;
 const update=()=>{const url=new URL(entries[index].url,location.origin);Object.assign(location,{pathname:url.pathname,search:url.search,hash:url.hash,href:url.href});};update();
 const history={get state(){return entries[index].state;},replaceState(state,title,url){entries[index]={state,url};update();},pushState(state,title,url){entries.splice(++index);entries.push({state,url});update();},go(delta){index+=delta;update();queueMicrotask(()=>nav.handlePop({state:this.state}));},back(){this.go(-1);}};
 nav=createPocketNavigation({history,location,base:'',makeId:()=>id});
 for(const target of ['/trips',trip+'?tab=places',trip+'?tab=expenses'])await nav.navigate(target);
 await nav.openDialog('expense-settings');await nav.back();assert.equal(location.search,'?tab=expenses');
 await nav.back();assert.equal(location.search,'?tab=itinerary');
 await nav.back();assert.equal(location.pathname,'/trips');assert.equal(history.state.tripReturn,'/trips');
 await nav.back();assert.equal(location.pathname,'/');assert(entries.every(entry=>!entry.url.includes('/beta')));
});
test('public presentation URL adaptation preserves regexes, asset locations and module imports',async()=>{
 for(const file of ['views.js','pocket-shell.js','connections.js','trip-notifications.js']){
  const source=publicPocketSource(await read('beta/'+file),file);await transform(source,{loader:'js',format:'esm',target:'es2022'});
  assert.doesNotMatch(source,/href=["']\/beta(?:\/|["'])/);
 }
 const scene=await read('beta/pocket-scenery.js');assert.equal(publicPocketSource(scene,'pocket-scenery.js'),scene);
 const shell=publicPocketSource(await read('beta/pocket-shell.js'),'pocket-shell.js');
 assert(shell.includes("location.pathname.replace(/^\\/beta/,'')"));
 assert(shell.includes('href="${url}"'));
});
test('old dark preferences cannot re-enable dark mode or overwrite the colour studio drafts',async()=>{
 const document={documentElement:{dataset:{},style:{}},querySelector:()=>({setAttribute(){}}),createElement:()=>({addEventListener(){}}),head:{append(){}}},window={};let writes=0;
 vm.runInNewContext(await read('public/js/theme.js'),{document,window,location:{pathname:'/trips'},localStorage:{getItem:()=> 'dark',setItem:()=>writes++},matchMedia:()=>({matches:true})});
 assert.equal(document.documentElement.dataset.theme,'light');window.toggleElsewhereTheme();assert.equal(document.documentElement.dataset.theme,'light');assert.equal(writes,0);
});
test('public candidate loads one approved bundle, preserves public metadata and keeps its offline shell current',async()=>{
 const release=JSON.parse(await read('dist/pocket-live/release.json')),html=await read('dist/pocket-live/index.html'),sw=await read('dist/pocket-live/sw.js'),js=await read('dist/pocket-live'+release.jsPath);
 assert.match(html,/data-pocket-live data-theme="light"/);assert.match(html,/viewport-fit=cover/);assert.match(html,/google-site-verification/);
 assert(html.includes(release.jsPath));assert(html.includes(release.cssPath));assert(!html.includes('src="/js/app.js"'));
 assert.equal((html.match(/data-app-entry/g)||[]).length,1);
 assert(sw.includes(release.jsPath));assert(sw.includes(release.cssPath));assert.match(sw,/elsewhere-shell-pocket-/);
 assert.doesNotMatch(js,/Find your evening colours|Dark theme colours\.|theme-studio-router/,'private studio code must not ship in the public bundle');
 assert.match(js,/serviceWorker/,'public PWA registration remains available');
});
