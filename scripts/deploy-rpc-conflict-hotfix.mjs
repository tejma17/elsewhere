// Narrow public compatibility hotfix. Clone the current live release, replacing
// ONLY /js/errors.js. No local Hosting config, beta assets or app UI are deployed.
// inspect is read-only; prepare creates an unpublished version; publish releases
// only a verified prepared version whose base is still the current live release.
import {readFile,writeFile,mkdtemp} from 'node:fs/promises';
import {homedir,tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';

const site='sites/elsewhere',allowedPath='/js/errors.js',schema='elsewhere-rpc-conflict-hotfix-v1';
const sha=value=>createHash('sha256').update(value).digest('hex');
const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
const configHash=config=>sha(JSON.stringify(canonical(config)));
const versionName=value=>typeof value==='string'&&/^sites\/elsewhere\/versions\/[A-Za-z0-9_-]+$/.test(value);
const fileList=files=>{
 if(!Array.isArray(files)||!files.length)throw Error('Hosting file manifest is empty or unavailable.');
 const seen=new Set();
 return files.map(file=>{
  if(typeof file.path!=='string'||!file.path.startsWith('/')||seen.has(file.path)||!/^[a-f0-9]{64}$/.test(file.hash||''))throw Error('Hosting file manifest is invalid.');
  seen.add(file.path);return {path:file.path,hash:file.hash};
 }).sort((a,b)=>a.path.localeCompare(b.path));
};
const fileHash=files=>sha(JSON.stringify(fileList(files)));
const configOf=version=>{
 if(!version?.config||typeof version.config!=='object'||Array.isArray(version.config))throw Error('The live Hosting configuration could not be verified.');
 return structuredClone(version.config);
};
const localAsset=async()=>{
 const source=await readFile(new URL('../public/js/errors.js',import.meta.url)),bytes=gzipSync(source,{level:9});
 return {path:allowedPath,sourceHash:sha(source),hash:sha(bytes),bytes};
};
const replacement=(original,asset)=>{
 if(asset.path!==allowedPath||!Buffer.isBuffer(asset.bytes)||sha(asset.bytes)!==asset.hash||!/^[a-f0-9]{64}$/.test(asset.sourceHash||''))throw Error('The local hotfix asset could not be verified.');
 const files=fileList(original);
 if(!files.some(file=>file.path===allowedPath))throw Error('The hotfix target is absent from live Hosting. No files may be added.');
 const result=files.map(file=>file.path===allowedPath?{path:allowedPath,hash:asset.hash}:file);
 const changed=result.filter((file,index)=>file.hash!==files[index].hash).map(file=>file.path);
 if(changed.some(path=>path!==allowedPath)||result.length!==files.length)throw Error('Unexpected file difference outside the hotfix allowlist.');
 return {files:result,changed};
};

// Dependencies are injectable only for isolated tests; CLI destinations and the
// single-file allowlist are fixed below. Importing this module reads no tokens.
export async function runConflictHotfix({mode,manifest,api,upload,readAsset=localAsset,readPrepared=path=>readFile(path,'utf8'),savePrepared=async value=>{
 const directory=await mkdtemp(join(tmpdir(),'elsewhere-rpc-conflict-')),path=join(directory,'prepared.json');
 await writeFile(path,JSON.stringify(value),{flag:'wx',mode:0o600});return path;
}}){
 if(!['inspect','prepare','publish'].includes(mode)||mode==='publish'&&!manifest||mode!=='publish'&&manifest)throw Error('Use inspect, prepare, or publish <prepared manifest>.');
 const current=async()=>{const result=await api(site+'/releases?pageSize=1'),name=result.releases?.[0]?.version?.name;if(!versionName(name))throw Error('Live Hosting release could not be verified.');return name;};
 const version=async name=>{if(!versionName(name))throw Error('Unexpected Hosting version.');const value=await api(name);if(value.name!==name)throw Error('Hosting version identity did not match.');return value;};
 const listFiles=async name=>{let files=[],page='';const pages=new Set();do{if(pages.has(page))throw Error('Hosting file pagination repeated.');pages.add(page);const result=await api(name+'/files?pageSize=1000'+(page?'&pageToken='+encodeURIComponent(page):''));files.push(...(result.files||[]));page=result.nextPageToken||'';}while(page);return fileList(files);};
 const verifyVersion=async(name,files,config)=>{
  const value=await version(name);
  if(value.status!=='FINALIZED'||configHash(configOf(value))!==configHash(config)||fileHash(await listFiles(name))!==fileHash(files))throw Error('Prepared file/configuration preservation check failed; no release was published.');
 };
 if(mode==='inspect'||mode==='prepare'){
  // Always clone the current remote release, including the latest beta CSP.
  const baseVersion=await current(),before=await version(baseVersion),config=configOf(before),original=await listFiles(baseVersion),asset=await readAsset(),{files,changed}=replacement(original,asset);
  if(mode==='inspect')return {readOnly:true,baseVersion,changedFiles:changed,unchangedFiles:files.length-changed.length,hostingConfigUnchanged:true};
  if(!changed.length)throw Error('The live compatibility file already matches the local hotfix.');
  const created=await api(site+'/versions','POST',{config});
  if(!versionName(created.name)||created.name===baseVersion)throw Error('Unexpected prepared Hosting version.');
  for(let offset=0;offset<files.length;offset+=1000){
   const result=await api(created.name+':populateFiles','POST',{files:Object.fromEntries(files.slice(offset,offset+1000).map(file=>[file.path,file.hash]))});
   for(const hash of result.uploadRequiredHashes||[]){
    if(hash!==asset.hash)throw Error('An unchanged live file needs re-uploading; no release was published.');
    const destination=new URL(result.uploadUrl);
    if(destination.origin!=='https://upload-firebasehosting.googleapis.com'||destination.username||destination.password||destination.hash||!destination.pathname.replace(/\/$/,'').endsWith('/'+created.name+'/files'))throw Error('Unexpected Hosting upload destination.');
    destination.pathname=destination.pathname.replace(/\/$/,'')+'/'+hash;
    await upload(destination.href,asset.bytes);
   }
  }
  await api(created.name+'?updateMask=status','PATCH',{status:'FINALIZED'});
  await verifyVersion(created.name,files,config);
  const latest=await readAsset();
  if(latest.sourceHash!==asset.sourceHash||latest.hash!==asset.hash)throw Error('The local compatibility file changed during preparation. Prepare again.');
  if(await current()!==baseVersion)throw Error('Another Hosting release was published during preparation. Prepare again.');
  const prepared={schema,baseVersion,version:created.name,path:allowedPath,sourceHash:asset.sourceHash,assetHash:asset.hash,baseFileDigest:fileHash(original),fileDigest:fileHash(files),fileCount:files.length,configDigest:configHash(config),changedFiles:changed};
  return {preparedManifest:await savePrepared(prepared),version:created.name,changedFiles:changed,unchangedFiles:files.length-1,hostingConfigUnchanged:true,published:false};
 }
 const prepared=JSON.parse(await readPrepared(manifest));
 if(prepared.schema!==schema||prepared.path!==allowedPath||!versionName(prepared.baseVersion)||!versionName(prepared.version)||prepared.version===prepared.baseVersion||JSON.stringify(prepared.changedFiles)!==JSON.stringify([allowedPath]))throw Error('Unexpected hotfix manifest. Prepare again.');
 if(await current()!==prepared.baseVersion)throw Error('Another Hosting release was published. Prepare again to preserve its changes.');
 const baseVersion=await version(prepared.baseVersion),config=configOf(baseVersion),original=await listFiles(prepared.baseVersion),asset=await readAsset(),{files,changed}=replacement(original,asset);
 if(asset.sourceHash!==prepared.sourceHash||asset.hash!==prepared.assetHash)throw Error('The local compatibility file changed after preparation. Prepare again.');
 if(configHash(config)!==prepared.configDigest||fileHash(original)!==prepared.baseFileDigest||fileHash(files)!==prepared.fileDigest||files.length!==prepared.fileCount||JSON.stringify(changed)!==JSON.stringify([allowedPath]))throw Error('Hotfix manifest no longer matches the live base. Prepare again.');
 await verifyVersion(prepared.version,files,config);
 const latest=await readAsset();
 if(latest.sourceHash!==asset.sourceHash||latest.hash!==asset.hash)throw Error('The local compatibility file changed during verification. Prepare again.');
 if(await current()!==prepared.baseVersion)throw Error('Another Hosting release was published during verification. Prepare again.');
 await api(site+'/releases?versionName='+encodeURIComponent(prepared.version),'POST',{message:'RPC conflict compatibility hotfix; only /js/errors.js changed'});
 if(await current()!==prepared.version)throw Error('Published release identity needs review.');
 await verifyVersion(prepared.version,files,config);
 return {published:true,version:prepared.version,changedFiles:[allowedPath],unchangedFiles:files.length-1,hostingConfigUnchanged:true,url:'https://elsewhere.web.app'};
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 try{
  const [mode,manifest,...extra]=process.argv.slice(2);
  if(extra.length||!['inspect','prepare','publish'].includes(mode)||mode==='publish'&&!manifest||mode!=='publish'&&manifest)throw Error('Use inspect, prepare, or publish <prepared manifest>.');
  const credentials=JSON.parse(await readFile(join(homedir(),'.config/configstore/firebase-tools.json'),'utf8')),token=credentials.tokens?.access_token;
  if(typeof token!=='string'||!token)throw Error('Sign in with the Firebase CLI first.');
  const api=async(path,method='GET',body)=>{
   const response=await fetch('https://firebasehosting.googleapis.com/v1beta1/'+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)});
   if(!response.ok)throw Error(`Firebase Hosting ${method} failed (${response.status}). Refresh Firebase CLI sign-in and retry.`);
   return response.json();
  };
  const upload=async(url,bytes)=>{const response=await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/octet-stream'},body:bytes,signal:AbortSignal.timeout(30000)});if(!response.ok)throw Error(`Hotfix upload failed (${response.status}); no release was published.`);};
  console.log(JSON.stringify(await runConflictHotfix({mode,manifest,api,upload})));
 }catch(error){console.error(error.message);process.exitCode=1;}
}
