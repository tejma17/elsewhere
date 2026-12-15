import test from 'node:test';
import assert from 'node:assert/strict';
import {linkedSource,sourceStatus,sourceLedger,requireClearPerson} from '../supabase/functions/sharepenny/lifecycle.mjs';
import {ApiError} from '../supabase/functions/sharepenny/firestore.mjs';
import {createSharePennyHandler} from '../supabase/functions/sharepenny/handler.mjs';
import {decodeFields,encodeFields} from '../supabase/functions/sharepenny/firestore.mjs';
import {tokenCipher} from '../supabase/functions/drive/handler.mjs';
import {webcrypto} from 'node:crypto';
globalThis.crypto??=webcrypto;
const trip={id:'trip',version:4,sharepenny_group_id:'source',sharepenny_linked_by:'trip-admin'};
const snapshot={trip,participants:[{user_id:'trip-admin',active:true,role:'admin'},{user_id:'source-admin',active:true,role:'user'},{user_id:'traveller',active:true,role:'user'}]};
const row=(extra={})=>({id:'source',data:{name:'Shared trip',version:1,ledgerRevision:1,currency:'INR',memberIds:['fb-admin'],adminIds:['fb-admin'],personIds:['one','two','three'],people:{one:{name:'One',active:true},two:{name:'Two',active:true},three:{name:'Three',active:true}},personUsers:{'fb-admin':'one'},elsewhereTripId:'trip',...extra}});

test('a different trip admin and SharePenny admin can inspect a deleted group without restoring it',async()=>{
  const original=row({deleted:true}),calls=[];
  const source=await linkedSource(snapshot,'trip-admin',async actor=>{
    calls.push(actor);if(actor!=='source-admin')throw new ApiError('Not connected',401,'connection');
    return {uid:'fb-admin',db:{get:async()=>original}};
  });
  assert.equal(source.state,'group_deleted');assert.deepEqual(original.data.deleted,true);
  assert.equal(sourceStatus(source,snapshot,{user_id:'trip-admin'}).can_recover,true);
  const sourceAdmin=sourceStatus(source,snapshot,{user_id:'source-admin',firebase_uid:'fb-admin',token_cipher:'encrypted'});
  assert.equal(sourceAdmin.can_recover,false);assert.equal(sourceAdmin.can_match,true);
  assert(calls.includes('source-admin'));
});
test('permission and expired credentials never count as a deleted group; network errors stay recoverable',async()=>{
  const status=await linkedSource(snapshot,'traveller',async()=>{throw new ApiError('Denied',403,'permission');});
  assert.equal(status.state,'access_required');assert.equal(sourceStatus(status,snapshot,{user_id:'trip-admin'}).can_recover,false);
  await assert.rejects(()=>linkedSource(snapshot,'traveller',async()=>{throw new ApiError('Unavailable',503,'network');}),e=>e.code==='network');
  const missing=await linkedSource(snapshot,'traveller',async()=>({db:{get:async()=>null}}));
  assert.equal(missing.state,'group_missing');
});
test('former trip participants are not used as credential sponsors',async()=>{
  const seen=[];await linkedSource({...snapshot,participants:snapshot.participants.map(p=>({...p,active:p.user_id!=='source-admin'}))},'source-admin',async id=>{seen.push(id);throw new ApiError('Denied',403,'permission');});
  assert(!seen.includes('source-admin'));
});
test('personal clearance checks every currency and preserves other travellers balances',async()=>{
  const source={row:row()},ledger={integration:{data:{people:{traveller:'one'}}},nets:{INR:{one:0,two:-100,three:100},USD:{one:0,two:-50,three:50}}};
  const before=JSON.stringify(source);
  assert.equal(requireClearPerson(ledger,source,'traveller',{}),'one');assert.equal(JSON.stringify(source),before);
  assert.throws(()=>requireClearPerson({...ledger,nets:{...ledger.nets,USD:{one:-1}}},source,'traveller',{}),e=>e.code==='unsettled');
  assert.throws(()=>requireClearPerson({...ledger,integration:{data:{people:{traveller:'one',another:'one'}}}},source,'traveller',{}),e=>e.code==='matching');
  assert.throws(()=>requireClearPerson(ledger,source,'unmatched',{}),e=>e.code==='matching');
});
test('leaving SharePenny does not erase the historical person or the trip mapping',()=>{
  const source={row:row({people:{one:{name:'One',active:false}},personUsers:{}})},ledger={integration:{data:{people:{traveller:'one'}}},nets:{INR:{one:0}}};
  assert.equal(requireClearPerson(ledger,source,'traveller',{}),'one');assert.equal(source.row.data.people.one.active,false);assert.equal(ledger.integration.data.people.traveller,'one');
});
test('source ledger checks revisions, full pagination bounds and deterministic integer balances',async()=>{
  const original=row(),mapping={data:{trip_id:'trip',people:{traveller:'one'}}};
  let changed=false,large=false;
  const source={row:original,ctx:{db:{get:async path=>path.includes('/integrations/')?mapping:changed?row({version:2}):original,query:async path=>path.endsWith('/expenses')?(large?Array(1000).fill({data:{}}):[{id:'expense',data:{payer:'two',participants:['two','three'],amount:101,currency:'INR',deleted:false}}]):[]}}};
  const ledger=await sourceLedger(source);assert.equal(ledger.nets.INR.one,0);assert.equal(ledger.nets.INR.two,50);assert.equal(ledger.nets.INR.three,-50);
  changed=true;await assert.rejects(()=>sourceLedger(source),e=>e.code==='conflict');
  changed=false;large=true;await assert.rejects(()=>sourceLedger(source),e=>e.code==='large_group');
});

