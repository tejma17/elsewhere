import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {patchNotificationController,patchNotificationWorker} from '../scripts/package-notification-update.mjs';
import {notificationAssets,deployNotificationUpdate} from '../scripts/deploy-notification-update.mjs';
const sha=v=>createHash('sha256').update(v).digest('hex');
const fixture=`function notices({ getStore: s, toast: t }) {\n  return {mount(){},clear(){}};\n}\nfunction link(x) {\n  if (x.event_type === "trip_deleted") return "/trips";\n  if (x.category === "account") return "/connections";\n  return "/trips/"+x.trip_id;\n}\nconst unchanged = {expenseSave:"keep",landing:"keep"};\nconst activity=notices({getStore:()=>store,toast:()=>{}});`;
test('the public patch changes only one controller call and its notification-link helper',()=>{
 const changed=patchNotificationController(fixture);assert(changed.includes('const unchanged = {expenseSave:"keep",landing:"keep"};'));
 assert(changed.includes('const activity=__elsewhereActivityUpdate.createActivityNotifications('));assert(changed.includes('return __elsewhereActivityUpdate.activityLink(x)'));
 assert(changed.includes('function notices({ getStore: s, toast: t })'));
 assert.throws(()=>patchNotificationController(changed),/unpatched/);
 assert.throws(()=>patchNotificationController(fixture.replace('const activity=notices','const activity=other')),/exactly one/);
});
test('worker changes the activity target/cache only, preserving account and origin checks',()=>{
 const source='const CACHE = "elsewhere-shell-old";\nconst SHELL=["/old.js","/old.css"];\nif(account!==payload.user_id)return; const detail={data:{url:\'/notifications\'}}; if(url.origin!==self.location.origin)return;';
 const worker=patchNotificationWorker(source,{oldJs:'/old.js',oldCss:'/old.css',jsPath:'/new.js',cssPath:'/new.css',revision:'1234'});
 assert(worker.includes('/notifications?notice=${payload.id}'));assert(worker.includes('account!==payload.user_id'));assert(worker.includes('url.origin!==self.location.origin'));assert(worker.includes('elsewhere-shell-notifications-1234'));
 assert.throws(()=>patchNotificationWorker(worker,{}),/route changed/);
});
function setup(){
 const raw=new Map([['/candidate/index','new index'],['/candidate/sw','new worker'],['/candidate/js','new app'],['/candidate/css','new style']]);
 const paths=['/index.html','/sw.js','/pocket-assets/app.1111111111111111.js','/pocket-assets/app.2222222222222222.css'];
 const files=[...raw.keys()].map((source,i)=>({path:paths[i],source,sha256:sha(raw.get(source))}));
 const release={version:'notification-update-v1',jsPath:paths[2],cssPath:paths[3],baseline:[{path:'/index.html',sha256:sha('old index')},{path:'/sw.js',sha256:sha('old worker')}],files};
 let current='sites/elsewhere/versions/base',next,prepared,uploads=0;const config={headers:[{glob:'/beta/**',headers:{CSP:'keep current beta hash'}}],rewrites:[{glob:'**',path:'/index.html'}]};
 const versions=new Map([[current,{name:current,status:'FINALIZED',config,files:[{path:'/index.html',hash:'a'.repeat(64)},{path:'/sw.js',hash:'b'.repeat(64)},{path:'/unrelated-landing.webp',hash:'c'.repeat(64)}]}]]);
 const api=async(path,method='GET',body)=>{
  if(path==='sites/elsewhere/releases?pageSize=1')return {releases:[{version:versions.get(current)}]};
  if(path==='sites/elsewhere/versions'&&method==='POST'){next='sites/elsewhere/versions/candidate';versions.set(next,{name:next,status:'CREATED',config:body.config,files:[]});return versions.get(next);}
  const fileVersion=path.split('/files?')[0];if(path.includes('/files?'))return {files:versions.get(fileVersion).files};
  if(path.endsWith(':populateFiles')){versions.get(path.split(':')[0]).files=Object.entries(body.files).map(([path,hash])=>({path,hash}));return {uploadRequiredHashes:[],uploadUrl:'https://upload-firebasehosting.googleapis.com/'+next+'/files'};}
  if(method==='PATCH'){versions.get(path.split('?')[0]).status='FINALIZED';return versions.get(next);}
  if(path.startsWith('sites/elsewhere/releases?versionName=')){current=decodeURIComponent(path.split('=')[1]);return {};}
  if(versions.has(path))return versions.get(path);
  throw Error('Unexpected API path');
 };
 return {release,raw,versions,config,api,get prepared(){return prepared;},get current(){return current;},set current(v){current=v;},options:{api,upload:async()=>{uploads++;},read:async path=>path==='prepared'?JSON.stringify(prepared):Buffer.from(raw.get(path)),fetchPublic:async path=>new Response(path==='/index.html'?'old index':'old worker'),save:async data=>{prepared=data;return 'prepared';}}};
}
test('prepare/publish preserves current beta policy and unrelated live assets',async()=>{
 const s=setup();assert.equal(notificationAssets(s.release).length,4);
 const prepared=await deployNotificationUpdate({...s.options,mode:'prepare',release:s.release});assert.equal(prepared.preservedFiles,1);assert.equal(s.current,'sites/elsewhere/versions/base');
 const result=await deployNotificationUpdate({...s.options,mode:'publish',release:s.release,manifest:'prepared'});assert.equal(result.published,true);
 const version=s.versions.get(s.current);assert.deepEqual(version.config,s.config);assert(version.files.some(f=>f.path==='/unrelated-landing.webp'&&f.hash==='c'.repeat(64)));
});
test('release rejects changed public baselines, out-of-scope files and concurrent publication',async()=>{
 const s=setup();assert.throws(()=>notificationAssets({...s.release,files:[...s.release.files,{path:'/other',sha256:'a'.repeat(64)}]}),/exactly/);
 await assert.rejects(deployNotificationUpdate({...s.options,fetchPublic:async()=>new Response('changed by another thread'),mode:'prepare',release:s.release}),/public app changed/);
 await deployNotificationUpdate({...s.options,mode:'prepare',release:s.release});s.current='sites/elsewhere/versions/another';s.versions.set(s.current,{name:s.current,config:s.config});
 await assert.rejects(deployNotificationUpdate({...s.options,mode:'publish',release:s.release,manifest:'prepared'}),/Another release/);
});
