// One short desktop/mobile check with synthetic accounts; no provider or live data.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const http=require('node:http'),fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../public');
const fixture=`<!doctype html><html data-theme="dark"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/navigation.css"><link rel="stylesheet" href="/trip-library.css"><link rel="stylesheet" href="/refinement.css"><link rel="stylesheet" href="/notifications.css"></head><body><div id="app" class="journal-page"></div><script type="module">
import {header,footer} from '/js/views.js';import {createActivityNotifications,notificationsPage} from '/js/activity-notifications.js';
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';let user={id:A,name:'Alex Traveller',email:'alex@example.test'},callback;
let rows=[{id:'44444444-4444-4444-8444-444444444444',trip_id:null,category:'account',title:'Profile updated',body:'Your profile details were changed.',trip_name:'Your account',created_at:new Date().toISOString(),read_at:null},{id:'66666666-6666-4666-8666-666666666666',trip_id:'55555555-5555-4555-8555-555555555555',category:'expenses',title:'Expense updated',body:'Jamie updated an existing expense “Dinner”.',trip_name:'Winter in Dalhousie',created_at:new Date(Date.now()-10000).toISOString(),read_at:null}];
window.calls=[];window.prefs=new Map();const client={channel:()=>({on(kind,filter,fn){callback=fn;return this;},subscribe(){return this;}}),removeChannel:()=>{}};
const store={get authUser(){return user;},authClient:client,rpc:async(name,args={})=>{calls.push({name,args});if(name==='activity_push')return false;if(name==='activity_email_preferences'){const pref=prefs.get(user.id)||{available:true,enabled:false,categories:['account','trip','documents','expenses','settings']};if(typeof args.p_enabled==='boolean'){pref.enabled=args.p_enabled;pref.categories=args.p_categories;prefs.set(user.id,pref);}return structuredClone(pref);}if(args.p_mark_all)rows.forEach(r=>r.read_at=new Date().toISOString());else rows.forEach(r=>{if(args.p_read?.includes(r.id))r.read_at=new Date().toISOString();});return {unread:rows.filter(r=>!r.read_at).length,items:rows.filter(r=>!args.p_category||r.category===args.p_category)};}};
const centre=createActivityNotifications({getStore:()=>store,toast:()=>{}});window.redraw=()=>{app.innerHTML=header(user,false,'notifications')+notificationsPage()+footer();centre.mount();};window.changed=()=>callback();
window.changeAccount=()=>{user={id:B,name:'Other Traveller'};rows=[];redraw();};redraw();
</script></body></html>`;
(async()=>{
 const server=http.createServer(async(req,res)=>{try{const url=new URL(req.url,'http://local').pathname;if(url==='/check'){res.setHeader('Content-Type','text/html');res.end(fixture);return;}res.setHeader('Content-Type',({'.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.ttf':'font/ttf'})[path.extname(url)]||'text/plain');res.end(await fs.readFile(path.join(root,url)));}catch{res.writeHead(404);res.end();}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));let browser;
 try{browser=await chromium.launch({executablePath:process.env.CHROME_BIN,headless:true});
 for(const width of [1280,390]){
  const page=await browser.newPage({viewport:{width,height:980}}),errors=[];page.on('pageerror',error=>errors.push(error.message));await page.goto('http://127.0.0.1:'+server.address().port+'/check');
  await page.waitForSelector('[data-activity-email-form]',{state:'attached'});assert.equal(await page.locator('[name="email_enabled"]').isChecked(),false);
  assert.equal(await page.locator('[name="email_category"][value="documents"]').count(),0);
  await page.locator('.activity-email summary').click();await page.locator('[name="email_enabled"]').check();await page.locator('[name="email_category"][value="expenses"]').uncheck();
  await page.evaluate(()=>changed());await page.waitForTimeout(500);assert.equal(await page.locator('[name="email_enabled"]').isChecked(),true,'An incoming notification preserves unsaved preferences');assert.equal(await page.locator('[name="email_category"][value="expenses"]').isChecked(),false);
  await page.locator('[data-activity-email-save]').click();await page.waitForFunction(()=>calls.some(c=>c.name==='activity_email_preferences'&&c.args.p_enabled===true));
  assert.deepEqual(await page.evaluate(()=>calls.find(c=>c.name==='activity_email_preferences'&&c.args.p_enabled===true).args),{p_enabled:true,p_categories:['account','trip','settings']});
  await page.locator('[data-activity-category="account"]').click();await page.waitForFunction(()=>document.querySelectorAll('.activity-item').length===1);assert.equal(await page.locator('.activity-item a').getAttribute('href'),'/connections');
  await page.locator('[data-activity-category="expenses"]').click();await page.waitForFunction(()=>document.querySelector('.activity-item strong')?.textContent==='Expense updated');
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No horizontal overflow');
  await page.screenshot({path:'/private/tmp/elsewhere-major-email-'+width+'.png',animations:'disabled'});await page.evaluate(()=>document.documentElement.dataset.theme='light');
  await page.evaluate(()=>changeAccount());await page.waitForSelector('.activity-empty');await page.waitForSelector('[data-activity-email-form]',{state:'attached'});assert.equal(await page.locator('[name="email_enabled"]').isChecked(),false);assert.equal(await page.locator('.activity-item').count(),0);assert.deepEqual(errors,[]);
  await page.close();console.log('Notifications + email preferences passed at '+width+'px, both appearances, category routing, draft preservation and account isolation.');
 }
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
