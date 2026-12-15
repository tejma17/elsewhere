import {planEntryMove} from '../public/js/domain.js';

/**
 * Touch presentation for the existing versioned move callback. Desktop native
 * drag stays in itinerary-drag.js. A hold never invokes the icon's Visit action.
 */
export function installPocketTouchDrag({getSnapshot,getContext=()=>null,openDay,onMove,onError,document:doc=globalThis.document}){
 if(!doc?.defaultView)return ()=>{};
 const win=doc.defaultView,animations=new Map(),createdRoutes=new Set(),ghosts=new Set();
 let pending=null,drag=null,busy=false,disposed=false,blockedClick=null,blockTimer=null,hoverTimer=null,hoverDay=null;
 const reduced=()=>win.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
 const online=()=>win.navigator?.onLine!==false;
 const status=doc.createElement('span');status.className='pocket-touch-drag-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');doc.body.append(status);
 const announce=text=>{status.textContent=text;};
 const contextMatches=(before,current)=>before===current||before&&current&&before.store===current.store&&before.owner===current.owner&&before.account===current.account;
 const sameAccount=source=>getSnapshot()?.trip?.id===source.snapshotRef.trip.id&&contextMatches(source.context,getContext());
 const sameTrip=source=>{
  const current=getSnapshot();
  return current===source.snapshotRef&&sameAccount(source);
 };
 const stopPending=()=>{if(pending)win.clearTimeout(pending.timer);pending=null;};
 const stopHover=()=>{win.clearTimeout(hoverTimer);hoverTimer=null;hoverDay=null;};
 const cancelAnimations=()=>{for(const animation of animations.values())animation.cancel();animations.clear();};
 const cleanupRoutes=()=>{for(const route of createdRoutes)if(route.isConnected&&!route.children.length)route.remove();createdRoutes.clear();};
 const rows=()=>[...doc.querySelectorAll('.pocket-itinerary .day-route> :not(.pocket-touch-origin):not(.pocket-touch-ghost)')].filter(node=>!node.closest('.pocket-touch-ghost'));
 const followingEntry=row=>[...row.parentElement.children].slice([...row.parentElement.children].indexOf(row)+1).find(node=>node.matches('.entry[data-entry][data-stage="start"]'))||null;
 function animateLayout(change){
  const before=new Map(reduced()?[]:rows().map(node=>[node,node.getBoundingClientRect()]));
  cancelAnimations();change();
  for(const [node,rect] of before){
   if(!node.isConnected||!node.animate||!rect.height)continue;
   const next=node.getBoundingClientRect(),x=rect.left-next.left,y=rect.top-next.top;
   if(!next.height||Math.abs(x)+Math.abs(y)<.5)continue;
   const animation=node.animate([{transform:`translate(${x}px,${y}px)`},{transform:'none'}],{duration:190,easing:'cubic-bezier(.22,1,.36,1)'});
   animations.set(node,animation);animation.finished.then(()=>{if(animations.get(node)===animation)animations.delete(node);},()=>{});
  }
 }
 function suppressClick(source){
  win.clearTimeout(blockTimer);blockedClick={pointerId:source.pointerId,row:source.row,id:source.id};
  blockTimer=win.setTimeout(()=>{blockedClick=null;},700);
 }
 function click(event){
  if(!blockedClick)return;
  const action=event.target.closest?.('[data-action="visit"]');
  const identifiable=typeof event.pointerId==='number'&&event.pointerId>0;
  const releaseClick=identifiable?event.pointerId===blockedClick.pointerId:blockedClick.row.contains(event.target)||action?.dataset.id===blockedClick.id;
  if(releaseClick){
   event.preventDefault();event.stopImmediatePropagation();blockedClick=null;win.clearTimeout(blockTimer);
  }
 }
 function restoreOrder(source){
  if(source.row.isConnected&&source.parent.isConnected&&sameTrip(source)){
   animateLayout(()=>source.parent.insertBefore(source.row,source.next?.parentNode===source.parent?source.next:null));
  }
  cleanupRoutes();
 }
 function release(source){
  try{if(doc.documentElement.hasPointerCapture(source.pointerId))doc.documentElement.releasePointerCapture(source.pointerId);}catch{}
 }
 function finish(cancelled=true){
  stopPending();stopHover();const source=drag;if(!source)return;
  drag=null;win.cancelAnimationFrame(source.frame);release(source);suppressClick(source);
  doc.body.classList.remove('pocket-touch-dragging','itinerary-dragging');
  doc.querySelectorAll('.pocket-touch-drop-day').forEach(node=>node.classList.remove('pocket-touch-drop-day'));
  let move=null;
  try{
   const unchanged=source.dropDay?.dataset.day===source.originalDay&&source.beforeId===source.originalFollowingId;
   if(!cancelled&&!unchanged&&source.dropDay&&source.row.isConnected&&sameTrip(source))move=planEntryMove(source.snapshot,source.id,source.dropDay.dataset.day==='unscheduled'?null:source.dropDay.dataset.day,source.beforeId);
  }catch(error){cancelled=true;onError?.(error);}
  if(cancelled||!move)restoreOrder(source);
  const restoreVisual=()=>{source.row.classList.remove('pocket-touch-origin');source.ghost.remove();ghosts.delete(source.ghost);};
  let settle;
  if(move&&!cancelled&&!reduced()&&source.row.isConnected&&source.row.closest('.day[data-day]')===source.dropDay&&source.ghost.animate){
   const destination=source.row.getBoundingClientRect();
   settle=source.ghost.animate([{transform:source.ghost.style.transform||'none',opacity:1},{transform:`translate3d(${destination.left-source.left}px,${destination.top-source.top}px,0)`,opacity:.9}],{duration:150,easing:'cubic-bezier(.22,1,.36,1)',fill:'forwards'});
   settle.finished.then(restoreVisual,restoreVisual);
  }else restoreVisual();
  announce(cancelled?'Move cancelled.':move?'Saving stop position.':'Stop released.');
  if(!move||cancelled)return;
  busy=true;
  // Exactly one existing write. A stale version is surfaced to the normal
  // conflict UX; it is never replayed automatically with a newer version.
  Promise.resolve().then(()=>{
   if(disposed||!sameTrip(source))return;
   return onMove(source.snapshot.trip.id,move);
  }).then(()=>{if(!disposed&&sameAccount(source))announce('Stop moved.');},error=>{
   settle?.cancel();restoreVisual();restoreOrder(source);if(!disposed&&sameAccount(source)){announce('The stop could not be moved.');onError?.(error);}
  }).finally(()=>{busy=false;cleanupRoutes();});
 }
 function logicalMidpoint(node){
  const rect=node.getBoundingClientRect();
  try{const transform=win.getComputedStyle(node).transform;return rect.top-(transform==='none'?0:new win.DOMMatrixReadOnly(transform).m42)+rect.height/2;}catch{return rect.top+rect.height/2;}
 }
 function routeFor(day){
  let route=day.querySelector('.day-body>div>.day-route');if(route)return route;
  const body=day.querySelector('.day-body>div');if(!body)return null;
  route=doc.createElement('div');route.className='day-route';body.insertBefore(route,body.querySelector(':scope>.pocket-day-add,:scope>.day-add,:scope>.day-stay-context'));
  createdRoutes.add(route);return route;
 }
 function previewAtPointer(){
  const source=drag;if(!source)return;
  const hit=doc.elementFromPoint(source.x,source.y),day=hit?.closest?.('.pocket-itinerary .day[data-day]');
  const date=day?.dataset.day,valid=day&&(date==='unscheduled'||date>=source.snapshot.trip.start_date&&date<=source.snapshot.trip.end_date);
  doc.querySelectorAll('.pocket-touch-drop-day').forEach(node=>{if(node!==day)node.classList.remove('pocket-touch-drop-day');});
  if(!valid){source.dropDay=null;stopHover();return;}
  source.dropDay=day;day.classList.add('pocket-touch-drop-day');
  if(day.classList.contains('collapsed')){
   if(hoverDay!==day){stopHover();hoverDay=day;hoverTimer=win.setTimeout(()=>{
    hoverTimer=null;if(drag===source&&day.isConnected){openDay(day.dataset.day);previewAtPointer();}
   },420);}
   source.beforeId=null;return;
  }
  stopHover();const route=routeFor(day);if(!route)return;
  const neighbours=[...route.querySelectorAll(':scope>.entry[data-entry][data-stage="start"]')].filter(node=>node!==source.row);
  const next=neighbours.find(node=>source.y<logicalMidpoint(node))||null;
  source.beforeId=next?.dataset.entry||null;
  const following=followingEntry(source.row);
  if(source.row.parentElement===route&&following===next)return;
  animateLayout(()=>route.insertBefore(source.row,next));
 }
 function moveGhost(){if(drag)drag.ghost.style.transform=`translate3d(${Math.max(-12,Math.min(12,drag.x-drag.startX))}px,${drag.y-drag.startY}px,0)`;}
 function frame(time){
  const source=drag;if(!source)return;
  if(disposed||!online()||!source.row.isConnected||!source.parent.isConnected||!source.ghost.isConnected||!sameTrip(source)||doc.querySelector('dialog[open]')){finish(true);return;}
  const elapsed=Math.min(32,Math.max(1,time-(source.lastFrame||time)))/16.67;source.lastFrame=time;
  const chrome=doc.querySelector('.beta-trip-chrome')?.getBoundingClientRect(),bottomNav=doc.querySelector('.pocket-bottom-nav')?.getBoundingClientRect();
  const top=Math.max(28,Math.min(chrome?.bottom||0,150)+12),bottom=Math.min(win.innerHeight-24,bottomNav?.height?bottomNav.top-8:win.innerHeight-24),band=48;
  let speed=0;if(source.y<top+band)speed=-Math.min(12,(top+band-source.y)/5);else if(source.y>bottom-band)speed=Math.min(12,(source.y-bottom+band)/5);
  if(speed){const previous=win.scrollY;win.scrollBy({top:speed*elapsed,left:0,behavior:'instant'});if(win.scrollY!==previous)previewAtPointer();}
  source.frame=win.requestAnimationFrame(frame);
 }
 function activate(){
  const press=pending,snapshot=getSnapshot();
  if(!press||disposed||!online()||!press.row.isConnected||!snapshot||!sameTrip(press)||snapshot._offline||doc.querySelector('dialog[open]')){stopPending();return;}
  const current=snapshot.entries.find(row=>row.id===press.id&&!row.deleted),place=snapshot.places.find(row=>row.id===current?.place_id);
  if(!current||!place||['stays','transport'].includes(place.category)){stopPending();return;}
  const rect=press.row.getBoundingClientRect(),ghost=doc.createElement('div'),route=doc.createElement('div');
  ghost.className='pocket-touch-ghost pocket-itinerary';ghost.setAttribute('aria-hidden','true');ghost.inert=true;route.className='day-route';
  const clone=press.row.cloneNode(true);
  for(const node of [clone,...clone.querySelectorAll('*')]){
   for(const name of ['id','name','data-action','data-entry','data-id','data-transport'])node.removeAttribute(name);
   if(node.matches('button,a,[tabindex]'))node.setAttribute('tabindex','-1');
   if(node.hasAttribute('draggable'))node.setAttribute('draggable','false');
  }
  clone.querySelectorAll('details[open]').forEach(node=>node.open=false);route.append(clone);ghost.append(route);
  Object.assign(ghost.style,{left:`${rect.left}px`,top:`${rect.top}px`,width:`${rect.width}px`});
  press.row.closest('.beta-trip-main').append(ghost);ghosts.add(ghost);
  const originalDay=press.row.closest('.day[data-day]'),originalFollowingId=followingEntry(press.row)?.dataset.entry||null;
  drag={...press,ghost,parent:press.row.parentElement,next:press.row.nextSibling,left:rect.left,top:rect.top,dropDay:originalDay,originalDay:originalDay.dataset.day,originalFollowingId,beforeId:originalFollowingId,snapshot:{...snapshot,trip:{...snapshot.trip},entries:snapshot.entries.map(row=>({...row})),places:snapshot.places.map(row=>({...row})),days:(snapshot.days||[]).map(row=>({...row}))}};
  stopPending();drag.row.classList.add('pocket-touch-origin');
  doc.body.classList.add('pocket-touch-dragging','itinerary-dragging');
  try{doc.documentElement.setPointerCapture(drag.pointerId);}catch{}
  announce(`${place.title} picked up. Drag to a day or use the stop menu to move.`);
  previewAtPointer();drag.frame=win.requestAnimationFrame(frame);
 }
 function down(event){
  if(disposed||!online()||busy||drag||pending||!['touch','pen'].includes(event.pointerType)||event.isPrimary===false||event.button!==0||!doc.documentElement.hasAttribute('data-pocket-beta')||doc.querySelector('dialog[open]'))return;
  const handle=event.target.closest?.('.place-type-marker,.entry-drag-handle'),row=handle?.closest('.pocket-itinerary .entry[data-entry][data-stage="start"][draggable="true"]'),snapshot=getSnapshot();
  if(!row||!snapshot||snapshot._offline||handle.disabled)return;
  const entry=snapshot.entries.find(value=>value.id===row.dataset.entry&&!value.deleted),place=snapshot.places.find(value=>value.id===entry?.place_id);
  if(!entry||!place||['stays','transport'].includes(place.category))return;
  blockedClick=null;win.clearTimeout(blockTimer);
  pending={handle,row,id:entry.id,trip:snapshot.trip.id,snapshotRef:snapshot,context:getContext(),pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,x:event.clientX,y:event.clientY};
  pending.timer=win.setTimeout(activate,330);
 }
 function move(event){
  if(pending?.pointerId===event.pointerId){if(Math.hypot(event.clientX-pending.startX,event.clientY-pending.startY)>8)stopPending();return;}
  if(!drag||drag.pointerId!==event.pointerId)return;
  if(event.cancelable)event.preventDefault();drag.x=event.clientX;drag.y=event.clientY;moveGhost();previewAtPointer();
 }
 function up(event){if(drag?.pointerId===event.pointerId){if(event.cancelable)event.preventDefault();finish(false);}else if(pending?.pointerId===event.pointerId)stopPending();}
 function cancel(event){if(drag?.pointerId===event.pointerId)finish(true);else if(pending?.pointerId===event.pointerId)stopPending();}
 function touchMove(event){if(drag&&event.cancelable)event.preventDefault();}
 function key(event){if(event.key==='Escape'&&(drag||pending)){event.preventDefault();finish(true);}}
 function abort(){finish(true);}
 function scroll(){if(!drag)stopPending();}
 function context(event){if(drag||pending?.handle.contains(event.target))event.preventDefault();}
 function nativeDrag(event){if(drag){event.preventDefault();event.stopImmediatePropagation();}}
 doc.addEventListener('pointerdown',down,true);doc.addEventListener('pointermove',move,{capture:true,passive:false});doc.addEventListener('pointerup',up,{capture:true,passive:false});doc.addEventListener('pointercancel',cancel,true);doc.addEventListener('lostpointercapture',cancel,true);
 doc.addEventListener('touchmove',touchMove,{capture:true,passive:false});doc.addEventListener('click',click,true);doc.addEventListener('contextmenu',context,true);doc.addEventListener('dragstart',nativeDrag,true);doc.addEventListener('keydown',key);
 win.addEventListener('scroll',scroll,{passive:true});win.addEventListener('blur',abort);win.addEventListener('resize',abort);win.addEventListener('popstate',abort);win.addEventListener('hashchange',abort);
 return ()=>{
  disposed=true;finish(true);stopPending();stopHover();cancelAnimations();win.clearTimeout(blockTimer);cleanupRoutes();for(const ghost of ghosts)ghost.remove();ghosts.clear();status.remove();
  doc.removeEventListener('pointerdown',down,true);doc.removeEventListener('pointermove',move,true);doc.removeEventListener('pointerup',up,true);doc.removeEventListener('pointercancel',cancel,true);doc.removeEventListener('lostpointercapture',cancel,true);
  doc.removeEventListener('touchmove',touchMove,true);doc.removeEventListener('click',click,true);doc.removeEventListener('contextmenu',context,true);doc.removeEventListener('dragstart',nativeDrag,true);doc.removeEventListener('keydown',key);
  win.removeEventListener('scroll',scroll);win.removeEventListener('blur',abort);win.removeEventListener('resize',abort);win.removeEventListener('popstate',abort);win.removeEventListener('hashchange',abort);
 };
}
