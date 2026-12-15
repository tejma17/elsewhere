import test from 'node:test';
import assert from 'node:assert/strict';
import {settlePlan,balances} from '../supabase/functions/sharepenny/source-domain.mjs';
import {directDebts} from '../beta/native-expenses.js';
const group={id:'g',currency:'INR',members:[{id:'A'},{id:'B'},{id:'C'}]};
const expense=(id,payer,participant,amount)=>({id,groupId:'g',currency:'INR',payer,participants:[participant],amount,deleted:false});
const netOf=transfers=>{const net={A:0,B:0,C:0};for(const row of transfers){net[row.from]-=row.amount;net[row.to]+=row.amount;}return net;};
test('linked pairwise transfers and native gross debts preserve each ledger’s existing net balances',()=>{
 const state={expenses:[expense('one','A','B',1000),expense('two','B','A',2000)],settlements:[]};
 assert.deepEqual(settlePlan(state,[group]),[{groupId:'g',currency:'INR',from:'A',to:'B',amount:1000}]);
 const direct=settlePlan(state,[{...group,simplifyDebts:false}]);
 assert.deepEqual(direct.map(({from,to,amount})=>({from,to,amount})),[{from:'A',to:'B',amount:1000}]);
 assert.deepEqual(netOf(direct),balances(state,group));
 const native=directDebts(state.expenses.map(x=>({payer_id:x.payer,splits:[{user_id:x.participants[0],amount_minor:x.amount}]})),[]);
 assert.deepEqual(native.map(x=>({from:x.from_id,to:x.to_id,amount:x.amount_minor})),[{from:'A',to:'B',amount:2000},{from:'B',to:'A',amount:1000}]);
 assert.deepEqual(netOf(native.map(x=>({from:x.from_id,to:x.to_id,amount:x.amount_minor}))),balances(state,group));
});
test('partial and overpaid settlements preserve net balances without erasing opposite debts',()=>{
 const state={expenses:[expense('one','A','B',1001),expense('two','B','A',2002),expense('three','C','A',303)],settlements:[{groupId:'g',currency:'INR',from:'A',to:'B',amount:2202}]};
 assert.deepEqual(netOf(settlePlan(state,[{...group,simplifyDebts:false}])),balances(state,group));
 const native=directDebts(state.expenses.map(x=>({payer_id:x.payer,splits:[{user_id:x.participants[0],amount_minor:x.amount}]})),state.settlements.map(x=>({from_id:x.from,to_id:x.to,amount_minor:x.amount})));
 assert.deepEqual(netOf(native.map(x=>({from:x.from_id,to:x.to_id,amount:x.amount_minor}))),balances(state,group));
});
