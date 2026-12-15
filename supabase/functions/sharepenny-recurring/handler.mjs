import {tokenCipher} from '../drive/handler.mjs';
import {firestore,ApiError,insist} from '../sharepenny-mcp/firestore.mjs';
import {createExpenseService} from '../sharepenny-mcp/service.mjs';
import {validateSavedRule,cloudToGroup} from '../sharepenny-mcp/source.mjs';
import {createNotificationBridge} from '../sharepenny-mcp/notification-bridge.mjs';
import {validateRepeatConfig} from '../_shared/sharepenny/recurring-schedule.js';
import {RequestError,readBoundedJson,accountRateLimit} from '../_shared/sharepenny-security.mjs';

const ID=/^[A-Za-z0-9_-]{1,128}$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function scheduleConfig(input,options){try{return validateRepeatConfig(input,options);}catch(error){throw new ApiError(error.message);}}
const scheduledNote=(rule,user)=>[rule.notes,`Added automatically from “${rule.name}”. Scheduled by ${user.displayName||'you'}.`].filter(Boolean).join('\n\n');
const localDate=(at,zone)=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(at)).map(p=>[p.type,p.value]));return `${p.year}-${p.month}-${p.day}`;};
const secretEqual=async(a,b)=>{if(!a||!b)return false;const hash=async s=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)));const [x,y]=await Promise.all([hash(a),hash(b)]);return x.reduce((n,v,i)=>n|(v^y[i]),0)===0;};

