import {config} from '../config.js';
import {loadScript} from './runtime.js';
import {authStorage} from './auth-storage.js';
import {escapeHtml as e} from './domain.js';
const $=id=>document.getElementById(id),n=value=>new Intl.NumberFormat('en-IN').format(Number(value)||0);
const stamp=value=>value&&Number.isFinite(Date.parse(value))?new Date(value).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}):'Not recorded';
const date=value=>new Date(value+'T12:00:00+05:30').toLocaleDateString('en-IN',{day:'numeric',month:'short',timeZone:'Asia/Kolkata'});
const label=key=>({trip_created:'Create a trip',trip_joined:'Join a trip',trip_edited:'Edit trip details',trip_deleted:'Delete a trip',itinerary_saved:'Save itinerary',place_saved:'Save places',stay_saved:'Add stays',transport_saved:'Add transport',visit_checked:'Mark visits',document_uploaded:'Upload documents',expense_saved:'Save built-in expenses',settlement_saved:'Record / update settlements',sharepenny_linked:'Link SharePenny',content_reset:'Reset trip content',checklist_saved:'Use checklist',itinerary_view:'View itinerary',places_view:'View places',documents_view:'View documents',expenses_view:'View expenses',people_view:'View people & settings',notifications_view:'Open notifications',map_view:'View map',ai_setup_view:'Open AI connections',ai_prompt_open:'Open Plan with AI',import_open:'Open itinerary import',ai_planning:'Plan through MCP',mcp_read:'Completed MCP tool calls',linked_expenses:'Linked expenses through MCP'}[key]||key.replaceAll('_',' '));
const table=(head,rows)=>`<div class="usage-table-wrap"><table class="usage-table"><thead><tr>${head.map(text=>`<th scope="col">${e(text)}</th>`).join('')}</tr></thead><tbody>${rows.map(cells=>`<tr>${cells.map(cell=>`<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const kpi=(title,value,note)=>`<article class="usage-kpi"><span>${e(title)}</span><strong>${n(value)}</strong><small>${e(note)}</small></article>`;
const bar=(title,value,total)=>`<div class="usage-bar-row"><div class="usage-bar-label"><span>${e(title)}</span><strong>${n(value)}${total!==undefined?' / '+n(total):''}</strong></div><div class="usage-bar"><span style="width:${Math.max(0,Math.min(100,total?value/total*100:0))}%"></span></div></div>`;
let client,report,userId='',visit=0,request=0,offset=0,total=0,accountRequest=0,detailRequest=0,searchTimer,loading=false;
const days=()=>Number($('usage-period').value);
async function rpc(name,args={}){const result=await client.rpc('ew_usage_'+name,args);if(result.error){if(result.error.code==='42501'){clear();$('usage-gate-message').textContent='This dashboard is restricted to the site owner.';}throw result.error;}return result.data;}
function clear(){visit++;request++;accountRequest++;detailRequest++;userId='';report=null;loading=false;$('usage-dashboard').hidden=true;$('usage-controls').hidden=true;$('usage-gate').hidden=false;$('usage-detail').close();for(const id of ['usage-accounts','usage-detail-content','usage-totals','usage-active','usage-activity-chart','usage-growth-chart','usage-sources','usage-opportunities','usage-adoption','usage-features','usage-connections','usage-devices','usage-coverage'])$(id).replaceChildren();}
function chart(rows,key,title){
 if(!rows?.length)return '<p class="usage-empty">No observations yet.</p>';
 const values=rows.map(row=>row.measured===false?null:Number(row[key])||0),max=Math.max(1,...values.filter(v=>v!==null)),w=480,h=185,left=27,top=14,bottom=150;
 const points=values.map((v,i)=>v===null?null:[left+i*(w-left-14)/Math.max(1,values.length-1),bottom-v/max*(bottom-top)]).filter(Boolean);
 const path=points.map(([x,y],i)=>(i?'L':'M')+x.toFixed(1)+','+y.toFixed(1)).join(' ');
 const ticks=[0,Math.floor((rows.length-1)/2),rows.length-1];
 return `<svg class="usage-chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="${e(title)}"><title>${e(title)}</title>${[0,.5,1].map(f=>`<line class="usage-chart-grid" x1="${left}" x2="${w-14}" y1="${bottom-f*(bottom-top)}" y2="${bottom-f*(bottom-top)}"/><text x="0" y="${bottom-f*(bottom-top)+3}">${n(Math.round(max*f))}</text>`).join('')}${points.length?`<path class="usage-chart-fill" d="${path} L${points.at(-1)[0]},${bottom} L${points[0][0]},${bottom} Z"/><path class="usage-chart-line" d="${path}"/>`:''}${points.length===1?`<circle cx="${points[0][0]}" cy="${points[0][1]}" r="3.5" fill="currentColor"/>`:""}${ticks.map(i=>`<text text-anchor="${i===0?'start':i===rows.length-1?'end':'middle'}" x="${left+i*(w-left-14)/Math.max(1,rows.length-1)}" y="175">${e(date(rows[i].day))}</text>`).join('')}</svg><details class="usage-chart-data"><summary>View chart data</summary>${table(['Date',title],rows.map((row,i)=>[e(date(row.day)),values[i]===null?'Not measured':n(values[i])]))}</details>`;
}
function charts(){if(!report)return;$('usage-activity-chart').innerHTML=chart(report.activity,$('usage-window').value,$('usage-window').selectedOptions[0].textContent);$('usage-growth-chart').innerHTML=chart(report.growth,$('usage-growth-mode').value,$('usage-growth-mode').selectedOptions[0].textContent);}
function draw(){
 const t=report.totals,a=report.active,all=t.accounts;
 $('usage-totals').innerHTML=kpi('Registered accounts',all,`${n(t.new7)} new in 7 days · ${n(t.new30)} in 30 days`)+kpi('Current trips',t.trips,`${n(t.archived)} archived · ${n(t.deleted_trips)} deleted`)+kpi('Stored documents',t.documents,`${(Number(t.document_bytes)/1048576).toFixed(1)} MB in uploaders’ Drive`)+kpi('SharePenny-linked trips',t.linked_trips,'Unique trips; counted once across travellers');
 $('usage-active').innerHTML=kpi('Daily active',a.dau,'Today · measured accounts')+kpi('Weekly active',a.wau,'Today and previous 6 days')+kpi('Monthly active',a.mau,'Today and previous 29 days')+kpi('Returning accounts',a.returning,`Active on 2+ days in this ${days()}-day period`);
 charts();const src=report.sources,measured=a.period_users;
 $('usage-sources').innerHTML=bar('Website only',src.website_only,measured)+bar('MCP only',src.mcp_only,measured)+bar('Website + MCP',src.both,measured)+`<p class="usage-chart-note">${n(measured)} measured accounts. Connected accounts without recorded activity are excluded.</p>`;
 const adoption=report.adoption||[];$('usage-adoption').innerHTML=adoption.map(row=>bar(row.feature,row.users,row.total)).join('');
 const low=[...adoption].sort((x,y)=>x.users-y.users).slice(0,3);
 $('usage-opportunities').innerHTML=low.map(row=>`<div class="usage-note"><strong>${e(row.feature)} · ${n(row.users)} of ${n(row.total)}</strong><p>${n(row.total-row.users)} accounts don’t currently have this configured. Check discoverability and ask users before treating this as a preference.</p></div>`).join('')+`<p class="usage-chart-note">${n(t.details_users)} accounts share individual activity; ${n(t.opted_out)} have opted out of optional counters.</p>`;
 $('usage-features').innerHTML=table(['Feature','Measured users','Events'],[...(report.features||[])].sort((x,y)=>y.users-x.users||y.events-x.events).map(row=>[e(label(row.feature)),n(row.users),n(row.events)]));
 $('usage-connections').innerHTML=(report.connections||[]).length?report.connections.map(row=>bar(row.provider,row.users,all)).join(''):'<p class="usage-empty">No active AI connections.</p>';
 $('usage-devices').innerHTML='<h2>Measured device reach</h2>'+(report.devices||[]).map(row=>bar(row.form,row.users,measured)).join('')+'<p class="usage-chart-note">An account can use more than one device type.</p>';
 $('usage-coverage').textContent=`Activity collection started ${stamp(report.started_at)}. Page views are optional browser signals; saves are recorded after database success. Named activity is available only after explicit opt-in. Missing/opted-out activity is unknown, not unused. Totals and configured-feature counts are current snapshots; the period applies to measured activity. Times use Asia/Kolkata. Updated ${stamp(report.generated_at)}.`;
}
async function refresh(){
 if(loading)return;const generation=visit,ticket=++request;loading=true;$('usage-refresh').disabled=true;$('usage-period').disabled=true;$('usage-status').textContent='Updating product analytics…';
 try{const result=await rpc('report',{p_days:days()});if(generation!==visit||ticket!==request)return;report=result;draw();$('usage-status').textContent='';$('usage-dashboard').hidden=false;}
 catch{$('usage-status').textContent='Analytics couldn’t load. Check your connection and select Refresh to retry.';}
 finally{if(generation===visit){loading=false;$('usage-refresh').disabled=false;$('usage-period').disabled=false;}}
}
const badge=(text,on)=>`<span class="usage-badge ${on?'usage-badge-on':''}">${e(text)} ${on?'on':'off'}</span>`;
async function accounts(){
 const generation=visit,ticket=++accountRequest;$('usage-accounts').setAttribute('aria-busy','true');$('usage-accounts-status').textContent='Loading accounts…';
 try{
  const data=await rpc('accounts',{p_search:$('usage-search').value.trim(),p_filter:$('usage-account-filter').value,p_offset:offset});if(generation!==visit||ticket!==accountRequest)return;
  total=data.total;$('usage-accounts-status').textContent=`${n(total)} matching accounts`;
  $('usage-accounts').innerHTML=data.items.length?table(['Account','Registered / last sign-in','Trips / files','Configured features','Measured activity',''],data.items.map(row=>[
   `<strong>${e(row.name)}</strong><small>${e(row.email||'No email')}</small>`,`${e(stamp(row.registered_at))}<small>Sign-in: ${e(stamp(row.signed_in_at))}</small>`,`${n(row.trips)} trips<small>${n(row.documents)} files uploaded</small>`,
   `<div class="usage-badges">${badge('Alerts',row.notifications)}${badge('Email',row.email_updates)}${badge('SharePenny',row.sharepenny)}${(row.ai||[]).map(ai=>`<span class="usage-badge usage-badge-on">${e(ai)}</span>`).join('')}</div>`,
   row.details_enabled?`${row.last_activity?e(stamp(row.last_activity)):'Not observed yet'}<small>${n(row.active_days7)} active days in 7 · ${e((row.sources||[]).join(' + ')||'No source observed')}</small>`:`<span>${row.usage_enabled?'Individual activity not shared':'Optional statistics off'}</span>`,
   `<button type="button" class="btn secondary sm" data-user="${e(row.id)}">Details</button>`])):'<p class="usage-empty">No accounts match these filters.</p>';
  $('usage-page-number').textContent=total?`${offset+1}–${Math.min(offset+30,total)} of ${n(total)}`:'0 accounts';$('usage-prev').disabled=offset===0;$('usage-next').disabled=offset+30>=total;
  for(const button of $('usage-accounts').querySelectorAll('[data-user]'))button.onclick=()=>detail(button.dataset.user);
 }catch{if(generation===visit&&ticket===accountRequest)$('usage-accounts-status').textContent='Accounts couldn’t load. Try Refresh again.';}
 finally{if(ticket===accountRequest)$('usage-accounts').removeAttribute('aria-busy');}
}
async function detail(id){
 const generation=visit,ticket=++detailRequest;$('usage-detail-content').textContent='Loading account…';if(!$('usage-detail').open)$('usage-detail').showModal();
 try{
  const data=await rpc('account',{p_user:id,p_days:days()});if(generation!==visit||ticket!==detailRequest)return;const a=data.account;
  $('usage-detail-content').innerHTML=`<h3>${e(a.name)}</h3><p>${e(a.email||'No email')}</p><div class="usage-detail-stats">${[['Registered',stamp(a.registered_at)],['Last sign-in',stamp(a.signed_in_at)],['Current trips',n(a.trips)],['Uploaded files',n(a.documents)],['Browser alerts',a.notifications?'Subscription enabled':'No enabled subscription'],['Optional email',a.email_updates?'Enabled':'Off'],['AI connections',(a.ai||[]).join(', ')||'None'],['SharePenny',a.sharepenny?`Connected · ${n(a.linked_trips)} linked trips`:'Not connected']].map(([key,value])=>`<div><small>${e(key)}</small><strong>${e(value)}</strong></div>`).join('')}</div><h3>Individual activity · ${days()} days</h3>${!a.details_enabled?'<p>This person hasn’t shared individual activity. Their optional aggregate activity is not joined to this account. Configuration above is operational account data.</p>':data.activity.length?table(['Date','Source','Feature','Events'],data.activity.map(row=>[e(date(row.day)),e(row.source==='mcp'?'MCP':'Website'),e(label(row.feature)),n(row.n)])):'<p>Individual sharing is enabled, but no activity has been received yet.</p>'}`;
 }catch{if(generation===visit&&ticket===detailRequest)$('usage-detail-content').textContent='Account details couldn’t load. Close this and try again.';}
}
function tab(name){for(const button of document.querySelectorAll('[data-tab]'))button.setAttribute('aria-selected',String(button.dataset.tab===name));for(const panel of document.querySelectorAll('[data-section]'))panel.hidden=panel.dataset.section!==name;if(name==='users')void accounts();}
async function start(){
 clear();const generation=visit;$('usage-gate-message').textContent='Checking your account…';$('usage-signin').hidden=true;
 try{
  const result=await client.auth.getUser();if(generation!==visit)return;
  if(!result.data?.user){$('usage-gate-message').textContent='Sign in with the owner’s Google account. Every report and account lookup checks your identity.';$('usage-signin').hidden=false;return;}
  if(!await rpc('owner')){if(generation!==visit)return;$('usage-gate-message').textContent='This dashboard is restricted to the site owner.';$('usage-signin').textContent='Choose another Google account';$('usage-signin').hidden=false;return;}
  if(generation!==visit)return;userId=result.data.user.id;$('usage-gate').hidden=true;$('usage-controls').hidden=false;await refresh();
 }catch{if(generation===visit){$('usage-gate-message').textContent='The dashboard couldn’t verify access. Check your connection and reload to retry.';$('usage-signin').hidden=false;}}
}
$('usage-refresh').onclick=()=>{void refresh();if(document.querySelector('[data-tab="users"]').getAttribute('aria-selected')==='true')void accounts();};
$('usage-period').onchange=()=>{void refresh();};$('usage-window').onchange=charts;$('usage-growth-mode').onchange=charts;
for(const button of document.querySelectorAll('[data-tab]'))button.onclick=()=>tab(button.dataset.tab);
$('usage-search').oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{offset=0;void accounts();},300);};$('usage-account-filter').onchange=()=>{offset=0;void accounts();};
$('usage-prev').onclick=()=>{offset=Math.max(0,offset-30);void accounts();};$('usage-next').onclick=()=>{offset+=30;void accounts();};$('usage-detail-close').onclick=()=>{detailRequest++;$('usage-detail').close();};
$('usage-signin').onclick=async()=>{try{const {error}=await client.auth.signInWithOAuth({provider:'google',options:{redirectTo:location.origin+'/usage',queryParams:{prompt:'select_account'}}});if(error)throw error;}catch{$('usage-gate-message').textContent='Sign-in couldn’t start. Please retry.';}};
try{
 await loadScript('/vendor/supabase-js/supabase.js');client=globalThis.supabase.createClient(config.supabaseUrl,config.supabasePublishableKey,{auth:{flowType:'pkce',persistSession:true,detectSessionInUrl:true,storage:authStorage(localStorage,()=>{})}});
 client.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||userId&&session?.user?.id!==userId){clear();setTimeout(()=>void start(),0);}});await start();
}catch{$('usage-gate-message').textContent='Analytics are temporarily unavailable. Reload while connected to try again.';}
