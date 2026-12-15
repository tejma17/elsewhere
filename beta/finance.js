// Read-only presentation of the SharePenny ledger. All source records stay in SharePenny.
import {escapeHtml as e,dateLabel,datesBetween,validDate,balances,simplifyBalances,tripMoney,tripCurrency} from '../public/js/domain.js';
import {directDebts} from './native-expenses.js';
import {expenseCategory,spendingSummary} from '../public/js/spending-stories.js';
import {icon as appIcon} from '../public/js/icons.js';
import {icon as pocketIcon} from './icons.js';
import {liveMoney} from '../public/js/live-money.js';
const icon=name=>pocketIcon(({dots:'more',chevron:'chevron-down'})[name]||name).replace('<svg ','<svg class="icon" ');

const cash=(n,c)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:c}).format(n/100);
const expenseIcons={health:'M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z',sports:'M5 3v18M19 3v18M2 7h6m8 0h6M2 17h6m8 0h6M8 12h8',work:'M3 7h18v14H3ZM8 7V3h8v4M3 12h18m-11 0v3h4v-3',education:'m2 8 10-5 10 5-10 5ZM6 10v7q6 5 12 0v-7m4-2v10',gifts:'M3 9h18v12H3ZM2 5h20v4H2Zm10 0v16M12 5Q3 5 5 1q3-3 7 4Zm0 0q9 0 7-4-3-3-7 4Z'};
export function expenseCategoryGlyph(name='Other'){
 const label=String(name).toLowerCase(),key=/health|medical/.test(label)?'health':/\bsports?\b/.test(label)?'sports':/work|suppl/.test(label)?'work':/education/.test(label)?'education':/gift|donation/.test(label)?'gifts':null;
 if(key)return `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${expenseIcons[key]}"/></svg>`;
 return appIcon(/essential/.test(label)?'file':/food|drink|cafe|coffee/.test(label)?'utensils':/transport|travel/.test(label)?'train':/hotel|stay/.test(label)?'bed':/grocer/.test(label)?'basket':/shopping/.test(label)?'bag':/bill|home/.test(label)?'wallet':/entertain|activit|experience/.test(label)?'ticket':/essential/.test(label)?'file':'receipt');
}
export function expenseRelation(record,viewer,provider='sharepenny'){
 if(!viewer)return 'neutral';
 if((provider==='native'?record.payer_id:record.payer)===viewer)return 'paid';
 if(provider==='native')return (record.splits||[]).some(part=>part.user_id===viewer&&part.amount_minor>0)?'owed':'neutral';
 const index=(record.participants||[]).indexOf(viewer);
 if(index<0)return 'neutral';
 if(record.split?.mode&&record.split.mode!=='equal'&&Array.isArray(record.split.values)&&!(record.split.values[index]>0))return 'neutral';
 return 'owed';
}
function owingRows(people,transfers,currency,render=(key,n)=>liveMoney(key,n,currency)){
 return people.map(person=>{
  const outgoing=transfers.filter(row=>row.from===person.id&&row.amount>0),incoming=transfers.some(row=>row.to===person.id&&row.amount>0),name=id=>people.find(p=>p.id===id)?.name||'Traveller';
  return `<div class="beta-owes-row" data-live-key="owes:${e(person.id)}"><strong>${e(person.name)}</strong><div>${outgoing.length?outgoing.map(row=>`<p><span>Owes ${e(name(row.to))}</span><b>${render('owes:'+row.from+':'+row.to+':'+currency,row.amount)}</b></p>`).join(''):`<span class="muted">${incoming?'No payment due':'Settled'}</span>`}</div></div>`;
 }).join('');
}
export function sharePennyBalances(ledger,currency,transfers){
 const g=ledger.group,people=g.members.map(p=>({id:p.id,name:p.name}));
 return `<aside class="stack"><section class="panel beta-owing-panel"><h3>Where everyone stands</h3>${owingRows(people,transfers,currency)}</section><section class="panel beta-settle-panel"><h3>${g.simplify_debts!==false?'Settle up':'Direct debts'}</h3>${transfers.map((row,i)=>`<div class="settlement" data-live-key="transfer:${e(row.from)}:${e(row.to)}:${e(currency)}"><strong>${e(people.find(p=>p.id===row.from)?.name||'Traveller')} → ${e(people.find(p=>p.id===row.to)?.name||'Traveller')}</strong><p>${liveMoney('transfer:'+row.from+':'+row.to+':'+currency,row.amount,currency)}</p>${[row.from,row.to].includes(g.person_id)?`<button type="button" class="btn ghost sm" data-sp-action="transfer" data-index="${i}">Record transfer</button>`:''}</div>`).join('')||'<p class="settings-help">All settled.</p>'}<a class="beta-sharepenny-link" href="https://sharepenny.web.app/groups/${encodeURIComponent(g.id)}" target="_blank" rel="noopener">SharePenny ${icon('external')}</a></section></aside>`;
}
export function refineNativeExpenses(root,s,user){
 if(s.trip.expense_provider==='sharepenny')return;
 for(const row of root.querySelectorAll('.expense-layout .expense-row')){
  const id=row.querySelector('[data-action="edit-expense"]')?.dataset.id,record=s.expenses.find(item=>item.id===id);if(!record)continue;
  row.dataset.expenseCategory=expenseCategory(record.category)[1];row.dataset.betaRelation=expenseRelation(record,user?.id,'native');
 }
 refineNativeCategoryChart(root,s,user);
 const aside=root.querySelector('.expense-layout>aside');if(!aside)return;
 const transfers=(s.trip.expense_simplify===false?directDebts(s.expenses,s.settlements):simplifyBalances(balances(s.expenses,s.settlements,s.participants))).map(row=>({from:row.from_id,to:row.to_id,amount:row.amount_minor})),people=s.participants.map(p=>({id:p.user_id,name:p.display_name})),standing=aside.querySelector('section');
 if(standing){standing.classList.add('beta-owing-panel');standing.innerHTML=`<h3>Where everyone stands</h3>${owingRows(people,transfers,tripCurrency(s.trip),(_key,n)=>tripMoney(n,s.trip))}`;}
 aside.querySelectorAll('[data-action="settle"]').forEach(button=>{if(![button.dataset.from,button.dataset.to].includes(user?.id))button.remove();});
 const settle=aside.querySelector('section:last-child');if(settle){settle.classList.add('beta-settle-panel');settle.querySelector('h3').textContent=s.trip.expense_simplify===false?'Direct debts':'Settle up';settle.querySelector('.settings-help')?.remove();}
}

