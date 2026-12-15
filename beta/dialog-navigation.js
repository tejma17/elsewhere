import {pocketNavigation} from './pocket-navigation.js';
import {mountPocketDialogSwipe} from './dialog-swipe.js';

let currentController = null;
let nextDialog = 0;
const emptyCleanup = () => {};
const safely = work => { try { work?.(); } catch (error) { globalThis.reportError?.(error); } };

// Dialogs are runtime layers, not routes that can safely be reconstructed by
// replaying a callback. Retain the actual form/viewer nodes and their closures
// while a child is open; the parent cleanup runs only when that layer is left.
export function createPocketDialogNavigation({modal,getLifecycle,setLifecycle,getNavigation=pocketNavigation,document=modal.ownerDocument,frame=work=>requestAnimationFrame(work)}={}) {
 let layers=[],historyWork=Promise.resolve(),revision=0,ignoredDismiss=0;
 const queue = task => {
  const result=historyWork.then(task);
  historyWork=result.catch(error=>globalThis.reportError?.(error));
  return result;
 };
 const lifecycle = () => ({cleanup:emptyCleanup,focusBefore:null,...getLifecycle()});
 const runCleanup = layer => {
  if(layer.cleaned)return;
  layer.cleaned=true;safely(layer.cleanup);
 };
 const capture = layer => {
  if(!layer)return;
  Object.assign(layer,lifecycle());
  layer.nodes=[...modal.childNodes];
  layer.attributes=[...modal.attributes].filter(attribute=>attribute.name!=='open').map(attribute=>[attribute.name,attribute.value]);
  layer.scroll=[modal,...modal.querySelectorAll('*')].filter(node=>node===modal||node.scrollTop||node.scrollLeft).map(node=>[node,node.scrollTop,node.scrollLeft]);
  layer.focus=document.activeElement;
 };
 const focus = (target,stamp) => frame(()=>{
  if(revision!==stamp)return;
  const destination=target?.isConnected?target:document.getElementById('main');
  destination?.focus?.({preventScroll:true});
 });
 const dismissHistory = () => queue(async()=>{
  const navigation=getNavigation();if(!navigation)return;
  ignoredDismiss++;
  try { await navigation.dismissDialogs(); }
  finally { ignoredDismiss--; }
 });
 const cleanAll = ({restoreFocus=true,close=true}={}) => {
  const old=layers;if(!old.length){if(close&&modal.open)modal.close();return;}
  capture(old.at(-1));layers=[];const stamp=++revision;
  for(const layer of [...old].reverse())runCleanup(layer);
  const previous=old[0].focusBefore;
  setLifecycle({cleanup:emptyCleanup,focusBefore:previous});
  // Clear retained nodes after cleanup, so pending viewers/uploads no longer
  // find connected controls and cannot close a newer sheet after completion.
  for(const layer of old)layer.nodes=null;
  if(close&&modal.open)modal.close();
  modal.replaceChildren();
  if(restoreFocus)focus(previous,stamp);
 };
 const restore = index => {
  const target=layers[index];if(!target)return false;
  capture(layers.at(-1));
  const leaving=layers.splice(index+1);
  for(const layer of leaving.reverse()){runCleanup(layer);layer.nodes=null;}
  ++revision;
  for(const attribute of [...modal.attributes])if(attribute.name!=='open')modal.removeAttribute(attribute.name);
  for(const [name,value] of target.attributes||[])modal.setAttribute(name,value);
  modal.replaceChildren(...target.nodes);
  setLifecycle({cleanup:target.cleanup,focusBefore:target.focusBefore});
  if(!modal.open)modal.showModal();
  for(const [node,top,left] of target.scroll||[]){node.scrollTop=top;node.scrollLeft=left;}
  focus(target.focus,revision);
  const stamp=revision;
  frame(()=>{
   if(revision!==stamp||!modal.open)return;
   for(const node of modal.querySelectorAll('form'))node.dispatchEvent(new Event('pocket-dialog-restored'));
  });
  return true;
 };
 const controller={
  beforePresent(){
   swipe.reset();
   const previousFocus=document.activeElement;
   if(layers.length&&modal.open)capture(layers.at(-1));
   else if(layers.length){cleanAll({restoreFocus:false,close:false});void dismissHistory();}
   else safely(lifecycle().cleanup);
   // Detaching keeps all input values/listeners without duplicate IDs or hidden
   // map/viewer controls remaining in the active dialog's accessible tree.
   modal.replaceChildren();
   ++revision;
   return previousFocus;
  },
  mounted(){
   const layer={id:`pocket-dialog-${++nextDialog}`,...lifecycle(),cleaned:false};
   layers.push(layer);modal.dataset.pocketDialog=layer.id;
   void queue(async()=>{
    if(!layers.includes(layer))return;
    await getNavigation()?.openDialog(layer.id);
   });
   return layer.id;
  },
  ready(form){
   if(layers.length<2||!modal.contains(form))return;
   const header=modal.querySelector('.modal-header');
   if(!header||header.querySelector('[data-pocket-dialog-back],button[aria-label^="Back"]'))return;
   const back=document.createElement('button');back.type='button';back.className='pocket-icon pocket-dialog-back';
   back.dataset.pocketDialogBack='';back.dataset.betaProfileBack='';back.setAttribute('aria-label','Back');
   back.innerHTML='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="m14 6-6 6 6 6M8 12h13"/></svg>';
   back.onclick=()=>void controller.back();header.prepend(back);
  },
  closed(){
   // A queued native close may arrive after a new sheet has already opened.
   if(modal.open||!layers.length)return;
   cleanAll({close:false});void dismissHistory();
  },
  dismiss(){
   if(!layers.length)return historyWork;
   cleanAll();return dismissHistory();
  },
  retains(node){return layers.some(layer=>layer.nodes?.some(root=>root===node||root.contains?.(node)));},
  async closeForNavigation(){
   cleanAll({restoreFocus:false});
   // Pending pushes check the emptied layer stack before writing. Page
   // navigation itself removes any already-written trailing dialog entries.
   await historyWork;
  },
  sync(change){
   if(change.source==='dialog'||change.source==='dismiss'&&ignoredDismiss)return;
   if(change.to?.kind==='dialog'){
    const index=layers.findIndex(layer=>layer.id===change.to.id);
    if(index>=0){if(index<layers.length-1)restore(index);return;}
    // Forward/reload cannot resurrect disposed private DOM or replay uploads.
    cleanAll({restoreFocus:false});void dismissHistory();return;
   }
   cleanAll({restoreFocus:change.from?.kind==='dialog'});
  },
  back(){return getNavigation()?.back();},
  backOr(fallback){return layers.length>1&&getNavigation()?getNavigation().back():fallback?.();},
  get depth(){return layers.length;},
  settled(){return historyWork;},
 };
 const swipe=mountPocketDialogSwipe(modal,{dismiss:()=>{
  const id=layers.at(-1)?.id;
  void queue(async()=>{
   if(!id||layers.at(-1)?.id!==id)return;
   const navigation=getNavigation();
   if(navigation)await navigation.back();
   else if(layers.length>1)restore(layers.length-2);
   else cleanAll();
  });
 }});
 modal.addEventListener('cancel',event=>{event.preventDefault();void controller.dismiss();});
 currentController=controller;
 return controller;
}
export function syncPocketDialogNavigation(change){return currentController?.sync(change);}
export function closePocketDialogsForNavigation(){return currentController?.closeForNavigation();}
export function backPocketDialog(){return currentController?.back();}
