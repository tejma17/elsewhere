import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {openPocketItinerarySharing} from '../beta/itinerary-sharing.js';

const origin='https://elsewhere.test',slug='coast-AbCdEfGh12345678';
const sample=role=>({trip:{id:'trip',name:'Coast <weekend>',archived:false},participants:[{user_id:'member',active:true,role:role||'user'}],invite:{code:'PRIVATE-INVITE'},documents:[{filename:'PRIVATE-FILE'}],expenses:[{title:'PRIVATE-EXPENSE'}]});
class Element {
 constructor(){this.handlers=new Map();this.attrs=new Map();this.isConnected=true;this.disabled=false;this.hidden=false;this.checked=true;this.classList={add(){},toggle(){}};}
 addEventListener(name,fn){this.handlers.set(name,fn);}
 setAttribute(name,value){this.attrs.set(name,String(value));}
 removeAttribute(name){this.attrs.delete(name);}
 focus(){this.focused=true;}
 select(){this.selected=true;}
 async fire(name='click',extra={}){return this.handlers.get(name)?.({currentTarget:this,target:this,preventDefault(){this.prevented=true;},...extra});}
}
function mountedForm(){
 const nodes=new Map();
 for(const name of ['pocket-share-link-tab','pocket-share-pdf-tab','pocket-share-link-panel','pocket-share-pdf-panel','pocket-pdf-stays','pocket-pdf-transport','pocket-share-export','pocket-share-export-status','itinerary-share-status'])nodes.set('#'+name,new Element());
 const tabs=['link','pdf'].map(name=>nodes.get(`#pocket-share-${name}-tab`));
 tabs.forEach((tab,index)=>{tab.dataset={pocketShareTab:index?'pdf':'link'};tab.id=`pocket-share-${index?'pdf':'link'}-tab`;tab.tabIndex=index?-1:0;tab.setAttribute('aria-selected',String(!index));});
 nodes.get('#pocket-share-pdf-panel').hidden=true;
 const host={html:'',set innerHTML(value){this.html=value;for(const match of value.matchAll(/id="([^"]+)"/g))nodes.set('#'+match[1],new Element());},querySelector:selector=>selector==='input'?nodes.get('#share-trip-url'):nodes.get(selector)};
 nodes.set('#itinerary-share-controls',host);
 const form={closest:()=>({classList:{add(){}}}),querySelector:selector=>nodes.get(selector),querySelectorAll:selector=>selector==='[data-pocket-share-tab]'?tabs:[]};
 return{form,nodes,tabs,host};
}
async function browser(fn){
 const before=new Map(['location','navigator'].map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)]));
 Object.defineProperty(globalThis,'location',{configurable:true,value:{origin}});
 const copied=[];Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:async value=>copied.push(value)}}});
 try{await fn({copied});}finally{for(const[name,value]of before){if(value)Object.defineProperty(globalThis,name,value);else delete globalThis[name];}}
}
async function open({snapshot=sample(),exportPdf=async()=>{},state={enabled:true,slug,token:'a'.repeat(64)},rpc,storeFlags={}}={}){
 const mounted=mountedForm(),calls=[],presentations=[];
 const dialogs={present:async options=>{presentations.push(options);options.onMount(mounted.form);},confirm:async(...args)=>{await args[2]();}};
 const store={user:{id:'member'},...storeFlags,rpc:async(name,args)=>{calls.push({name,args});return rpc?rpc(name,args):state;}};
 await openPocketItinerarySharing({store,snapshot,dialogs,toast(){},exportPdf});
 return {...mounted,calls,presentations,dialogs,store};
}

