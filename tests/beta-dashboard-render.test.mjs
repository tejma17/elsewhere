import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

// Exercise the real dashboard, hero, production views and domain formatting.
// Layout refiners are separate browser concerns; these inert DOM surfaces let
// the featured-trip render path execute without introducing a DOM dependency.
class Surface{
 constructor(tag='div',html=''){this.tag=tag;this.raw=html;this.dataset={};this.children=[];this.queries=new Map();this.attributes={};this.classes=new Set();this.classList={add:(...names)=>names.forEach(name=>this.classes.add(name)),contains:name=>this.classes.has(name)};}
 set innerHTML(value){this.raw=String(value);}
 get innerHTML(){return this.raw+this.children.filter(node=>!node.removed).map(node=>node.outerHTML).join('');}
 get outerHTML(){return `<${this.tag} class="${[...this.classes].join(' ')}">${this.innerHTML}</${this.tag}>`;}
 set outerHTML(value){this.raw=String(value);}
 querySelector(selector){return this.queries.get(selector)||null;}
 querySelectorAll(){return [];}
 getAttribute(name){return this.attributes[name]??null;}
 setAttribute(name,value){this.attributes[name]=String(value);}
 removeAttribute(name){delete this.attributes[name];}
 insertAdjacentHTML(_position,html){this.raw+=html;}
 append(...nodes){for(const node of nodes){this.children.push(node);const total=node.querySelector?.('.trip-expense-summary strong');if(total)this.queries.set('.trip-expense-summary strong',total);}}
 prepend(...nodes){this.children.unshift(...nodes);}
 remove(){this.removed=true;}
 replaceWith(node){this.replacement=node;}
}

function inertDocument(captured){
 const createFragment=html=>{
  const fragment=new Surface('fragment',html);
  if(html.includes('class="home-main')){
   const main=new Surface('main',html),section=new Surface('section'),card=new Surface('article'),link=new Surface('a'),total=new Surface('strong');
   const id=html.match(/<h2><a href="\/trips\/([^"/]+)"/)?.[1];
   if(id){
    link.attributes.href=`/trips/${id}`;card.queries.set('h2 a',link);
    const totalHtml=html.match(/class="ongoing-trip-total"><span>Trip total<\/span><strong>(.*?)<\/strong>/s)?.[1]||'';total.innerHTML=totalHtml;
    card.queries.set('.ongoing-trip-total strong',total);
    const label=new Surface('span',html.match(/class="ongoing-trip-label">(.*?)<\/span>/s)?.[1]||'');card.queries.set('.ongoing-trip-label',label);
    section.attributes['aria-label']=html.match(/class="ongoing-trip-section container" aria-label="([^"]+)"/)?.[1]||'';
    section.queries.set('.ongoing-trip-card',card);section.children.push(card);main.children.push(section);fragment.queries.set('.ongoing-trip-section',section);
   }
   fragment.queries.set('main',main);
  }
  if(html.includes('class="trip-cover-media"'))fragment.queries.set('.trip-cover-media',new Surface('div',html.match(/class="trip-cover-media"[^>]*>(.*?)<\/div>/s)?.[1]||''));
  if(html.startsWith('<div class="trip-expense-summary">'))fragment.queries.set('.trip-expense-summary strong',new Surface('strong',html.match(/<strong>(.*?)<\/strong>/s)?.[1]||''));
  if(html.startsWith('<section class="trip-intro beta-live-hero"')){
   captured.heroes.push(html);
   const banner=new Surface('section',html),title=new Surface('h1'),back=new Surface('a'),spending=new Surface('button',html.match(/class="beta-spending-link"[^>]*>(.*?)<\/button>/s)?.[1]||'');
   banner.queries.set('h1',title);banner.queries.set('.beta-trip-back',back);banner.queries.set('.beta-spending-link',spending);banner.queries.set('h2 a',new Surface('a'));
   fragment.firstElementChild=banner;
  }
  return fragment;
 };
 return {documentElement:{dataset:{theme:'light'},style:{setProperty(){},removeProperty(){}}},createElement(tag){
  if(tag!=='template')return new Surface(tag);
  return {set innerHTML(html){this.content=createFragment(html);}};
 }};
}

