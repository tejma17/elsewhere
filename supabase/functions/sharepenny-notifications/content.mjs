import {shares,hasExactShares} from '../sharepenny/source-domain.mjs';
const money=(amount,currency)=>new Intl.NumberFormat('en-IN',{style:'currency',currency,maximumFractionDigits:2}).format(amount/100);
const clean=(value,max=100)=>String(value||'').replace(/[\u0000-\u001f]/g,' ').trim().slice(0,max);
const financialCollections=new Set(['expenses','settlements']);
export const isFinancialNotice=notice=>financialCollections.has(notice?.collection||'expenses')&&/^(?:expense|settlement)_(?:added|updated|deleted|restored)$/.test(notice?.kind||'');
export function noticesFor(event,audit,group,actorName){
  const personal=event.group_id==='personal',actor=clean(actorName||'A group member',50);
  // Membership, invitations, group details and trip links stay in History only.
  if(audit.actor!==event.uid||!financialCollections.has(audit.collection))return [];
  const echo=['mcp','siri','scheduled'].includes(event.source);
  const actorPerson=event.context?.actorPersonId||audit.after?.personUsers?.[event.uid]||audit.before?.personUsers?.[event.uid]||group?.personUsers?.[event.uid];
  const recipients=ids=>[...new Set(ids)].filter(uid=>typeof uid==='string'&&(echo||uid!==event.uid&&(!actorPerson||group?.personUsers?.[uid]!==actorPerson))).slice(0,50);
  const notice=(uid,kind,title,body,extra={})=>({uid,notice:{kind,title:clean(title,150),body:clean(body,300),groupId:event.group_id,collection:personal?'expenses':audit.collection,recordId:audit.targetId,expenseId:audit.targetId,path:'/notifications',...extra}});
  const after=audit.after,before=audit.before;
  if(!after||after.lastOperationId!==event.operation_id||!before&&(after.imported||after.deleted)||!Number.isSafeInteger(after.amount)||after.amount<1||!personal&&(!group||group.deleted||group.importing))return [];
  const payment=audit.collection==='settlements'||!!after.imported&&(after.imported.recordType==='payment'||/^(?:payments?|settlements?|settle\s*up|repayment)$/i.test(String(after.imported.category||'').trim()));
  const keys=payment?['from','to','description','notes','date','amount','currency','deleted']:['description','notes','date','category','amount','currency','payer','participants','split','payments','deleted'];
  const changed=keys.filter(key=>JSON.stringify(before?.[key])!==JSON.stringify(after[key]));
  if(before&&!changed.length)return [];
  const name=personal?'Personal expenses':clean(group.name),deleted=after.deleted&&!before?.deleted,restored=before?.deleted&&!after.deleted;
  const kind=(payment?'settlement_':'expense_')+(deleted?'deleted':restored?'restored':before?'updated':'added');
  const ids=recipients(personal?[event.uid]:group.memberIds||[]),total=money(after.amount,after.currency);
  return ids.map(uid=>{
    const person=group?.personUsers?.[uid],parts=after.participants||[],index=parts.indexOf(person),involved=personal||index>=0||after.payer===person;
    const share=personal?after.amount:index<0?0:shares(after)[person]||0;
    const net=after.imported&&!hasExactShares(after)?after.imported.net:null,ownNet=net&&Object.hasOwn(net,person)?Number(net[person]):null;
    const recordKind=after.moneyType||'expense',ownLabel=recordKind==='deposit'?'Your deposit share ':recordKind==='deposit-return'?'Your deposit return ':recordKind==='refund'?'Your refund ':'Your share ';
    const own=net?(ownNet!==null?'Your balance change '+(ownNet>0?'+':'')+money(ownNet,after.currency):'You’re not involved'):involved?ownLabel+money(share,after.currency):'You’re not involved';
    const amountChange=before&&(before.amount!==after.amount||before.currency!==after.currency)?money(before.amount,before.currency)+' → '+total:null;
    if(payment){
      const payer=after.from,receiver=after.to,payerName=clean(group?.people?.[payer]?.name||'A member',50),receiverName=clean(group?.people?.[receiver]?.name||'a member',50);
      const situation=net?own:person===payer?`You paid ${total} to ${receiverName}`:person===receiver?`You received ${total} from ${payerName}`:'You’re not involved';
      const verb=deleted?'removed':restored?'restored':before?'updated':'recorded';
      const summary=before?amountChange||'Changed '+changed.filter(key=>key!=='deleted').join(', '):net?clean(after.description)||'Imported settlement':`${payerName} paid ${receiverName} ${total}`;
      const involvedPayment=net?!!ownNet:[payer,receiver].includes(person);
      return notice(uid,kind,`${actor} ${verb} a settlement in ${name}`,`${deleted?'Payment removed':summary} · ${deleted?(involvedPayment?'Your balance has been recalculated':net&&ownNet===0?'Your balance is unchanged':'You’re not involved'):situation}`);
    }
    const title=deleted?`${actor} deleted ${clean(after.description)} from ${name}`:restored?`${actor} restored ${clean(after.description)} in ${name}`:before?`${actor} updated ${clean(after.description)} in ${name}`:recordKind==='deposit'?`${actor} recorded a ${total} deposit in ${name}`:recordKind==='deposit-return'?`${actor} recorded a ${total} deposit return in ${name}`:recordKind==='refund'?`${actor} recorded a ${total} refund in ${name}`:`${actor} added ${total} to ${name}`;
    const deletionShare=net?ownNet===0?'Your balance is unchanged':ownNet!==null?'Your balance has been recalculated':'You’re not involved':involved?'Your balance has been recalculated':'You’re not involved';
    const body=deleted?`${total} · ${deletionShare}`:before&&!restored?`${amountChange||'Changed '+changed.map(key=>key==='description'?'title':key).join(', ')} · ${own}`:`${clean(after.description)} · ${own}`;
    return notice(uid,kind,event.source==='scheduled'?title+' (scheduled)':title,body);
  });
}
export function validSubscription(value){
  try{
    const url=new URL(value?.endpoint),host=url.hostname;
    return url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&!url.hash&&value.endpoint.length<=2048&&
      (host==='fcm.googleapis.com'||host==='updates.push.services.mozilla.com'||host.endsWith('.push.apple.com')||host.endsWith('.notify.windows.com'))&&
      /^[A-Za-z0-9_-]{87}$/.test(value.keys?.p256dh||'')&&/^[A-Za-z0-9_-]{22}$/.test(value.keys?.auth||'');
  }catch{return false;}
}
