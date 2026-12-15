// Promote only the reviewed Pocket assets. Keep every unrelated live Hosting
// file/config entry and a verified base version for an immediate rollback.
import {readFile,writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {publicPromotionConfig,sameHostingConfig} from './lib/live-promotion-config.mjs';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
const [mode,manifest,...extra]=process.argv.slice(2),site='sites/elsewhere',base='https://firebasehosting.googleapis.com/v1beta1/';
if(extra.length||!['inspect','prepare','publish','rollback'].includes(mode)||['publish','rollback'].includes(mode)!==Boolean(manifest))throw Error('Use inspect, prepare, publish <manifest>, or rollback <manifest>.');
const credentials=JSON.parse(await readFile(join(homedir(),'.config/configstore/firebase-tools.json'),'utf8')),token=credentials.tokens?.access_token;
if(!token)throw Error('Sign in with the Firebase CLI first.');
const api=async(path,method='GET',body)=>{const response=await fetch(base+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)});if(!response.ok)throw Error(`Hosting ${method} failed (${response.status}); refresh Firebase CLI sign-in and retry.`);return response.json();};
const current=async()=>{const result=await api(site+'/releases?pageSize=1'),version=result.releases?.[0]?.version;if(!version?.name?.startsWith(site+'/versions/'))throw Error('Live version unavailable.');return version;};
const list=async(version)=>{const files=[];let page='';do{const result=await api(version+'/files?pageSize=1000'+(page?'&pageToken='+encodeURIComponent(page):''));files.push(...result.files||[]);page=result.nextPageToken||'';}while(page);return files;};
const digest=files=>createHash('sha256').update(JSON.stringify(files.map(f=>[f.path,f.hash]).sort((a,b)=>a[0].localeCompare(b[0])))).digest('hex');
const releasePath=process.env.POCKET_LIVE_RELEASE?resolve(process.env.POCKET_LIVE_RELEASE):fileURLToPath(new URL('../dist/pocket-live/release.json',import.meta.url));
const assets=async()=>{const release=JSON.parse(await readFile(releasePath,'utf8'));
 const fixed=['/index.html','/connections.html','/js/theme.js','/manifest.webmanifest','/sw.js','/legal/privacy.html'];
 if(release.version!=='pocket-live-v1'||release.files.length!==8||!fixed.every(path=>release.files.some(file=>file.path===path))||!/^\/pocket-assets\/app\.[a-f0-9]{16}\.js$/.test(release.jsPath)||!/^\/pocket-assets\/app\.[a-f0-9]{16}\.css$/.test(release.cssPath)||release.files.some(file=>![...fixed,release.jsPath,release.cssPath].includes(file.path)))throw Error('Unexpected public release files.');
 return Promise.all(release.files.map(async file=>{const raw=await readFile(file.source);if(createHash('sha256').update(raw).digest('hex')!==file.sha256)throw Error('Rebuild the public candidate; its source changed.');const bytes=gzipSync(raw,{level:9});return{path:file.path,bytes,hash:createHash('sha256').update(bytes).digest('hex')};}));
};
if(['inspect','prepare'].includes(mode)){
 const release=JSON.parse(await readFile(releasePath,'utf8'));
 if(release.baseline){for(const file of release.baseline){if(!['/index.html','/sw.js'].includes(file.path))throw Error('Unexpected public baseline.');const response=await fetch('https://elsewhere.web.app'+file.path,{cache:'no-store',signal:AbortSignal.timeout(30000)});if(!response.ok||createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex')!==file.sha256)throw Error('The live app changed since packaging. Review a fresh baseline before promotion.');}}
 const before=await current(),original=await list(before.name),changedAssets=await assets(),config=release.preserveHostingConfig?before.config:publicPromotionConfig(before.config);
 const files=original.map(file=>{const asset=changedAssets.find(asset=>asset.path===file.path);return asset?{...file,hash:asset.hash}:file;});
 files.push(...changedAssets.filter(asset=>!original.some(file=>file.path===asset.path)).map(({path,hash})=>({path,hash})));
 const changed=changedAssets.filter(asset=>original.find(file=>file.path===asset.path)?.hash!==asset.hash).map(asset=>asset.path),unchanged=original.filter(file=>files.find(next=>next.path===file.path)?.hash===file.hash).length;
 if(mode==='inspect'){console.log(JSON.stringify({readOnly:true,baseVersion:before.name,preservedExistingFiles:unchanged,changedAssets:changed,changedRules:sameHostingConfig(config,before.config)?[]:['public map and forecast connect-src'],privateBetaUnchanged:true,rollbackAvailable:true}));process.exit(0);}
 const version=await api(site+'/versions','POST',{config});
 for(let offset=0;offset<files.length;offset+=1000){const populated=await api(version.name+':populateFiles','POST',{files:Object.fromEntries(files.slice(offset,offset+1000).map(f=>[f.path,f.hash]))});for(const hash of populated.uploadRequiredHashes||[]){const asset=changedAssets.find(asset=>asset.hash===hash);if(!asset)throw Error('A live asset unexpectedly requires upload.');const response=await fetch(populated.uploadUrl+'/'+hash,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/octet-stream'},body:asset.bytes,signal:AbortSignal.timeout(30000)});if(!response.ok)throw Error('Upload failed: '+response.status);}}
 await api(version.name,'PATCH',{status:'FINALIZED'});
 const path=join(dirname(releasePath),'prepared-'+Date.now()+'.json');await writeFile(path,JSON.stringify({version:version.name,baseVersion:before.name,fileDigest:digest(files),beforeDigest:digest(original),config,beforeConfig:before.config,assets:changedAssets.map(({path,hash})=>({path,hash})),changed,preservedExistingFiles:unchanged}));
 console.log(JSON.stringify({preparedManifest:path,version:version.name,baseVersion:before.name,preservedExistingFiles:unchanged,changedAssets:changed}));
}else{
 const prepared=JSON.parse(await readFile(manifest,'utf8'));if(![prepared.version,prepared.baseVersion].every(version=>version?.startsWith(site+'/versions/')))throw Error('Unexpected release site.');
 if((await current()).name!==(mode==='publish'?prepared.baseVersion:prepared.version))throw Error('The live version changed. Review and prepare again.');
 if(mode==='publish'){const candidate=await assets();if(candidate.length!==prepared.assets.length||prepared.assets.some(asset=>candidate.find(file=>file.path===asset.path)?.hash!==asset.hash))throw Error('The candidate changed after preparation.');}
 const version=mode==='publish'?prepared.version:prepared.baseVersion;
 await api(site+'/releases?versionName='+encodeURIComponent(version),'POST',{message:mode==='publish'?'Approved Pocket design promoted to public app; light themes only':'Rollback Pocket public promotion'});
 const published=await current();
 if(published.name!==version||digest(await list(version))!==(mode==='publish'?prepared.fileDigest:prepared.beforeDigest)||!sameHostingConfig(published.config,mode==='publish'?prepared.config:prepared.beforeConfig))throw Error('Release verification failed.');
 console.log(JSON.stringify({published:true,mode,version,preservedExistingFiles:prepared.preservedExistingFiles,url:'https://elsewhere.web.app/'}));
}
