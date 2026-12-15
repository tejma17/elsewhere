// Read-only receipts over the existing native/SharePenny records. Editing still
// opens the provider's original editor and uses its version/permission checks.
import {escapeHtml as e,dateLabel,validDate,tripMoney,tripCurrency,money} from '../public/js/domain.js';
import {expenseCategory} from '../public/js/spending-stories.js';
import {expenseCategoryGlyph,expenseRelation} from './finance.js';
import {icon} from '../public/js/icons.js';

const recordedDate=value=>validDate(value)?dateLabel(value,{weekday:'short',day:'numeric',month:'short',year:'numeric'}):'Undated';
const spMoney=(minor,currency)=>new Intl.NumberFormat('en-IN',{style:'currency',currency}).format(minor/100);
const summaryRow=(label,value)=>`<div><dt>${e(label)}</dt><dd>${e(value)}</dd></div>`;
function receipt({title,total,date,category,payer,shares,notes,tone='neutral',kind='Expense',source='',original='',unallocated=false}){
 const people=shares.map(part=>`<li><span>${e(part.name)}</span>${part.amount!=null?`<strong>${e(part.amount)}</strong>`:''}</li>`).join('');
 return {title:'Expense details',body:`<article class="pocket-expense-receipt" data-relation="${e(tone)}"><header><span class="pocket-expense-receipt-symbol" aria-hidden="true">${expenseCategoryGlyph(category)}</span><div><p>${e(kind)}</p><h3>${e(title)}</h3></div></header><p class="pocket-expense-receipt-total">${e(total)}</p><dl class="pocket-expense-receipt-facts">${summaryRow('Date',recordedDate(date))}${summaryRow('Category',category)}${summaryRow('Paid by',payer)}${original?summaryRow('Originally recorded',original):''}</dl>${people?`<section class="pocket-expense-receipt-shares"><h4>${unallocated?'People in this record':'Shared with'}</h4><ul>${people}</ul>${unallocated?'<p>Individual shares were not available in the imported record.</p>':''}</section>`:''}${notes?`<section class="pocket-expense-receipt-notes"><h4>Notes</h4><p>${e(notes)}</p></section>`:''}${source?`<p class="pocket-expense-receipt-source">${e(source)}</p>`:''}</article>`};
}
export function nativeExpenseSummary(snapshot,record,viewer){
 if(!record||record.deleted)return null;
 const person=id=>snapshot.participants.find(person=>person.user_id===id)?.display_name||'Past participant';
 const currency=tripCurrency(snapshot.trip);
 return receipt({title:record.title,total:tripMoney(record.base_minor,snapshot.trip),date:record.date,category:expenseCategory(record.category)[1],payer:record.payer_id===viewer?'You':person(record.payer_id),shares:(record.splits||[]).map(part=>({name:part.user_id===viewer?'You':person(part.user_id),amount:tripMoney(part.amount_minor,snapshot.trip)})),notes:record.notes,tone:expenseRelation(record,viewer,'native'),original:record.currency&&record.currency!==currency?money(record.original_minor,record.currency):''});
}
export function sharePennyExpenseSummary(ledger,record){
 if(!record||record.deleted)return null;
 const person=id=>id===ledger.group.person_id?'You':ledger.group.members.find(person=>person.id===id)?.name||'Past participant';
 // The server already supplies exact shares using SharePenny's allocation and
 // import rules. Never infer equal shares from the participant count here.
 const exact=record.shares&&Object.keys(record.shares).length>0;
 const ids=exact?Object.keys(record.shares):record.participants||[];
 const refund=record.imported?.recordType==='refund',payment=record.imported?.recordType==='payment';
 return receipt({title:record.description,total:spMoney(record.amount,record.currency),date:record.date,category:record.category||'Other',payer:person(record.payer),shares:ids.map(id=>({name:person(id),amount:exact?spMoney(record.shares[id],record.currency):null})),notes:record.notes,tone:expenseRelation(record,ledger.group.person_id),kind:refund?'Refund':payment?'Recorded transfer':'Expense',source:record.imported?'Imported · amounts and people remain as recorded.':'SharePenny',unallocated:!exact&&Boolean(record.imported)});
}
export function presentPocketExpenseDetails({present,summary,edit}){
 if(!summary)return;
 return present({...summary,actions:edit?`<div class="pocket-expense-detail-actions"><button type="button" class="btn" id="pocket-edit-expense">${icon('edit')} Edit expense</button></div>`:'',onMount:form=>{
  form.closest?.('dialog')?.classList.add('pocket-expense-detail-modal');
  if(!edit)return;
  form.querySelector('.modal-actions>[data-action="close-modal"]')?.remove();
  form.querySelector('#pocket-edit-expense')?.addEventListener('click',edit);
 }});
}
