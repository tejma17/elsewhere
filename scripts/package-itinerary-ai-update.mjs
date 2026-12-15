// Two guarded hooks over the exact live bundle; preserve unrelated releases.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {build,transform} from 'esbuild';
import {parse} from 'acorn';
const root=fileURLToPath(new URL('../',import.meta.url)),sha=value=>createHash('sha256').update(value).digest('hex');
export function patchItineraryAI(source){
 if(source.includes('__elsewhereItineraryAI'))throw Error('Itinerary AI already installed.');
 const nodes=[];
 function walk(n){if(!n||typeof n!=='object')return;if(n.type)nodes.push(n);for(const[k,v]of Object.entries(n))if(!['start','end'].includes(k))Array.isArray(v)?v.forEach(walk):v&&typeof v==='object'&&walk(v);}
 walk(parse(source,{ecmaVersion:'latest',sourceType:'module'}));
 const within=(n,p)=>n.start>=p.start&&n.end<=p.end;
 const one=(items,label)=>{if(items.length!==1)throw Error('Itinerary AI hook changed: '+label+' ('+items.length+')');return items[0];};
 const itinerary=one(nodes.filter(n=>n.type==='FunctionDeclaration'&&source.slice(n.start,n.end).includes('classList.add("pocket-itinerary")')),'itinerary');
 const returned=itinerary.body.body.filter(n=>n.type==='ReturnStatement').at(-1),last=returned?.argument?.expressions?.at(-1);
 if(last?.type!=='Identifier'||last.name!==itinerary.params[0]?.name)throw Error('Itinerary return changed.');
 const flow=nodes.filter(n=>n.type==='FunctionDeclaration'&&source.slice(n.start,n.end).includes('Checking your AI connections')).sort((a,b)=>(a.end-a.start)-(b.end-b.start))[0];
 if(!flow)throw Error('AI dialog changed.');
 const callback=one(nodes.filter(n=>within(n,flow)&&n.type==='ArrowFunctionExpression'&&n.body.type==='BlockStatement'&&n.body.body[0]?.type==='IfStatement'&&source.slice(n.body.body[0].start,n.body.body[0].end).includes('.isConnected')),'connection result');
 const manual=one(nodes.filter(n=>within(n,flow)&&n.type==='AssignmentExpression'&&n.left.type==='MemberExpression'&&n.left.property.name==='onclick'&&n.left.object.type==='CallExpression'&&n.left.object.arguments[0]?.value==='[data-ai-method="manual"]'),'manual flow');
 const form=manual.left.object.callee.object.name,result=callback.params[0]?.name;
 if(!form||!result)throw Error('AI callback arguments changed.');
 const edits=[{at:last.start,text:`__elsewhereItineraryAI.refineItineraryAI(${itinerary.params[0].name},${itinerary.params[1].name}), `},
 {at:callback.body.body[0].end,text:`\nconst __itineraryAiRoute=__elsewhereItineraryAI.aiPlanningRoute(${result});\nif(__itineraryAiRoute==="prompt"){${form}.querySelector('[data-ai-method="manual"]').click();return;}\nif(__itineraryAiRoute==="connected")${form}.querySelector('[data-ai-method="manual"]')?.closest('.ai-method-card')?.remove();\n`}];
 for(const edit of edits.sort((a,b)=>b.at-a.at))source=source.slice(0,edit.at)+edit.text+source.slice(edit.at);
 return {source,proof:{guardedInsertions:2,itinerary:itinerary.id.name,aiDialog:flow.id.name}};
}
export async function packageItineraryAI(baseline,output){
 const read=name=>readFile(resolve(baseline,name),'utf8'),paths=JSON.parse(await read('paths.json'));
 const [original,style,html,worker]=await Promise.all(['app.js','app.css','index.html','sw.js'].map(read));
 const pretty=(await transform(original,{loader:'js',minify:false})).code,{source,proof}=patchItineraryAI(pretty);
 const addon=await build({entryPoints:[resolve(root,'beta/itinerary-ai.js')],bundle:true,format:'iife',globalName:'__elsewhereItineraryAI',target:'es2022',minify:true,write:false,legalComments:'none'});
 const js=(await transform(addon.outputFiles[0].text+'\n'+source,{loader:'js',minify:true,target:'es2022',legalComments:'none'})).code;
 const css=style+'\n'+(await transform(await readFile(resolve(root,'beta/itinerary-ai.css'),'utf8'),{loader:'css',minify:true})).code;
 const jsPath='/pocket-assets/app.'+sha(js).slice(0,16)+'.js',cssPath='/pocket-assets/app.'+sha(css).slice(0,16)+'.css';
 if(![html,worker].every(s=>s.includes(paths.js)&&s.includes(paths.css)))throw Error('Public shell changed.');
 const document=html.replaceAll(paths.js,jsPath).replaceAll(paths.css,cssPath),sw=worker.replaceAll(paths.js,jsPath).replaceAll(paths.css,cssPath).replace(/^const CACHE = "elsewhere-shell-[^"]+";/m,`const CACHE = "elsewhere-shell-pocket-${sha(js+css).slice(0,16)}";`);
 const contents={'/index.html':document,'/connections.html':document,'/sw.js':sw,'/js/theme.js':await read('theme.js'),'/manifest.webmanifest':await read('manifest.webmanifest'),'/legal/privacy.html':await read('privacy.html'),[jsPath]:js,[cssPath]:css},files=[];
 for(const[path,content]of Object.entries(contents)){const source=resolve(output,'.'+path);await mkdir(dirname(source),{recursive:true});await writeFile(source,content);files.push({path,source,sha256:sha(content)});}
 const release={version:'pocket-live-v1',createdAt:new Date().toISOString(),preserveHostingConfig:true,baseline:[{path:'/index.html',sha256:sha(html)},{path:'/sw.js',sha256:sha(worker)}],baselineJs:sha(original),jsPath,cssPath,files,proof};
 await writeFile(resolve(output,'release.json'),JSON.stringify(release,null,2)+'\n');return release;
}
if(process.argv[1]===fileURLToPath(import.meta.url)){const [baseline,output]=process.argv.slice(2);const r=await packageItineraryAI(baseline,output);console.log(JSON.stringify({packaged:true,jsPath:r.jsPath,cssPath:r.cssPath,proof:r.proof}));}
