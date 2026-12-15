// Best-effort counters never block a financial response or contain tool input.
export const usageProvider=name=>/claude|anthropic/i.test(name||'')?'Claude':/chatgpt|openai/i.test(name||'')?'ChatGPT':/gemini|google/i.test(name||'')?'Gemini':'Other AI';
export function createUsageBridge(config,uid,source,provider,fetcher=fetch){
  return async(feature,id=crypto.randomUUID())=>{
    const task=fetcher(config.supabaseUrl+'/rest/v1/rpc/sp_usage_store',{method:'POST',signal:AbortSignal.timeout(2500),headers:{apikey:config.serviceKey,Authorization:'Bearer '+config.serviceKey,'Content-Type':'application/json'},body:JSON.stringify({p_action:'record',p_identity:'account:'+uid,p_data:{source,form:'server',os:'Other',browser:'Other',provider,events:[{id,feature,at:new Date().toISOString()}]}})}).catch(()=>{});
    if(globalThis.EdgeRuntime?.waitUntil)EdgeRuntime.waitUntil(task);else await task;
  };
}
