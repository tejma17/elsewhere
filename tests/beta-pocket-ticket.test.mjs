import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {transform} from 'esbuild';
import {linkedTicketSnapshot,linkedTicketFixture} from './fixtures/beta-pocket-linked-ticket.mjs';

test('the connected-ticket DOM fixture uses real connection, visit and booking identifiers',()=>{
 const before=JSON.stringify(linkedTicketSnapshot),html=linkedTicketFixture();
 assert.match(html,/class="day-route"><article class="transport-connector transport-compact/);
 assert.match(html,/data-transport="connection"/);
 assert.match(html,/Old Delhi Railway Station/);assert.match(html,/The Hosteller, Amritsar/);
 assert.match(html,/15:15/);assert.match(html,/20:45/);
 assert.match(html,/data-action="open-document" data-id="train-file"/);
 assert.match(html,/aria-label="Open Vande Bharat tickets\.pdf"/);
 assert.match(html,/data-action="edit-transport" data-id="connection"/);
 assert.match(linkedTicketFixture({connectionClass:true}),/class="connection transport-connector/);
 assert.equal(JSON.stringify(linkedTicketSnapshot),before);
});

test('Pocket fully resets both legacy mask layers instead of intersecting inherited half-width images',async()=>{
 const css=await readFile(new URL('../beta/pocket-itinerary.css',import.meta.url),'utf8');
 const rule=css.match(/\.day-route>\.pocket-ticket\{([^}]+)\}/)?.[1];assert(rule);
 for(const property of ['mask','-webkit-mask']){
  const value=rule.split(';').find(part=>part.startsWith(property+':'));assert(value,`${property} must reset the shorthand`);
  assert.equal((value.match(/center\/100% 100% no-repeat/g)||[]).length,2);
  assert(!value.includes('51%'));
 }
 assert.match(rule,/(?:^|;)mask-composite:intersect;/);
 assert.match(rule,/(?:^|;)-webkit-mask-composite:source-in;/);
 assert.equal((await transform(css,{loader:'css',target:'es2022',minify:true})).warnings.length,0);
});
