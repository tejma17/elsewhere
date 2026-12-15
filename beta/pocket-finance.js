// Pocket's ledger is a presentation adapter. Source handlers, record IDs,
// currency units, provider ownership and settlement permissions stay intact.
import {balances, sumMinor, tripMoney, tripCurrency, dateLabel, validDate} from '../public/js/domain.js';
import {liveMoney} from '../public/js/live-money.js';
import {expenseCategory} from '../public/js/spending-stories.js';
import {expenseCategoryGlyph, expenseRelation, refineExpenseLedger} from './finance.js';
import {icon as pocketIcon} from './icons.js';
const icon=name=>pocketIcon(({dots:'more',chevron:'chevron-down'})[name]||name).replace('<svg ','<svg class="icon" ');

const mounted = new WeakSet();
const scope = root => root?.querySelector?.('.beta-live-surface') || root;
const text = (node, value) => {if (node && node.textContent !== value) node.textContent = value;};
const setMarkup = (node, value) => {if (node && node.innerHTML !== value) node.innerHTML = value;};
const element = (tag, className) => {const node = document.createElement(tag);node.className = className;return node;};
const dateText = value => validDate(value) ? dateLabel(value, {weekday:'short', day:'numeric', month:'short'}) : 'Undated';
const recordId = row => row.dataset.pocketRecordId || row.querySelector('[data-action="edit-expense"],[data-sp-action="expense"][data-id]')?.dataset.id || (row.dataset.liveKey?.startsWith('expense:') ? row.dataset.liveKey.slice(8) : '');
const categoryKey = value => /food|drink|coffee|cafe|meal|restaurant/i.test(value) ? 'food' : /transport|travel|taxi|fuel/i.test(value) ? 'transport' : /hotel|stay|lodg|accomm/i.test(value) ? 'stays' : /shop/i.test(value) ? 'shopping' : /activit|ticket|experience|entertain/i.test(value) ? 'activities' : /grocer|nature/i.test(value) ? 'nature' : /health|medical/i.test(value) ? 'health' : /sport/i.test(value) ? 'sports' : /work|suppl/i.test(value) ? 'work' : /educat/i.test(value) ? 'education' : /gift|donation/i.test(value) ? 'gifts' : /bill|home|essential/i.test(value) ? 'bills' : 'other';
const pocketGlyphs = {
 transport:'<path d="m5 7 1.5-4h11L19 7M4 7h16v11H4zM7 11h.01M17 11h.01M7 18v3M17 18v3M4 15h16"/>',
 stays:'<path d="M3 18V7m18 11V7M3 15h18M7 6h10a2 2 0 0 1 2 2v3H5V8a2 2 0 0 1 2-2ZM3 18v3m18-3v3M3 11h18v4"/>',
 activities:'<path d="M3 6h18v4a2 2 0 0 0 0 4v4H3v-4a2 2 0 0 0 0-4V6ZM15 6v2m0 3v2m0 3v2"/>',
};
function categoryGlyph(category) {
 const shape = pocketGlyphs[categoryKey(category)];
 return shape ? `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shape}</svg>` : expenseCategoryGlyph(category);
}
function contextLabel(node, label, relation) {
 const signature = `${relation}:${label}`;
 if (node.dataset.pocketContext === signature) return;
 node.replaceChildren();
 if (relation === 'paid' || relation === 'owed') {
  const mark = document.createElementNS('http://www.w3.org/2000/svg','svg');mark.setAttribute('viewBox','0 0 24 24');mark.setAttribute('fill','none');mark.setAttribute('stroke','currentColor');mark.setAttribute('stroke-width','1.7');mark.setAttribute('aria-hidden','true');
  const path = document.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d',relation === 'paid' ? 'M6 18 18 6M6 6h12v12' : 'M18 6 6 18M6 6v12h12');mark.append(path);node.append(mark);
 }
 const copy = document.createElement('span');copy.textContent = label;node.append(copy);node.dataset.pocketContext = signature;
}

