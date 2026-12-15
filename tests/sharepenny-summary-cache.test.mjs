import test from 'node:test';
import assert from 'node:assert/strict';
import {createSharePennyWorkspace} from '../public/js/sharepenny-view.js';

test('cached totals render immediately, refresh in the background, and are cleared on loss of access',async()=>{
 const originalFetch=globalThis.fetch,originalNow=Date.now,originalNavigator=Object.getOwnPropertyDescriptor(globalThis,'navigator');
 let now=0,response,status=200,pending;
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{onLine:true}});Date.now=()=>now;
 globalThis.fetch=()=>new Promise(resolve=>{pending=()=>resolve(Response.json(response,{status}));});
 const store={user:{id:'one'},client:{auth:{getSession:async()=>({data:{session:{access_token:'synthetic'}}})}}};
 const manager=createSharePennyWorkspace({getStore:()=>store,dialogs:{},refresh(){},toast(){}});
 const node=()=>({dataset:{sharepennyTotal:'trip'},isConnected:true,textContent:'SharePenny',hasAttribute:name=>name==='data-sharepenny-total',setAttribute(){},removeAttribute(){}});
 let total=node();const root={querySelectorAll:()=>[total]},flush=()=>new Promise(setImmediate);
 try{
  response={totals:{INR:10000},expense_count:2};manager.fillTotals(root);await flush();pending();await flush();assert.match(total.textContent,/100\.00/);
  now=60000;total=node();manager.fillTotals(root);assert.match(total.textContent,/100\.00/,'no placeholder frame on returning Home');
  await flush();response={error:'Unavailable',kind:'network'};status=503;pending();await flush();assert.match(total.textContent,/100\.00/,'network failures retain the last known amount');
  manager.fillTotals(root);await flush();response={error:'Access ended',kind:'permission'};status=403;pending();await flush();assert.equal(total.textContent,'SharePenny');
  // An old in-flight request must not repopulate the cache after sign-out.
  status=200;response={totals:{INR:20000},expense_count:3};manager.fillTotals(root);await flush();manager.clear();pending();await flush();
  navigator.onLine=false;total=node();manager.fillTotals(root);assert.equal(total.textContent,'SharePenny');
 }finally{manager.clear();globalThis.fetch=originalFetch;Date.now=originalNow;if(originalNavigator)Object.defineProperty(globalThis,'navigator',originalNavigator);else delete globalThis.navigator;}
});

test('failed, redrawn and offline Home totals remain blank',async()=>{
 const originalFetch=globalThis.fetch,originalNavigator=Object.getOwnPropertyDescriptor(globalThis,'navigator');
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{onLine:true}});
 const store={user:{id:'one'},client:{auth:{getSession:async()=>({data:{session:{access_token:'synthetic'}}})}}};
 const manager=createSharePennyWorkspace({getStore:()=>store,dialogs:{},refresh(){},toast(){}});
 let finish,requests=0;
 const pending=new Promise(resolve=>{finish=resolve;});
 globalThis.fetch=()=>{requests++;return pending;};
 const node=(textContent='')=>({dataset:{sharepennyTotal:'trip'},isConnected:true,textContent,hasAttribute:name=>['data-sharepenny-total','data-home-sharepenny-total'].includes(name),removeAttribute(){}});
 let current=node();const root={querySelectorAll:()=>[current]},flush=()=>new Promise(setImmediate);
 try{
  manager.fillTotals(root);await flush();current.isConnected=false;current=node();manager.fillTotals(root);
  finish(Response.json({error:'Unavailable',kind:'network'},{status:503}));await flush();
  assert.equal(current.textContent,'');assert.equal(requests,1);
  current=node('Previous amount');manager.fillTotals(root);assert.equal(current.textContent,'');assert.equal(requests,1);
  manager.clear();navigator.onLine=false;current=node();manager.fillTotals(root);assert.equal(current.textContent,'');
 }finally{manager.clear();globalThis.fetch=originalFetch;if(originalNavigator)Object.defineProperty(globalThis,'navigator',originalNavigator);else delete globalThis.navigator;}
});
