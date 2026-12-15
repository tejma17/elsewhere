// Add notification delivery/details to the current deployed app only. Never
// rebuild unrelated Home/landing/desktop work from the shared source tree.
import {build,transform} from 'esbuild';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const root=new URL('../',import.meta.url),hash=bytes=>createHash('sha256').update(bytes).digest('hex');
export function patchNotificationController(source){
 if(source.includes('__elsewhereActivityUpdate'))throw Error('Use the reviewed unpatched public baseline.');
 const factories=[...source.matchAll(/function (\w+)\(\{ getStore: (\w+), toast: (\w+) \}\)/g)];
 if(factories.length!==1)throw Error('Public notification controller changed; review before replacing it.');
 const name=factories[0][1],calls=[...source.matchAll(new RegExp('\\b'+name+'\\(\\{','g'))].filter(m=>source.slice(m.index-9,m.index)!=='function ');
 if(calls.length!==1)throw Error('Expected exactly one notification-controller instance.');
 source=source.slice(0,calls[0].index)+'__elsewhereActivityUpdate.createActivityNotifications'+source.slice(calls[0].index+name.length);
 const links=[...source.matchAll(/function (\w+)\((\w+)\) \{\n  if \(\2\.event_type === "trip_deleted"\) return "\/trips";\n  if \(\2\.category === "account"\) return "\/connections";/g)];
 if(links.length!==1)throw Error('Public notification link helper changed; review before replacing it.');
 const link=links[0],end=source.indexOf('\n}',link.index)+2;if(end<2)throw Error('Notification link helper is incomplete.');
 return source.slice(0,link.index)+`function ${link[1]}(${link[2]}) {return __elsewhereActivityUpdate.activityLink(${link[2]});}`+source.slice(end);
}
export function patchNotificationWorker(source,{oldJs,oldCss,jsPath,cssPath,revision}){
 const before="data:{url:'/notifications'}";if(source.split(before).length!==2)throw Error('Public activity push route changed; review its worker.');
 if(!source.includes(oldJs)||!source.includes(oldCss)||!/^const CACHE = "elsewhere-shell-[^"]+";/m.test(source))throw Error('Public worker cache baseline changed.');
 return source.replace(before,'data:{url:`/notifications?notice=${payload.id}`}')
  .replaceAll(oldJs,jsPath).replaceAll(oldCss,cssPath).replace(/^const CACHE = "elsewhere-shell-[^"]+";/m,`const CACHE = "elsewhere-shell-notifications-${revision}";`);
}
export async function notificationScript(patched){
 const entry=fileURLToPath(new URL('public/js/activity-notifications.js',root));
 const addon=await build({stdin:{contents:`export {createActivityNotifications,activityLink} from ${JSON.stringify(entry)};`,resolveDir:fileURLToPath(root)},bundle:true,write:false,minify:true,format:'iife',globalName:'__elsewhereActivityUpdate',target:'es2022',plugins:[{name:'reuse-existing-config',setup(plugin){plugin.onResolve({filter:/(^|\/)config\.js$/},()=>({path:'config',namespace:'activity-config'}));plugin.onLoad({filter:/.*/,namespace:'activity-config'},()=>({contents:'export const config=__elsewhereActivityConfig;',loader:'js'}));}}]});
 return (await transform(`import {config as __elsewhereActivityConfig} from '/config.js';\n`+addon.outputFiles[0].text+'\n'+patched,{loader:'js',minify:true,target:'es2022',legalComments:'none'})).code;
}
export async function notificationStyles(){
 const detailStyles=await readFile(new URL('public/notifications.css',root),'utf8'),marker='/* One readable change log,';
 if(detailStyles.split(marker).length!==2)throw Error('Notification detail stylesheet marker changed.');
 const addition=marker+detailStyles.split(marker)[1];
 const scopedStyles=await readFile(new URL('beta/activity-details.css',root),'utf8');
 return (await transform(addition+'\n'+scopedStyles,{loader:'css',minify:true,target:'es2022'})).code;
}
export async function packageNotificationUpdate(baseline,output){
 await mkdir(output,{recursive:true});const read=name=>readFile(baseline+'/'+name,'utf8');
 const [html,source,style,worker,paths]=await Promise.all(['index.html','app.js','app.css','sw.js','paths.json'].map(read));
 const {js:oldJs,css:oldCss}=JSON.parse(paths),pretty=(await transform(source,{loader:'js',minify:false})).code;
 const patched=patchNotificationController(pretty);
 const js=await notificationScript(patched);
 const css=style+'\n'+await notificationStyles();
 const jsPath='/pocket-assets/app.'+hash(js).slice(0,16)+'.js',cssPath='/pocket-assets/app.'+hash(css).slice(0,16)+'.css';
 const nextHtml=html.replaceAll(oldJs,jsPath).replaceAll(oldCss,cssPath);
 if(nextHtml===html||nextHtml.includes(oldJs)||nextHtml.includes(oldCss))throw Error('Public document asset replacement failed.');
 const sw=patchNotificationWorker(worker,{oldJs,oldCss,jsPath,cssPath,revision:hash(js).slice(0,16)});
 const contents={'/index.html':nextHtml,'/sw.js':sw,[jsPath]:js,[cssPath]:css},files=[];
 for(const [path,content]of Object.entries(contents)){
  const target=output+path;await mkdir(fileURLToPath(new URL('.',new URL('file://'+target))),{recursive:true});await writeFile(target,content);files.push({path,source:target,sha256:hash(content)});
 }
 const release={version:'notification-update-v1',jsPath,cssPath,baseline:[{path:'/index.html',sha256:hash(html)},{path:'/sw.js',sha256:hash(worker)}],files};
 await writeFile(output+'/release.json',JSON.stringify(release,null,2));return release;
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const [baseline,output]=process.argv.slice(2);if(!baseline||!output)throw Error('Pass the saved baseline and isolated output directories.');
 const release=await packageNotificationUpdate(baseline,output);console.log(JSON.stringify({packaged:true,jsPath:release.jsPath,cssPath:release.cssPath,files:release.files.map(f=>f.path),unrelatedPublicSourceUsed:false}));
}
