// Browser timing regression; every account and trip response is synthetic.
// Run against a local static server with PERF_BACKGROUND=1; PERF_TRIP=1 checks direct links.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs');const assert=require('node:assert/strict');
const base=process.env.TEST_URL||'http://127.0.0.1:4173';
const user={id:'11111111-1111-4111-8111-111111111111',email:'synthetic@example.test',aud:'authenticated',role:'authenticated',app_metadata:{provider:'google',providers:['google']},user_metadata:{full_name:'Synthetic Traveller'},identities:[{provider:'google'}]};
const exp=Math.floor(Date.now()/1000)+3600,enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),access=enc({alg:'HS256',typ:'JWT'})+'.'+enc({sub:user.id,aud:'authenticated',role:'authenticated',exp})+'.synthetic';
const start=new Date(Date.now()+86400000).toISOString().slice(0,10),end=new Date(Date.now()+3*86400000).toISOString().slice(0,10),trip={id:'22222222-2222-4222-8222-222222222222',name:'Startup performance trip',destinations:'Hampi',start_date:start,end_date:end,timezone:'Asia/Kolkata',currency:'INR',tags:[],banner:{},version:1,updated_at:new Date().toISOString(),maps_enabled:false,expense_provider:'elsewhere',my_role:'admin',archived:false};
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{})});
 const context=await browser.newContext({ignoreHTTPSErrors:true,serviceWorkers:'block',viewport:{width:1365,height:900}});
 await context.addInitScript(({user,access,exp})=>{localStorage.setItem('sb-startup-test-auth-token',JSON.stringify({access_token:access,refresh_token:'synthetic-refresh',expires_at:exp,expires_in:3600,token_type:'bearer',user}));localStorage.setItem('elsewhere:tour:v3:account:'+user.id+':site',JSON.stringify({status:'skipped'}));window.__ready=[];new MutationObserver(()=>{for(const [name,selector] of [['shell','.topbar'],['trip','.home-featured-trip,.trip-card'],['workspace','#trip-title']])if(!window.__ready.some(x=>x.name===name)&&document.querySelector(selector))window.__ready.push({name,ms:Math.round(performance.now())});}).observe(document,{childList:true,subtree:true});},{user,access,exp});
 const started=Date.now(),page=await context.newPage(),errors=[],calls=[];page.on('pageerror',e=>errors.push(e.message));const pending=new Set();page.on('request',r=>pending.add(r.url()));page.on('requestfinished',r=>pending.delete(r.url()));page.on('requestfailed',r=>pending.delete(r.url()));
 await page.route(base+'/config.js',r=>r.fulfill({contentType:'text/javascript',body:'export const config={supabaseUrl:"https://startup-test.supabase.co",supabasePublishableKey:"synthetic",geoapifyKey:""};'}));
 await page.route('https://startup-test.supabase.co/**',async r=>{
  const url=new URL(r.request().url()),headers={'access-control-allow-origin':base,'access-control-allow-headers':'authorization,apikey,content-type,x-client-info,x-supabase-api-version','access-control-allow-methods':'GET,POST,OPTIONS'};
  const send=body=>r.fulfill({contentType:'application/json',headers,body:JSON.stringify(body)});
  if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers});calls.push({path:url.pathname,ms:Date.now()-started});
  if(url.pathname==='/auth/v1/user')return send(user);
  if(url.pathname==='/functions/v1/drive'){await new Promise(x=>setTimeout(x,2400));return send({connected:true});}
  if(url.pathname.endsWith('/ew_my_profile')){await new Promise(x=>setTimeout(x,1300));return send({id:user.id,display_name:'Synthetic Traveller',version:1,avatar_path:''});}
  if(url.pathname==='/rest/v1/trips'){await new Promise(x=>setTimeout(x,250));return send((r.request().headers()['accept']||'').includes('application/vnd.pgrst.object+json')?trip:[trip]);}
  if(url.pathname.endsWith('/ew_trip_totals'))return send({[trip.id]:'0'});
  if(url.pathname.endsWith('/ew_my_trip_roles'))return send({[trip.id]:'admin'});
  if(url.pathname.includes('join_requests')){await new Promise(x=>setTimeout(x,1600));return send([]);}
  if(url.pathname.endsWith('/ew_snapshot')){await new Promise(x=>setTimeout(x,900));return send({trip,participants:[{user_id:user.id,display_name:user.user_metadata.full_name,active:true,role:'admin'}],days:[],places:[],entries:[],transports:[],documents:[],document_links:[],expenses:[],settlements:[],history:[],requests:[],guests:[],checklist:[]});}
  return send([]);
 });
 try{
  await page.goto(base+(process.env.PERF_TRIP?'/trips/'+trip.id:'/'),{waitUntil:'domcontentloaded'});
  await page.locator(process.env.PERF_TRIP?'#trip-title':'.home-featured-trip').waitFor({timeout:12000});
  const measured=await page.evaluate(()=>({ready:window.__ready,paints:performance.getEntriesByType('paint').map(x=>({name:x.name,ms:Math.round(x.startTime)})),resources:performance.getEntriesByType('resource').length}));
  const target=measured.ready.find(x=>x.name===(process.env.PERF_TRIP?'workspace':'trip'));assert(target&&target.ms<2000, 'The first useful screen exceeded two seconds');assert.deepEqual(errors,[]);
  if(process.env.PERF_TRIP){assert.equal(await page.locator('#trip-title').textContent(),trip.name);assert.equal(await page.locator('[data-action=add-entry]').count(),0,'Preview must not expose editing before the full snapshot');}
  if(process.env.PERF_BACKGROUND){await page.waitForResponse(r=>r.url().includes('/functions/v1/drive'),{timeout:10000});await page.waitForTimeout(100);}
  console.log(JSON.stringify({label:process.env.PERF_LABEL||'startup',...measured,errors,calls},null,2));
  if(process.env.PERF_REPORT)fs.writeFileSync(process.env.PERF_REPORT,JSON.stringify({...measured,errors,calls},null,2));
 }catch(e){console.log('Startup check failed:',e.message);console.log(JSON.stringify({errors,calls,pending:[...pending],state:await page.evaluate(()=>({sdk:!!window.supabase,ready:document.readyState,boot:document.documentElement.dataset.bootPage,resources:performance.getEntriesByType('resource').length})).catch(()=>null),body:(await page.locator('body').innerText()).slice(0,1200)},null,2));throw e;}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
