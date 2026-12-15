import {installPocketDayNavigation} from './pocket-day-navigation.js';
import {mountPocketCoverContrast,inheritPocketCoverContrast} from './pocket-cover-contrast.js';
import {captureItineraryViewport,restoreItineraryViewport} from './itinerary-viewport.js';
import {mountFinanceAccessibility} from './finance.js';
import {installItineraryWeather} from './itinerary-weather.js';
import {initBetaLoading} from './loading.js';
import {updateLiveContent} from '../public/js/live-money.js';
import {mountPocketFinanceInteractions} from './pocket-finance.js';
import {syncPocketTitleMotion} from './pocket-title-motion.js';
import {syncFourTabWindow} from '../public/js/four-tab-window.js';
import {mountPocketDocumentDialogs} from './pocket-documents.js';
import {mountPocketStopMenus} from './pocket-stop-menus.js';
import {clearLegacyDialogPalette} from './dialog-palette.js';
import {pocketNavigation} from './pocket-navigation.js';
import {mountWelcomePage} from './welcome-runtime.js';
import {flushHomeAgendaFocus} from './home-agenda.js';
export const betaPath=()=>location.pathname.replace(/^\/beta(?=\/|$)/,'')||'/';
export const betaUrl=value=>{if(!value)return value;const path=String(value);if(document.documentElement.hasAttribute('data-pocket-live'))return path.replace(/^\/beta(?=\/|$)/,'')||'/';if(path.startsWith('/beta')||!path.startsWith('/')||/^\/(?:s\/|itinerary|ai\/|usage|legal\/)/.test(path))return path;return '/beta'+(path==='/'?'':path);};
export const betaPush=(state,title,url)=>history.pushState(state,title,betaUrl(url));
export const betaReplace=(state,title,url)=>{const navigation=pocketNavigation();return navigation?navigation.replaceLocation(state,title,betaUrl(url)):history.replaceState(state,title,betaUrl(url));};
let tripTransition=null,lastView='',lastPage='';
const reduced=()=>matchMedia('(prefers-reduced-motion:reduce)').matches;
const tripOrigins=new WeakMap();
const surfaceAnimations=new WeakMap();
const selectorId=value=>String(value).replaceAll('\\','\\\\').replaceAll('"','\\"');
function tripCard(root,id){
 const home=root.querySelector('.beta-home-trip-banner');
 if(home?.dataset.betaTripId===id)return home;
 return root.querySelector(`.trip-card[data-beta-open-trip="${selectorId(id)}"]`);
}
function markTransition(pending,node){
 if(!pending.namedGlide||!node)return;
 inheritPocketCoverContrast(pending.source,node);
 node.setAttribute?.('data-beta-transition-banner','');
 pending.marked.add(node);
}
function carryTripCover(source,target){
 const key=source.dataset.betaCoverKey;
 if(!key||key!==target?.dataset.betaCoverKey||source.dataset.betaTripId!==target.dataset.betaTripId)return;
 const before=source.querySelector('[data-beta-shared=cover] img'),after=target.querySelector('[data-beta-shared=cover] img');
 if(before?.complete&&before.naturalWidth&&after)after.replaceWith(before);
}
function bannerIsVisible(node){
 const bounds=node.getBoundingClientRect?.();if(!bounds)return true;
 const height=window.innerHeight||document.documentElement.clientHeight||0;
 return bounds.bottom>0&&(!height||bounds.top<height);
}
function setTripGlideGeometry(pending){
 const from=pending.sourceBounds,to=pending.target?.getBoundingClientRect?.();
 if(!from?.width||!from.height||!to?.width||!to.height)return;
 const html=document.documentElement;
 html.style.setProperty('--p-trip-glide-from',`translate3d(${from.left}px,${from.top}px,0) scale(${from.width/to.width},${from.height/to.height})`);
 html.style.setProperty('--p-trip-glide-to',`translate3d(${to.left}px,${to.top}px,0)`);
 html.setAttribute('data-beta-trip-transform','');
}
function finishTripTransition(pending){
 if(tripTransition!==pending)return;
 tripTransition=null;
 for(const node of pending.marked)node.removeAttribute?.('data-beta-transition-banner');
 document.documentElement.removeAttribute('data-beta-trip-transition');
 document.documentElement.removeAttribute('data-beta-trip-glide');
 if(document.documentElement.hasAttribute?.('data-beta-trip-transform')){
  document.documentElement.removeAttribute('data-beta-trip-transform');
  document.documentElement.style.removeProperty('--p-trip-glide-from');
  document.documentElement.style.removeProperty('--p-trip-glide-to');
 }
}
export async function transitionTripNavigation(root,path,navigate){
 const target=new URL(path,'https://elsewhere.web.app'),destination=target.pathname.replace(/^\/beta(?=\/|$)/,'')||'/';
 const id=destination.match(/^\/trips\/([^/]+)/)?.[1],current=root.querySelector('.beta-trip-main [data-beta-trip-id]');
 const closing=Boolean(current&&(destination==='/'||destination==='/trips'));
 const source=closing?current:id&&!current?tripCard(root,id):null;
 if(tripTransition){
  const previous=tripTransition;
  previous.transition?.skipTransition?.();
  previous.ready();
  finishTripTransition(previous);
 }
 if(!source||!document.startViewTransition||reduced())return navigate();
 if(!closing)tripOrigins.set(root,{id,scrollY:window.scrollY||0});
 const focusStop=!closing&&['now','stop'].includes(target.searchParams.get('focus'));
 let ready,task;
 const headerReady=new Promise(resolve=>{ready=resolve;});
 const titleMoving=closing&&source.closest?.('.beta-trip-main')?.hasAttribute('data-beta-title-moving');
 const pending={id:closing?current.dataset.betaTripId:id,closing,destination,root,source,namedGlide:!focusStop&&!titleMoving&&bannerIsVisible(source),marked:new Set(),ready};
 tripTransition=pending;
 markTransition(pending,source);document.documentElement.setAttribute('data-beta-trip-transition','');
 if(pending.namedGlide){pending.sourceBounds=source.getBoundingClientRect?.();document.documentElement.setAttribute('data-beta-trip-glide','');}
 try{
  const transition=document.startViewTransition(async()=>{
   if(tripTransition!==pending)return;
   task=Promise.resolve().then(()=>{if(tripTransition===pending)return navigate();});
   let timer;
   const deadline=new Promise(resolve=>{timer=setTimeout(resolve,100,false);});
   const ready=await Promise.race([headerReady,task.then(()=>pending.destinationRendered),deadline]).finally(()=>clearTimeout(timer));
   if(tripTransition!==pending)return;
   if(!ready){pending.transition?.skipTransition?.();return;}
   const origin=tripOrigins.get(root);
   if(!focusStop||!flushHomeAgendaFocus(root))window.scrollTo({top:closing&&destination==='/trips'&&origin?.id===pending.id?origin.scrollY:0,behavior:'instant'});
   if(root.querySelector('.beta-trip-main #trip-name'))syncScrollChrome(root);
   if(pending.namedGlide)setTripGlideGeometry(pending);
   pending.captured=true;
  });
  pending.transition=transition;
  transition.ready?.catch(()=>{});
  const complete=transition.finished.catch(()=>{}).finally(()=>finishTripTransition(pending));
  pending.complete=complete;
  await transition.updateCallbackDone;await task;await complete;
 }catch(error){
  if(task||tripTransition!==pending)throw error;
  finishTripTransition(pending);
  return navigate();
 }
 finally{finishTripTransition(pending);}
}
export function waitForTripGlide(root,id){
 const pending=tripTransition;
 if(pending?.root===root&&pending.id===id&&!pending.closing&&pending.namedGlide&&pending.destinationRendered)return pending.complete;
}
// Browser/device Back and Forward use the same banner transition as app links.
export function transitionTripHistory(root,route){return transitionTripNavigation(root,betaPath()+location.search+location.hash,route);}
const owners=new WeakMap();
let chromeHeader=null,chromeHeaderObserver=null;
function syncMobileChrome(root){
 const html=document.documentElement,mobile=matchMedia('(max-width:760px)').matches;
 const pocketSurface=html.hasAttribute('data-pocket-beta')?(root.querySelector?.('.beta-trip-frame,.canvas-area')||html):null;
 const palette=pocketSurface&&getComputedStyle(pocketSurface);
 const pocketColor=palette&&(palette.getPropertyValue('--p-browser-chrome').trim()||palette.getPropertyValue('--p-page').trim());
 const color=pocketColor||(html.dataset.page==='trip'&&mobile?'#121e24':html.dataset.theme==='light'?'#f5f4ef':'#121e24');
 const themeColor=document.querySelector('meta[name="theme-color"]');
 if(themeColor&&themeColor.content!==color)themeColor.content=color;
 const header=root.querySelector?.(html.hasAttribute('data-pocket-beta')&&mobile?'.pocket-native-top':'.beta-page-header');if(!header){html.style.setProperty('--beta-mobile-nav-height','0px');chromeHeaderObserver?.disconnect();chromeHeaderObserver=null;chromeHeader=null;return;}
 const measure=()=>html.style.setProperty('--beta-mobile-nav-height',`${Math.ceil(header.getBoundingClientRect().height)}px`);
 measure();if(header===chromeHeader)return;
 chromeHeaderObserver?.disconnect();chromeHeader=header;chromeHeaderObserver=new ResizeObserver(measure);chromeHeaderObserver.observe(header);
}
const tripId=element=>element?.querySelector('.beta-trip-main [data-beta-trip-id]')?.dataset.betaTripId||'';
const homeTripId=element=>element?.querySelector('.beta-home .beta-home-trip-banner')?.dataset.betaTripId||'';
const viewId=element=>element?.querySelector('[data-beta-view]')?.dataset.betaView||'';
function attributes(node,next){
 for(const attr of [...node.attributes]){
  if(attr.name==='data-beta-transition-banner'&&tripTransition?.marked.has(node))continue;
  if(!next.hasAttribute(attr.name))node.removeAttribute(attr.name);
 }
 for(const attr of next.attributes)if(node.getAttribute(attr.name)!==attr.value)node.setAttribute(attr.name,attr.value);
}
// Patch the persistent shell and the featured Home trip without detaching
// its amount or weather controls when the complete plan replaces a preview.
function morphShell(node,next,{preserveCover=false}={}){
 if(node.nodeType!==next.nodeType||node.nodeName!==next.nodeName){node.replaceWith(next);return;}
 if(node.nodeType===3){if(node.nodeValue!==next.nodeValue)node.nodeValue=next.nodeValue;return;}
 if(node.nodeType!==1)return;
 if(node.classList.contains('holiday-scene')&&preserveCover)return;
 if(node.classList.contains('beta-live-hero'))preserveCover=node.dataset.betaCoverKey===next.dataset.betaCoverKey;
 if(node.matches('.home-stop-weather')&&next.matches('.home-stop-weather')){
  const previous=node.querySelector('button')?.dataset,incoming=next.querySelector('button')?.dataset;
  const sameVisit=previous&&incoming&&['weatherTrip','weatherDate','weatherTime','weatherLocations'].every(key=>previous[key]===incoming[key]);
  if(sameVisit&&(previous.weatherTargets===incoming.weatherTargets||incoming.weatherLocations!=='[]')){
   if(previous.weatherTargets!==incoming.weatherTargets)previous.weatherTargets=incoming.weatherTargets;
  }else node.replaceWith(next);
  return;
 }
 attributes(node,next);
 if(node.matches('.home-agenda-list')&&next.matches('.home-agenda-list')){
  patchChildren(node,next,(old,fresh)=>old.dataset.homeEntry===fresh.dataset.homeEntry);
  return;
 }
 if(node.hasAttribute('data-beta-total')&&!node.querySelector('[data-sharepenny-total]')){updateLiveContent(node,next.innerHTML);return;}
 if(node.hasAttribute('data-sharepenny-total')&&node.dataset.sharepennyTotal===next.dataset.sharepennyTotal)return;
 const children=[...next.childNodes];let index=0;
 for(const fresh of children){const old=node.childNodes[index];if(old)morphShell(old,fresh,{preserveCover});else node.append(fresh);index++;}
 while(node.childNodes.length>children.length)node.lastChild.remove();
}
function patchChildren(node,next,keep){
 const oldChildren=[...node.children];let cursor=node.firstChild;
 for(const fresh of [...next.children]){
  const old=oldChildren.find(child=>keep(child,fresh));
  const chosen=old||fresh;
  if(old){
   if(old.matches('main'))patchTripMain(old,fresh);
   else if(old.classList.contains('beta-live-surface')){attributes(old,fresh);old.replaceChildren(...fresh.childNodes);}
   else morphShell(old,fresh);
  }
  if(chosen!==cursor)node.insertBefore(chosen,cursor);cursor=chosen.nextSibling;
 }
 while(cursor){const next=cursor.nextSibling;cursor.remove();cursor=next;}
}
function patchTripMain(node,next){
 attributes(node,next);
 if(next.matches('.beta-home')){
  patchChildren(node,next,(old,fresh)=>old.matches('.ongoing-trip-section')&&fresh.matches('.ongoing-trip-section'));
  return;
 }
 patchChildren(node,next,(old,fresh)=>Boolean(old.dataset.betaShell&&old.dataset.betaShell===fresh.dataset.betaShell||old.classList.contains('beta-live-surface')&&fresh.classList.contains('beta-live-surface')));
}
export function commitBetaRender(root,html,{account=''}={}){
 const template=document.createElement('template');template.innerHTML=html;
 const next=template.content.querySelector('.canvas-area'),old=root.querySelector(':scope>.canvas-area');
 const sameOwner=owners.get(root)===account;
 if(!sameOwner){lastView='';lastPage='';}
 const sameTrip=old&&next&&tripId(old)&&tripId(old)===tripId(next);
 const sameHomeTrip=homeTripId(old)&&homeTripId(old)===homeTripId(next);
 if(sameOwner&&(sameTrip||sameHomeTrip)){
  attributes(old,next);
  patchChildren(old,next,(before,after)=>Boolean((before.matches('main')&&after.matches('main'))||(before.dataset.betaShell&&before.dataset.betaShell===after.dataset.betaShell)||['beta-theme-atmosphere','offline-bar','beta-theme-ground','beta-footer-region','canvas-footer'].some(name=>before.classList.contains(name)&&after.classList.contains(name))));
  for(const child of [...root.children])if(child!==old)child.remove();
 }else{
  const pending=tripTransition;
  if(sameOwner&&pending?.root===root&&pending.namedGlide&&!pending.destinationRendered){
   const target=pending.closing?next&&tripCard(next,pending.id):next?.querySelector('.beta-trip-main [data-beta-trip-id]');
   carryTripCover(pending.source,target);
  }
  // Keep one bottom-navigation node while the trip frame animates it away.
  const nav=sameOwner&&old?.querySelector('.pocket-bottom-nav'),nextNav=next?.querySelector('.pocket-bottom-nav');
  if(nav&&nextNav){morphShell(nav,nextNav);nextNav.replaceWith(nav);}
  root.replaceChildren(template.content);
 }
 owners.set(root,account);
}
export function captureBetaShell(root){
 const trip=tripId(root),view=viewId(root),account=owners.get(root)||'',tabs=root.querySelector('.trip-commands'),tabsTop=tabs?.getBoundingClientRect().top??0;
 const active=document.activeElement;
 const focus=active&&root.contains(active)&&active.dataset.action?{action:active.dataset.action,id:active.dataset.id,tab:active.dataset.tab,day:active.dataset.day,direction:active.dataset.direction,label:active.getAttribute('aria-label')}:null;
 const focusedStop=active?.matches('.entry[data-entry][tabindex="-1"]')&&root.contains(active)?active.dataset.entry:null;
 return{trip,view,account,focus,focusedStop,tabsTop,viewport:captureItineraryViewport(root)};
}
export function restoreBetaShell(root,previous){
 mountWelcomePage(root);
 syncMobileChrome(root);
 const trip=tripId(root),view=viewId(root),account=owners.get(root)||'';
 if(previous?.trip===trip&&previous.account===account&&trip){
  if(previous.view!==view){const tabs=root.querySelector('.trip-commands'),anchor=root.querySelector('[data-beta-tabs-anchor]'),chrome=root.querySelector('.beta-trip-chrome');if(tabs&&anchor){const flowTop=anchor.getBoundingClientRect().top+window.scrollY+(parseFloat(getComputedStyle(chrome||tabs).marginTop)||0);window.scrollTo({top:Math.max(0,flowTop-Math.max(0,previous.tabsTop)),behavior:'instant'});}}
  if(!document.activeElement||document.activeElement===document.body){
   const stop=previous.focusedStop&&previous.view===view?root.querySelector(`.entry[data-entry="${selectorId(previous.focusedStop)}"]`):null;
   if(stop){stop.tabIndex=-1;stop.focus({preventScroll:true});}
   else if(previous.focus){
    const f=previous.focus;
    const candidate=[...root.querySelectorAll('[data-action]')].find(node=>node.dataset.action===f.action&&node.dataset.id===f.id&&node.dataset.tab===f.tab&&node.dataset.day===f.day&&node.dataset.direction===f.direction&&node.getAttribute('aria-label')===f.label);
    candidate?.focus({preventScroll:true});
   }
  }
 }
 refinePocketAccountPage(root);initBetaLoading(root);mountBetaScenery(root);mountFinanceAccessibility(root);mountPocketFinanceInteractions(root);syncTripOverlayTheme();
 const track=root.querySelector('.beta-all-tabs'),active=track?.querySelector('[aria-current=page]');if(track&&active){if(document.documentElement.hasAttribute('data-pocket-beta')&&matchMedia('(max-width:760px)').matches)syncFourTabWindow(track);else{const left=active.offsetLeft-track.offsetLeft,right=left+active.offsetWidth;if(left<track.scrollLeft)track.scrollLeft=left;else if(right>track.scrollLeft+track.clientWidth)track.scrollLeft=right-track.clientWidth;}}
 if(previous?.trip===trip&&previous.view===view&&previous.account===account)restoreItineraryViewport(root,previous.viewport);
 syncScrollChrome(root,true);
}
function syncTripOverlayTheme(){
 const frame=document.querySelector('.beta-trip-frame[data-trip-theme]'),theme=frame?.dataset.tripTheme,modal=document.querySelector('#modal'),toasts=document.querySelector('#toasts');
 if(modal){
  const dialogTheme=modal.querySelector('[data-dialog-trip-theme]')?.dataset.dialogTripTheme||theme;
  if(dialogTheme&&modal.open&&!modal.hasAttribute('data-beta-account-dialog'))modal.dataset.betaTripTheme=dialogTheme;
  else delete modal.dataset.betaTripTheme;
 }
 const toastTheme=modal?.open&&modal.hasAttribute('data-beta-account-dialog')?null:theme;
 if(toasts){for(const node of [toasts,...toasts.querySelectorAll('.toast')]){if(toastTheme)node.dataset.betaTripTheme=toastTheme;else delete node.dataset.betaTripTheme;}}
}
let scrollChromeFrame=0;
function syncScrollChrome(root=document,measure=false){
 const main=root.querySelector('.beta-trip-main'),bar=main?.querySelector('.beta-trip-actionbar'),anchor=main?.querySelector('[data-beta-tabs-anchor]');
 const title=main?.querySelector('#trip-name'),flight=bar?.querySelector('.beta-title-flight'),compact=bar?.querySelector('strong');
 const height=bar?.offsetHeight||44,chrome=main?.querySelector('.beta-trip-chrome');
 if(main&&anchor&&chrome)main.toggleAttribute('data-beta-chrome-attached',anchor.getBoundingClientRect().top+(parseFloat(getComputedStyle(chrome).marginTop)||0)<=height+.5);
 if(!syncPocketTitleMotion(root,{measure,reducedMotion:reduced()})&&title&&flight&&compact){
  const bounds=title.getBoundingClientRect(),target=compact.getBoundingClientRect(),sourceY=height+16,span=Math.max(1,sourceY-target.top);
  // Shrink while the title follows its natural upward path. Holding it below
  // the bar until the tabs arrive would make it cross the trip metadata.
  const progress=reduced()?(bounds.top<=target.top?1:0):Math.max(0,Math.min(1,(sourceY-bounds.top)/span)),stuck=progress>=1;
  if(bar.getAttribute('aria-hidden')!==String(!stuck)){bar.setAttribute('aria-hidden',String(!stuck));bar.inert=!stuck;}
  main.toggleAttribute('data-beta-stuck',stuck);
  const moving=progress>0&&progress<1;main.style.setProperty('--beta-header-label-alpha',String(Math.max(0,1-progress*4)));main.toggleAttribute('data-beta-title-moving',progress>0);bar.toggleAttribute('data-beta-title-flight',moving);
  bar.style.setProperty('--beta-bar-reveal',String(Math.max(0,Math.min(1,(progress-.15)/.85))));
  bar.style.setProperty('--beta-title-arrival',String(Math.max(0,Math.min(1,(progress-.85)/.15))));
  if(moving){
   const sourceStyle=getComputedStyle(title),targetStyle=getComputedStyle(compact),ratio=parseFloat(sourceStyle.fontSize)/parseFloat(targetStyle.fontSize),scale=ratio+(1-ratio)*progress;
   const x=(bounds.left-target.left)*(1-progress),y=(sourceY-target.top)*(1-progress),width=bounds.width/ratio+(target.width-bounds.width/ratio)*progress;
   flight.style.width=Math.min(width,(window.innerWidth-target.left-x-14)/scale)+'px';flight.style.transform=`translate(${x}px,${y}px) scale(${scale})`;
   flight.style.letterSpacing=((parseFloat(sourceStyle.letterSpacing)||0)/ratio*(1-progress)+(parseFloat(targetStyle.letterSpacing)||0)*progress)+'px';
  }
 }
 let top=root.querySelector('[data-beta-scroll-top]');const frame=root.querySelector('.canvas-area');if(!top&&frame){top=document.createElement('button');top.type='button';top.className='beta-scroll-top';top.dataset.betaScrollTop='';top.setAttribute('aria-label','Scroll to top');top.title='Scroll to top';top.innerHTML='<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="m14 6-6 6 6 6M8 12h13"/></svg>';frame.append(top);}if(top)top.hidden=window.scrollY<200;
}
function scheduleScrollChrome(){if(scrollChromeFrame)return;scrollChromeFrame=requestAnimationFrame(()=>{scrollChromeFrame=0;syncScrollChrome();});}
// Pocket's original filled landscape is already in normal document flow.
// It has no viewport-bound Journey atmosphere to size or reposition.
export function mountBetaScenery(root=document){mountPocketCoverContrast(root);}
export function collapsePocketTransport(event){
 const body=event.target.closest('[data-pocket-collapse-transport]');if(!body||event.target.closest('a,button,input,select,textarea,summary,[data-action]'))return false;
 const details=body.closest('details');if(!details?.open)return false;
 details.open=false;details.querySelector('summary')?.focus({preventScroll:true});return true;
}
export function refinePocketAccountPage(root=document){
 if(!document.documentElement.hasAttribute?.('data-pocket-beta'))return;
 if(!/^\/(connections|notifications|how-to-use)\/?$/.test(location.pathname.replace(/^\/beta/,'')))return;
 const main=root.querySelector('#main');if(!main||main.querySelector('.pocket-account-back'))return;
 const previous=main.querySelector('.beta-connections-back');previous?.parentElement?.remove();
 const back=document.createElement('a');back.className='pocket-account-back';back.href=betaUrl('/you');back.dataset.nav='';back.dataset.pocketBack='';back.setAttribute('aria-label','Back');
 back.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="m14 6-6 6 6 6M8 12h13"/></svg><span>Back</span>';
 main.prepend(back);
}
export function installBetaRuntime({onDayChange=()=>{},onDaySelect=()=>{}}={}){
 installItineraryWeather();
 document.documentElement.dataset.theme='light';
 document.documentElement.style.colorScheme='light';
 initBetaLoading(document);
 mountPocketDocumentDialogs(document);mountPocketStopMenus(document);
 const pocketMenus='details.pocket-card-options[open],details.pocket-create-menu[open],details.pocket-day-add[open]';
 document.addEventListener('click',event=>{collapsePocketTransport(event);for(const menu of document.querySelectorAll(pocketMenus))if(!menu.contains(event.target)||event.target.closest('[data-action],a[data-nav]'))menu.open=false;},true);
 document.addEventListener('keydown',event=>{if(event.key!=='Escape')return;for(const menu of document.querySelectorAll(pocketMenus)){const focused=menu.contains(document.activeElement);menu.open=false;if(focused)menu.querySelector('summary')?.focus({preventScroll:true});}});
 const syncPageVisibility=()=>document.documentElement.toggleAttribute('data-beta-page-hidden',document.hidden);syncPageVisibility();document.addEventListener('visibilitychange',syncPageVisibility);
 history.scrollRestoration='manual';
 const root=document.documentElement;
 new MutationObserver(()=>{const mode=root.dataset.theme==='dark'?'dark':'light';if(root.dataset.appearance!==mode)root.dataset.appearance=mode;syncMobileChrome(document);}).observe(root,{attributes:true,attributeFilter:['data-theme','data-page','data-trip-theme']});
 matchMedia('(max-width:760px)').addEventListener('change',()=>syncMobileChrome(document));
 const toastHost=document.querySelector('#toasts');if(toastHost)new MutationObserver(syncTripOverlayTheme).observe(toastHost,{childList:true});
 const modal=document.querySelector('#modal');
 if(modal)new MutationObserver(()=>{
  if(!modal.open)return;
  const title=modal.querySelector('#modal-title')?.textContent;
  modal.querySelectorAll('a[href="/connections"]').forEach(link=>{link.href=betaUrl('/connections');link.dataset.nav='';});
  const accountDialog=/^(Your profile|Connections|Your connections)$/.test(title||'');modal.toggleAttribute('data-beta-account-dialog',accountDialog);modal.toggleAttribute('data-beta-destructive',!accountDialog&&/^(?:Delete|Remove|Leave|Reset|Clear|Reverse|Unlink|Disable|Replace link|Rotate)/i.test(modal.querySelector('button[type=submit]')?.textContent.trim()||''));
  syncTripOverlayTheme();
  clearLegacyDialogPalette(modal);
  const profile=title==='Your profile';if(modal.classList.contains('pocket-account-screen')!==profile)modal.classList.toggle('pocket-account-screen',profile);
  if(!profile)return;
  const existing=modal.querySelector('[data-beta-profile-back]');if(existing){existing.classList.add('pocket-profile-back');return;}
  const back=document.createElement('button');back.type='button';back.className='pocket-profile-back';back.dataset.betaProfileBack='';back.setAttribute('aria-label','Back');back.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="m14 6-6 6 6 6M8 12h13"/></svg>';back.onclick=()=>{const navigation=pocketNavigation();if(navigation)void navigation.back();else modal.close();};modal.querySelector('.modal-header')?.prepend(back);
 }).observe(modal,{childList:true,subtree:true,attributes:true,attributeFilter:['open']});
 const dayNavigation=installPocketDayNavigation({onDayChange,onDaySelect});
 document.addEventListener('click',event=>{if(event.target.closest('[data-beta-scroll-top]')){event.preventDefault();window.scrollTo({top:0,behavior:reduced()?'instant':'smooth'});return;}for(const menu of document.querySelectorAll('.beta-trip-tools[open]'))if(!menu.contains(event.target)||event.target.closest('[data-action]'))menu.open=false;const card=event.target.closest('[data-beta-open-trip]');if(card&&!event.defaultPrevented&&!event.target.closest('a,button,input,select,textarea,summary,details,[role=button]')&&!window.getSelection()?.toString())card.querySelector('[data-beta-open-link]')?.click();});
 document.addEventListener('keydown',event=>{if(event.key!=='Escape'||document.querySelector('dialog[open]'))return;for(const menu of document.querySelectorAll('.beta-trip-tools[open]')){const focused=menu.contains(document.activeElement);menu.open=false;if(focused)menu.querySelector('summary')?.focus({preventScroll:true});}});
 window.addEventListener('scroll',scheduleScrollChrome,{passive:true});
 window.addEventListener('resize',()=>{mountBetaScenery(document);scheduleScrollChrome();},{passive:true});
 const app=document.querySelector('#app');new MutationObserver(records=>{if(records.length&&records.every(record=>record.target.nodeType===1&&record.target.closest('[data-money-key]')))return;initBetaLoading(app);dayNavigation.schedule();mountFinanceAccessibility(app);scheduleScrollChrome();}).observe(app,{childList:true,subtree:true});
}
export function animatePageChange(root,{pageKey,viewKey}){
 const key=pageKey+'|'+(viewId(root)||viewKey);
 if(tripTransition?.root===root&&!tripTransition.captured){
  const pending=tripTransition,target=pending.closing?tripCard(root,pending.id):root.querySelector('.beta-trip-main [data-beta-trip-id]');
  if(target&&(pending.closing||target.dataset.betaTripId===pending.id)){
   markTransition(pending,target);pending.target=target;pending.destinationRendered=true;pending.ready(true);
  }else if(pending.closing&&root.querySelector(pending.destination==='/trips'?'.beta-trips':'.beta-home'))pending.ready(true);
 }
 if(!tripTransition&&lastPage&&pageKey!==lastPage)window.scrollTo({top:0,behavior:'instant'});lastPage=pageKey;
 if(!tripTransition&&lastView&&key!==lastView&&!reduced()){
  const surface=root.querySelector('.beta-live-surface');
  if(surface){
   const previous=surfaceAnimations.get(surface);
   const opacity=previous?.playState==='running'?getComputedStyle(surface).opacity:.88;
   previous?.cancel();
   surfaceAnimations.set(surface,surface.animate([{opacity},{opacity:1}],{duration:200,easing:'cubic-bezier(.22,1,.36,1)'}));
  }
 }
 lastView=key;
}
export {animateItineraryChanges} from '../public/js/page-motion.js';
