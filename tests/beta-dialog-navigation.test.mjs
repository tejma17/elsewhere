import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {transform} from 'esbuild';
import {createPocketDialogNavigation} from '../beta/dialog-navigation.js';
import {betaDialogNavigationSource} from '../beta/build-dialog-navigation.mjs';

class Element {
 constructor(name,children=[]){this.name=name;this.childNodes=[];this.attrs=new Map();this.scrollTop=0;this.scrollLeft=0;this.dataset={};this.listeners=new Map();this.style={setProperty(){},removeProperty(){}};this.classList={add(){},remove(){}};this.open=false;this.replaceChildren(...children);}
 get firstElementChild(){return this.childNodes[0];}
 get parentElement(){return this.parentNode;}
 get attributes(){return [...this.attrs].map(([name,value])=>({name,value}));}
 setAttribute(name,value){this.attrs.set(name,String(value));}
 removeAttribute(name){this.attrs.delete(name);}
 getAttribute(name){return this.attrs.get(name);}
 replaceChildren(...nodes){for(const old of this.childNodes)old.parentNode=null;this.childNodes=nodes;for(const node of nodes)node.parentNode=this;}
 contains(node){return this===node||this.childNodes.some(child=>child.contains(node));}
 querySelectorAll(selector){const all=this.childNodes.flatMap(child=>[child,...child.querySelectorAll()]);return selector==='form'?all.filter(node=>node.name.endsWith('form')):all;}
 addEventListener(type,run){this.listeners.set(type,run);}
 dispatchEvent(event){this.listeners.get(event.type)?.(event);}
 showModal(){this.open=true;}
 close(){this.open=false;}
 get isConnected(){return this.root||Boolean(this.parentNode?.isConnected);}
 focus(options){this.focused=options;}
}
function fixture(){
 const modal=new Element('dialog');modal.root=true;
 const main=new Element('main');main.root=true;
 const document={activeElement:main,getElementById:id=>id==='main'?main:null,createElement:name=>new Element(name)};
 const chain=[{kind:'page',url:'/beta/trips/trip?tab=itinerary'}],calls=[];
 let state={cleanup:()=>{},focusBefore:main},controller;
 const navigation={
  async openDialog(id){calls.push(['open',id]);const from=chain.at(-1);chain.push({kind:'dialog',id,url:from.url});controller.sync({from,to:chain.at(-1),source:'dialog'});},
  async dismissDialogs(){calls.push(['dismiss']);const from=chain.at(-1);while(chain.at(-1).kind==='dialog')chain.pop();controller.sync({from,to:chain.at(-1),source:'dismiss'});},
  async back(){const from=chain.pop();controller.sync({from,to:chain.at(-1),source:'pop'});},
 };
 controller=createPocketDialogNavigation({modal,document,getLifecycle:()=>state,setLifecycle:next=>{state=next;},getNavigation:()=>navigation,frame:work=>work()});
 const show=(name,cleanup=()=>{})=>{
  const focusBefore=controller.beforePresent(),input=new Element(`${name}-input`),form=new Element(name,[input]);
  state={cleanup,focusBefore};modal.setAttribute('class',`sheet-${name}`);modal.setAttribute('style',`--sample:${name}`);modal.replaceChildren(form);modal.showModal();controller.mounted();document.activeElement=input;
  return {form,input};
 };
 return {modal,main,document,controller,navigation,calls,chain,show,get state(){return state;}};
}

test('native Back restores the actual parent draft, handlers, scroll, palette and focus without replaying or cleaning it',async()=>{
 const f=fixture();let parentCleanup=0,childCleanup=0,clicked=0;
 const parent=f.show('settings',()=>parentCleanup++);parent.input.value='unsaved group title';parent.input.onclick=()=>clicked++;parent.form.scrollTop=90;f.modal.scrollTop=12;
 await f.controller.settled();
 const child=f.show('currency',()=>childCleanup++);await f.controller.settled();
 assert.equal(parent.input.isConnected,false);assert.equal(f.controller.retains(parent.form),true);
 await f.navigation.back();
 assert.equal(f.modal.childNodes[0],parent.form);assert.equal(parent.input.value,'unsaved group title');parent.input.onclick();assert.equal(clicked,1);
 assert.equal(f.modal.getAttribute('class'),'sheet-settings');assert.equal(f.modal.getAttribute('style'),'--sample:settings');assert.equal(parent.form.scrollTop,90);assert.equal(f.modal.scrollTop,12);assert.deepEqual(parent.input.focused,{preventScroll:true});
 assert.equal(child.form.isConnected,false);assert.equal(childCleanup,1);assert.equal(parentCleanup,0);assert.equal(f.controller.depth,1);assert.equal(f.state.cleanup instanceof Function,true);
 await f.navigation.back();assert.equal(parentCleanup,1);assert.equal(f.controller.depth,0);assert.equal(f.modal.open,false);assert.equal(f.modal.childNodes.length,0);assert.deepEqual(f.main.focused,{preventScroll:true});
});

