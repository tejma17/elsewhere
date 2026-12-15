import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {transform} from 'esbuild';
import {nativeExpenseSummary,sharePennyExpenseSummary,presentPocketExpenseDetails} from '../beta/pocket-expense-details.js';
import {handleBetaAction} from '../beta/actions.js';
import {betaSharePennyPresentation} from '../beta/build-finance.mjs';
import {mountPocketFinanceInteractions} from '../beta/pocket-finance.js';

const snapshot=()=>({trip:{id:'trip',currency:'INR'},participants:[{user_id:'me',display_name:'Alex',active:true},{user_id:'friend',display_name:'<Jamie>',active:true}],expenses:[{id:'one',title:'Dinner <together>',date:'2026-12-01',category:'food',payer_id:'friend',base_minor:10001,original_minor:10001,currency:'INR',splits:[{user_id:'me',amount_minor:5001},{user_id:'friend',amount_minor:5000}],notes:'A note\nWith another line.'}]});
const spLedger=()=>({group:{id:'sp',person_id:'me',members:[{id:'me',name:'Alex'},{id:'friend',name:'<Jamie>'}]},expenses:[{id:'sp-one',description:'Hotel <stay>',date:'2026-12-01',category:'Hotel & stay',payer:'friend',participants:['me','friend'],amount:10001,currency:'INR',shares:{me:1,friend:10000},notes:'Reservation note',can_edit:true}]});

test('native details use a semantic receipt and retain stored shares, full notes and escaped names',()=>{
 const s=snapshot(),before=JSON.stringify(s),summary=nativeExpenseSummary(s,s.expenses[0],'me');
 assert.equal(summary.title,'Expense details');assert.match(summary.body,/<h3>Dinner &lt;together&gt;<\/h3>/);
 assert.match(summary.body,/₹100\.01/);assert.match(summary.body,/₹50\.01/);assert.match(summary.body,/₹50\.00/);
 assert.match(summary.body,/Tue, Dec 1, 2026/);assert.match(summary.body,/Paid by<\/dt><dd>&lt;Jamie&gt;/);
 assert.match(summary.body,/A note\nWith another line\./);assert.match(summary.body,/data-relation="owed"/);
 assert.doesNotMatch(summary.body,/<input|<select|<textarea|readonly|disabled/);assert.equal(JSON.stringify(s),before);
 assert.equal(nativeExpenseSummary(s,{...s.expenses[0],deleted:true},'me'),null);
});

test('native converted totals use the existing trip formatter and disclose the frozen original amount',()=>{
 const s=snapshot();s.trip={currency:'USD',display_currency:'INR',inr_rate:'80'};
 const record={...s.expenses[0],base_minor:100,currency:'USD',original_minor:100,splits:[{user_id:'me',amount_minor:100}]};
 const summary=nativeExpenseSummary(s,record,'me');
 assert.match(summary.body,/₹80\.00/);assert.match(summary.body,/Originally recorded<\/dt><dd>\$1\.00/);
});

test('SharePenny details consume authoritative shares rather than equal-split guesses or changed currency',()=>{
 const ledger=spLedger(),record=ledger.expenses[0],before=JSON.stringify(ledger);
 const summary=sharePennyExpenseSummary(ledger,record);
 assert.match(summary.body,/₹100\.01/);assert.match(summary.body,/>You<\/span><strong>₹0\.01/);assert.match(summary.body,/&lt;Jamie&gt;<\/span><strong>₹100\.00/);
 assert.doesNotMatch(summary.body,/₹50\.0|<input|<select|<textarea/);assert.equal(JSON.stringify(ledger),before);
 const usd=sharePennyExpenseSummary(ledger,{...record,currency:'USD'});assert.match(usd.body,/\$100\.01/);
});

test('unresolved imports disclose missing exact shares; refunds keep their recorded direction and labels',()=>{
 const ledger=spLedger(),record={...ledger.expenses[0],shares:{},imported:{recordType:'refund'},participants:['me','friend']};
 const summary=sharePennyExpenseSummary(ledger,record);
 assert.match(summary.body,/>Refund<\/p>/);assert.match(summary.body,/People in this record/);assert.match(summary.body,/Individual shares were not available/);
 assert.match(summary.body,/amounts and people remain as recorded/);assert.doesNotMatch(summary.body,/₹50\.0|<li>[^]*?<strong>/);
 assert.equal(sharePennyExpenseSummary(ledger,{...record,deleted:true}),null);
});

function mountedForm(){
 const callbacks=new Map(),classes=[];let footerRemoved=false;
 return {callbacks,classes,get footerRemoved(){return footerRemoved;},form:{closest:()=>({classList:{add:name=>classes.push(name)}}),querySelector:selector=>selector==='#pocket-edit-expense'?{addEventListener:(event,run)=>callbacks.set(event,run)}:{remove:()=>{footerRemoved=true;}}}};
}
test('summary Edit keeps the original dialog lifecycle and explicit source callback; read-only records have no edit action',async()=>{
 const mounted=mountedForm();let edits=0,dialog;
 await presentPocketExpenseDetails({present:options=>{dialog=options;},summary:{title:'Expense details',body:'receipt'},edit:()=>edits++});
 assert.equal(dialog.submit,undefined);assert.match(dialog.actions,/Edit expense/);dialog.onMount(mounted.form);
 assert.deepEqual(mounted.classes,['pocket-expense-detail-modal']);assert.equal(mounted.footerRemoved,true);mounted.callbacks.get('click')();assert.equal(edits,1);
 const readOnly=mountedForm();await presentPocketExpenseDetails({present:options=>{dialog=options;},summary:{title:'Expense details',body:'receipt'}});
 dialog.onMount(readOnly.form);assert.equal(dialog.actions,'');assert.equal(readOnly.footerRemoved,false);assert.equal(readOnly.callbacks.size,0);
});