test('beta shares through one modal with only read-only and PDF tabs, keeping reader privacy and one link input',()=>browser(async({copied})=>{
 let exported=0;const ui=await open({exportPdf:async()=>exported++}),options=ui.presentations[0];
 assert.equal(options.title,'Share itinerary');assert.equal(options.description,'Coast &lt;weekend&gt;');assert.equal(options.actions,'');
 assert.equal((options.body.match(/role="tab"/g)||[]).length,2);assert.equal((options.body.match(/role="tabpanel"/g)||[]).length,2);
 assert.match(options.body,/Read-only link/);assert.match(options.body,/Export PDF/);assert.match(options.body,/id="pocket-pdf-stays" checked/);assert.match(options.body,/id="pocket-pdf-transport" checked/);
 assert.equal((ui.host.html.match(/<input /g)||[]).length,1);assert.match(ui.host.html,/View only the itinerary and map/);assert.match(ui.host.html,/Documents, expenses and participant details stay private/);
 assert.doesNotMatch(options.body+ui.host.html,/PRIVATE-|Invite with code|share-code-tab|Preview read-only itinerary|share-export-pdf/);
 await ui.tabs[1].fire();await ui.tabs[0].fire();assert.equal(exported,0);assert.equal(ui.presentations.length,1);assert.equal(ui.calls.length,1);
 await ui.nodes.get('#copy-itinerary-link').fire();assert.deepEqual(copied,[`${origin}/s/${slug}`]);
}));
test('PDF options survive tab changes and each export receives only the selected flags, without mutating the trip',()=>browser(async()=>{
 const snapshot=sample(),before=JSON.stringify(snapshot),choices=[];
 const ui=await open({snapshot,exportPdf:async options=>choices.push(options)});
 await ui.tabs[1].fire();await ui.nodes.get('#pocket-share-export').fire();
 assert.deepEqual(choices,[{includeStays:true,includeTransport:true}]);
 ui.nodes.get('#pocket-pdf-stays').checked=false;await ui.tabs[0].fire();await ui.tabs[1].fire();await ui.nodes.get('#pocket-share-export').fire();
 ui.nodes.get('#pocket-pdf-transport').checked=false;await ui.nodes.get('#pocket-share-export').fire();
 assert.deepEqual(choices.slice(1),[{includeStays:false,includeTransport:true},{includeStays:false,includeTransport:false}]);assert.equal(JSON.stringify(snapshot),before);
 const second=await open();assert.equal(second.nodes.get('#pocket-pdf-stays').checked,true);assert.equal(second.nodes.get('#pocket-pdf-transport').checked,true);
}));
test('tabs have roving focus and keyboard navigation changes only the visible panel',()=>browser(async()=>{
 const ui=await open(),link=ui.nodes.get('#pocket-share-link-panel'),pdf=ui.nodes.get('#pocket-share-pdf-panel');
 assert.equal(pdf.hidden,true);await ui.tabs[0].fire('keydown',{key:'ArrowRight'});
 assert.equal(link.hidden,true);assert.equal(pdf.hidden,false);assert.equal(ui.tabs[0].tabIndex,-1);assert.equal(ui.tabs[1].tabIndex,0);assert.equal(ui.tabs[1].attrs.get('aria-selected'),'true');assert.equal(ui.tabs[1].focused,true);
 await ui.tabs[1].fire('keydown',{key:'Home'});assert.equal(link.hidden,false);assert.equal(pdf.hidden,true);
 await ui.tabs[0].fire('keydown',{key:'End'});assert.equal(pdf.hidden,false);
 await ui.tabs[1].fire('keydown',{key:'ArrowRight'});assert.equal(link.hidden,false);
 await ui.tabs[0].fire('keydown',{key:'ArrowLeft'});assert.equal(pdf.hidden,false);assert.equal(ui.presentations.length,1);
}));
test('export disables repeat activation, freezes choices for the active export and restores after cancellation/errors',()=>browser(async()=>{
 let finish;const ui=await open({exportPdf:()=>new Promise(resolve=>{finish=resolve;})}),button=ui.nodes.get('#pocket-share-export'),status=ui.nodes.get('#pocket-share-export-status');
 const pending=button.fire();assert.equal(button.disabled,true);assert.equal(button.attrs.get('aria-busy'),'true');assert.match(status.textContent,/Preparing/);
 await button.fire();finish();await pending;assert.equal(button.disabled,false);assert.equal(button.attrs.has('aria-busy'),false);assert.equal(status.textContent,'Your PDF is ready.');
 for(const error of [new DOMException('Cancelled','AbortError'),new Error('PDF could not be saved.')]){
  const failed=await open({exportPdf:async()=>{throw error;}}),control=failed.nodes.get('#pocket-share-export'),message=failed.nodes.get('#pocket-share-export-status');
  await control.fire();assert.equal(control.disabled,false);assert.equal(control.attrs.has('aria-busy'),false);
  assert.equal(message.hidden,error.name==='AbortError');if(error.name!=='AbortError')assert.equal(message.textContent,error.message);
 }
}));
test('closing while export is pending does not update the dismissed modal',()=>browser(async()=>{
 let finish;const ui=await open({exportPdf:()=>new Promise(resolve=>{finish=resolve;})}),button=ui.nodes.get('#pocket-share-export'),status=ui.nodes.get('#pocket-share-export-status');
 const pending=button.fire();ui.presentations[0].onClose();finish();await pending;assert.equal(status.textContent,'Preparing your PDF…');
}));
test('local, demo and offline trips keep PDF choices available without making link RPCs or exposing a URL',()=>browser(async()=>{
 for(const scenario of ['local','demo','offline']){
  navigator.onLine=scenario!=='offline';const choices=[];
  const ui=await open({storeFlags:scenario==='offline'?{}:{[scenario]:true},exportPdf:async flags=>choices.push(flags),rpc:()=>{throw Error('No network link request is allowed');}});
  assert.equal(ui.calls.length,0);assert.equal(ui.presentations.length,1);assert.equal(ui.presentations[0].description,'Coast &lt;weekend&gt;');
  assert.match(ui.presentations[0].body,scenario==='offline'?/Reconnect to share/:/Save this trip to your account/);
  assert.doesNotMatch(ui.presentations[0].body,/share-trip-url|\/s\/|PRIVATE-|id="(?:enable|disable|rotate)-itinerary-link"/);
  assert.equal(ui.tabs[0].attrs.get('aria-selected'),'true');await ui.tabs[1].fire();
  ui.nodes.get('#pocket-pdf-stays').checked=false;await ui.nodes.get('#pocket-share-export').fire();
  assert.deepEqual(choices,[{includeStays:false,includeTransport:true}]);assert.equal(ui.calls.length,0);
 }
}));
test('connected share lookup errors stay visible to the caller instead of silently granting or replacing access',()=>browser(async()=>{
 await assert.rejects(open({rpc:async()=>{throw Error('Read-only sharing is unavailable.');}}),/Read-only sharing is unavailable/);
}));
test('existing administrator link controls stay authoritative while members cannot enable, replace or disable links',()=>browser(async()=>{
 const member=await open({state:{enabled:false}});assert.doesNotMatch(member.host.html,/id="(?:enable|disable|rotate)-itinerary-link"/);assert.equal(member.calls.length,1);
 let state={enabled:true,slug,token:'b'.repeat(64)};
 const admin=await open({snapshot:sample('admin'),rpc:async(_name,args)=>{if(args.p_enabled!==undefined)state={...state,enabled:args.p_enabled};return state;}});
 assert.match(admin.host.html,/id="disable-itinerary-link"/);assert.match(admin.host.html,/id="rotate-itinerary-link"/);
 await admin.nodes.get('#disable-itinerary-link').fire();assert.equal(admin.calls.at(-1).args.p_enabled,false);assert.match(admin.host.html,/id="enable-itinerary-link"/);
 await admin.nodes.get('#enable-itinerary-link').fire();assert.equal(admin.calls.at(-1).args.p_enabled,true);
 await admin.nodes.get('#rotate-itinerary-link').fire();assert.ok(admin.calls.some(call=>call.args.p_rotate===true));assert.equal(admin.presentations.length,2);assert.equal((admin.presentations[1].body.match(/role="tab"/g)||[]).length,2);
}));
test('PDF sharing styles remain beta-scoped, theme-driven and fit narrow tab labels',async()=>{
 const css=await readFile(new URL('../beta/itinerary-sharing.css',import.meta.url),'utf8');
 assert.doesNotMatch(css,/#[\da-f]{3,8}\b|rgba?\(/i);assert.match(css,/grid-template-columns:minmax\(0,1fr\) minmax\(0,1fr\)/);assert.match(css,/:focus-visible/);assert.match(css,/\[hidden\]\{display:none\}/);
 for(const rule of css.split('}').filter(rule=>rule.includes('{')&&!rule.trim().startsWith('/*')&&!rule.trim().startsWith('@media')))assert.match(rule,/html\[data-journey-beta\]\[data-pocket-beta\] #modal\.pocket-share-modal/);
});