const categoryColour=name=>/essential/i.test(name)?'var(--finance-bills)':/food|drink|cafe|coffee/i.test(name)?'var(--finance-food)':/transport|travel/i.test(name)?'var(--finance-transport)':/hotel|stay/i.test(name)?'var(--finance-stays)':/shopping/i.test(name)?'var(--finance-shopping)':/grocer/i.test(name)?'var(--finance-nature)':/activit|experience|entertain/i.test(name)?'var(--finance-activities)':/health/i.test(name)?'var(--finance-health)':/\bsports?\b/i.test(name)?'var(--finance-sports)':/work|suppl/i.test(name)?'var(--finance-work)':/educat/i.test(name)?'var(--finance-education)':/gift|donation/i.test(name)?'var(--finance-gifts)':/bill|home|essential/i.test(name)?'var(--finance-bills)':'var(--finance-other)';
const dayName=date=>validDate(date)?dateLabel(date,{day:'numeric',month:'short'}):'Undated';

export function chartData(ledger,currency,trip){
 const expenses=ledger.expenses.filter(x=>!x.deleted&&x.currency===currency&&x.imported?.recordType!=='payment');
 const categories=new Map(),categoryDetails=new Map(),payers=new Map(),days=new Map();
 if(validDate(trip.start_date)&&validDate(trip.end_date))for(const d of datesBetween(trip.start_date,trip.end_date))days.set(d,0);
 for(const row of expenses){
  const n=row.imported?.recordType==='refund'?-row.amount:row.amount;
  const label=row.category||'Other',detail=categoryDetails.get(label)||{label,spent:0,refunded:0,count:0};
  if(row.imported?.recordType==='refund')detail.refunded+=row.amount;else detail.spent+=row.amount;detail.count++;categoryDetails.set(label,detail);
  categories.set(label,(categories.get(label)||0)+n);
  payers.set(row.payer,(payers.get(row.payer)||0)+n);
  if(validDate(row.date))days.set(row.date,(days.get(row.date)||0)+n);
 }
 let running=0;
 const orderedDays=[...days].sort((a,b)=>a[0].localeCompare(b[0]));
 return {expenses,total:ledger.totals[currency]||0,categories:[...categories].sort((a,b)=>b[1]-a[1]),categoryDetails:[...categoryDetails.values()].sort((a,b)=>b.spent-a.spent||b.refunded-a.refunded||a.label.localeCompare(b.label)),payers:[...payers].sort((a,b)=>b[1]-a[1]),days:orderedDays,running:orderedDays.map(([date,n])=>[date,running+=n]),largest:[...expenses].filter(x=>x.imported?.recordType!=='refund').sort((a,b)=>b.amount-a.amount)[0]};
}

