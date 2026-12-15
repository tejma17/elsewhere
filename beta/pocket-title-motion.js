// The approved Pocket title motion adapted from an internal phone scrollport
// to the production window scrollport. No navigation or trip state is changed.
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
const mix=(from,to,progress)=>from+(to-from)*progress;

export function pocketTitleFrame(geometry,scrollY,{reducedMotion=false}={}){
 const naturalY=geometry.y-scrollY,inset=geometry.topInset||0,raw=clamp((96+inset-naturalY)/72,0,1);
 const progress=reducedMotion?Number(naturalY<=60+inset):raw*raw*(3-2*raw);
 return {progress,x:mix(geometry.x,geometry.targetX,progress),y:mix(naturalY,geometry.targetY,progress),scale:mix(1,geometry.targetScale,progress)};
}

let active=null;
function clear(){
 if(!active)return;
 active.observer?.disconnect();active.main.removeAttribute('data-pocket-title-active');
 active.overlay.remove();active=null;
}

/** One visible heading, from its natural hero position to the compact bar. */
export function syncPocketTitleMotion(root=document,{measure=false,reducedMotion=false}={}){
 const main=root.querySelector('.beta-trip-main'),title=main?.querySelector('#trip-name'),bar=main?.querySelector('.beta-trip-actionbar'),frame=main?.closest('.canvas-area');
 if(!document.documentElement.hasAttribute('data-pocket-beta')||!matchMedia('(max-width:760px)').matches||!title||!bar||!frame){clear();return false;}
 if(!active||active.main!==main||active.title!==title||active.bar!==bar||!active.overlay.isConnected){
  clear();const overlay=document.createElement('h1');overlay.className='pocket-moving-title';overlay.setAttribute('aria-hidden','true');frame.append(overlay);
  active={main,title,bar,overlay,dirty:true};
  if(typeof ResizeObserver==='function'){
   active.observer=new ResizeObserver(()=>{if(active?.title!==title)return;active.dirty=true;requestAnimationFrame(()=>syncPocketTitleMotion(document,{reducedMotion:matchMedia('(prefers-reduced-motion:reduce)').matches}));});
   active.observer.observe(title);active.observer.observe(bar);
  }
 }
 const item=active;
 if(item.overlay.textContent!==title.textContent){item.overlay.textContent=title.textContent;item.dirty=true;}
 if(measure||item.dirty||item.width!==window.innerWidth){
  const bounds=title.getBoundingClientRect(),style=getComputedStyle(title),fontSize=parseFloat(style.fontSize)||29,lineHeight=parseFloat(style.lineHeight)||fontSize*1.07;
  const barStyle=getComputedStyle(bar),paddingTop=parseFloat(barStyle.paddingTop)||0,paddingBottom=parseFloat(barStyle.paddingBottom)||0;
  const baseHeight=Math.min(bounds.height||lineHeight,lineHeight*2),targetScale=Math.min(18/fontSize,40/baseHeight,(window.innerWidth-126)/Math.max(1,bounds.width)),height=bar.offsetHeight||54;
  item.geometry={x:bounds.left,y:bounds.top+window.scrollY,targetX:64,targetY:(height+paddingTop-paddingBottom-baseHeight*targetScale)/2,targetScale,topInset:Math.max(0,paddingTop-3)};
  item.width=window.innerWidth;item.dirty=false;
  for(const property of ['fontFamily','fontSize','fontWeight','lineHeight','letterSpacing'])item.overlay.style[property]=style[property];
  item.overlay.style.width=`${bounds.width}px`;
 }
 const pose=pocketTitleFrame(item.geometry,window.scrollY,{reducedMotion});
 item.overlay.style.transform=`translate3d(${pose.x.toFixed(3)}px,${pose.y.toFixed(3)}px,0) scale(${pose.scale.toFixed(5)})`;
 main.setAttribute('data-pocket-title-active','');
 main.toggleAttribute('data-beta-stuck',pose.progress>=.98);
 main.toggleAttribute('data-beta-title-moving',pose.progress>0);
 main.style.setProperty('--beta-header-label-alpha',String(Math.max(0,1-pose.progress*4)));
 main.style.setProperty('--pocket-header-progress',pose.progress.toFixed(4));
 bar.style.setProperty('--beta-bar-reveal',pose.progress.toFixed(4));
 bar.style.setProperty('--beta-title-arrival','0');
 bar.removeAttribute('data-beta-title-flight');
 const hidden=pose.progress<.98;
 if(bar.getAttribute('aria-hidden')!==String(hidden))bar.setAttribute('aria-hidden',String(hidden));
 bar.inert=hidden;
 return true;
}