// Native expenses already dispatch every expense-tab value through their source
// controller. Add a presentation-only view without replacing that handler.
function nativeSettlementTab(root, selected) {
 const list = root.querySelector('.finance-tabs[role="tablist"]');
 if (!list) return;
 let tab = list.querySelector('[data-view="settlements"]');
 if (!tab) {
  tab = document.createElement('button');tab.type = 'button';tab.setAttribute('role','tab');
  tab.dataset.action = 'expense-tab';tab.dataset.view = 'settlements';tab.textContent = 'Settlements';list.append(tab);
 }
 for (const button of list.querySelectorAll('[role="tab"]')) button.setAttribute('aria-selected',String(button.dataset.view === selected));
}

// The source still renders and owns every balance/transfer action. Keep the
// original nodes only in their dedicated view, so the expense ledger can use
// the same full reading width as charts, history and settlement panels.
export function refinePocketSettlementView(root, selected) {
 root.dataset.pocketFinanceView = selected;
 for (const layout of root.querySelectorAll('.expense-layout')) {
  layout.classList.add('pocket-expense-layout');
  if (selected === 'settlements') {
   layout.classList.add('pocket-settlements-layout');
   layout.querySelector(':scope>div')?.remove();
  } else layout.querySelector(':scope>aside')?.remove();
 }
}


function toolbar(root) {
 const list = root.querySelector('.finance-tabs[role="tablist"]');
 if (!list) return null;
 let bar = list.closest('.beta-finance-toolbar,.sp-ledger-toolbar');
 if (!bar) {bar = element('div', 'beta-finance-toolbar');list.before(bar);bar.append(list);}
 bar.classList.add('beta-finance-toolbar','pocket-finance-toolbar');
 let picker = bar.querySelector('[data-beta-finance-view]');
 if (!picker) {picker = element('select', 'beta-finance-view');picker.dataset.betaFinanceView = '';picker.setAttribute('aria-label','Expense view');bar.prepend(picker);}
 const tabs = [...list.querySelectorAll('[role="tab"]')];
 const signature = JSON.stringify(tabs.map(tab => [tab.textContent.trim(),tab.getAttribute('aria-selected')]));
 if (picker.dataset.pocketChoices !== signature) {
  picker.replaceChildren(...tabs.map((tab,index) => {const option = document.createElement('option');option.value = String(index);option.textContent = tab.textContent.trim();option.selected = tab.getAttribute('aria-selected') === 'true';return option;}));
  picker.dataset.pocketChoices = signature;
 }
 list.hidden = true;list.setAttribute('aria-hidden','true');tabs.forEach(tab => tab.tabIndex = -1);
 const add = root.querySelector('[data-action="add-expense"],[data-sp-action="expense"]:not([data-id])');
 const settings = root.querySelector('[data-action="beta-expense-settings"],[data-sp-action="settings"]');
 for (const [button,label,glyph,cls] of [[add,'Add expense','plus','pocket-finance-add'],[settings,'Expense settings','settings','pocket-finance-settings']]) {
  if (!button) continue;
  button.classList.add(cls);button.setAttribute('aria-label',label);button.title = label;setMarkup(button,icon(glyph));
  if (button.parentElement !== bar || (button === settings && bar.lastElementChild !== button)) bar.append(button);
 }
 root.querySelectorAll('.content-toolbar').forEach(heading => {
  if (!heading.querySelector('.finance-tabs')) heading.classList.add('pocket-finance-heading');
 });
 return bar;
}

function providerSettings(root) {
 const provider = root.querySelector('[data-sharepenny-setup].sp-provider');
 if (!provider) return;
 let details = provider.closest('.pocket-provider-settings');
 if (!details) {
  details = element('details','pocket-provider-settings');
  const summary = document.createElement('summary');
  summary.innerHTML = `<span>SharePenny</span>${icon('chevron')}`;
  details.append(summary,provider);
 }
 // Retain the exact source root/buttons so the workspace can mount and handle
 // create, link and dismissal normally, even while this disclosure is closed.
 if (details.parentElement !== root || root.lastElementChild !== details) root.append(details);
}