// A ring represents positive spending; refunds remain explicit rather than being
// drawn as a misleading positive wedge or silently discarded from a net total.
export function categoryDonut(rows,currency,{format=n=>cash(n,currency)}={}){
 const ordered=rows.filter(row=>row.spent>0||row.refunded>0).map(row=>({...row,net:row.spent-row.refunded}));
 if(!ordered.length)return '<p class="beta-chart-empty">No spending yet.</p>';
 const spent=ordered.reduce((sum,row)=>sum+row.spent,0),refunded=ordered.reduce((sum,row)=>sum+row.refunded,0),totalLabel=refunded?'Before refunds':'Total spent',exact=format(spent),net=spent-refunded;
 let offset=0;
 const arcs=ordered.filter(row=>row.spent>0).map(row=>{
  const share=row.spent/spent*100,arc=`<circle class="beta-category-arc" cx="100" cy="100" r="78" pathLength="100" stroke-dasharray="${share} ${100-share}" stroke-dashoffset="${-offset}" style="--category-colour:${categoryColour(row.label)}"><title>${e(row.label)}: ${e(format(row.spent))} (${share.toFixed(1)}% of spending${refunded?' before refunds':''})</title></circle>`;offset+=share;return arc;
 }).join('');
 return `<div class="beta-category-breakdown" data-beta-category-chart><div class="beta-category-visual"><div class="beta-category-ring"><svg viewBox="0 0 200 200" role="img" aria-label="Spending by category${refunded?' before refunds':''}. ${e(exact)}. Exact values are listed alongside."><circle class="beta-category-track" cx="100" cy="100" r="78"/>${arcs}</svg><div class="beta-category-centre"><span>${totalLabel}</span><strong ${exact.length>10?'data-long-value':''}>${e(exact)}</strong><small>${ordered.filter(row=>row.spent>0).length} ${ordered.filter(row=>row.spent>0).length===1?'category':'categories'}</small></div></div>${refunded?`<dl class="beta-category-adjustments"><div><dt>Refunds</dt><dd>−${e(format(refunded))}</dd></div><div><dt>Net spending</dt><dd>${e(format(net))}</dd></div></dl>`:''}</div><ul class="beta-category-legend" aria-label="Exact spending by category">${ordered.map(row=>`<li style="--category-colour:${categoryColour(row.label)}"><span class="beta-category-symbol" aria-hidden="true">${expenseCategoryGlyph(row.label)}</span><div><strong>${e(row.label)}</strong><small>${refunded&&row.refunded?`${e(format(row.spent))} spent · ${e(format(row.refunded))} refunded`:`${(spent?row.spent/spent*100:0).toFixed(1)}% of spending`}</small></div><b class="${row.net<0?'is-refund':''}">${e(format(row.net))}${refunded?'<small>net</small>':''}</b></li>`).join('')}</ul></div>`;
}
function refineNativeCategoryChart(root,s,user){
 const chart=root.querySelector('.story-category-layout');if(!chart)return;
 const scope=root.querySelector('[data-option="scope"][aria-pressed="true"]')?.dataset.value||'trip',summary=spendingSummary(s,user.id,scope),panel=chart.closest('.story-panel'),rows=summary.categories.map(row=>({label:row.label,spent:row.amount,refunded:0,count:row.count}));
 chart.outerHTML=categoryDonut(rows,tripCurrency(s.trip),{format:n=>tripMoney(n,s.trip)});
 if(panel){panel.classList.add('beta-native-category-panel');panel.querySelector('h4').textContent='Spending by category';panel.querySelector('.story-eyebrow')?.remove();panel.querySelector('.story-highlight')?.remove();panel.querySelector('.story-data')?.remove();}
}

