import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

const publicFile=name=>readFile(new URL('../public/'+name,import.meta.url),'utf8');

test('PWA launch handling reuses the app without changing its installed identity or HTTPS scope',async()=>{
 const manifest=JSON.parse(await publicFile('manifest.webmanifest'));
 assert.deepEqual(manifest.launch_handler,{client_mode:'navigate-existing'});
 assert.equal(manifest.id,'/');
 assert.equal(manifest.start_url,'/');
 assert.equal(manifest.scope,'/');
 assert.equal(manifest.display,'standalone');
 const origin='https://elsewhere.web.app';
 for(const path of ['/trips/4be9e877-f6a5-4a0e-b05b-41d75a2ce551','/beta/trips/4be9e877-f6a5-4a0e-b05b-41d75a2ce551?tab=itinerary','/join?code=sample','/s/goa-AbCdEfGhIjKlMn01','/itinerary#'+'a'.repeat(64)]){
  const target=new URL(path,origin),scope=new URL(manifest.scope,origin);
  assert.equal(target.origin,scope.origin);
  assert.ok(target.pathname.startsWith(scope.pathname));
 }
});

test('public app, beta gate and read-only reader reference the same installed app manifest',async()=>{
 for(const name of ['index.html','beta.html','itinerary.html']){
  const html=await publicFile(name),head=html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1];
  assert.ok(head,`${name} has a head`);
  const links=[...head.matchAll(/<link\b[^>]*\brel=["']manifest["'][^>]*>/gi)];
  assert.equal(links.length,1,`${name} references exactly one manifest`);
  assert.match(links[0][0],/\bhref=["']\/manifest\.webmanifest["']/i);
 }
});

test('unsupported launch-handler browsers retain normal HTTPS navigation without obsolete capture fields',async()=>{
 const manifest=JSON.parse(await publicFile('manifest.webmanifest'));
 // Unsupported manifest members are ignored. The remaining standard app
 // identity and entry URL stay valid and do not depend on launchQueue support.
 delete manifest.launch_handler;
 assert.equal(new URL(manifest.start_url,'https://elsewhere.web.app').href,'https://elsewhere.web.app/');
 for(const key of ['capture_links','handle_links','url_handlers','protocol_handlers'])assert.equal(Object.hasOwn(manifest,key),false);
 for(const name of ['beta.html','itinerary.html'])assert.doesNotMatch(await publicFile(name),/\b(?:intent|web\+elsewhere):/i);
});

test('the public trip-link dependency ships in a new offline shell without intercepting private beta navigation',async()=>{
 const [worker,app,links]=await Promise.all(['sw.js','js/app.js','js/trip-links.js'].map(publicFile));
 assert.match(app,/import\s*\{[^}]*\bisMemberTripShareLink\b[^}]*\}\s*from\s*["']\.\/trip-links\.js["']/);
 assert.match(links,/export function isMemberTripShareLink\(/);
 const listeners=new Map();let fetches=0;
 const context={URL,self:{location:{origin:'https://elsewhere.web.app'},addEventListener(type,handler){listeners.set(type,[...(listeners.get(type)||[]),handler]);}},fetch(){fetches++;throw new Error('Private routes must not reach the shell fetcher');}};
 runInNewContext(worker+'\n;globalThis.shellState={cache:CACHE,paths:SHELL};',context);
 assert.match(context.shellState.cache,/^elsewhere-shell-pocket-[a-f0-9]{16}$/);
 for(const extension of ['js','css'])assert.equal(context.shellState.paths.filter(path=>new RegExp('^/pocket-assets/app\\.[a-f0-9]{16}\\.'+extension+'$').test(path)).length,1);
 assert.notEqual(context.shellState.cache,'elsewhere-shell-pwa-20261115-loader-v2');
 assert.equal(context.shellState.paths.filter(path=>path==='/js/trip-links.js').length,1);
 assert.ok(!context.shellState.paths.some(path=>/^\/beta(?:\/|\.|$)/.test(path)));
 const handleFetch=listeners.get('fetch')[0];
 for(const path of ['/beta','/beta.html','/beta/trips/4be9e877-f6a5-4a0e-b05b-41d75a2ce551?tab=itinerary','/ai/consent','/connections']){
  let intercepted=false;
  handleFetch({request:{url:new URL(path,'https://elsewhere.web.app').href,method:'GET',mode:'navigate'},respondWith(){intercepted=true;}});
  assert.equal(intercepted,false,path+' stays outside the public offline shell');
 }
 assert.equal(fetches,0);
});