test('gateway verifies deletion, separate admins and personal clearance before any trusted database operation',async()=>{
  const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222',C='33333333-3333-4333-8333-333333333333',T='44444444-4444-4444-8444-444444444444';
  const key=Buffer.alloc(32,9).toString('base64'),accounts={[B]:{firebase_uid:'fb-admin',token_cipher:await tokenCipher(key,'sharepenny:'+B,'fb-admin')}};
  const s={trip:{...trip,id:T,expense_provider:'sharepenny',sharepenny_linked_by:A},participants:[{user_id:A,active:true,role:'admin',version:1},{user_id:B,active:true,role:'user',version:1},{user_id:C,active:true,role:'user',version:1}]};
  let group=row({deleted:true,elsewhereTripId:T}),expenses=[],trusted=[],sourceWrites=0;
  const doc=(path,data)=>({name:'projects/test/databases/(default)/documents/'+path,fields:encodeFields(data),updateTime:'2034-01-01T00:00:00Z'});
  const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
  const fetcher=async(url,options={})=>{
    url=String(url);
    if(url.endsWith('/auth/v1/user'))return reply({id:JSON.parse(Buffer.from(options.headers.Authorization.split('.')[1],'base64url')).sub});
    if(url.endsWith('/rpc/ew_snapshot'))return reply(s);
    if(url.endsWith('/rpc/ew_sharepenny_service')){const a=JSON.parse(options.body);assert.equal(a.p_action,'account');return reply(accounts[a.p_actor]||{});}
    if(url.includes('securetoken.googleapis.com'))return reply({user_id:'fb-admin',id_token:'synthetic-source',refresh_token:'fb-admin',expires_in:'3600'});
    if(url.includes('firestore.googleapis.com')){
      if(url.endsWith(':commit')){sourceWrites++;throw Error('Source writes are not allowed in this scenario');}
      if(url.endsWith(':runQuery')){const collection=JSON.parse(options.body).structuredQuery.from[0].collectionId;return reply((collection==='expenses'?expenses:[]).map((data,i)=>({document:doc(`groups/source/${collection}/${i}`,data)})));}
      if(url.endsWith('/groups/source/integrations/elsewhere'))return reply(doc('groups/source/integrations/elsewhere',{trip_id:T,people:{[A]:'one',[B]:'two',[C]:'three'}}));
      if(url.endsWith('/groups/source'))return reply(doc('groups/source',group.data));
    }
    if(url.endsWith('/rpc/ew_recover_sharepenny_group')||url.endsWith('/rpc/ew_authorise_sharepenny_departure')){trusted.push({path:new URL(url).pathname,args:JSON.parse(options.body)});return reply({recovered:true,ready:true});}
    throw Error('Unexpected fixture request '+new URL(url).pathname);
  };
  const handler=createSharePennyHandler({encryptionKey:key,firebaseKey:'fixture',firebaseProject:'test',supabaseUrl:'https://fixture.supabase.co',publishableKey:'public',serviceKey:'service',origins:['https://elsewhere.test']},fetcher);
  const call=async(action,actor=A,extra={},delegated=false)=>{
    const token=['e30',Buffer.from(JSON.stringify({sub:actor,...delegated?{client_id:'ai'}:{}})).toString('base64url'),'synthetic'].join('.');
    const response=await handler(new Request('https://api.test',{method:'POST',headers:{Origin:'https://elsewhere.test',Authorization:'Bearer '+token},body:JSON.stringify({action,trip_id:T,...extra})}));
    return {status:response.status,...await response.json()};
  };
  const recover={group_id:'source',trip_version:4,confirm:true,operation_id:'55555555-5555-4555-8555-555555555555'};
  assert.equal((await call('group_status')).state,'group_deleted');
  assert.equal((await call('recover_group',B,recover)).status,403,'Source admin cannot change the trip provider');
  assert.equal((await call('recover_group',A,{...recover,confirm:false})).status,409);
  assert.equal((await call('recover_group',A,recover,true)).status,403,'MCP must use browser review');
  expenses=[{payer:'two',participants:['two','three'],amount:100,currency:'INR',deleted:false}];
  assert.equal((await call('recover_group',A,recover)).status,200,'Deleted-group recovery does not restore or settle its old debts');assert.equal(trusted.length,1);assert.equal(trusted[0].args.p_actor,A);
  group=row({elsewhereTripId:T});
  assert.equal((await call('recover_group',A,recover)).status,409,'Active group stays locked');assert.equal(trusted.length,1);
  expenses=[{payer:'two',participants:['two','three'],amount:100,currency:'INR',deleted:false}];
  assert.equal((await call('prepare_leave_trip',C)).status,409);assert.equal(trusted.length,1);
  assert.equal((await call('prepare_leave_trip',A)).status,200,'A clear traveller can leave while others owe');assert.equal(trusted.length,2);
  assert.equal(trusted[1].args.p_member_version,1);assert.equal(trusted[1].args.p_group,'source');assert.equal(sourceWrites,0);
});