function signedRows(rows,currency,{person=false,name=id=>id}={}){
 const max=Math.max(1,...rows.map(([,n])=>Math.abs(n)));
 return `<ol class="beta-net-rows">${rows.map(([label,n])=>`<li style="--key:${person?'var(--finance-transport)':categoryColour(label)}"><div class="beta-net-label">${person?'':`<span class="beta-chart-key" aria-hidden="true">${expenseCategoryGlyph(label)}</span>`}<span>${e(name(label))}</span><strong>${e(cash(n,currency))}</strong></div><span class="beta-net-track" aria-hidden="true"><i class="${n<0?'is-refund':''}" style="--net-width:${Math.abs(n)/max*50}%;--net-start:${n<0?50-Math.abs(n)/max*50:50}%"></i></span></li>`).join('')}</ol>`;
}

function dailyChart(d,currency){
 if(!d.days.length)return '<p class="beta-chart-empty">No dated expenses yet.</p>';
 const positive=Math.max(0,...d.days.map(([,n])=>n)),negative=Math.max(0,...d.days.map(([,n])=>-n)),upper=positive||negative*.15||1,lower=negative||positive*.15||1,span=upper+lower,zero=upper/span*100;
 return `<div class="beta-chart-legend"><span><i></i>Expenses</span><span><i class="is-refund"></i>Refunds</span></div><div class="beta-signed-daily" style="--daily-zero:${zero}%" role="img" aria-label="Daily net spending. Expenses rise above zero; refunds fall below zero. Exact amounts are listed below.">${d.days.map(([date,n])=>`<div class="beta-signed-day"><strong>${e(cash(n,currency))}</strong><div class="beta-signed-column"><span class="beta-daily-zero"></span><i class="${n<0?'is-refund':''}" style="--daily-height:${Math.abs(n)/span*100}%;--daily-top:${n<0?zero:zero-n/span*100}%"></i></div><time datetime="${date}">${e(dayName(date))}</time></div>`).join('')}</div>`;
}

function runningChart(d,currency){
 if(!d.running.length)return '<p class="beta-chart-empty">No dated expenses yet.</p>';
 const values=d.running.map(([,n])=>n),max=Math.max(1,...values),min=Math.min(0,...values),range=max-min||1,width=Math.max(560,d.running.length*32),height=160,pad=12,y=n=>pad+(max-n)/range*(height-pad*2),x=i=>pad+(d.running.length===1?0:i/(d.running.length-1))*(width-pad*2),points=values.map((n,i)=>`${x(i)},${y(n)}`).join(' '),last=d.running.at(-1);
 return `<div class="beta-running-summary"><span>Running total</span><strong>${e(cash(last[1],currency))}</strong><small>As of ${e(dayName(last[0]))}</small></div><div class="beta-running-scroll"><svg class="beta-running-plot" viewBox="0 0 ${width} ${height}" style="min-width:${Math.min(width,1200)}px" role="img" aria-label="Cumulative net spending over ${d.running.length} days, ending at ${e(cash(last[1],currency))}"><line class="beta-running-zero" x1="${pad}" x2="${width-pad}" y1="${y(0)}" y2="${y(0)}"/><polyline points="${points}" fill="none"/>${values.map((n,i)=>`<circle cx="${x(i)}" cy="${y(n)}" r="3"><title>${e(dayName(d.running[i][0]))}: ${e(cash(n,currency))}</title></circle>`).join('')}</svg></div><div class="beta-running-dates"><span>${e(dayName(d.running[0][0]))}</span><span>${e(dayName(last[0]))}</span></div>`;
}

