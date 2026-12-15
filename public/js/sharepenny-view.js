import {escapeHtml as e,tripClock} from './domain.js';
import {isTripAdmin} from './trip-permissions.js';
import {icon} from './icons.js';
import {createSharePennyClient} from './sharepenny-client.js';
import {dismissSharePennySetup} from './sharepenny-setup.js';
import {liveMoney,updateLiveContent} from './live-money.js';
import {bindExpenseCategory} from './expense-fields.js';
import {confirmRemoval} from './confirm.js';
import {matchingBody,bindMatching,matchingInput} from './sharepenny-matching.js';
const currencies=['INR','USD','EUR','GBP','CAD','AUD','SGD','AED','CHF','NZD'];
const categories=['Food & drinks','Groceries','Transport','Hotel & stay','Bills & home','Shopping','Health','Entertainment','Sports','Work & supplies','Education','Gifts & donations','Other'];
const money=(n,c)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:c}).format(n/100);
const options=(values,selected)=>values.map(v=>`<option value="${e(v)}" ${v===selected?'selected':''}>${e(v)}</option>`).join('');
const amount=value=>{if(!/^\d{1,10}(\.\d{1,2})?$/.test(value))throw new Error('Enter a positive amount with up to two decimal places.');const [a,b='']=value.split('.'),n=Number(a)*100+Number(b.padEnd(2,'0'));if(!Number.isSafeInteger(n)||n<1||n>999999999999)throw new Error('Check the expense amount.');return n;};
const loading='<p class="sp-status" role="status">Loading SharePenny expenses…</p>';
const spButton=(label,action,extra='',style='secondary')=>`<button type="button" class="btn ${style} sm" data-sp-action="${action}" ${extra}>${label}</button>`;
const betaWorkspace=()=>Boolean(globalThis.document?.documentElement?.hasAttribute('data-journey-beta'));
const summaryLifetime=()=>betaWorkspace()?5*60*1000:30000;
export const canRecordSharePennyTransfer=(person,transfer)=>Boolean(person&&transfer&&[transfer.from,transfer.to].includes(person));
export function createSharePennyWorkspace({getStore,dialogs,refresh,toast}){
  const api=createSharePennyClient(()=>getStore().client);
  // Source-ledger dialogs update this workspace; they do not reload the trip.
  const present=options=>dialogs.present({...options,body:`<div class="sp-dialog-form">${options.body||''}</div>`,refreshAfterSubmit:false});
  const summaries=new Map(),pendingSummaries=new Map(),summaryEpochs=new Map(),ledgers=new Map();
  let summaryGeneration=0;
  let owner=null,trip=null,ledger=null,tab='overview',currency=null,historyRows=null,activeCleanup=()=>{};
  const cacheKey=id=>getStore().user?.id+':'+id;
  const summaryTripId=node=>node.dataset.sharepennyTotal||node.dataset.sharepennyExpenseCount||node.dataset.sharepennyExpenseOption;
  function clearSummaryNode(node){
    if(node.hasAttribute('data-home-sharepenny-total')){
      node.textContent='';node.removeAttribute('title');return;
    }
    node.textContent=node.hasAttribute('data-sharepenny-total')?'SharePenny':node.hasAttribute('data-sharepenny-expense-option')?'Expenses':'—';
    node.title='Open Expenses to connect or refresh SharePenny';
    if(!node.hasAttribute('data-sharepenny-total'))node.setAttribute('aria-label','Expense count unavailable');
  }
  function forgetTripCache(id){
    const key=cacheKey(id);summaries.delete(key);ledgers.delete(key);summaryEpochs.set(key,(summaryEpochs.get(key)||0)+1);pendingSummaries.delete(key);
  }
  function rememberLedger(value){
    const key=cacheKey(trip),until=Date.now()+summaryLifetime();
    summaries.set(key,{value:{totals:value.totals,expense_count:value.expenses.filter(x=>!x.deleted).length},until});
    // The beta can reopen another trip without replacing its last ledger with
    // a loading screen. Access is still checked by the immediate background read.
    if(betaWorkspace()){
      for(const [id,cached] of ledgers)if(cached.until<=Date.now())ledgers.delete(id);
      ledgers.set(key,{value,until,group:value.group.id});
    }
  }
  const requireAccount=()=>{if(getStore().local||getStore().guest||!getStore().client)throw new Error('Sign in with Google to elsewhere before connecting your SharePenny account.');};
  async function busy(button,run){const label=button?.innerHTML;if(button)button.disabled=true;try{await run();}catch(error){toast(error.message||'SharePenny could not complete this request.',true);}finally{if(button?.isConnected){button.disabled=false;button.innerHTML=label;}}}
  async function chooseGroup(snapshot,create=false){
    requireAccount();
    // Connection must start directly on click so the sign-in pop-up is allowed.
    const connection=await api.call('connection');
    if(!connection.connected){await present({title:'Connect SharePenny',description:'Sign in with your SharePenny Google or email/password account.',body:'<p>Sign in to SharePenny, then choose a group.</p>',label:'Open SharePenny sign-in',submit:async()=>{await api.connect();await chooseGroup(snapshot,create);return false;}});return;}
    if(create){
      const op=crypto.randomUUID();
      await present({title:'Create a SharePenny group',description:'Uses the same group details as SharePenny. You will review the people before linking.',label:'Create and match people',body:`<label>Group name<input name="name" required maxlength="50" value="${e(snapshot.trip.name.slice(0,50))}"></label><div class="form-grid"><label>Group type<select name="kind">${options(['Trip','Couple','Friends','Family','Team'],'Trip')}</select></label><label>Currency<select name="currency">${options(currencies,currencies.includes(snapshot.trip.currency)?snapshot.trip.currency:'INR')}</select></label></div><fieldset class="sp-pictures"><legend>Group picture</legend>${['Travel','Together','Friends','Home','Work'].map((label,i)=>`<label><input type="radio" name="avatar" value="${i}" ${i===0?'checked':''}><span>${icon(['compass','people','sparkle','home','wallet'][i])}${label}</span></label>`).join('')}</fieldset><p class="field-hint">You become the SharePenny group admin as ${e(connection.display_name)}. People join through their own accounts.</p>`,submit:async form=>{const result=await api.call('create_group',{trip_id:snapshot.trip.id,operation_id:op,name:form.elements.name.value,kind:form.elements.kind.value,currency:form.elements.currency.value,avatar:Number(form.elements.avatar.value)});await reviewMatching(snapshot,result.group.id);return false;}});
    }else{
      const result=await api.call('list_groups');
      const groups=result.groups.filter(g=>g.admin&&(!g.elsewhere_trip_id||g.elsewhere_trip_id===snapshot.trip.id));
      await present({title:'Link a SharePenny group',description:'Choose a group you administer. You can unlink the group later in Expense settings.',body:`<div class="sp-group-picker">${groups.map(g=>`<button type="button" data-sp-group="${e(g.id)}"><strong>${e(g.name)}</strong><span>${e(g.kind)} · ${e(g.currency)} · ${g.members.length} people ${icon('arrow')}</span></button>`).join('')||'<p>No available groups. Create one, or ask a SharePenny admin for access.</p>'}</div><button type="button" class="btn secondary" id="sp-new-group">Create SharePenny group</button>`,onMount:form=>{for(const button of form.querySelectorAll('[data-sp-group]'))button.onclick=()=>busy(button,()=>reviewMatching(snapshot,button.dataset.spGroup));form.querySelector('#sp-new-group').onclick=()=>chooseGroup(snapshot,true);}});
    }
  }
  async function matchingSaved(snapshot,message){
    ledger=null;
    forgetTripCache(snapshot.trip.id);
    window.dispatchEvent(new Event('sharepenny-membership-changed'));
    toast(message);
    await refresh();
  }
  async function reviewMatching(snapshot,gid){
    const preview=await api.call('preview_link',{trip_id:snapshot.trip.id,group_id:gid});
    const op=crypto.randomUUID(),g=preview.group,linked=snapshot.trip.expense_provider==='sharepenny';
    await present({title:linked?'Match the people':'Review people and link',description:`${e(g.name)} · ${e(g.currency)} · ${preview.people.length} travellers`,label:linked?'Save matching':'Confirm link',body:matchingBody(preview,linked),onMount:form=>{
      bindMatching(form,preview);
      for(const button of form.querySelectorAll('[data-sp-transfer-match]')){
        const person=preview.people.find(p=>p.user_id===button.dataset.spTransferMatch);
        const operation=crypto.randomUUID();
        button.onclick=()=>busy(button,async()=>{
          await api.call('transfer_match',{
            trip_id:snapshot.trip.id,group_id:g.id,trip_version:preview.trip_version,group_version:g.version,
            user_id:person.user_id,from_user_id:person.transfer_from_user_id,person_id:person.verified_person_id,
            confirm:true,operation_id:operation
          });
          await matchingSaved(snapshot,`Match transferred to ${person.name}’s active account.`);
          if(form.closest('dialog')?.open)await reviewMatching(snapshot,g.id);
        });
      }
    },submit:async form=>{
      await api.call('link_group',{trip_id:snapshot.trip.id,group_id:gid,trip_version:preview.trip_version,group_version:g.version,...matchingInput(form,preview),operation_id:op});
      await matchingSaved(snapshot,linked?'People matching updated. Existing expenses and balances are kept.':'SharePenny group linked. Expenses now use SharePenny.');
    }});
  }
  async function recoverGroup(snapshot){
    const status=await api.call('group_status',{trip_id:snapshot.trip.id});
    if(!status.can_recover)throw new Error(status.message||'Only a trip admin can recover a verified deleted expense group.');
    const operation=crypto.randomUUID();
    await present({title:'Disconnect deleted expense group?',description:status.group_name,label:'Disconnect deleted group',body:'<p>The old group, expenses and unsettled balances stay in SharePenny. This does not restore the group, settle or transfer balances, or remove anyone from SharePenny.</p><p>This trip will start with an empty Elsewhere expense ledger. You can then create or link another SharePenny group. Any earlier Elsewhere ledger stays in history.</p>',submit:async()=>{
      await api.call('recover_group',{trip_id:snapshot.trip.id,group_id:status.group_id,trip_version:status.trip_version,confirm:true,operation_id:operation});
      ledger=null;historyRows=null;forgetTripCache(snapshot.trip.id);window.dispatchEvent(new Event('sharepenny-membership-changed'));toast('Deleted group disconnected. Choose how to track new expenses.');await refresh();
    }});
  }
  async function expense(snapshot,old=null){
    const g=ledger.group,people=g.members.filter(p=>p.active||old?.participants?.includes(p.id)),payers=g.members.filter(p=>p.active||p.id===old?.payer),op=crypto.randomUUID(),selected=old?.participants||people.map(p=>p.id);
    await present({title:old?'Edit SharePenny expense':'Add SharePenny expense',description:`Stored in ${e(g.name)} · ${e(old?.currency||g.currency)}`,label:'Save expense',body:`<label>Title<input name="description" required maxlength="100" value="${e(old?.description||'')}"></label><div class="form-grid"><label>Amount (${e(old?.currency||g.currency)})<input name="amount" inputmode="decimal" required value="${old?(old.amount/100).toFixed(2):''}"></label><label>Date<input type="date" name="date" required value="${e(old?.date||tripClock(snapshot.trip).date)}"></label></div><div class="form-grid"><label>Paid by<select name="payer">${payers.map(p=>`<option value="${e(p.id)}" ${(old?.payer||g.person_id)===p.id?'selected':''}>${e(p.name)}</option>`).join('')}</select></label><label>Category<select name="category">${options(categories,old?.category||'Other')}</select></label></div><fieldset class="sp-split"><legend>Split equally between</legend>${people.map(p=>`<label class="check-field"><input type="checkbox" name="participant" value="${e(p.id)}" ${selected.includes(p.id)?'checked':''}>${e(p.name)}</label>`).join('')}</fieldset><label>Notes<textarea name="notes" rows="2" maxlength="2000">${e(old?.notes||'')}</textarea></label>${old?.imported?'<p class="field-hint">Imported financial amounts and people stay as originally recorded. Only the title, date, category and notes can be changed.</p>':''}`,actions:old&&ledger.can_delete?'<button type="button" class="btn danger sm" id="sp-remove-expense">Remove expense</button>':'',onMount:form=>{
      bindExpenseCategory(form,{provider:'sharepenny',existing:Boolean(old)});
      if(old?.imported){for(const name of ['amount','payer','participant'])for(const input of form.querySelectorAll(`[name="${name}"]`))input.disabled=true;}
      form.querySelector('#sp-remove-expense')?.addEventListener('click',event=>busy(event.target,async()=>{if(!await confirmRemoval('Remove this expense?','This removes the expense from totals and balances. Its history stays in SharePenny.','Remove expense'))return;await api.call('delete_expense',{trip_id:snapshot.trip.id,record_id:old.id,expected_version:old.version,operation_id:crypto.randomUUID(),deleted:true});document.getElementById('modal').close();await reload();}));
    },submit:async form=>{const data={description:form.elements.description.value.trim(),amount:old?.imported?old.amount:amount(form.elements.amount.value),currency:old?.currency||g.currency,date:form.elements.date.value,payer:old?.imported?old.payer:form.elements.payer.value,category:form.elements.category.value,notes:form.elements.notes.value.trim(),participants:old?.imported?old.participants:[...form.querySelectorAll('[name="participant"]:checked')].map(p=>p.value)};await api.call('save_expense',{trip_id:snapshot.trip.id,record_id:old?.id,expected_version:old?.version,operation_id:op,data});await reload();}});
  }
  async function expenseSettings(snapshot,repaint){
    const g=ledger.group,admin=ledger.trip_admin&&g.admin;
    await present({title:'Expense settings',label:'Save settings',body:`<label>View currency<select name="view_currency">${options(ledger.currencies,currency||g.currency)}</select></label>${g.admin?`<div><button type="button" class="btn secondary sm" id="sp-expense-view-settings">Share expense view</button></div>`:''}${admin?`<div class="form-grid"><label>SharePenny group name<input name="name" required maxlength="50" value="${e(g.name)}"></label><label>Currency for new expenses<select name="group_currency">${options(currencies,g.currency)}</select></label></div><label class="check-field"><input type="checkbox" name="simplify" ${g.simplify_debts!==false?'checked':''}>Simplify debts</label><p class="field-hint">Combine balances into fewer transfers. Turn off to keep each person-to-person debt separate. Existing expenses keep their recorded currency.</p><section class="sp-settings-people"><div class="row between"><h3>People</h3><button type="button" class="btn ghost sm" id="sp-settings-match">Match trip people</button></div>${g.members.filter(p=>p.active!==false).map(p=>`<div class="row between"><span>${e(p.name)}</span>${!p.owner&&p.id!==g.person_id?`<button type="button" class="btn ghost sm" data-sp-remove-person="${e(p.id)}">Remove</button>`:'<span class="field-hint">'+(p.owner?'Owner':'You')+'</span>'}</div>`).join('')}<button type="button" class="btn secondary sm" id="sp-settings-add">Add a person</button></section><button type="button" class="btn danger sm" id="sp-settings-unlink">Unlink SharePenny group</button>`:'<p>A trip and SharePenny admin can change group settings.</p>'}`,onMount:form=>{
      const sharing=form.querySelector('#sp-expense-view-settings');
      if(sharing)sharing.onclick=()=>busy(sharing,()=>expenseSharing(snapshot));
      form.querySelector('#sp-settings-match')?.addEventListener('click',()=>reviewMatching(snapshot,g.id));
      form.querySelector('#sp-settings-add')?.addEventListener('click',()=>present({title:'Add a person',body:'<label>Name<input name="name" required maxlength="50" autocomplete="off"></label>',label:'Add person',submit:async f=>{await api.call('add_person',{trip_id:snapshot.trip.id,group_version:g.version,name:f.elements.name.value,operation_id:crypto.randomUUID()});await reload();}}));
      form.querySelectorAll('[data-sp-remove-person]').forEach(button=>button.onclick=()=>busy(button,async()=>{const person=g.members.find(p=>p.id===button.dataset.spRemovePerson);if(!await confirmRemoval('Remove '+person.name+'?','They must have a settled balance. Their expenses and history stay in SharePenny. Their trip membership is unchanged.','Remove person'))return;await api.call('remove_person',{trip_id:snapshot.trip.id,group_version:g.version,person_id:person.id,operation_id:crypto.randomUUID()});document.getElementById('modal').close();await reload();}));
      form.querySelector('#sp-settings-unlink')?.addEventListener('click',()=>present({title:'Unlink SharePenny?',body:'<p>All expenses, balances and people stay in SharePenny. Nothing is settled or deleted there.</p><p>This trip starts with an empty elsewhere expense ledger. You can reconnect this group later.</p>',label:'Unlink group',submit:async()=>{await api.call('unlink_group',{trip_id:snapshot.trip.id,group_version:g.version,trip_version:snapshot.trip.version,confirm:true,operation_id:crypto.randomUUID()});ledger=null;historyRows=null;forgetTripCache(snapshot.trip.id);await refresh();}}));
    },submit:async form=>{
      currency=form.elements.view_currency.value;
      if(admin){await api.call('update_group',{trip_id:snapshot.trip.id,group_version:g.version,name:form.elements.name.value,currency:form.elements.group_currency.value,simplify_debts:form.elements.simplify.checked,operation_id:crypto.randomUUID()});await reload();}else repaint();
    }});
  }
  async function settlement(snapshot,transfer=null){
    const g=ledger.group,people=g.members.filter(p=>p.active),op=crypto.randomUUID();
    if(betaWorkspace()&&!canRecordSharePennyTransfer(g.person_id,transfer))throw new Error('You can record only a payment involving you.');
    await present({title:'Record a SharePenny settlement',description:'Record a payment that has already happened. This does not send money.',label:'Record payment',body:`<div class="form-grid"><label>From<select name="from">${people.map(p=>`<option value="${e(p.id)}" ${(transfer?.from||g.person_id)===p.id?'selected':''}>${e(p.name)}</option>`).join('')}</select></label><label>To<select name="to">${people.map(p=>`<option value="${e(p.id)}" ${transfer?.to===p.id?'selected':''}>${e(p.name)}</option>`).join('')}</select></label></div><div class="form-grid"><label>Amount<input name="amount" required inputmode="decimal" value="${transfer?(transfer.amount/100).toFixed(2):''}"></label><label>Currency<select name="currency">${options(ledger.currencies,transfer?.currency||currency||g.currency)}</select></label></div><label>Date<input type="date" name="date" required value="${tripClock(snapshot.trip).date}"></label><label>Notes<textarea name="notes" rows="2" maxlength="2000"></textarea></label>`,submit:async form=>{const data={from:form.elements.from.value,to:form.elements.to.value,amount:amount(form.elements.amount.value),currency:form.elements.currency.value,date:form.elements.date.value,notes:form.elements.notes.value.trim()};if(betaWorkspace()&&!canRecordSharePennyTransfer(g.person_id,data))throw new Error('You can record only a payment involving you.');await api.call('record_settlement',{trip_id:snapshot.trip.id,operation_id:op,data});await reload();}});
  }
  async function expenseSharing(snapshot){
    const trip_id=snapshot.trip.id;
    const {enabled}=await api.call('expense_view_settings',{trip_id});
    await present({
      title:'Share expense view',
      description:'Choose whether signed-in trip members can view this SharePenny group’s expenses in Elsewhere.',
      body:`<label class="check-field"><input type="checkbox" name="share_expenses" ${enabled?'checked':''}> Let trip members view expenses and totals</label>
        <p class="field-hint">This shares the titles, dates and amounts of all expenses in this group with current and future trip members. Balances, receipts and payment history require a verified SharePenny account.</p>`,
      label:'Save sharing',
      submit:async form=>{
        const {enabled}=await api.call('expense_view_settings',{trip_id,enabled:form.elements.share_expenses.checked});
        toast(enabled?'Trip members can now view shared expenses.':'Shared expense viewing is off.');
      }
    });
  }
  let reload=async()=>{};
  function mount(root,snapshot){
    activeCleanup();
    if(!root)return;
    const store=getStore(),linked=snapshot.trip.expense_provider==='sharepenny';
    if(owner!==store.user?.id||trip!==snapshot.trip.id){
      ledger=null;historyRows=null;currency=null;tab='overview';owner=store.user?.id;trip=snapshot.trip.id;
      const cached=betaWorkspace()&&ledgers.get(cacheKey(trip));
      if(cached&&cached.until>Date.now()&&cached.group===snapshot.trip.sharepenny_group_id)ledger=cached.value;
    }
    let disposed=false,timer,pendingLoad=null,forceNext=false,sharedView=null,sharedAccessError=null;
    const content=html=>updateLiveContent(root,html);
    const current=()=>!disposed&&root.isConnected&&getStore().user?.id===owner;
    async function loadSharedExpenses(accessError,force=false){
      const data=await api.call('shared_expenses',{
        trip_id:snapshot.trip.id,...(!force&&sharedView?{revision:sharedView.revision}:{})
      });
      if(!current()||forceNext||data.unchanged)return;
      sharedView=data;
      sharedAccessError=accessError;
      const join=accessError.kind==='membership';
      const expenses=[...data.expenses].sort((a,b)=>String(b.date).localeCompare(String(a.date)));
      content(`<section class="sp-trip-expense-view" aria-labelledby="sp-trip-expense-heading">
        <header class="sp-trip-expense-heading">
          <div><h2 id="sp-trip-expense-heading">Shared expenses</h2><p>View only</p></div>
          ${spButton(join?'Join SharePenny to add expenses':'Connect SharePenny to add expenses',join?'join-shared':'connect')}
        </header>
        <section class="expense-total sp-trip-expense-totals" aria-label="Trip totals">
          ${Object.entries(data.totals).map(([code,total])=>`<div><div class="eyebrow">Trip total · ${e(code)}</div><strong>${e(money(total,code))}</strong></div>`).join('')}
        </section>
        <section class="panel sp-trip-expense-list" aria-label="Expense list">
          ${expenses.map(x=>`<article class="expense-row"><div><strong>${e(x.description)}</strong><p>${e(x.date)}</p></div><strong>${e(money(x.amount,x.currency))}</strong></article>`).join('')||'<p>Expenses will appear here as they are added.</p>'}
        </section>
      </section>`);
    }
    async function failure(error){
      let status;try{status=await api.call('membership',{trip_id:snapshot.trip.id});}catch{}
      if(!current())return;
      const deleted=['group_deleted','group_missing'].includes(status?.state)||['group_deleted','group_missing'].includes(error.kind);
      const matching=status?.state==='matching'||error.kind==='membership'||error.kind==='matching';
      const reconnect=!status?.connected||['auth','connection'].includes(error.kind);
      if(['auth','connection','membership','permission','matching','group_deleted','group_missing'].includes(error.kind)||[401,403].includes(error.status)){
        forgetTripCache(snapshot.trip.id);
        for(const node of globalThis.document?.querySelectorAll?.('[data-sharepenny-total],[data-sharepenny-expense-count],[data-sharepenny-expense-option]')||[])if(summaryTripId(node)===snapshot.trip.id)clearSummaryNode(node);
      }
      root.innerHTML=`<section class="sp-access panel"><h3>${deleted?'Expense group unavailable':matching?'Review SharePenny people':'SharePenny expenses'}</h3><p role="status">${e(status?.message||error.message||'SharePenny is temporarily unavailable.')}</p>${matching?'<p>You are still part of this trip. SharePenny membership is separate, and your earlier expense history is kept.</p>':''}<div class="row wrap">${deleted?(status?.can_recover?spButton('Disconnect deleted group','recover'):'<span class="settings-help">A trip admin can recover this expense connection.</span>'):`${reconnect?spButton(status?.connected?'Reconnect SharePenny':'Connect SharePenny','connect'):''}${status?.can_match?spButton('Match people','match'):''}${status?.state==='ready'?spButton('Join SharePenny group','join'):''}`}${spButton('Try again','reload')}<a class="btn ghost sm" href="https://sharepenny.web.app" target="_blank" rel="noopener">Open SharePenny ↗</a></div></section>`;
    }
    const pname=id=>ledger?.group.members.find(p=>p.id===id)?.name||'Traveller';
    function paint(){
      if(!current()||!ledger)return;
      const g=ledger.group,c=currency||g.currency;currency=c;
      const expenses=ledger.expenses.filter(x=>!x.deleted&&x.currency===c),payments=ledger.settlements.filter(x=>!x.deleted&&x.currency===c),net=ledger.balances[c]||{},transfers=ledger.transfers.filter(t=>t.currency===c);
      const heading=`<div class="content-toolbar"><div><h2>Trip expenses</h2><p><span class="sp-badge">SharePenny</span> ${e(g.name)} · <span data-sp-sync-note role="status">Updates automatically while online</span></p></div><div class="row wrap">${spButton(`${icon('plus')} Add expense`,'expense','','')}<a class="btn ghost sm" href="https://sharepenny.web.app/groups/${encodeURIComponent(g.id)}" target="_blank" rel="noopener">Open SharePenny ↗</a></div></div><div class="sp-ledger-toolbar"><div class="finance-tabs" role="tablist" aria-label="SharePenny expense views">${[['overview','Expenses'],['charts','Charts'],['history','History']].map(([id,label])=>`<button type="button" role="tab" aria-selected="${tab===id}" data-sp-action="tab" data-tab="${id}">${label}</button>`).join('')}</div>${document.documentElement.hasAttribute('data-journey-beta')?spButton(`${icon('settings')} Settings`,'settings','','secondary'):`<label class="sp-currency">Currency<select data-sp-currency>${options(ledger.currencies,c)}</select></label>`}</div>`;
      const controls=`<div class="sp-source-note"><span>Connected to SharePenny.</span><div>${!document.documentElement.hasAttribute('data-journey-beta')&&g.admin?spButton('Match people','match','','ghost'):''}${spButton('Refresh','reload','','ghost')}</div></div>`;
      if(tab==='history'){
        content(heading+`<section class="panel sp-history">${historyRows?historyRows.map(h=>`<article><strong>${e((h.after?.description||h.before?.description)||(h.collection==='settlements'?'Settlement':g.name))}</strong><p>${e(h.after?.deleted?'Removed or reversed':h.action?.startsWith('create')?'Added':h.action==='join-group'?'Joined the group':'Updated')} · ${e(new Date(h.at).toLocaleString('en-IN'))}</p>${h.before?.amount!==h.after?.amount&&h.after?.amount?`<small>${h.before?.amount?money(h.before.amount,h.before.currency)+' → ':''}${money(h.after.amount,h.after.currency)}</small>`:''}</article>`).join('')||'<p>No recorded changes yet.</p>':loading}</section>`+controls);return;
      }
      const total=`<div class="expense-total"><span class="expense-total-mark">${icon('receipt')}</span><div><div class="eyebrow">Trip total · ${e(c)}</div><strong>${liveMoney('total:'+c,ledger.totals[c]||0,c)}</strong></div><small>${expenses.length} expenses</small></div>`;
      if(tab==='charts'){
        const sums={};for(const x of expenses){if(x.imported?.recordType==='payment')continue;sums[x.category]=(sums[x.category]||0)+(x.imported?.recordType==='refund'?-x.amount:x.amount);}
        const max=Math.max(1,...Object.values(sums));
        content(heading+total+`<section class="panel sp-chart"><h3>Spending by category</h3>${Object.entries(sums).sort((a,b)=>b[1]-a[1]).map(([name,n])=>`<div><div class="row between"><span>${e(name)}</span><strong>${liveMoney('category:'+name+':'+c,n,c)}</strong></div><meter min="0" max="${max}" value="${Math.max(0,n)}">${money(n,c)}</meter></div>`).join('')||'<p>Add an expense to see your spending.</p>'}</section>`+controls);return;
      }
      content(heading+`<div class="expense-layout"><div>${total}<section class="panel">${expenses.map(x=>`<article class="expense-row" data-live-key="expense:${e(x.id)}"><span class="expense-symbol">${icon('receipt')}</span><div class="grow"><strong>${e(x.description)}</strong><p>${e(pname(x.payer))} paid · ${e(x.date)} · ${e(x.category)}</p>${x.notes?`<p class="sp-note">${e(x.notes)}</p>`:''}</div><strong>${liveMoney('record:'+x.id+':'+c,x.amount,c)}</strong>${x.can_edit?spButton(icon('edit'),'expense',`data-id="${e(x.id)}" aria-label="Edit ${e(x.description)}"`,'ghost'):''}</article>`).join('')||'<p>No expenses in this currency yet.</p>'}</section>${payments.length?`<section class="panel sp-payments"><h3>Settlements recorded</h3>${payments.map(x=>`<article class="expense-row" data-live-key="payment:${e(x.id)}"><div class="grow"><strong>${e(pname(x.from))} → ${e(pname(x.to))}</strong><p>${e(x.date)}${x.notes?' · '+e(x.notes):''}</p></div><strong>${liveMoney('record:'+x.id+':'+c,x.amount,c)}</strong>${ledger.can_delete?spButton('Reverse','reverse',`data-id="${e(x.id)}"`,'ghost'):''}</article>`).join('')}</section>`:''}${ledger.can_delete?`<details class="sp-removed"><summary>Removed expenses and reversed settlements</summary>${[...ledger.expenses.filter(x=>x.deleted&&x.currency===c),...ledger.settlements.filter(x=>x.deleted&&x.currency===c).map(x=>({...x,isPayment:true}))].map(x=>`<div class="expense-row"><span class="grow">${e(x.description||'Settlement')} · ${money(x.amount,c)}</span>${spButton('Restore','restore',`data-id="${e(x.id)}" data-type="${x.isPayment?'settlements':'expenses'}"`,'ghost')}</div>`).join('')||'<p>Nothing removed.</p>'}</details>`:''}</div><aside class="stack"><section class="panel"><h3>Where everyone stands</h3>${g.members.map(p=>`<div class="balance-row" data-live-key="balance:${e(p.id)}"><div class="grow">${e(p.name)}${p.left_trip?'<small>Left the trip · expense history kept</small>':!p.joined?'<small>Not connected yet · shares are included</small>':''}</div><b class="${net[p.id]>0?'positive':net[p.id]<0?'negative':'muted'}">${liveMoney('balance:'+p.id+':'+c,net[p.id]||0,c,{absolute:true})}<small>${net[p.id]>0?'gets back':net[p.id]<0?'owes':'all settled'}</small></b></div>`).join('')}${spButton('Record a settlement','settle')}</section><section class="panel"><h3>${g.simplify_debts!==false?'Settle up':'Direct debts'}</h3><p class="settings-help">Record a transfer after paying.</p>${transfers.map((t,i)=>`<div class="settlement" data-live-key="transfer:${e(t.from)}:${e(t.to)}:${e(c)}"><strong>${e(pname(t.from))} → ${e(pname(t.to))}</strong><p>${liveMoney('transfer:'+t.from+':'+t.to+':'+c,t.amount,c)}</p>${spButton('Record transfer','transfer',`data-index="${i}"`,'ghost')}</div>`).join('')||'<p class="settings-help">All settled in this currency.</p>'}</section></aside></div>`+controls);
    }
    let reviewed=false;
    async function deepReview(){
      if(reviewed||!current()||!ledger)return;reviewed=true;
      const q=new URLSearchParams(location.search),id=q.get('sp_review'),kind=q.get('sp_kind'),version=Number(q.get('sp_version')),deleted=q.get('sp_delete')==='1';
      if(!id)return;
      for(const key of ['sp_review','sp_kind','sp_version','sp_delete'])q.delete(key);
      history.replaceState(history.state,'',location.pathname+(q.size?'?'+q:''));
      if(!ledger.can_delete||!['expenses','settlements'].includes(kind))return toast('Only a trip and SharePenny admin can review this removal.',true);
      const row=ledger[kind].find(x=>x.id===id);if(!row||row.version!==version)return toast('This record changed. Review it in Expenses before continuing.',true);
      await present({title:deleted?(kind==='expenses'?'Remove expense?':'Reverse settlement?'):'Restore record?',description:row.description||'Recorded settlement',body:`<p>${e(money(row.amount,row.currency))} · ${e(row.date)}. The change history stays in SharePenny. No money is sent.</p>`,label:deleted?'Confirm removal':'Restore record',submit:async()=>{await api.call(kind==='expenses'?'delete_expense':'reverse_settlement',{trip_id:snapshot.trip.id,record_id:id,expected_version:version,deleted,operation_id:crypto.randomUUID()});await reload();}});
    }
    async function load(force=false){
      if(!current()||!linked)return;
      forceNext ||= force;
      if(pendingLoad)return pendingLoad;
      pendingLoad=(async()=>{
        do{
          const full=forceNext;forceNext=false;
          const readingShared=Boolean(sharedView&&!full);
          try{
            if(readingShared){await loadSharedExpenses(sharedAccessError);continue;}
            let data;
            try{data=await api.call('ledger',{trip_id:snapshot.trip.id,...(!full&&ledger?{revision:ledger.revision}:{})});}
            catch(error){if(error.kind!=='conflict'||!current())throw error;data=await api.call('ledger',{trip_id:snapshot.trip.id});}
            if(!current())return;
            // A save completed during this read. Fetch the committed revision next.
            if(forceNext)continue;
            if(!data.unchanged){sharedView=null;sharedAccessError=null;ledger=data;historyRows=null;rememberLedger(ledger);paint();fillTotals();await deepReview();}
            else if(ledger&&!root.querySelector('.sp-ledger-toolbar'))paint();
            const status=root.querySelector('[data-sp-sync-note]');if(status)status.textContent='Updates automatically while online';
            if(tab==='history'&&!historyRows){const result=await api.call('history',{trip_id:snapshot.trip.id});if(current()){historyRows=result.events;paint();}}
          }catch(error){
            if(!current())return;
            if(forceNext)continue;
            if(!readingShared&&(['connection','membership','permission','matching','auth'].includes(error.kind)||[401,403].includes(error.status))){
              if(ledger){ledger=null;historyRows=null;forgetTripCache(snapshot.trip.id);}
              try{await loadSharedExpenses(error,full);continue;}
              catch{if(!current())return;if(forceNext)continue;}
            }
            if(sharedView){sharedView=null;sharedAccessError=null;root.innerHTML=loading;}
            if(ledger&&!['auth','connection','membership','permission','matching','group_deleted','group_missing'].includes(error.kind)&&![401,403].includes(error.status)){
              const status=root.querySelector('[data-sp-sync-note]');if(status)status.textContent='Could not refresh. Showing the last loaded expenses. Use Refresh to retry.';
            }else{ledger=null;await failure(error);}
          }
        }while(forceNext&&current());
      })().finally(()=>{pendingLoad=null;});
      return pendingLoad;
    }
    reload=async()=>{await load(true);};
    async function joinSharedExpenses(requireReady){
      const status=await api.call('sync_people',{trip_id:snapshot.trip.id});
      if(status.state==='ready')await api.call('join_group',{trip_id:snapshot.trip.id,operation_id:crypto.randomUUID()});
      else if(requireReady&&!status.joined)throw new Error(status.message||'Ask a SharePenny group admin to review your match in Expenses.');
    }
    root.onclick=event=>{
      const button=event.target.closest('[data-sp-action]');if(!button||!root.contains(button))return;
      const action=button.dataset.spAction;
      if(action==='dismiss'&&!linked){dismissSharePennySetup(snapshot.trip,store.user);root.classList.add('sp-provider--compact');root.querySelector('.sp-provider-more button')?.focus();return;}
      if(action==='connect'){void busy(button,async()=>{requireAccount();await api.connect();if(linked){await joinSharedExpenses(Boolean(sharedView));window.dispatchEvent(new Event('sharepenny-membership-changed'));await reload();}else toast('SharePenny connected. Create or link a group.');});return;}
      void busy(button,async()=>{
        if(['link','create'].includes(action))return chooseGroup(snapshot,action==='create');
        if(action==='match')return reviewMatching(snapshot,snapshot.trip.sharepenny_group_id);
        if(action==='recover')return recoverGroup(snapshot);
        if(action==='join-shared'){
          await joinSharedExpenses(true);
          return reload();
        }
        if(action==='join'){await api.call('join_group',{trip_id:snapshot.trip.id,operation_id:crypto.randomUUID()});return reload();}
        if(action==='reload')return reload();
        if(!ledger)return;
        if(action==='tab'){tab=button.dataset.tab;if(tab==='history'){historyRows=null;paint();const result=await api.call('history',{trip_id:snapshot.trip.id});historyRows=result.events;}paint();return;}
        if(action==='settings')return expenseSettings(snapshot,paint);
        if(action==='expense')return expense(snapshot,button.dataset.id?ledger.expenses.find(x=>x.id===button.dataset.id):null);
        if(action==='settle')return settlement(snapshot);
        if(action==='transfer')return settlement(snapshot,ledger.transfers.filter(t=>t.currency===currency)[Number(button.dataset.index)]);
        if(action==='reverse'||action==='restore'){
          const type=action==='reverse'?'settlements':button.dataset.type,old=ledger[type].find(x=>x.id===button.dataset.id);
          if(!await confirmRemoval(action==='reverse'?'Reverse this settlement?':'Restore this record?',action==='reverse'?'The payment itself is not undone; the history is kept.':'Restore this record to SharePenny balances?',action==='reverse'?'Reverse settlement':'Restore record'))return;
          await api.call(type==='expenses'?'delete_expense':'reverse_settlement',{trip_id:snapshot.trip.id,record_id:old.id,expected_version:old.version,operation_id:crypto.randomUUID(),deleted:action==='reverse'});await reload();
        }
      });
    };
    root.onchange=event=>{if(event.target.matches('[data-sp-currency]')){currency=event.target.value;paint();}};
    if(linked){if(ledger)paint();else root.innerHTML=loading;void load();timer=setInterval(()=>{if(current()&&!document.hidden&&navigator.onLine&&!document.querySelector('dialog[open]'))void load();},15000);}
    else if(!isTripAdmin(snapshot,store.user))root.innerHTML='<p class="sp-source-note">A trip admin can create or link a SharePenny group. Elsewhere expenses remain available below.</p>';
    const query=new URLSearchParams(location.search);
    if(query.get('sp_recover')==='1'&&linked){query.delete('sp_recover');history.replaceState(history.state,'',location.pathname+(query.size?'?'+query:''));void recoverGroup(snapshot).catch(error=>toast(error.message,true));}
    const requestedGroup=query.get('sp_group');
    if(requestedGroup&&(!linked&&isTripAdmin(snapshot,store.user)||linked&&requestedGroup===snapshot.trip.sharepenny_group_id)&&/^[A-Za-z0-9_-]{1,128}$/.test(requestedGroup)){
      const q=new URLSearchParams(location.search);q.delete('sp_group');history.replaceState(history.state,'',location.pathname+(q.size?'?'+q:''));
      void reviewMatching(snapshot,requestedGroup).catch(error=>toast(error.message,true));
    }
    const onFocus=()=>{if(linked&&current()&&navigator.onLine)void load();};window.addEventListener('focus',onFocus);
    const onJoined=()=>{if(linked&&current())void load(true);};window.addEventListener('sharepenny-membership-changed',onJoined);
    activeCleanup=()=>{disposed=true;clearInterval(timer);window.removeEventListener('focus',onFocus);window.removeEventListener('sharepenny-membership-changed',onJoined);root.onclick=null;root.onchange=null;};
    return activeCleanup;
  }
  function fillTotals(scope=document){
    const account=getStore().user?.id,generation=summaryGeneration;if(!account)return;
    const selector='[data-sharepenny-total],[data-sharepenny-expense-count],[data-sharepenny-expense-option]';
    const nodes=[...scope.querySelectorAll(selector)];
    const tripId=summaryTripId;
    const draw=(rows,value)=>{
      if(getStore().user?.id!==account||generation!==summaryGeneration)return;
      for(const node of rows.filter(node=>node.isConnected)){
        if(node.hasAttribute('data-sharepenny-total')){
          const homeTotal=node.hasAttribute('data-home-sharepenny-total'),fade=homeTotal&&!node.textContent.trim();
          if(betaWorkspace())updateLiveContent(node,Object.entries(value.totals).map(([c,n])=>liveMoney('trip-summary:'+tripId(node)+':'+c,n,c)).join(' · '),{animate:!homeTotal});
          else node.textContent=Object.entries(value.totals).map(([c,n])=>money(n,c)).join(' · ');
          node.title='SharePenny total';
          if(fade&&node.textContent&&!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches){
            node.animate?.([{opacity:0},{opacity:1}],{duration:400,easing:'cubic-bezier(.4,0,.2,1)'});
          }
        }
        else if(Number.isSafeInteger(value.expense_count)&&value.expense_count>=0){
          node.textContent=node.hasAttribute('data-sharepenny-expense-option')?`Expenses (${value.expense_count})`:String(value.expense_count);
          node.setAttribute('aria-label',`${value.expense_count} ${value.expense_count===1?'expense':'expenses'}`);node.removeAttribute('title');
        }
      }
    };
    for(const id of new Set(nodes.map(tripId))){
      const key=account+':'+id,rows=nodes.filter(node=>tripId(node)===id),cached=summaries.get(key),epoch=summaryEpochs.get(key)||0;
      // Cached totals start presenting immediately while older data refreshes.
      if(cached?.value)draw(rows,cached.value);
      if(!navigator.onLine||cached&&cached.until>Date.now()){
        if(!cached?.value)for(const node of rows)clearSummaryNode(node);
        continue;
      }
      let pending=pendingSummaries.get(key);
      if(!pending){
        pending=api.call('summary',{trip_id:id}).then(value=>{
          if(generation!==summaryGeneration||epoch!==(summaryEpochs.get(key)||0))return null;
          const latest=summaries.get(key);
          if(latest!==cached)return latest?.value||value;
          summaries.set(key,{value,until:Date.now()+summaryLifetime()});return value;
        });
        pendingSummaries.set(key,pending);
        pending.finally(()=>{if(pendingSummaries.get(key)===pending)pendingSummaries.delete(key);}).catch(()=>{});
      }
      pending.then(value=>{if(value&&epoch===(summaryEpochs.get(key)||0))draw(rows,value);}).catch(error=>{
        if(getStore().user?.id!==account||generation!==summaryGeneration||epoch!==(summaryEpochs.get(key)||0))return;
        const revoked=['auth','connection','membership','permission','matching','group_deleted','group_missing'].includes(error.kind)||[401,403].includes(error.status);
        if(!revoked&&summaries.get(key)?.value)return;
        forgetTripCache(id);
        summaries.set(key,{value:null,until:Date.now()+15000});
        // Home may have redrawn while waiting for the same request.
        for(const node of scope.querySelectorAll(selector)){
          if(node.isConnected&&tripId(node)===id)clearSummaryNode(node);
        }
      });
    }
  }
  return {mount,fillTotals,reviewPeople:reviewMatching,clear(){summaryGeneration++;activeCleanup();ledger=null;historyRows=null;owner=null;trip=null;summaries.clear();pendingSummaries.clear();summaryEpochs.clear();ledgers.clear();}};
}
