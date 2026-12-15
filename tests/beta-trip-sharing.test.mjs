import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {openMemberTripSharing} from '../beta/trip-sharing.js';
import {handleBetaAction} from '../beta/actions.js';

const trip='11111111-1111-4111-8111-111111111111';
const snapshot={trip:{id:trip,name:'Coast <weekend>',archived:false},invite:{code:'SECRET-CODE'},expenses:[{title:'PRIVATE-EXPENSE'}],participants:[{display_name:'PRIVATE-PERSON'}],share:{token:'PRIVATE-TOKEN'}};
const origin='https://elsewhere.web.app';
function mountedForm(){
 const handlers=new Map(),controls=new Map();
 for(const id of ['member-trip-url','member-trip-status','copy-member-trip-link','share-member-trip-link'])controls.set('#'+id,{isConnected:true,disabled:false,hidden:true,classList:{toggle(){}},addEventListener(name,fn){handlers.set(id+':'+name,fn);},select(){this.selected=true;},focus(){this.focused=true;}});
 return {controls,handlers,form:{closest:()=>({classList:{add(){}}}),querySelector:selector=>controls.get(selector)}};
}
async function withBrowser(fn){
 const before=new Map(['location','navigator'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 Object.defineProperty(globalThis,'location',{configurable:true,value:{origin}});
 const copied=[],shared=[];
 const nav={clipboard:{writeText:async value=>copied.push(value)},share:async value=>shared.push(value)};
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:nav});
 try{await fn({nav,copied,shared});}finally{for(const[key,value]of before){if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key];}}
}
test('header trip link does not create a reader link, expose a code or change the snapshot',()=>withBrowser(async()=>{
 let options;const before=JSON.stringify(snapshot);
 await openMemberTripSharing({store:{rpc(){throw Error('No sharing RPC is allowed');}},snapshot,dialogs:{present:async value=>{options=value;}}});
 assert.equal(options.title,'Trip link');assert.equal(options.description,'Coast &lt;weekend&gt;');
 assert.match(options.body,new RegExp(`/trips/${trip}\\?join=1`));
 assert.match(options.body,/Already joined\?/);assert.match(options.body,/joining code/);assert.match(options.body,/does not grant access/);
 assert.doesNotMatch(options.body,/SECRET-CODE|PRIVATE-|\/s\/|\/join\?code=|itinerary#/);
 assert.equal(JSON.stringify(snapshot),before);
}));
test('copy/native share preserve the exact member route and cancelled sharing leaves the dialog usable',()=>withBrowser(async({nav,copied,shared})=>{
 const mounted=mountedForm();let options;
 await openMemberTripSharing({store:{},snapshot,dialogs:{present:async value=>{options=value;value.onMount(mounted.form);}}});
 const click=async id=>mounted.handlers.get(id+':click')({currentTarget:mounted.controls.get('#'+id)});
 await click('copy-member-trip-link');assert.deepEqual(copied,[`${origin}/trips/${trip}?join=1`]);
 await click('share-member-trip-link');assert.equal(shared[0].url,copied[0]);assert.doesNotMatch(JSON.stringify(shared),/SECRET-CODE|PRIVATE-/);
 nav.share=async()=>{throw new DOMException('Cancelled','AbortError');};
 await click('share-member-trip-link');assert.equal(mounted.controls.get('#share-member-trip-link').disabled,false);
 delete nav.share;await click('share-member-trip-link');assert.equal(copied.length,2);
 nav.clipboard.writeText=async()=>{throw Error('Denied');};await click('copy-member-trip-link');assert.equal(mounted.controls.get('#member-trip-url').selected,true);
}));
test('local or demo trips cannot produce a connected member link',()=>withBrowser(async()=>{
 for(const flag of ['local','demo'])await assert.rejects(openMemberTripSharing({store:{[flag]:true},snapshot,dialogs:{present(){throw Error('Must not present');}}}),/Save this trip/);
}));
test('header and itinerary controls keep distinct accessible names and icons without visible captions',async()=>{
 const views=await readFile(new URL('../beta/views.js',import.meta.url),'utf8');
 assert.match(views,/data-action="beta-share-trip" aria-label="Trip link" title="Share member trip link">\$\{glyph\('share'\)\}<\/button>/);
 assert.match(views,/action\(glyph\('share'\),'beta-share','aria-label="Share itinerary" title="Share read-only itinerary"/);
 assert.doesNotMatch(views,/<span>Trip link<\/span>|glyph\('share'\)\} Share itinerary/);
 const mobile=await readFile(new URL('../beta/mobile-itinerary.js',import.meta.url),'utf8');
 assert.match(mobile,/copy\.setAttribute\('aria-label',label\)/);assert.match(mobile,/:'Share itinerary'/);
 assert.match(mobile,/:icon\('share'\);/);assert.doesNotMatch(mobile,/pocket-itinerary-share-label/);
});
test('header action is isolated from read-only sharing and restores busy controls on errors',()=>withBrowser(async()=>{
 const source={disabled:false,isConnected:true,setAttribute(){},removeAttribute(){}},toasts=[];let presented=0;
 const store={rpc(){throw Error('Header must not enable itinerary sharing');}};
 assert.equal(await handleBetaAction({action:'beta-share-trip',snapshot,store,source,dialogs:{present:async()=>{presented++;}},toast:(...args)=>toasts.push(args)}),true);
 assert.equal(presented,1);assert.equal(toasts.length,0);assert.equal(source.disabled,false);
 await handleBetaAction({action:'beta-share-trip',snapshot,store,source,dialogs:{present:async()=>{throw Error('Failed');}},toast:(...args)=>toasts.push(args)});
 assert.equal(source.disabled,false);assert.equal(toasts.length,1);
}));
