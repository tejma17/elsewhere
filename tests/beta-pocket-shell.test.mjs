import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {build,transform} from 'esbuild';
import {applyTripRoleControls} from '../public/js/trip-permissions.js';

const root=new URL('../',import.meta.url),read=path=>readFile(new URL(path,root),'utf8');
const shellCss=await read('beta/pocket-shell.css');
const packager=await read('scripts/package-journey-beta.mjs');
const bundle=await build({entryPoints:[fileURLToPath(new URL('beta/pocket-shell.js',root))],bundle:true,format:'esm',platform:'node',write:false});
const shell=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));

test('protected Pocket build keeps the production controller/store and imports no Pocket sample application',async()=>{
 const views=await read('beta/views.js'),store=await read('public/js/store.js');
 assert.match(packager,/entryPoints:\[path\('public\/js\/app\.js'\)\]/);
 assert.match(views,/import \* as live from '\.\.\/public\/js\/views\.js'/);
 assert.match(store,/const remote = config\.supabaseUrl \? withOfflineFinance\(await new RemoteStore\(\)\.init\(\)\)/);
 assert.match(store,/this\.client = globalThis\.supabase\.createClient\(/);
 const files=['beta/views.js','beta/pocket-shell.js','beta/pocket-collections.js','beta/pocket-finance.js','beta/pocket-itinerary.js','beta/pocket-touch-drag.js'];
 for(const path of files){
  const source=await read(path);
  const imported=[...source.matchAll(/(?:from\s*|import\s*)['"]([^'"]+)['"]/g)].map(match=>match[1]);
  assert.ok(imported.every(value=>!value.includes('design-previews/')),`${path} must not import deleted design previews`);
 }
 assert.match(packager,/youPage\(store\.guest\?null:store\.user,!navigator\.onLine\)/);
 assert.match(views,/refinePocketCollections\(fragment,s\)/,'global documents retain real metadata');
});

test('unlayered semantic hidden guard survives CSS compilation and does not expose print-only stays on screen',async()=>{
 const legacy='@layer journeyLegacy{[hidden]{display:none}.hidden{display:none}}';
 const css=(await transform(legacy+'\n'+shellCss,{loader:'css',minify:true,target:'es2022'})).code;
 const guard='html[data-journey-beta][data-pocket-beta] :is([hidden],.hidden){display:none!important}';
 assert.ok(css.includes(guard),'hidden and .hidden must outrank unlayered display:flex/block controls');
 assert.ok(css.indexOf(guard)>css.lastIndexOf('@layer journeyLegacy{'),'guard must be outside the legacy layer');
 assert.match(packager,/'pocket-shell\.css','pocket-collections\.css'/,'the guard ships in the protected stylesheet');
 const itinerary=await read('beta/pocket-itinerary.css');
 const printAt=itinerary.indexOf('@media print{'),visibleAt=itinerary.indexOf('.pocket-day-stay-source[hidden]{display:block!important}');
 assert.ok(printAt>=0&&visibleAt>printAt,'the existing stay source is exposed only for paper output');
 assert.doesNotMatch(itinerary.slice(0,printAt),/\.pocket-day-stay-source\[hidden\]\{display:block/);
});

test('release uses only approved Pocket presentation and local artwork over the production foundation',async()=>{
 const scenery=await read('beta/pocket-scenery.js');
 assert.doesNotMatch(packager,/design-previews\/journey-canvas|beta\/(?:live|scenery|trip-surfaces|winter)\.css/);
 for(const file of ['pocket-base.css','pocket-scenery.css','pocket-title-motion.css'])assert.ok(packager.includes(`'${file}'`));
 assert.match(scenery,/from '\.\/theme-scenes\.js'/);
 assert.doesNotMatch(scenery,/from ['"][^'"]*(?:app|state|sample-trips)\.js/);
 for(const file of ['beta/views.js','beta/runtime.js','beta/finance.js','beta/pocket-finance.js'])assert.doesNotMatch(await read(file),/design-previews\/journey-canvas/);
});

test('You keeps account actions and owner-only usage while dark appearance is disabled',()=>{
 const before=globalThis.document;
 globalThis.document={documentElement:{dataset:{theme:'dark'}}};
 try{
  const html=shell.pocketYouPage({name:'Real Traveller',email:'traveller@example.test'});
  assert.match(html,/<a href="\/usage" data-usage-owner hidden>/);
  assert.doesNotMatch(html,/data-action="toggle-theme"|pocket-you-appearance/);
  assert.match(html,/data-action="view-profile"/);assert.match(html,/data-action="sign-out"/);
  assert.match(html,/data-pwa-install hidden/);
  for(const route of ['/beta/connections','/beta/notifications','/beta/how-to-use','/legal/privacy','/legal/terms'])assert.ok(html.includes(`href="${route}"`));
  assert.match(html,/Made with <span aria-label="love">♥<\/span> in Latur, India/);
 }finally{globalThis.document=before;}
});

test('Trip cards omit action menus for every role; settings retain destructive actions',()=>{
 const originalDocument=globalThis.document;
 class Node{
  constructor(className='',tagName='div',attributes={}){this.className=className;this.tagName=tagName.toLowerCase();this.attributes=attributes;this.children=[];this.parent=null;this.dataset={};this.classList={add:()=>{}};this.copy='';}
  set innerHTML(_html){this.append(new Node('','summary'),new Node('','div'));}
  set textContent(value){this.copy=String(value);}
  get textContent(){return this.copy+this.children.map(child=>child.textContent).join('');}
  getAttribute(name){return this.attributes[name]??null;}
  querySelectorAll(selector){
   const descendants=this.children.flatMap(child=>[child,...child.querySelectorAll('*')]);
   return descendants.filter(child=>selector==='*'||selector==='span'&&child.tagName==='span'||selector==='button[aria-label]'&&child.tagName==='button'&&child.getAttribute('aria-label')!==null);
  }
  querySelector(selector){return this.querySelectorAll(selector)[0]||null;}
  get firstChild(){return this.children[0]||null;}
  get lastElementChild(){return this.children.at(-1)||null;}
  append(...nodes){for(const node of nodes){node.remove();node.parent=this;this.children.push(node);}}
  remove(){if(this.parent){this.parent.children=this.parent.children.filter(value=>value!==this);this.parent=null;}}
  replaceWith(node){const parent=this.parent,index=parent.children.indexOf(this);this.parent=null;node.parent=parent;parent.children[index]=node;}
 }
 try{
  globalThis.document={createElement:tagName=>new Node('',tagName)};
  for(const role of ['user','admin']){
   const card=new Node(),actions=new Node('trip-card-actions'),link={dataset:{},getAttribute:()=>'/beta/trips/trip-1'};
   const archive=new Node('icon-btn','button',{'aria-label':'Archive trip'}),remove=new Node('icon-btn','button',{'aria-label':'Delete trip'});
   archive.dataset={action:'archive-trip',id:'trip-1'};remove.dataset={action:'delete-trip',id:'trip-1'};
   card.dataset.role=role;actions.append(archive,remove);card.append(actions);
   card.querySelector=selector=>selector==='.trip-card-link'?link:selector==='.trip-card-actions'?card.children.find(node=>node.className.split(' ').includes('trip-card-actions'))||null:null;
   card.querySelectorAll=selector=>selector==='.trip-card-actions,.beta-trip-card-menu'?card.children.filter(node=>node===actions):[];
   const root={querySelector:()=>null,querySelectorAll:selector=>selector==='.trip-card'?[card]:selector==='.trip-card[data-role="user"]'&&role==='user'?[card]:[]};
   shell.refinePocketTrips(root,[{id:'trip-1',name:'Real trip',start_date:'2020-01-01',end_date:'2020-01-02',theme:'winter'}]);
   assert.equal(card.children.length,0);
   assert.deepEqual(archive.dataset,{action:'archive-trip',id:'trip-1'});
   assert.deepEqual(remove.dataset,{action:'delete-trip',id:'trip-1'});
   applyTripRoleControls(root,null,{id:'current-user'});
   assert.equal(card.children.length,0);
  }
 }finally{globalThis.document=originalDocument;}
});

test('trip chrome exposes a scoped bell, keeps appearance outside trips and hides the mounted bottom navigation accessibly',()=>{
 const saved=new Map(['document','location','history'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 try{
  globalThis.document={documentElement:{dataset:{theme:'dark'}}};globalThis.location={pathname:'/beta/trips/trip-1'};globalThis.history={state:{tripReturn:'/'}};
  const header=shell.pocketNativeHeader({page:'trip',inTrip:true});
  assert.match(header,/data-action="beta-trip-notifications"/);assert.doesNotMatch(header,/toggle-theme|data-activity-bell/);
  const nav=shell.pocketBottomNavigation();assert.match(nav,/data-beta-shell="bottom-nav"[^>]*aria-hidden="true" inert/);assert.match(nav,/href="\/beta\/trips"/);
  location.pathname='/beta/trips';const library=shell.pocketBottomNavigation();assert.doesNotMatch(library.match(/<nav[^>]+>/)[0],/aria-hidden="true"|inert/);
  for(const page of ['trips','uploads','you','notifications','connections','help'])assert.equal(shell.pocketNativeHeader({page}),'',`${page} has one content heading and no redundant action bar`);
  assert.match(shell.pocketNativeHeader({page:'dashboard'}),/Home navigation/);
  assert.doesNotMatch(shell.pocketNativeHeader({page:'dashboard'}),/toggle-theme/);
 }finally{for(const[key,value]of saved){if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key];}}
});
