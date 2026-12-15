import test from 'node:test';
import assert from 'node:assert/strict';
import {coverPhotoPalette,inheritPocketCoverContrast,mountPocketCoverContrast,preparePocketCover} from '../beta/pocket-cover-contrast.js';

const luminance=rgb=>rgb.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
test('bright snow uses dark ink and a dark forest uses light ink, independently of any trip theme',()=>{
 const snow=coverPhotoPalette([235,244,250,255]),forest=coverPhotoPalette([23,58,49,255]);
 assert.equal(snow.tone,'dark');assert.equal(forest.tone,'light');
 for(const palette of [snow,forest,coverPhotoPalette([120,120,120,255])]){
  const a=luminance(palette.base),b=luminance(palette.tone==='dark'?[20,38,45]:[255,255,255]);
  assert((Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5);
 }
});
test('transparent pixels never bias the palette and unreadable images retain the neutral fallback',()=>{
 assert.equal(coverPhotoPalette([]),null);assert.equal(coverPhotoPalette([255,255,255,0]),null);
 assert.deepEqual(coverPhotoPalette([0,0,0,0,220,230,240,255]),coverPhotoPalette([220,230,240,255]));
});

const card=(id='trip',cover='photo')=>{
 const values=new Map();return {dataset:{betaTripId:id,betaCoverKey:cover},style:{setProperty:(key,value)=>values.set(key,value),getPropertyValue:key=>values.get(key)||''}};
};
test('only the verified public image host opts into anonymous color sampling before load',()=>{
 const images=['https://upload.wikimedia.org/wikipedia/cover.jpg','/assets/cover.webp','blob:https://elsewhere.web.app/private','https://other.example/private-photo.jpg'].map(src=>({src,attributes:new Map(),getAttribute:()=>src,setAttribute(key,value){this.attributes.set(key,value);}}));
 const media={querySelectorAll:()=>images};assert.equal(preparePocketCover(media),media);assert.equal(preparePocketCover(null),null);
 assert.equal(images[0].attributes.get('crossorigin'),'anonymous');
 for(const image of images.slice(1))assert.equal(image.attributes.size,0);
});
test('Home and differently sized headers share one photographic palette, independently of the page theme',()=>{
 let samples=0;const draws=[];
 const make=()=>{const node=card(),image={isConnected:true,complete:true,naturalWidth:1600,naturalHeight:900,currentSrc:'sample-canonical-cover',addEventListener(){}};
  node.querySelector=()=>image;
  node.ownerDocument={createElement:()=>({getContext:()=>({drawImage:(...args)=>draws.push(args.slice(1)),getImageData:()=>{samples++;return {data:[235,244,250,255]};}})})};
  return node;};
 const home=make(),header=make();home.clientWidth=1200;home.clientHeight=300;header.clientWidth=800;header.clientHeight=400;
 mountPocketCoverContrast({querySelectorAll:()=>[home,header]});
 assert.equal(samples,1,'changing geometry must not reselect foreground color');
 assert.deepEqual(draws,[[0,0,608,900,0,0,40,24]]);
 assert.equal(header.dataset.coverContrast,'dark');assert.equal(home.dataset.coverContrast,header.dataset.coverContrast);
 assert.equal(home.style.getPropertyValue('--p-cover-base'),header.style.getPropertyValue('--p-cover-base'));
});
test('a warm transition inherits only the same trip and same cover before decoding',()=>{
 const home=card();home.dataset.coverContrast='light';home.style.setProperty('--p-cover-base','rgb(20 45 60)');
 const header=card();assert.equal(inheritPocketCoverContrast(home,header),true);
 assert.equal(header.dataset.coverContrast,'light');assert.equal(header.style.getPropertyValue('--p-cover-base'),'rgb(20 45 60)');
 for(const other of [card('another-trip'),card('trip','replacement-photo'),card()]){
  const source=other.dataset.betaTripId==='trip'&&other.dataset.betaCoverKey==='photo'?card():home;
  assert.equal(inheritPocketCoverContrast(source,other),false);assert.equal(other.dataset.coverContrast,undefined);
 }
});
