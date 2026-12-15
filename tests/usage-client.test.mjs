import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {webcrypto} from 'node:crypto';
const source=await readFile(new URL('../public/js/usage.js',import.meta.url),'utf8');
async function fixture({enabled=true,details=true,privacy={}}={}){
 const calls=[],saved=new Map(),signals={onLine:true,userAgent:'Android',...privacy};let account='one';
 const pref={enabled,details,owner:false},client={rpc:async(name,args)=>{calls.push({name,args});if(name==='ew_usage_preferences'){if(args?.p_enabled!==undefined)pref.enabled=args.p_enabled;if(args?.p_details!==undefined)pref.details=args.p_details;return {data:{...pref}};}return {data:{received:args.p_events.length}};},auth:{getSession:async()=>({data:{session:{user:{id:account}}}})}};
 const doc={hidden:false,querySelectorAll:()=>[],addEventListener(){}};
 const context=vm.createContext({navigator:signals,document:doc,window:{addEventListener(){},requestIdleCallback:true},requestIdleCallback:fn=>fn(),setTimeout:()=>1,clearTimeout(){},localStorage:{getItem:key=>saved.get(key),setItem:(key,value)=>saved.set(key,value)},crypto:webcrypto,Date,Event});
 vm.runInContext(source.replaceAll('export ', '')+'\nglobalThis.create=createUsage;',context);
 const usage=context.create({getStore:()=>({user:{id:account},client})});usage.page('dashboard');await new Promise(setImmediate);await new Promise(setImmediate);
 return {calls,pref,usage,context,signals,setAccount:value=>{account=value;}};
}
test('existing account-linked counters enable once on connection',async()=>{
 const f=await fixture({enabled:false,details:false}),preferences=f.calls.filter(call=>call.name==='ew_usage_preferences');
 assert.equal(preferences.length,2);assert.equal(preferences[1].args.p_enabled,true);assert.equal(preferences[1].args.p_details,true);assert.equal(f.pref.details,true);
 const batch=f.calls.find(call=>call.name==='ew_usage_record');assert.ok(batch);assert.ok(batch.args.p_events.some(row=>row.feature==='home_view'));
});
test('ordinary enabled accounts incur no preference write and send only allowlisted counter fields',async()=>{
 const f=await fixture(),preferences=f.calls.filter(call=>call.name==='ew_usage_preferences');assert.equal(preferences.length,1);assert.equal(Object.keys(preferences[0].args).length,0);
 const batch=f.calls.find(call=>call.name==='ew_usage_record');assert.equal(batch.args.p_form,'mobile');
 for(const event of batch.args.p_events)assert.equal(Object.keys(event).sort().join(','),'at,feature,id');
});
test('browser privacy signals still suppress basic and account-linked collection',async()=>{
 for(const privacy of [{globalPrivacyControl:true},{doNotTrack:'1'}]){
  const f=await fixture({privacy});assert.equal(f.pref.enabled,false);assert.equal(f.calls.some(call=>call.name==='ew_usage_record'),false);assert.equal(f.calls.some(call=>call.args?.p_enabled===true),false);
 }
});
test('profile has fixed account information and no activity privacy controls',async()=>{
 const dialogs=await readFile(new URL('../public/js/dialogs.js',import.meta.url),'utf8');
 const profile=dialogs.slice(dialogs.indexOf('async function profile()'),dialogs.indexOf('function moveEntry('));
 assert.match(profile,/<dl class="profile-account-info">/);assert.doesNotMatch(profile,/usagePreferences|bindUsage|field\("Name"|field\("Email"|val\(form, "display_name"\)/);assert.match(profile,/const name = user.name/);
});