export function createRecurringHandler(config,fetcher=fetch,{now=()=>Date.now(),createDB=token=>firestore(config.firebaseProject||'sharepenny',token,fetcher),serviceFactory=createExpenseService}={}){
 const site=config.siteUrl||'https://sharepenny.web.app';
 let readyUntil=0;
 const rpc=async(action,uid='',data={})=>{
  const res=await fetcher(config.supabaseUrl+'/rest/v1/rpc/sp_recurring_store',{method:'POST',signal:AbortSignal.timeout(15000),headers:{apikey:config.serviceKey,Authorization:'Bearer '+config.serviceKey,'Content-Type':'application/json'},body:JSON.stringify({p_action:action,p_uid:uid,p_data:data})});
  const value=await res.json();if(!res.ok){const known=/^(?:This repeat|Only an active|Choose |Keep |Repeat is no longer|The start date|Repeat settings|A repeat |The original start)/.test(value?.message||'');throw new ApiError(known?value.message:'Repeats could not save right now. Your template is safe; retry the repeat.',known?409:503,'recurring');}return value;
 };
 const refresh=async token=>{
  const res=await fetcher('https://securetoken.googleapis.com/v1/token?key='+encodeURIComponent(config.firebaseKey),{method:'POST',signal:AbortSignal.timeout(15000),headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'refresh_token',refresh_token:token})});
  const value=await res.json();if(res.status>=500||res.status===429)throw new ApiError('Google sign-in is temporarily unavailable.',503,'network');insist(res.ok&&value.id_token&&value.user_id,'Reconnect this repeat with Google.',401,'connection');return value;
 };
 const account=async token=>{
  const res=await fetcher('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key='+encodeURIComponent(config.firebaseKey),{method:'POST',signal:AbortSignal.timeout(15000),headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken:token})});
  const value=(await res.json()).users?.[0];if(res.status>=500||res.status===429)throw new ApiError('Google sign-in is temporarily unavailable.',503,'network');insist(res.ok&&value&&!value.disabled&&value.emailVerified===true&&value.providerUserInfo?.some(p=>p.providerId==='google.com'),'Sign in with a verified Google account.',403,'account');return value;
 };
 async function template(db,uid,gid,ruleId,version){
  insist(ID.test(gid)&&ID.test(ruleId),'Choose an available template.');
  const group=gid==='personal'?null:await db.get('groups/'+gid);
  if(gid!=='personal')insist(group&&!group.data.deleted&&!group.data.importing&&group.data.memberIds.includes(uid)&&group.data.adminIds.includes(uid),'Only a current group admin can manage this repeat.',403,'permission');
  const rule=await db.get((gid==='personal'?`personal/${uid}`:`groups/${gid}`)+'/splitRules/'+ruleId);
  insist(rule&&!rule.data.deleted&&rule.data.kind==='repeat','This template was removed. Choose another template.',409);
  insist(rule.data.version===version,'This template changed. Review its details and confirm the repeat again.',409);
  insist(Number.isSafeInteger(rule.data.fixedAmount)&&rule.data.fixedAmount>0,'Save a fixed amount in the template before repeating it.');
  insist((rule.data.recordAs||'expense')==='expense','Automatic repeats support ordinary expenses. Record deposits and refunds yourself.');
  if(group)insist(rule.data.currency===group.data.currency,'The group currency changed. Update the template before repeating it.',409);
  if(!group){const profile=await db.get('profiles/'+uid);insist(rule.data.currency===(profile?.data.currency||'INR'),'Your account currency changed. Update the template before repeating it.',409);}
  try{validateSavedRule(rule.data,group?cloudToGroup(gid,group.data,uid):null);}catch(error){throw new ApiError(error.message,409);}
  return {rule:rule.data,group:group?.data};
 }
 async function work(input){
  insist(typeof input.id==='string'&&UUID.test(input.id)&&Number.isSafeInteger(input.revision)&&input.revision>0,'Invalid repeat job.');
  const claimed=await rpc('claim','',input);if(!claimed)return {accepted:false};
  const {schedule:s,occurrence:o}=claimed,context='sharepenny-recurring:'+s.uid+':'+s.id,ref={id:s.id,revision:s.revision,lease:claimed.lease};
  try{
   const oldToken=await tokenCipher(config.encryptionKey,context,s.cipher,true),session=await refresh(oldToken),user=await account(session.id_token);
   insist(session.user_id===s.uid&&user.localId===s.uid,'Reconnect the same Google account.',401);
   const rotated=await tokenCipher(config.encryptionKey,context,session.refresh_token||oldToken);
   if(session.refresh_token&&session.refresh_token!==oldToken)await rpc('rotate','',{...ref,cipher:rotated});
   const db=createDB(session.id_token);
   const service=serviceFactory({db,uid:s.uid,name:user.displayName||'You',scope:['read','write','admin'],siteUrl:site,moneyTools:true,notifications:createNotificationBridge(config,s.uid,fetcher,'scheduled')});
   // A retry following a successful commit only finalizes the SAME occurrence.
   // It must not recreate a deleted expense, or use an edited template payload.
   const prior=await service.get_operation_status({group_id:s.group_id,operation_id:o.operation_id});
   if(!prior.committed){
    const {rule,group}=await template(db,s.uid,s.group_id,s.rule_id,s.rule_version);
    const occurrenceDate=localDate(s.next_at,s.config.zone);
    if(group?.kind==='Trip'&&group.startDate&&group.endDate)insist(occurrenceDate>=group.startDate&&occurrenceDate<=group.endDate,'The trip dates changed. Review this repeat.',409);
    const notes=scheduledNote(rule,user);insist(notes.length<=2000,'Shorten the template notes to leave room for scheduled attribution.',409);
    const args=o.payload||{group_id:s.group_id,operation_id:o.operation_id,description:rule.description,notes,category:rule.category,date:localDate(s.next_at,s.config.zone),amount:(rule.fixedAmount/100).toFixed(2),expected_currency:rule.currency,...(s.group_id==='personal'?{}:{payer:rule.payer,participants:rule.participants,split:rule.split||null,payments:rule.payments||null})};
    const payload=await rpc('payload','',{...ref,payload:args});
    await service.add_expense(payload);
   }
   await rpc('finish','',{...ref,cipher:rotated});return {recorded:true};
  }catch(error){
   const status=error.status||error.statusCode||500;
   const permanent=status>=400&&status<500&&![408,429].includes(status)&&error.code!=='conflict';
   const message=permanent?(error instanceof ApiError?error.message:'Reconnect this repeat to continue.'):'Could not record this expense yet. SharePenny will retry.';
   await rpc('fail','',{...ref,permanent,message});
   return {recorded:false,retry:!permanent};
  }
 }
 return async request=>{
  const origin=request.headers.get('origin'),allowed=origin===site;
  const headers={'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin',...(allowed?{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization,content-type','Access-Control-Allow-Methods':'POST,OPTIONS'}:{})};
  const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers});
  try{
   if(request.method==='OPTIONS')return new Response(null,{status:allowed?204:403,headers});
   if(request.method==='GET')return json({service:'SharePenny recurring templates',privateBeta:false});
   insist(request.method==='POST','Use POST.',405);
   const input=await readBoundedJson(request,22000);
   if(input?.action==='work'){
    insist(await secretEqual(request.headers.get('authorization')?.replace(/^Bearer /i,''),config.workerSecret),'Unauthorized.',401);
    return json(await work(input));
   }
   insist(allowed,'Open this in SharePenny.',403);
   const token=request.headers.get('authorization')?.match(/^Bearer (.{20,16000})$/i)?.[1];insist(token,'Sign in with Google.',401);
   const user=await account(token),uid=user.localId;
   await accountRateLimit(config,fetcher,'sharepenny-recurring',uid,120,now());
   const gid=input.groupId;insist(typeof gid==='string'&&ID.test(gid),'Choose a group.');
   if(input.action==='list')return json(await rpc('list',uid,{groupId:gid}));
   insist(['save','pause','skip','stop'].includes(input.action),'Choose a supported repeat action.');
   insist(typeof input.ruleId==='string'&&ID.test(input.ruleId)&&Number.isSafeInteger(input.revision)&&input.revision>=0,'Choose an available template.');
   const {schedules}=await rpc('list',uid,{groupId:gid}),existing=schedules.find(s=>s.rule_id===input.ruleId);
   if(input.action==='save'&&input.operationId!==undefined)insist(typeof input.operationId==='string'&&UUID.test(input.operationId),'Choose valid repeat settings.');
   if(input.action==='save'&&input.operationId&&existing?.last_operation_id===input.operationId){const c=scheduleConfig(input.config,{historical:true,now:now()});insist(input.consent===true&&existing.rule_version===input.ruleVersion&&Object.keys(c).every(k=>c[k]===existing.config[k]),'This repeat request changed. Save it again.',409);return json({schedule:existing});}
   insist((existing?.revision||0)===input.revision&&(!existing||existing.id===input.id),'This repeat changed. Open it again.',409);
   if(input.action!=='save'){
    insist(existing,'This repeat is unavailable.',404);
    return json({schedule:await rpc(input.action,uid,{id:existing.id,revision:existing.revision})});
   }
   insist(input.consent===true,'Allow this template to add expenses while the app is closed.');
   const c=scheduleConfig(input.config,{existing,now:now()}),db=createDB(token);
   const {rule,group}=await template(db,uid,gid,input.ruleId,input.ruleVersion);
   scheduleConfig(c,{existing,group,now:now()});
   insist(scheduledNote(rule,user).length<=2000,'Shorten the template notes to leave room for scheduled attribution.');
   if(readyUntil<now()){insist((await rpc('ready')).ready,'Repeats are awaiting private server setup.',503);readyUntil=now()+60000;}
   const id=existing?.id||crypto.randomUUID();let cipher=null;
   // An ordinary edit retains its already approved background grant. New,
   // stopped and failed repeats receive a fresh grant from the same account.
   if(existing?.status!=='active'){
    insist(typeof input.refreshToken==='string'&&input.refreshToken.length>20&&input.refreshToken.length<16000,'Sign in again to enable this repeat.');
    const proof=await refresh(input.refreshToken);insist(proof.user_id===uid,'Use the same Google account.',401);
    cipher=await tokenCipher(config.encryptionKey,'sharepenny-recurring:'+uid+':'+id,proof.refresh_token||input.refreshToken);
   }
   const schedule=await rpc('save',uid,{id,groupId:gid,ruleId:input.ruleId,ruleVersion:rule.version,revision:existing?.revision||0,operationId:input.operationId||crypto.randomUUID(),config:c,cipher,name:rule.name});
   return json({schedule});
  }catch(error){const expected=error instanceof ApiError||error instanceof RequestError;return json({error:expected?error.message:'Repeats are temporarily unavailable.'},expected?(error.status||error.statusCode||400):503);}
 };
}
