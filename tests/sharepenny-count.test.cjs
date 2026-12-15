// Synthetic source ledger; no live accounts or financial writes.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const http=require('node:http'),fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../public');
(async()=>{
 const server=http.createServer(async(req,res)=>{try{const url=new URL(req.url,'http://local').pathname;res.setHeader('Content-Type',({'.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.ttf':'font/ttf'})[path.extname(url)]||'text/html');res.end(url==='/check'?'<html><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app"></div></body></html>':await fs.readFile(path.join(root,url)));}catch{res.writeHead(404);res.end();}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.CHROME_BIN,headless:true});
  for(const width of [1280,390]){
   const page=await browser.newPage({viewport:{width,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
   let summaryCalls=0,fail=false;
   const expense=(id,currency='INR',deleted=false)=>({id,currency,deleted,description:id,amount:100,date:'2026-11-11',payer:'alex',participants:['alex'],category:'Other',version:1,notes:''});
   const ledger={revision:'1:1',group:{id:'source',name:'Trip',currency:'INR',person_id:'alex',members:[{id:'alex',name:'Alex',active:true,joined:true}]},expenses:[expense('one'),expense('two','USD'),expense('removed','INR',true)],settlements:[{id:'payment',from:'alex',to:'other',amount:100,currency:'INR',date:'2026-11-11'}],totals:{INR:100,USD:100},balances:{INR:{alex:0},USD:{alex:0}},transfers:[],currencies:['INR','USD'],can_delete:false};
   await page.route('**/functions/v1/sharepenny',async route=>{
    const input=route.request().postDataJSON();let value,status=200;
    if(input.action==='summary'){summaryCalls++;value={totals:{INR:100},expense_count:1};await new Promise(r=>setTimeout(r,600));}
    else if(input.action==='ledger'){if(fail){status=503;value={error:'Temporarily unavailable',kind:'network'};fail=false;}else value=input.revision===ledger.revision?{unchanged:true,revision:ledger.revision}:structuredClone(ledger);}
    else throw new Error('Unexpected test action '+input.action);
    await route.fulfill({status,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify(value)});
   });
   await page.goto('http://127.0.0.1:'+server.address().port+'/check');
   await page.evaluate(async()=>{
    const {createSharePennyWorkspace}=await import('/js/sharepenny-view.js'),{workspace}=await import('/js/views.js'),{createTourDemo}=await import('/js/tour-demo.js');
    const demo=createTourDemo();demo.snapshot.trip.expense_provider='sharepenny';demo.snapshot.trip.maps_enabled=false;demo.snapshot.expenses=[];
    window.nativeCount=()=>{const template=document.createElement('template');template.innerHTML=workspace({...demo.snapshot,trip:{...demo.snapshot.trip,expense_provider:'elsewhere'},expenses:[{id:'one',base_minor:100,deleted:false},{id:'gone',base_minor:100,deleted:true}]},{tab:'itinerary',collapsed:new Set()},demo.user);return template.content.querySelector('[data-tab="expenses"] .badge-number').textContent;};
    const store={user:demo.user,client:{auth:{getSession:async()=>({data:{session:{access_token:'synthetic'}}})}}};
    const manager=createSharePennyWorkspace({getStore:()=>store,dialogs:{},refresh:()=>{},toast:()=>{}});let cleanup=()=>{};
    window.rebuild=tab=>{cleanup();app.innerHTML=workspace(demo.snapshot,{tab,collapsed:new Set()},demo.user);manager.fillTotals(app);if(tab==='expenses')cleanup=manager.mount(app.querySelector('[data-sharepenny-expenses]'),demo.snapshot);};
    window.stop=()=>manager.clear();rebuild('expenses');
   });
   await page.waitForFunction(()=>document.querySelector('[data-sharepenny-expense-count]').textContent==='2');
   await page.waitForTimeout(750);
   assert.equal(await page.locator('[data-sharepenny-expense-count]').textContent(),'2','An older summary cannot overwrite a newer ledger');
   assert.equal(await page.locator('[data-sharepenny-expense-option]').textContent(),'Expenses (2)');assert.equal(summaryCalls,1,'Total and both count displays share one summary request');
   ledger.expenses.push(expense('new'));ledger.revision='1:2';await page.evaluate(()=>dispatchEvent(new Event('focus')));
   await page.waitForFunction(()=>document.querySelector('[data-sharepenny-expense-count]').textContent==='3');
   ledger.expenses[0].deleted=true;ledger.revision='1:3';await page.evaluate(()=>dispatchEvent(new Event('focus')));
   await page.waitForFunction(()=>document.querySelector('[data-sharepenny-expense-count]').textContent==='2');
   ledger.expenses[0].deleted=false;ledger.revision='1:4';await page.evaluate(()=>dispatchEvent(new Event('focus')));
   await page.waitForFunction(()=>document.querySelector('[data-sharepenny-expense-count]').textContent==='3');
   fail=true;await page.evaluate(()=>dispatchEvent(new Event('focus')));await page.waitForFunction(()=>document.querySelector('[data-sp-sync-note]').textContent.includes('Could not refresh'));assert.equal(await page.locator('[data-sharepenny-expense-count]').textContent(),'3');
   await page.evaluate(()=>rebuild('itinerary'));await page.waitForFunction(()=>document.querySelector('[data-sharepenny-expense-count]').textContent==='3');assert.equal(await page.evaluate(()=>nativeCount()),'1');
   assert.deepEqual(errors,[]);await page.evaluate(()=>stop());await page.close();console.log('Expense counts passed at '+width+'px: mixed currencies, removed/restored records, stale summary, errors, remount, native counts.');
  }
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
