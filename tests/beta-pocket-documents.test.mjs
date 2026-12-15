import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {build,transform} from 'esbuild';
import {documentPinchFrame,installDocumentPinch} from '../beta/document-pinch.js';
import {refinePocketDocumentDialog,mountPocketDocumentDialogs} from '../beta/pocket-documents.js';

function pinchFixture({zoom=1,min=.25,max=4}={}){
 const handlers=new Map(),frames=new Map(),classes=new Set(),commits=[];let id=0;
 const surface={style:{transform:'',transformOrigin:'',willChange:''},getBoundingClientRect:()=>({left:10,top:20})};
 const win={requestAnimationFrame(fn){frames.set(++id,fn);return id;},cancelAnimationFrame(key){frames.delete(key);}};
 const scroll={ownerDocument:{defaultView:win},scrollLeft:30,scrollTop:50,classList:{add:name=>classes.add(name),remove:name=>classes.delete(name)},
  addEventListener(name,fn,options){handlers.set(name,{fn,options});},removeEventListener(name,fn){if(handlers.get(name)?.fn===fn)handlers.delete(name);}};
 const controller=installDocumentPinch(scroll,{getSurface:()=>surface,getZoom:()=>zoom,setZoom(value,options){zoom=value;commits.push({value,options});},min,max});
 const fire=(name,touches=[],extra={})=>{let prevented=false;const event={touches,cancelable:true,preventDefault(){prevented=true;},...extra};handlers.get(name)?.fn(event);return prevented;};
 const flush=()=>{for(const [key,fn]of frames){frames.delete(key);fn();}};
 return{controller,handlers,frames,classes,commits,scroll,surface,fire,flush,get zoom(){return zoom;}};
}
const touch=(identifier,clientX,clientY)=>({identifier,clientX,clientY});

test('a document pinch previews locally, renders once on release, and leaves one-finger page scrolling alone',()=>{
 const f=pinchFixture();
 assert.equal(f.fire('touchstart',[touch(1,40,80)]),false);
 assert.equal(f.fire('touchmove',[touch(1,45,90)]),false);
 assert.equal(f.fire('touchstart',[touch(1,40,80),touch(2,140,80)]),true);
 assert.equal(f.classes.has('pocket-document-pinching'),true);
 assert.equal(f.fire('touchmove',[touch(2,210,100),touch(1,10,100)]),true);
 assert.equal(f.commits.length,0,'moving fingers must not rerender PDF pages');
 f.flush();
 assert.equal(f.surface.style.transform,'translate(-60px,-40px) scale(2)');
 assert.equal(f.fire('touchend',[]),true);
 assert.equal(f.commits.length,1);assert.equal(f.zoom,2);
 assert.deepEqual(f.commits[0].options,{anchor:{x:90,y:80}});
 assert.equal(f.scroll.scrollLeft,10);assert.equal(f.scroll.scrollTop,30,'centroid movement pans the zoomed document');
 assert.equal(f.surface.style.transform,'');assert.equal(f.surface.style.willChange,'');assert.equal(f.classes.size,0);
 f.controller.destroy();assert.equal(f.handlers.size,0);
});

test('zoom limits, tracked touch identities, repeated pinches and remaining fingers stay within the reader',()=>{
 const f=pinchFixture({zoom:2,max:2.5});
 f.fire('touchstart',[touch(1,0,0),touch(2,100,0)]);
 f.fire('touchmove',[touch(3,500,500),touch(2,1000,0),touch(1,0,0)]);f.flush();
 assert.match(f.surface.style.transform,/scale\(1\.25\)/);
 f.fire('touchend',[touch(1,0,0)]);assert.equal(f.zoom,2.5);assert.equal(f.commits.length,1);
 assert.equal(f.fire('touchmove',[touch(1,0,10)]),true,'do not hand a half-finished pinch to page scrolling');
 f.fire('touchend',[]);assert.equal(f.fire('touchmove',[touch(1,0,10)]),false);
 f.fire('touchstart',[touch(4,0,0),touch(5,100,0)]);
 f.fire('touchmove',[touch(4,0,0),touch(5,1,0)]);f.fire('touchend',[]);
 assert.equal(f.zoom,.25);assert.equal(f.commits.length,2);
 f.controller.destroy();
});

