// Isolated additive release over the reviewed beta. This avoids publishing
// unrelated welcome/desktop edits from the shared source tree.
import {build,transform} from 'esbuild';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {weatherApiOrigins} from './lib/live-promotion-config.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const digest=text=>"'sha256-"+createHash('sha256').update(text).digest('base64')+"'";

export function extendPlaceDetailHook(source){
 const marker='["beta-place-details", "locate-place", "select-place"].includes(',start=source.indexOf(marker),end=source.indexOf('\n  if (',start);
 if(start<0||end<0||source.split(marker).length!==2)throw Error('Reviewed place detail branch changed');
 let body=source.slice(start,end);
 const title=body.match(/title: (\w+)\((\w+)\.title\), wide: (\w+)/),entry=body.match(/editAction: (\w+) \? "edit-entry"/),snapshot=body.match(/(\w+)\.trip\.maps_enabled/),mount=body.match(/onMount: \((\w+)\) => \{/);
 if(!title||!entry||!snapshot||!mount||!body.includes('body: `<div class="beta-place-details">'))throw Error('Reviewed place detail information hook changed');
 const [,escape,place,canMap]=title,record=entry[1],snap=snapshot[1],form=mount[1],mapStart='${'+canMap+' ? \'<div class="beta-place-map"';
 if(!body.includes(mapStart))throw Error('Reviewed place map position changed');
 body=body.replace(title[0],`title: ${escape}(${place}.title), description: ${escape}(${place}.address || ""), wide: ${canMap}`)
  .replace('body: `<div class="beta-place-details">','body: `<div class="beta-place-details">${__elsewhereWeatherBeta.placeDetailIntro('+snap+','+place+','+record+')}')
  .replace(mapStart,'<section data-place-weather hidden aria-label="Visit weather"></section>'+mapStart)
  .replace(mount[0],mount[0]+`\n      __elsewhereWeatherBeta.mountPlaceDetailWeather(${form},${snap},${place},${record});`);
 return source.slice(0,start)+body+source.slice(end);
}
export function extendWeatherHooks(source){
 if(source.includes('__elsewhereWeatherBeta'))throw Error('Use the original reviewed beta as the base, not a previously extended weather release.');
 const marker='querySelectorAll(".journal-day-list>.day")',at=source.indexOf(marker);
 if(at<0)throw Error('Reviewed itinerary hook missing');
 const start=source.lastIndexOf('\nfunction ',at),end=source.indexOf('\n}',at)+2,original=source.slice(start,end);
 const args=original.match(/function \w+\((\w+), (\w+), \w+, \w+\)/);
 if(!args||!original.includes('".day-route>.entry"')||!original.includes('"pocket-itinerary"'))throw Error('Reviewed itinerary hook changed');
 const [,content,snapshot]=args,suffix=`, ${content};\n}`;
 if(!original.endsWith(suffix))throw Error('Reviewed itinerary return changed');
 const changed=original.slice(0,-suffix.length)+`, __elsewhereWeatherBeta.refineItineraryWeather(${content}, ${snapshot})`+suffix;
 source=source.slice(0,start)+changed+source.slice(end);

 const actionPattern=/async function \w+\(\{ action: (\w+), id: \w+, source: (\w+), snapshot: \w+, state: \w+, store: \w+, dialogs: (\w+), render:/g;
 const actions=[...source.matchAll(actionPattern)];if(actions.length!==1)throw Error('Reviewed trip action hook changed');
 const action=actions[0],body=source.indexOf('  if (',action.index),names=action.slice(1);
 if(!source.slice(body,body+90).includes('"pocket-expense-details"'))throw Error('Reviewed action entry changed');
 const actionHook=`  if (await __elsewhereWeatherBeta.handleWeatherAction({action:${names[0]},source:${names[1]},dialogs:${names[2]}})) return true;\n`;
 source=source.slice(0,body)+actionHook+source.slice(body);
 source=extendPlaceDetailHook(source);

 const runtime='document.documentElement.dataset.theme = "light"';
 if(source.split(runtime).length!==2)throw Error('Reviewed runtime hook changed');
 source=source.replace(runtime,'__elsewhereWeatherBeta.installItineraryWeather();\n  '+runtime);

 // Preserve the existing account/trip/dialog context. Weather uses only saved
 // trip information and Open-Meteo, with no map-search quota or extra store.
 const controller=/if \(await \w+\(\{ action: \w+, id: \w+, source: \w+, snapshot: (\w+), state: \w+, store: (\w+), dialogs: (\w+), render: (\w+), refresh:/g;
 const calls=[...source.matchAll(controller)];if(calls.length!==1)throw Error('Reviewed weather context hook changed');
 const [,snap,store,dialogs,render]=calls[0],renderStart=source.indexOf(`\nfunction ${render}() {`),renderEnd=source.indexOf('\n}',renderStart);
 if(renderStart<0||renderEnd<0)throw Error('Reviewed render lifecycle missing');
 const renderBody=source.slice(renderStart,renderEnd),capture=renderBody.match(/let (\w+) = (\w+)\((\w+)\);/);
 if(!capture||!renderBody.includes('.page('))throw Error('Reviewed shell capture changed');
 source=source.slice(0,renderStart)+renderBody.replace(capture[0],capture[0]+`\n  __elsewhereWeatherBeta.configureWeatherContext({store:${store},snapshot:${snap},dialogs:${dialogs}});`)+source.slice(renderEnd);
 const [,shell,captureName,root]=capture,captureStart=source.indexOf(`\nfunction ${captureName}(`),captureEnd=source.indexOf('\n}',captureStart)+2;
 const captureBody=source.slice(captureStart,captureEnd),captureArg=captureBody.match(/function \w+\((\w+)\)/)?.[1];
 if(!captureArg||!captureBody.includes('tabsTop:'))throw Error('Reviewed viewport capture changed');
 source=source.slice(0,captureStart)+captureBody.replace(/tabsTop: (\w+) \};/,`tabsTop: $1, viewport: __elsewhereWeatherBeta.captureItineraryViewport(${captureArg}) };`)+source.slice(captureEnd);
 const restoreName=renderBody.match(new RegExp(`(\\w+)\\(${root}, ${shell}\\)`))?.[1];
 if(!restoreName)throw Error('Reviewed viewport restore call changed');
 const restoreStart=source.indexOf(`\nfunction ${restoreName}(`),restoreEnd=source.indexOf('\n}',restoreStart),restoreBody=source.slice(restoreStart,restoreEnd);
 const restoreArgs=restoreBody.match(/function \w+\((\w+), (\w+)\)/),guard=restoreBody.match(/if \((\w+)\?\.trip === (\w+) && \w+\.account === (\w+) && \w+\)/),view=restoreBody.match(/if \(\w+\.view !== (\w+)\)/);
 if(!restoreArgs||!guard||!view||!restoreBody.includes('.beta-all-tabs'))throw Error('Reviewed viewport restore changed');
 source=source.slice(0,restoreEnd)+`\n  if(${restoreArgs[2]}?.trip===${guard[2]}&&${restoreArgs[2]}.account===${guard[3]}&&${restoreArgs[2]}.view===${view[1]})__elsewhereWeatherBeta.restoreItineraryViewport(${restoreArgs[1]},${restoreArgs[2]}.viewport);`+source.slice(restoreEnd);
 return source;
}
export function weatherCsp(policy,previous,next){
 if(!policy.includes(previous))throw Error('Base release and beta CSP do not match');
 return policy.replace(previous,next).replace(/(connect-src[^;]*)/,line=>{for(const origin of weatherApiOrigins)if(!line.split(/\s+/).includes(origin))line+=' '+origin;return line;});
}
export async function packageWeatherBeta(basePath){
 if(!basePath)throw Error('Pass the reviewed baseline release module path.');
 const {payload:base}=await import(pathToFileURL(resolve(basePath)).href);
 const pretty=(await transform(base.js,{loader:'js',target:'es2022',minify:false})).code;
 const hooks=extendWeatherHooks(pretty);
 const addon=await build({entryPoints:[resolve(root,'beta/itinerary-weather.js')],external:['/js/maps.js'],bundle:true,format:'iife',globalName:'__elsewhereWeatherBeta',platform:'browser',target:'es2022',write:false,minify:true,legalComments:'none'});
 const js=(await transform(addon.outputFiles[0].text+'\n'+hooks,{loader:'js',target:'es2022',minify:true,legalComments:'none'})).code;
 const extraCss=(await transform(await readFile(resolve(root,'beta/itinerary-weather.css'),'utf8'),{loader:'css',target:'es2022',minify:true,legalComments:'none'})).code;
 const payload={...base,js,css:base.css+'\n'+extraCss};
 const file=resolve(root,'firebase.json'),firebase=JSON.parse(await readFile(file,'utf8'));
 const {payload:current}=await import(pathToFileURL(resolve(root,'supabase/functions/journey-beta/release.mjs')).href+'?weatherBuild='+Date.now());
 for(const source of ['/beta{,.html}','/beta/**']){
  const rule=firebase.hosting.headers.find(row=>row.source===source)?.headers.find(row=>row.key==='Content-Security-Policy');
  if(!rule)throw Error('Beta CSP is missing');
  const existingWeather=current.html===base.html&&current.css.startsWith(base.css)&&current.js.includes('https://api.open-meteo.com/v1/forecast');
  const previous=rule.value.includes(digest(base.js))?digest(base.js):existingWeather?digest(current.js):digest(base.js);
  rule.value=weatherCsp(rule.value,previous,digest(js));
 }
 await writeFile(resolve(root,'supabase/functions/journey-beta/release.mjs'),'// Generated additive weather beta; public files and unrelated beta screens preserved.\nexport const payload='+JSON.stringify(payload)+';\n');
 await writeFile(file,JSON.stringify(firebase,null,2)+'\n');
 console.log(JSON.stringify({weatherOnly:true,htmlUnchanged:payload.html===base.html,baseCssPreserved:payload.css.startsWith(base.css),javascriptBytes:Buffer.byteLength(js),addedCssBytes:Buffer.byteLength(extraCss),scriptSha256:digest(js)}));
 return payload;
}
if(process.argv[1]===fileURLToPath(import.meta.url))await packageWeatherBeta(process.argv[2]);
