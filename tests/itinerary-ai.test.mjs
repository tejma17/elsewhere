import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {aiPlanningRoute} from '../public/js/ai-launch.js';
import {patchItineraryAI} from '../scripts/package-itinerary-ai-update.mjs';

test('AI planning distinguishes confirmed disconnection from unavailable grants',()=>{
 for(const result of [{status:'guest'},{status:'ready',hasGrants:false}])assert.equal(aiPlanningRoute(result),'prompt');
 assert.equal(aiPlanningRoute({status:'ready',hasGrants:true,providers:[]}),'connected');
 for(const result of [{status:'unavailable'},{status:'loading'}])assert.equal(aiPlanningRoute(result),'choice');
});

test('the actual AI dialog routes once, retains trip context and ignores dismissed requests',async()=>{
 const source=await readFile(new URL('../public/js/dialogs.js',import.meta.url),'utf8');
 const body=source.slice(source.indexOf('  function planWithAi('),source.indexOf('  function quickPlan('));
 for(const [result,expected]of [[{status:'ready',hasGrants:false},'prompt'],[{status:'guest'},'prompt'],[{status:'ready',hasGrants:true,providers:[]},'connected'],[{status:'unavailable',providers:[]},'choice']]){
  for(const [newTrip,connected]of [[false,true],[true,true],[false,false]]){
   let promptCalls=0,newCalls=0,reads=0,removed=0,launches=0,selectedTrip;
   const choice={isConnected:connected,setAttribute(){}},manual={click(){this.onclick();},closest(){return{remove(){removed++;}}}},heading={};
   const form={querySelector:s=>s==='[data-ai-method="manual"]'?manual:s==='[data-mcp-choice]'?choice:heading};
   const trip={id:'private-trip'},ctx={store:{user:{id:'owner'}},snapshot:()=>({trip})};
   const create=new Function('ctx','present','trip','quickPlan','icon','aiPlanningPrompt','connectedAiProviders','connectedAiOptions','config','bindAiLaunch','bindAiConnect','aiPlanningRoute',`return (${body});`);
   const plan=create(ctx,options=>options.onMount(form),()=>newCalls++,flag=>{assert.equal(flag,true);promptCalls++;},()=>'',value=>{selectedTrip=value;return 'short prompt';},async()=>{reads++;return result;},()=>'<p>Connected options</p>',{},()=>launches++,()=>{},aiPlanningRoute);
   plan({newTrip});await new Promise(setImmediate);
   assert.equal(reads,1);assert.equal(selectedTrip,newTrip?null:trip);
   assert.equal(promptCalls,connected&&expected==='prompt'&&!newTrip?1:0);
   assert.equal(newCalls,connected&&expected==='prompt'&&newTrip?1:0);
   assert.equal(removed,connected&&expected==='connected'?1:0);
   assert.equal(launches,connected&&expected!=='prompt'?1:0);
  }
 }
});

test('the release patch adds two guarded calls and refuses changed or repeated hooks',()=>{
 const source=`function itinerary(root,snapshot){root.classList.add("pocket-itinerary");return before(root),root;}
 function plan(){return present({body:"Checking your AI connections",onMount:form=>{form.querySelector('[data-ai-method="manual"]').onclick=()=>manual();let choice=form.querySelector('[data-mcp-choice]');connections().then(result=>{if(!choice.isConnected)return;render(result);});}});}`;
 const patched=patchItineraryAI(source);assert.equal(patched.proof.guardedInsertions,2);
 assert(patched.source.includes('refineItineraryAI(root,snapshot)'));assert(patched.source.includes('aiPlanningRoute(result)'));
 assert(patched.source.includes('before(root)'));assert(patched.source.includes('render(result)'));
 assert.throws(()=>patchItineraryAI(patched.source),/already installed/);
 assert.throws(()=>patchItineraryAI(source.replace('pocket-itinerary','unknown')),/hook changed/);
});