function overview(root, bar, {totalMarkup, net, netMarkup, currency, viewer}) {
 let box = root.querySelector('.pocket-finance-overview');
 if (!box) {box = element('div','pocket-finance-overview');bar.before(box);}
 let total = box.querySelector('.pocket-finance-total');
 const original = root.querySelector('.expense-total');
 if (!total) {
  total = original || element('div','expense-total');
  total.classList.add('pocket-finance-total');box.prepend(total);
 }
 if (!total.querySelector('strong')) total.innerHTML = '<div><span class="eyebrow">Trip total</span><strong></strong></div>';
 if (totalMarkup != null) setMarkup(total.querySelector('strong'), totalMarkup);
 const label = total.querySelector('.eyebrow');if (label) text(label,'Trip total');
 total.dataset.currency = currency;
 let personal = box.querySelector('.pocket-finance-net');
 if (!viewer) {personal?.remove();return;}
 if (!personal) {personal = element('div','pocket-finance-net');personal.innerHTML = '<span></span><strong></strong>';box.append(personal);}
 personal.dataset.tone = net > 0 ? 'positive' : net < 0 ? 'negative' : 'neutral';
 text(personal.querySelector('span'), net > 0 ? 'Owed to you' : net < 0 ? 'You owe' : 'All settled');
 setMarkup(personal.querySelector('strong'), netMarkup);
}

function groupDates(rows) {
 const panels = new Map();
 for (const row of rows) {
  const panel = row.closest('.pocket-expense-date')?.parentElement || row.parentElement;
  if (!panel) continue;
  if (!panels.has(panel)) panels.set(panel,[]);
  panels.get(panel).push(row);
 }
 for (const [panel, records] of panels) {
  const ordered = [...records].sort((a,b) => b.dataset.pocketDate.localeCompare(a.dataset.pocketDate));
  const signature = JSON.stringify(ordered.map(row => [row.dataset.pocketRecordId,row.dataset.pocketDate]));
  if (panel.dataset.pocketDates === signature) continue;
  const groups = new Map();
  for (const row of ordered) {
   const date = row.dataset.pocketDate;
   if (!groups.has(date)) {const group = element('section','pocket-expense-date');const title = element('h3','pocket-expense-date-title');title.textContent = dateText(date);group.append(title);groups.set(date,group);}
   groups.get(date).append(row);
  }
  panel.querySelectorAll(':scope>.pocket-expense-date').forEach(group => group.remove());
  panel.classList.add('pocket-expense-list');
  for (const group of groups.values()) panel.append(group);
  panel.dataset.pocketDates = signature;
 }
}

function rowOptions(row, title) {
 const actions = row.querySelector('.beta-ledger-actions');
 const notes = row.querySelector('.beta-ledger-details');
 if (!actions && !notes) return;
 let menu = row.querySelector(':scope>.pocket-expense-options');
 if (!menu) {
  menu = element('details','pocket-expense-options');
  const summary = document.createElement('summary');summary.setAttribute('aria-label',`Options for ${title}`);summary.title = 'Expense options';summary.innerHTML = icon('dots');
  menu.append(summary,element('div','pocket-expense-options-body'));row.append(menu);
 }
 const body = menu.querySelector('.pocket-expense-options-body');
 if (actions && actions.parentElement !== body) {
  for (const button of actions.querySelectorAll('button')) {
   if (!button.querySelector('.pocket-expense-action-label')) {
    const label = element('span','pocket-expense-action-label');label.textContent = button.dataset.action === 'expense-history' ? 'Expense history' : button.dataset.action === 'edit-expense' || button.dataset.spAction === 'expense' ? 'Edit expense' : button.getAttribute('aria-label') || button.title || button.textContent.trim() || 'View expense';button.append(label);
   }
  }
  body.append(actions);
 }
 if (notes && notes.parentElement !== body) body.append(notes);
}