test('cancelling or closing a pinching document removes transforms and pending work without committing',()=>{
 for(const close of [false,true]){
  const f=pinchFixture();f.surface.style.transform='translateX(2px)';
  f.fire('touchstart',[touch(1,0,0),touch(2,100,0)]);
  f.fire('touchmove',[touch(1,0,0),touch(2,150,0)]);assert.equal(f.frames.size,1);
  if(close)f.controller.destroy();else f.fire('touchcancel',[]);
  f.flush();assert.equal(f.commits.length,0);assert.equal(f.surface.style.transform,'translateX(2px)');assert.equal(f.frames.size,0);assert.equal(f.classes.size,0);
  f.controller.destroy();assert.equal(f.handlers.size,0);
 }
});

test('a second pinch starts while one finger remains down after the first pinch',()=>{
 const f=pinchFixture();
 f.fire('touchstart',[touch(1,0,100),touch(2,100,100)]);
 f.fire('touchmove',[touch(1,0,100),touch(2,200,100)]);f.flush();
 f.fire('touchend',[touch(1,0,100)]);
 assert.equal(f.zoom,2);assert.equal(f.commits.length,1);
 assert.equal(f.fire('touchmove',[touch(1,10,100)]),true,'the lone remaining finger must not pan the page');
 f.fire('touchstart',[touch(1,10,100),touch(3,110,100)]);
 assert.equal(f.fire('touchmove',[touch(1,10,100),touch(3,160,100)]),true);
 f.flush();assert.match(f.surface.style.transform,/scale\(1\.5\)/,'the replacement finger starts a live preview');
 assert.equal(f.commits.length,1,'previewing the second pinch must not rerender');
 f.fire('touchend',[touch(1,10,100)]);
 assert.equal(f.zoom,3);assert.equal(f.commits.length,2);
 assert.equal(f.fire('touchmove',[touch(1,20,100)]),true,'one-finger suppression resumes after the new pinch');
 f.fire('touchend',[]);assert.equal(f.fire('touchmove',[touch(4,0,0)]),false);
 f.controller.destroy();
});

test('trackpad pinch is reader-local and ordinary wheel scrolling remains native',()=>{
 const f=pinchFixture({max:2.5});
 assert.equal(f.fire('wheel',[],{deltaY:-500,ctrlKey:false}),false);assert.equal(f.commits.length,0);
 assert.equal(f.fire('wheel',[],{deltaY:-500,ctrlKey:true,clientX:80,clientY:120}),true);
 assert.equal(f.zoom,2.5);assert.deepEqual(f.commits[0].options,{anchor:{x:80,y:120}});
 assert.equal(f.fire('gesturestart'),true);f.controller.destroy();
 const frame=documentPinchFrame({zoom:1,distance:100,x:50,y:50,originX:40,originY:30},{distance:100,x:50,y:50});
 assert.deepEqual(frame,{zoom:1,scale:1,x:0,y:0});
});

function modalFixture({reader=false,title='Upload document',beta=true}={}){
 const classes=new Set(reader?['document-viewer-modal']:[]),events=new Map(),attributes=new Map(),downloads=[];let selections=0,observers=0;
 const name={disabled:false,readOnly:false,matches:selector=>selector==='input[name="filename"]',select(){selections++;}};
 const icon={nodeName:'svg'},download={classList:{add(){}},attributes:{download:'Flight.pdf',href:'blob:private-local-copy'},querySelector:()=>icon,
  getAttribute(key){return this.attributes[key];},setAttribute(key,value){attributes.set(key,value);},replaceChildren(){this.children=[];},append(value){this.children.push(value);}};
 let moved=false;
 const actions={prepend(node){assert.equal(node,download);moved=true;downloads.push(node);}};
 const doc={documentElement:{hasAttribute:()=>beta},defaultView:{MutationObserver:class{constructor(update){this.update=update;observers++;}observe(){}}},createTextNode:value=>({textContent:value}),querySelector:()=>modal};
 const modal={ownerDocument:doc,classList:{contains:name=>classes.has(name),toggle(name,value){if(value)classes.add(name);else classes.delete(name);}},
  querySelector(selector){return selector==='input[name="filename"]'?reader?null:name:selector==='#modal-title'?{textContent:title}:selector==='.dialog-content > a[download]'?!moved&&reader?download:null:selector==='.modal-actions'?actions:null;},
  addEventListener(name,fn){events.set(name,fn);}};
 return{doc,modal,name,download,events,classes,downloads,attributes,get selections(){return selections;},get observers(){return observers;},set beta(value){beta=value;}};
}

