import { escapeHtml as e } from './domain.js';
import { icon } from './icons.js';
import { config } from '../config.js';
import {activityDetailsMarkup} from './activity-details.js';
export const ACTIVITY_CATEGORIES=[['all','All','bell'],['account','Account','lock'],['trip','Trip','people'],['itinerary','Itinerary','list'],['documents','Documents','file'],['expenses','Expenses','wallet'],['settings','Trip settings','edit']];
const validId=value=>/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value||'');
export function activityDestination(item,changes=[]){
  if(item.event_type==='trip_deleted')return '/trips';
  if(item.category==='account')return '/connections';
  if(!validId(item.trip_id))return '/trips';
  const placesOnly=item.category==='places'||item.category==='itinerary'&&changes.length&&changes.every(change=>change.entity==='places');
  const tab=placesOnly?'places':({trip:'people',documents:'documents',expenses:'expenses',settings:'people',itinerary:'itinerary'}[item.category]||'itinerary');
  return `/trips/${item.trip_id}?tab=${tab}`;
}
export function activityLink(item){return validId(item.id)?`/notifications?notice=${item.id}`:activityDestination(item);}
export async function pushActivityDestination(store,noticeId){
  if(!validId(noticeId)||globalThis.navigator?.onLine===false)return '/trips';
  const id=noticeId.toLowerCase(),owner=store.user?.id;
  if(!owner||store.local)return '/trips';
  try{
    const detail=await store.rpc('activity_detail',{p_id:id});
    if(store.user?.id!==owner||detail?.notification?.id!==id)return '/trips';
    void store.rpc('activity_inbox',{p_read:[id]}).catch(()=>{});
    return activityDestination(detail.notification,Array.isArray(detail.changes)?detail.changes:[]);
  }catch{return '/trips';}
}
export const notificationsPage=()=>`<main class="container activity-page" id="main" tabindex="-1"><div class="content-toolbar"><div><h1>Notifications</h1><p>Updates from the people planning with you.</p></div></div><div data-activity-centre aria-busy="true"><p class="activity-status" role="status">Loading notifications…</p></div></main>`;
const appleMobile=()=>/iPad|iPhone|iPod/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1;
const homeScreen=()=>navigator.standalone===true||matchMedia('(display-mode: standalone), (display-mode: minimal-ui), (display-mode: window-controls-overlay)').matches;
const capable=()=>globalThis.isSecureContext&&'Notification' in globalThis&&'serviceWorker' in navigator&&'PushManager' in globalThis;
const timeLabel=value=>{
  const date=new Date(value);if(!Number.isFinite(+date))return '';
  return date.toLocaleString('en-IN',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit'});
};
export function createActivityNotifications({getStore,toast}){
  let owner=null,client=null,channel=null,generation=0,request=0,items=[],unread=0,category='all',loaded=false,error='',cursor=null,busy=false,pushEnabled=false,pushBusy=false,pushLoaded=false,pushMessage='',timer,observer;
  const seen=new Set(),pending=new Set();let readTimer;
  let detailId=null,detail=null,detailBusy=false,detailError='';
  let emailLoaded=false,emailBusy=false,emailOpen=location.hash==='#email-settings',emailError='',emailPrefs={available:false,enabled:false,categories:['account','trip','expenses','settings']},emailDraft=null;
  const signalPush=()=>window.dispatchEvent(new Event('elsewhere-push-status'));
  const deviceState=()=>({owner,ready:pushLoaded,configured:Boolean(config.checklistPushPublicKey),supported:Boolean(capable()),needsInstall:appleMobile()&&!homeScreen(),enabled:pushEnabled,busy:pushBusy,permission:globalThis.Notification?.permission||'default'});
  const host=()=>document.querySelector('[data-activity-centre]');
  const rpc=(args={})=>getStore().rpc('activity_inbox',args);
  function bell(){
    const link=document.querySelector('[data-activity-bell]');if(!link)return;
    link.hidden=!owner;link.classList.toggle('has-unread',unread>0);
    link.setAttribute('aria-label',unread?`Notifications, ${unread} unread`:'Notifications');
    link.title=unread?`${unread} unread notifications`:'Notifications';
    const badge=link.querySelector('[data-activity-count]');if(badge){badge.textContent=unread>99?'99+':String(unread);badge.hidden=!unread;}
  }
  async function bindAccount(id){
    if(!('serviceWorker' in navigator))return;
    try{
      const registration=await navigator.serviceWorker.getRegistration('/');
      const worker=registration?.active||navigator.serviceWorker.controller;
      if(owner===id)worker?.postMessage({type:'elsewhere-notification-account',user_id:id});
    }catch{}
  }
  function sync(){
    const store=getStore(),next=(store?.authUser?.id||(!store?.local&&!store?.guest&&!store?.demo?store?.user?.id:null))||null,nextClient=store?.authClient||store?.client;
    if(owner===next&&client===nextClient){bell();return;}
    if(channel&&client)client.removeChannel(channel);
    owner=next||null;client=nextClient;generation++;request++;channel=null;
    items=[];unread=0;category='all';loaded=false;error='';cursor=null;busy=false;pushEnabled=false;pushMessage='';pushBusy=false;pushLoaded=false;
    seen.clear();pending.clear();clearTimeout(readTimer);observer?.disconnect();
    detailId=null;detail=null;detailBusy=false;detailError='';
    emailLoaded=false;emailBusy=false;emailError='';emailPrefs={available:false,enabled:false,categories:['account','trip','expenses','settings']};emailDraft=null;
    void bindAccount(owner);bell();signalPush();
    if(!owner||!client)return;
    const expected=generation;
    const changed=()=>{clearTimeout(timer);timer=setTimeout(()=>void load(),350);};
    channel=client.channel(`activity-${owner}-${expected}`)
      .on('postgres_changes',{event:'*',schema:'public',table:'activity_notifications',filter:`recipient_id=eq.${owner}`},changed)
      .on('postgres_changes',{event:'*',schema:'public',table:'participants',filter:`user_id=eq.${owner}`},changed).subscribe();
    void load();void pushStatus(expected);
  }
  async function load({more=false,read=[],markAll=false}={}){
    if(!owner||!navigator.onLine){paint();return;}
    const expected=generation,ticket=++request,chosen=category;
    busy=true;error='';if(!loaded)paint();
    try{
      const args={p_category:chosen==='all'?null:chosen,p_read:read,p_mark_all:markAll};
      if(more&&cursor){args.p_before=cursor.created_at;args.p_before_id=cursor.id;}
      const result=await rpc(args);
      if(generation!==expected||request!==ticket||category!==chosen)return;
      const rows=result.items||[];
      const shown=rows.slice(0,50);cursor=rows.length>50?shown.at(-1):null;
      if(more)items=[...new Map([...items,...shown].map(item=>[item.id,item])).values()];
      else items=shown;
      // Filtering and first-page refresh intentionally discard older pages so stale access never lingers.
      unread=Number(result.unread)||0;loaded=true;
    }catch{if(generation===expected&&request===ticket)error='Notifications couldn’t load. Check your connection and try again.';}
    finally{if(generation===expected&&request===ticket){busy=false;if(!detailId)paint();bell();}}
  }
  async function flushRead(){
    const ids=[...pending].slice(0,100);if(!ids.length||!owner||!navigator.onLine)return;
    const expected=generation;ids.forEach(id=>pending.delete(id));
    try{
      const result=await rpc({p_category:category==='all'?null:category,p_read:ids});
      if(expected!==generation)return;
      const now=new Date().toISOString();items.forEach(item=>{if(ids.includes(item.id))item.read_at||=now;});
      unread=Number(result.unread)||0;bell();
      for(const node of host()?.querySelectorAll('[data-notice-id]')||[])if(ids.includes(node.dataset.noticeId))node.classList.remove('is-unread');
    }catch{if(expected===generation){ids.forEach(id=>{pending.add(id);seen.delete(id);});}}
  }
  function observe(){
    observer?.disconnect();if(!globalThis.IntersectionObserver||document.hidden)return;
    observer=new IntersectionObserver(entries=>{
      for(const entry of entries){const id=entry.target.dataset.noticeId;if(entry.isIntersecting&&!seen.has(id)){seen.add(id);pending.add(id);observer.unobserve(entry.target);}}
      if(pending.size){clearTimeout(readTimer);readTimer=setTimeout(()=>void flushRead(),1200);}
    },{threshold:.7});
    for(const node of host()?.querySelectorAll('.is-unread[data-notice-id]')||[])observer.observe(node);
  }
  function paint(){
    bell();const target=host();if(!target)return;
    observer?.disconnect();target.setAttribute('aria-busy',String(busy&&!loaded));
    if(!owner){target.innerHTML='<p class="activity-status">Sign in to see updates from your trips.</p>';return;}
    if(detailId){
      target.setAttribute('aria-busy',String(detailBusy));
      target.innerHTML=detail?activityDetailsMarkup(detail,{destination:activityDestination(detail.notification)}):detailError?`<article class="activity-detail"><a href="/notifications" data-nav class="activity-detail-back">← All notifications</a><p role="status">${e(detailError)}</p><button type="button" class="btn secondary" data-activity-detail-retry>Try again</button></article>`:'<p class="activity-status" role="status">Loading this update…</p>';
      target.onclick=event=>{if(event.target.closest('[data-activity-detail-retry]'))void loadDetail();};return;
    }
    const tabs=ACTIVITY_CATEGORIES.map(([id,label])=>`<option value="${id}" ${category===id?'selected':''}>${label}</option>`).join('');
    const empty=category==='expenses'?'Expense alerts appear here for trips using the built-in expense manager. For linked groups, SharePenny handles expense alerts and emails.':category==='all'?'You’re all caught up. New trip activity will appear here.':`No ${ACTIVITY_CATEGORIES.find(([id])=>id===category)?.[1].toLowerCase()} updates yet.`;
    const rows=items.map(item=>{
      const kind=ACTIVITY_CATEGORIES.find(([id])=>id===item.category)||ACTIVITY_CATEGORIES[0];
      return `<li class="activity-item ${item.read_at?'':'is-unread'}" data-notice-id="${e(item.id)}"><a href="${activityLink(item)}" data-nav><span class="activity-icon activity-${e(item.category)}">${icon(kind[2])}</span><span class="activity-copy"><span class="activity-meta">${kind[1]}<time datetime="${e(item.created_at)}">${e(timeLabel(item.created_at))}</time></span><strong>${e(item.title)}</strong><span>${e(item.body)}</span><small>${e(item.trip_name)}</small></span><span class="activity-unread-dot" aria-label="Unread"></span>${icon('chevron')}</a></li>`;
    }).join('');
    target.innerHTML=`<section class="activity-push"><span class="activity-push-icon">${icon('bell')}</span><div><h2>Notifications on this device</h2><p>${e(pushMessage||'Get trip updates even when elsewhere is closed.')}</p></div>${deviceState().needsInstall?'<button type="button" class="btn secondary sm" data-pwa-install data-pwa-install-help>Install app</button>':`<button type="button" class="btn secondary sm" data-activity-push ${pushBusy||!capable()||!config.checklistPushPublicKey||globalThis.Notification?.permission==='denied'?'disabled':''}>${pushBusy?'Updating…':pushEnabled?'Turn off':globalThis.Notification?.permission==='denied'?'Blocked':!capable()||!config.checklistPushPublicKey?'Unavailable':'Enable notifications'}</button>`}</section>${emailSettings()}<div class="activity-tools"><label class="activity-category-filter"><span>Show</span><select data-activity-category aria-label="Notification type">${tabs}</select></label><button type="button" class="btn ghost sm" data-activity-read ${!unread||busy?'disabled':''}>Mark all as read</button></div><p class="activity-retention">Last 30 days</p>${error?`<div class="activity-error" role="status"><span>${e(error)}</span><button type="button" class="btn secondary sm" data-activity-retry>Try again</button></div>`:''}${!loaded&&!error?'<p class="activity-status" role="status">Loading notifications…</p>':rows?`<ul class="activity-list">${rows}</ul>`:`<div class="activity-empty">${icon('bell')}<h2>${category==='all'?'No new updates':`No ${ACTIVITY_CATEGORIES.find(([id])=>id===category)?.[1].toLowerCase()} notifications`}</h2><p>${empty}</p></div>`}${cursor?`<button type="button" class="btn secondary activity-more" data-activity-more ${busy?'disabled':''}>${busy?'Loading…':'Load earlier updates'}</button>`:''}`;
    target.onclick=async event=>{
      const button=event.target.closest('button');if(!button||button.disabled)return;
      if(button.hasAttribute('data-activity-more'))void load({more:true});
      else if(button.hasAttribute('data-activity-retry'))void load();
      else if(button.hasAttribute('data-activity-read'))void load({markAll:true});
      else if(button.hasAttribute('data-activity-push'))void togglePush();
      else if(button.hasAttribute('data-activity-email-save'))void saveEmailPreferences();
      else if(button.hasAttribute('data-activity-email-retry'))void loadEmailPreferences();
    };
    const emailDetails=target.querySelector('.activity-email');
    if(emailDetails)emailDetails.ontoggle=()=>{emailOpen=emailDetails.open;};
    target.onchange=event=>{
      if(event.target.matches('select[data-activity-category]')){
        const next=event.target.value;if(!ACTIVITY_CATEGORIES.some(([id])=>id===next)||next===category)return;
        void flushRead();category=next;items=[];loaded=false;cursor=null;void load();return;
      }
      const form=event.target.closest('[data-activity-email-form]');if(!form)return;
      emailDraft={enabled:form.elements.email_enabled.checked,categories:[...form.querySelectorAll('[name="email_category"]:checked')].map(node=>node.value)};
    };
    observe();
  }
  function emailSettings(){
    const pref=emailDraft||emailPrefs;
    const status=emailBusy?'Updating…':emailPrefs.enabled?'Optional on':'Optional off';
    const labels=[['account','Profile and connections'],['trip','Travellers joining or leaving'],['expenses','Every expense and settlement change'],['settings','Trip deletion, your role and content resets']];
    return `<details class="activity-email" id="email-settings" ${emailOpen?'open':''}><summary>${icon('file')}<span>Email alerts</span><small>${emailLoaded?status:'Loading…'}</small>${icon('down')}</summary><div class="activity-email-body"><p>Account creation and sign-in emails are required. The preferences below apply only to optional updates. No document uploads, routine trip edits or daily digests by email.</p><p class="activity-email-source">Expense emails and alerts come from elsewhere only for the built-in expense manager. SharePenny handles linked groups.</p>${emailError?`<p class="activity-email-error" role="status">${e(emailError)}</p>`:''}${!emailLoaded?`<p>${emailBusy?'Loading email preferences…':'Email preferences couldn’t load.'}</p>${!emailBusy?'<button type="button" class="btn secondary sm" data-activity-email-retry>Try again</button>':''}`:`${!emailPrefs.available?'<p class="activity-email-availability">Email delivery is not enabled for this site yet. In-app notifications are still available.</p>':''}<form data-activity-email-form><label class="activity-email-master"><input type="checkbox" name="email_enabled" ${pref.enabled?'checked':''} ${!emailPrefs.available&&!emailPrefs.enabled?'disabled':''}>Send optional updates to my account email</label><fieldset class="activity-email-categories" ${emailBusy?'disabled':''}><legend>Choose email updates</legend>${labels.map(([id,label])=>`<label><input type="checkbox" name="email_category" value="${id}" ${pref.categories.includes(id)?'checked':''}>${label}</label>`).join('')}</fieldset><button type="button" class="btn secondary sm" data-activity-email-save ${emailBusy?'disabled':''}>${emailBusy?'Saving…':'Save preferences'}</button></form>`}</div></details>`;
  }
  function validEmailPreferences(value){
    if(typeof value?.enabled!=='boolean'||typeof value?.available!=='boolean'||!Array.isArray(value?.categories))throw new Error('Email preferences couldn’t load. Please try again.');
    return value;
  }
  async function loadEmailPreferences(){
    if(!owner||emailBusy)return;const expected=generation;emailBusy=true;emailError='';paint();
    try{
      const result=validEmailPreferences(await getStore().rpc('activity_email_preferences'));
      if(expected!==generation)return;emailPrefs=result;emailLoaded=true;
    }catch{if(expected===generation)emailError='Email preferences couldn’t load. Please try again when connected.';}
    finally{if(expected===generation){emailBusy=false;paint();}}
  }
  async function saveEmailPreferences(){
    if(!owner||emailBusy)return;const expected=generation,draft=emailDraft||emailPrefs;emailBusy=true;emailError='';paint();
    try{
      if(!navigator.onLine)throw new Error('Reconnect to update your email preferences.');
      const result=validEmailPreferences(await getStore().rpc('activity_email_preferences',{p_enabled:draft.enabled,p_categories:draft.categories}));
      if(expected!==generation)return;emailPrefs=result;emailDraft=null;toast('Email preferences saved.');
    }catch(error){if(expected===generation){emailError='Email preferences weren’t saved. Try again.';toast(error,true);}}
    finally{if(expected===generation){emailBusy=false;paint();}}
  }
  async function pushStatus(expected=generation){
    if(expected!==generation)return;
    if(!capable()||!config.checklistPushPublicKey){
      pushEnabled=false;pushLoaded=true;
      pushMessage=deviceState().needsInstall?'Install elsewhere, then open it from your Home Screen to enable notifications.':'Notifications aren’t available in this browser. Your updates are still here.';
      paint();signalPush();return;
    }
    try{
      const registration=await navigator.serviceWorker.getRegistration('/'),subscription=await registration?.pushManager.getSubscription();
      if(expected!==generation)return;
      const enabled=subscription?await getStore().rpc('activity_push',{p_endpoint:subscription.endpoint}):false;
      if(expected!==generation)return;
      pushEnabled=Boolean(enabled)&&Notification.permission==='granted';
      pushMessage=Notification.permission==='denied'?'Notifications are blocked. Allow them in your device or browser settings.':pushEnabled?'Trip notifications are on for this device.':'Get trip updates even when elsewhere is closed.';
    }catch{if(expected===generation)pushMessage='Notification settings couldn’t load. Connect and try again.';}
    finally{if(expected===generation){pushLoaded=true;paint();signalPush();}}
  }
  async function togglePush(desired){
    if(!owner||pushBusy)return;
    const enable=typeof desired==='boolean'?desired:!pushEnabled;
    if(enable&&pushEnabled)return;
    const expected=generation;pushBusy=true;paint();signalPush();
    try{
      if(!navigator.onLine)throw new Error('Reconnect to change notifications.');
      if(deviceState().needsInstall)throw new Error('Open elsewhere from your Home Screen to enable notifications.');
      if(!capable()||!config.checklistPushPublicKey)throw new Error('Notifications aren’t available in this browser.');
      if(enable&&Notification.permission!=='granted'){
        const permission=await Notification.requestPermission();
        if(expected!==generation)return;
        if(permission!=='granted')throw new Error('Notifications weren’t enabled. You can allow them later in your browser settings.');
      }
      const worker=await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(new Error('Notifications are still getting ready. Try again in a moment.')),8000))]);
      if(expected!==generation)return;
      let subscription=await worker.pushManager.getSubscription();
      if(expected!==generation)return;
      if(enable&&!subscription)subscription=await worker.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:Uint8Array.from(atob(config.checklistPushPublicKey.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))});
      if(expected!==generation)return;
      if(subscription)await getStore().rpc('activity_push',{p_endpoint:subscription.endpoint,p_subscription:subscription.toJSON(),p_enabled:enable});
      if(expected!==generation)return;
      await bindAccount(owner);await pushStatus(expected);
      if(expected===generation)toast(enable?'Notifications enabled on this device.':'Notifications turned off on this device.');
    }catch(err){if(expected===generation)toast(err,true);}
    finally{if(expected===generation){pushBusy=false;paint();signalPush();}}
  }
  async function loadDetail(){
    if(!owner||!detailId||detailBusy)return;
    const expected=generation,id=detailId;detailBusy=true;detailError='';paint();
    try{
      if(!navigator.onLine)throw new Error('offline');
      const result=await getStore().rpc('activity_detail',{p_id:id});
      if(expected!==generation||id!==detailId)return;
      if(result?.notification?.id!==id)throw new Error('unavailable');
      detail=result;pending.add(id);void flushRead();
    }catch{if(expected===generation&&id===detailId)detailError=navigator.onLine?'This update is no longer available, or it couldn’t load.':'Connect to see what changed.';}
    finally{if(expected===generation&&id===detailId){detailBusy=false;paint();}}
  }
  function mount(){
    sync();if(!host()){observer?.disconnect();return;}
    const requested=new URLSearchParams(location.search).get('notice'),next=validId(requested)?requested.toLowerCase():null;
    if(next!==detailId){detailId=next;detail=null;detailBusy=false;detailError='';if(next)window.scrollTo({top:0,behavior:'instant'});}
    paint();if(detailId){if(!detail&&!detailBusy&&!detailError)void loadDetail();}
    else if(!emailLoaded&&!emailBusy)void loadEmailPreferences();
  }
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){void load();observe();}});
  window.addEventListener('online',()=>{void flushRead();void load();});
  window.addEventListener('focus',()=>void load());
  navigator.serviceWorker?.addEventListener('controllerchange',()=>{void bindAccount(owner);if(owner)void pushStatus();});
  setInterval(()=>{if(owner&&!document.hidden&&navigator.onLine)void load();},60000);
  return {mount,sync,deviceState,enable:()=>togglePush(true),clear(){owner=null;pushEnabled=false;pushLoaded=false;generation++;request++;if(channel&&client)client.removeChannel(channel);channel=null;items=[];unread=0;detailId=null;detail=null;detailBusy=false;detailError='';seen.clear();pending.clear();observer?.disconnect();clearTimeout(readTimer);void bindAccount(null);bell();signalPush();}};
}