test('a group admin can transfer only the verified person reserved by an inactive trip account',async()=>{
  const adminId='11111111-1111-4111-8111-111111111111';
  const formerId='22222222-2222-4222-8222-222222222222';
  const travellerId='33333333-3333-4333-8333-333333333333';
  const tripId='44444444-4444-4444-8444-444444444444';
  const operation='55555555-5555-4555-8555-555555555555';
  const key=Buffer.alloc(32,9).toString('base64');
  const travellers=[
    {user_id:adminId,display_name:'Source admin',active:true,role:'user'},
    {user_id:formerId,display_name:'Former account',active:false,role:'user'},
    {user_id:travellerId,display_name:'Verified traveller',active:true,role:'admin'}
  ];
  const accounts={
    [adminId]:{firebase_uid:'fb-admin',token_cipher:await tokenCipher(key,'sharepenny:'+adminId,'fb-admin')},
    [travellerId]:{firebase_uid:'fb-traveller',token_cipher:await tokenCipher(key,'sharepenny:'+travellerId,'fb-traveller')}
  };
  const identities={[adminId]:'fb-admin',[travellerId]:'fb-traveller'};
  const group=row({elsewhereTripId:tripId,memberIds:['fb-admin','fb-traveller'],personUsers:{'fb-admin':'one','fb-traveller':'two'}}).data;
  const integration={trip_id:tripId,people:{[adminId]:'one',[formerId]:'two'},deferred:[travellerId],sponsor:adminId};
  const stored=new Map([['groups/source',group],['groups/source/integrations/elsewhere',integration]]);
  const response=(body,status=200)=>Response.json(body,{status});
  const document=(path,data)=>({name:'projects/test/databases/(default)/documents/'+path,fields:encodeFields(data),updateTime:'2034-01-01T00:00:00Z'});
  const commits=[];
  let concurrentChange=false;
  const fetcher=async(url,options={})=>{
    url=new URL(url);
    if(url.pathname.endsWith('/auth/v1/user'))return response({id:JSON.parse(Buffer.from(options.headers.Authorization.split('.')[1],'base64url')).sub});
    if(url.pathname.endsWith('/rpc/ew_snapshot'))return response({trip:{...trip,id:tripId,expense_provider:'sharepenny'},participants:travellers,expenses:[],settlements:[]});
    if(url.pathname.endsWith('/rpc/ew_sharepenny_service')){
      const input=JSON.parse(options.body);
      return response(input.p_action==='people'?identities:accounts[input.p_actor]||{});
    }
    if(url.hostname==='securetoken.googleapis.com'){
      const uid=new URLSearchParams(options.body).get('refresh_token');
      return response({user_id:uid,id_token:'fixture',refresh_token:uid,expires_in:'3600'});
    }
    if(url.pathname.endsWith(':commit')){
      if(concurrentChange)return response({error:{status:'FAILED_PRECONDITION'}},409);
      const {writes}=JSON.parse(options.body);
      commits.push(writes);
      for(const write of writes)stored.set(write.update.name.split('/documents/')[1],decodeFields(write.update.fields));
      return response({});
    }
    const path=url.pathname.split('/documents/')[1];
    if(path)return stored.has(path)?response(document(path,stored.get(path))):response({},404);
    throw Error('Unexpected fixture request.');
  };
  const handler=createSharePennyHandler({encryptionKey:key,firebaseKey:'fixture',firebaseProject:'test',supabaseUrl:'https://fixture.supabase.co',publishableKey:'public',serviceKey:'service',origins:['https://elsewhere.test']},fetcher);
  async function call(action,details={},actor=adminId,delegated=false){
    const claims={sub:actor,...(delegated?{client_id:'ai'}:{})};
    const bearer=['e30',Buffer.from(JSON.stringify(claims)).toString('base64url'),'synthetic'].join('.');
    const result=await handler(new Request('https://api.test',{
      method:'POST',headers:{Origin:'https://elsewhere.test',Authorization:'Bearer '+bearer},
      body:JSON.stringify({action,trip_id:tripId,group_id:'source',...details})
    }));
    return {status:result.status,...await result.json()};
  }
  const candidate=async()=>((await call('preview_link')).people.find(person=>person.user_id===travellerId));
  const transfer={user_id:travellerId,from_user_id:formerId,person_id:'two',confirm:true,trip_version:4,group_version:1,operation_id:operation};
  assert.equal((await candidate()).transfer_from_user_id,formerId);
  assert.equal((await call('transfer_match',{...transfer,confirm:false})).status,409);
  assert.equal((await call('transfer_match',transfer,travellerId)).status,403,'An Elsewhere admin still needs the SharePenny admin role.');
  assert.equal((await call('transfer_match',transfer,adminId,true)).status,403);
  assert.equal((await call('transfer_match',{...transfer,group_version:2})).status,409);
  assert.equal((await call('transfer_match',{...transfer,person_id:'three'})).status,409);
  travellers[1].active=true;
  assert.equal((await candidate()).transfer_from_user_id,undefined);
  assert.equal((await call('transfer_match',transfer)).status,409);
  travellers[1].active=false;
  const connection=accounts[travellerId].token_cipher;
  accounts[travellerId].token_cipher=null;
  assert.equal((await candidate()).transfer_from_user_id,undefined);
  assert.equal((await call('transfer_match',transfer)).status,409);
  accounts[travellerId].token_cipher=connection;
  concurrentChange=true;
  assert.equal((await call('transfer_match',transfer)).status,409);
  assert.equal(commits.length,0);
  concurrentChange=false;
  assert.deepEqual(await call('transfer_match',transfer),{status:200,transferred:true});
  assert.equal(commits.length,1);
  assert.deepEqual(commits[0].map(write=>write.update.name.split('/documents/')[1]),[
    'groups/source','groups/source/changes/'+operation,'groups/source/integrations/elsewhere'
  ]);
  assert.deepEqual(stored.get('groups/source/integrations/elsewhere'),{
    ...integration,people:{[adminId]:'one',[travellerId]:'two'},deferred:[]
  });
  assert.deepEqual(stored.get('groups/source').personUsers,group.personUsers);
  assert.deepEqual(stored.get('groups/source').people,group.people);
  assert.equal((await candidate()).transfer_from_user_id,undefined);
  assert.deepEqual(await call('transfer_match',transfer),{status:200,transferred:true});
  assert.equal(commits.length,1,'A retry of the confirmed transfer must not write twice.');
});
