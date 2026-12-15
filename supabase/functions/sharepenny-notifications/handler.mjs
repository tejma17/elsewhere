import {noticesFor,validSubscription,isFinancialNotice} from './content.mjs';
import {readBoundedJson,accountRateLimit} from '../_shared/sharepenny-security.mjs';
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i,ID=/^[A-Za-z0-9_-]{1,128}$/;
const insist=(condition,message,status=400)=>{if(!condition)throw Object.assign(new Error(message),{status});};
const equalSecret=async(a,b)=>{const bytes=new TextEncoder(),[x,y]=await Promise.all([a,b].map(v=>crypto.subtle.digest('SHA-256',bytes.encode(v))));return new Uint8Array(x).every((v,i)=>v===new Uint8Array(y)[i]);};
export function createNotificationHandler({config,db,send,prepare=async()=>{},fetcher=fetch}){
  const ready=()=>!!config.enabled&&!!config.serviceKey&&!!config.firebaseKey&&!!config.workerSecret&&!!config.readerConfigured&&!!config.senderConfigured&&/^[A-Za-z0-9_-]{87}$/.test(config.publicKey||'');
  const rpc=async(action,uid='',data={},store='sp_notification_store')=>{
    const response=await fetcher(config.supabaseUrl+'/rest/v1/rpc/'+store,{method:'POST',signal:AbortSignal.timeout(15000),headers:{apikey:config.serviceKey,Authorization:'Bearer '+config.serviceKey,'Content-Type':'application/json'},body:JSON.stringify({p_action:action,p_uid:uid,p_data:data})});
    if(!response.ok)throw new Error('Notification storage is temporarily unavailable.');return response.json();
  };
  async function identity(request){
    const token=(request.headers.get('authorization')||'').match(/^Bearer (.{20,16000})$/i)?.[1];
    insist(token,'Sign in to connect notifications.',401);
    const response=await fetcher('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key='+encodeURIComponent(config.firebaseKey),{method:'POST',signal:AbortSignal.timeout(12000),headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken:token})});
    const user=(await response.json()).users?.[0];insist(response.ok&&user&&!user.disabled,'Sign in again to connect notifications.',401);return user;
  }
  async function drainEvents(uid='',pointer={}){
    const events=await rpc('claim_events',uid,pointer);
    for(const event of events){
      try{
        const personal=event.group_id==='personal';
        const audit=await db.get(personal?`personal/${encodeURIComponent(event.uid)}/changes/${event.operation_id}`:`groups/${event.group_id}/changes/${event.operation_id}`);
        if(!audit){await rpc('retry_event','',{id:event.id});continue;}
        let notices=[];
        const context=event.context||{},fresh=Number.isFinite(Date.parse(audit.at))&&Date.parse(audit.at)>=Date.parse(event.created_at)-300000;
        const compatible=(!context.collection||context.collection===(personal?'expenses':audit.collection))&&(!context.join||audit.action==='join-group');
        if(audit.actor===event.uid&&ID.test(audit.targetId||'')&&fresh&&compatible){
          const [group,profile]=await Promise.all([
            personal?null:db.get(`groups/${event.group_id}`),db.get(`profiles/${encodeURIComponent(audit.actor)}`)
          ]);
          notices=noticesFor(event,audit,group,profile?.name||audit.after?.people?.[audit.after?.personUsers?.[audit.actor]]?.name||audit.before?.people?.[audit.before?.personUsers?.[audit.actor]]?.name||group?.people?.[group.personUsers?.[audit.actor]]?.name||(personal?'You':'A group member'));
        }
        await rpc('complete_event','',{id:event.id,notices});
      }catch{await rpc('retry_event','',{id:event.id});}
    }
  }
  async function drainPushes(){
    await prepare();
    const deliveries=await rpc('claim_deliveries'),groups=new Map(),records=new Map();
    const getGroup=id=>{if(!groups.has(id))groups.set(id,db.get('groups/'+id));return groups.get(id);};
    const getRecord=path=>{if(!records.has(path))records.set(path,db.get(path));return records.get(path);};
    for(let offset=0;offset<deliveries.length;offset+=5)await Promise.all(deliveries.slice(offset,offset+5).map(async job=>{
      // Suppress removed notification types even if an earlier release queued them.
      if(!isFinancialNotice(job.notice)){await rpc('finish_delivery','',{id:job.id,sent:false,gone:false,skipped:true});return;}
      let sent=false,gone=false,skipped=false;
      try{
        const notice=job.notice,group=notice.groupId==='personal'?null:await getGroup(notice.groupId);
        if(!validSubscription(job.subscription)){gone=true;}
        else if(notice.groupId!=='personal'&&(!group||group.deleted||!group.memberIds?.includes(job.uid))){skipped=true;}
        else{
          const collection=notice.collection||'expenses',recordId=notice.recordId||notice.expenseId;
          const current=await getRecord(notice.groupId==='personal'?`personal/${encodeURIComponent(job.uid)}/expenses/${recordId}`:`groups/${notice.groupId}/${collection}/${recordId}`);
          const deletion=['expense_deleted','settlement_deleted'].includes(notice.kind);
          if(!current||current.deleted&&!deletion){skipped=true;}
          else{
          // Details and addresses are never logged or returned to another user.
          await send(job.subscription,{id:job.event_id,uid:job.uid,title:job.hideDetails?'SharePenny':notice.title,body:job.hideDetails?'Your expenses or settlements have an update. Open SharePenny to see it.':notice.body,path:notice.path});
          sent=true;
          }
        }
      }catch(error){gone=[404,410].includes(error?.response?.status||error?.statusCode);}
      await rpc('finish_delivery','',{id:job.id,sent,gone,skipped});
    }));
  }
  return async request=>{
    const origin=request.headers.get('origin'),allowed=new Set([config.siteUrl,...(config.origins||[])]);
    const cors=origin&&allowed.has(origin)?{'Access-Control-Allow-Origin':origin,Vary:'Origin','Access-Control-Allow-Methods':'POST,OPTIONS','Access-Control-Allow-Headers':'Authorization,Content-Type'}:{};
    const json=(value,status=200)=>Response.json(value,{status,headers:{...cors,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
    if(origin&&!allowed.has(origin))return json({error:'Open notifications in SharePenny.'},403);
    if(request.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
    if(request.method!=='POST')return json({error:'Use POST.'},405);
    try{
      insist((request.headers.get('content-type')||'').includes('application/json'),'Use JSON.',415);
      const data=await readBoundedJson(request);
      if(data.action==='config')return json({ready:ready(),publicKey:ready()?config.publicKey:null});
      insist(ready(),'Notification delivery is still being set up.',503);
      if(data.action==='work'){
        insist(await equalSecret(request.headers.get('authorization')||'','Bearer '+config.workerSecret),'Not authorised.',401);
        if(data.uid){insist(typeof data.uid==='string'&&data.uid.length<=128&&ID.test(data.groupId||'')&&UUID.test(data.operationId||''),'Use a queued operation.');}
        await drainEvents(data.uid||'',data);await drainPushes();await rpc('cleanup');return json({processed:true});
      }
      const user=await identity(request),uid=user.localId;
      await accountRateLimit(config,fetcher,'sharepenny-notifications',uid,240);
      if(data.action==='preview')await accountRateLimit(config,fetcher,'sharepenny-notification-preview',uid,3);
      if(data.action==='inbox'){
        if(data.cursor!=null)insist(typeof data.cursor==='object'&&UUID.test(data.cursor.id||'')&&typeof data.cursor.createdAt==='string'&&data.cursor.createdAt.length<=40&&Number.isFinite(Date.parse(data.cursor.createdAt)),'Use a valid notification page.');
        const cursor=data.cursor?{id:data.cursor.id,createdAt:data.cursor.createdAt}:undefined;
        return json(await rpc(data.summary===true?'count':'list',uid,{cursor},'sp_notification_inbox'));
      }
      if(data.action==='read'){
        insist(Array.isArray(data.ids)&&data.ids.length<=100&&data.ids.every(id=>typeof id==='string'&&UUID.test(id)),'Choose up to 100 notifications.');
        return json(await rpc('read',uid,{ids:data.ids},'sp_notification_inbox'));
      }
      if(['prepare','publish'].includes(data.action)){
        insist(ID.test(data.groupId||'')&&UUID.test(data.operationId||''),'Use a saved expense operation.');
        // Older apps await this call before group writes. Acknowledge it quietly
        // so changing the notification policy never blocks joining or settings.
        if(data.collection==='group')return json({accepted:true,notifications:false});
        if(data.action==='prepare'){
          const collection=data.collection||'expenses';insist(['expenses','settlements'].includes(collection),'Use an expense or settlement operation.');
          let context={collection};
          if(data.groupId!=='personal'){
            const group=await db.get('groups/'+data.groupId),member=group?.memberIds?.includes(uid);
            insist(member,'This group is unavailable to your account.',403);
            if(member)context.actorPersonId=group.personUsers?.[uid]||null;
          }
          return json(await rpc('prepare',uid,{groupId:data.groupId,operationId:data.operationId,source:'manual',context}));
        }
        await rpc('prepare',uid,{groupId:data.groupId,operationId:data.operationId});
        await drainEvents(uid,data);await drainPushes();return json({accepted:true});
      }
      // A joined guest already has a private Firebase identity. Notifications
      // need that identity, not a new Google sign-in requirement for groups.
      if(data.action==='subscribe'){
        insist(validSubscription(data.subscription),'The device subscription is not supported.');
        const subscription={endpoint:data.subscription.endpoint,keys:{p256dh:data.subscription.keys.p256dh,auth:data.subscription.keys.auth}};
        return json(await rpc('subscribe',uid,subscription));
      }
      if(['status','unsubscribe','preview'].includes(data.action)){
        insist(typeof data.endpoint==='string'&&data.endpoint.length<=2048,'Choose this device.');
        if(data.action!=='preview')return json(await rpc(data.action,uid,{endpoint:data.endpoint}));
        const subscription=await rpc('preview',uid,{endpoint:data.endpoint});insist(subscription,'Enable notifications on this device first.',404);
        await prepare();await send(subscription,{id:crypto.randomUUID(),uid,title:'SharePenny notifications are ready',body:'This is a preview. New expense alerts will show your own share here.',path:'/groups'});return json({accepted:true});
      }
      if(data.action==='preferences'){
        insist(typeof data.hideDetails==='boolean','Choose a notification preference.');return json(await rpc('preferences',uid,{hideDetails:data.hideDetails}));
      }
      return json({error:'Unknown notification action.'},400);
    }catch(error){return json({error:error.status?error.message:'Couldn’t finish notification setup. Please try again.'},error.status||503);}
  };
}
