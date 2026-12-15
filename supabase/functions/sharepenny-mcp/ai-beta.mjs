import {ApiError,insist} from './firestore.mjs';
import {tokenCipher} from '../drive/handler.mjs';
import {createNotificationBridge} from './notification-bridge.mjs';
const ordinaryExpense=row=>row?.imported?.recordType!=='payment'&&!/^(?:payments?|settlements?|settle\s*up|repayment)$/i.test(String(row?.imported?.category||'').trim());

export const isAIBetaUser=user=>user?.emailVerified===true&&user.providerUserInfo?.some(p=>p.providerId==='google.com')===true;
export function tokenBetaUser(token){try{const raw=token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'),c=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(raw),x=>x.charCodeAt(0))));return isAIBetaUser({email:c.email,emailVerified:c.email_verified,providerUserInfo:[{providerId:c.firebase?.sign_in_provider}]});}catch{return false;}}
export function aiProvider(clientName=''){
  return /chatgpt|openai/i.test(clientName)?{id:'chatgpt',label:'ChatGPT'}:/claude|anthropic/i.test(clientName)?{id:'claude',label:'Claude'}:/gemini|google/i.test(clientName)?{id:'gemini',label:'Gemini'}:/grok|\bxai\b|x\.ai/i.test(clientName)?{id:'grok',label:'Grok'}:{id:'ai',label:'AI'};
}
// These describe the calling client only when it actually supplies a platform.
// A proxy's generic user-agent is not evidence that the person used the web.
export function aiPlatform({clientName='',userAgent='',declared}={}){
  if(['android','ios','web'].includes(declared))return declared;
  const supplied=clientName+' '+userAgent;
  if(/\bandroid\b/i.test(supplied))return 'android';
  if(/\b(?:iphone|ipad|ipod|ios)\b/i.test(supplied))return 'ios';
  if(/\bweb\b/i.test(clientName)||/Mozilla\/.+\b(?:Chrome|Safari|Firefox|Edg)\//i.test(userAgent))return 'web';
  return 'unknown';
}
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const equal=(a,b)=>JSON.stringify(canonical(a??null))===JSON.stringify(canonical(b??null));
const hash=async value=>{const bytes=new TextEncoder().encode(JSON.stringify(canonical(value))),digest=await crypto.subtle.digest('SHA-256',bytes);return Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');};
const fields=['description','notes','category','amount','date','payer','participants','split','payments','deleted'];
const pathFor=(uid,gid,type='expenses')=>gid==='personal'?`personal/${uid}/${type}`:`groups/${gid}/${type}`;
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
const validId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
const decimal=n=>`${Math.floor(n/100)}.${String(n%100).padStart(2,'0')}`;

export function createAIStore(config,uid,fetcher=fetch){return async(action,data={})=>{
  const response=await fetcher(config.supabaseUrl+'/rest/v1/rpc/sp_ai_beta_store',{method:'POST',signal:AbortSignal.timeout(15000),headers:{apikey:config.serviceKey,Authorization:'Bearer '+config.serviceKey,'Content-Type':'application/json'},body:JSON.stringify({p_action:action,p_uid:uid,p_data:data})});
  if(!response.ok)throw new ApiError('AI activity could not be saved. Retry using the same operation ID.',503,'ai_storage');
  return response.json();
};}
export function createAIBeta({enabled=false,config,uid,name,connection,db,fetcher=fetch,approvedOperation=null,undoOf=null,platform}){
  const store=createAIStore(config,uid,fetcher),provider=aiProvider(connection?.client_name),attribution={...provider,actor:uid,actorName:String(name||'You').slice(0,50),platform:aiPlatform({clientName:connection?.client_name,declared:platform}),channel:undoOf?'app':'mcp'};
  const reviewUrl=operation=>config.siteUrl.replace(/\/$/,'')+'/profile/connections?ai-review='+operation;
  return {enabled,store,attribution,
    async after(operation,at){await store('event_confirm',{operation,at:typeof at?.toJSON==='function'?at.toJSON():at});},
    async settings(){return store('settings');},
    async status(operation){const row=await store('review',{operation});return row?{state:row.state,review_url:reviewUrl(operation)}:null;},
    async before({gid,target,operation,args,action,before,after,people={},groupName=''}){
      if(!enabled)return null;
      const fingerprint=await hash({action,args});
      if(approvedOperation!==operation&&!undoOf){
        const prior=await store('review',{operation});
        if(prior){insist(prior.fingerprint===fingerprint,'Use a new operation ID for a different request.',409);return {saved:false,state:prior.state,review_url:reviewUrl(operation),message:prior.state==='rejected'?'This change was declined. Do not save it.':prior.state==='expired'?'This proposal expired without being saved. Ask the user before preparing a new request.':'This change is waiting for approval in SharePenny. Do not report it as saved.'};}
        if((await store('settings')).reviewRequired){
          const proposal={action,args,groupId:gid,groupName,people,expenseId:target,connectionId:connection.id,provider:attribution,before,after};
          const cipher=await tokenCipher(config.encryptionKey,'sharepenny-ai-review:'+uid+':'+operation,JSON.stringify(proposal));
          await store('review_propose',{operation,fingerprint,cipher});
          return {saved:false,state:'pending',review_url:reviewUrl(operation),message:'Open SharePenny to review the title, amount, payer and individual shares before saving. No expense has been added or changed.'};
        }
      }
      await store('event_prepare',{operation,groupId:gid,expenseId:target,action:undoOf?'undo':['add_expense','record_return'].includes(action)?'add':action==='delete_expense'?'delete':action==='restore_expense'?'restore':'edit',attribution:{...attribution,...(undoOf?{undoOf}:{}),connectionId:connection.id}});
      return null;
    },
  };
}

export function undoPlan(event,current,source){
  insist(event&&source&&event.actor===source.uid&&source.expense_id===event.targetId,'This AI change is unavailable.',404);
  insist(current&&(!current.deleted||event.after?.deleted),'This expense is no longer available.',409);
  if(!event.before){insist(current.lastOperationId===source.operation,'This expense changed after it was added. Edit it instead of removing later changes.',409);return {action:'delete_expense',patch:{},changed:['deleted']};}
  const changed=fields.filter(k=>!equal(event.before[k],event.after?.[k]));
  insist(changed.length,'There are no expense fields to restore.',409);
  insist(changed.every(k=>equal(current[k],event.after?.[k])),'A value changed again after this AI edit. Open the expense to make your correction.',409,'conflict');
  const patch=Object.fromEntries(changed.filter(k=>k!=='deleted').map(k=>[k,event.before[k]??(['split','payments'].includes(k)?null:k==='notes'?'':event.before[k])]));
  if('amount' in patch)patch.amount=decimal(patch.amount);
  const action=changed.includes('deleted')?(event.before.deleted?'delete_expense':'restore_expense'):'edit_expense';
  return {action,patch,changed};
}

export function createAIBetaRoutes({oauth,config,createService,fetcher=fetch,readBody}){
  const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
  return async(request,path)=>{
    if(!path.startsWith('/ai-beta/'))return null;
    const ctx=await oauth.aiBeta.browserContext(request),{uid,db}=ctx,store=createAIStore(config,uid,fetcher),url=new URL(request.url);
    const decrypt=row=>tokenCipher(config.encryptionKey,'sharepenny-ai-review:'+uid+':'+row.operation,row.cipher,true).then(JSON.parse);
    const checkedGroup=async gid=>{insist(validId(gid),'Choose a group.');if(gid!=='personal'){const g=await db.get('groups/'+gid);insist(g?.data.memberIds?.includes(uid)&&!g.data.deleted,'This group is unavailable.',403);return g;}return null;};
    if(path==='/ai-beta/settings'){
      if(request.method==='GET')return json(await store('settings'));
      insist(request.method==='POST','Use GET or POST.',405);const data=JSON.parse(await readBody(request,2000));insist(typeof data.reviewRequired==='boolean','Choose a review preference.');return json(await store('settings_save',{reviewRequired:data.reviewRequired}));
    }
    if(path==='/ai-beta/events'&&request.method==='GET'){
      const gid=url.searchParams.get('group_id')||'personal';await checkedGroup(gid);
      let rows;if(gid==='personal')rows=await store('events',{groupId:gid});else{
        // Only the verified group member above can reach this service-only feed.
        // It contains source attribution, never expense amounts or private reviews.
        const response=await fetcher(config.supabaseUrl+'/rest/v1/rpc/sp_ai_group_events',{method:'POST',signal:AbortSignal.timeout(15000),headers:{apikey:config.serviceKey,Authorization:'Bearer '+config.serviceKey,'Content-Type':'application/json'},body:JSON.stringify({p_group_id:gid})});
        if(!response.ok)throw new ApiError('AI activity could not be loaded. Try again.',503);rows=await response.json();
      }
      const events=[];
      // Intent is durable before the expense write. Only confirmed audit IDs
      // count as AI activity; a failed write must never produce a false badge.
      for(let i=0;i<rows.length;i+=8)await Promise.all(rows.slice(i,i+8).map(async row=>{let at=row.confirmed_at;if(!row.confirmed){const audit=await db.get(pathFor(uid,gid,'changes')+'/'+row.operation);if(audit?.data.actor!==row.uid||audit.data.targetId!==row.expense_id)return;at=typeof audit.data.at?.toJSON==='function'?audit.data.at.toJSON():audit.data.at;if(row.uid===uid)await store('event_confirm',{operation:row.operation,at});}events.push({operationId:row.operation,expenseId:row.expense_id,groupId:gid,action:row.action,at,provider:{id:row.attribution.id,actor:row.uid,actorName:row.attribution.actorName}});}));
      return json({events});
    }
    if(path==='/ai-beta/reviews'&&request.method==='GET'){
      const rows=await store('reviews'),reviews=[];for(const row of rows){const value=await decrypt(row);reviews.push({operationId:row.operation,state:row.state,createdAt:row.created_at,expiresAt:row.expires_at,...value});}return json({reviews});
    }
    const review=path.match(/^\/ai-beta\/reviews\/([a-f0-9-]{36})$/i);
    if(review){
      const operation=review[1];insist(uuid(operation),'Choose a valid request.');const row=await store('review',{operation});insist(row&&row.cipher&&new Date(row.expires_at)>new Date(),'This request expired. Ask your AI to prepare it again.',404);const proposal=await decrypt(row);
      if(request.method==='GET')return json({operationId:operation,state:row.state,expiresAt:row.expires_at,...proposal});
      insist(request.method==='POST','Use GET or POST.',405);const input=JSON.parse(await readBody(request,2000));
      if(input.action==='reject'){insist(row.state==='pending','This request is already being processed.',409);await store('review_finish',{operation,state:'rejected'});return json({saved:false,state:'rejected'});}
      insist(input.action==='approve','Choose Save or Discard.');const claim=await store('review_claim',{operation});insist(claim,'This request was already handled or is being saved.',409);
      try{
        const connection=await oauth.aiBeta.connection(proposal.connectionId,uid);await checkedGroup(proposal.groupId);
        const aiBeta=createAIBeta({enabled:true,config,uid,name:proposal.provider.actorName,connection,db,fetcher,approvedOperation:operation,platform:proposal.provider.platform||'unknown'});
        const service=createService({...ctx,scope:connection.scope,siteUrl:config.siteUrl,aiBeta,notifications:createNotificationBridge(config,uid,fetcher,'mcp')});
        const result=await service[proposal.action]({...proposal.args,expected_currency:proposal.after.currency});
        await store('review_finish',{operation,state:'approved'});return json({saved:true,state:'approved',expense:result});
      }catch(error){await store('review_finish',{operation,state:'pending'}).catch(()=>{});throw error;}
    }
    if(path==='/ai-beta/undo'&&request.method==='POST'){
      const input=JSON.parse(await readBody(request,4000)),gid=input.groupId||'personal';insist(uuid(input.targetOperation)&&validId(input.expenseId),'Choose an AI change.');const g=await checkedGroup(gid),source=await store('event',{operation:input.targetOperation});
      insist(source?.group_id===gid&&source.expense_id===input.expenseId&&source.action!=='undo','This AI change is unavailable.',404);
      const [audit,current]=await Promise.all([db.get(pathFor(uid,gid,'changes')+'/'+input.targetOperation),db.get(pathFor(uid,gid)+'/'+input.expenseId)]);const plan=undoPlan(audit?.data,current?.data,source);
      if(g&&['delete_expense','restore_expense'].includes(plan.action)){
        const admin=g.data.adminIds.includes(uid);
        const author=!admin&&plan.action==='delete_expense'&&ordinaryExpense(current.data)&&(current.data.createdBy===uid||await db.get(`groups/${g.id}/accountClaims/${uid}`).then(claim=>!!claim&&claim.data.sourceUid===current.data.createdBy&&claim.data.personId===g.data.personUsers[uid]));
        insist(admin||author,'Only the expense author or a group admin can remove it. Only a group admin can restore it.',403);
      }
      const preview={groupId:gid,expenseId:input.expenseId,targetOperation:input.targetOperation,currentVersion:current.data.version,title:current.data.description,currency:current.data.currency,people:g?.data.people||{},beforeParticipants:current.data.participants||[],afterParticipants:audit.data.before?.participants||[],action:plan.action,changes:plan.changed.map(field=>({field,before:current.data[field]??null,after:audit.data.before?.[field]??(field==='deleted'?true:null)}))};
      if(input.preview===true)return json(preview);
      insist(uuid(input.operationId)&&input.expectedVersion===current.data.version,'The expense changed. Preview the correction again.',409);
      const connection={id:'sharepenny-beta-ui',client_name:'SharePenny'},aiBeta=createAIBeta({enabled:true,config,uid,name:ctx.name,connection,db,fetcher,approvedOperation:input.operationId,undoOf:input.targetOperation});
      const service=createService({...ctx,siteUrl:config.siteUrl,aiBeta,scope:['read','write',...(g?.data.adminIds.includes(uid)?['admin']:[])]});
      const result=await service[plan.action]({group_id:gid,expense_id:input.expenseId,operation_id:input.operationId,expected_version:current.data.version,...plan.patch});return json({saved:true,expense:result});
    }
    return json({error:'Not found.'},404);
  };
}
