import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {join} from 'node:path';
import vm from 'node:vm';

const script=(await readFile(new URL('../scripts/deploy-journey-beta.mjs',import.meta.url),'utf8'))
 .replace(/^import .*;\n/gm,'').replaceAll('import.meta.url',JSON.stringify('file:///fixture/scripts/deploy-journey-beta.mjs'));
const tripAssets=['/js/app.js','/js/trip-links.js','/js/itinerary-sharing.js','/manifest.webmanifest','/itinerary.html','/sw.js'];
const loaderAssets=['/index.html','/itinerary.html','/js/boot.js','/loading.css','/sw.js'];
const betaAssets=['/beta.html','/beta-gate.css','/js/beta-gate.js','/beta-assets/home-islands-mobile.webp','/beta-assets/home-islands-wide.webp',
 '/beta-assets/welcome/holiday-world-desktop.webp','/beta-assets/welcome/holiday-world-mobile.webp',
 '/beta-assets/welcome/providers/chatgpt.svg','/beta-assets/welcome/providers/claude.svg','/beta-assets/welcome/providers/gemini.png',
 '/beta-assets/welcome/manrope-latin.woff2','/beta-assets/welcome/OFL-Manrope.txt'];
const js='const reviewedFixture=true;',hash="'sha256-"+createHash('sha256').update(js).digest('base64')+"'";
const betaPatterns=['/beta{,.html}','/beta/**'];
function backend(){
 const paths=[...new Set([...betaAssets,...loaderAssets,...tripAssets,'/unrelated.css','/js/private-feature.js'])].filter(path=>path!=='/js/trip-links.js');
 const original=paths.map(path=>({path,hash:'live-'+path}));
 const config={headers:[...betaPatterns.map(glob=>({glob,headers:{'Content-Security-Policy':'old beta CSP','Cache-Control':'private, no-store'}})),{glob:'**',headers:{'Content-Security-Policy':'public CSP','X-Other':'keep'}}],rewrites:[{glob:'**',path:'/index.html'}],redirects:[{glob:'/old',location:'/new',statusCode:301}]};
 return {latest:'sites/elsewhere/versions/live',original,config,files:new Map(),versions:new Map(),prepared:new Map(),api:[],reads:[],logs:[]};
}
async function run(args,state=backend()){
 const exit=Symbol('mock process exit');
 const context={URL,AbortSignal,structuredClone,createHash,gzipSync,join,payload:{js},homedir:()=>'/fixture/home',tmpdir:()=>'/fixture/tmp',process:{argv:['node','deploy',...args],exit:()=>{throw exit;}},console:{log:value=>state.logs.push(JSON.parse(value))},
  readFile:async value=>{
   const path=value instanceof URL?value.pathname:String(value);state.reads.push(path);
   if(path.endsWith('/firebase-tools.json'))return JSON.stringify({tokens:{access_token:'mock-test-only'}});
   if(path==='/fixture/firebase.json')return JSON.stringify({hosting:{headers:betaPatterns.map(source=>({source,headers:[{key:'Content-Security-Policy',value:'script-src self '+hash}]}))}});
   if(state.prepared.has(path))return state.prepared.get(path);
   if(path.startsWith('/fixture/public/'))return Buffer.from('reviewed-local-'+path.slice('/fixture/public'.length));
   throw new Error('Unexpected fixture read: '+path);
  },
  writeFile:async(path,bytes)=>state.prepared.set(path,bytes),
  fetch:async(value,options={})=>{
   const url=new URL(value),path=url.pathname.replace('/v1beta1/',''),method=options.method||'GET',body=options.body?JSON.parse(options.body):null;
   state.api.push({path,method,body});let result;
   if(path==='sites/elsewhere/releases'&&method==='GET')result={releases:[{version:{name:state.latest,config:state.latest.endsWith('/live')?state.config:state.versions.get(state.latest)}}]};
   else if(path.endsWith('/files')&&method==='GET')result={files:path.includes('/live/')?state.original:[...(state.files.get(path.slice(0,-6))||[])].map(([path,hash])=>({path,hash}))};
   else if(path==='sites/elsewhere/versions'&&method==='POST'){const name='sites/elsewhere/versions/prepared';state.versions.set(name,body.config);state.files.set(name,new Map());result={name};}
   else if(path.endsWith(':populateFiles')&&method==='POST'){for(const pair of Object.entries(body.files))state.files.get(path.replace(':populateFiles','')).set(...pair);result={uploadRequiredHashes:[]};}
   else if(method==='PATCH')result={};
   else if(path==='sites/elsewhere/releases'&&method==='POST'){state.latest=url.searchParams.get('versionName');result={};}
   else throw new Error('Unexpected fixture API: '+method+' '+path);
   return {ok:true,status:200,json:async()=>structuredClone(result)};
  }};
 try{await vm.runInNewContext('(async()=>{'+script+'\n})()',context);}catch(error){if(error!==exit)throw error;}
 return state;
}

