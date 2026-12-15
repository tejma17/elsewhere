// Existing first-party feature counters are automatic, including account-linked activity. Never send route IDs, text, files or credentials.
const blocked=()=>navigator.globalPrivacyControl===true||navigator.doNotTrack==='1';
const clientFor=store=>store?.authClient||store?.client;
const userFor=store=>store?.authUser||(!store?.guest&&!store?.demo?store?.user:null);
const formFactor=()=>/iPad|Tablet/i.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1?'tablet':/Android|iPhone|Mobile/i.test(navigator.userAgent)?'mobile':'desktop';
export function createUsage({getStore}){
 let owner=null,client=null,generation=0,ready=false,enabled=false,isOwner=false,queue=[],sending=false,timer,last=0,pageKey='',checking=false,pendingView=null;
 const rpc=async(name,args={})=>{const result=await client.rpc('ew_usage_'+name,args);if(result.error)throw result.error;return result.data;};
 const persist=()=>{try{localStorage.setItem('elsewhere-usage-queue',JSON.stringify({owner,events:queue.slice(-60)}));}catch{}};
 const paint=()=>{for(const link of document.querySelectorAll('[data-usage-owner]'))link.hidden=!isOwner;};
 async function preference(){
  if(!owner||!client||checking||!navigator.onLine)return;checking=true;const visit=generation;
  try{
   let pref=await rpc('preferences',blocked()?{p_enabled:false}:{});if(visit!==generation)return;
   // Enable the existing counters for signed-in accounts once, without an extra write on
   // ordinary visits. Browser privacy signals still suppress collection.
   if(!blocked()&&(!pref.enabled||!pref.details)){pref=await rpc('preferences',{p_enabled:true,p_details:true});if(visit!==generation)return;}
   enabled=pref.enabled&&!blocked();isOwner=pref.owner;ready=true;paint();
   if(!enabled){queue=[];persist();pendingView=null;}else{activity(true);pendingView?.();pendingView=null;void flush();}
  }catch{/* Diagnostics never delay the itinerary. */}finally{if(visit===generation)checking=false;}
 }
 function sync(){
  const store=getStore(),user=userFor(store),next=user?.id||null,nextClient=clientFor(store);
  if(next===owner&&nextClient===client){paint();return;}
  owner=next;client=nextClient;generation++;checking=false;ready=false;enabled=false;isOwner=false;queue=[];pageKey='';pendingView=null;last=0;clearTimeout(timer);
  try{const saved=JSON.parse(localStorage.getItem('elsewhere-usage-queue')||'null');if(saved?.owner===owner)queue=(saved.events||[]).filter(row=>Date.parse(row.at)>Date.now()-7*86400000).slice(-60);}catch{}
  paint();if(owner){if('requestIdleCallback' in window)requestIdleCallback(()=>void preference(),{timeout:3000});else setTimeout(()=>void preference(),1200);}else persist();
 }
 function record(feature){
  if(!owner||!ready||!enabled||blocked())return;
  queue.push({id:crypto.randomUUID(),feature,at:new Date().toISOString(),form:formFactor()});queue=queue.slice(-60);persist();
  clearTimeout(timer);timer=setTimeout(()=>void flush(),10000);
 }
 function activity(force=false){
  if(document.hidden||!ready||!enabled||!force&&Date.now()-last<60000)return;
  const now=Date.now();last=now;let previous=0;
  try{previous=Number(localStorage.getItem('elsewhere-usage-last-'+owner))||0;localStorage.setItem('elsewhere-usage-last-'+owner,String(now));}catch{}
  if(now-previous>30*60000)record('session');record('active');
 }
 function page(view,tab='itinerary',maps=false,demo=false){
  sync();if(demo||!owner)return;
  const key=view+'|'+tab+'|'+maps;if(key===pageKey)return;pageKey=key;
  const feature={dashboard:'home_view',trips:'trips_view',uploads:'documents_view',help:'help_view',notifications:'notifications_view'}[view]||'trip_view';
  // Preference lookup finishes in the background; do not lose the first view.
  const visit=generation;const observe=()=>{if(visit!==generation||!enabled)return;record(feature);if(view==='trip'){record(({itinerary:'itinerary_view',places:'places_view',documents:'documents_view',expenses:'expenses_view',people:'people_view'})[tab]||'trip_view');if(maps&&tab==='itinerary')record('map_view');}};
  if(ready)observe();else pendingView=observe;
 }
 async function flush(){
  if(sending||!ready||!enabled||blocked()||!navigator.onLine||!queue.length)return;
  sending=true;const visit=generation,form=queue[0].form,batch=queue.filter(row=>row.form===form).slice(0,20),sender=client;
  try{
   const session=await sender.auth.getSession();
   if(visit!==generation||session.data?.session?.user?.id!==owner)return;
   const result=await sender.rpc('ew_usage_record',{p_events:batch.map(({id,feature,at})=>({id,feature,at})),p_form:form});if(result.error)throw result.error;
   if(visit!==generation)return;const ids=new Set(batch.map(row=>row.id));queue=queue.filter(row=>!ids.has(row.id));persist();
  }catch{/* Keep a small seven-day retry queue, without blocking saves. */}finally{sending=false;if(visit===generation&&queue.length){clearTimeout(timer);timer=setTimeout(()=>void flush(),60000);}}
 }
 window.addEventListener('online',()=>{void preference();void flush();});
 document.addEventListener('visibilitychange',()=>document.hidden?void flush():activity());
 for(const type of ['pointerdown','keydown'])document.addEventListener(type,()=>activity(),{passive:true});
 document.addEventListener('click',event=>{const action=event.target.closest('[data-action]')?.dataset.action;if(['ai-plan','home-ai-plan'].includes(action))record('ai_prompt_open');if(['import','import-source'].includes(action))record('import_open');});
 window.addEventListener('elsewhere-usage-preference',()=>{ready=false;void preference();});
 return {sync,page,record};
}
