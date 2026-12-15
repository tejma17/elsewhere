// Synthetic rosters only; no real accounts, sign-in or financial writes.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const http=require('node:http'),fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../public'),types={'.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.ttf':'font/ttf'};
(async()=>{
 const server=http.createServer(async(req,res)=>{try{const file=new URL(req.url,'http://local').pathname;res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');res.end(await fs.readFile(path.join(root,file)));}catch{res.statusCode=404;res.end();}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN});
  for(const width of [1280,900,390]){
   const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',reducedMotion:'reduce'}),page=await context.newPage(),errors=[],writes=[];
   page.on('pageerror',error=>errors.push(error.message));
   const members=[{id:'alex',name:'Alex',active:true,joined:true},{id:'jamie',name:'Jamie',active:true,joined:true},{id:'riley',name:'Riley',active:true,joined:true},{id:'taylor',name:'Taylor',active:true,joined:false},{id:'only-source',name:'Source-only friend',active:true,joined:true}];
   const preview={group:{id:'source',name:'Dalhousie',currency:'INR',version:8,members},trip_version:2,people:[{user_id:'owner',name:'Alex',person_id:'alex',saved_person_id:'alex',verified_person_id:'alex'},{user_id:'member',name:'Jamie',person_id:'jamie',saved_person_id:'jamie',verified_person_id:null},{user_id:'late',name:'Riley',person_id:null,saved_person_id:null,verified_person_id:null},{user_id:'named',name:'Taylor',person_id:'taylor',saved_person_id:'taylor',verified_person_id:null},{user_id:'new',name:'New traveller',person_id:null,saved_person_id:null,verified_person_id:null}],reserved_people:{owner:'alex',member:'jamie',named:'taylor'},has_native_expenses:true};
   await page.route(base+'/_matching',r=>r.fulfill({contentType:'text/html',body:'<html data-theme="dark"><head><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/sharepenny.css"><link rel="stylesheet" href="/trip-themes.css"></head><body><div id="app" class="trip-page"><main class="workspace" data-travel-theme="alpine" data-trip-illustrated="true"></main></div><dialog id="modal"></dialog></body></html>'}));
   await page.route('**/functions/v1/sharepenny',async r=>{
    const input=r.request().postDataJSON();
    assert(['preview_link','link_group','transfer_match'].includes(input.action));
    if(input.action!=='preview_link')writes.push(input);
    if(input.action==='transfer_match'){
     const person=preview.people.find(p=>p.user_id===input.user_id);
     assert.equal(input.from_user_id,person.transfer_from_user_id);
     assert.equal(input.person_id,person.verified_person_id);
     assert.equal(input.confirm,true);
     assert.equal(input.trip_version,preview.trip_version);
     assert.equal(input.group_version,preview.group.version);
     delete preview.reserved_people[input.from_user_id];
     delete person.transfer_from_user_id;
     person.saved_person_id=input.person_id;
     preview.reserved_people[input.user_id]=input.person_id;
     preview.group.version++;
    }
    const result=input.action==='preview_link'?preview:input.action==='transfer_match'?{transferred:true}:{linked:true};
    await r.fulfill({contentType:'application/json',body:JSON.stringify(result)});
   });
   await page.goto(base+'/_matching');
   await page.evaluate(async()=>{
    const {createSharePennyWorkspace}=await import('/js/sharepenny-view.js'),{createDialogs}=await import('/js/dialogs.js');
    const store={user:{id:'owner'},client:{auth:{getSession:async()=>({data:{session:{access_token:'synthetic'}}})}}},snapshot={trip:{id:'trip',expense_provider:'sharepenny',sharepenny_group_id:'source'},participants:[{user_id:'owner',active:true,role:'admin'}]};
    window.refreshCount=0;const dialogs=createDialogs({store,snapshot:()=>snapshot,refresh:()=>refreshCount++,toast:()=>{}});
    window.matchingWorkspace=createSharePennyWorkspace({getStore:()=>store,dialogs,refresh:()=>refreshCount++,toast:()=>{}});
    window.snapshot=snapshot;
    const {participantAvatars}=await import('/js/views.js');
    document.querySelector('main.workspace').innerHTML='<div class="workspace-title"><h1>Dalhousie</h1><div class="tool-actions">'+participantAvatars(['Alex','Jamie','Taylor','Sam','Aditya'].map(display_name=>({display_name,active:true})))+'</div></div>';
    await matchingWorkspace.reviewPeople(snapshot,'source');
   });
   await page.locator('.sp-matches').waitFor();
   assert.equal(await page.locator('.trip-party-avatars .avatar').count(),5);assert(['flex','inline-flex'].includes(await page.locator('.trip-party-avatars').evaluate(el=>getComputedStyle(el).display)));
   assert.equal(await page.locator('[name="match_member"]').inputValue(),'jamie','Existing joined match remains selected without a new account connection');
   assert.equal(await page.locator('[name="match_late"]').inputValue(),'later','An already-joined same-name person is never defaulted to new');
   assert.equal(await page.locator('[name="match_named"]').inputValue(),'taylor');
   assert.equal(await page.locator('[name="match_new"]').inputValue(),'new');
   assert.equal(await page.getByText('Use this SharePenny group for trip expenses.',{exact:true}).count(),0,'Link confirmation is only for the initial link');
   assert.equal(await page.locator('#modal .sp-warning').count(),0);
   assert.equal(await page.locator('#modal').getAttribute('data-travel-theme'),'alpine');
   await page.locator('[name="match_late"]').selectOption('new');
   assert(await page.locator('[name="duplicate_late"]').isVisible());assert(await page.locator('[name="duplicate_late"]').evaluate(el=>el.required));
   await page.locator('#modal button[type="submit"]').click();assert.equal(writes.length,0,'Creating a separate same-name person requires confirmation');
   await page.locator('[name="match_late"]').selectOption('later');
   await page.locator('[name="match_member"]').selectOption('later');assert(await page.locator('[name="remap_member"]').isVisible());
   await page.locator('[name="match_member"]').selectOption('jamie');assert.equal(await page.locator('[name="remap_member"]').isVisible(),false);
   await page.locator('.sp-other-people summary').click();assert(await page.locator('.sp-other-people li').filter({hasText:'Source-only friend'}).isVisible());
   assert(await page.locator('#modal').evaluate(el=>el.scrollWidth<=el.clientWidth));
   await page.screenshot({path:'/private/tmp/elsewhere-people-matching-'+width+'.png',animations:'disabled'});
   await page.locator('#modal button[type="submit"]').click();await page.waitForFunction(()=>!document.querySelector('#modal').open);
   assert.equal(writes.length,1);assert.deepEqual(writes[0].matches,{owner:'alex',member:'jamie',late:'later',named:'taylor',new:'new'});assert.deepEqual(writes[0].separate_people,[]);assert.deepEqual(writes[0].confirm_remap,[]);assert.equal(await page.evaluate(()=>refreshCount),1);
   const cases=await page.evaluate(async()=>{
    const {matchingRows,matchingBody}=await import('/js/sharepenny-matching.js');
    const group={members:[{id:'one',name:'Sam',active:true,joined:false},{id:'two',name:'Sam',active:true,joined:false},{id:'old',name:'Pat',active:true,joined:false}]};
    const people=[{user_id:'first',name:'Sam',saved_person_id:null},{user_id:'next',name:'Pat',saved_person_id:null}];
    const rows=matchingRows({group,people,reserved_people:{departed:'old'}});
    return {ambiguous:rows[0].selected,reserved:rows[1].available.some(p=>p.id==='old'),initial:matchingBody({group,people},false).includes('Use this SharePenny group for trip expenses.'),twins:matchingRows({group:{members:[]},people:[{user_id:'x',name:'Same'},{user_id:'y',name:'Same'}]}).map(p=>({selected:p.selected,duplicate:p.duplicateName}))};
   });
   assert.deepEqual(cases,{ambiguous:'later',reserved:false,initial:true,twins:[{selected:'later',duplicate:true},{selected:'later',duplicate:true}]});assert.deepEqual(errors,[]);
   // A bad historical match can be released without leaving the form stuck.
   preview.people.find(p=>p.user_id==='member').saved_person_id='alex';preview.people.find(p=>p.user_id==='member').person_id='alex';preview.reserved_people.member='alex';
   await page.evaluate(()=>matchingWorkspace.reviewPeople(snapshot,'source'));
   assert(await page.locator('#modal button[type="submit"]').isDisabled());
   await page.locator('[name="match_member"]').selectOption('later');
   assert.equal(await page.locator('#modal button[type="submit"]').isDisabled(),false);
   await page.locator('[name="remap_member"]').check();
   await page.locator('#modal button[type="submit"]').click();await page.waitForFunction(()=>!document.querySelector('#modal').open);
   assert.equal(writes.length,2);assert.deepEqual(writes[1].confirm_remap,['member']);assert.deepEqual(errors,[]);
   // A person who already joined SharePenny is selectable without creating another person.
   preview.people.find(p=>p.user_id==='member').saved_person_id='jamie';preview.people.find(p=>p.user_id==='member').person_id='jamie';preview.reserved_people.member='jamie';
   await page.evaluate(()=>matchingWorkspace.reviewPeople(snapshot,'source'));
   await page.locator('[name="match_late"]').selectOption('riley');
   assert(await page.locator('[name="joined_late"]').isVisible());
   await page.locator('#modal button[type="submit"]').click();assert.equal(writes.length,2);
   await page.locator('[name="joined_late"]').check();await page.locator('#modal button[type="submit"]').click();await page.waitForFunction(()=>!document.querySelector('#modal').open);
   assert.equal(writes.length,3);assert.equal(writes[2].matches.late,'riley');assert.deepEqual(writes[2].confirm_joined,['late']);assert.deepEqual(errors,[]);
   const late=preview.people.find(p=>p.user_id==='late');
   Object.assign(late,{person_id:'riley',verified_person_id:'riley',transfer_from_user_id:'former'});
   preview.reserved_people.former='riley';
   await page.evaluate(()=>matchingWorkspace.reviewPeople(snapshot,'source'));
   const transfer=page.getByText('Transfer match',{exact:true});
   const confirm=page.getByRole('button',{name:'Confirm transfer'});
   assert(await page.getByText('This verified SharePenny person is still matched to an inactive Elsewhere account.').isVisible());
   assert(await page.locator('#modal button[type="submit"]').isDisabled());
   await transfer.click();
   assert(await confirm.isVisible());
   assert.equal(writes.length,3,'Opening the transfer confirmation does not write.');
   await transfer.click();
   assert.equal(await confirm.isVisible(),false);
   await transfer.click();
   assert(await page.locator('#modal').evaluate(el=>el.scrollWidth<=el.clientWidth));
   await confirm.click();
   await transfer.waitFor({state:'detached'});
   assert.equal(writes.length,4);
   assert.equal(writes[3].action,'transfer_match');
   assert.equal(writes[3].user_id,'late');
   assert.equal(await page.locator('#modal button[type="submit"]').isDisabled(),false);
   assert(await page.getByText('Riley · Account verified',{exact:true}).isVisible());
   assert.deepEqual(errors,[]);
   await context.close();console.log('Matching flow passed at '+width+'px: retained matches, late joining, named people, duplicate confirmation, remap confirmation, source-only roster, theme, access acknowledgement and responsive layout.');
  }
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
