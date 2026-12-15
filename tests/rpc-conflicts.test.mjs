import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {createTripService} from '../supabase/functions/mcp/service.mjs';
import {createSharePennyHandler} from '../supabase/functions/sharepenny/handler.mjs';
globalThis.crypto ??= webcrypto;

const trip='11111111-1111-4111-8111-111111111111',user='22222222-2222-4222-8222-222222222222';
const message='This checklist changed. Read its latest version before reordering.';
const snapshot=()=>({trip:{id:trip,version:1},checklist:[{id:'task',version:3,position:0,completed:false}],participants:[]});

for(const code of ['PT409','40001','40P01'])test(`MCP retains review-required conflict semantics for ${code}`,async()=>{
  let writes=0;
  const service=createTripService({user:{id:user},siteUrl:'https://example.test',supabase:{rpc:async name=>{
    if(name==='ew_snapshot')return {data:snapshot()};
    if(name==='ew_mcp_write'){writes++;return {error:{code,message,details:'private diagnostics'}};}
    return {data:{}};
  }}});
  const result=await service.call('reorder_checklist',{trip_id:trip,operation_id:crypto.randomUUID(),rows:[{id:'task',version:3}]});
  assert.equal(result.isError,true);
  assert.equal(result.structuredContent.kind,'conflict');
  assert.equal(result.structuredContent.error,message);
  assert.match(result.structuredContent.retry,/Review the current details/);
  assert.doesNotMatch(JSON.stringify(result),/private diagnostics|get_request_status|PT409|40001|40P01/);
  assert.equal(writes,1);
});

test('MCP stale-version checks remain conflicts and never issue a write',async()=>{
  const calls=[];
  const service=createTripService({user:{id:user},siteUrl:'https://example.test',supabase:{rpc:async name=>{calls.push(name);return {data:name==='ew_snapshot'?snapshot():{}};}}});
  const result=await service.call('reorder_checklist',{trip_id:trip,operation_id:crypto.randomUUID(),rows:[{id:'task',version:2}]});
  assert.equal(result.structuredContent.kind,'conflict');
  assert.match(result.structuredContent.retry,/Review/);
  assert(!calls.includes('ew_mcp_write'));
});

async function sharePennyFailure(code,message,status=409){
  let calls=0;
  const config={supabaseUrl:'https://project.example',serviceKey:'test-service',publishableKey:'test-public',firebaseKey:'test-firebase',encryptionKey:'test-encryption',origins:['https://app.example']};
  const handler=createSharePennyHandler(config,async url=>{
    if(url.endsWith('/auth/v1/user'))return Response.json({id:user});
    assert(url.endsWith('/rpc/ew_sharepenny_service'));calls++;
    return Response.json({code,message,details:'private diagnostic'},{status});
  });
  const token=`test.${Buffer.from(JSON.stringify({sub:user})).toString('base64url')}.signature`;
  const response=await handler(new Request('https://project.example/functions/v1/sharepenny',{method:'POST',headers:{origin:'https://app.example',authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({action:'connection'})}));
  return {response,body:await response.json(),calls};
}

for(const code of ['PT409','40001','40P01'])test(`SharePenny Edge maps ${code} to a reviewable conflict without replay`,async()=>{
  const result=await sharePennyFailure(code,message);
  assert.equal(result.response.status,409);
  assert.deepEqual(result.body,{error:message,kind:'conflict'});
  assert.equal(result.calls,1);
});

test('SharePenny conflict errors hide provider details while preserving permission failures',async()=>{
  const conflict=await sharePennyFailure('PT409','update public.trips set secret=private');
  assert.equal(conflict.body.kind,'conflict');
  assert.match(conflict.body.error,/review/);
  assert.doesNotMatch(JSON.stringify(conflict.body),/public\.|secret|private|PT409/);
  const permission=await sharePennyFailure('42501','Only trip admins can change this.',403);
  assert.equal(permission.response.status,403);
  assert.deepEqual(permission.body,{error:'Only trip admins can change this.',kind:'permission'});
});
