import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {patchChecklistPrivacy} from '../scripts/package-checklist-refresh.mjs';
import {normalizeChecklistItem} from '../public/js/checklist.js';
import {validDate,localDateTime} from '../public/js/domain.js';
test('release adapter fails closed against an unknown beta',()=>assert.throws(()=>patchChecklistPrivacy('function unknown(){}'),/baseline needs review/));
test('published-bundle normalizer retains privacy just like the source, and rejects invalid visibility',{skip:!process.env.CHECKLIST_BASELINE_JS},async()=>{
 const original=await readFile(process.env.CHECKLIST_BASELINE_JS,'utf8'),{source}=patchChecklistPrivacy(original);
 assert.throws(()=>patchChecklistPrivacy(source),/baseline needs review/);
 const start=source.lastIndexOf('\nfunction ',source.indexOf('Give this checklist item a name.'))+1,end=source.indexOf('\n}',start)+2;
 const implementation=source.slice(start,end),name=implementation.match(/^function (\w+)/)[1];
 const normalize=runInNewContext(implementation+';'+name,{xs:[['high','High'],['normal','Normal'],['low','Low']],je:validDate,vt:localDateTime,Intl});
 for(const item of [{title:'Pack'}, {title:'My gift',private:true},{title:'Shared task',private:false}])assert.deepEqual(JSON.parse(JSON.stringify(normalize(item))),normalizeChecklistItem(item));
 assert.throws(()=>normalize({title:'Task',private:'true'}),/who can see/);
});
