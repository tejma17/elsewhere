import test from 'node:test';
import assert from 'node:assert/strict';
import {canRecordSharePennyTransfer,createSharePennyWorkspace} from '../public/js/sharepenny-view.js';

test('beta summary stays warm for five minutes and isolates accounts during background refresh',async()=>{
  const descriptors=Object.fromEntries(['navigator','document','fetch'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)])),originalNow=Date.now;
  let now=0,calls=0;
  const reads=[];
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{onLine:true}});
  Object.defineProperty(globalThis,'document',{configurable:true,value:{documentElement:{hasAttribute:name=>name==='data-journey-beta'}}});
  Date.now=()=>now;
  globalThis.fetch=()=>{calls++;return new Promise(resolve=>reads.push(value=>resolve(Response.json(value))));};
  const store={user:{id:'first'},client:{auth:{getSession:async()=>({data:{session:{access_token:'synthetic'}}})}}};
  const manager=createSharePennyWorkspace({getStore:()=>store,dialogs:{},refresh(){},toast(){}});
  const count=()=>({dataset:{sharepennyExpenseCount:'trip'},isConnected:true,textContent:'—',hasAttribute:name=>name==='data-sharepenny-expense-count',setAttribute(){},removeAttribute(){}});
  let current=count();const root={querySelectorAll:()=>[current]},flush=()=>new Promise(setImmediate);
  try{
    manager.fillTotals(root);await flush();reads.shift()({totals:{INR:10000},expense_count:2});await flush();
    assert.equal(current.textContent,'2');assert.equal(calls,1);
    now=4*60*1000;current=count();manager.fillTotals(root);
    assert.equal(current.textContent,'2','returning to a trip receives the cached value in the same render');
    await flush();assert.equal(calls,1,'navigation within the freshness window does not refetch a summary');
    now=5*60*1000+1;current=count();const firstAccountNode=current;manager.fillTotals(root);
    assert.equal(current.textContent,'2','expired data stays visible during the background refresh');await flush();assert.equal(calls,2);
    store.user={id:'second'};current=count();manager.fillTotals(root);
    assert.equal(current.textContent,'—','another account never sees the old account’s cached data');await flush();assert.equal(calls,3);
    reads.shift()({totals:{INR:20000},expense_count:3});await flush();
    assert.equal(firstAccountNode.textContent,'2','an old account request cannot repaint after an account switch');
    assert.equal(current.textContent,'—');
    reads.shift()({totals:{INR:1000},expense_count:1});await flush();assert.equal(current.textContent,'1');
  }finally{
    manager.clear();Date.now=originalNow;
    for(const [key,descriptor] of Object.entries(descriptors)){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}
  }
});

test('a transfer can be recorded from the beta only by one of its two people',()=>{
  const transfer={from:'alex',to:'jamie'};
  assert.equal(canRecordSharePennyTransfer('alex',transfer),true);
  assert.equal(canRecordSharePennyTransfer('jamie',transfer),true);
  assert.equal(canRecordSharePennyTransfer('another-admin',transfer),false);
  assert.equal(canRecordSharePennyTransfer(null,transfer),false);
  assert.equal(canRecordSharePennyTransfer('alex',null),false);
});
