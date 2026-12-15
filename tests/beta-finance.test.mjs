import test from 'node:test';
import assert from 'node:assert/strict';
import {chartData,sharePennyCharts,sharePennyHistory} from '../beta/finance.js';
const trip={start_date:'2026-12-01',end_date:'2026-12-03'};
const ledger={group:{name:'Trip',currency:'INR',members:[{id:'p1',name:'One'},{id:'p2',name:'Two'}]},totals:{INR:2500},expenses:[{id:'a',amount:2000,currency:'INR',date:'2026-12-01',category:'Transport',payer:'p1',description:'Train'},{id:'b',amount:1000,currency:'INR',date:'2026-12-02',category:'Food',payer:'p2',description:'Dinner'},{id:'r',amount:500,currency:'INR',date:'2026-12-02',category:'Food',payer:'p2',imported:{recordType:'refund'}},{id:'foreign',amount:9000,currency:'USD',date:'2026-12-01'},{id:'removed',amount:10000,currency:'INR',deleted:true},{id:'payment',amount:1000,currency:'INR',imported:{recordType:'payment'}}]};
test('charts keep currency boundaries and subtract refunds without counting transfers or deleted expenses',()=>{const before=JSON.stringify(ledger),data=chartData(ledger,'INR',trip);assert.equal(data.total,2500);assert.equal(data.expenses.length,3);assert.deepEqual(data.categories,[['Transport',2000],['Food',500]]);assert.deepEqual(data.days,[['2026-12-01',2000],['2026-12-02',500],['2026-12-03',0]]);assert.deepEqual(data.payers,[['p1',2000],['p2',500]]);assert.match(sharePennyCharts(ledger,'INR',trip),/Spending by day/);assert.equal(JSON.stringify(ledger),before);});
test('history displays zero and before/after changes safely, including restored settlements',()=>{const html=sharePennyHistory([{id:'e',at:'2026-12-01T10:00:00Z',collection:'expenses',before:{description:'<img onerror=bad>',amount:100,currency:'INR'},after:{description:'Updated',amount:0,currency:'INR'}},{id:'s',at:'2026-12-01T12:00:00Z',collection:'settlements',before:{deleted:true,from:'p1',to:'p2',amount:100,currency:'INR'},after:{deleted:false,from:'p1',to:'p2',amount:100,currency:'INR'}}],ledger);assert.match(html,/₹0\.00/);assert.match(html,/Restored settlement/);assert.match(html,/One → Two/);assert(!html.includes('<img onerror'));assert.match(html,/&lt;img onerror=bad&gt;/);assert.match(html,/changed to/);});

test('history never attributes an unknown or missing actor to the first member',()=>{for(const actor of [undefined,'unknown-user']){const html=sharePennyHistory([{id:'unknown',actor,at:'2026-12-01T10:00:00Z',collection:'expenses',before:null,after:{description:'Lunch',amount:100,currency:'INR'}}],ledger);assert(!html.includes('beta-history-actor'));assert(!html.includes('unknown-user'));}const known=sharePennyHistory([{id:'known',actor:'p2',at:'2026-12-01T10:00:00Z',collection:'expenses',before:null,after:{description:'Lunch',amount:100,currency:'INR'}}],ledger);assert.match(known,/By Two/);});

test('personal expense accents distinguish payer, positive shares and unrelated records',async()=>{
 const {expenseRelation,expenseCategoryGlyph}=await import('../beta/finance.js');
 assert.equal(expenseRelation({payer:'me',participants:['other']},'me'),'paid');
 assert.equal(expenseRelation({payer:'other',participants:['me']},'me'),'owed');
 assert.equal(expenseRelation({payer:'other',participants:['friend']},'me'),'neutral');
 assert.equal(expenseRelation({payer:'other',participants:['me','friend'],split:{mode:'exact',values:[0,1500]}},'me'),'neutral');
 assert.equal(expenseRelation({payer:'other',participants:['me']},null),'neutral');
 assert.equal(expenseRelation({payer_id:'other',splits:[{user_id:'me',amount_minor:0}]},'me','native'),'neutral');
 assert.equal(expenseRelation({payer_id:'other',splits:[{user_id:'me',amount_minor:500}]},'me','native'),'owed');
 const categories=['Food & drinks','Groceries','Transport','Hotel & stay','Bills & home','Shopping','Health','Entertainment','Sports','Work & supplies','Education','Gifts & donations','Other'];
 assert.equal(new Set(categories.map(expenseCategoryGlyph)).size,categories.length);
});