test('native summary action opens the current source expense only on Edit and offers none to a non-member',async()=>{
 const s=snapshot();let dialog,edited;
 const dialogs={present:options=>{dialog=options;},expense:record=>{edited=record;}};
 assert.equal(await handleBetaAction({action:'pocket-expense-details',id:'one',snapshot:s,store:{user:{id:'me'}},dialogs}),true);
 assert.equal(edited,undefined);assert.doesNotMatch(dialog.body,/<input|<select/);
 const mounted=mountedForm();dialog.onMount(mounted.form);s.expenses[0]={...s.expenses[0],version:2};mounted.callbacks.get('click')();assert.equal(edited,s.expenses[0]);
 await handleBetaAction({action:'pocket-expense-details',id:'one',snapshot:s,store:{user:{id:'outsider'}},dialogs});assert.equal(dialog.actions,'');
});

test('SharePenny summary adapter preserves the original editor and rechecks its source-owned edit permission',async()=>{
 const source=await readFile(new URL('../public/js/sharepenny-view.js',import.meta.url),'utf8');
 const adapted=betaSharePennyPresentation(source,'/beta/finance.js');
 const branch=adapted.split('\n').find(line=>line.includes("if(action==='expense-details')"));assert.ok(branch);
 assert.ok(adapted.includes("if(action==='expense')return expense(snapshot,button.dataset.id?ledger.expenses.find(x=>x.id===button.dataset.id):null);"));
 const ledger=spLedger();let edited,dialog;
 const action=Function('ledger','presentPocketExpenseDetails','sharePennyExpenseSummary','present','expense','snapshot','button',`const action='expense-details';${branch}`);
 await action(ledger,presentPocketExpenseDetails,sharePennyExpenseSummary,options=>{dialog=options;},(s,record)=>{edited=record;},{trip:{id:'trip'}},{dataset:{id:'sp-one'}});
 assert.equal(edited,undefined);const mounted=mountedForm();dialog.onMount(mounted.form);
 ledger.expenses[0]={...ledger.expenses[0],version:3};mounted.callbacks.get('click')();assert.equal(edited,ledger.expenses[0]);
 ledger.expenses[0].can_edit=false;edited=undefined;mounted.callbacks.get('click')();assert.equal(edited,undefined);
 await action(ledger,presentPocketExpenseDetails,sharePennyExpenseSummary,options=>{dialog=options;},()=>{throw Error('must not edit');},{trip:{id:'trip'}},{dataset:{id:'sp-one'}});assert.equal(dialog.actions,'');
 const compiled=await transform(adapted,{loader:'js'});assert.equal(compiled.warnings.length,0);
});

test('ledger pointer and keyboard activation open details while explicit Edit and other controls keep their own actions',()=>{
 const listeners=new Map();let details=0,prevented=0;
 const detail={click:()=>details++},row={querySelector:selector=>selector==='[data-pocket-expense-details]'?detail:null};
 const root={contains:node=>node===row,querySelectorAll:()=>[],addEventListener:(event,run)=>{if(!listeners.has(event))listeners.set(event,[]);listeners.get(event).push(run);}};
 mountPocketFinanceInteractions(root);
 const target={closest:selector=>selector==='[data-pocket-expense-trigger]'?row:null};
 const trigger=(type,target,extra={})=>{for(const run of listeners.get(type))run({type,target,preventDefault:()=>prevented++,...extra});};
 trigger('click',target);assert.equal(details,1);assert.equal(prevented,1);
 row.closest=selector=>selector==='[data-pocket-expense-trigger]'?row:null;
 trigger('keydown',row,{key:'Enter'});assert.equal(details,2);
 trigger('keydown',row,{key:'ArrowDown'});assert.equal(details,2);
 const edit={closest:selector=>selector==='[data-pocket-expense-trigger]'?row:selector.startsWith('button,a,')?edit:null};
 trigger('click',edit);assert.equal(details,2,'explicit Edit must still invoke only its original handler');
 mountPocketFinanceInteractions(root);assert.equal(listeners.get('click').length,2,'mount must not duplicate either interaction listener');
});

test('receipt and edit dialog amounts are left aligned and financial button colors use trip tokens',async()=>{
 const css=await readFile(new URL('../beta/pocket-finance.css',import.meta.url),'utf8');
 assert.match(css,/input\[name=amount\]\{[^}]*text-align:left/);assert.match(css,/\.pocket-expense-receipt-total\{[^}]*text-align:left/);
 assert.match(css,/#remove-expense,#sp-remove-expense[^}]*color:var\(--p-danger\)/);
 assert.match(css,/\.pocket-expense-detail-actions>\.btn\{[^}]*background:var\(--p-accent\);color:var\(--p-on-accent\)/);
 const compiled=await transform(css,{loader:'css'});assert.equal(compiled.warnings.length,0);
});
