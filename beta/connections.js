import {mountConnections} from '../public/js/ai-account.js';
import {escapeHtml as e} from '../public/js/domain.js';
import {friendlyMessage} from '../public/js/errors.js';

const mounted=new WeakMap(),navigationRoots=new WeakSet();
const ownerOf=store=>(store.authUser||store.user)?.id||'';

export function rewriteBetaConnectionLinks(root){
 for(const link of root.querySelectorAll('a[href]')){
  const href=link.getAttribute('href');if(!href?.startsWith('/')||href.startsWith('//'))continue;
  const target=new URL(href,location.href);
  if(target.origin!==location.origin||!(target.pathname==='/'||/^\/trips(?:\/|$)/.test(target.pathname)))continue;
  link.setAttribute('href','/beta'+(target.pathname==='/'?'':target.pathname)+target.search+target.hash);
  link.setAttribute('data-nav','');
 }
}

// The root element owns all event handlers and disappears on navigation. No
// polling, global auth subscription or observer is added for this page.
export function mountBetaConnectionsPage(app,store){
 const root=app.querySelector('#ai-page[data-view="connections"]');if(!root)return Promise.resolve();
 const owner=ownerOf(store),existing=mounted.get(root);
 if(existing?.owner===owner&&existing.client===store.client)return existing.promise;
 root.classList.add('beta-connections','ai-account');
 if(!navigationRoots.has(root)){
  const rewrite=()=>rewriteBetaConnectionLinks(root);
  for(const type of ['click','focusin','contextmenu'])root.addEventListener(type,rewrite,true);
  navigationRoots.add(root);
 }
 const state={owner,client:store.client,promise:null};mounted.set(root,state);
 const current=()=>root.isConnected&&mounted.get(root)===state&&ownerOf(store)===owner;
 try{
  const pending=mountConnections(root,store);
  // connections() builds its provider controls synchronously before fetching
  // grants, so Home/Trips links are ready even on a slow connection.
  rewriteBetaConnectionLinks(root);
  state.promise=Promise.resolve(pending).then(()=>{if(current())rewriteBetaConnectionLinks(root);}).catch(error=>{
   if(!current())return;
   root.innerHTML=`<section class="panel"><h1>Connections</h1><p role="alert" class="ai-error">${e(friendlyMessage(error))}</p><div class="ai-actions"><button type="button" class="btn secondary" data-beta-connections-retry>Try again</button><a class="btn secondary" href="/beta/trips" data-nav>Your trips</a></div></section>`;
   root.querySelector('[data-beta-connections-retry]').onclick=()=>{mounted.delete(root);void mountBetaConnectionsPage(app,store);};
  });
 }catch(error){state.promise=Promise.reject(error);}
 return state.promise;
}
