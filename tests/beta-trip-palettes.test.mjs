import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {tripPalettes,tripPaletteTokens} from '../beta/theme.js';

const source=(await readFile(new URL('../beta/scenery.css',import.meta.url),'utf8')).split('/* Trip workspace palette v2:')[1];
const rules=[...source.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([,selector,body])=>({selector:selector.trim(),tokens:Object.fromEntries([...body.matchAll(/--trip-([\w-]+):([^;}]+)/g)].map(([,name,value])=>[name,value.trim()]))}));
const rgb=hex=>[1,3,5].map(index=>parseInt(hex.slice(index,index+2),16));
const luminance=hex=>rgb(hex).map(value=>value/255).map(value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4).reduce((sum,value,index)=>sum+value*[.2126,.7152,.0722][index],0);
const contrast=(first,second)=>(Math.max(luminance(first),luminance(second))+.05)/(Math.min(luminance(first),luminance(second))+.05);
const glow=(surface,accent)=>'#'+rgb(surface).map((value,index)=>Math.round(value*.92+rgb(accent)[index]*.08).toString(16).padStart(2,'0')).join('');
const palette=(theme,mode)=>rules.find(rule=>rule.selector.includes(`.beta-trip-main[data-travel-theme=${theme}]`)&&rule.selector.includes('[data-appearance=dark]')===(mode==='dark'))?.tokens;

test('all nine trip palettes have AA body, muted, accent and semantic text on each surface',()=>{
  let checked=0,worst={ratio:Infinity};
  for(const theme of Object.keys(tripPalettes))for(const mode of ['light','dark']){
    const values=palette(theme,mode);assert.ok(values,`${theme} ${mode} CSS is present`);
    assert.deepEqual(values,tripPaletteTokens(theme,mode),'the overlay token API and actual stylesheet agree');
    const surfaces=[values.bg,values['bg-end'],values.card,values.secondary,glow(values.bg,values.glow),glow(values['bg-end'],values.glow)];
    for(const role of ['ink','muted','accent-text','danger-text','success-text','warning-text'])for(const surface of surfaces){
      const ratio=contrast(values[role],surface);checked++;
      assert.ok(ratio>=4.5,`${theme} ${mode} ${role} on ${surface}: ${ratio.toFixed(3)}:1`);
      if(ratio<worst.ratio)worst={theme,mode,role,ratio};
    }
    assert.ok(contrast(values['on-accent'],values.accent)>=4.5,`${theme} ${mode} primary button text`);
    if(mode==='dark'){
      assert.ok(luminance(values['bg-end'])<luminance(values.bg));
      assert.ok(luminance(values.bg)<luminance(values.card));
      assert.ok(luminance(values.card)<luminance(values.secondary));
    }
  }
  assert.equal(checked,648);assert.ok(worst.ratio>=4.5);
});

test('semantic colours stay constant across destinations and new tokens never target the html root',()=>{
  for(const mode of ['light','dark']){
    const first=palette('classic',mode);
    for(const theme of Object.keys(tripPalettes))for(const role of ['danger','success','warning','danger-text','success-text','warning-text'])assert.equal(palette(theme,mode)[role],first[role]);
  }
  for(const {selector,tokens} of rules.filter(rule=>Object.keys(rule.tokens).length)){
    assert.ok(!/^html[^ ]*\{?$/.test(selector),'tokens require a trip descendant');
    assert.ok(selector.includes('.beta-trip-main')||selector.includes('[data-beta-trip-theme]')||selector.includes('.beta-trip-frame'),'tokens stay on the trip or its owned overlays');
  }
});
