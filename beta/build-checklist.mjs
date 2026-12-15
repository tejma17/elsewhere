// Keep optimistic completion inside the protected beta bundle. The public app
// retains its existing write/refresh handler until a separate public release.
export function betaChecklistFeedbackSource(source,modulePath){
 const replace=(before,after)=>{if(!source.includes(before))throw new Error('Beta checklist adapter needs review: '+before.slice(0,80));source=source.replace(before,after);};
 source=`import {createChecklistFeedback} from ${JSON.stringify(modulePath)};\n`+source;
 replace('const sharePennyWorkspace=createSharePennyWorkspace(',`const betaChecklistFeedback=createChecklistFeedback({getContext:()=>({store,snapshot,tripId:currentTrip()}),getRoot:()=>app,accept:next=>{snapshot=next;render();},run:async work=>{mutationDepth++;try{return await work();}finally{mutationDepth--;}},onRefreshError:()=>toast("Checklist saved. Reopen the trip to refresh other changes.",true)});\nconst sharePennyWorkspace=createSharePennyWorkspace(`);
 replace('function render() {','function render() {\n  betaChecklistFeedback.reconcile();');
 replace('async function route() {','async function route() {\n  betaChecklistFeedback.reconcile();');
 replace('  mountCollectionTools(app);','  mountCollectionTools(app);\n  betaChecklistFeedback.paint();');
 replace('      const item = (snapshot.checklist || []).find(row => row.id === id && !row.deleted);','      if(betaChecklistFeedback.blocks(action,id))return;\n      const item = (snapshot.checklist || []).find(row => row.id === id && !row.deleted);');
 replace('      if (action === "toggle-checklist") await mutate(() => store.saveChecklist(snapshot.trip.id,{...item,completed:!item.completed},item),source);','      if (action === "toggle-checklist") await betaChecklistFeedback.toggle(id);');
 return source;
}