const root=new URL('../',import.meta.url);
const compiled=await build({entryPoints:[fileURLToPath(new URL('beta/views.js',root))],bundle:true,format:'esm',platform:'node',write:false,plugins:[{name:'inert-layout-refiners',setup(plugin){
 plugin.onLoad({filter:/\/beta\/(?:mobile-collections|pocket-collections)\.js$/},()=>({contents:'export function refineMobileCollections(){} export function refinePocketCollections(){}'}));
 plugin.onLoad({filter:/\/beta\/pocket-shell\.js$/},()=>({contents:'export function pocketTripNotificationButton(){return ""} export function pocketNativeHeader(){return ""} export function pocketBottomNavigation(){return ""} export function pocketYouPage(){return ""} export function refinePocketTrips(){} export function refinePocketHome(){} export function refinePocketTripLibrary(){}'}));
}}]});
const view=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text+'\n//# sourceURL=pocket-dashboard-render-fixture.mjs').toString('base64'));
const originalFailure=compiled.outputFiles[0].text.replace(/card\.dataset\.betaBannerTheme = [^;]+;/,assignment=>assignment+'paletteStyle(t.theme);');
assert.notEqual(originalFailure,compiled.outputFiles[0].text,'the negative control must reach the featured-trip assignment');
const brokenView=await import('data:text/javascript;base64,'+Buffer.from(originalFailure+'\n//# sourceURL=pocket-dashboard-negative-control.mjs').toString('base64'));

test('Home renders real upcoming/ongoing trip shapes before and after their snapshot arrives',()=>{
 const previous=new Map(['document','navigator','matchMedia','location'].map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)])),captured={heroes:[]};
 Object.defineProperty(globalThis,'document',{configurable:true,value:inertDocument(captured)});
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{onLine:true}});
 Object.defineProperty(globalThis,'matchMedia',{configurable:true,value:()=>({matches:true})});
 Object.defineProperty(globalThis,'location',{configurable:true,value:{pathname:'/beta',origin:'https://example.test'}});
 try{
  const trip={id:'real-upcoming-trip',name:'Coastal break & old town',destinations:'Mumbai · Alibag',start_date:'2027-01-20',end_date:'2027-01-23',timezone:'Asia/Kolkata',currency:'INR',inr_rate:1,theme:'tropical',total_minor:45750,expense_provider:'native',maps_enabled:false};
  const snapshot={trip,entries:[],places:[],days:[],transports:[],participants:[{user_id:'owner',display_name:'Owner',active:true}],expenses:[{id:'e1',base_minor:45750,deleted:false}],documents:[],checklist:[]};
  const before=JSON.stringify(snapshot),now=new Date('2027-01-01T06:00:00Z');
  for(const date of [now,new Date('2027-01-21T06:00:00Z')]){
   assert.doesNotThrow(()=>view.dashboard([trip],'all',[],[],date,false),'the featured metadata-only branch must render');
   assert.doesNotThrow(()=>view.dashboard([trip],'all',[],[{trip,snapshot}],date,false),'the fully loaded featured snapshot must render');
  }
  assert.equal(captured.heroes.length,4,'upcoming and ongoing renders reached the real trip hero');
  for(const html of captured.heroes){assert.match(html,/Coastal break &amp; old town/);assert.match(html,/Mumbai · Alibag/);assert.match(html,/data-beta-trip-id="real-upcoming-trip"/);assert.match(html,/₹457\.50/);}
  assert.equal(JSON.stringify(snapshot),before,'rendering cannot mutate the real trip snapshot');
  assert.throws(()=>brokenView.dashboard([trip],'all',[],[{trip,snapshot}],now,false),{name:'ReferenceError',message:/paletteStyle/},'the same harness must catch the original startup regression');
 }finally{for(const [name,descriptor]of previous){if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];}}
});
