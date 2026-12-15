import {canonicalExpense} from './source-domain.mjs';
import { tokenCipher } from '../drive/handler.mjs';
import {createNotificationBridge,withExpenseNotifications} from '../sharepenny-mcp/notification-bridge.mjs';
import {createUsageBridge} from '../sharepenny-metrics/bridge.mjs';
import { firestore, ApiError, insist, contains, equals } from './firestore.mjs';
import { CURRENCIES, KINDS, shares, balances, settlePlan, spendingAmount, validateExpense, memberDeparture, cloudPatch } from './source-domain.mjs';
import {linkedSource,sourceStatus,sourceLedger,requireClearPerson} from './lifecycle.mjs';
import {appError,isConflictError} from '../../../public/js/errors.js';
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const ID=/^[A-Za-z0-9_-]{1,128}$/;
const safeId=(id)=>{insist(typeof id==='string'&&ID.test(id),'Choose a valid SharePenny group or person.');return id;};
const uuid=id=>{insist(typeof id==='string'&&UUID.test(id),'Reopen the trip or connection and try again.');return id;};
const hash=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),n=>n.toString(16).padStart(2,'0')).join('');
export const challengeFor=async value=>btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const publicAccount=a=>({connected:!!a.token_cipher,display_name:a.display_name||'',email:a.email||'',connected_at:a.connected_at||null});
const publicGroup=(row,uid)=>({id:row.id,name:row.data.name,kind:row.data.kind,currency:row.data.currency,simplify_debts:row.data.simplifyDebts!==false,avatar:row.data.avatar||0,photoData:row.data.photoData||'',version:row.data.version,admin:row.data.adminIds.includes(uid),person_id:row.data.personUsers[uid],elsewhere_trip_id:row.data.elsewhereTripId||null,members:row.data.personIds.map(id=>({id,...row.data.people[id],owner:row.data.personUsers[row.data.ownerUid]===id,joined:Object.values(row.data.personUsers).includes(id)}))});
const metadata=(data,uid,op,old)=>({...data,version:(old?.version||0)+1,createdBy:old?.createdBy||uid,createdAt:old?.createdAt||null,updatedBy:uid,updatedAt:null,lastOperationId:op});
const stamps=(old,prefix='')=>[prefix+'updatedAt',...(!old?[prefix+'createdAt']:[])];
function audited(db,gid,type,id,data,old,uid,op){
  const next=metadata(data,uid,op,old?.data),event={actor:uid,action:(old?'edit-':'create-')+type,targetId:id,collection:type,at:null,before:old?.data||null,after:next};
  return [db.write(type==='group'?`groups/${gid}`:`groups/${gid}/${type}/${id}`,next,{previous:old,create:!old,stamps:stamps(old)}),db.write(`groups/${gid}/changes/${op}`,event,{create:true,stamps:['at',...stamps(old,'after.')]})];
}
const expenseGroup=row=>({...row.data,id:row.id,cloudUid:true,members:row.data.personIds.map(id=>({id,...row.data.people[id]}))});
const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])])):value;
const personName=name=>String(name||'').normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase();
const matchedElsewhere=(people,user,pid)=>Object.entries(people).some(([id,person])=>id!==user&&person===pid);

function inactiveMatchOwner(participants,group,mapping,identities,traveller){
  const uid=identities[traveller.user_id],person=group.personUsers[uid];
  if(!traveller.active||!person||!group.memberIds.includes(uid)||!group.personIds.includes(person)||group.people[person]?.active!==true)return null;
  if(participants.some(p=>p.active&&p.user_id!==traveller.user_id&&identities[p.user_id]===uid))return null;
  if(Object.entries(group.personUsers).some(([other,pid])=>other!==uid&&pid===person))return null;
  const reservations=Object.keys(mapping).filter(id=>id!==traveller.user_id&&mapping[id]===person);
  if(reservations.length!==1)return null;
  const from=participants.find(p=>p.user_id===reservations[0]&&p.active===false);
  return from?.user_id||null;
}