test('ordinary beta inspect reads no public fix assets and keeps all unrelated live hashes',async()=>{
 const state=await run(['inspect']);
 assert.deepEqual(state.reads.filter(path=>path.startsWith('/fixture/public/')).map(path=>path.slice('/fixture/public'.length)).sort(),betaAssets.toSorted());
 assert.deepEqual(state.logs.at(-1).updatedPublicTripLinkAssets,[]);assert.deepEqual(state.logs.at(-1).updatedPublicLoaderAssets,[]);
 assert.ok(state.api.every(call=>call.method==='GET'));
});

test('trip-link flag prepares only the six public assets, allows its new module and preserves the rest of Hosting',async()=>{
 const state=await run(['prepare','--trip-link-fix']),report=state.logs.at(-1),prepared=JSON.parse(state.prepared.get(report.preparedManifest));
 assert.equal(prepared.tripLinkFix,true);assert.equal(prepared.loaderFix,false);
 assert.deepEqual(report.updatedPublicTripLinkAssets,tripAssets);assert.deepEqual(report.updatedPublicLoaderAssets,[]);
 assert.deepEqual(prepared.gateAssets.map(row=>row.path).sort(),[...betaAssets,...tripAssets].toSorted());
 const files=state.files.get(prepared.version);
 for(const file of state.original)if(![...betaAssets,...tripAssets].includes(file.path))assert.equal(files.get(file.path),file.hash,file.path);
 const config=structuredClone(state.versions.get(prepared.version));
 for(const row of config.headers)if(betaPatterns.includes(row.glob))row.headers['Content-Security-Policy']='old beta CSP';
 assert.deepEqual(config,state.config);assert.equal(state.api.some(call=>call.path==='sites/elsewhere/releases'&&call.method==='POST'),false);
});

test('every pre-existing public asset is still required; trip-link flag permits only its one new module',async()=>{
 const state=backend();state.original=state.original.filter(file=>file.path!=='/manifest.webmanifest');
 await assert.rejects(run(['prepare','--trip-link-fix'],state),/absent from live Hosting/);
 assert.ok(state.api.every(call=>call.method==='GET'));
});

test('publish requires the same trip-link flag and reports it separately from beta and loader changes',async()=>{
 const state=await run(['prepare','--trip-link-fix']),path=state.logs.at(-1).preparedManifest;
 const count=state.api.length;
 await assert.rejects(run(['publish',path],state),/trip-link-fix flag must match/);
 assert.equal(state.api.length,count,'flag mismatch stops before Hosting calls');
 await run(['publish',path,'--trip-link-fix'],state);
 const report=state.logs.at(-1);assert.equal(report.published,true);assert.deepEqual(report.updatedPublicTripLinkAssets,tripAssets);assert.deepEqual(report.updatedPublicLoaderAssets,[]);assert.deepEqual(report.updatedBetaAssets,betaAssets);
 const ordinary=await run(['prepare']),ordinaryPath=ordinary.logs.at(-1).preparedManifest;
 await assert.rejects(run(['publish',ordinaryPath,'--trip-link-fix'],ordinary),/trip-link-fix flag must match/);
});

test('combined explicit fixes deduplicate shared PWA assets and loader-only releases exclude trip-link code',async()=>{
 const both=await run(['prepare','--loader-fix','--trip-link-fix']),prepared=JSON.parse(both.prepared.get(both.logs.at(-1).preparedManifest));
 assert.equal(prepared.gateAssets.length,new Set(prepared.gateAssets.map(row=>row.path)).size);
 assert.deepEqual(both.logs.at(-1).updatedPublicLoaderAssets.toSorted(),loaderAssets.toSorted());assert.deepEqual(both.logs.at(-1).updatedPublicTripLinkAssets.toSorted(),tripAssets.toSorted());
 const loader=await run(['inspect','--loader-fix']);
 assert.deepEqual(loader.logs.at(-1).updatedPublicTripLinkAssets,[]);
 assert.equal(loader.reads.includes('/fixture/public/js/trip-links.js'),false);
 assert.equal(loader.reads.includes('/fixture/public/js/app.js'),false);
});
