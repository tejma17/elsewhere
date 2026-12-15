import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {createSharePennyHandler} from '../supabase/functions/sharepenny/handler.mjs';
import {encodeFields} from '../supabase/functions/sharepenny/firestore.mjs';
import {tokenCipher} from '../supabase/functions/drive/handler.mjs';

globalThis.crypto??=webcrypto;

test('shared expenses require group admin approval and active trip membership, with a narrow read surface',async()=>{
  const trip='10000000-0000-4000-8000-000000000000';
  const admin='20000000-0000-4000-8000-000000000000';
  const traveller='30000000-0000-4000-8000-000000000000';
  const member='40000000-0000-4000-8000-000000000000';
  const outsider='50000000-0000-4000-8000-000000000000';
  const key=Buffer.alloc(32,11).toString('base64');
  const accounts=Object.fromEntries(await Promise.all([[admin,'group-admin'],[member,'group-member']].map(async ([actor,uid])=>[
    actor,{firebase_uid:uid,token_cipher:await tokenCipher(key,'sharepenny:'+actor,uid)}
  ])));
  const active=new Set([admin,traveller,member]);
  const group={
    currency:'INR',elsewhereTripId:trip,version:4,ledgerRevision:7,
    adminIds:['group-admin'],memberIds:['group-admin','group-member'],
    people:{admin:{active:true},member:{active:true}},personUsers:{'group-admin':'admin','group-member':'member'}
  };
  let approval=null,epoch=2,approvedEpoch,queries=0,writes=0,revokeDuringRead=false;
  const reply=(data,status=200)=>Response.json(data,{status});
  const doc=(path,data)=>({name:'projects/test/databases/(default)/documents/'+path,fields:encodeFields(data)});
  const fetcher=async(url,options)=>{
    if(url.endsWith('/auth/v1/user'))return reply({id:JSON.parse(Buffer.from(options.headers.Authorization.split('.')[1],'base64url')).sub});
    if(url.endsWith('/rpc/ew_sharepenny_service'))return reply(accounts[JSON.parse(options.body).p_actor]||{});
    if(url.endsWith('/rpc/ew_sharepenny_trip_expense_view')){
      assert.equal(options.headers.Authorization,'Bearer fixture-service');
      const {p_trip,p_actor,p_enabled,p_finance_epoch}=JSON.parse(options.body);
      if(p_trip!==trip||!active.has(p_actor))return reply({code:'42501',message:'Join the trip.'},403);
      if(p_enabled!==null){
        assert.equal(p_actor,admin);
        assert.equal(p_finance_epoch,epoch);
        approval=p_enabled?p_actor:null;
        approvedEpoch=epoch;
      }
      return reply({group_id:'source',finance_epoch:epoch,approved_by:approvedEpoch===epoch&&active.has(approval)?approval:null});
    }
    if(url.endsWith('/rpc/ew_snapshot'))return reply({trip:{id:trip,expense_provider:'sharepenny',sharepenny_group_id:'source'},participants:[]});
    if(url.includes('securetoken.googleapis.com')){
      const uid=options.body.get('refresh_token');
      return reply({user_id:uid,id_token:uid,refresh_token:uid,expires_in:'3600'});
    }
    if(url.endsWith('/groups/source'))return reply(doc('groups/source',group));
    if(url.endsWith('/groups/source:runQuery')){
      queries++;
      assert.equal(options.headers.Authorization,'Bearer group-admin');
      const query=JSON.parse(options.body).structuredQuery;
      assert.equal(query.from[0].collectionId,'expenses');
      assert.deepEqual(query.select.fields.map(f=>f.fieldPath),['deleted','description','amount','currency','date','moneyType','imported.recordType','imported.category']);
      const food={description:'Lunch',amount:1250,currency:'INR',date:'2026-11-01'};
      const expenses=[
        {...food,notes:'private',payer:'private',receiptUrl:'private',participants:['private']},
        {...food,description:'Removed',deleted:true},
        {...food,description:'Payment',imported:{recordType:'payment'}},
        {...food,description:'Imported payment',moneyType:'expense',imported:{recordType:'expense',category:'settle up'}},
        {...food,description:'Deposit',moneyType:'deposit'},
        {...food,description:'Refund',amount:50,imported:{recordType:'refund'}},
        {...food,description:'Taxi',amount:2000,currency:'USD'}
      ];
      if(revokeDuringRead)approval=null;
      return reply(expenses.map((data,i)=>({document:doc('groups/source/expenses/'+i,data)})));
    }
    if(url.endsWith(':commit'))writes++;
    throw new Error('Unexpected fixture request '+new URL(url).pathname);
  };
  const handler=createSharePennyHandler({encryptionKey:key,firebaseKey:'fixture',firebaseProject:'test',
    supabaseUrl:'https://fixture.supabase.co',publishableKey:'fixture-public',serviceKey:'fixture-service'},fetcher);
  async function call(action,actor=traveller,data={},claims={}){
    const token=['e30',Buffer.from(JSON.stringify({sub:actor,...claims})).toString('base64url'),'fixture'].join('.');
    const response=await handler(new Request('https://api.test',{method:'POST',headers:{Authorization:'Bearer '+token},
      body:JSON.stringify({action,trip_id:trip,...data})}));
    assert.match(response.headers.get('Cache-Control'),/no-store/);
    return {status:response.status,data:await response.json()};
  }

  assert.equal((await call('shared_expenses')).status,403);
  assert.equal((await call('expense_view_settings',member,{enabled:true})).status,403);
  assert.equal((await call('expense_view_settings',admin,{enabled:true},{client_id:'delegated'})).status,403);
  assert.equal((await call('expense_view_settings',admin)).data.enabled,false);
  assert.equal((await call('expense_view_settings',admin,{enabled:true})).data.enabled,true);
  assert.equal((await call('shared_expenses',outsider)).status,403);
  assert.equal((await call('shared_expenses',traveller,{},{is_anonymous:true})).status,403);
  assert.equal((await call('shared_expenses',traveller,{},{client_id:'delegated'})).status,403);
  assert.equal(queries,0);
  const {status,data}=await call('shared_expenses',traveller,{group_id:'unrelated',fields:['receiptUrl']});
  assert.equal(status,200);
  assert.deepEqual(data,{
    revision:'2:4:7',totals:{INR:1200,USD:2000},
    expenses:[
      {description:'Lunch',amount:1250,currency:'INR',date:'2026-11-01'},
      {description:'Refund',amount:-50,currency:'INR',date:'2026-11-01'},
      {description:'Taxi',amount:2000,currency:'USD',date:'2026-11-01'}
    ]
  });
  assert.deepEqual((await call('shared_expenses',traveller,{revision:data.revision})).data,{unchanged:true,revision:data.revision});
  assert.equal(queries,1);
  for(const action of ['ledger','history','save_expense','record_settlement']){
    assert.equal((await call(action)).status,401,action+' still requires a connected account');
  }
  assert.equal(writes,0);
  group.adminIds=[];
  assert.equal((await call('shared_expenses')).status,403,'the approver still needs group admin access');
  group.adminIds=['group-admin'];
  active.delete(traveller);
  assert.equal((await call('shared_expenses')).status,403);
  active.add(traveller);
  epoch++;
  assert.equal((await call('shared_expenses')).status,403,'approval does not survive a new link epoch');
  await call('expense_view_settings',admin,{enabled:true});
  revokeDuringRead=true;
  assert.equal((await call('shared_expenses')).status,403,'the API rechecks approval before returning amounts');
  revokeDuringRead=false;
  await call('expense_view_settings',admin,{enabled:true});
  assert.equal((await call('expense_view_settings',admin,{enabled:false})).data.enabled,false);
  assert.equal((await call('shared_expenses')).status,403);
});
