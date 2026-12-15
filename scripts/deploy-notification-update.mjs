// Four-file notification update over the exact current Hosting manifest.
// No public redesign, schema/configuration changes or unrelated asset uploads.
import {readFile,writeFile} from 'node:fs/promises';
import {homedir,tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
const versionName=/^sites\/elsewhere\/versions\/[A-Za-z0-9_-]+$/;
const site='sites/elsewhere',sha=value=>createHash('sha256').update(value).digest('hex');
const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
const digest=files=>sha(JSON.stringify(files.map(f=>[f.path,f.hash]).sort((a,b)=>a[0].localeCompare(b[0]))));
export function notificationAssets(release){
 const fixed=['/index.html','/sw.js'];
 if(release?.version!=='notification-update-v1'||!/^\/pocket-assets\/app\.[a-f0-9]{16}\.js$/.test(release.jsPath)||!/^\/pocket-assets\/app\.[a-f0-9]{16}\.css$/.test(release.cssPath))throw Error('Unexpected notification build.');
 const allowed=[...fixed,release.jsPath,release.cssPath];
 if(release.files?.length!==4||new Set(release.files.map(f=>f.path)).size!==4||release.files.some(f=>!allowed.includes(f.path)||!/^[a-f0-9]{64}$/.test(f.sha256||'')))throw Error('Notification release must contain exactly its four approved files.');
 if(release.baseline?.length!==2||!fixed.every(path=>release.baseline.some(f=>f.path===path&&/^[a-f0-9]{64}$/.test(f.sha256))))throw Error('Public baseline hashes missing.');
 return allowed;
}
export async function deployNotificationUpdate({mode,release,manifest,api,upload,read=path=>readFile(path),fetchPublic=path=>fetch('https://elsewhere.web.app'+path,{cache:'no-store'}),save=async value=>{const path=join(tmpdir(),'elsewhere-notification-prepared-'+Date.now()+'.json');await writeFile(path,JSON.stringify(value));return path;}}){
 if(!['inspect','prepare','publish'].includes(mode)||mode==='publish'&&!manifest||mode!=='publish'&&manifest)throw Error('Use inspect/prepare with a release path or publish with its manifest.');
 const allowed=notificationAssets(release),assets=[];
 for(const file of release.files){const raw=await read(file.source);if(sha(raw)!==file.sha256)throw Error('Notification source changed after packaging.');const bytes=gzipSync(raw,{level:9});assets.push({path:file.path,hash:sha(bytes),bytes});}
 const current=async()=>{const r=await api(site+'/releases?pageSize=1');const v=r.releases?.[0]?.version;if(!versionName.test(v?.name||''))throw Error('Hosting release is unavailable.');return v;};
 const list=async version=>{let files=[],page='';do{const r=await api(version+'/files?pageSize=1000'+(page?'&pageToken='+encodeURIComponent(page):''));files.push(...r.files||[]);page=r.nextPageToken||'';}while(page);return files;};
 const before=await current();
 if(mode!=='publish'){
  for(const file of release.baseline){const r=await fetchPublic(file.path);if(!r.ok||sha(Buffer.from(await r.arrayBuffer()))!==file.sha256)throw Error('The public app changed since review. Fetch and review a new baseline before publishing.');}
  const original=await list(before.name);if(!['/index.html','/sw.js'].every(path=>original.some(f=>f.path===path)))throw Error('Required live files are missing.');
  const files=original.map(file=>assets.some(a=>a.path===file.path)?{...file,hash:assets.find(a=>a.path===file.path).hash}:file);
  files.push(...assets.filter(a=>!original.some(f=>f.path===a.path)).map(({path,hash})=>({path,hash})));
  const changed=assets.filter(a=>original.find(f=>f.path===a.path)?.hash!==a.hash).map(a=>a.path),preserved=original.filter(f=>files.find(n=>n.path===f.path)?.hash===f.hash).length;
  if(mode==='inspect')return {readOnly:true,baseVersion:before.name,changedFiles:changed,preservedFiles:preserved,configurationUnchanged:true};
  const config=structuredClone(before.config),version=await api(site+'/versions','POST',{config});
  for(let offset=0;offset<files.length;offset+=1000){const r=await api(version.name+':populateFiles','POST',{files:Object.fromEntries(files.slice(offset,offset+1000).map(f=>[f.path,f.hash]))});for(const hash of r.uploadRequiredHashes||[]){const asset=assets.find(a=>a.hash===hash);if(!asset)throw Error('An unrelated live file requires upload; nothing was published.');const url=new URL(r.uploadUrl);if(url.origin!=='https://upload-firebasehosting.googleapis.com'||!url.pathname.includes('/'+version.name+'/files'))throw Error('Unexpected upload target.');await upload(url.href.replace(/\/$/,'')+'/'+hash,asset.bytes);}}
  await api(version.name+'?updateMask=status','PATCH',{status:'FINALIZED'});
  const verified=await api(version.name);if(digest(await list(version.name))!==digest(files)||sha(JSON.stringify(canonical(verified.config)))!==sha(JSON.stringify(canonical(config))))throw Error('File/configuration preservation check failed.');
  if((await current()).name!==before.name)throw Error('Another release was published during preparation. Prepare again.');
  const prepared={schema:'notification-update-v1',baseVersion:before.name,version:version.name,fileDigest:digest(files),configDigest:sha(JSON.stringify(canonical(config))),sourceDigest:sha(JSON.stringify(release)),preservedFiles:preserved,changedFiles:changed};
  return {...prepared,preparedManifest:await save(prepared)};
 }
 const prepared=JSON.parse(await read(manifest));
 if(prepared.schema!=='notification-update-v1'||!versionName.test(prepared.version||'')||prepared.sourceDigest!==sha(JSON.stringify(release))||prepared.changedFiles?.some(path=>!allowed.includes(path)))throw Error('Prepared notification release does not match this candidate.');
 if(before.name!==prepared.baseVersion)throw Error('Another release was published. Prepare again to retain it.');
 if(digest(await list(prepared.version))!==prepared.fileDigest)throw Error('Prepared files changed.');
 const v=await api(prepared.version);if(sha(JSON.stringify(canonical(v.config)))!==prepared.configDigest)throw Error('Prepared configuration changed.');
 await api(site+'/releases?versionName='+encodeURIComponent(prepared.version),'POST',{message:'Notification summaries and exact change details; current public design and beta preserved'});
 if((await current()).name!==prepared.version||digest(await list(prepared.version))!==prepared.fileDigest)throw Error('Published release needs verification.');
 return {published:true,version:prepared.version,preservedFiles:prepared.preservedFiles,changedFiles:prepared.changedFiles,configurationUnchanged:true};
}
if(process.argv[1]===new URL(import.meta.url).pathname){
 const [mode,releasePath,manifest,...extra]=process.argv.slice(2);if(!releasePath||extra.length)throw Error('Pass mode, release.json and (for publish) its prepared manifest.');
 const credentials=JSON.parse(await readFile(join(homedir(),'.config/configstore/firebase-tools.json'),'utf8')),token=credentials.tokens?.access_token;if(!token)throw Error('Refresh Firebase CLI sign-in.');
 const api=async(path,method='GET',body)=>{const r=await fetch('https://firebasehosting.googleapis.com/v1beta1/'+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('Hosting request failed ('+r.status+'); no credentials are logged.');return r.json();};
 const upload=async(url,bytes)=>{const r=await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/octet-stream'},body:bytes,signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('Notification asset upload failed.');};
 console.log(JSON.stringify(await deployNotificationUpdate({mode,release:JSON.parse(await readFile(releasePath,'utf8')),manifest,api,upload})));
}
