import {config} from '../config.js';
import {loadScript} from './runtime.js';
import {authStorage} from './auth-storage.js';
const gateScreen=document.getElementById('beta-gate');
const element=id=>document.getElementById(id);let client,opened=false,accountId='',generation=0;
const gate=(title,message,{signin=false,retry=false,loading=false}={})=>{if(opened)return;gateScreen.dataset.loading=String(loading);element('beta-gate-title').textContent=title;element('beta-gate-message').textContent=message;element('beta-signin').hidden=!signin;element('beta-retry').hidden=!retry;element('beta-gate-progress').hidden=!loading;};
async function open(){
 const request=++generation;gate('Opening your workspace','Checking access…',{loading:true});
 try{
  const {data,error}=await client.auth.getSession();if(request!==generation)return;
  if(error||!data.session){gate('Try the new elsewhere','Sign in with the site owner’s account to open the beta.',{signin:true});return;}
  const response=await fetch(config.supabaseUrl.replace(/\/$/,'')+'/functions/v1/journey-beta',{method:'POST',headers:{Authorization:'Bearer '+data.session.access_token,apikey:config.supabasePublishableKey,'Content-Type':'application/json'},body:'{}',cache:'no-store',signal:AbortSignal.timeout(20000)});
  if(request!==generation)return;
  if(!response.ok){if(response.status===401)gate('Sign in to continue','Your session needs refreshing.',{signin:true});else if(response.status===403)gate('Owner-only beta','This version is currently available only to the site owner.',{signin:true});else gate('The beta couldn’t open','Please check your connection and try again.',{retry:true});return;}
  const release=await response.json();if(request!==generation)return;
  if(!release?.html||!release?.css||!release?.js)throw new Error('Incomplete release');
  accountId=data.session.user.id;
  const template=document.createElement('template');template.innerHTML=release.html;template.content.querySelectorAll('script').forEach(node=>node.remove());
  const styles=document.createElement('style');styles.dataset.journeyBetaStyles='';styles.textContent=release.css;document.head.append(styles);
  const base=document.createElement('base');base.href=location.origin+'/';document.head.prepend(base);
  // Keep this exact SVG connected until the first real page is painted.
  // Moving to a second loader would restart its route and shift its centre.
  opened=true;gateScreen.dataset.betaBootOverlay='';gateScreen.inert=true;
  for(const node of [...document.body.childNodes])if(node!==gateScreen)node.remove();
  document.body.prepend(template.content);
  const app=document.getElementById('app');
  const readyObserver=new MutationObserver(()=>{
    if(!app.querySelector('main:not(.beta-journey-loader):not([aria-busy=true]),.boot-recovery'))return;
    readyObserver.disconnect();requestAnimationFrame(()=>{gateScreen.remove();});
  });
  readyObserver.observe(app,{childList:true,subtree:true});
  const module=document.createElement('script');module.type='module';module.textContent=release.js;module.onerror=()=>{readyObserver.disconnect();gateScreen.inert=false;gateScreen.removeAttribute('data-beta-boot-overlay');opened=false;styles.remove();document.body.replaceChildren(gateScreen);gate('The beta couldn’t start','Please retry, or return to the current site.',{retry:true});};document.body.append(module);
 }catch{if(request===generation)gate('The beta couldn’t open','Please check your connection and try again.',{retry:true});}
}
try{
 await loadScript('/vendor/supabase-js/supabase.js');
 client=globalThis.supabase.createClient(config.supabaseUrl,config.supabasePublishableKey,{auth:{flowType:'pkce',persistSession:true,detectSessionInUrl:true,storage:authStorage(localStorage,()=>{})}});
 element('beta-signin').onclick=async()=>{try{sessionStorage.setItem('elsewhere-return',location.pathname+location.search);const {error}=await client.auth.signInWithOAuth({provider:'google',options:{redirectTo:location.origin+'/auth/callback',queryParams:{prompt:'select_account'}}});if(error)throw error;}catch{gate('Sign-in couldn’t start','Please try again.',{signin:true});}};
 element('beta-retry').onclick=open;
 client.auth.onAuthStateChange((event,session)=>{if(opened&&(event==='SIGNED_OUT'||session?.user?.id!==accountId)){generation++;document.body.replaceChildren();location.replace('/beta');}});
 await open();
}catch{gate('The beta couldn’t open','Please check your connection and try again.',{retry:true});element('beta-retry').onclick=()=>location.reload();}
