import {icon} from '../public/js/icons.js';
import {tripClock} from '../public/js/domain.js';

// Keep completion feedback independent of the network and of the currently
// mounted tab. The original row/version remains the write's concurrency guard.
export function createChecklistFeedback({getContext,getRoot,accept,run=work=>work(),onRefreshError=()=>{},online=()=>globalThis.navigator?.onLine!==false}){
 let scope=null;
 const pending=new Map(),confirmed=new Map(),disabled=new WeakMap(),draggable=new WeakMap(),mounted=new WeakSet();
 const context=()=>{
  const value=getContext()||{},store=value.store;
  return {...value,owner:store?.user?.id||'',account:store?.authUser?.id||'',local:Boolean(store?.local)};
 };
 const same=(a,b)=>a&&b&&a.store===b.store&&a.owner===b.owner&&a.account===b.account&&a.local===b.local&&a.tripId===b.tripId;
 const rollback=record=>{
  if(record.committed)return;
  for(const [row,completed] of record.projected)if(row.version===record.before.version&&row.completed===record.completed)row.completed=completed;
 };
 const syncScope=()=>{
  const current=context();
  if(!same(scope,current)){
   for(const record of pending.values())rollback(record);
   pending.clear();confirmed.clear();scope=current;
  }
  return current;
 };
 const isCurrent=record=>{syncScope();return record.scope===scope&&pending.get(record.before.id)===record;};
 const confirmRow=(row,record)=>{
  if(row.version!==record.before.version||row.completed!==record.completed)return;
  // save_checklist advances this exact version once. A subsequent snapshot
  // supplies its server-generated reminder revision and update metadata.
  row.version=record.before.version+1;
  delete row.reminder_revision;
 };
 const project=(snapshot,record)=>{
  const row=snapshot?.checklist?.find(item=>item.id===record.before.id&&!item.deleted);
  if(!row||row.version!==record.before.version)return;
  if(!record.projected.has(row))record.projected.set(row,row.completed);
  row.completed=record.completed;
  if(record.committed)confirmRow(row,record);
 };
 const reconcile=()=>{
  const current=syncScope();
  if(!current.tripId||!current.snapshot?.trip||current.snapshot.trip.id!==current.tripId)return;
  // A pre-click background request may return after the successful save/read.
  // Keep an acknowledged row version until leaving this account/trip, so that
  // late response cannot briefly undo completion or reuse a stale write guard.
  current.snapshot.checklist=(current.snapshot.checklist||[]).map(row=>{
   const known=confirmed.get(row.id),operation=pending.get(row.id);
   if(!known)return row;
   if(row.version<known.version)return {...known};
   if(!operation?.projected.has(row)||operation.committed)confirmed.set(row.id,{...row});
   return row;
  });
  for(const record of pending.values())project(current.snapshot,record);
 };
 const setDisabled=(button,busy)=>{
  if(busy){if(!disabled.has(button))disabled.set(button,button.disabled);button.disabled=true;}
  else if(disabled.has(button)){button.disabled=disabled.get(button);disabled.delete(button);}
 };
 const paint=()=>{
  reconcile();
  const root=getRoot?.(),current=context(),snapshot=current.snapshot;
  if(!root)return;
  if(!mounted.has(root)){
   mounted.add(root);
   // Reordering versions every row. Do not let a drag race a completion write,
   // including a drag on a different row while that write is outstanding.
   for(const name of ['dragstart','pointerdown'])root.addEventListener(name,event=>{
    syncScope();
    if(pending.size&&event.target.closest('.checklist-grip,[data-checklist-id][draggable]')&&(name==='dragstart'||event.target.closest('.checklist-grip'))){event.preventDefault();event.stopImmediatePropagation();}
   },true);
  }
  const view=root.querySelector('.checklist-view');
  if(!view||!current.tripId||!snapshot?.trip||snapshot.trip.id!==current.tripId)return;
  const items=(snapshot.checklist||[]).filter(row=>!row.deleted),rows=new Map(items.map(row=>[row.id,row])),today=tripClock(snapshot.trip).date;
  for(const element of view.querySelectorAll('[data-checklist-id]')){
   const item=rows.get(element.dataset.checklistId);if(!item)continue;
   const busy=pending.has(item.id),tick=element.querySelector('[data-action="toggle-checklist"]');
   element.classList.toggle('is-complete',Boolean(item.completed));
   if(busy){element.dataset.betaChecklistPending='';element.setAttribute('aria-busy','true');}
   else if(element.hasAttribute('data-beta-checklist-pending')){delete element.dataset.betaChecklistPending;element.removeAttribute('aria-busy');}
   if(tick){tick.setAttribute('aria-pressed',String(Boolean(item.completed)));tick.setAttribute('aria-label',`${item.completed?'Mark incomplete':'Complete'}: ${item.title}`);const html=item.completed?icon('check'):'';if(tick.innerHTML!==html)tick.innerHTML=html;}
   if(item.due_date){const date=element.querySelectorAll('.checklist-meta > span')[item.priority&&item.priority!=='normal'?1:0];date?.classList.toggle('checklist-overdue',!item.completed&&item.due_date<today);}
   for(const button of element.querySelectorAll('button'))setDisabled(button,busy||(pending.size>0&&button.dataset.action==='move-checklist'));
   if(pending.size){if(!draggable.has(element))draggable.set(element,element.draggable);element.draggable=false;}
   else if(draggable.has(element)){element.draggable=draggable.get(element);draggable.delete(element);}
  }
  const done=items.filter(row=>row.completed).length,label=view.querySelector('.checklist-overview > span'),progress=view.querySelector('.checklist-overview progress');
  if(label)label.textContent=`${done} of ${items.length} done`;
  if(progress){progress.max=items.length||1;progress.value=done;}
 };
 const blocks=(action,id)=>{syncScope();return action==='move-checklist'?pending.size>0:['edit-checklist','delete-checklist'].includes(action)&&pending.has(id);};
 const toggle=id=>{
  const current=syncScope(),snapshot=current.snapshot;
  // A disabled button normally prevents repeats; this also covers delegated or
  // programmatic duplicate actions without repeating either writes or errors.
  if(pending.has(id))return Promise.resolve(false);
  if(!current.owner||!current.tripId||snapshot?.trip?.id!==current.tripId)throw new Error('Reopen the trip to update its checklist.');
  if((!online()||snapshot._offline)&&!current.local)throw new Error('You’re offline. Reconnect before changing the trip.');
  const item=snapshot.checklist?.find(row=>row.id===id&&!row.deleted);
  if(!item)throw new Error('This checklist item is no longer available. Refresh and try again.');
  // Planning-session methods are bound to the selected account/store here,
  // rather than being looked up again after an account or route change.
  const save=current.store.saveChecklist,read=current.store.snapshot;
  const record={scope,before:{...item},completed:!item.completed,projected:new Map(),committed:false};
  pending.set(id,record);project(snapshot,record);paint();
  return (async()=>{
   try{
    await run(async()=>{
     await save.call(current.store,current.tripId,{...record.before,completed:record.completed},record.before);
     record.committed=true;
     if(!isCurrent(record))return;
     for(const row of record.projected.keys())confirmRow(row,record);
     const acknowledged=context().snapshot?.checklist?.find(row=>row.id===id);
     if(acknowledged&&acknowledged.version>record.before.version)confirmed.set(id,{...acknowledged});
     paint();
     try{
      const next=await read.call(current.store,current.tripId,{cacheItinerary:true});
      if(!isCurrent(record))return;
      if(next?.trip?.id!==current.tripId||next._offline)throw new Error('Checklist refresh unavailable.');
      const latest=context().snapshot;
      // Concurrent completion reads can finish out of order. Never replace a
      // newer full trip snapshot, or a newer checklist row, with an older one.
      if(Number(latest?.trip?.content_version||0)>Number(next.trip.content_version||0))return;
      const known=new Map((latest?.checklist||[]).map(row=>[row.id,row]));
      next.checklist=(next.checklist||[]).map(row=>Number(known.get(row.id)?.version||0)>Number(row.version||0)?known.get(row.id):row);
      for(const other of pending.values())project(next,other);
      accept(next);
     }catch(error){if(isCurrent(record))onRefreshError(error);}
    });
   }catch(error){
    if(!isCurrent(record))return false;
    rollback(record);throw error;
   }finally{
    if(isCurrent(record)){pending.delete(id);paint();}
   }
   return true;
  })();
 };
 return {toggle,reconcile,paint,blocks};
}
