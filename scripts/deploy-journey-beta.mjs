// Preserve the live file manifest. Public fixes require their explicit flag;
// ordinary beta releases exclude all public startup and trip-link assets.
import {readFile,writeFile} from 'node:fs/promises';
import {homedir,tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {payload} from '../supabase/functions/journey-beta/release.mjs';
const loaderFix=process.argv.includes('--loader-fix');
const tripLinkFix=process.argv.includes('--trip-link-fix');
const [mode,manifest,...extra]=process.argv.slice(2).filter(value=>!['--loader-fix','--trip-link-fix'].includes(value)),site='sites/elsewhere',base='https://firebasehosting.googleapis.com/v1beta1/';
if(extra.length||!['inspect','prepare','publish'].includes(mode)||mode==='publish'&&!manifest||mode!=='publish'&&manifest)throw Error('Use inspect, prepare, or publish <prepared manifest>, with the matching public-fix flags.');
const credentials=JSON.parse(await readFile(join(homedir(),'.config/configstore/firebase-tools.json'),'utf8'));
const token=credentials.tokens?.access_token;if(!token)throw Error('Sign in with the Firebase CLI first.');
const api=async(path,method='GET',body)=>{
 const response=await fetch(base+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)});
 if(!response.ok)throw Error(`Firebase Hosting ${method} failed (${response.status}). Refresh Firebase CLI sign-in and retry.`);
 return response.json();
};
const current=async()=>{const result=await api(site+'/releases?pageSize=1');const value=result.releases?.[0]?.version;if(!value?.name?.startsWith(site+'/versions/'))throw Error('Live Hosting release could not be verified.');return value;};
const listFiles=async(version)=>{let files=[],page='';do{const result=await api(version+'/files?pageSize=1000'+(page?'&pageToken='+encodeURIComponent(page):''));files.push(...(result.files||[]));page=result.nextPageToken||'';}while(page);return files;};
const digest=files=>createHash('sha256').update(JSON.stringify(files.map(f=>[f.path,f.hash]).sort((a,b)=>a[0].localeCompare(b[0])))).digest('hex');
const newBetaAssets=new Set(['/beta-assets/home-islands-mobile.webp','/beta-assets/home-islands-wide.webp',
 '/beta-assets/welcome/holiday-world-desktop.webp','/beta-assets/welcome/holiday-world-mobile.webp',
 '/beta-assets/welcome/providers/chatgpt.svg','/beta-assets/welcome/providers/claude.svg','/beta-assets/welcome/providers/gemini.png',
 '/beta-assets/welcome/manrope-latin.woff2','/beta-assets/welcome/OFL-Manrope.txt']);
