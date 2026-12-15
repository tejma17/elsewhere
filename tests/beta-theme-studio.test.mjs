import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {STUDIO_THEMES,STUDIO_COLORS,normalizeHex,cssColorHex,sanitizeDraft,readDraft,hexToHsv,hsvToHex,wheelColor,contrastRatio} from '../beta/theme-studio-colors.js';

test('picker accepts solid hex colours and rejects CSS injection or malformed drafts',()=>{
 assert.equal(normalizeHex('ABC'),'#aabbcc');assert.equal(normalizeHex('#12A4ff'),'#12a4ff');
 for(const value of ['',null,'#12345','red','url(https://invalid.test)','#123456;display:none'])assert.equal(normalizeHex(value),null);
 assert.deepEqual(sanitizeDraft({winter:{page:'#abc',accent:'#123456; color:red',extra:'#fff'},unknown:{page:'#fff'}}),{winter:{page:'#aabbcc'}});
 assert.deepEqual(readDraft({getItem:()=>'{broken'}),{});assert.deepEqual(readDraft({getItem:()=>{throw Error('blocked');}}),{});
 assert.equal(cssColorHex('rgb(41, 60, 80)'),'#293c50');assert.equal(cssColorHex('#fff'),'#ffffff');assert.equal(cssColorHex('rgba(0, 0, 0, 0.5)'),null);
});
test('wheel and hex values stay in sync through dark, grey, saturated and wraparound colours',()=>{
 for(const hex of ['#293c50','#ffffff','#000000','#777777','#ff0000','#00ff00','#0000ff','#b1e8e3','#f0d6ba'])assert.equal(hsvToHex(hexToHsv(hex)),hex);
 assert.equal(hsvToHex({h:720,s:1,v:1}),'#ff0000');
 assert.equal(hsvToHex(wheelColor(100,0,100,1)),'#ff0000');
 assert.equal(hsvToHex(wheelColor(0,0,100,.5)),'#808080');
 assert.equal(wheelColor(200,0,100).s,1,'pointer outside wheel clamps saturation');
 assert.ok(Math.abs(contrastRatio('#000000','#ffffff')-21)<.001);
 assert.equal(contrastRatio('#293c50','#293c50'),1);
});
test('studio is an isolated route using beta renderers and runtime defaults with no app controls',async()=>{
 const read=file=>readFile(new URL('../'+file,import.meta.url),'utf8');
 const [studio,preview,packager,shell,css]=await Promise.all(['beta/theme-studio.js','beta/theme-studio-preview.js','scripts/package-journey-beta.mjs','beta/pocket-shell.js','beta/theme-studio.css'].map(read));
 assert.equal(STUDIO_THEMES.length,9);assert.equal(STUDIO_COLORS.length,7);
 assert.match(studio,/getComputedStyle\(probe\)/,'defaults are read from the shipping dark stylesheet');
 assert.match(studio,/sandbox="allow-same-origin"/,'preview has no script or form permission');
 assert.match(studio,/iframe title="Live mobile theme preview"/);
 assert.match(preview,/import \{header,workspace\} from '\.\/views\.js'/);
 assert.doesNotMatch(preview,/createStore|fetch\(|\.rpc\(|\.subscribe\(/);
 assert.doesNotMatch(shell,/studio/,'no studio controls inside the app');
 assert.match(packager,/theme-studio-router/);assert.match(packager,/else import\(/,'normal app boot is unchanged');
 assert.doesNotMatch(studio,/setItem\(['"]theme|dataset\.theme\s*=/,'editing cannot change normal appearance preferences');
 assert.match(css,/html\[data-theme-studio\]/);
 assert.match(studio,/JSON\.stringify\(\{version:1,mode:'dark',palettes\}/,'export contains only palette choices');
});
