import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {transform} from 'esbuild';
import {fourTabWindow,syncFourTabWindow} from '../public/js/four-tab-window.js';

test('four whole tabs fit phone and preview widths, including the final seven-tab window',()=>{
 for(const width of [288,296,304,356,366,406]){
  const gap=3,cell=(width-3*gap)/4;
  assert.equal(4*cell+3*gap,width);
  assert.ok(4*(cell+gap)>width,'the fifth tab starts outside the scrollport, with no partial peek');
  for(let activeIndex=0;activeIndex<7;activeIndex++){
   const window=fourTabWindow({width,count:7,activeIndex});
   assert.equal(window.last-window.first+1,4);
   assert.ok(window.first<=activeIndex&&window.last>=activeIndex);
   assert.equal(window.step,cell+gap);
   assert.equal(window.left,window.first*(cell+gap));
   assert.ok(window.left<=3*(cell+gap));
  }
  assert.equal(fourTabWindow({width,count:7,activeIndex:6}).first,3);
 }
});

test('selection shifts only when hidden; fractional restoration settles on whole tab boundaries',()=>{
 const width=366,step=(width+3)/4;
 assert.equal(fourTabWindow({width,count:7,scrollLeft:step,activeIndex:3}).first,1);
 assert.equal(fourTabWindow({width,count:7,scrollLeft:step,activeIndex:6}).first,3);
 assert.equal(fourTabWindow({width,count:7,scrollLeft:step*3,activeIndex:0}).first,0);
 assert.equal(fourTabWindow({width,count:7,scrollLeft:step*1.8}).first,2);
 assert.equal(fourTabWindow({width,count:7,scrollLeft:1e6}).first,3);
 assert.equal(fourTabWindow({width,count:3,scrollLeft:step*3,activeIndex:2}).left,0);
});

test('live and local tracks reveal active tabs, preserve manual browsing and respond to container resize',()=>{
 const previousStyle=globalThis.getComputedStyle,previousObserver=globalThis.ResizeObserver;
 let resized,observed=0,active=6;
 const events=new Map(),calls=[];
 const track={clientWidth:366,scrollLeft:0,isConnected:true,
  children:Array.from({length:7},(_,index)=>({tagName:'BUTTON',getAttribute:()=>index===active?'page':'false',classList:{contains:()=>false}})),
  scrollTo({left}){this.scrollLeft=left;calls.push(left);},addEventListener(name,callback){events.set(name,callback);}};
 globalThis.getComputedStyle=()=>({getPropertyValue:name=>({'--pocket-visible-tabs':'4','padding-left':'0px','padding-right':'0px','column-gap':'3px'}[name]||'')});
 globalThis.ResizeObserver=class{constructor(callback){resized=callback;}observe(value){assert.equal(value,track);observed++;}disconnect(){}};
 try{
  syncFourTabWindow(track);assert.equal(track.scrollLeft,3*(366+3)/4);assert.equal(observed,1);
  // Browsing towards earlier tabs must not force the selected last tab back.
  track.scrollLeft=(366+3)/4*1.2;events.get('scrollend')();assert.equal(track.scrollLeft,(366+3)/4);
  active=0;syncFourTabWindow(track);assert.equal(track.scrollLeft,0);assert.equal(observed,1);
  active=6;track.clientWidth=296;resized();assert.equal(track.scrollLeft,3*(296+3)/4);
  assert.ok(calls.length>=4);
 }finally{globalThis.getComputedStyle=previousStyle;globalThis.ResizeObserver=previousObserver;}
});

test('beta and local Pocket use the same four-column snap geometry with readable wrapping labels',async()=>{
 const root=new URL('../',import.meta.url);
 for(const file of ['beta/pocket-shell.css']){
  const css=await readFile(new URL(file,root),'utf8');
  assert.match(css,/--pocket-visible-tabs:4/);
  assert.match(css,/scroll-snap-type:x mandatory/);
  assert.match(css,/padding:0;(?:gap:3px;)?border:4px solid var\(--(?:p-)?secondary\)/,'a stationary inset keeps a fifth tab from peeking through scrollport padding');
  assert.match(css,/flex:0 0 calc\(\(100% - 9px\)\/4\)/);
  assert.match(css,/white-space:normal/);
  assert.match(css,/scroll-snap-align:start;scroll-snap-stop:always/);
  assert.equal((await transform(css,{loader:'css',target:'es2022',minify:true})).warnings.length,0);
 }
 for(const file of ['beta/runtime.js'])assert.match(await readFile(new URL(file,root),'utf8'),/syncFourTabWindow\(track\)|syncFourTabWindow\(\$\('\.trip-tabs \.tabs-track'\)\)/);

});
