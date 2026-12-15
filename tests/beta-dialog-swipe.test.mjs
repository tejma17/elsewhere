import test from 'node:test';
import assert from 'node:assert/strict';
import {mountPocketDialogSwipe} from '../beta/dialog-swipe.js';

function fixture(){
 const handlers=new Map(),properties=new Map(),classes=new Set();let closed=0,clock=1000;
 const modal={open:true,firstElementChild:{},parentElement:{},classList:{add:name=>classes.add(name),remove:name=>classes.delete(name)},style:{setProperty:(name,value)=>properties.set(name,value),removeProperty:name=>properties.delete(name)},addEventListener:(name,handler)=>handlers.set(name,handler)};
 const target={parentElement:modal,scrollTop:0,closest:()=>null};
 const mounted=mountPocketDialogSwipe(modal,{dismiss:()=>closed++,enabled:()=>true,reducedMotion:()=>true,now:()=>clock});
 const send=(type,{x=0,y=0,touches=1,cancelable=true,node=target}={})=>{
  let prevented=false,stopped=false;
  handlers.get(type)({target:node,touches:Array.from({length:touches},(_,identifier)=>({identifier,clientX:x,clientY:y})),cancelable,preventDefault(){prevented=true;},stopImmediatePropagation(){stopped=true;}});
  return {prevented,stopped};
 };
 return {modal,target,send,mounted,properties,classes,get closed(){return closed;},tick:ms=>{clock+=ms;}};
}
test('a deliberate downward pull from content moves the sheet and dismisses once without clicking through',()=>{
 const f=fixture();f.send('touchstart');assert.equal(f.send('touchmove',{y:90}).prevented,true);assert.equal(f.properties.get('--pocket-sheet-offset'),'90px');
 f.send('touchend');assert.equal(f.closed,1);assert.equal(f.classes.size,0);assert.equal(f.properties.size,0);
 assert.deepEqual(f.send('click'),{prevented:true,stopped:true});f.tick(600);assert.equal(f.send('click').prevented,false);
 f.send('touchend');assert.equal(f.closed,1);
});
test('a quick flick dismisses but small drags, horizontal swipes and upward scrolling do not',()=>{
 for(const [x,y,elapsed,expected] of [[0,50,200,1],[0,50,500,0],[0,8,100,0],[90,30,100,0],[0,-90,100,0]]){
  const f=fixture();f.send('touchstart');f.send('touchmove',{x,y});f.tick(elapsed);f.send('touchend');assert.equal(f.closed,expected);assert.equal(f.classes.size,0);
 }
});
test('maps and native form controls retain their gestures',()=>{
 for(const name of ['map','input']){
  const f=fixture();f.target.closest=selector=>selector.includes(name==='map'?'.leaflet-container':'input')?{}:null;
  f.send('touchstart');assert.equal(f.send('touchmove',{y:120}).prevented,false);f.send('touchend');assert.equal(f.closed,0);
 }
});
test('nested scrolling must reach the top before a new pull can dismiss the sheet',()=>{
 const f=fixture();f.target.parentElement={scrollTop:100,parentElement:f.modal};
 f.send('touchstart');f.send('touchmove',{y:120});f.send('touchend');assert.equal(f.closed,0);
 f.target.parentElement.scrollTop=0;f.send('touchstart');f.send('touchmove',{y:120});f.send('touchend');assert.equal(f.closed,1);
});
test('pinch, native cancellation, noncancelable scrolling and a replaced dialog cannot dismiss a newer layer',()=>{
 for(const interrupt of ['pinch','cancel','native-scroll','new-sheet','reset']){
  const f=fixture();f.send('touchstart');f.send('touchmove',{y:90});
  if(interrupt==='pinch')f.send('touchmove',{y:120,touches:2});
  if(interrupt==='cancel')f.send('touchcancel');
  if(interrupt==='native-scroll')f.send('touchmove',{y:120,cancelable:false});
  if(interrupt==='new-sheet')f.modal.firstElementChild={};
  if(interrupt==='reset')f.mounted.reset();
  f.send('touchend');assert.equal(f.closed,0);assert.equal(f.classes.size,0);
 }
});
