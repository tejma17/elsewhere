// Pocket uses a bounded hierarchy, not a history entry for every selected tab.
// Home is a real baseline: Back there is left to the browser/installed app.
const KEY = 'pocketNavigation';
const VERSION = 1;
let installed = null;
export const pocketNavigation = () => installed;
export const setPocketNavigation = navigation => { installed = navigation; };
const page = url => ({kind:'page',url});
const same = (a,b) => a?.kind === b?.kind && a?.url === b?.url && a?.id === b?.id;
const prefix = (a,b) => a.length <= b.length && a.every((value,index)=>same(value,b[index]));
export function pocketLocation(value, origin = 'https://elsewhere.web.app', base = '/beta') {
 const url = new URL(value,origin);
 if(url.origin !== origin || base&&!url.pathname.startsWith(base+'/')&&url.pathname!==base)return null;
 const path=(base?url.pathname.slice(base.length):url.pathname).replace(/\/$/,'') || '/';
 if(path!=='/'&&!/^\/(?:trips(?:\/[0-9a-f-]{36})?|uploads|you|connections|notifications|how-to-use)$/i.test(path))return null;
 return (base+(path==='/'?'':path)||'/')+url.search+url.hash;
}
export function pocketTripView(value) {
 const url=new URL(value,'https://elsewhere.web.app'),requested=url.searchParams.get('tab');
 return {tab:['itinerary','places','checklist','documents','expenses','people'].includes(requested)?requested:'itinerary',betaRoute:requested==='map'||requested==='route'};
}
export function pocketPageChain(value, previous = [], base = '/beta') {
 const url = pocketLocation(value,'https://elsewhere.web.app',base);if(!url)return null;
 const parsed=new URL(url,'https://elsewhere.web.app'),path=(base?parsed.pathname.slice(base.length):parsed.pathname)||'/',home=base||'/';
 if(path==='/')return [page(url)];
 const trip=path.match(/^\/trips\/([0-9a-f-]{36})$/i);
 if(trip){
  const library=previous.filter(item=>item.kind==='page').find(item=>new URL(item.url,'https://elsewhere.web.app').pathname===`${base}/trips`);
  const parents=[page(home),...(library?[page(library.url)]:[])];
  const itinerary=page(`${base}${path}?tab=itinerary`),view=pocketTripView(url);
  if(view.tab==='itinerary'&&!view.betaRoute){parsed.searchParams.set('tab','itinerary');return [...parents,page(parsed.pathname+parsed.search+parsed.hash)];}
  return [...parents,itinerary,page(url)];
 }
 if(['/trips','/uploads','/you'].includes(path))return [page(home),page(url)];
 const prior=previous.filter(value=>value.kind==='page');
 const existing=prior.findIndex(value=>new URL(value.url,'https://elsewhere.web.app').pathname===parsed.pathname);
 if(existing>=0)return [...prior.slice(0,existing),page(url)];
 return [...(prior.length?prior:[page(home)]),page(url)];
}
export function createPocketNavigation({history,location,base='/beta',onChange=()=>{},makeId=()=>globalThis.crypto.randomUUID()} = {}) {
 let token=null,chain=[],pending=null,serial=Promise.resolve(),disposed=false;
 const url=()=>location.pathname+location.search+location.hash;
 const marker=state=>state?.[KEY];
 const write=(method,next,state={})=>{
  chain=next;
  const fromTrips=chain.some(item=>item.kind==='page'&&new URL(item.url,location.origin).pathname===`${base}/trips`);
  history[method]({...state,tripReturn:fromTrips?'/trips':'/',[KEY]:{version:VERSION,token,chain:structuredClone(chain)}},'',chain.at(-1).url);
 };
 const change=(from,source)=>({from,to:structuredClone(chain.at(-1)),source});
 // Serialize only physical history writes. A slow route fetch must never hold
 // Back behind it; the controller cancels obsolete reads by route generation.
 const deliver=event=>event&&same(event.to,chain.at(-1))?onChange(event):undefined;
 const enqueue=task=>{const result=serial.then(task);serial=result.catch(()=>{});return result;};
 const start=()=>{
  const target=pocketPageChain(url(),[],base);if(!target)return false;
  const saved=marker(history.state);
  if(saved?.version===VERSION&&saved.token&&Array.isArray(saved.chain)&&saved.chain.length&&saved.chain.length<=24&&new URL(saved.chain[0]?.url,location.origin).pathname===(base||'/')&&saved.chain.every(item=>['page','dialog'].includes(item.kind)&&pocketLocation(item.url,location.origin,base))&&saved.chain.at(-1).url===url()){
   token=saved.token;chain=structuredClone(saved.chain);
   // Dialog DOM is private runtime state, not something a refresh can restore.
   // Strip stale dialog entries by returning to their real underlying page.
   return true;
  }
  token=makeId();write('replaceState',[target[0]],history.state);
  for(let length=2;length<=target.length;length++)write('pushState',target.slice(0,length));
  return true;
 };
 const travel=depth=>new Promise((resolve,reject)=>{
  const delta=depth-(chain.length-1);
  if(!delta){resolve();return;}
  pending={resolve,reject};history.go(delta);
 });
 const apply=async target=>{
  let common=0;while(common<chain.length&&common<target.length&&same(chain[common],target[common]))common++;
  const slot=target.length===1?0:Math.min(target.length-1,Math.max(1,common));
  if(chain.length-1>slot)await travel(slot);
  if(target.length===1){write('replaceState',target,history.state);return;}
  for(let index=Math.min(slot,chain.length);index<target.length;index++){
   write(index<chain.length?'replaceState':'pushState',target.slice(0,index+1),index<chain.length?history.state:{});
  }
 };
 const navigate=value=>enqueue(async()=>{
  const target=pocketPageChain(value,chain,base);if(!target)return false;
  if(!chain.length&&!start())return false;
  const from=structuredClone(chain.at(-1));await apply(target);return change(from,'navigate');
 }).then(async event=>{if(!event)return false;await deliver(event);return true;});
 const back=()=>enqueue(async()=>{
  if(chain.length<=1){history.back();return;}
  const from=structuredClone(chain.at(-1));await travel(chain.length-2);return change(from,'pop');
 }).then(deliver);
 const openDialog=id=>enqueue(async()=>{
  if(!chain.length&&!start())return;
  const from=structuredClone(chain.at(-1));
  if(from.kind==='dialog'&&from.id===id)return;
  write('pushState',[...chain,{kind:'dialog',url:from.url,id}]);return change(from,'dialog');
 }).then(deliver);
 const dismissDialogs=()=>enqueue(async()=>{
  let depth=chain.length-1;while(depth>0&&chain[depth].kind==='dialog')depth--;
  if(depth===chain.length-1)return;
  const from=structuredClone(chain.at(-1));await travel(depth);return change(from,'dismiss');
 }).then(deliver);
 const handlePop=event=>{
  if(disposed)return;
  const saved=marker(event.state);
  if(saved?.version!==VERSION||saved.token!==token||!Array.isArray(saved.chain))return;
  const from=structuredClone(chain.at(-1)),previous=chain;
  // Redirects can reconcile a local trip ID in the current entry before its
  // predecessor is revisited. Keep the current branch's authoritative parents.
  chain=saved.chain.length<previous.length?structuredClone(previous.slice(0,saved.chain.length)):structuredClone(saved.chain);
  if(chain.at(-1)?.url!==url())write('replaceState',chain,event.state);
  if(pending){const task=pending;pending=null;task.resolve();return;}
  const target=structuredClone(chain);
  return enqueue(async()=>{
   // An old Forward branch may have a parent that was replaced by another
   // main destination. Rebuild that bounded branch from the real Home entry.
   if(!prefix(target,previous)&&!prefix(previous,target)){
    await travel(0);for(let length=2;length<=target.length;length++)write('pushState',target.slice(0,length));
   }
   return change(from,'pop');
  }).then(deliver);
 };
 const replaceLocation=(state,title,value)=>{
  const next=pocketLocation(value,location.origin,base);if(!next){history.replaceState(state,title,value);return;}
  if(!chain.length){history.replaceState(state,title,next);start();return;}
  const parsed=new URL(next,location.origin),prior=new URL(chain.at(-1).url,location.origin);
  if(parsed.pathname===prior.pathname){const copy=structuredClone(chain);copy[copy.length-1]={...copy.at(-1),url:next};write('replaceState',copy,state);return;}
  // Redirects/local-plan ID reconciliation replace the current branch in place.
  // Keep existing root depth; normal page navigation uses navigate() instead.
  const oldTrip=prior.pathname.match(/\/trips\/([^/]+)$/)?.[1],newTrip=parsed.pathname.match(/\/trips\/([^/]+)$/)?.[1];
  if(oldTrip&&newTrip){const copy=chain.map(item=>({...item,url:item.url.replace(`/trips/${oldTrip}`,`/trips/${newTrip}`)}));copy[copy.length-1].url=next;write('replaceState',copy,state);}
  else {const copy=structuredClone(chain);copy[copy.length-1]=page(next);write('replaceState',copy,state);}
 };
 start();
 return {navigate,back,openDialog,dismissDialogs,handlePop,replaceLocation,get current(){return structuredClone(chain.at(-1));},get chain(){return structuredClone(chain);},async recover(){if(chain.at(-1)?.kind==='dialog')await dismissDialogs();},dispose(){disposed=true;if(pending){pending.reject(new Error('Navigation was closed.'));pending=null;}}};
}
