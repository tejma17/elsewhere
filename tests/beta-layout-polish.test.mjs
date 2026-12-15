import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {transform} from 'esbuild';
import {fullWidthPocketGround} from '../beta/pocket-layout-polish.js';
import {pocketThemeGround} from '../beta/pocket-scenery.js';
import {layoutPolishHooks} from '../scripts/package-layout-polish-beta.mjs';

test('every theme has multiple filled full-width terrain layers, without enlarging objects',()=>{
 for(const theme of ['classic','tropical','alpine','urban','woodland','desert','countryside','heritage','winter']){
  const html=pocketThemeGround(theme),bank=html.match(/<svg class="pocket-ground-bank"[^>]*>([\s\S]*?)<\/svg>/)?.[1];
  assert(html.includes('data-pocket-panorama'));assert(bank);
  assert((bank.match(/<path\b/g)||[]).length>=2);
  assert(!bank.includes('class="trees"'));
  assert.equal(fullWidthPocketGround(html),html);
  assert.equal((html.match(/>elsewhere</g)||[]).length,1);
 }
});
test('the isolated package adds only the three validated presentation calls',()=>{
 const source=`\nfunction itinerary(e, t, state, user) {\n  return e.classList.add("pocket-itinerary"), e.querySelectorAll(".journal-day-list>.day"), e;\n}\nfunction mount(e) {\n  e.closest?.("dialog")?.classList.add("pocket-detail-modal"), e.querySelector('.modal-actions>[data-action="close-modal"]')?.remove();\n}\nfunction ground(e) {\n  return \`<div class="beta-theme-ground pocket-theme-ground"><svg class="pocket-ground-bank"></svg></div>\`;\n}\nconst unrelated="Keep notifications, weather, sharing and Home";`;
 const patched=layoutPolishHooks(source);
 assert(patched.includes('refinePocketLayout(e)'));assert(patched.includes('sectionPocketDetails(e)'));assert(patched.includes('fullWidthPocketGround(`'));
 assert(patched.includes('const unrelated="Keep notifications, weather, sharing and Home"'));
 const restored=patched.replace(', __elsewhereLayoutPolish.refinePocketLayout(e)','').replace('\n  __elsewhereLayoutPolish.sectionPocketDetails(e);','').replace('return __elsewhereLayoutPolish.fullWidthPocketGround(`','return `').replace('</div>`);','</div>`;');
 assert.equal(restored,source);
 assert.throws(()=>layoutPolishHooks(patched),/without the layout extension/);
 assert.throws(()=>layoutPolishHooks(source.replace('pocket-itinerary','changed-itinerary')),/hook changed/);
});
test('presentation CSS stays scoped, responsive and valid',async()=>{
 const css=await readFile(new URL('../beta/pocket-layout-polish.css',import.meta.url),'utf8');
 assert.equal((await transform(css,{loader:'css',target:'es2022',minify:true})).warnings.length,0);
 assert(css.includes('@container itinerary-tools (min-width:640px)'));
 assert(!/position:fixed|animation:/.test(css));
 assert(!/(?:^|[},])\s*body\s*\{/.test(css),'page treatments must stay under the app theme selectors');
});
