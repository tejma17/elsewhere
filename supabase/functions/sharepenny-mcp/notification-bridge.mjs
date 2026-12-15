import {ApiError} from './firestore.mjs';
export function createNotificationBridge(config,uid,fetcher=fetch,source='mcp'){
  if(!config.notificationsEnabled)return null;
  const store=async(action,pointer)=>{
    const response=await fetcher(config.supabaseUrl+'/rest/v1/rpc/sp_notification_store',{method:'POST',signal:AbortSignal.timeout(12000),headers:{apikey:config.serviceKey,Authorization:'Bearer '+config.serviceKey,'Content-Type':'application/json'},body:JSON.stringify({p_action:action,p_uid:uid,p_data:pointer})});
    if(!response.ok)throw new ApiError('Expense sync is temporarily unavailable. Retry with the same operation_id.',503,'network');
    return response.json();
  };
  return {
    async prepare(groupId,operationId,value,updating=false,collection='expenses',context={}){if(!['expenses','settlements'].includes(collection)||collection==='expenses'&&value?.imported&&!updating)return null;const pointer={groupId,operationId,source,context:{...context,collection}};await store('prepare',pointer);return pointer;},
    async publish(pointer){
      if(!pointer)return;
      // The durable intent already exists. This is only an immediate wake-up;
      // interrupted wake-ups are recovered from the pending queue.
      const work=(async()=>{try{
        await store('prepare',pointer);
        await fetcher(config.supabaseUrl+'/functions/v1/sharepenny-notifications',{method:'POST',signal:AbortSignal.timeout(3000),headers:{Authorization:'Bearer '+config.notificationWorkerSecret,'Content-Type':'application/json'},body:JSON.stringify({action:'work',uid,...pointer})});
      }catch{/* The financial commit succeeded; its notification remains queued. */}})();
      if(globalThis.EdgeRuntime?.waitUntil)globalThis.EdgeRuntime.waitUntil(work);else await work;
    }
  };
}

// Notify only for audited expenses and settlements across MCP, Siri and Elsewhere.
// Group/member changes still commit their audit history without queuing alerts.
export function withExpenseNotifications(db,bridge){
  if(!bridge)return db;
  const commit=db.commit.bind(db);
  return {...db,async commit(writes){
    const notifications=[];
    for(const write of writes){
      const match=write.update?.name?.match(/\/documents\/(groups|personal)\/([A-Za-z0-9_-]+)\/changes\/([a-f0-9-]{36})$/i),fields=write.update?.fields;
      if(!match)continue;
      const collection=match[1]==='personal'?'expenses':fields?.collection?.stringValue;
      if(!['expenses','settlements'].includes(collection))continue;
      const after=fields.after?.mapValue?.fields,before=fields.before?.mapValue?.fields;
      const prepare=()=>bridge.prepare(match[1]==='personal'?'personal':match[2],match[3],{imported:!!after?.imported?.mapValue},!!before,collection);
      const registration=Promise.resolve().then(prepare).then(pointer=>({pointer}),()=>null);
      notifications.push({prepare,registration});
    }
    const result=await commit(writes);
    const delivery=Promise.allSettled(notifications.map(async ({prepare,registration})=>{
      const registered=await registration;
      const pointer=registered?registered.pointer:await prepare();
      if(pointer)await bridge.publish(pointer);
    }));
    if(globalThis.EdgeRuntime?.waitUntil)globalThis.EdgeRuntime.waitUntil(delivery);
    return result;
  }};
}
