import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {betaFormPresentationSource} from '../beta/build-form-presentation.mjs';
import {betaDialogNavigationSource} from '../beta/build-dialog-navigation.mjs';
import {editorKind} from '../beta/pocket-forms.js';
import {bundlePocket} from '../scripts/package-journey-beta.mjs';

const form=(names,selectors=[])=>({elements:Object.assign(names.map(name=>({name})),{namedItem:name=>names.includes(name)?{name}:null}),querySelector:selector=>selectors.includes(selector)||(selector.startsWith('input[name]')&&names.length)?{}:null});

test('read-only views and destructive confirmations stay out of editor presentation',()=>{
 assert.equal(editorKind(form(['title']),{title:'Place details',submit:false}),null);
 for(const title of ['Delete trip?','Remove this visit?','Reset itinerary?','Clear all trip content','Leave this trip?','Reverse settlement?','Unlink SharePenny?'])assert.equal(editorKind(form(['name']),{title,submit:true}),null,title);
 assert.equal(editorKind(form(['confirm_reset','name']),{title:'Start again',submit:true}),null);
 assert.equal(editorKind(form(['amount','payer_id']),{title:'Add expense',submit:true}),'expense');
 assert.equal(editorKind(form(['due_date','reminder']),{title:'Edit task',submit:true}),'checklist');
});

test('presentation runs before lifecycle capture and original initialization, retaining submit and permissions',async()=>{
 const source=await readFile(new URL('../public/js/dialogs.js',import.meta.url),'utf8');
 const adapted=betaFormPresentationSource(betaDialogNavigationSource(source,'/beta/dialog-navigation.js'),'/beta/pocket-forms.js');
 const mount=adapted.indexOf('const disposePocketEditor='),capture=adapted.indexOf('pocketDialogs.mounted();'),initialize=adapted.indexOf('onMount?.(form);');
 assert(mount>0&&mount<capture&&capture<initialize);
 assert.match(adapted,/cleanup=\(\)=>\{disposePocketEditor\(\);originalEditorCleanup\(\);\}/);
 assert.match(adapted,/const result = await submit\?\.\(form\)/);
 assert.match(adapted,/applyTripRoleControls\(form,ctx\.snapshot\(\),ctx\.store\.user\)/);
 assert.doesNotMatch(source,/mountPocketEditor|pocket-form-section/);
 assert.throws(()=>betaFormPresentationSource('changed upstream source','/beta/pocket-forms.js'),/needs review/);
});

test('editor presentation is included only in the private beta bundle',async()=>{
 const [beta,publicApp]=await Promise.all([bundlePocket(),bundlePocket({live:true})]);
 assert.match(beta,/pocket-editor-context/);
 assert.doesNotMatch(publicApp,/pocket-editor-context|pocket-form-heading-/);
});
