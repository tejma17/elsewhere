// Add a narrowly scoped Home feature to an exact saved live bundle. Rebuilding
// the shared working tree could otherwise include unrelated design drafts.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {build,transform} from 'esbuild';
import {parse} from 'acorn';
const root=fileURLToPath(new URL('../',import.meta.url)),sha=value=>createHash('sha256').update(value).digest('hex');
function walk(node,visit,parent){if(!node||typeof node!=='object')return;if(node.type)visit(node,parent);for(const [key,value]of Object.entries(node))if(!['start','end'].includes(key)){if(Array.isArray(value))value.forEach(child=>walk(child,visit,node));else if(value&&typeof value==='object')walk(value,visit,node);}}
export function patchHomeAgendaController(source){
 if(source.includes('__elsewhereHomeAgenda'))throw Error('Home agenda already installed.');
 const tree=parse(source,{ecmaVersion:'latest',sourceType:'module'}),nodes=[];walk(tree,(node,parent)=>nodes.push({node,parent}));
 const inside=(node,parent)=>node.start>=parent.start&&node.end<=parent.end;
 const one=(predicate,label)=>{const found=nodes.filter(({node,parent})=>predicate(node,parent));if(found.length!==1)throw Error('Home agenda baseline needs review: '+label+' ('+found.length+')');return found[0];};
 const dashboard=one(node=>node.type==='FunctionDeclaration'&&source.slice(node.start,node.end).includes('class="beta-home-welcome"')&&node.params[0]?.type==='RestElement','Home renderer').node;
 const args=dashboard.params[0].argument.name;
 const fragment=one(node=>node.type==='VariableDeclarator'&&inside(node,dashboard)&&node.init?.type==='CallExpression'&&node.init.arguments[0]?.type==='CallExpression'&&node.init.arguments[0].arguments[0]?.type==='SpreadElement','Home fragment').node.id.name;
 const render=one(node=>node.type==='FunctionDeclaration'&&source.slice(node.start,node.end).includes('classList.toggle("journal-page"')&&source.slice(node.start,node.end).includes('classList.toggle("home-page"'),'app renderer').node;
 const context=one(node=>node.type==='CallExpression'&&inside(node,render)&&node.arguments[0]?.type==='ObjectExpression'&&['store','snapshot','dialogs'].every(key=>node.arguments[0].properties.some(prop=>prop.key?.name===key)),'weather context').node.arguments[0];
 const snapshot=context.properties.find(prop=>prop.key.name==='snapshot').value.name;
 const states=[...new Set(nodes.filter(({node})=>node.type==='MemberExpression'&&inside(node,render)&&node.property.name==='tab'&&node.object.type==='Identifier').map(({node})=>node.object.name))];if(states.length!==1)throw Error('Home agenda state needs review.');
 const state=states[0],rootCall=one(node=>node.type==='CallExpression'&&inside(node,render)&&node.callee.property?.name==='toggle'&&node.arguments[0]?.value==='home-page','application root').node;
 const app=rootCall.callee.object.object.name;
 const preview=one(node=>node.type==='Property'&&inside(node,render)&&node.key?.name==='preview'&&node.value.type==='Identifier','day preview').node.value.name;
 const replace=one((node,parent)=>node.type==='ArrowFunctionExpression'&&parent?.type==='AssignmentExpression'&&source.slice(node.start,node.end).includes('.replaceLocation(')&&source.slice(node.start,node.end).includes('history.replaceState('),'navigation replacement').parent.left.name;
 const lastReturn=dashboard.body.body.filter(node=>node.type==='ReturnStatement').at(-1);if(!lastReturn)throw Error('Home return is missing.');
 const changes=[
  {at:lastReturn.start,text:`__elsewhereHomeAgenda.refineHomeAgenda(${fragment},${args}[3]||[],${args}[4]||new Date());\n`},
  {at:render.body.start+1,text:`\nconst __homeFocus=__elsewhereHomeAgenda.prepareHomeAgendaFocus(${snapshot}||${preview},${state});\n`},
  {at:render.body.end-1,text:`\n__elsewhereHomeAgenda.queueHomeAgendaFocus(${app},__homeFocus,{replace:url=>${replace}(history.state,"",url)});\n`},
 ];
 for(const change of changes.sort((a,b)=>b.at-a.at))source=source.slice(0,change.at)+change.text+source.slice(change.at);
 return {source,proof:{dashboard:dashboard.id.name,render:render.id.name,snapshot,state,preview,root:app,replace,guardedInsertions:changes.length}};
}
export async function homeAgendaScript(original){
 const pretty=(await transform(original,{loader:'js',minify:false})).code,{source,proof}=patchHomeAgendaController(pretty);
 const addon=await build({entryPoints:[resolve(root,'beta/home-agenda.js')],bundle:true,format:'iife',globalName:'__elsewhereHomeAgenda',target:'es2022',minify:true,write:false,legalComments:'none'});
 const js=(await transform(addon.outputFiles[0].text+'\n'+source,{loader:'js',minify:true,target:'es2022',legalComments:'none'})).code;
 return {js,proof};
}
export async function packageHomeAgendaUpdate({baseline,output}){
 const read=name=>readFile(resolve(baseline,name),'utf8'),paths=JSON.parse(await read('paths.json'));
 const [original,style,html,worker]=await Promise.all(['app.js','app.css','index.html','sw.js'].map(read));
 const {js,proof}=await homeAgendaScript(original),css=style+'\n'+(await transform(await readFile(resolve(root,'beta/home-agenda.css'),'utf8'),{loader:'css',minify:true})).code;
 const jsPath='/pocket-assets/app.'+sha(js).slice(0,16)+'.js',cssPath='/pocket-assets/app.'+sha(css).slice(0,16)+'.css';
 if(!html.includes(paths.js)||!html.includes(paths.css)||!worker.includes(paths.js)||!worker.includes(paths.css))throw Error('Public baseline paths changed.');
 const nextHTML=html.replaceAll(paths.js,jsPath).replaceAll(paths.css,cssPath),sw=worker.replaceAll(paths.js,jsPath).replaceAll(paths.css,cssPath).replace(/^const CACHE = "elsewhere-shell-[^"]+";/m,`const CACHE = "elsewhere-shell-pocket-${sha(js+css).slice(0,16)}";`);
 const contents={'/index.html':nextHTML,'/connections.html':nextHTML,'/sw.js':sw,'/js/theme.js':await read('theme.js'),'/manifest.webmanifest':await read('manifest.webmanifest'),'/legal/privacy.html':await read('privacy.html'),[jsPath]:js,[cssPath]:css};
 const files=[];for(const [path,content]of Object.entries(contents)){const source=resolve(output,'.'+path);await mkdir(dirname(source),{recursive:true});await writeFile(source,content);files.push({path,source,sha256:sha(content)});}
 const release={version:'pocket-live-v1',createdAt:new Date().toISOString(),baseline:[{path:'/index.html',sha256:sha(html)},{path:'/sw.js',sha256:sha(worker)}],baselineJs:sha(original),proof,jsPath,cssPath,files};
 await writeFile(resolve(output,'release.json'),JSON.stringify(release,null,2)+'\n');return release;
}
if(process.argv[1]===fileURLToPath(import.meta.url)){const [baseline,output]=process.argv.slice(2);const result=await packageHomeAgendaUpdate({baseline,output});console.log(JSON.stringify({packaged:true,jsPath:result.jsPath,cssPath:result.cssPath,proof:result.proof}));}