const publicLoaderAssets=['/index.html','/itinerary.html','/js/boot.js','/loading.css','/sw.js'];
const publicTripLinkAssets=['/js/app.js','/js/trip-links.js','/js/itinerary-sharing.js','/manifest.webmanifest','/itinerary.html','/sw.js'];
const newPublicTripLinkAssets=new Set(['/js/trip-links.js']);
const changedPublicAssets=changed=>({updatedPublicLoaderAssets:loaderFix?changed.filter(path=>publicLoaderAssets.includes(path)):[],updatedPublicTripLinkAssets:tripLinkFix?changed.filter(path=>publicTripLinkAssets.includes(path)):[]});
const betaAssetChanges=changed=>changed.filter(path=>!publicLoaderAssets.includes(path)&&!publicTripLinkAssets.includes(path));
const gateAssets=async()=>Promise.all([...new Set(['/beta.html','/beta-gate.css','/js/beta-gate.js',...newBetaAssets,...(loaderFix?publicLoaderAssets:[]),...(tripLinkFix?publicTripLinkAssets:[])])].map(async path=>{const bytes=gzipSync(await readFile(new URL('../public'+path,import.meta.url)),{level:9});return{path,bytes,hash:createHash('sha256').update(bytes).digest('hex')};}));
if(mode==='prepare'||mode==='inspect'){
 const before=await current(),original=await listFiles(before.name),assets=await gateAssets(),local=JSON.parse(await readFile(new URL('../firebase.json',import.meta.url),'utf8'));
 if(assets.some(asset=>!newBetaAssets.has(asset.path)&&!(tripLinkFix&&newPublicTripLinkAssets.has(asset.path))&&!original.some(file=>file.path===asset.path)))throw Error('An existing release asset is absent from live Hosting.');
 const files=[...original.map(file=>{const asset=assets.find(asset=>asset.path===file.path);return asset?{...file,hash:asset.hash}:file;}),...assets.filter(asset=>!original.some(file=>file.path===asset.path)).map(({path,hash})=>({path,hash}))],changed=assets.filter(asset=>original.find(file=>file.path===asset.path)?.hash!==asset.hash).map(asset=>asset.path);
 const hash="'sha256-"+createHash('sha256').update(payload.js).digest('base64')+"'",config=structuredClone(before.config);
 for(const pattern of ['/beta{,.html}','/beta/**']){
  const remote=config.headers.find(h=>h.glob===pattern),localRule=local.hosting.headers.find(h=>h.source===pattern),csp=localRule?.headers.find(h=>h.key==='Content-Security-Policy')?.value;
  if(!remote||!csp?.includes(hash))throw Error('Beta CSP configuration does not match the packaged release.');
  const cspKey=Object.keys(remote.headers).find(key=>key.toLowerCase()==='content-security-policy');if(!cspKey)throw Error('Live beta CSP is missing.');remote.headers[cspKey]=csp;
 }
 if(mode==='inspect'){const clean=value=>{const copy=structuredClone(value);for(const h of copy.headers||[])if(['/beta{,.html}','/beta/**'].includes(h.glob))for(const k of Object.keys(h.headers))if(k.toLowerCase()==='content-security-policy')h.headers[k]='<beta release hash>';return JSON.stringify(copy);};if(clean(config)!==clean(before.config))throw Error('Unexpected non-beta config difference.');console.log(JSON.stringify({readOnly:true,baseVersion:before.name,unchangedFiles:files.length-changed.length,publicConfigUnchanged:true,betaOnlyChanges:['/beta CSP','/beta/** CSP',...betaAssetChanges(changed)],publicLoaderChanges:loaderFix?changed.filter(path=>publicLoaderAssets.includes(path)):[],...changedPublicAssets(changed)}));process.exit(0);}
 const version=await api(site+'/versions','POST',{config});
 for(let offset=0;offset<files.length;offset+=1000){const result=await api(version.name+':populateFiles','POST',{files:Object.fromEntries(files.slice(offset,offset+1000).map(f=>[f.path,f.hash]))});for(const hash of result.uploadRequiredHashes||[]){const asset=assets.find(asset=>asset.hash===hash);if(!asset)throw Error('An unchanged live file needs re-uploading; no release was published.');const url=new URL(result.uploadUrl);if(url.origin!=='https://upload-firebasehosting.googleapis.com'||!url.pathname.includes('/'+version.name+'/files'))throw Error('Unexpected Hosting upload destination.');const response=await fetch(url.href.replace(/\/$/,'')+'/'+hash,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/octet-stream'},body:asset.bytes,signal:AbortSignal.timeout(30000)});if(!response.ok)throw Error('Beta access-screen upload failed; no release was published.');}}
 await api(version.name+'?updateMask=status','PATCH',{status:'FINALIZED'});
 const copy=await listFiles(version.name);if(digest(copy)!==digest(files))throw Error('File preservation check failed; no release was published.');
 const path=join(tmpdir(),'elsewhere-beta-prepared-'+Date.now()+'.json');await writeFile(path,JSON.stringify({baseVersion:before.name,version:version.name,fileDigest:digest(files),fileCount:files.length,gateAssets:assets.map(({path,hash})=>({path,hash})),changedGateAssets:changed,scriptHash:hash,loaderFix,tripLinkFix}));
 console.log(JSON.stringify({preparedManifest:path,version:version.name,unchangedFiles:files.length-changed.length,changedGateAssets:changed,...changedPublicAssets(changed),changedRules:['/beta{,.html} CSP','/beta/** CSP']}));
}else{
 if(!manifest)throw Error('Pass the prepared manifest path.');const prepared=JSON.parse(await readFile(manifest,'utf8'));
 if(Boolean(prepared.loaderFix)!==loaderFix)throw Error('The loader-fix flag must match the prepared release.');
 if(Boolean(prepared.tripLinkFix)!==tripLinkFix)throw Error('The trip-link-fix flag must match the prepared release.');
 if(!prepared.version?.startsWith(site+'/versions/'))throw Error('Unexpected Hosting site.');
 if((await current()).name!==prepared.baseVersion)throw Error('Another Hosting release was published. Prepare again to preserve its changes.');
 const hash="'sha256-"+createHash('sha256').update(payload.js).digest('base64')+"'";if(hash!==prepared.scriptHash)throw Error('The bundle changed after preparation. Prepare again.');
 const assets=await gateAssets();if(prepared.gateAssets?.some(asset=>assets.find(file=>file.path===asset.path)?.hash!==asset.hash))throw Error('The beta access screen changed after preparation. Prepare again.');
 await api(site+'/releases?versionName='+encodeURIComponent(prepared.version),'POST',{message:tripLinkFix?'Owner-only Pocket refinements and scoped public trip-link/PWA fix':loaderFix?'Owner-only Pocket refinements and scoped public startup loader fix':'Owner-only illustrated journey beta; public files preserved'});
 if((await current()).name!==prepared.version||digest(await listFiles(prepared.version))!==prepared.fileDigest)throw Error('Release verification needs review.');
 console.log(JSON.stringify({published:true,version:prepared.version,unchangedPublicFiles:prepared.fileCount-(prepared.changedGateAssets?.length||0),updatedBetaAssets:betaAssetChanges(prepared.changedGateAssets||[]),...changedPublicAssets(prepared.changedGateAssets||[]),url:'https://elsewhere.web.app/beta'}));
}