export function createSharePennyHandler(config,fetcher=fetch){
  const tokenCache=new Map();
  const spOrigin=new URL(config.sharepennyOrigin||'https://sharepenny.web.app').origin;
  const allowed=new Set([...(config.origins||[]),spOrigin]);
  async function rpc(name,args,bearer=config.serviceKey){
    const res=await fetcher(`${config.supabaseUrl}/rest/v1/rpc/ew_${name}`,{method:'POST',headers:{apikey:bearer===config.serviceKey?config.serviceKey:config.publishableKey,Authorization:`Bearer ${bearer}`,'Content-Type':'application/json'},body:JSON.stringify(args)});
    const result=await res.json();
    if(!res.ok){
      const conflict=isConflictError({...result,status:res.status});
      const safe=result.code==='P0001'||result.code==='42501';
      throw new ApiError(conflict?appError({...result,status:409}).message:safe?result.message:'The connection could not be updated. Refresh and try again.',result.code==='42501'?403:conflict?409:400,conflict?'conflict':result.code==='42501'?'permission':'invalid');
    }
    return result;
  }
  const service=(action,actor,data={})=>rpc('sharepenny_service',{p_action:action,p_actor:actor,p_data:data});
  async function firebaseCall(path,body){
    const res=await fetcher(`https://identitytoolkit.googleapis.com/v1/${path}?key=${encodeURIComponent(config.firebaseKey)}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const value=await res.json();
    insist(res.ok,'SharePenny sign-in expired. Sign in there again to connect.',401,'connection');return value;
  }
  async function refresh(refreshToken){
    const res=await fetcher(`https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(config.firebaseKey)}`,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'refresh_token',refresh_token:refreshToken})});
    const value=await res.json();insist(res.ok&&value.id_token&&value.user_id,'Reconnect your SharePenny account to continue.',401,'connection');return value;
  }
  async function context(actor,source='elsewhere'){
    const account=await service('account',actor);
    insist(account.token_cipher,'Connect your SharePenny account to continue.',401,'connection');
    let session=tokenCache.get(actor);
    if(!session||session.cipher!==account.token_cipher||session.until<Date.now()){
      const original=await tokenCipher(config.encryptionKey,`sharepenny:${actor}`,account.token_cipher,true);
      const next=await refresh(original);
      insist(next.user_id===account.firebase_uid,'Reconnect the SharePenny account used for this trip.',401,'connection');
      let cipher=account.token_cipher;
      if(next.refresh_token&&next.refresh_token!==original){cipher=await tokenCipher(config.encryptionKey,`sharepenny:${actor}`,next.refresh_token);await service('rotate_token',actor,{previous:account.token_cipher,token_cipher:cipher});}
      session={token:next.id_token,cipher,until:Date.now()+Math.min(Number(next.expires_in)||3600,3600)*1000-90000};
      if(tokenCache.size>100)tokenCache.clear();tokenCache.set(actor,session);
    }
    return {account,uid:account.firebase_uid,db:withExpenseNotifications(firestore(config.firebaseProject||'sharepenny',session.token,fetcher),createNotificationBridge(config,account.firebase_uid,fetcher,source))};
  }
  const group=async(ctx,id)=>{const row=await ctx.db.get(`groups/${safeId(id)}`);insist(row,'The linked SharePenny group no longer exists. Open Expenses to recover the connection.',404,'group_missing');insist(!row.data.deleted,'The linked SharePenny group was deleted. Open Expenses to recover the connection.',409,'group_deleted');insist(!row.data.importing,'Wait for the SharePenny import to finish.',409,'importing');insist(row.data.memberIds.includes(ctx.uid),'Your SharePenny membership changed. Review people matching in Expenses; you are still part of the trip.',403,'membership');return row;};
  const admin=(ctx,row)=>insist(row.data.adminIds.includes(ctx.uid),'Only SharePenny group admins can do this.',403,'permission');
  const verifiedPerson=(ctx,row)=>{
    const person=row.data.personUsers[ctx.uid];
    insist(person&&row.data.people[person]?.active===true,'Connect the SharePenny account that belongs to this trip to continue.',403,'matching');
    return person;
  };
  const tripExpenseView=(trip,actor,enabled=null,epoch=null)=>rpc('sharepenny_trip_expense_view',{
    p_trip:trip,p_actor:actor,p_enabled:enabled,p_finance_epoch:epoch
  });
  async function expenseViewAdmin(actor,trip,groupId){
    const ctx=await context(actor),row=await group(ctx,groupId);
    insist(row.data.elsewhereTripId===trip,'The SharePenny group link needs an admin’s attention.',409,'matching');
    admin(ctx,row);
    verifiedPerson(ctx,row);
    return {ctx,row};
  }
  async function sharedExpenses(trip,actor,requestedRevision){
    const grant=await tripExpenseView(trip,actor);
    const requireApproval=approved=>insist(approved,'Connect SharePenny to view the expenses for this trip.',403,'permission');
    requireApproval(grant.approved_by);
    const {ctx,row}=await expenseViewAdmin(grant.approved_by,trip,grant.group_id);
    const revisionFor=g=>`${grant.finance_epoch}:${g.version}:${g.ledgerRevision||0}`;
    const revision=revisionFor(row.data),unchanged=requestedRevision===revision;
    let expenses=[],totals;
    if(!unchanged){
      const fields=['deleted','description','amount','currency','date','moneyType','imported.recordType','imported.category'];
      const records=await ctx.db.query(`groups/${row.id}/expenses`,null,null,1000,fields);
      insist(records.length<1000,'Open this large group in SharePenny to see all expenses.',409,'large_group');
      totals={[row.data.currency]:0};
      for(const {data} of records){
        if(data.deleted)continue;
        // Imported payment classifications also apply to older records with a
        // generic moneyType. Keep them out of both the list and shared totals.
        if(data.imported&&!spendingAmount({imported:data.imported,amount:data.amount}))continue;
        const amount=spendingAmount(data);
        if(!amount)continue;
        totals[data.currency]=(totals[data.currency]||0)+amount;
        expenses.push({description:data.description,amount,currency:data.currency,date:data.date});
      }
      const latest=await group(ctx,row.id);
      admin(ctx,latest);
      verifiedPerson(ctx,latest);
      insist(latest.data.elsewhereTripId===trip&&revisionFor(latest.data)===revision,'Expenses changed while loading. Refresh and try again.',409,'conflict');
    }
    const current=await tripExpenseView(trip,actor);
    requireApproval(current.approved_by===grant.approved_by&&current.finance_epoch===grant.finance_epoch&&current.group_id===grant.group_id);
    return unchanged?{unchanged:true,revision}:{revision,expenses,totals};
  }

  async function sponsorFor(s){
    const eligible=s.participants.filter(p=>p.active).map(p=>p.user_id);
    for(const id of [...new Set([s.trip.sharepenny_linked_by,...eligible])].filter(id=>eligible.includes(id))){
      try{const ctx=await context(id),row=await group(ctx,s.trip.sharepenny_group_id);admin(ctx,row);return {ctx,row};}
      catch(error){if(!['connection','permission','membership','group_deleted','group_missing'].includes(error.code)&&![403,404].includes(error.status))throw error;}
    }
    return null;
  }
  // Prepare named people only. Account membership is granted separately, when
  // the traveller signs in and explicitly joins with their own Firebase token.
  async function membership(s,actor,sync=false){
    insist(s.trip.expense_provider==='sharepenny','This trip does not use SharePenny.',409);
    const account=await service('account',actor),source=await linkedSource(s,actor,context);
    const status=sourceStatus(source,s,{...account,user_id:actor});
    const base={...status,connected:!!account.token_cipher,joined:false,can_include:false,issues:[]};
    if(source.state!=='available')return base;
    const sponsor=await sponsorFor(s);
    if(!sponsor){
      if(account.token_cipher){
        try{const own=await context(actor),row=await group(own,s.trip.sharepenny_group_id),pid=row.data.personUsers[own.uid];
          insist(row.data.elsewhereTripId===s.trip.id,'The SharePenny group link needs an admin’s attention.',409,'matching');
          const saved=await own.db.get(`groups/${row.id}/integrations/elsewhere`),mapping=saved?.data.people||{};
          if(!pid||row.data.people[pid]?.active===false||saved?.data.trip_id!==s.trip.id||(mapping[actor]&&mapping[actor]!==pid)||matchedElsewhere(mapping,actor,pid))return {...base,state:'matching',group_name:row.data.name,message:'Your SharePenny account needs a matching review. Ask a SharePenny group admin to review the people in Expenses. Your trip access and balances have not changed.'};
          return {...base,state:'joined',joined:true,can_include:true,group_name:row.data.name,person_id:pid,person_name:row.data.people[pid]?.name||''};
        }catch(error){if(!['connection','permission','membership'].includes(error.code)&&![403,404].includes(error.status))throw error;}
      }
      return {...base,state:'matching',message:'Ask a SharePenny group admin to review the people matching in Expenses. They do not need to be a trip admin.'};
    }
    const {ctx}=sponsor,gid=s.trip.sharepenny_group_id;
    for(let attempt=0;attempt<3;attempt++){
      const row=attempt?await group(ctx,gid):sponsor.row,g=row.data;
      insist(g.elsewhereTripId===s.trip.id,'The SharePenny group link needs an admin’s attention.',409,'matching');
      const integration=await ctx.db.get(`groups/${gid}/integrations/elsewhere`);
      insist(integration?.data.trip_id===s.trip.id,'Ask an admin to review the SharePenny people matching.',409,'matching');
      const identities=await service('people',actor,{trip_id:s.trip.id}),people={...integration.data.people},active=s.participants.filter(p=>p.active),issues=[];
      const next={...g,people:{...g.people},personIds:[...g.personIds],activePersonIds:[...g.activePersonIds]},writes=[],preparedNow=new Set();
      let changed=false;
      const issue=(p,reason)=>issues.push({user_id:p.user_id,name:p.display_name,reason});
      for(const p of active){
        let pid=people[p.user_id],verified=g.personUsers[identities[p.user_id]];
        if(pid&&verified&&pid!==verified){issue(p,'Your connected account belongs to a different person. Ask an admin to review matching; balances have not been merged.');continue;}
        if(!pid&&verified){
          if(matchedElsewhere(people,p.user_id,verified)){issue(p,'This SharePenny person is already matched to another trip member.');continue;}
          pid=verified;if(sync){people[p.user_id]=pid;preparedNow.add(p.user_id);changed=true;}
        }
        if(!pid&&!verified&&(integration.data.deferred||[]).includes(p.user_id)){issue(p,'An admin chose to review this person later. Ask them to confirm the matching.');continue;}
        if(!pid&&sync){
          const sameName=Object.entries(next.people).filter(([,person])=>personName(person.name)===personName(p.display_name));
          if(sameName.length){issue(p,sameName.some(([id])=>Object.values(g.personUsers).includes(id))?'A person with this name has already joined SharePenny. Connect your existing SharePenny account in Elsewhere to verify the match.':'A named person already exists in SharePenny. Ask an admin to confirm the match; no duplicate has been added.');continue;}
          if(next.personIds.length>=50){issue(p,'This SharePenny group has reached its 50-person limit.');continue;}
          pid=(await hash(`elsewhere-person:${s.trip.id}:${p.user_id}`)).slice(0,32);
          if(next.people[pid]){issue(p,'An admin needs to confirm this existing person.');continue;}
          next.people[pid]={name:p.display_name.slice(0,50),active:true,inviteVersion:0};next.personIds.push(pid);next.activePersonIds.push(pid);people[p.user_id]=pid;preparedNow.add(p.user_id);changed=true;
        }
        if(!pid)continue;
        if(account.firebase_uid&&Object.values(g.personUsers).includes(pid)&&g.personUsers[account.firebase_uid]!==pid&&p.user_id===actor){issue(p,'This person is already connected to another SharePenny account. Reconnect the original account; balances have not been moved.');continue;}
        if(matchedElsewhere(people,p.user_id,pid)){issue(p,'This SharePenny person is matched to more than one traveller. Ask an admin to review the matching.');continue;}
        if(!next.people[pid]||next.people[pid].active===false){issue(p,'This person was removed in SharePenny. An admin needs to review their access.');continue;}
        if(!sync||Object.values(g.personUsers).includes(pid)||(!preparedNow.has(p.user_id)&&p.user_id!==actor))continue;
        const previous=await ctx.db.get(`groups/${gid}/integrationInvites/${p.user_id}`);
        if(previous){
          const invite=await ctx.db.get(`invites/${safeId(previous.data.invite_id)}`);
          if(previous.data.person_id!==pid||!invite||invite.data.status!=='pending'||invite.data.revokedAt||invite.data.personName!==next.people[pid].name||invite.data.personVersion!==(next.people[pid].inviteVersion||0))issue(p,'Your SharePenny invitation changed. Ask an admin to review the matching.');
          continue;
        }
        const inviteId=await hash(crypto.randomUUID()+crypto.randomUUID()),person=next.people[pid];
        writes.push(ctx.db.write(`invites/${inviteId}`,{groupId:gid,groupName:g.name,personId:pid,personName:person.name,personVersion:person.inviteVersion||0,recipientEmail:'',createdBy:ctx.uid,createdAt:null,expiresAt:null,status:'pending',usedBy:'',usedAt:null,revokedAt:null},{create:true,stamps:['createdAt']}));
        writes.push(ctx.db.write(`groups/${gid}/integrationInvites/${p.user_id}`,{invite_id:inviteId,person_id:pid,trip_id:s.trip.id},{create:true}));changed=true;
      }
      const deferred=(integration.data.deferred||[]).filter(id=>!people[id]);
      if(sync&&deferred.length!==(integration.data.deferred||[]).length)changed=true;
      if(sync&&changed){
        const op=crypto.randomUUID();
        try{await ctx.db.commit([...audited(ctx.db,gid,'group',gid,next,row,ctx.uid,op),ctx.db.write(`groups/${gid}/integrations/elsewhere`,{...integration.data,people,deferred},{previous:integration}),...writes]);}
        catch(error){if(error.code==='conflict'&&attempt<2)continue;throw error;}
      }
      const pid=people[actor]||g.personUsers[account.firebase_uid],ownIssue=issues.find(p=>p.user_id===actor),person=next.people[pid],joined=!!pid&&g.personUsers[account.firebase_uid]===pid;
      return {...base,group_name:g.name,person_id:pid||null,person_name:person?.name||'',joined,can_include:!!person&&person.active!==false,issues,state:ownIssue?'matching':joined?'joined':pid?'ready':'pending',message:ownIssue?.reason||(!pid?'Ask a SharePenny group admin to review the people matching in Expenses.':'')};
    }
  }

  return async request=>{
    let recordUsage=null,usageFeature=null,usageOperation;
    const origin=request.headers.get('origin');
    const headers={'Content-Type':'application/json','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Vary':'Origin',...(origin&&allowed.has(origin)?{'Access-Control-Allow-Origin':origin}:{}),'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info'};
    const json=(value,status=200)=>{if(status<300&&recordUsage&&usageFeature&&!value?.unchanged)void recordUsage(usageFeature,usageOperation).catch(()=>{});return new Response(JSON.stringify(value),{status,headers});};
    if(origin&&!allowed.has(origin))return json({error:'This connection is not available from this website.'},403);
    if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
    if(request.method!=='POST')return json({error:'Use the connection from elsewhere.'},405);
    try{
      insist(config.encryptionKey&&config.firebaseKey&&config.serviceKey,'SharePenny connection is not configured yet. Please try again later.',503,'setup');
      const raw=await request.text();insist(new TextEncoder().encode(raw).length<=65536,'The submitted details are too long.',413);
      let input;try{input=JSON.parse(raw);}catch{throw new ApiError('Reopen the connection and try again.');}
      const action=input.action;let actor,bearer;
      if(action==='approve_connection'){
        insist(origin===spOrigin,'Finish connecting from the SharePenny sign-in window.',403);
        uuid(input.id);insist(typeof input.id_token==='string'&&typeof input.refresh_token==='string'&&input.id_token.length<16000&&input.refresh_token.length<16000,'Sign in to SharePenny first.');
        const pending=await service('request',null,{id:input.id});
        insist(pending.status==='pending'&&pending.challenge===input.challenge,'This connection expired. Start again in elsewhere.');
        const details=await firebaseCall('accounts:lookup',{idToken:input.id_token}),person=details.users?.[0];
        insist(person&&!person.disabled&&!person.providerUserInfo?.every(p=>p.providerId==='anonymous')&&(person.emailVerified||person.providerUserInfo?.some(p=>p.providerId==='google.com')),'Verify your SharePenny email before connecting.',403);
        const proof=await refresh(input.refresh_token);insist(proof.user_id===person.localId,'Sign in to SharePenny again before connecting.',401);
        const cipher=await tokenCipher(config.encryptionKey,`sharepenny:${pending.user_id}`,proof.refresh_token||input.refresh_token);
        await service('approve',null,{id:input.id,challenge:input.challenge,firebase_uid:person.localId,display_name:person.displayName||person.email?.split('@')[0]||'Traveller',email:person.email||'',token_cipher:cipher});
        return json({approved:true});
      }
      bearer=(request.headers.get('authorization')||'').replace(/^Bearer /i,'');
      insist(bearer,'Sign in to elsewhere to continue.',401,'auth');
      const auth=await fetcher(`${config.supabaseUrl}/auth/v1/user`,{headers:{apikey:config.publishableKey,Authorization:`Bearer ${bearer}`}});
      const account=await auth.json();insist(auth.ok&&account.id,'Sign in to elsewhere again to continue.',401,'auth');actor=account.id;
      const claims=JSON.parse(atob(bearer.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));
      if(['start_connection','claim_connection','disconnect_connection','link_group','transfer_match','join_group','delete_expense','reverse_settlement','recover_group','prepare_leave_trip'].includes(action))insist(!claims.client_id,'Open this step in Elsewhere and confirm it yourself.',403,'permission');
      if(action==='connection')return json(publicAccount(await service('account',actor)));
      if(action==='start_connection'){
        const result=await service('start',actor,{challenge:input.challenge});
        return json({...result,url:`${spOrigin}/connect?request=${result.id}&challenge=${encodeURIComponent(input.challenge)}`});
      }
      if(action==='connection_status')return json(await service('status',actor,{id:uuid(input.id)}));
      if(action==='claim_connection'){
        insist(typeof input.verifier==='string'&&/^[A-Za-z0-9_-]{43,128}$/.test(input.verifier),'Reopen Connect SharePenny.');
        tokenCache.delete(actor);return json(await service('claim',actor,{id:uuid(input.id),challenge:await challengeFor(input.verifier)}));
      }
      if(action==='disconnect_connection'){await service('disconnect',actor);tokenCache.delete(actor);return json({connected:false});}

      if(action==='shared_expenses'||action==='expense_view_settings'){
        insist(!claims.client_id&&!claims.is_anonymous&&!account.is_anonymous,'Sign in to Elsewhere to use the shared expense view.',403,'permission');
        const trip=uuid(input.trip_id);
        if(action==='shared_expenses')return json(await sharedExpenses(trip,actor,input.revision));
        insist(input.enabled===undefined||typeof input.enabled==='boolean','Choose who can view trip expenses.');
        const settings=await tripExpenseView(trip,actor);
        await expenseViewAdmin(actor,trip,settings.group_id);
        const updated=input.enabled===undefined?settings:await tripExpenseView(trip,actor,input.enabled,settings.finance_epoch);
        return json({enabled:Boolean(updated.approved_by)});
      }

      if(['group_status','prepare_leave_trip','recover_group'].includes(action)){
        const snapshot=await rpc('snapshot',{p_trip:uuid(input.trip_id)},bearer);
        insist(snapshot.trip.expense_provider==='sharepenny','This trip no longer uses SharePenny. Refresh the trip.',409,'conflict');
        const account=await service('account',actor),source=await linkedSource(snapshot,actor,context);
        const status=sourceStatus(source,snapshot,{...account,user_id:actor});
        if(action==='group_status')return json(status);
        if(action==='recover_group'){
          insist(snapshot.participants.some(p=>p.user_id===actor&&p.active&&p.role==='admin'),'Only trip admins can recover the expense connection.',403,'permission');
          insist(input.confirm===true&&input.group_id===snapshot.trip.sharepenny_group_id&&input.trip_version===snapshot.trip.version,'Review and confirm the current deleted-group connection first.',409,'conflict');
          insist(['group_deleted','group_missing'].includes(source.state),'The group is active, or its deletion could not be verified. Access or connection errors do not allow unlinking it.',409,'matching');
          // Recovery changes only the trip's provider link. Source debts remain
          // untouched, so a deleted group never needs restoration to disconnect.
          return json(await rpc('recover_sharepenny_group',{p_actor:actor,p_trip:snapshot.trip.id,p_group:input.group_id,p_version:input.trip_version,p_operation:uuid(input.operation_id),p_reason:source.state==='group_deleted'?'deleted':'missing'}));
        }
        insist(source.state!=='access_required',status.message,409,'matching');
        const ledger=await sourceLedger(source);requireClearPerson(ledger,source,actor,account);
        const member=snapshot.participants.find(p=>p.user_id===actor&&p.active);
        return json(await rpc('authorise_sharepenny_departure',{p_actor:actor,p_trip:snapshot.trip.id,p_group:snapshot.trip.sharepenny_group_id,p_version:snapshot.trip.version,p_member_version:member.version,p_revision:ledger.revision}));
      }

      let membershipSnapshot;
      if(['membership','sync_people','join_group'].includes(action)){
        membershipSnapshot=await rpc('snapshot',{p_trip:uuid(input.trip_id)},bearer);
        if(action==='membership'||action==='sync_people')return json(await membership(membershipSnapshot,actor,action==='sync_people'));
        const ready=await membership(membershipSnapshot,actor,true);
        insist(!['matching','admin_needed','pending','access_required','group_deleted','group_missing'].includes(ready.state),ready.message||'Review the SharePenny people matching in Expenses.',409,'matching');
      }

      const ctx=await context(actor,claims.client_id?'mcp':'elsewhere'),{db,uid}=ctx;
      recordUsage=createUsageBridge(config,uid,'elsewhere','Elsewhere',fetcher);
      usageOperation=UUID.test(input.operation_id||'')?input.operation_id:undefined;
      usageFeature=({save_expense:input.record_id?'ai_edit_expense':'ai_add_expense',record_settlement:'ai_record_settlement',create_group:'ai_create_group',join_group:'ai_join_group',history:'ai_get_history',delete_expense:'ai_delete_expense'})[action];
      if(action==='list_groups'){
        const rows=await db.query('groups',contains('memberIds',uid),null,250);
        return json({groups:rows.filter(r=>!r.data.deleted&&!r.data.importing).map(r=>publicGroup(r,uid))});
      }
      const s=membershipSnapshot||await rpc('snapshot',{p_trip:uuid(input.trip_id)},bearer),isAdmin=s.participants.some(p=>p.user_id===actor&&p.active&&p.role==='admin');
      const requireAdmin=()=>insist(isAdmin,'Only trip admins can do this. Ask an admin for help.',403,'permission');
      if(action==='create_group'){
        requireAdmin();insist(s.trip.expense_provider!=='sharepenny','This trip already has a permanent SharePenny group.');
        const name=String(input.name||'').trim(),currency=input.currency||'INR',kind=input.kind||'Trip',avatar=input.avatar??0;
        insist(name.length>0&&name.length<=50&&CURRENCIES.includes(currency)&&KINDS.includes(kind)&&Number.isInteger(avatar)&&avatar>=0&&avatar<=4,'Check the group name, type, currency and picture.');
        const id=uuid(input.operation_id),person=id,record={name,currency,kind,avatar,photoData:'',ownerUid:uid,memberIds:[uid],adminIds:[uid],people:{[person]:{name:ctx.account.display_name.slice(0,50),active:true,inviteVersion:0}},personIds:[person],activePersonIds:[person],personUsers:{[uid]:person},lastInviteId:'',lastJoinCode:'',joinVersion:0,importing:false,deleted:false,deletedAt:0,ledgerRevision:0,ledgerOperation:'',ledgerCollection:'',ledgerTarget:''};
        const existing=await db.get(`groups/${id}`);
        if(existing){insist(existing.data.createdBy===uid,'Choose another group.');return json({group:publicGroup(existing,uid)});}
        await db.commit(audited(db,id,'group',id,record,null,uid,id));return json({group:publicGroup(await group(ctx,id),uid)});
      }
      const linked=s.trip.expense_provider==='sharepenny',gid=linked?s.trip.sharepenny_group_id:safeId(input.group_id||'');
      if(linked&&input.group_id)insist(input.group_id===gid,'The linked SharePenny group cannot be changed.',409);
      if(action==='join_group'){
        insist(linked,'Link a SharePenny group first.');
        try{await group(ctx,gid);return json({joined:true});}catch(error){if(error.status!==403)throw error;}
        let sponsor,source;
        const eligible=s.participants.filter(p=>p.active).map(p=>p.user_id);
        for(const id of [...new Set([s.trip.sharepenny_linked_by,...eligible])].filter(id=>eligible.includes(id))){
          try{const candidate=await context(id),row=await group(candidate,gid);admin(candidate,row);sponsor=candidate;source=row;break;}catch(error){if(!['connection','permission'].includes(error.code)&&error.status!==404)throw error;}
        }
        insist(sponsor&&source,'Ask a SharePenny group admin to connect and review the people matching in Expenses. They do not need to be a trip admin.',403,'matching');
        if(source.data.memberIds.includes(uid))return json({joined:true});
        const integration=await sponsor.db.get(`groups/${gid}/integrations/elsewhere`),pid=integration?.data.people?.[actor];
        insist(pid,'Ask a SharePenny group admin to match you to a person in Expenses first.',403,'matching');
        const invitation=await sponsor.db.get(`groups/${gid}/integrationInvites/${actor}`);
        insist(invitation?.data.invite_id,'Ask a SharePenny group admin to refresh your invitation in Expenses.',403);
        const invite=await db.get(`invites/${safeId(invitation.data.invite_id)}`);
        insist(invite?.data.status==='pending','Your SharePenny invitation changed. Ask an admin to review the matching.',409);
        // Voluntary join uses the existing SharePenny invitation transaction.
        const g=source.data,i=invite.data,op=uuid(input.operation_id),next=metadata({...g,memberIds:[...g.memberIds,uid],personIds:[...new Set([...g.personIds,pid])],activePersonIds:[...new Set([...g.activePersonIds,pid])],personUsers:{...g.personUsers,[uid]:pid},people:{...g.people,[pid]:{name:i.personName,active:true,inviteVersion:i.personVersion}},lastInviteId:invite.id},uid,op,g);
        await db.commit([db.write(`groups/${gid}`,next,{previous:source,stamps:['updatedAt']}),db.write(`invites/${invite.id}`,{...i,status:'accepted',usedBy:uid,usedAt:null},{previous:invite,stamps:['usedAt']}),db.write(`groups/${gid}/changes/${op}`,{actor:uid,action:'join-group',targetId:gid,collection:'group',at:null,before:null,after:null},{create:true,stamps:['at']})]);
        return json({joined:true});
      }
      let g;try{g=await group(ctx,gid);}catch(error){if(linked&&error.status===403)throw new ApiError('Join the linked SharePenny group to view expenses.',403,'membership');throw error;}
      if(['update_group','add_person','remove_person','unlink_group'].includes(action)){
        requireAdmin();admin(ctx,g);insist(linked,'Link a SharePenny group first.',409);
        const op=uuid(input.operation_id),fingerprint=await hash(JSON.stringify(canonical(input))),receipt=await db.get(`groups/${gid}/integrationOperations/${op}`);
        if(receipt){insist(receipt.data.actor===uid&&receipt.data.fingerprint===fingerprint,'This request ID was already used for different details.',409);return json({saved:true});}
        insist(Number.isInteger(input.group_version)&&input.group_version===g.data.version,'The group changed. Reopen expense settings and try again.',409,'conflict');
        if(action==='unlink_group'){
          insist(input.confirm===true&&input.trip_version===s.trip.version,'Review and confirm unlinking the current group.',409,'conflict');
          return json(await rpc('unlink_sharepenny_group',{p_actor:actor,p_trip:s.trip.id,p_group:gid,p_version:s.trip.version,p_operation:op}));
        }
        let next={...g.data};
        if(action==='update_group'){
          const name=String(input.name||'').trim(),currency=input.currency;
          insist(name.length>0&&name.length<=50&&CURRENCIES.includes(currency)&&typeof input.simplify_debts==='boolean','Check the group name, currency and debt setting.');
          next={...next,name,currency,simplifyDebts:input.simplify_debts};
        }else if(action==='add_person'){
          const name=String(input.name||'').trim(),pid=op;
          insist(name.length>0&&name.length<=50&&next.personIds.length<50,'Enter a name and keep the group within 50 people.');
          insist(!Object.values(next.people).some(person=>person.active!==false&&personName(person.name)===personName(name)),'A person with this name is already in the group. Match them instead.');
          next={...next,people:{...next.people,[pid]:{name,active:true,inviteVersion:0}},personIds:[...next.personIds,pid],activePersonIds:[...next.activePersonIds,pid]};
        }else{
          const pid=safeId(input.person_id),expenseRows=await db.query(`groups/${gid}/expenses`),paymentRows=await db.query(`groups/${gid}/settlements`);
          insist(expenseRows.length<1000&&paymentRows.length<1000,'Open this large group in SharePenny to manage people.',409);
          const native=expenseGroup(g),state={expenses:expenseRows.map(row=>({...row.data,groupId:gid})),settlements:paymentRows.map(row=>({...row.data,groupId:gid}))};
          let changed;try{changed=memberDeparture(state,native,pid,uid);}catch(error){throw new ApiError(error.message,400,'validation');}
          next={...next,...cloudPatch(changed)};
        }
        await db.commit([...audited(db,gid,'group',gid,next,g,uid,op),db.write(`groups/${gid}/integrationOperations/${op}`,{actor:uid,fingerprint,target_id:gid},{create:true})]);return json({saved:true});
      }
      if(action==='preview_link'){
        if(!linked)requireAdmin();admin(ctx,g);insist(!g.data.elsewhereTripId||g.data.elsewhereTripId===s.trip.id,'This SharePenny group is already linked to another trip.');
        const [identities,saved]=await Promise.all([
          service('people',actor,{trip_id:s.trip.id}),db.get(`groups/${gid}/integrations/elsewhere`)
        ]);
        const mapping=saved?.data.people||{};
        const canTransfer=linked&&!claims.client_id&&g.data.elsewhereTripId===s.trip.id&&saved?.data.trip_id===s.trip.id;
        const people=await Promise.all(s.participants.filter(p=>p.active).map(async p=>{
          const verified=g.data.personUsers[identities[p.user_id]]||null;
          const previous=mapping[p.user_id]||null;
          const from=canTransfer&&inactiveMatchOwner(s.participants,g.data,mapping,identities,p);
          const row={user_id:p.user_id,name:p.display_name,person_id:verified||previous,saved_person_id:previous,verified_person_id:verified};
          if(from){
            const connection=await service('account',p.user_id);
            if(connection.token_cipher&&connection.firebase_uid===identities[p.user_id])row.transfer_from_user_id=from;
          }
          return row;
        }));
        return json({group:publicGroup(g,uid),trip_version:s.trip.version,reserved_people:mapping,people,has_native_expenses:s.expenses.some(x=>!x.deleted)||s.settlements.some(x=>!x.deleted)});
      }
      if(action==='transfer_match'){
        insist(linked&&g.data.elsewhereTripId===s.trip.id&&input.group_id===gid,'Review the current SharePenny group in Expenses.',409,'matching');
        admin(ctx,g);
        insist(input.confirm===true,'Confirm the transfer in Expenses.',409,'matching');
        const op=uuid(input.operation_id),travellerId=uuid(input.user_id),from=uuid(input.from_user_id),person=safeId(input.person_id);
        const traveller=s.participants.find(p=>p.user_id===travellerId&&p.active);
        insist(traveller&&travellerId!==from,'Choose an active traveller.',409,'matching');
        const path=`groups/${gid}/integrations/elsewhere`;
        const [saved,identities,connection,receipt]=await Promise.all([
          db.get(path),service('people',actor,{trip_id:s.trip.id}),service('account',travellerId),db.get(`groups/${gid}/changes/${op}`)
        ]);
        insist(saved?.data.trip_id===s.trip.id,'Review the current SharePenny group in Expenses.',409,'matching');
        const linkedUid=identities[travellerId];
        insist(connection.token_cipher&&connection.firebase_uid===linkedUid&&g.data.personUsers[linkedUid]===person&&g.data.memberIds.includes(linkedUid)&&g.data.people[person]?.active===true,'The traveller needs to connect the verified SharePenny account.',409,'matching');
        const mapping=saved.data.people;
        if(receipt){
          insist(receipt.data.actor===uid&&receipt.data.action==='edit-group'&&receipt.data.after?.lastOperationId===op&&receipt.data.after?.version===input.group_version+1&&mapping[travellerId]===person&&!mapping[from]&&!matchedElsewhere(mapping,travellerId,person),'This request is no longer current. Reopen the matching and review it again.',409,'conflict');
          return json({transferred:true});
        }
        insist(s.trip.version===input.trip_version&&g.data.version===input.group_version,'The trip or group changed. Reopen the matching and review it again.',409,'conflict');
        insist(inactiveMatchOwner(s.participants,g.data,mapping,identities,traveller)===from,'This match cannot be transferred. Reopen the matching and review it again.',409,'matching');
        const people={...mapping,[travellerId]:person};
        delete people[from];
        const deferred=(saved.data.deferred||[]).filter(id=>id!==travellerId);
        await db.commit([
          ...audited(db,gid,'group',gid,g.data,g,uid,op),
          db.write(path,{...saved.data,people,deferred},{previous:saved})
        ]);
        return json({transferred:true});
      }
      if(action==='link_group'){
        if(!linked)requireAdmin();admin(ctx,g);
        const op=uuid(input.operation_id),integration=await db.get(`groups/${gid}/integrations/elsewhere`),oldAudit=await db.get(`groups/${gid}/changes/${op}`);
        if(oldAudit){
          insist(oldAudit.data.actor===uid&&oldAudit.data.action==='edit-group'&&oldAudit.data.after?.elsewhereTripId===s.trip.id&&integration?.data.trip_id===s.trip.id,'This request was already used. Reopen the people matching and try again.',409);
          if(!linked)await service('link',actor,{trip_id:s.trip.id,group_id:gid,version:input.trip_version});
          return json({linked:true,group_id:gid});
        }
        insist(Number.isInteger(input.trip_version)&&s.trip.version===input.trip_version,'The trip changed. Review the matching again.',409);
        insist(Number.isInteger(input.group_version)&&g.data.version===input.group_version,'The SharePenny group changed. Review the matching again.',409);
        insist(!g.data.elsewhereTripId||g.data.elsewhereTripId===s.trip.id,'This SharePenny group is already linked to another trip.',409);
        const identities=await service('people',actor,{trip_id:s.trip.id}),active=s.participants.filter(p=>p.active),activeIds=new Set(active.map(p=>p.user_id)),previousPeople=integration?.data.people||{},people={...previousPeople},deferred=(integration?.data.deferred||[]).filter(id=>!activeIds.has(id)),selected=new Set(Object.entries(people).filter(([id])=>!activeIds.has(id)).map(([,pid])=>pid)),invites=[],privateInvites=[];
        for(const key of ['separate_people','confirm_remap','confirm_joined'])insist(input[key]===undefined||(Array.isArray(input[key])&&input[key].length<=50&&input[key].every(id=>activeIds.has(id))),'Review the people matching before saving.');
        const next={...g.data,people:{...g.data.people},personIds:[...g.data.personIds],activePersonIds:[...g.data.activePersonIds],elsewhereTripId:s.trip.id};
        insist(input.matches&&typeof input.matches==='object'&&!Array.isArray(input.matches),'Review the people matching.');
        for(const p of active){
          insist(Object.hasOwn(input.matches,p.user_id),'A traveller was added. Reopen the matching and review everyone.',409,'matching');
          let pid=input.matches[p.user_id],verified=g.data.personUsers[identities[p.user_id]];
          if(verified){insist(pid===verified,'An existing SharePenny account must keep its own person.');}
          if(previousPeople[p.user_id]&&previousPeople[p.user_id]!==pid)insist(input.confirm_remap?.includes(p.user_id),'Confirm the changed match. Previous expenses and balances stay with the previous person.',409,'matching');
          if(pid==='later'){delete people[p.user_id];deferred.push(p.user_id);continue;}
          if(pid==='new'){
            insist(!verified,'Use the existing verified SharePenny person.');
            const sameName=Object.values(next.people).some(person=>personName(person.name)===personName(p.display_name));
            insist(!sameName||input.separate_people?.includes(p.user_id),'A person with this name already exists in SharePenny. Connect their existing account, or confirm these are different people. No duplicate was added.',409,'matching');
            pid=(await hash(`${op}:${p.user_id}`)).slice(0,32);
            next.people[pid]={name:p.display_name.slice(0,50),active:true,inviteVersion:0};next.personIds.push(pid);next.activePersonIds.push(pid);
          }else{
            safeId(pid);insist(next.people[pid]?.active!==false&&next.people[pid],'Choose an active SharePenny person.');
            insist(!Object.values(g.data.personUsers).includes(pid)||verified===pid||previousPeople[p.user_id]===pid||input.confirm_joined?.includes(p.user_id),'Confirm that this traveller and the existing SharePenny person are the same person. They still need to connect their own account to access expenses.',409,'matching');
          }
          insist(!active.some(other=>other.user_id!==p.user_id&&g.data.personUsers[identities[other.user_id]]===pid),'This SharePenny account belongs to a different traveller. No matches were changed.',409,'matching');
          insist(!selected.has(pid),'Match each SharePenny person only once.');selected.add(pid);people[p.user_id]=pid;
          if(!Object.values(g.data.personUsers).includes(pid)){
            const oldInvite=await db.get(`groups/${gid}/integrationInvites/${p.user_id}`),existing=oldInvite?.data.person_id===pid?await db.get(`invites/${safeId(oldInvite.data.invite_id)}`):null;
            if(existing?.data.groupId===gid&&existing.data.personId===pid&&existing.data.personName===next.people[pid].name&&existing.data.status==='pending'&&!existing.data.revokedAt&&existing.data.personVersion===(next.people[pid].inviteVersion||0))continue;
            const token=crypto.randomUUID()+crypto.randomUUID(),inviteId=await hash(token),person=next.people[pid];
            invites.push(db.write(`invites/${inviteId}`,{groupId:gid,groupName:g.data.name,personId:pid,personName:person.name,personVersion:person.inviteVersion||0,recipientEmail:'',createdBy:uid,createdAt:null,expiresAt:null,status:'pending',usedBy:'',usedAt:null,revokedAt:null},{create:true,stamps:['createdAt']}));
            privateInvites.push(db.write(`groups/${gid}/integrationInvites/${p.user_id}`,{invite_id:inviteId,person_id:pid,trip_id:s.trip.id},{previous:oldInvite,create:!oldInvite}));
          }
        }
        insist(people[actor]===g.data.personUsers[uid],'Match yourself to your SharePenny account.');
        insist(next.personIds.length<=50,'SharePenny groups support up to 50 people.');
        insist(Object.keys(people).length<=50,'This trip has reached its SharePenny matching limit. Ask support to review historical matches.');
        const nextIntegration={trip_id:s.trip.id,people,deferred,sponsor:actor};
        if(invites.length||JSON.stringify(canonical(nextIntegration))!==JSON.stringify(canonical(integration?.data))||next.elsewhereTripId!==g.data.elsewhereTripId)await db.commit([...audited(db,gid,'group',gid,next,g,uid,op),db.write(`groups/${gid}/integrations/elsewhere`,nextIntegration,{previous:integration,create:!integration}),...invites,...privateInvites]);
        if(!linked)await service('link',actor,{trip_id:s.trip.id,group_id:gid,version:input.trip_version});
        return json({linked:true,group_id:gid});
      }
      insist(linked,'Link SharePenny to this trip before using its expenses.');
      insist(g.data.elsewhereTripId===s.trip.id,'The SharePenny group link needs an admin’s attention.',409);
      const integration=await db.get(`groups/${gid}/integrations/elsewhere`),mapping=integration?.data.people||{};
      const ownPerson=verifiedPerson(ctx,g);
      insist((!mapping[actor]||mapping[actor]===ownPerson)&&!matchedElsewhere(mapping,actor,ownPerson),'Your SharePenny account belongs to a different traveller in this trip. Review the connection or ask an admin to confirm the matching.',409,'matching');
      const identities=await service('people',actor,{trip_id:s.trip.id});
      const matched=Object.fromEntries(s.participants.filter(p=>p.active).map(p=>[p.user_id,g.data.personUsers[identities[p.user_id]]||mapping[p.user_id]||null]));
      const resolvePerson=id=>{const pid=matched[id]||id;safeId(pid);insist(g.data.personIds.includes(pid),'Match this traveller in SharePenny first.');return pid;};
      if(action==='operation_status'){
        const receipt=await db.get(`groups/${gid}/integrationOperations/${uuid(input.operation_id)}`);
        return json(receipt?.data.actor===uid?{status:'completed',id:receipt.data.target_id}:{status:'unknown'});
      }
      if(action==='history'){
        const rows=await db.query(`groups/${gid}/changes`,input.record_id?equals('targetId',safeId(input.record_id)):null,[{field:{fieldPath:'at'},direction:'DESCENDING'}],50);
        return json({events:rows.map(r=>({...r.data,id:r.id}))});
      }
      if(action==='ledger'||action==='summary'){
        const revision=`${g.data.version}:${g.data.ledgerRevision||0}`;
        if(input.revision===revision)return json({unchanged:true,revision});
        const [expenseRows,paymentRows]=await Promise.all([db.query(`groups/${gid}/expenses`),db.query(`groups/${gid}/settlements`)]);
        const after=await group(ctx,gid);
        insist(after.data.version===g.data.version&&(after.data.ledgerRevision||0)===(g.data.ledgerRevision||0),'The expenses changed while loading. Refresh to see the current balances.',409,'conflict');
        // Never show a partial ledger as a complete balance.
        insist(expenseRows.length<1000&&paymentRows.length<1000,'This large group must be opened in SharePenny to show its complete balances.',409,'large_group');
        const expenses=expenseRows.map(r=>({...r.data,id:r.id,groupId:gid,shares:shares(r.data),can_edit:g.data.adminIds.includes(uid)||r.data.createdBy===uid})),settlements=paymentRows.map(r=>({...r.data,id:r.id,groupId:gid}));
        const state={expenses,settlements},nativeGroup=expenseGroup(g),currencies=[...new Set([g.data.currency,...expenses.map(x=>x.currency),...settlements.map(x=>x.currency)])];
        if(action==='summary')return json({provider:'sharepenny',revision,expense_count:expenses.filter(x=>!x.deleted).length,totals:Object.fromEntries(currencies.map(c=>[c,expenses.filter(x=>x.currency===c&&!x.deleted).reduce((n,x)=>n+spendingAmount(x),0)]))});
        const publicData=publicGroup(g,uid);
        publicData.members=publicData.members.map(person=>({...person,left_trip:Object.entries(mapping).some(([user,pid])=>pid===person.id&&s.participants.some(p=>p.user_id===user&&!p.active))&&!Object.values(matched).includes(person.id)}));
        return json({provider:'sharepenny',revision,group:publicData,matches:matched,expenses,settlements,currencies,totals:Object.fromEntries(currencies.map(c=>[c,expenses.filter(x=>x.currency===c&&!x.deleted).reduce((n,x)=>n+spendingAmount(x),0)])),balances:Object.fromEntries(currencies.map(c=>[c,balances(state,nativeGroup,c)])),transfers:settlePlan(state,[nativeGroup]),trip_admin:isAdmin,can_delete:isAdmin&&g.data.adminIds.includes(uid)});
      }
      insist(['save_expense','delete_expense','record_settlement','reverse_settlement'].includes(action),'This SharePenny action is unavailable.');
      const op=uuid(input.operation_id),oldAudit=await db.get(`groups/${gid}/changes/${op}`),type=action.includes('expense')?'expenses':'settlements';
      const fingerprint=await hash(JSON.stringify(canonical({action,trip_id:s.trip.id,...input,operation_id:op})));
      const receipt=await db.get(`groups/${gid}/integrationOperations/${op}`);
      if(receipt){insist(receipt.data.actor===uid&&receipt.data.fingerprint===fingerprint,'This request ID was already used for different details.',409);return json({id:receipt.data.target_id,saved:true});}
      insist(!oldAudit,'This operation already exists. Reload SharePenny before retrying.',409);
      const id=input.record_id?safeId(input.record_id):op,old=await db.get(`groups/${gid}/${type}/${id}`);
      if(input.record_id)insist(old&&old.data.version===input.expected_version,'This record changed. Reload it before editing.',409,'conflict');
      else insist(!old,'This request was already saved. Reload the expenses.',409);
      let next;
      if(action==='save_expense'){
        insist(!old||g.data.adminIds.includes(uid)||old.data.createdBy===uid,'Only the author or a SharePenny admin can edit this expense.',403);
        const base=old?canonicalExpense(old.data):null,data=input.data||{},currency=data.currency||base?.currency||g.data.currency;
        const participants=data.participants?.map(resolvePerson)||base?.participants;
        if(base?.split&&data.participants&&JSON.stringify(participants)!==JSON.stringify(base.participants))insist(Object.hasOwn(data,'split'),'Update the unequal split when changing participants.');
        next={...(base||{}),description:data.description??base?.description,notes:data.notes??base?.notes??'',category:data.category??base?.category??'Other',amount:data.amount??base?.amount,currency,date:data.date||base?.date||new Date().toISOString().slice(0,10),payer:data.payer?resolvePerson(data.payer):base?.payer,participants,split:Object.hasOwn(data,'split')?data.split:base?.split||null,payments:Object.hasOwn(data,'payments')?data.payments:base?.payments||null,deleted:base?.deleted||false};
        insist(!old?.data.deleted,'This expense was removed. An admin can restore it before editing.',409);
        if(old?.data.imported&&!old.data.imported.resolved&&data.confirm_allocation===true){insist(data.payer&&data.participants&&Object.hasOwn(data,'split'),'Confirm the payer and individual shares before completing this expense.');next.imported={...old.data.imported,resolved:true};}
        validateExpense(next,expenseGroup(g),old?.data||null);
      }else if(action==='record_settlement'){
        const data=input.data||{};next={from:resolvePerson(data.from),to:resolvePerson(data.to),amount:data.amount,currency:data.currency||g.data.currency,date:data.date||new Date().toISOString().slice(0,10),notes:String(data.notes||''),deleted:false};
        insist(next.from!==next.to&&Number.isSafeInteger(next.amount)&&next.amount>0&&next.amount<=999999999999&&CURRENCIES.includes(next.currency)&&/^\d{4}-\d{2}-\d{2}$/.test(next.date)&&next.notes.length<=2000,'Check the payment amount, people, date and notes.');
        insist(g.data.adminIds.includes(uid)||[next.from,next.to].includes(g.data.personUsers[uid]),'Only a payment participant or SharePenny admin can record it.',403);
      }else{
        requireAdmin();admin(ctx,g);insist(old,'This record is unavailable.',404);next={...old.data,deleted:input.deleted!==false};
      }
      const writes=audited(db,gid,type,id,next,old,uid,op);
      writes.push(db.write(`groups/${gid}`,{ledgerRevision:(g.data.ledgerRevision||0)+1,ledgerOperation:op,ledgerCollection:type,ledgerTarget:id},{previous:g,mask:['ledgerRevision','ledgerOperation','ledgerCollection','ledgerTarget']}));
      writes.push(db.write(`groups/${gid}/integrationOperations/${op}`,{actor:uid,fingerprint,target_id:id},{create:true}));
      await db.commit(writes);return json({id,saved:true});
    }catch(error){
      if(error instanceof ApiError)return json({error:error.message,kind:error.code},error.status);
      // Native validators contain only field guidance; never expose provider errors.
      if(/^(Check the|Enter a positive|Choose joined|Invalid imported|Imported amounts|Choose an expense|Choose a valid|Keep notes|Individual amounts|Percentages must|Choose a valid split|Update the unequal split|Confirm who paid|Payments must|The original expense|Keep the confirmed)/.test(error?.message||''))return json({error:error.message,kind:'validation'},400);
      return json({error:'SharePenny could not complete this request. Please retry. Your existing expenses are safe.',kind:'network'},503);
    }
  };
}