test('document footer moves the original authenticated download without replacing its private URL or actions',()=>{
 const f=modalFixture({reader:true});refinePocketDocumentDialog(f.modal);refinePocketDocumentDialog(f.modal);
 assert.equal(f.classes.has('pocket-document-dialog'),true);assert.equal(f.downloads.length,1);
 assert.equal(f.downloads[0],f.download);assert.equal(f.download.getAttribute('href'),'blob:private-local-copy');
 assert.equal(f.attributes.get('aria-label'),'Download Flight.pdf');assert.equal(f.download.children[0].nodeName,'svg');assert.equal(f.download.children[1].textContent,'Download');
 const publicView=modalFixture({reader:true,beta:false});refinePocketDocumentDialog(publicView.modal);assert.equal(publicView.downloads.length,0);
});

test('document readers remove only the redundant footer Close action and preserve the header cross',()=>{
 const f=modalFixture({reader:true}),query=f.modal.querySelector;
 let footerRemoved=false;
 const headerCross={dataset:{action:'close-modal'},remove(){throw Error('The header close control must remain');}};
 const footerClose={dataset:{action:'close-modal'},remove(){footerRemoved=true;}};
 f.modal.querySelector=selector=>selector==='.modal-actions > [data-action="close-modal"]'?footerRemoved?null:footerClose:selector==='.modal-header [data-action="close-modal"]'?headerCross:query(selector);
 refinePocketDocumentDialog(f.modal);refinePocketDocumentDialog(f.modal);
 assert.equal(footerRemoved,true);assert.equal(f.modal.querySelector('.modal-header [data-action="close-modal"]'),headerCross);
 assert.equal(f.downloads[0],f.download,'the original Download node remains in the footer');
});

test('upload name selection is beta-only, installs once, and does not select locked upload fields',()=>{
 const f=modalFixture();mountPocketDocumentDialogs(f.doc);mountPocketDocumentDialogs(f.doc);
 assert.equal(f.observers,1);assert.equal(f.classes.has('pocket-document-editor'),true);
 f.events.get('focusin')({target:f.name});f.events.get('click')({target:f.name});assert.equal(f.selections,2);
 f.name.disabled=true;f.events.get('click')({target:f.name});assert.equal(f.selections,2);
 f.name.disabled=false;f.name.readOnly=true;f.events.get('focusin')({target:f.name});assert.equal(f.selections,2);
 f.name.readOnly=false;f.beta=false;f.events.get('click')({target:f.name});assert.equal(f.selections,2);
});

test('document presentation compiles as scoped beta assets and wrapper retains the production viewers',async()=>{
 const css=await readFile(new URL('../beta/pocket-documents.css',import.meta.url),'utf8');
 assert.equal((await transform(css,{loader:'css',target:'es2022',minify:true})).warnings.length,0);
 assert.match(css,/#modal\.pocket-document-dialog\[open\]\{inset:auto 0 0/);
 assert.match(css,/button\[type=submit\]\{background:var\(--p-accent\)/);
 assert.match(css,/touch-action:pan-x pan-y/);
 assert.match(css,/\.modal-actions\{display:flex;flex-direction:row;/);
 assert.match(css,/\.modal-actions>\.btn\{[^}]*flex:1;width:auto;min-width:0;min-height:44px/);
 assert.match(css,/\.modal-actions>\.spacer\{display:none\}/);
 const result=await build({entryPoints:[new URL('../beta/document-viewers.js',import.meta.url).pathname],bundle:true,format:'esm',platform:'browser',write:false,external:['/vendor/*']});
 assert.equal(result.errors.length,0);
});
