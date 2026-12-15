import test from 'node:test';
import assert from 'node:assert/strict';
import {createDayScrollLock,jumpPocketDay} from '../beta/pocket-day-navigation.js';

test('a distant day remains selected throughout travel, even beyond the old 700ms delay',()=>{
 const lock=createDayScrollLock();lock.begin('2026-12-07',0);
 for(const[time,top]of[[16,4200],[500,3000],[800,1800],[1200,300]]){
  assert.equal(lock.update({time,top,edge:116,stable:false}),true);
  assert.equal(lock.target,'2026-12-07');
 }
 assert.equal(lock.update({time:1250,top:116,edge:116}),true);
 assert.equal(lock.update({time:1266,top:116,edge:116}),true);
 assert.equal(lock.update({time:1282,top:116,edge:116}),false);
});

test('a final day can arrive at the bottom limit; interrupted or removed destinations release the lock',()=>{
 const lock=createDayScrollLock();lock.begin('2026-12-07');
 for(let i=0;i<3;i++)lock.update({top:440,edge:116,atBottom:true,time:i*16});
 assert.equal(lock.target,'');lock.begin('2026-12-03');lock.cancel();assert.equal(lock.target,'');
 lock.begin('2026-12-04');assert.equal(lock.update({top:9000,edge:116,time:5001}),false);
});

test('a moving destination does not unlock on a single frame near the target',()=>{
 const lock=createDayScrollLock();lock.begin('2026-12-03');
 assert.equal(lock.update({top:116,edge:116,time:100}),true);
 assert.equal(lock.update({top:120,edge:116,stable:false,time:116}),true);
 for(let i=0;i<2;i++)assert.equal(lock.update({top:116,edge:116,time:132+i*16}),true);
 assert.equal(lock.update({top:116,edge:116,time:164}),false);
});

test('button and dropdown jumps expand, announce, scroll and focus the actual day in that order',()=>{
 const events=[],day={scrollIntoView:options=>events.push(['scroll',options]),querySelector:()=>({focus:options=>events.push(['focus',options])})};
 const win={CustomEvent:class{constructor(type,options){this.type=type;this.detail=options.detail;}},dispatchEvent:event=>events.push(['announce',event.detail]),matchMedia:()=>({matches:false})};
 const doc={querySelector:selector=>selector==='.day[data-day="2026-12-07"]'?day:null},openDay=key=>events.push(['expand',key]);
 assert.equal(jumpPocketDay('2026-12-07',{openDay,doc,win}),true);
 assert.deepEqual(events.map(event=>event[0]),['expand','announce','scroll','focus']);
 assert.equal(events[2][1].behavior,'smooth');assert.deepEqual(events[3][1],{preventScroll:true});
 events.length=0;win.matchMedia=()=>({matches:true});jumpPocketDay('2026-12-07',{openDay,doc,win});assert.equal(events[2][1].behavior,'instant');
 events.length=0;assert.equal(jumpPocketDay('all',{openDay,doc,win}),false);assert.equal(events.length,0);
});
