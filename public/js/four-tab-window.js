// Presentation geometry shared by the live Pocket shell and its local study.
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));

export function fourTabWindow({width,count,scrollLeft=0,activeIndex=-1,paddingStart=0,paddingEnd=0,gap=3}){
 const visible=4,step=Math.max(0,(width-paddingStart-paddingEnd+gap)/visible),last=Math.max(0,count-visible);
 let first=step?clamp(Math.round(scrollLeft/step),0,last):0;
 if(activeIndex>=0&&activeIndex<count){
  if(activeIndex<first)first=activeIndex;
  else if(activeIndex>=first+visible)first=activeIndex-visible+1;
 }
 first=clamp(first,0,last);
 return {first,last:Math.min(count-1,first+visible-1),step,left:first*step};
}

const observed=new WeakSet();
/** Reveal selection without leaving partial tabs, including after phone resize. */
export function syncFourTabWindow(track,{revealActive=true}={}){
 if(!track)return;
 const style=getComputedStyle(track);
 if(style.getPropertyValue('--pocket-visible-tabs').trim()!=='4')return;
 const buttons=[...track.children].filter(node=>node.tagName==='BUTTON');
 if(!buttons.length||!track.clientWidth)return;
 const value=name=>parseFloat(style.getPropertyValue(name))||0;
 const position=fourTabWindow({width:track.clientWidth,count:buttons.length,scrollLeft:track.scrollLeft,activeIndex:revealActive?buttons.findIndex(node=>node.getAttribute('aria-current')==='page'||node.classList.contains('active')):-1,paddingStart:value('padding-left'),paddingEnd:value('padding-right'),gap:value('column-gap')});
 if(Math.abs(track.scrollLeft-position.left)>.25)track.scrollTo({left:position.left,behavior:'instant'});
 if(observed.has(track))return;
 observed.add(track);
 if(typeof ResizeObserver==='function'){
  const observer=new ResizeObserver(()=>{if(track.isConnected)syncFourTabWindow(track);else observer.disconnect();});observer.observe(track);
 }
 // CSS handles touch momentum; rounding on scrollend also handles browser
 // Back/Forward restoration and fractional widths after a viewport resize.
 track.addEventListener('scrollend',()=>syncFourTabWindow(track,{revealActive:false}));
}