export function sharePennyCharts(ledger,currency,trip){
 const d=chartData(ledger,currency,trip),name=id=>ledger.group.members.find(p=>p.id===id)?.name||'Past participant',planned=validDate(trip.start_date)&&validDate(trip.end_date)?datesBetween(trip.start_date,trip.end_date).length:0;
 return `<div class="beta-finance-metrics"><section><span>Net trip spending · ${e(currency)}</span><strong>${liveMoney('chart-total:'+currency,d.total,currency)}</strong><small>${d.expenses.length} ${d.expenses.length===1?'record':'records'}</small></section><section><span>Average per trip day</span><strong>${planned?e(cash(Math.round(d.total/planned),currency)):'—'}</strong><small>${planned?planned+' planned days':'Trip dates not set'}</small></section><section><span>Largest expense</span><strong>${d.largest?e(cash(d.largest.amount,currency)):'—'}</strong><small>${e(d.largest?.description||'No expenses yet')}</small></section></div><div class="beta-chart-grid"><section class="beta-chart-card beta-category-card"><header><h3>Spending by category</h3><span>${e(currency)}</span></header>${categoryDonut(d.categoryDetails,currency)}</section><section class="beta-chart-card"><header><h3>Net paid by each person</h3><span>${e(currency)}</span></header>${d.payers.length?signedRows(d.payers,currency,{person:true,name}):'<p class="beta-chart-empty">No payments recorded.</p>'}</section><section class="beta-chart-card beta-daily-chart"><header><h3>Spending by day</h3><span>${e(currency)}</span></header>${dailyChart(d,currency)}</section><section class="beta-chart-card beta-daily-chart"><header><h3>Spending over the trip</h3><span>${e(currency)}</span></header>${runningChart(d,currency)}${d.days.length?`<details class="beta-chart-values"><summary>View exact daily amounts</summary><div class="beta-table-scroll"><table><caption class="sr-only">Daily and cumulative net spending in ${e(currency)}</caption><thead><tr><th scope="col">Date</th><th scope="col">Daily spending</th><th scope="col">Running total</th></tr></thead><tbody>${d.days.map(([date,n],i)=>`<tr><th scope="row"><time datetime="${date}">${e(dayName(date))}</time></th><td>${e(cash(n,currency))}</td><td>${e(cash(d.running[i][1],currency))}</td></tr>`).join('')}</tbody></table></div></details>`:''}</section></div>`;
}

const fields={description:'Title',amount:'Amount',currency:'Currency',date:'Date',payer:'Paid by',from:'From',to:'To',category:'Category',participants:'Split between',split:'Individual shares',notes:'Notes',deleted:'Status',name:'Group name',simplifyDebts:'Simplify debts',kind:'Group type'};
export function sharePennyHistory(rows,ledger){
 if(rows==null)return '<p class="sp-status" role="status">Loading expense history…</p>';
 if(!rows.length)return '<div class="empty"><h3>No changes yet</h3></div>';
 const name=id=>ledger.group.members.find(p=>p.id===id)?.name||'Past participant';
 const actor=h=>h.actorName||h.actor_name||(h.actor?ledger.group.members.find(p=>p.id===h.actor||p.user_id===h.actor||p.uid===h.actor)?.name:'')||'';
 const describe=(record,key)=>{
  const v=record?.[key];if(v==null||v==='')return 'Not set';
  if(key==='amount')return cash(v,record.currency||ledger.group.currency);
  if(['payer','from','to'].includes(key))return name(v);
  if(key==='date')return dayName(v);
  if(key==='participants')return Array.isArray(v)?v.map(name).join(', '):'Not set';
  if(key==='deleted')return v?'Removed / reversed':'Active';
  if(key==='simplifyDebts')return v?'On':'Off';
  if(key==='split')return v.mode==='percent'?'Percentages · '+(v.values||[]).map((n,i)=>name(record.participants?.[i])+': '+n/100+'%').join(', '):v.mode==='exact'?'Exact · '+(v.values||[]).map((n,i)=>name(record.participants?.[i])+': '+cash(n,record.currency||ledger.group.currency)).join(', '):'Equally';
  return typeof v==='object'?'Updated':String(v);
 };
 const grouped=new Map();for(const row of [...rows].sort((a,b)=>(Date.parse(b.at)||0)-(Date.parse(a.at)||0))){const stamp=new Date(row.at),day=Number.isFinite(stamp.getTime())?stamp.toLocaleDateString('en-IN',{weekday:'long',day:'numeric',month:'long',year:'numeric'}):'Earlier activity';if(!grouped.has(day))grouped.set(day,[]);grouped.get(day).push(row);}
 return `<div class="beta-history">${[...grouped].map(([day,events])=>`<section><h3 class="beta-history-date">${e(day)}</h3>${events.map(h=>{
  const before=h.before,after=h.after||{},payment=h.collection==='settlements',noun=payment?'settlement':h.collection==='group'?'group':'expense',removed=after.deleted&&!before?.deleted,restored=before?.deleted&&!after.deleted,joined=h.action==='join-group',verb=joined?'Joined':removed?(payment?'Reversed':'Removed'):restored?'Restored':!before?'Added':'Updated',title=after.description||before?.description||after.name||before?.name||(payment?`${name(after.from||before?.from)} → ${name(after.to||before?.to)}`:ledger.group.name),changes=Object.keys(fields).filter(k=>(k in after||before&&k in before)&&JSON.stringify(before?.[k])!==JSON.stringify(after[k])).filter(k=>before||!['deleted','notes'].includes(k)||after[k]),time=new Date(h.at),by=actor(h),long=changes.length>4||changes.some(k=>describe(after,k).length>150||before&&describe(before,k).length>150),changeList=changes.length?`<dl class="beta-history-changes">${changes.map(k=>`<div><dt>${fields[k]}</dt><dd>${before?`<span class="history-before"><span class="sr-only">Previously: </span>${e(describe(before,k))}</span><span class="beta-change-arrow" aria-hidden="true">→</span>`:''}<strong><span class="sr-only">${before?'changed to: ':''}</span>${e(describe(after,k))}</strong></dd></div>`).join('')}</dl>`:'';
  return `<article class="beta-history-event" data-live-key="history:${e(h.id)}"><span class="beta-history-icon" data-kind="${removed?'removed':restored?'restored':'updated'}" aria-hidden="true">${icon(removed?'close':restored?'back':joined?'people':!before?'plus':'edit')}</span><div class="beta-history-body"><header><span class="beta-history-action">${e(verb)} ${joined?'group':noun}</span><time datetime="${Number.isFinite(time.getTime())?time.toISOString():''}">${Number.isFinite(time.getTime())?e(time.toLocaleTimeString('en-IN',{hour:'numeric',minute:'2-digit'})):''}</time></header><h4>${e(title)}</h4>${by?`<p class="beta-history-actor">By ${e(by)}</p>`:''}${long?`<details class="beta-history-detail"><summary>View ${changes.length} changed fields</summary>${changeList}</details>`:changeList}</div></article>`;
 }).join('')}</section>`).join('')}</div>`;
}

