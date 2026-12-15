import {ApiError,insist} from './firestore.mjs';
import {balances} from './source-domain.mjs';

// Inspect only the already-linked group. A permission/network failure is never
// evidence of deletion. Different people may administer the two applications.
export async function linkedSource(snapshot,actor,context){
  const ids=[actor,snapshot.trip.sharepenny_linked_by,...snapshot.participants.filter(p=>p.active).map(p=>p.user_id)];
  const active=new Set(snapshot.participants.filter(p=>p.active).map(p=>p.user_id));
  let last;
  for(const id of [...new Set(ids)].filter(id=>active.has(id))){
    try{
      const ctx=await context(id),row=await ctx.db.get(`groups/${snapshot.trip.sharepenny_group_id}`);
      if(!row)return {state:'group_missing',ctx,row:null};
      if(!row.data.memberIds.includes(ctx.uid))continue;
      insist(row.data.elsewhereTripId===snapshot.trip.id,'Review the SharePenny group matching in Expenses before continuing.',409,'matching');
      if(row.data.importing)throw new ApiError('Wait for the SharePenny import to finish.',409,'importing');
      if(row.data.deleted)return {state:'group_deleted',ctx,row};
      return {state:'available',ctx,row};
    }catch(error){
      if(!['connection','permission','membership'].includes(error.code)&&![401,403].includes(error.status))throw error;
      last=error;
    }
  }
  return {state:'access_required',error:last};
}

export function sourceStatus(source,snapshot,account={}){
  const unavailable=['group_deleted','group_missing'].includes(source.state);
  const sourceAdmin=!!account.token_cipher&&!!source.row?.data.adminIds.includes(account.firebase_uid);
  return {state:source.state,trip_version:snapshot.trip.version,group_id:snapshot.trip.sharepenny_group_id,group_name:source.row?.data.name||'SharePenny',
    can_match:sourceAdmin,can_recover:unavailable&&snapshot.participants.some(p=>p.active&&p.role==='admin'&&p.user_id===account.user_id),
    message:source.state==='group_deleted'?'The linked SharePenny group was deleted. A trip admin can disconnect this deleted group and choose how to track new expenses. Its existing history stays in SharePenny.':
      source.state==='group_missing'?'The linked SharePenny group no longer exists. A trip admin can reset this expense connection.':
      source.state==='access_required'?'Connect a SharePenny account that can access this group. Trip membership and SharePenny membership are separate. Ask a SharePenny group admin to review matching in Expenses.':''};
}

export async function sourceLedger(source){
  insist(source.row,'The linked expense group is unavailable. Ask a trip admin to recover the connection first.',409,'group_missing');
  const {ctx,row}=source,gid=row.id;
  const [expenseRows,paymentRows,integration]=await Promise.all([ctx.db.query(`groups/${gid}/expenses`),ctx.db.query(`groups/${gid}/settlements`),ctx.db.get(`groups/${gid}/integrations/elsewhere`)]);
  insist(expenseRows.length<1000&&paymentRows.length<1000,'Open this large group in SharePenny to check the complete ledger.',409,'large_group');
  const latest=await ctx.db.get(`groups/${gid}`);
  insist(latest&&latest.data.version===row.data.version&&(latest.data.ledgerRevision||0)===(row.data.ledgerRevision||0),'Expenses changed while checking. Please retry.',409,'conflict');
  const state={expenses:expenseRows.map(r=>({...r.data,id:r.id,groupId:gid})),settlements:paymentRows.map(r=>({...r.data,id:r.id,groupId:gid}))};
  const group={...row.data,id:gid,members:row.data.personIds.map(id=>({id,...row.data.people[id]}))};
  const currencies=[...new Set([group.currency,...state.expenses.map(x=>x.currency),...state.settlements.map(x=>x.currency)])];
  return {integration,revision:`${group.version}:${group.ledgerRevision||0}`,nets:Object.fromEntries(currencies.map(currency=>[currency,balances(state,group,currency)]))};
}

export function requireClearPerson(ledger,source,actor,account){
  const mapped=ledger.integration?.data.people?.[actor],verified=source.row.data.personUsers[account.firebase_uid];
  insist(!mapped||!verified||mapped===verified,'Review your SharePenny person matching in Expenses before leaving.',409,'matching');
  const person=mapped||verified;
  insist(!person||!Object.entries(ledger.integration?.data.people||{}).some(([user,id])=>user!==actor&&id===person),'This expense person is matched to another traveller. Review matching before leaving.',409,'matching');
  insist(person&&source.row.data.people[person],'Match your account to the correct SharePenny person in Expenses before leaving.',409,'matching');
  insist(Object.values(ledger.nets).every(net=>(net[person]||0)===0),'Settle your outstanding balance in every SharePenny currency before leaving the trip. Other travellers can settle theirs later.',409,'unsettled');
  return person;
}
