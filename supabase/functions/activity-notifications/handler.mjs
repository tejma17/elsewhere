// Owner-authenticated immediate/recovery delivery. Never logs keys or message contents.
export function createActivityHandler({secret,supabaseUrl,serviceKey,prepare=async()=>{},send,emailConfigured=false,sendEmail,checkEmail,fetcher=fetch}){
  const rpc=async(name,args={})=>{
    const r=await fetcher(`${supabaseUrl}/rest/v1/rpc/ew_${name}`,{method:'POST',headers:{apikey:serviceKey,Authorization:`Bearer ${serviceKey}`,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(15000)});
    if(!r.ok)throw new Error('Notifications are temporarily unavailable.');
    return r.status===204?null:r.json();
  };
  return async request=>{
    const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
    if(request.method!=='POST')return json({error:'Method not supported.'},405);
    if(!secret||!serviceKey||!supabaseUrl)return json({error:'Notifications are not configured.'},503);
    const hashes=await Promise.all([request.headers.get('authorization')||'',`Bearer ${secret}`].map(v=>crypto.subtle.digest('SHA-256',new TextEncoder().encode(v))));
    if(new Uint8Array(hashes[0]).some((v,i)=>v!==new Uint8Array(hashes[1])[i]))return json({error:'Not authorised.'},401);
    // Read-only provider check, protected by the same private worker credential.
    // No recipients, account details, keys or provider messages are returned.
    if(new URL(request.url).pathname.endsWith('/check-email')){
      if(!checkEmail)return json({error:'Email checks are not available.'},503);
      try{return json({email_configuration:await checkEmail()});}catch{return json({error:'Email configuration could not be checked.'},503);}
    }
    let processed=0,sent=0,failed=0,pushError=false,emailError=false;
    const result={};
    if(emailConfigured&&sendEmail){
      try{
        const jobs=await rpc('claim_activity_email'),mail={processed:jobs.length,sent:0,deferred:0,uncertain:0,failed:0,cancelled:0};
        for(let i=0;i<jobs.length;i+=5)await Promise.all(jobs.slice(i,i+5).map(async job=>{
          // Recheck opt-out, current membership and SharePenny ownership at dispatch.
          const allowed=await rpc('activity_email_sendable',{p_id:job.id});
          let outcome={status:'cancelled'};
          if(allowed?.email){try{outcome=await sendEmail(job,allowed.email);}catch{outcome={status:'uncertain'};}}
          await rpc('finish_activity_email',{p_id:job.id,p_status:outcome.status,p_provider_id:outcome.provider_id||null,p_retry_seconds:outcome.retry_seconds||300});
          mail[outcome.status==='retry'?'deferred':outcome.status]++;
        }));
        result.email=mail;
      }catch{emailError=true;}
    }
    // Account mail should not wait for a browser-push import or remote endpoint.
    // Claiming also performs retention cleanup when no push devices are enabled.
    try{
      const jobs=await rpc('claim_activity_push');processed=jobs.length;
      if(jobs.length)await prepare();
      for(let i=0;i<jobs.length;i+=5)await Promise.all(jobs.slice(i,i+5).map(async job=>{
        let success=false,gone=false;
        try{await send(job.subscription,{kind:'activity',id:job.notification_id,user_id:job.user_id,trip_id:job.trip_id,category:job.category,title:job.title,body:job.body,trip_name:job.trip_name});success=true;sent++;}
        catch(error){gone=[404,410].includes(error?.response?.status);failed++;}
        await rpc('finish_activity_push',{p_id:job.id,p_success:success,p_gone:gone});
      }));
    }catch{pushError=true;}
    Object.assign(result,{processed,sent,failed});
    if(emailError)return json({...result,error:'Email delivery could not finish. Already dispatched messages will not be replayed automatically.'},503);
    if(pushError)return json({...result,error:'Browser alerts could not finish. They can retry on the next run.'},503);
    return json(result);
  };
}
