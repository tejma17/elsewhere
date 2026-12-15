// Synthetic account/ledger only. No real sign-in or financial data.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict'),base=process.env.TEST_URL||'http://127.0.0.1:4198';
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN});
 try{
  for(const width of [1365,390]){
   const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   let writes=0,unchanged=0,fail=false;
   const ledger={revision:'1:1',group:{id:'source',name:'Shared trip',currency:'INR',person_id:'alex',members:[{id:'alex',name:'Alex',active:true,joined:true},{id:'jamie',name:'Jamie',active:true,joined:true}]},expenses:[{id:'meal',description:'Dinner',amount:1000,currency:'INR',date:'2026-11-09',payer:'alex',participants:['alex','jamie'],category:'Food & drinks',notes:'Shared meal',version:1,can_edit:true}],settlements:[],totals:{INR:1000},balances:{INR:{alex:500,jamie:-500}},transfers:[],currencies:['INR'],can_delete:true};
   const change=amount=>{const row=ledger.expenses[0];row.amount=amount;row.version++;ledger.revision='1:'+row.version;ledger.totals.INR=amount;ledger.balances.INR={alex:amount/2,jamie:-amount/2};};
   await page.route(base+'/_live-check',r=>r.fulfill({contentType:'text/html',body:'<html data-theme="dark"><head><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/sharepenny.css"></head><body><main style="padding:16px;max-width:1100px;margin:auto" id="main"><section id="workspace"></section></main><dialog id="modal"></dialog><div id="toasts"></div></body></html>'}));
   await page.route('**/functions/v1/sharepenny',async r=>{
    const data=r.request().postDataJSON();let status=200,result;
    if(data.action==='ledger'){if(fail){fail=false;status=503;result={error:'Temporarily unavailable',kind:'network'};}else if(data.revision===ledger.revision){unchanged++;result={unchanged:true,revision:ledger.revision};}else result=ledger;}
    else if(data.action==='save_expense'){writes++;assert.equal(data.expected_version,ledger.expenses[0].version);Object.assign(ledger.expenses[0],data.data);change(data.data.amount);result={id:'meal',saved:true};}
    else if(data.action==='history')result={events:[]};else throw Error('Unexpected action '+data.action);
    await new Promise(x=>setTimeout(x,100));await r.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(result)});
   });
   await page.goto(base+'/_live-check');
   await page.evaluate(async()=>{
    const {createSharePennyWorkspace}=await import('/js/sharepenny-view.js'),{createDialogs}=await import('/js/dialogs.js');
    const store={user:{id:'account'},client:{auth:{getSession:async()=>({data:{session:{access_token:'synthetic'}}})}}},snapshot={trip:{id:'trip',name:'Shared trip',currency:'INR',timezone:'Asia/Kolkata',expense_provider:'sharepenny'},participants:[{user_id:'account',active:true,role:'admin'}]};
    window.tripRefreshes=0;window.samples=[];window.loadScreens=[];
    const dialogs=createDialogs({store,snapshot:()=>snapshot,refresh:()=>window.tripRefreshes++,toast:console.log}),workspace=createSharePennyWorkspace({getStore:()=>store,dialogs,refresh:()=>window.tripRefreshes++,toast:console.log}),root=document.querySelector('#workspace');let cleanup=workspace.mount(root,snapshot);
    window.remount=()=>{cleanup();root.replaceChildren();cleanup=workspace.mount(root,snapshot);};window.stopCheck=()=>workspace.clear();
    window.observe=()=>{new MutationObserver(()=>{if(root.innerText.includes('Loading SharePenny expenses'))window.loadScreens.push(root.innerText);}).observe(root,{childList:true,subtree:true,characterData:true});const sample=()=>{window.samples.push(root.querySelector('[data-money-key="total:INR"]')?.textContent);requestAnimationFrame(sample);};requestAnimationFrame(sample);window.rowBefore=root.querySelector('[data-live-key="expense:meal"]');window.controlBefore=root.querySelector('[data-sp-currency]');};
   });
   await page.locator('.sp-ledger-toolbar').waitFor();await page.evaluate(()=>window.observe());
   await page.locator('[data-sp-action="expense"][data-id="meal"]').click();await page.locator('#modal input[name="amount"]').fill('18.00');await page.locator('#modal button[type="submit"]').click();
   await page.waitForFunction(()=>!document.querySelector('#modal').open&&document.querySelector('[data-money-key="total:INR"]').textContent==='₹18.00');
   assert.equal(writes,1);assert.equal(ledger.expenses[0].amount,1800);assert.equal(await page.evaluate(()=>window.tripRefreshes),0);
   assert(await page.evaluate(()=>window.rowBefore===document.querySelector('[data-live-key="expense:meal"]')&&window.controlBefore===document.querySelector('[data-sp-currency]')),'Rows and controls stay mounted');
   assert(await page.evaluate(()=>window.samples.some(x=>x&&x!=='₹10.00'&&x!=='₹18.00')),'Counter has intermediate values');
   await page.evaluate(()=>window.remount());await page.waitForTimeout(250);assert(unchanged>0);assert.equal(await page.locator('[data-money-key="total:INR"]').textContent(),'₹18.00');
   change(2600);await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await page.waitForFunction(()=>document.querySelector('[data-money-key="total:INR"]').textContent==='₹26.00');
   fail=true;await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await page.waitForFunction(()=>document.querySelector('[data-sp-sync-note]').textContent.includes('Could not refresh'));assert.equal(await page.locator('[data-money-key="total:INR"]').textContent(),'₹26.00');
   await page.locator('[data-sp-action="reload"]').click();await page.waitForFunction(()=>document.querySelector('[data-sp-sync-note]').textContent==='Updates automatically while online');
   assert.deepEqual(await page.evaluate(()=>window.loadScreens),[]);assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await page.evaluate(()=>window.stopCheck());await context.close();console.log(`Elsewhere save, cached remount, source update, counters and retry passed at ${width}px`);
  }
  const context=await browser.newContext({reducedMotion:'reduce',serviceWorkers:'block'}),page=await context.newPage();await page.route(base+'/_money-check',r=>r.fulfill({contentType:'text/html',body:'<main id="check"></main>'}));await page.goto(base+'/_money-check');
  const result=await page.evaluate(async()=>{
   const {liveMoney,captureLiveMoney,animateLiveMoney}=await import('/sp/live-money.js'),{sharedExpenseRow,ExpenseLedger}=await import('/sp/expense-ledger.js'),root=document.querySelector('#check'),expense={id:'meal',groupId:'source',description:'Dinner',category:'Food & drinks',date:'2026-11-09',amount:1000,currency:'INR',payer:'alex',participants:['alex','jamie']};
   const render=()=>root.querySelector('#summary').innerHTML=liveMoney('summary',expense.amount,'INR');root.innerHTML='<div id="summary"></div><div id="ledger"></div>';const list=new ExpenseLedger(root.querySelector('#ledger'),{shared:true}),options={scope:'source|alex',filters:{query:'',category:'all',period:'all',sort:'newest'},row:row=>sharedExpenseRow(row,{person:'alex',editable:true})};render();list.render([expense],options);const row=root.querySelector('[data-live-key="expense:source:meal"]'),previous=captureLiveMoney(root);expense.amount=2600;render();list.render([expense],options);animateLiveMoney(root,previous);return {summary:root.querySelector('[data-money-key="summary"]').textContent,row:root.querySelector('[data-money-key="expense:source:meal"]').textContent,animations:root.getAnimations({subtree:true}).length,sameRow:row===root.querySelector('[data-live-key="expense:source:meal"]')};
  });assert.deepEqual(result,{summary:'₹26.00',row:'₹26.00',animations:0,sameRow:true});await context.close();console.log('SharePenny row counters and reduced motion passed');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
