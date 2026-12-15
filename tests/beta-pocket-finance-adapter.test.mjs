import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {betaSharePennyPresentation} from '../beta/build-finance.mjs';
import {refinePocketSettlementView} from '../beta/pocket-finance.js';
import {transform} from 'esbuild';

const source=await readFile(new URL('../public/js/sharepenny-view.js',import.meta.url),'utf8');

test('Pocket SharePenny adapter paints after the source DOM with the current source-owned ledger and currency',()=>{
 const transformed=betaSharePennyPresentation(source,'/beta/finance.js');
 assert.match(transformed,/import \{refinePocketSharePennyFinance\} from "\/beta\/pocket-finance\.js"/);
 const closure=transformed.match(/const content=html=>\{updateLiveContent\(root,html\);refinePocketSharePennyFinance\(root,ledger,currency\);\};/)?.[0];
 assert.ok(closure,'each source content paint must call the Pocket adapter after its DOM patch');
 const calls=[],root={},ledger={totals:{INR:5000,USD:1234},balances:{USD:{person:-617}},group:{person_id:'person'}};
 const content=Function('updateLiveContent','refinePocketSharePennyFinance','root','ledger','currency',`${closure}return content;`)(
  (target,html)=>{assert.equal(target,root);calls.push(['paint',html]);},
  (target,actual,currency)=>{assert.equal(target,root);assert.equal(actual,ledger);assert.equal(currency,'USD');calls.push(['refine',currency]);},
  root,ledger,'USD');
 content('<section>current expense view</section>');
 assert.deepEqual(calls,[['paint','<section>current expense view</section>'],['refine','USD']]);
 assert.equal(ledger.balances.USD.person,-617);
});

test('explicit Pocket module paths are safely quoted and obsolete source paint contracts fail closed',()=>{
 const path="/owner's beta/pocket-finance.js";
 const transformed=betaSharePennyPresentation(source,'/beta/finance.js',path);
 assert.ok(transformed.includes(`from ${JSON.stringify(path)};`));
 assert.throws(()=>betaSharePennyPresentation(source.replace('const content=html=>updateLiveContent(root,html);','const content=html=>otherPainter(root,html);'),'/beta/finance.js'),/Beta finance adapter needs review: const content/);
});

test('the adapter retains source expense edits, settlement permissions, cache and stale version handling',()=>{
 const transformed=betaSharePennyPresentation(source,'/beta/finance.js');
 for(const contract of [
  "if(action==='expense')return expense(snapshot,button.dataset.id?ledger.expenses.find(x=>x.id===button.dataset.id):null);",
  "if(action==='transfer')return settlement(snapshot,ledger.transfers.filter(t=>t.currency===currency)[Number(button.dataset.index)]);",
  "if(betaWorkspace()&&!canRecordSharePennyTransfer(g.person_id,data))throw new Error('You can record only a payment involving you.');",
  "if(!ledger.can_delete||!['expenses','settlements'].includes(kind))return toast('Only a trip and SharePenny admin can review this removal.',true);",
  "if(error.kind!=='conflict'||!current())throw error;",
  'rememberLedger(ledger)',
  "if(cached&&cached.until>Date.now()&&cached.group===snapshot.trip.sharepenny_group_id)ledger=cached.value;"
 ]) {
  assert.ok(source.includes(contract),`source financial contract changed: ${contract}`);
  assert.ok(transformed.includes(contract),`presentation must preserve financial contract: ${contract}`);
 }
});

test('SharePenny Settlements uses the existing selected tab and transfer actions',()=>{
 const transformed=betaSharePennyPresentation(source,'/beta/finance.js');
 assert.match(transformed,/\['history','History'\],\['settlements','Settlements'\]/);
 assert.ok(transformed.includes("if(action==='tab'){tab=button.dataset.tab;"));
 assert.ok(transformed.includes('${sharePennyBalances(ledger,c,transfers)}'));
 assert.ok(transformed.includes("if(action==='transfer')return settlement(snapshot,ledger.transfers.filter(t=>t.currency===currency)[Number(button.dataset.index)]);"));
 assert.throws(()=>betaSharePennyPresentation(source.replace("['history','History']","['history','Activity']"),'/beta/finance.js'),/Beta finance adapter needs review/);
});

// A small source-node fixture checks that view adaptation moves no financial
// data or controls: the existing source aside is retained, or removed intact.
function sourceLayout(){
 const payments={recordAction:'settle',from:'me',to:'friend',minor:1250};
 const classes=new Set(),ledger={kind:'ledger'},aside={kind:'balances',payments};
 const layout={classList:{add:name=>classes.add(name)},children:[ledger,aside],querySelector(selector){return this.children.find(node=>node.kind===(selector===':scope>div'?'ledger':'balances'))||null;}};
 for(const node of layout.children)node.remove=()=>{layout.children=layout.children.filter(child=>child!==node);};
 return {root:{dataset:{},querySelectorAll:selector=>selector==='.expense-layout'?[layout]:[]},layout,ledger,aside,classes,payments};
}

test('balances and settle up appear only in Settlements without recreating source controls',()=>{
 const view=sourceLayout(),paymentBefore=JSON.stringify(view.payments);
 refinePocketSettlementView(view.root,'settlements');
 assert.equal(view.root.dataset.pocketFinanceView,'settlements');
 assert.deepEqual(view.layout.children,[view.aside]);
 assert.equal(view.layout.children[0].payments,view.payments);
 assert.equal(JSON.stringify(view.payments),paymentBefore);
 assert.ok(view.classes.has('pocket-expense-layout'));assert.ok(view.classes.has('pocket-settlements-layout'));
 // Refinement after another live paint remains safe and does not duplicate UI.
 refinePocketSettlementView(view.root,'settlements');assert.deepEqual(view.layout.children,[view.aside]);
 for(const selected of ['overview','charts','stories','history']){
  const other=sourceLayout();refinePocketSettlementView(other.root,selected);
  assert.deepEqual(other.layout.children,[other.ledger],selected+' must not contain balances or transfers');
  assert.equal(other.root.dataset.pocketFinanceView,selected);
 }
});

test('finance panels use the same available width with equal settlement columns',async()=>{
 const css=await readFile(new URL('../beta/pocket-finance.css',import.meta.url),'utf8');
 const compiled=await transform(css,{loader:'css',minify:true,target:'es2022'});
 assert.equal(compiled.warnings.length,0);
 assert.match(css,/\.pocket-expense-layout\{display:block;width:100%;min-width:0\}/);
 assert.match(css,/\.pocket-settlements-layout>aside\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
 assert.match(css,/@media\(max-width:760px\)\{\s*html[^\n]+\.pocket-settlements-layout>aside\{grid-template-columns:minmax\(0,1fr\)/);
 assert.doesNotMatch(css,/grid-template-columns:minmax\(0,1\.6fr\) minmax\(250px,1fr\)/);
});
