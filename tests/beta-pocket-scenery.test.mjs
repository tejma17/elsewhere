import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {transform} from 'esbuild';
import {groundScene,dayScene} from '../beta/theme-scenes.js';
import {pocketSceneTheme,pocketCover,pocketThemeGround,pocketThemeDayArt,pocketThemeAtmosphere} from '../beta/pocket-scenery.js';

const paths=svg=>[...svg.matchAll(/<path\b[^>]*\bd="([^"]+)"/g)].map(match=>match[1]);

test('real trip scenery reuses every approved Pocket ground and chapter path',()=>{
 for(const theme of ['winter','alpine','tropical','heritage']){
  const ground=pocketThemeGround(theme),original=groundScene(theme);
  assert.deepEqual(paths(ground).slice(0,paths(original).length),paths(original));
  assert.deepEqual(paths(pocketThemeDayArt(theme)),paths(dayScene(theme)));
  assert.equal((ground.match(/>elsewhere</g)||[]).length,1);
  assert.doesNotMatch(ground,/<(?:img|image)\b|waypoint|logo/);
  assert.match(ground,/class="pocket-ground-bank"[^>]+preserveAspectRatio="none"/);
 }
 assert.equal(pocketThemeAtmosphere(),'');
});

test('all existing theme values retain an approved composition and a local cover',()=>{
 const expected={winter:'winter',alpine:'alpine',woodland:'alpine',countryside:'alpine',classic:'tropical',tropical:'tropical',heritage:'heritage',desert:'heritage',urban:'heritage'};
 for(const [theme,composition] of Object.entries(expected)){
  assert.equal(pocketSceneTheme(theme),composition);
  assert.match(pocketThemeGround(theme),new RegExp(`data-pocket-scene="${composition}"`));
  assert.match(pocketCover(theme).small,/^\/beta-assets\/assets\/(?:himalayan-morning|islands|heritage-morning)-small\.jpg$/);
 }
 assert.equal(pocketSceneTheme('<script>'),'winter');
});

test('Pocket scenery remains in flow and its light/dark palettes parse without legacy assets',async()=>{
 const css=await readFile(new URL('../beta/pocket-scenery.css',import.meta.url),'utf8');
 assert.match(css,/\.pocket-theme-ground\{[^}]*position:relative;[^}]*width:100%;max-width:none;/);
 assert.doesNotMatch(css,/position:fixed|position:sticky|animation:/);
 for(const theme of ['winter','alpine','tropical','heritage'])assert.match(css,new RegExp(`\\[data-theme=dark\\] \\[data-pocket-scene=${theme}\\]`));
 assert.equal((await transform(css,{loader:'css',target:'es2022',minify:true})).warnings.length,0);
 const module=await readFile(new URL('../beta/pocket-scenery.js',import.meta.url),'utf8');
 assert.doesNotMatch(module,/from ['"][^'"]*(?:data|trip-library|sample-trips|journey-canvas)[^'"]*['"]/);
 const views=await readFile(new URL('../beta/views.js',import.meta.url),'utf8');
 assert.doesNotMatch(views,/from ['"][^'"]*journey-canvas[^'"]*['"]|from ['"]\.\/theme\.js['"]/);
});