function changeDisclosure(body, selector) {
 const changes = [...body.querySelectorAll(selector)].filter(node => !node.closest('details'));
 if (!changes.length) return;
 let disclosure = body.querySelector(':scope>.pocket-finance-history-changes');
 if (!disclosure) {disclosure = element('details','pocket-finance-history-changes');const summary = document.createElement('summary');summary.textContent = 'View changes';disclosure.append(summary);body.append(disclosure);}
 for (const change of changes) disclosure.append(change);
}

function financeHistory(root, snapshot) {
 const native = root.querySelector('.finance-timeline');
 if (native) {
  native.classList.add('pocket-finance-history');
  const events = [...native.querySelectorAll('.history-event')], groups = new Map();
  const signature = JSON.stringify(events.map((event,index) => [snapshot?.history?.[Number(event.dataset.pocketHistoryIndex ?? index)]?.id || index,event.querySelector('time')?.dateTime]));
  const regroup = native.dataset.pocketHistory !== signature;
  for (const [index,event] of events.entries()) {
   event.classList.add('pocket-finance-history-event');
   if (!event.querySelector('.pocket-finance-history-mark')) {const mark = element('span','pocket-finance-history-mark');mark.setAttribute('aria-hidden','true');mark.innerHTML = icon('edit');event.prepend(mark);}
   changeDisclosure(event,':scope>dl');
   const changes = event.querySelector(':scope>.pocket-finance-history-changes');
   if (changes) for (const extra of event.querySelectorAll(':scope>details:not(.pocket-finance-history-changes)')) changes.append(extra);
   if (event.dataset.pocketHistoryIndex == null) event.dataset.pocketHistoryIndex = String(index);
   const record = snapshot?.history?.[Number(event.dataset.pocketHistoryIndex)]?.after_data;
   const minor = record?.base_minor ?? record?.amount_minor;
   if (minor != null && snapshot?.trip) {
    let amount = event.querySelector('.pocket-finance-history-amount');
    if (!amount) {amount = element('strong','pocket-finance-history-amount');event.append(amount);}
    text(amount,tripMoney(minor,snapshot.trip));
   }
   const time = event.querySelector('time'), date = time?.dateTime ? new Date(time.dateTime) : null;
   const valid = date && Number.isFinite(date.getTime()), key = valid ? `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}` : '';
   if (valid && time.dataset.pocketTime !== time.dateTime) {if (!time.title) time.title = time.textContent;text(time,date.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'}));time.dataset.pocketTime = time.dateTime;}
   if (regroup) {
    if (!groups.has(key)) {const group = element('section','pocket-finance-history-day');const heading = element('h3','pocket-expense-date-title');heading.textContent = dateText(key);group.append(heading);groups.set(key,group);}
    groups.get(key).append(event);
   }
  }
  if (regroup) {native.querySelectorAll(':scope>.pocket-finance-history-day').forEach(group => group.remove());for (const group of groups.values()) native.append(group);native.dataset.pocketHistory = signature;}
 }
 root.querySelectorAll('.beta-history').forEach(history => {history.classList.add('pocket-finance-history');history.querySelectorAll('.beta-history-body').forEach(body => changeDisclosure(body,':scope>.beta-history-changes'));});
}

function financeCharts(root) {
 const stories = root.querySelector('.spending-stories');
 const panel = root.querySelector('.beta-category-card,.beta-native-category-panel');
 if (!panel) return;
 panel.classList.add('pocket-finance-category-panel');
 text(panel.querySelector('h3,h4'),'Where it went');
 const host = stories || root;
 let insights = host.querySelector('.pocket-finance-insights');
 if (!insights) {insights = element('details','pocket-finance-insights');const summary = document.createElement('summary');summary.textContent = 'More spending insights';insights.append(summary);host.append(insights);}
 if (panel.parentElement !== insights.parentElement || panel.nextElementSibling !== insights) insights.before(panel);
 const secondary = stories ? [...stories.querySelectorAll(':scope>.story-stats,:scope>.story-chart-grid,:scope>.story-biggest,:scope>.story-past,:scope>.story-footnote')] : [...root.querySelectorAll(':scope>.beta-finance-metrics,:scope>.beta-chart-grid')];
 for (const node of secondary) if (node.parentElement !== insights) insights.append(node);
}

function rows(root, records, {provider, viewer, person}) {
 const displayed = [];
 const byId = new Map(records.filter(record => !record.deleted).map(record => [record.id,record]));
 for (const row of root.querySelectorAll('.expense-layout .expense-row')) {
  const id = recordId(row), record = byId.get(id);
  if (!record) continue; // Settlement, reversed and removal rows keep their source UI.
  const body = row.querySelector(':scope>.grow');
  const title = body?.querySelector(':scope>strong');
  const amount = row.querySelector('.beta-ledger-amount') || row.querySelector(':scope>.amount,:scope>strong');
  if (!body || !title || !amount) continue;
  const category = provider === 'native' ? expenseCategory(record.category)[1] : record.category || 'Other';
  const relation = expenseRelation(record,viewer,provider);
  row.classList.add('pocket-expense-row');body.classList.add('pocket-expense-copy');title.classList.add('pocket-expense-title');amount.classList.add('pocket-expense-amount');
  row.dataset.pocketRecordId = id;row.dataset.pocketDate = validDate(record.date) ? record.date : '';row.dataset.betaRelation = relation;
  row.style.setProperty('--pocket-expense-category',`var(--finance-${categoryKey(category)},var(--accent))`);
  const mark = row.querySelector(':scope>.expense-symbol');
  if (mark) {mark.classList.add('pocket-expense-symbol');mark.title = category;mark.setAttribute('aria-label',category);setMarkup(mark,categoryGlyph(category));}
  if (amount.parentElement !== row) row.append(amount);
  let context = body.querySelector(':scope>.pocket-expense-context');
  if (!context) {context = element('span','pocket-expense-context');title.after(context);}
  const payer = provider === 'native' ? record.payer_id : record.payer;
  const payerLabel = payer === viewer ? 'You paid' : `${person(payer)} paid${relation === 'owed' ? ' for you' : ''}`;
  contextLabel(context,payerLabel,relation);
  context.dataset.tone = relation;
  // Keep the original metadata for assistive readers and original record controls.
  body.querySelectorAll(':scope>.beta-ledger-meta,:scope>p:not(.pocket-expense-context)').forEach(node => node.classList.add('pocket-expense-source-meta'));
  let detail = row.querySelector('[data-pocket-expense-details]');
  if (!detail) {detail = document.createElement('button');detail.type = 'button';detail.hidden = true;detail.dataset.pocketExpenseDetails = '';row.append(detail);}
  detail.dataset.id = id;
  if (provider === 'native') {detail.dataset.action = 'pocket-expense-details';delete detail.dataset.spAction;}
  else {detail.dataset.spAction = 'expense-details';delete detail.dataset.action;}
  row.dataset.pocketExpenseTrigger = '';row.tabIndex = 0;row.setAttribute('aria-label',`${title.textContent.trim()}. ${amount.textContent.trim()}. ${payerLabel}. Enter for details.`);
  rowOptions(row,title.textContent.trim());
  displayed.push(row);
 }
 groupDates(displayed);
 root.querySelectorAll('.expense-layout').forEach(layout => layout.classList.add('pocket-expense-layout'));
 root.querySelectorAll('.beta-finance-metrics').forEach(metrics => metrics.classList.add('pocket-finance-metrics'));
}

export function mountPocketFinanceInteractions(root = document.querySelector('#app')) {
 if (!root || mounted.has(root)) return;
 const trigger = event => {
  const row = event.target.closest?.('[data-pocket-expense-trigger]');
  if (!row || !root.contains(row)) return;
  const keyboard = event.type === 'keydown';
  if (keyboard && (event.target !== row || !['Enter',' '].includes(event.key))) return;
  if (!keyboard && event.target.closest('button,a,input,select,textarea,summary,details,label,[contenteditable]')) return;
  if (!keyboard && globalThis.getSelection?.()?.toString()) return;
  const detail = row.querySelector('[data-pocket-expense-details]');
  if (detail && !detail.disabled) {event.preventDefault();detail.click();}
 };
 root.addEventListener('click',trigger);root.addEventListener('keydown',trigger);
 root.addEventListener('click',event => {const active = event.target.closest?.('.pocket-expense-options');for (const menu of root.querySelectorAll('.pocket-expense-options[open]')) if (menu !== active || event.target.closest('button[data-action],button[data-sp-action]')) menu.open = false;});
 root.addEventListener('keydown',event => {if (event.key !== 'Escape') return;for (const menu of root.querySelectorAll('.pocket-expense-options[open]')) {menu.open = false;menu.querySelector('summary')?.focus();event.preventDefault();}});
 mounted.add(root);
}

export function refinePocketFinance(root, snapshot, state, user) {
 if (!root || !snapshot?.trip || snapshot.trip.expense_provider === 'sharepenny' || state?.tab && state.tab !== 'expenses') return;
 const area = scope(root);
 if (!area.querySelector('.finance-tabs')) return;
 const selected = state.expenseTab || 'overview';
 nativeSettlementTab(area,selected);
 refineExpenseLedger(area);
 const bar = toolbar(area);if (!bar) return;
 const nativeBalances = balances(snapshot.expenses,snapshot.settlements,snapshot.participants);
 const net = nativeBalances[user?.id] || 0;
 const total = sumMinor(snapshot.expenses.filter(record => !record.deleted).map(record => record.base_minor));
 const existing = area.querySelector('.expense-total strong');
 overview(area,bar,{totalMarkup:existing ? null : tripMoney(total,snapshot.trip),net,netMarkup:tripMoney(Math.abs(net),snapshot.trip),currency:tripCurrency(snapshot.trip),viewer:user?.id});
 rows(area,snapshot.expenses,{provider:'native',viewer:user?.id,person:id => snapshot.participants.find(person => person.user_id === id)?.display_name || 'Traveller'});
 providerSettings(area);
 financeHistory(area,snapshot);financeCharts(area);
 refinePocketSettlementView(area,selected);
 if (root.isConnected) mountPocketFinanceInteractions(root);
}

// Invoke inside SharePenny's content() after updateLiveContent. All figures here
// are already provided by the selected-currency source ledger, never recomputed.
export function refinePocketSharePennyFinance(root, ledger, currency) {
 if (!root || !ledger?.group) return;
 const selected = currency || ledger.group.currency;
 refineExpenseLedger(root);
 const bar = toolbar(root);if (!bar) return;
 const net = ledger.balances[selected]?.[ledger.group.person_id] || 0;
 overview(root,bar,{totalMarkup:liveMoney(`pocket-total:${ledger.group.id}:${selected}`,ledger.totals[selected] || 0,selected),net,netMarkup:liveMoney(`pocket-net:${ledger.group.id}:${selected}`,net,selected,{absolute:true}),currency:selected,viewer:ledger.group.person_id});
 rows(root,ledger.expenses.filter(record => record.currency === selected),{provider:'sharepenny',viewer:ledger.group.person_id,person:id => ledger.group.members.find(person => person.id === id)?.name || 'Past participant'});
 financeHistory(root);financeCharts(root);
 refinePocketSettlementView(root,root.querySelector('.finance-tabs [aria-selected="true"]')?.dataset.tab || 'overview');
 mountPocketFinanceInteractions(root);
}
