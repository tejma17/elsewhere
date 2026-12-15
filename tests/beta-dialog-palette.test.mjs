import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {applyDialogTripTheme} from '../public/js/dialog-theme.js';
import {clearLegacyDialogPalette} from '../beta/dialog-palette.js';

test('Pocket removes the actual public root-palette snapshot without clearing layout or scoped tokens',()=>{
 const savedDocument=globalThis.document,savedComputed=globalThis.getComputedStyle;
 const values=new Map([['width','320px'],['transform','translateY(6px)'],['--p-accent','trip-accent'],['--custom-document-width','280px']]);
 const dialog={dataset:{betaTripTheme:'winter'},style:{setProperty:(key,value)=>values.set(key,value),removeProperty:key=>values.delete(key)},toggleAttribute(){}};
 try{
  let workspace={dataset:{travelTheme:'winter'},hasAttribute:()=>false};
  globalThis.document={documentElement:{hasAttribute:()=>true},querySelector:()=>workspace};
  globalThis.getComputedStyle=()=>({getPropertyValue:key=>'root:'+key});
  applyDialogTripTheme(dialog);
  assert.equal(values.get('--paper'),'root:--paper');assert.equal(values.get('--theme-accent'),'root:--theme-accent');assert.equal(values.get('--white'),'var(--paper)');
  clearLegacyDialogPalette(dialog);
  assert.deepEqual([...values],[['width','320px'],['transform','translateY(6px)'],['--p-accent','trip-accent'],['--custom-document-width','280px']]);
  assert.equal(dialog.dataset.betaTripTheme,'winter','palette cleanup does not choose or change the trip scope');
  workspace=null;delete dialog.dataset.betaTripTheme;
  applyDialogTripTheme(dialog);assert.equal(values.get('--theme-accent'),'root:--theme-accent');
  clearLegacyDialogPalette(dialog);
  assert.equal(values.has('--theme-accent'),false);assert.equal(values.has('--paper'),false);assert.equal(dialog.dataset.betaTripTheme,undefined,'account dialogs can inherit the site scope again');
  clearLegacyDialogPalette(dialog);assert.equal(values.get('transform'),'translateY(6px)','repeated updates preserve geometry');
 }finally{globalThis.document=savedDocument;globalThis.getComputedStyle=savedComputed;}
});

test('the beta modal observer clears inline snapshots after assigning trip/account scope and before profile early return',async()=>{
 const source=await readFile(new URL('../beta/runtime.js',import.meta.url),'utf8');
 const scope=source.indexOf('syncTripOverlayTheme();',source.indexOf('const accountDialog='));
 const clear=source.indexOf('clearLegacyDialogPalette(modal);',scope),profile=source.indexOf('if(!profile)return;',scope);
 assert(scope>0&&clear>scope&&profile>clear,'every shared modal must clear snapshots, including upload and account sheets');
 assert.doesNotThrow(()=>clearLegacyDialogPalette(null));assert.doesNotThrow(()=>clearLegacyDialogPalette({}));
});
