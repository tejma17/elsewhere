// A shared touch gesture for the actual dialog, including nested sheets.
// Scrollable content keeps its normal scroll; maps and multi-touch own theirs.
const blocked='[role="application"],.leaflet-container,.maplibregl-map,.beta-place-map,.pocket-stay-map,[data-dialog-swipe-ignore],input,textarea,select,[contenteditable="true"]';
export function mountPocketDialogSwipe(modal,{dismiss,enabled=()=>globalThis.matchMedia?.('(max-width:760px)').matches,reducedMotion=()=>globalThis.matchMedia?.('(prefers-reduced-motion:reduce)').matches,now=()=>performance.now()}={}){
 let gesture=null,animation=null,suppressClickUntil=0;
 const reset=()=>{
  gesture=null;animation?.cancel();animation=null;
  modal.classList.remove('pocket-sheet-dragging');modal.style.removeProperty('--pocket-sheet-offset');
 };
 const start=event=>{
  reset();if(!enabled()||!modal.open||event.touches.length!==1)return;
  const target=event.target?.nodeType===3?event.target.parentElement:event.target;
  if(!target||target.closest?.(blocked))return;
  // Pull-to-dismiss starts at the top of the touched scroll region. Otherwise
  // a downward gesture must first scroll the content, as on a native sheet.
  for(let node=target;node&&node!==modal.parentElement;node=node.parentElement){
   if(node.scrollTop>1)return;
   if(node===modal)break;
  }
  const touch=event.touches[0];
  gesture={x:touch.clientX,y:touch.clientY,id:touch.identifier,started:now(),owner:modal.firstElementChild,offset:0,dragging:false};
 };
 const move=event=>{
  if(!gesture)return;
  if(event.touches.length!==1||gesture.owner!==modal.firstElementChild){reset();return;}
  const touch=event.touches[0];if(touch.identifier!==gesture.id){reset();return;}
  const dx=touch.clientX-gesture.x,dy=touch.clientY-gesture.y;
  if(!gesture.dragging){
   if(Math.abs(dx)<10&&Math.abs(dy)<10)return;
   if(dy<=0||dy<Math.abs(dx)*1.3){reset();return;}
   gesture.dragging=true;
  }
  if(!event.cancelable){reset();return;}
  event.preventDefault();gesture.offset=Math.max(0,dy);
  modal.classList.add('pocket-sheet-dragging');modal.style.setProperty('--pocket-sheet-offset',`${gesture.offset}px`);
 };
 const end=()=>{
  if(!gesture)return;
  const {offset,started,owner,dragging}=gesture,elapsed=now()-started;
  const close=dragging&&owner===modal.firstElementChild&&(offset>=80||offset>=48&&elapsed<350);
  if(dragging)suppressClickUntil=now()+500;
  reset();
  if(close){dismiss();return;}
  if(offset&&modal.animate&&!reducedMotion())animation=modal.animate([{transform:`translateY(${offset}px)`},{transform:'translateY(0)'}],{duration:160,easing:'cubic-bezier(.22,1,.36,1)'});
 };
 modal.addEventListener('touchstart',start,{passive:true});
 modal.addEventListener('touchmove',move,{passive:false});
 modal.addEventListener('touchend',end,{passive:true});
 modal.addEventListener('touchcancel',reset,{passive:true});
 modal.addEventListener('close',reset);
 // Suppress the tap that a browser may synthesize after releasing a pull.
 modal.addEventListener('click',event=>{if(gesture?.dragging||now()<suppressClickUntil){event.preventDefault();event.stopImmediatePropagation();}},true);
 return {reset};
}
