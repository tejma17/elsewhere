// Promote the exact reviewed release, not a rebuild of unrelated local drafts.
import {parse} from 'acorn';
import {build,transform} from 'esbuild';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,dirname} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';

export const approvedBetaHash='DqeUoxuZPiGWXDCwxsN4JOxV/WR0fIt70z2QaVug/wM=';
const root=fileURLToPath(new URL('../',import.meta.url));
const hash=value=>createHash('sha256').update(value).digest('hex');
function walk(node,visit,parent){
 if(!node||typeof node!=='object')return;
 if(node.type)visit(node,parent);
 for(const [key,value] of Object.entries(node))if(!['start','end'].includes(key)){
  if(Array.isArray(value))value.forEach(child=>walk(child,visit,node));
  else if(value&&typeof value==='object')walk(value,visit,node);
 }
}
function edits(source,changes){
 const ordered=changes.sort((a,b)=>b.start-a.start);let edge=source.length;
 for(const change of ordered){if(change.end>edge)throw Error('Overlapping release edits.');source=source.slice(0,change.start)+change.text+source.slice(change.end);edge=change.start;}
 return source;
}
export async function publicApprovedBeta(javascript,appSource){
 if(createHash('sha256').update(javascript).digest('base64')!==approvedBetaHash)throw Error('Approved beta changed; review before promotion.');
 const source=(await transform(javascript,{loader:'js',minify:false})).code;
 const tree=parse(source,{ecmaVersion:'latest',sourceType:'module'}),changes=[],covered=[],proof={routeEdits:0};
 const replace=(node,text)=>{changes.push({start:node.start,end:node.end,text});covered.push([node.start,node.end]);};
 const nodes=[];walk(tree,(node,parent)=>nodes.push({node,parent}));
 const one=(predicate,label)=>{const found=nodes.filter(({node,parent})=>predicate(node,parent));if(found.length!==1)throw Error('Release baseline needs review: '+label+' ('+found.length+')');return found[0].node;};
 const entry=one((n,p)=>n.type==='ConditionalExpression'&&p?.type==='ExpressionStatement'&&source.slice(n.start,n.end).startsWith('/^\\/beta\\/welcome'),'entry');
 replace(entry,source.slice(entry.alternate.alternate.start,entry.alternate.alternate.end));
 const initializers=one(n=>n.type==='ExpressionStatement'&&source.slice(n.start,n.end)==='On(), Eh(), Ah();','preview initializers');replace(initializers,'');
 const gate=one((n,p)=>n.type==='ArrowFunctionExpression'&&p?.type==='AssignmentExpression'&&p.left.name==='qa','weather gate');replace(gate.body,'true');proof.weatherEnabled=true;
 const demo=one(n=>n.type==='FunctionDeclaration'&&n.id?.name==='jv','demo controller');replace(demo.body,'{return {sync(){}};}');
 const demoInit=one(n=>n.type==='CallExpression'&&n.callee.name==='qv','demo init');replace(demoInit,'0');proof.sampleWarningRemoved=true;
 const demoModule=one(n=>n.type==='VariableDeclarator'&&n.id.name==='qv','demo module');replace(demoModule.init,'null');
 const rebase=one(n=>n.type==='FunctionDeclaration'&&n.id?.name==='Gd','connections links');
 const setter=nodes.find(({node})=>node.type==='CallExpression'&&node.start>rebase.start&&node.end<rebase.end&&node.callee.property?.name==='setAttribute'&&node.arguments[0]?.value==='href')?.node;
 if(!setter)throw Error('Connections URL adapter missing.');replace(setter.arguments[1],'r.pathname + r.search + r.hash');
 // The beta helper has an explicit live branch. Keep its regex and beta-only
 // branch intact; rebase rendered links and navigation defaults below.
 const urlHelper=one((n,p)=>n.type==='ArrowFunctionExpression'&&p?.type==='AssignmentExpression'&&p.left.name==='Ya','URL helper');covered.push([urlHelper.start,urlHelper.end]);
 for(const {node,parent} of nodes){
  if(covered.some(([start,end])=>node.start>=start&&node.end<=end))continue;
  if(node.type==='Literal'&&typeof node.value==='string'&&node.value.includes('/beta')){
   let value=node.value;
   if(value==='/beta'){
    const navigationDefault=parent.type==='AssignmentPattern'&&parent.left.name==='a'&&[...nodes].some(({node:fn})=>fn.type==='FunctionDeclaration'&&['od','Ch','Yb'].includes(fn.id?.name)&&node.start>fn.start&&node.end<fn.end);
    value=navigationDefault||parent.type==='BinaryExpression'||parent.type==='CallExpression'||parent.type==='ConditionalExpression'&&source.slice(node.start-80,node.start).includes('data-pocket-live')?'':'/';
   }else value=value.replaceAll('/beta/','/').replaceAll('href="/beta"','href="/"');
   value=value.replace('<span class="beta-label">Beta</span>','').replace('<a href="/">Exit beta</a>','');
   if(value!==node.value){changes.push({start:node.start,end:node.end,text:JSON.stringify(value)});proof.routeEdits++;}
  }
  if(node.type==='TemplateElement'&&node.value.raw.includes('/beta')){
   let value=node.value.raw.replaceAll('/beta/','/').replaceAll('href="/beta"','href="/"');
   if(value.endsWith('/beta')){
    value=value.slice(0,-5);
    const index=parent.quasis.indexOf(node),expression=parent.expressions[index];
    if(expression?.type==='ConditionalExpression'&&expression.consequent.value==='')changes.push({start:expression.start,end:expression.end,text:source.slice(expression.alternate.start,expression.alternate.end)});
   }
   value=value.replace('<span class="beta-label">Beta</span>','').replace('<a href="/">Exit beta</a>','');
   if(value!==node.value.raw){changes.push({start:node.start,end:node.end,text:value});proof.routeEdits++;}
  }
 }
 // Restore the production worker registration removed by the private build.
 const workerStart=appSource.indexOf('if ("serviceWorker" in navigator) {'),workerEnd=appSource.indexOf('\n\ntry {\n  store = await createStore',workerStart);
 if(workerStart<0||workerEnd<workerStart)throw Error('Production worker registration needs review.');
 let worker=appSource.slice(workerStart,workerEnd);
 const names={store:'J',page:'xe',state:'te',render:'we',firstScreen:'gy',afterPaint:'Vc'};
 const workerTree=parse(worker,{ecmaVersion:'latest'}),workerEdits=[];
 walk(workerTree,(node,parent)=>{if(node.type==='Identifier'&&names[node.name]&&!(parent.type==='MemberExpression'&&parent.property===node&&!parent.computed))workerEdits.push({start:node.start,end:node.end,text:names[node.name]});});
 worker=edits(worker,workerEdits);
 const initializer=one(n=>n.type==='VariableDeclarator'&&n.id.name==='a2','application initializer');
 const tryNode=initializer.init.arguments[0].body.body.filter(n=>n.type==='TryStatement').at(-1);
 if(!tryNode||!source.slice(tryNode.start,tryNode.start+1000).includes('J = await wm('))throw Error('Application startup needs review.');
 changes.push({start:tryNode.start,end:tryNode.start,text:worker+'\n'});proof.offlineRegistrationRestored=true;
 const adapted=edits(source,changes);
 const result=await build({stdin:{contents:adapted,resolveDir:root,loader:'js'},bundle:true,format:'esm',platform:'browser',target:'es2022',minify:true,treeShaking:true,write:false,legalComments:'none',external:['/config.js','/js/maps.js','/vendor/*']});
 const js=result.outputFiles[0].text;
 for(const privateText of ['Dark theme colours.','Find your evening colours','theme-studio-router','data-theme-studio','67255c39-fa25-4d7f-b8fc-ee9a2a10b84b','Example: rain chance rises from 35% to 85%'])if(js.includes(privateText))throw Error('Private preview code retained: '+privateText);
 return {js,proof,adapted};
}

