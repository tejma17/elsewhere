const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
import {accountMetadata} from './directory.mjs';
const FEATURES=new Set(['active','session','expense_added','expense_updated','expense_deleted','group_created','group_joined','group_deleted','csv_import','settlement_recorded','insights_viewed','groups_viewed','group_viewed','personal_viewed','notification_page','notifications_enabled','notifications_disabled','ai_setup_viewed','pwa_installed']);
const insist=(ok,message,status=400)=>{if(!ok)throw Object.assign(new Error(message),{status});};
export function createMetricsHandler({config,directory,fetcher=fetch}){
  let directoryRefresh;
  const store=async(name,args)=>{
    const response=await fetcher(config.supabaseUrl+'/rest/v1/rpc/'+name,{method:'POST',signal:AbortSignal.timeout(8000),headers:{apikey:config.serviceKey,Authorization:'Bearer '+config.serviceKey,'Content-Type':'application/json'},body:JSON.stringify(args)});
    insist(response.ok,'Usage statistics are temporarily unavailable.',503);return response.json();
  };
  async function identity(request){
    const authorization=request.headers.get('authorization');if(!authorization)return null;
    const token=authorization.match(/^Bearer (.{20,16000})$/i)?.[1];insist(token,'Sign in again.',401);
    const response=await fetcher('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key='+encodeURIComponent(config.firebaseKey),{method:'POST',signal:AbortSignal.timeout(10000),headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken:token})});
    const user=(await response.json()).users?.[0];insist(response.ok&&user&&!user.disabled,'Sign in again.',401);return user;
  }
  async function refreshDirectory(){
    insist(directory?.configured,'The read-only account directory connection is not configured.',503);
    if(!directoryRefresh)directoryRefresh=(async()=>{
      const startedAt=new Date().toISOString(),{syncId}=await store('sp_usage_directory',{p_action:'begin'});
      let cursor='',pages=0;
      do{const page=await directory.page(cursor);await store('sp_usage_directory',{p_action:'batch',p_data:{syncId,accounts:page.accounts}});cursor=page.next;pages++;}while(cursor&&pages<50);
      insist(!cursor,'The directory is larger than one refresh can handle. No missing accounts were removed.',503);
      return store('sp_usage_directory',{p_action:'finish',p_data:{syncId,startedAt}});
    })().finally(()=>{directoryRefresh=null;});
    return directoryRefresh;
  }
  return async request=>{
    const origin=request.headers.get('origin'),allowed=origin===config.siteUrl;
    const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...(allowed?{'Access-Control-Allow-Origin':origin,Vary:'Origin','Access-Control-Allow-Methods':'POST,OPTIONS','Access-Control-Allow-Headers':'Authorization,Content-Type'}:{})};
    const json=(data,status=200)=>Response.json(data,{status,headers});
    if(origin&&!allowed)return json({error:'Open usage statistics in SharePenny.'},403);
    if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
    if(request.method!=='POST')return json({error:'Use POST.'},405);
    try{
      insist(config.serviceKey&&config.firebaseKey,'Usage statistics are not configured.',503);
      insist((request.headers.get('content-type')||'').includes('application/json'),'Use JSON.',415);
      const reader=request.body?.getReader(),chunks=[];let size=0;
      if(reader)for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>14000){await reader.cancel();insist(false,'Request too large.',413);}chunks.push(value);}
      const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
      let data;try{data=JSON.parse(new TextDecoder().decode(bytes));}catch{insist(false,'Use valid JSON.');}
      insist(data&&typeof data==='object'&&!Array.isArray(data),'Use a usage request.');
      // Hash the edge-provided address before rate limiting. Never persist an IP.
      const ip=request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()||'unknown';
      const key=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(config.serviceKey+':usage-rate:'+ip))),b=>b.toString(16).padStart(2,'0')).join('');
      const rate=await store('sp_usage_store',{p_action:'rate',p_data:{key}});insist(rate.allowed,'Please wait before trying again.',429);
      const user=await identity(request);
      if(['summary','insights','accounts','account','directory-refresh','feedback-list','feedback-update'].includes(data.action)){
        insist(user?.emailVerified===true&&user.email?.toLowerCase()===config.ownerEmail&&user.providerUserInfo?.some(provider=>provider.providerId==='google.com'),'Only the site owner can view usage statistics.',403);
        if(data.action==='feedback-list'){
          insist(['all','feedback','suggestion','problem'].includes(data.kind||'all')&&['all','new','reviewed','resolved'].includes(data.status||'all'),'Choose supported feedback filters.');
          insist(typeof (data.search||'')==='string'&&(data.search||'').length<=120&&Number.isInteger(data.offset||0)&&(data.offset||0)>=0&&(data.offset||0)<=100000,'Use supported feedback search and pagination.');
          return json(await store('sp_feedback_store',{p_action:'list',p_data:{kind:data.kind||'all',status:data.status||'all',search:data.search||'',offset:data.offset||0}}));
        }
        if(data.action==='feedback-update'){
          insist(UUID.test(data.id||'')&&['new','reviewed','resolved'].includes(data.status),'Choose a feedback item and status.');
          return json(await store('sp_feedback_store',{p_action:'update',p_data:{id:data.id,status:data.status}}));
        }
        if(data.action==='directory-refresh'){
          return json(await refreshDirectory());
        }
        if(data.action==='accounts'){
          insist(typeof (data.search||'')==='string'&&(data.search||'').length<=120,'Keep search within 120 characters.');
          insist(['all','regular','active','at_risk','inactive','one_day_trial','no_activity','unobserved','opted_out','disabled'].includes(data.segment||'all')&&['all','yes','no'].includes(data.push||'all')&&['all','observed','unknown'].includes(data.pwa||'all')&&['new','name','active','actions'].includes(data.sort||'new'),'Choose supported account filters.');
          insist(Number.isInteger(data.offset||0)&&(data.offset||0)>=0&&(data.offset||0)<=100000,'Use a valid page.');
          return json(await store('sp_usage_accounts',{p_data:{search:data.search||'',segment:data.segment||'all',push:data.push||'all',pwa:data.pwa||'all',sort:data.sort||'new',offset:data.offset||0,limit:30}}));
        }
        if(data.action==='account'){insist(typeof data.uid==='string'&&data.uid.length>0&&data.uid.length<=128,'Choose an account.');return json(await store('sp_usage_account',{p_uid:data.uid}));}
        insist([7,30,90].includes(data.days),'Choose 7, 30 or 90 days.');
        if(data.action==='summary')return json(await store('sp_usage_summary',{p_days:data.days}));
        const [summary,initial]=await Promise.all([store('sp_usage_summary',{p_days:data.days}),store('sp_usage_insights',{p_days:data.days})]);
        let details=initial,directoryError='';
        if(directory?.configured&&(!details.directorySyncedAt||Date.now()-Date.parse(details.directorySyncedAt)>86400000)){
          try{await refreshDirectory();details=await store('sp_usage_insights',{p_days:data.days});}
          catch{directoryError='Account directory refresh could not finish. Existing figures are retained; use Refresh account directory to retry.';}
        }
        return json({...summary,...details,directoryConfigured:!!directory?.configured,directoryError});
      }
      insist(UUID.test(data.device||''),'Use this device’s usage identifier.');
      const account=!!user?.providerUserInfo?.some(provider=>provider.providerId==='google.com');
      const who=user?(account?'account:':'guest:')+user.localId:'device:'+data.device;
      if(data.action==='feedback-submit'){
        insist(UUID.test(data.id||'')&&['feedback','suggestion','problem'].includes(data.kind),'Choose a feedback type.');
        insist(data.rating===null||Number.isInteger(data.rating)&&data.rating>=1&&data.rating<=5,'Choose 1 to 5 stars.');
        insist(typeof data.message==='string'&&data.message.length<=2000&&(data.rating!==null||data.message.trim().length>0),'Add a rating or a message of up to 2,000 characters.');
        const verified=account&&user.emailVerified===true;
        const result=await store('sp_feedback_store',{p_action:'submit',p_identity:who,p_data:{id:data.id,kind:data.kind,rating:data.rating,message:data.message.trim(),uid:verified?user.localId:null,name:verified?String(user.displayName||'').slice(0,160):'',email:verified?String(user.email||'').slice(0,320):''}});
        if(result.limited)return json({error:'You have sent several messages today. Please try again tomorrow, or contact us by email.'},429);
        return json(result);
      }
      if(data.action==='details-preference'){
        insist(account&&user.emailVerified,'Sign in with Google to share account diagnostics.',403);insist(typeof data.enabled==='boolean','Choose a diagnostic preference.');
        return json(await store('sp_usage_details',{p_action:'preference',p_uid:user.localId,p_data:{enabled:data.enabled}}));
      }
      if(data.action==='preference-status'){
        const preference=await store('sp_usage_store',{p_action:'get_preference',p_identity:who,p_data:{device:data.device}});
        const details=account?await store('sp_usage_details',{p_action:'status',p_uid:user.localId}):{enabled:false};
        if(account){const metadata=accountMetadata(user);if(metadata)await store('sp_usage_directory',{p_action:'self',p_data:{accounts:[metadata]}});}
        return json({...preference,detailsEnabled:details.enabled});
      }
      if(data.action==='preference'){
        insist(typeof data.optOut==='boolean','Choose a usage preference.');
        await store('sp_usage_store',{p_action:'preference',p_identity:who,p_data:{optOut:data.optOut}});
        // A signed-in opt-out also covers this browser's local-only identity.
        if(user)await store('sp_usage_store',{p_action:'preference',p_identity:'device:'+data.device,p_data:{optOut:data.optOut}});
        return json({saved:true});
      }
      insist(data.action==='record','Unknown usage action.');
      insist(['browser','pwa'].includes(data.source)&&['mobile','tablet','desktop'].includes(data.form)&&['Android','iOS','macOS','Windows','Linux','Other'].includes(data.os)&&['Chrome','Edge','Safari','Firefox','Other'].includes(data.browser),'Use coarse device information.');
      insist(Array.isArray(data.events)&&data.events.length>0&&data.events.length<=20,'Use up to 20 events.');
      const events=data.events.map(event=>{
        insist(event&&UUID.test(event.id||'')&&FEATURES.has(event.feature)&&typeof event.at==='string'&&event.at.length<=32&&Number.isFinite(Date.parse(event.at)),'Use a supported usage event.');
        return {id:event.id,feature:event.feature,at:event.at};
      });
      insist(['unknown','unsupported','default','granted','denied'].includes(data.permission||'unknown'),'Use a notification permission signal.');
      insist(data.pushSubscribed===undefined||data.pushSubscribed===null||typeof data.pushSubscribed==='boolean','Use a subscription signal.');
      return json(await store('sp_usage_store',{p_action:'record',p_identity:who,p_data:{device:data.device,source:data.source,form:data.form,os:data.os,browser:data.browser,provider:'Website',permission:data.permission||'unknown',pushSubscribed:data.pushSubscribed??null,events}}));
    }catch(error){return json({error:error.status?error.message:'Usage statistics are temporarily unavailable.'},error.status||503);}
  };
}