test('a parent at scroll zero does not inherit the child sheet scroll offset',async()=>{
 const f=fixture();f.show('parent');await f.controller.settled();f.show('child');f.modal.scrollTop=140;await f.controller.settled();
 await f.navigation.back();assert.equal(f.modal.scrollTop,0);
});

test('nested headers get one Back control while existing stay Back controls remain untouched',async()=>{
 const f=fixture();f.show('parent');await f.controller.settled();const child=f.show('child');await f.controller.settled();
 let button;const header={querySelector:()=>button,prepend:value=>{button=value;}};f.modal.querySelector=()=>header;
 f.controller.ready(child.form);assert.equal(button.dataset.pocketDialogBack,'');assert.equal(button.dataset.betaProfileBack,'');assert.equal(button.getAttribute('aria-label'),'Back');
 const first=button;f.controller.ready(child.form);assert.equal(button,first);await button.onclick();await new Promise(setImmediate);assert.equal(f.controller.depth,1);
 const stay=f.show('stay');await f.controller.settled();button={existingStay:true};f.controller.ready(stay.form);assert.deepEqual(button,{existingStay:true});
});

test('restored forms receive a lifecycle event for their original map owner',async()=>{
 const f=fixture();const parent=f.show('parentform');let restored=0;parent.form.addEventListener('pocket-dialog-restored',()=>restored++);await f.controller.settled();
 f.show('child');await f.controller.settled();await f.navigation.back();assert.equal(restored,1);
});

test('X, Cancel and native close clean every retained layer once and remove all dialog history',async()=>{
 const f=fixture(),cleaned=[];
 f.show('upload',()=>cleaned.push('upload'));await f.controller.settled();f.show('file',()=>cleaned.push('file'));await f.controller.settled();
 f.modal.close();f.controller.closed();f.controller.closed();await f.controller.settled();
 assert.deepEqual(cleaned,['file','upload']);assert.equal(f.calls.filter(([name])=>name==='dismiss').length,1);assert.equal(f.chain.length,1);assert.equal(f.modal.childNodes.length,0);
});

test('Escape dismisses layers rather than letting a second native close race the next sheet',async()=>{
 const f=fixture();let prevented=false,cleaned=0;f.show('details',()=>cleaned++);await f.controller.settled();
 f.modal.listeners.get('cancel')({preventDefault(){prevented=true;}});await f.controller.settled();
 assert.equal(prevented,true);assert.equal(cleaned,1);assert.equal(f.chain.length,1);
});

test('swiping a child returns to its retained parent, then swiping the parent removes its history once',async()=>{
 const original=globalThis.matchMedia;globalThis.matchMedia=()=>({matches:true});
 try{
  const f=fixture(),cleaned=[],parent=f.show('parent',()=>cleaned.push('parent'));parent.input.value='draft';await f.controller.settled();
  const child=f.show('child',()=>cleaned.push('child'));await f.controller.settled();
  const swipe=target=>{
   f.modal.dispatchEvent({type:'touchstart',target,touches:[{identifier:0,clientX:20,clientY:20}]});
   f.modal.dispatchEvent({type:'touchmove',target,cancelable:true,preventDefault(){},touches:[{identifier:0,clientX:20,clientY:120}]});
   f.modal.dispatchEvent({type:'touchend'});
  };
  swipe(child.input);await f.controller.settled();assert.equal(f.controller.depth,1);assert.equal(f.modal.firstElementChild,parent.form);assert.equal(parent.input.value,'draft');assert.deepEqual(cleaned,['child']);
  swipe(parent.input);await f.controller.settled();assert.equal(f.controller.depth,0);assert.equal(f.modal.open,false);assert.equal(f.chain.length,1);assert.deepEqual(cleaned,['child','parent']);
 }finally{if(original)globalThis.matchMedia=original;else delete globalThis.matchMedia;}
});