export async function packageApprovedBeta({releasePath,baselineDir,outputDir}){
 const {payload}=await import(pathToFileURL(resolve(releasePath)).href);
 const appSource=await readFile(resolve(root,'public/js/app.js'),'utf8'),{js,proof}=await publicApprovedBeta(payload.js,appSource);
 const read=name=>readFile(resolve(baselineDir,name),'utf8');
 const css=payload.css+'\nhtml[data-pocket-live]{color-scheme:light;--boot-paper:#edf6f6}html[data-pocket-live] [data-action="toggle-theme"]{display:none!important}html[data-pocket-live] #app>.initial-loading .boot-loader-logo{width:68px;height:68px}@media(max-width:600px){html[data-pocket-live] #app>.initial-loading .boot-loader-logo{width:64px;height:64px}}';
 const jsPath=`/pocket-assets/app.${hash(js).slice(0,16)}.js`,cssPath=`/pocket-assets/app.${hash(css).slice(0,16)}.css`;
 const beforeHTML=await read('_index.html'),oldJS=beforeHTML.match(/\/pocket-assets\/app\.[a-f0-9]+\.js/)[0],oldCSS=beforeHTML.match(/\/pocket-assets\/app\.[a-f0-9]+\.css/)[0];
 const html=beforeHTML.replace(oldJS,jsPath).replace(oldCSS,cssPath).replaceAll('#eaf2f7','#edf6f6');
 const theme=(await read('_js_theme.js')).replaceAll('#eaf2f7','#edf6f6');
 const manifest=JSON.parse(await read('_manifest.webmanifest'));manifest.background_color='#edf6f6';manifest.theme_color='#edf6f6';
 let sw=(await read('_sw.js')).replace(/const CACHE = "[^"]+";/,`const CACHE = "elsewhere-shell-pocket-${hash(js+css+theme).slice(0,16)}";`).replaceAll(oldJS,jsPath).replaceAll(oldCSS,cssPath);
 const landingAssets=[...new Set([...js.matchAll(/\/beta-assets\/welcome\/[a-zA-Z0-9_./-]+\.(?:webp|svg|woff2)/g)].map(match=>match[0]))];
 sw=sw.replace('const SHELL = [','const SHELL = [\n'+landingAssets.filter(path=>!sw.includes(JSON.stringify(path))).map(path=>'  '+JSON.stringify(path)+',').join('\n'));
 const files=new Map([['/index.html',html],['/connections.html',html],['/js/theme.js',theme],['/manifest.webmanifest',JSON.stringify(manifest,null,2)+'\n'],['/sw.js',sw],['/legal/privacy.html',await read('_legal_privacy.html')],[jsPath,js],[cssPath,css]]);
 const entries=[];
 for(const [path,content] of files){const destination=resolve(outputDir,'.'+path);await mkdir(dirname(destination),{recursive:true});await writeFile(destination,content);entries.push({path,source:destination,sha256:hash(content)});}
 const release={version:'pocket-live-v1',createdAt:new Date().toISOString(),approvedBetaHash,proof,files:entries,jsPath,cssPath,landingAssets};
 await writeFile(resolve(outputDir,'release.json'),JSON.stringify(release,null,2)+'\n');
 return release;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [releasePath,baselineDir,outputDir,...extra]=process.argv.slice(2);if(!outputDir||extra.length)throw Error('Use <downloaded-beta-release.mjs> <public-baseline-dir> <output-dir>.');
 const release=await packageApprovedBeta({releasePath,baselineDir,outputDir});console.log(JSON.stringify({packaged:true,...release,files:release.files.map(({path,sha256})=>({path,sha256}))}));
}