const accessibleRoots=new WeakSet();
const ledgerRoots=new WeakMap();

// Presentation only. Keep the original record controls and all notes; routine notes
// belong behind a disclosure rather than competing with the expense title/amount.
export function refineExpenseLedger(root=document){
 const app=root.querySelector?.('#app')||root;
 let state=ledgerRoots.get(app);
 if(!state){
  state={open:new Map()};ledgerRoots.set(app,state);
  app.addEventListener('toggle',event=>{
   const details=event.target;if(!details.matches?.('.beta-ledger-details'))return;
   const record=details.closest('[data-beta-ledger-key]');if(record)state.open.set(record.dataset.betaLedgerKey,details.open);
  },true);
 }
 app.querySelectorAll('.expense-total > small').forEach(count=>{
  // Fix the display label only; counters and the SharePenny ledger are untouched.
  for(const text of count.childNodes)if(text.nodeType===3&&/^\s*1 expenses\s*$/.test(text.nodeValue))text.nodeValue=text.nodeValue.replace('1 expenses','1 expense');
 });
 app.querySelectorAll('.expense-layout .expense-row:not([data-beta-ledger])').forEach((row,index)=>{
  const body=[...row.children].find(node=>node.matches('.grow'));
  const title=body?.querySelector(':scope > strong');
  const amount=[...row.children].find(node=>node.matches('.amount,strong,span.small'));
  if(!title||!amount)return; // Removed records have their own restore/history layout.
  if(row.parentElement.matches('.panel'))row.parentElement.classList.add('beta-ledger-card');
  row.dataset.betaLedger='';row.classList.add('beta-ledger-row');
  row.dataset.betaLedgerKey=row.dataset.liveKey||row.querySelector('[data-id]')?.dataset.id||`row:${index}:${title.textContent}`;
  if(!row.querySelector(':scope > .expense-symbol'))row.classList.add('beta-ledger-row--payment');
  title.classList.add('beta-ledger-title');title.title=title.textContent.trim();
  amount.classList.add('beta-ledger-amount');
  // SharePenny's current mobile ledger puts the total directly below the title.
  // Keep the very same money node, including its currency and live-update key.
  title.after(amount);
  const actions=[...row.children].filter(node=>node.matches('.expense-row-actions,.btn,.icon-btn,button'));
  if(actions.length){
   let group=actions.find(node=>node.matches('.expense-row-actions'));
   if(!group){group=document.createElement('div');row.append(group);}
   group.classList.add('beta-ledger-actions');
   actions.filter(node=>node!==group).forEach(node=>group.append(node));
  }
  const paragraphs=[...body.querySelectorAll(':scope > p')],meta=paragraphs.find(node=>!node.matches('.sp-note'));
  const notes=paragraphs.filter(node=>node!==meta);
  if(meta){
   const parts=meta.textContent.split(/\s*·\s*/).map(value=>value.trim()).filter(Boolean);
   const payment=row.classList.contains('beta-ledger-row--payment');
   const dateIndex=parts.findIndex(value=>/^\d{4}-\d{2}-\d{2}$/.test(value));
   // Settlement descriptions put the date first and append free-text notes.
   if(payment&&parts.length>1){const note=document.createElement('p');note.textContent=parts.splice(1).join(' · ');notes.unshift(note);}
   meta.classList.add('beta-ledger-meta');meta.replaceChildren();
   parts.forEach((part,i)=>{
    const iso=/^\d{4}-\d{2}-\d{2}$/.test(part)&&validDate(part);
    const label=document.createElement(iso?'time':'span');
    if(iso){label.dateTime=part;label.textContent=dayName(part);}else label.textContent=part;
    if(!payment&&i===2&&!/^\d+\s+people$/.test(part))label.classList.add('beta-ledger-category');
    if(i===dateIndex||iso)label.classList.add('beta-ledger-date');
    meta.append(label);
   });
  }
  const ledgerCategory=row.dataset.expenseCategory||meta?.querySelector('.beta-ledger-category')?.textContent||row.querySelector('.expense-symbol')?.title||'';
  const categoryMark=row.querySelector(':scope > .expense-symbol');if(categoryMark){categoryMark.innerHTML=expenseCategoryGlyph(ledgerCategory);categoryMark.title=ledgerCategory;categoryMark.setAttribute('aria-label',ledgerCategory);}
  const payer=meta?.querySelector('span');if(payer&&row.dataset.betaRelation==='paid')payer.textContent='You paid';else if(payer&&row.dataset.betaRelation==='owed')payer.textContent=payer.textContent.replace(/ paid$/, ' paid for you');
  row.style.setProperty('--ledger-category',categoryColour(ledgerCategory));
  if(notes.some(node=>node.textContent.trim())){
   const details=document.createElement('details');details.className='beta-ledger-details';
   const summary=document.createElement('summary');summary.textContent='Details';details.append(summary);
   notes.forEach(note=>{note.classList.remove('sp-note');details.append(note);});
   if(state.open.get(row.dataset.betaLedgerKey))details.open=true;
   body.append(details);
  }
 });
 const syncMessage=app.querySelector('[data-sp-sync-note]')?.textContent||'';
 const refreshFailed=/could not|couldn.t|unavailable|retry|try again|offline|last loaded|failed/i.test(syncMessage);
 app.querySelectorAll('.beta-finance-heading [data-sp-sync-note]').forEach(note=>{if(note.hidden!==!refreshFailed)note.hidden=!refreshFailed;});
 app.querySelectorAll('.sp-source-note').forEach(note=>{
  const message=note.querySelector(':scope > span');
  // Access errors, reconnect/matching states and their retry controls are distinct.
  if(message?.textContent.trim()==='Connected to SharePenny.'&&!note.querySelector('[role="alert"],[role="status"]')){
   if(note.hidden!==!refreshFailed)note.hidden=!refreshFailed;if(note.classList.contains('beta-ledger-source-redundant')!==!refreshFailed)note.classList.toggle('beta-ledger-source-redundant',!refreshFailed);
  }
 });
 app.querySelectorAll('.beta-live-surface .finance-tabs[role="tablist"]').forEach(list=>{
  const surface=list.closest('.beta-live-surface');
  let toolbar=list.closest('.sp-ledger-toolbar,.beta-finance-toolbar');
  if(!toolbar){toolbar=document.createElement('div');list.before(toolbar);toolbar.append(list);}
  if(!toolbar.classList.contains('beta-finance-toolbar'))toolbar.classList.add('beta-finance-toolbar');
  const tabs=[...list.querySelectorAll('[role="tab"]')];
  let picker=toolbar.querySelector('[data-beta-finance-view]');
  if(!picker){picker=document.createElement('select');picker.dataset.betaFinanceView='';picker.className='beta-finance-view';picker.setAttribute('aria-label','Expense view');toolbar.prepend(picker);}
  const choices=tabs.map((tab,index)=>`<option value="${index}" ${tab.getAttribute('aria-selected')==='true'?'selected':''}>${e(tab.textContent.trim())}</option>`).join('');
  const signature=JSON.stringify(tabs.map(tab=>[tab.textContent.trim(),tab.getAttribute('aria-selected')]));if(picker.dataset.choices!==signature){picker.innerHTML=choices;picker.dataset.choices=signature;}
  const selected=String(Math.max(0,tabs.findIndex(tab=>tab.getAttribute('aria-selected')==='true')));if(picker.value!==selected)picker.value=selected;
  if(!list.hidden)list.hidden=true;if(list.getAttribute('aria-hidden')!=='true')list.setAttribute('aria-hidden','true');
  for(const tab of tabs)if(tab.tabIndex!==-1)tab.tabIndex=-1;
  const add=surface.querySelector('[data-sp-action="expense"]:not([data-id]),[data-action="add-expense"]');
  if(add){if(!add.classList.contains('beta-finance-add')){add.classList.add('beta-finance-add','secondary');add.innerHTML=icon('plus');add.setAttribute('aria-label','Add expense');add.title='Add expense';}if(add.parentElement!==toolbar)toolbar.append(add);}
  const settings=surface.querySelector('[data-sp-action="settings"],[data-action="beta-expense-settings"]');
  if(settings){if(!settings.classList.contains('beta-finance-settings')){settings.classList.add('beta-finance-settings');settings.innerHTML=icon('settings');settings.setAttribute('aria-label','Expense settings');settings.title='Expense settings';}if(settings.parentElement!==toolbar||toolbar.lastElementChild!==settings)toolbar.append(settings);}
  surface.querySelectorAll('.content-toolbar').forEach(heading=>{if(heading.querySelector('[data-sp-sync-note]')){if(!heading.classList.contains('beta-finance-heading'))heading.classList.add('beta-finance-heading');heading.querySelector('a[href^="https://sharepenny.web.app/groups/"]')?.remove();}else if(!heading.querySelector('button,a,input'))heading.remove();});
 });
}
// The runtime invokes this after renders and SharePenny updates. No additional observer is needed.
export function mountFinanceAccessibility(root=document){
 const app=root.querySelector?.('#app')||root;
 refineExpenseLedger(app);
 if(!accessibleRoots.has(app)){
  app.addEventListener('change',event=>{const picker=event.target.closest?.('[data-beta-finance-view]');if(!picker)return;const tabs=[...picker.closest('.beta-finance-toolbar').querySelectorAll('.finance-tabs [role="tab"]')];tabs[Number(picker.value)]?.click();});
  app.addEventListener('keydown',event=>{
   const tab=event.target.closest?.('.finance-tabs [role="tab"]');if(!tab||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
   const tabs=[...tab.parentElement.querySelectorAll('[role="tab"]')],index=tabs.indexOf(tab),next=event.key==='Home'?tabs[0]:event.key==='End'?tabs.at(-1):tabs[(index+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length];
   event.preventDefault();tabs.forEach(item=>item.tabIndex=item===next?0:-1);next.focus();
  });accessibleRoots.add(app);
 }
 app.querySelectorAll('.finance-tabs[role="tablist"]').forEach((list,index)=>{
  const start=list.closest('.beta-finance-toolbar,.sp-ledger-toolbar')||list;let panel=start.nextElementSibling;if(!panel)return;
  if(!panel.hasAttribute('data-beta-finance-panel')){const wrap=document.createElement('div');wrap.dataset.betaFinancePanel='';panel.before(wrap);while(panel&&!panel.matches('.sp-source-note')){const next=panel.nextElementSibling;wrap.append(panel);panel=next;}panel=wrap;}
  const id=`beta-finance-panel-${index}`,label=list.querySelector('[aria-selected="true"]')?.textContent.trim()||'Expenses';if(panel.id!==id)panel.id=id;if(panel.getAttribute('role')!=='region')panel.setAttribute('role','region');if(panel.getAttribute('aria-label')!==label)panel.setAttribute('aria-label',label);if(panel.hasAttribute('aria-labelledby'))panel.removeAttribute('aria-labelledby');if(panel.hasAttribute('tabindex'))panel.removeAttribute('tabindex');
 });
}