test('a queued close followed immediately by another sheet cannot clear or dismiss that newer sheet',async()=>{
 const f=fixture(),cleaned=[];f.show('old',()=>cleaned.push('old'));await f.controller.settled();
 f.modal.close();const next=f.show('new',()=>cleaned.push('new'));f.controller.closed();await f.controller.settled();
 assert.deepEqual(cleaned,['old']);assert.equal(f.modal.open,true);assert.equal(f.modal.childNodes[0],next.form);assert.equal(f.chain.at(-1).kind,'dialog');assert.equal(f.controller.depth,1);assert.equal(f.chain.filter(layer=>layer.kind==='dialog').length,1);
});

test('page navigation disposes DOM without adding an extra Back movement, including a pending dialog push',async()=>{
 const f=fixture();let cleaned=0;const first=f.show('busy',()=>cleaned++);
 await f.controller.closeForNavigation();
 assert.equal(cleaned,1);assert.equal(first.form.isConnected,false);assert.equal(f.modal.open,false);assert.deepEqual(f.calls,[]);assert.equal(f.controller.depth,0);
 f.show('again',()=>cleaned++);await f.controller.settled();const calls=f.calls.length;await f.controller.closeForNavigation();
 assert.equal(f.calls.length,calls);assert.equal(cleaned,2);
});

test('explicit return-to-draft uses the retained parent and invokes fallback only for a direct-entry screen',async()=>{
 const f=fixture();let fallback=0;const draft=f.show('draft');await f.controller.settled();
 f.controller.backOr(()=>fallback++);assert.equal(fallback,1);
 f.show('review');await f.controller.settled();await f.controller.backOr(()=>fallback++);
 assert.equal(fallback,1);assert.equal(f.modal.childNodes[0],draft.form);assert.equal(f.controller.depth,1);
});

test('Forward to disposed dialogs does not replay submit, upload or viewer callbacks',async()=>{
 const f=fixture();let cleaned=0;f.show('preview',()=>cleaned++);await f.controller.settled();await f.navigation.back();
 f.chain.push({kind:'dialog',url:f.chain[0].url,id:'disposed'});f.controller.sync({from:f.chain[0],to:f.chain.at(-1),source:'pop'});await f.controller.settled();
 assert.equal(cleaned,1);assert.equal(f.modal.open,false);assert.equal(f.chain.length,1);
});

test('adapter hooks lifecycle only in beta and preserves original submit and permission checks',async()=>{
 const source=await readFile(new URL('../public/js/dialogs.js',import.meta.url),'utf8'),adapted=betaDialogNavigationSource(source,'/beta/dialog-navigation.js');
 assert.match(adapted,/pocketDialogs\.beforePresent\(\)/);assert.match(adapted,/modal\.onclose = \(\) => pocketDialogs\.closed\(\)/);assert.match(adapted,/pocketDialogs\.mounted\(\);\s*onMount\?\.\(form\)/);
 assert.match(adapted,/if \(!form\.isConnected\) return/);assert.match(adapted,/applyTripRoleControls\(form,ctx\.snapshot\(\),ctx\.store\.user\)/);assert.match(adapted,/await submit\?\.\(form\)/);assert.match(adapted,/pocketDialogs\.retains\(form\)/);assert.match(adapted,/edit-original-plan'\)\.onclick=\(\)=>pocketDialogs\.backOr\(back\)/);
 assert.doesNotMatch(source,/pocketDialogs|createPocketDialogNavigation/);
 const result=await transform(adapted,{loader:'js'});assert.equal(result.warnings.length,0);
 assert.throws(()=>betaDialogNavigationSource('', '/beta/dialog-navigation.js'),/needs review/);
 const actions=await readFile(new URL('../beta/actions.js',import.meta.url),'utf8');assert.match(actions,/back\.onclick=\(\)=>void backPocketDialog\(\)/);assert.doesNotMatch(actions,/back\.dataset\.action='pocket-day-stays'/);
});