test('balance presentation names outgoing payees and only involved people can record transfers',async()=>{
 const {sharePennyBalances}=await import('../beta/finance.js');
 const source={group:{id:'trip',person_id:'A',members:[{id:'A',name:'Alex'},{id:'B',name:'<Jamie>'},{id:'C',name:'Casey'}]}};
 const transfers=[{from:'A',to:'B',amount:1000},{from:'C',to:'B',amount:2000}];
 const original=JSON.stringify(source),html=sharePennyBalances(source,'INR',transfers);
 assert.match(html,/Owes &lt;Jamie&gt;/);assert(!html.includes('gets back'));assert(!html.includes('Record a settlement'));assert(!html.includes('Open SharePenny'));
 assert.equal((html.match(/data-sp-action="transfer"/g)||[]).length,1);assert.match(html,/data-index="0"/);assert(!html.includes('data-index="1"'));
 assert(html.indexOf('beta-sharepenny-link')>html.indexOf('beta-settle-panel'));assert.equal(JSON.stringify(source),original);
 const unrelated=sharePennyBalances({...source,group:{...source.group,person_id:'D'}},'INR',transfers);assert(!unrelated.includes('data-sp-action="transfer"'));
});

test('category donut keeps gross spending, refunds and negative net categories distinct',async()=>{
 const {categoryDonut}=await import('../beta/finance.js');
 const data=chartData({...ledger,expenses:[...ledger.expenses,{id:'extra-refund',amount:2500,currency:'INR',date:'2026-12-02',category:'Food',payer:'p2',imported:{recordType:'refund'}}]},'INR',trip);
 assert.deepEqual(data.categoryDetails,[{label:'Transport',spent:2000,refunded:0,count:1},{label:'Food',spent:1000,refunded:3000,count:3}]);
 const before=JSON.stringify(data.categoryDetails),html=categoryDonut(data.categoryDetails,'INR');
 assert.match(html,/Before refunds/);assert.match(html,/₹30\.00/);assert.match(html,/Net spending/);assert.match(html,/-₹20\.00/);assert.match(html,/₹10\.00 spent · ₹30\.00 refunded/);
 assert.equal((html.match(/class="beta-category-arc"/g)||[]).length,2);assert(!/NaN|Infinity|stroke-dasharray="-/.test(html));assert.equal(JSON.stringify(data.categoryDetails),before);
 const refundsOnly=categoryDonut([{label:'<Hotel>',spent:0,refunded:1000}],'INR');
 assert(!refundsOnly.includes('class="beta-category-arc"'));assert.match(refundsOnly,/₹0\.00/);assert.match(refundsOnly,/-₹10\.00/);assert.match(refundsOnly,/&lt;Hotel&gt;/);assert(!/NaN|Infinity/.test(refundsOnly));
});

test('donut legend provides exact values and honours the native trip currency formatter',async()=>{
 const {categoryDonut}=await import('../beta/finance.js');
 const html=categoryDonut([{label:'Food',spent:12345,refunded:0},{label:'Transport',spent:5000,refunded:0}],'INR');
 assert.match(html,/Exact spending by category/);assert.match(html,/₹123\.45/);assert.match(html,/₹50\.00/);assert(!html.includes('Before refunds'));assert(!html.includes('Net spending'));
 assert.match(categoryDonut([{label:'Stay',spent:50,refunded:0}],'JPY',{format:n=>`¥${n}`}),/¥50/);
 assert.match(categoryDonut([],'INR'),/No spending yet/);
});
