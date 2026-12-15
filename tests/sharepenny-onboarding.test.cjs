// Joining screens with synthetic accounts only; OAuth pop-up and API are mocked.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');const assert=require('node:assert/strict');
const styles=[...require('node:fs').readFileSync(require('node:path').join(__dirname,'../public/index.html'),'utf8').matchAll(/<link[^>]*rel="stylesheet"[^>]*>/g)].map(match=>match[0]).join('')+'<link rel="stylesheet" href="/sharepenny.css">';
const base=process.env.TEST_URL||'http://127.0.0.1:4198';
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN});
 try{
  for(const scenario of (process.env.SCENARIO?[process.env.SCENARIO]:['connect','skip','joined','guest'])){
   const context=await browser.newContext({viewport:{width:scenario==='connect'?1365:390,height:900},serviceWorkers:'block'}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   let connected=scenario==='joined',joined=connected,starts=0,joins=0,calls=0;
   await page.route(base+'/_joining-check',r=>r.fulfill({contentType:'text/html',body:'<html data-theme="dark"><head>'+styles+'</head><body><div id="frame" class="trip-page"></div><dialog id="modal"></dialog><div id="toasts"></div></body></html>'}));
   await page.route('**/functions/v1/sharepenny',async r=>{
    calls++;const input=r.request().postDataJSON();let result;
    if(input.action==='sync_people')result={state:joined?'joined':'ready',connected,joined,can_include:true,group_name:'Mountain trip',person_id:'same-person',issues:[]};
    else if(input.action==='start_connection'){starts++;result={id:'request',url:'https://sharepenny.web.app/connect?request=request&challenge=synthetic'};}
    else if(input.action==='connection_status')result={status:'approved'};
    else if(input.action==='claim_connection'){connected=true;result={connected:true};}
    else if(input.action==='join_group'){assert(connected);joins++;joined=true;result={joined:true};}
    else throw Error('Joining must not read financial records: '+input.action);
    await r.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(result)});
   });
   await page.goto(base+'/_joining-check');
   await page.evaluate(async scenario=>{
    const {createSharePennyOnboarding}=await import('/js/sharepenny-onboarding.js'),{createDialogs}=await import('/js/dialogs.js'),{header,workspace}=await import('/js/views.js');
    const store={user:{id:'traveller',name:'Taylor',display_name:'Taylor',email:'synthetic@example.test'},guest:scenario==='guest',client:{auth:{getSession:async()=>({data:{session:{access_token:'synthetic'}}})}}};
    const snapshot={trip:{id:'trip',name:'Mountain trip',destinations:'Hampi',currency:'INR',start_date:'2026-11-10',end_date:'2026-11-11',timezone:'Asia/Kolkata',tags:[],banner:{},maps_enabled:false,expense_provider:'sharepenny'},participants:[{user_id:'traveller',display_name:'Taylor',active:true,role:'user'}],entries:[],places:[],days:[],checklist:[],documents:[],document_links:[],expenses:[],settlements:[],requests:[],guests:[],transports:[],history:[]};
    document.querySelector('#frame').innerHTML='<div id="app" class="trip-page">'+header(store.user,false,'trip')+workspace(snapshot,{tab:'itinerary',collapsed:new Set(),expandedDays:new Set(),tripReturn:'/trips'},store.user)+'</div>';
    if(document.querySelector('header [data-sharepenny-membership]'))throw Error('Joining prompt must be inside the trip, outside the site navigation');
    window.tripRefreshes=0;window.reviewCount=0;
    const dialogs=createDialogs({store,snapshot:()=>snapshot,refresh:()=>window.tripRefreshes++,toast:console.log}),onboarding=createSharePennyOnboarding({getStore:()=>store,dialogs,toast:console.log,reviewPeople:async()=>window.reviewCount++});
    const root=document.querySelector('[data-sharepenny-membership]');if(!root)throw Error('Trip joining placeholder is missing');
    window.remountJoining=()=>onboarding.mount(root,snapshot);window.remountJoining();
    window.open=()=>({opener:null,closed:false,location:{replace(){}},close(){this.closed=true;}});
    document.addEventListener('click',event=>{if(event.target.closest('[data-action="close-modal"]'))document.querySelector('#modal').close();});
   },scenario);
   if(scenario==='connect'||scenario==='skip'){
    await page.locator('[data-sp-join]').waitFor();assert.equal(await page.locator('#modal').evaluate(el=>el.open),false,'Do not jump straight into a dialog');assert.equal(starts,0);
    await page.waitForFunction(()=>document.querySelector('#modal').open,{timeout:6500});
    assert((await page.locator('#modal').innerText()).includes('If you are new, this creates your SharePenny account'));assert.equal(starts,0,'No account is created or connected automatically');
    if(scenario==='connect'){
     await page.locator('#modal button[type="submit"]').click();await page.waitForFunction(()=>!document.querySelector('#modal').open&&document.querySelector('[data-sharepenny-membership]').hidden);
     assert.equal(starts,1);assert.equal(joins,1);assert.equal(await page.evaluate(()=>window.tripRefreshes),0);
    }else{
     await page.getByRole('button',{name:'Cancel',exact:true}).click();await page.waitForTimeout(100);await page.evaluate(()=>window.remountJoining());await page.waitForTimeout(2500);assert.equal(await page.locator('#modal').evaluate(el=>el.open),false);assert.equal(starts,0);assert.equal(joins,0);assert(await page.locator('[data-sp-join]').isVisible());
    }
   }else{
    await page.waitForTimeout(2500);assert.equal(await page.locator('#modal').evaluate(el=>el.open),false);assert(await page.locator('[data-sharepenny-membership]').evaluate(el=>el.hidden));if(scenario==='guest')assert.equal(calls,0);
   }
   assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,JSON.stringify(await page.evaluate(()=>[...document.querySelectorAll('body *')].filter(el=>el.getBoundingClientRect().right>innerWidth+1).slice(0,8).map(el=>({tag:el.tagName,id:el.id,class:el.className,width:el.getBoundingClientRect().width,text:el.textContent?.slice(0,50)})))));
   console.log('Joining screen passed: '+scenario);await context.close();
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
