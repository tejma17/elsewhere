import {escapeHtml as e} from './domain.js';
import {isTripAdmin} from './trip-permissions.js';
import {createSharePennyClient} from './sharepenny-client.js';
export function createSharePennyOnboarding({getStore,dialogs,toast,reviewPeople}){
  const api=createSharePennyClient(()=>getStore().client),cache=new Map(),dismissed=new Set();
  let cleanup=()=>{},active=null;
  const keyFor=(snapshot,user)=>`elsewhere:sharepenny-joining:${user.id}:${snapshot.trip.id}`;
  const dismiss=key=>{dismissed.add(key);try{localStorage.setItem(key,'1');}catch{}};
  const wasDismissed=key=>{try{return dismissed.has(key)||localStorage.getItem(key)==='1';}catch{return dismissed.has(key);}};
  async function open(snapshot,status){
    const owner=getStore().user?.id;if(!owner)return;
    const key=keyFor(snapshot,{id:owner});
    await dialogs.present({title:'Shared expenses for this trip',description:`This trip uses ${status.group_name||'SharePenny'}.`,refreshAfterSubmit:false,label:status.connected?'Join shared expenses':'Connect SharePenny',body:`<p>Your name can be included in expense splits before you connect. When you join, the same person and balance are kept.</p><p>${status.connected?'Use your connected SharePenny account to view and add expenses.':'Continue with Google in the SharePenny window. If you are new, this creates your SharePenny account.'}</p>${status.message?`<p class="form-note">${e(status.message)}</p>`:''}<p class="field-hint">You can close this and continue using the trip. Connect later from Expenses. Read-only itinerary guests are not added to the expense group.</p>${status.connected?'<button type="button" class="btn ghost sm" id="sp-use-another">Use another SharePenny account</button>':''}`,onClose:()=>dismiss(key),onMount:form=>{
      form.querySelector('#sp-use-another')?.addEventListener('click',async event=>{
        event.currentTarget.disabled=true;
        try{await api.connect();status.connected=true;const latest=await api.call('sync_people',{trip_id:snapshot.trip.id});Object.assign(status,latest);window.dispatchEvent(new Event('sharepenny-membership-changed'));}
        catch(error){toast(error.message,true);}finally{if(event.target.isConnected)event.target.disabled=false;}
      });
    },submit:async()=>{
      if(getStore().user?.id!==owner)throw new Error('Your account changed. Open the trip again.');
      if(!status.connected){await api.connect();status.connected=true;}
      const latest=await api.call('sync_people',{trip_id:snapshot.trip.id});Object.assign(status,latest);
      if(['matching','admin_needed','pending'].includes(latest.state))throw new Error(latest.message||'Ask a trip admin to review the SharePenny people matching.');
      if(!latest.joined)await api.call('join_group',{trip_id:snapshot.trip.id,operation_id:crypto.randomUUID()});
      dismiss(key);window.dispatchEvent(new Event('sharepenny-membership-changed'));toast('SharePenny connected. Your existing shares and balance are kept.');
    }});
  }
  function mount(root,snapshot,{force=false}={}){
    cleanup();active=null;
    const user=getStore().user;
    if(!root||!snapshot||!user||getStore().local||getStore().guest||!navigator.onLine)return;
    let disposed=false,timer;const key=keyFor(snapshot,user),owner=user.id;
    const current=()=>!disposed&&root.isConnected&&getStore().user?.id===owner;
    const fingerprint=JSON.stringify(snapshot.participants.filter(p=>p.active).map(p=>[p.user_id,p.display_name,p.role]));
    active={root,snapshot};
    const paint=status=>{
      if(!current())return;
      const admin=isTripAdmin(snapshot,user),issues=admin?status.issues||[]:[];
      const requested=new URLSearchParams(location.search).get('connect_sharepenny')==='1';
      if(requested){const q=new URLSearchParams(location.search);q.delete('connect_sharepenny');history.replaceState(history.state,'',location.pathname+(q.size?'?'+q:''));}
      root.hidden=!!(status.connected&&status.joined&&!issues.length);
      if(root.hidden)return;
      const attention=status.connected&&status.joined&&issues.length;
      root.innerHTML=`<div><strong>${attention?'SharePenny people matching':status.joined?'Reconnect SharePenny':'Shared trip expenses'}</strong><p>${attention?`${issues.length} traveller${issues.length===1?' needs':'s need'} review. No people or balances have been merged.`:status.message?e(status.message):'Your name is ready for expense splits. Connect SharePenny to view and add expenses.'}</p></div><div class="row wrap"><button type="button" class="btn secondary sm" data-sp-join>${attention?'Review people':status.joined?'Reconnect':status.connected?'Join shared expenses':'Connect SharePenny'}</button><button type="button" class="btn ghost sm" data-sp-join-retry>Retry</button></div>`;
      root.querySelector('[data-sp-join]').onclick=()=>attention?void reviewPeople(snapshot).catch(error=>toast(error.message,true)):void open(snapshot,status);
      root.querySelector('[data-sp-join-retry]').onclick=()=>mount(root,snapshot,{force:true});
      if((requested||(!status.joined&&!wasDismissed(key))))timer=setTimeout(()=>{
        if(current()&&!document.querySelector('dialog[open], [role="dialog"]'))void open(snapshot,status);
      },2300);
    };
    let entry=cache.get(key);
    if(force||!entry||entry.fingerprint!==fingerprint||entry.until<Date.now()){
      entry={fingerprint,until:Date.now()+60000};cache.set(key,entry);
      entry.promise=api.call('sync_people',{trip_id:snapshot.trip.id}).then(status=>{entry.status=status;return status;}).catch(error=>{entry.until=0;throw error;});
      if(cache.size>100)for(const old of [...cache.keys()].slice(0,cache.size-100))cache.delete(old);
    }
    if(entry.status)paint(entry.status);
    else void entry.promise.then(paint).catch(error=>{
      if(!current())return;
      root.hidden=false;root.innerHTML='<p>SharePenny setup could not refresh. Your trip is still available.</p><button type="button" class="btn ghost sm">Retry</button>';root.querySelector('button').onclick=()=>mount(root,snapshot,{force:true});
    });
    cleanup=()=>{disposed=true;clearTimeout(timer);};
  }
  window.addEventListener('sharepenny-membership-changed',()=>{if(active?.root.isConnected)mount(active.root,active.snapshot,{force:true});});
  return {mount,clear(){cleanup();active=null;cache.clear();}};
}
