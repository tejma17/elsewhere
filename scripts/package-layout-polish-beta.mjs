// Three presentation bridges over the exact published beta. Do not rebuild
// unrelated work from the shared tree or write shared generated releases.
import {build,transform} from 'esbuild';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
const root=new URL('../',import.meta.url);
export function layoutPolishHooks(source){
 if(source.includes('__elsewhereLayoutPolish'))throw Error('Review a baseline without the layout extension.');
 const edit=(marker,change)=>{
  if(source.split(marker).length!==2)throw Error('Layout hook changed: '+marker);
  const at=source.indexOf(marker),start=source.lastIndexOf('\nfunction ',at),end=source.indexOf('\n}',at)+2;
  if(start<0||end<2)throw Error('Layout function boundary changed.');
  const original=source.slice(start,end),argument=original.match(/function \w+\((\w+)[,)]/)?.[1];
  if(!argument)throw Error('Layout function arguments changed.');
  source=source.slice(0,start)+change(original,argument)+source.slice(end);
 };
 edit('classList.add("pocket-itinerary")',(body,arg)=>{
  const end=`, ${arg};\n}`;
  if(!body.endsWith(end)||!body.includes('".journal-day-list>.day"'))throw Error('Itinerary refinement changed.');
  return body.slice(0,-end.length)+`, __elsewhereLayoutPolish.refinePocketLayout(${arg})`+end;
 });
 edit('.closest?.("dialog")?.classList.add("pocket-detail-modal"),',(body,arg)=>{
  if(!body.includes('"pocket-detail-modal"')||body.split('\n').length>5)throw Error('Detail mounting changed.');
  return body.slice(0,-2)+`\n  __elsewhereLayoutPolish.sectionPocketDetails(${arg});\n}`;
 });
 edit('class="beta-theme-ground pocket-theme-ground"',(body)=>{
  const start=body.indexOf('return `<div'),end=body.lastIndexOf('`;');
  if(start<0||end<start||!body.includes('pocket-ground-bank'))throw Error('Ground markup changed.');
  return body.slice(0,start)+'return __elsewhereLayoutPolish.fullWidthPocketGround('+body.slice(start+7,end+1)+');'+body.slice(end+2);
 });
 return source;
}
export async function packageLayoutPolishBeta(basePath,output){
 const {payload:base}=await import(pathToFileURL(resolve(basePath)).href);
 const pretty=(await transform(base.js,{loader:'js',minify:false})).code,hooked=layoutPolishHooks(pretty);
 const addon=await build({entryPoints:[fileURLToPath(new URL('beta/pocket-layout-polish.js',root))],bundle:true,write:false,format:'iife',globalName:'__elsewhereLayoutPolish',target:'es2022',minify:true,legalComments:'none'});
 const js=(await transform(addon.outputFiles[0].text+'\n'+hooked,{loader:'js',target:'es2022',minify:true,legalComments:'none'})).code;
 const css=(await transform(await readFile(new URL('beta/pocket-layout-polish.css',root),'utf8'),{loader:'css',target:'es2022',minify:true})).code;
 const payload={...base,js,css:base.css+'\n'+css};
 const digest=value=>"'sha256-"+createHash('sha256').update(value).digest('base64')+"'";
 await mkdir(resolve(output,'supabase/functions/journey-beta'),{recursive:true});
 await writeFile(resolve(output,'supabase/functions/journey-beta/release.mjs'),'// Scoped trip layout update; previous beta preserved.\nexport const payload='+JSON.stringify(payload)+';\n');
 const receipt={htmlPreserved:payload.html===base.html,baseCssPreserved:payload.css.startsWith(base.css),baselineHash:digest(base.js),scriptHash:digest(js),jsBytes:js.length,addedCssBytes:css.length};
 await writeFile(resolve(output,'layout-release.json'),JSON.stringify(receipt,null,2));return receipt;
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const [baseline,output]=process.argv.slice(2);if(!baseline||!output)throw Error('Pass the reviewed baseline module and isolated output directory.');
 console.log(JSON.stringify(await packageLayoutPolishBeta(baseline,output)));
}
