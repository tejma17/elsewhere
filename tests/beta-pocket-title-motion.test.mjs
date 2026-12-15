import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {transform} from 'esbuild';
import {pocketTitleFrame} from '../beta/pocket-title-motion.js';

const geometry={x:18,y:140,targetX:56,targetY:18,targetScale:16/28};
test('Pocket title follows its natural hero position before gliding to the action bar',()=>{
 assert.deepEqual(pocketTitleFrame(geometry,0),{progress:0,x:18,y:140,scale:1});
 const halfway=pocketTitleFrame(geometry,80); // The anchor is at 60px, the local midpoint.
 assert.equal(halfway.progress,.5);assert.equal(halfway.x,37);assert.equal(halfway.y,39);
 assert.equal(halfway.scale,(1+16/28)/2);
 const arrived=pocketTitleFrame(geometry,116);
 assert.deepEqual(arrived,{progress:1,x:56,y:18,scale:16/28});
 assert.deepEqual(pocketTitleFrame(geometry,2000),arrived);
});

test('the visible title is continuous at both ends and reduced motion switches immediately',()=>{
 const before=pocketTitleFrame(geometry,44),after=pocketTitleFrame(geometry,44.01);
 assert.equal(before.progress,0);assert(after.progress>0);assert(Math.abs(after.x-before.x)<.001);
 const almost=pocketTitleFrame(geometry,115.99),end=pocketTitleFrame(geometry,116);
 assert(Math.abs(almost.y-end.y)<.001);assert(Math.abs(almost.scale-end.scale)<.00001);
 assert.equal(pocketTitleFrame(geometry,79,{reducedMotion:true}).progress,0);
 assert.equal(pocketTitleFrame(geometry,80,{reducedMotion:true}).progress,1);
});

test('the title waits below the iPhone safe area and settles inside the padded action bar',()=>{
 const safe={...geometry,y:geometry.y+47,topInset:47,targetY:65};
 assert.equal(pocketTitleFrame(safe,0).progress,0);
 assert.equal(pocketTitleFrame(safe,79,{reducedMotion:true}).progress,0);
 assert.equal(pocketTitleFrame(safe,80,{reducedMotion:true}).progress,1);
 const pose=pocketTitleFrame(safe,1000);assert.equal(pose.y,65);assert.equal(pose.progress,1);
});

test('Pocket title CSS keeps the semantic anchor and avoids a crossfade handoff',async()=>{
 const css=await readFile(new URL('../beta/pocket-title-motion.css',import.meta.url),'utf8');
 assert.match(css,/#trip-name\{color:transparent;text-shadow:none;opacity:1\}/);
 assert.match(css,/\.pocket-moving-title\{position:fixed;/);
 assert.match(css,/\.beta-trip-actionbar>strong\{visibility:hidden;opacity:0\}/);
 assert.equal((await transform(css,{loader:'css',target:'es2022',minify:true})).warnings.length,0);
});

test('named banner capture includes the real hero title and suppresses its floating copy only for the glide',async()=>{
 const source=await readFile(new URL('../beta/pocket-title-motion.css',import.meta.url),'utf8'),css=(await transform(source,{loader:'css',minify:true,target:'es2022'})).code;
 const capture='html[data-journey-beta][data-pocket-beta][data-beta-trip-glide]';
 assert.ok(css.includes(capture+' #app .beta-trip-main[data-pocket-title-active] #trip-name{color:var(--p-ink);text-shadow:none}'));
 assert.ok(css.includes(capture+' #app .pocket-moving-title{visibility:hidden}'));
 assert.ok(css.indexOf(capture)>css.indexOf('#trip-name{color:#0000'),'capture override follows the normal transparent anchor');
 assert.doesNotMatch(css,/html\[data-beta-trip-transition\][^{]*\.pocket-moving-title/,'root-only closing keeps its visible sticky title');
});
