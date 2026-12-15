import test from 'node:test';
import assert from 'node:assert/strict';
import {handleBetaAction} from '../beta/actions.js';

test('a third party cannot open a beta transfer recording action, including a trip admin',async()=>{
 const messages=[];
 const handled=await handleBetaAction({action:'settle',source:{dataset:{from:'payer',to:'receiver'}},snapshot:{},store:{user:{id:'admin',role:'admin'}},toast:(message,error)=>messages.push({message,error})});
 assert.equal(handled,true);assert.equal(messages.length,1);assert.equal(messages[0].error,true);assert.match(messages[0].message,/people making or receiving/);
});
test('either person involved can proceed to the normal settlement dialog',async()=>{
 for(const id of ['payer','receiver'])assert.equal(await handleBetaAction({action:'settle',source:{dataset:{from:'payer',to:'receiver'}},snapshot:{},store:{user:{id}},toast(){throw Error('Involved people should be allowed');}}),false);
});
