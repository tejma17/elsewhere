// Owner build step only. Firebase remains static; no Node runtime is deployed.
import {build,transform} from 'esbuild';
import {readFile,writeFile,copyFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {betaConnectionsSource} from '../beta/build-connections.mjs';
import {betaSharePennyPresentation} from '../beta/build-finance.mjs';
import {betaChecklistFeedbackSource} from '../beta/build-checklist.mjs';
import {betaPreloadSource} from '../beta/build-preload.mjs';
import {betaNavigationSource} from '../beta/build-navigation.mjs';
import {publicPocketSource} from '../beta/build-public.mjs';
import {betaDialogNavigationSource} from '../beta/build-dialog-navigation.mjs';
import {betaFormPresentationSource} from '../beta/build-form-presentation.mjs';
import {betaHomeAgendaSource} from '../beta/build-home-agenda.mjs';
import {weatherApiOrigins} from './lib/live-promotion-config.mjs';
const root=new URL('../',import.meta.url),path=p=>fileURLToPath(new URL(p,root));
const loaderModule=await build({entryPoints:[path('beta/loading.js')],bundle:true,format:'esm',platform:'node',write:false,minify:true});
const {journeyLoader}=await import('data:text/javascript;base64,'+Buffer.from(loaderModule.outputFiles[0].text).toString('base64'));
export function betaAppSource(source){
 const replace=(before,after)=>{if(!source.includes(before))throw new Error('Beta adapter needs review: '+before.slice(0,65));source=source.replace(before,after);};
 source=source.replaceAll('location.pathname','betaPath()').replaceAll('history.pushState(','betaPush(').replaceAll('history.replaceState(','betaReplace(');
 source=`import {configureWeatherContext} from '${path('beta/itinerary-weather.js')}';\nimport {openWelcomeApp} from '${path('beta/welcome-page.js')}';\nimport {mountBetaConnectionsPage} from '${path('beta/connections.js')}';\nimport {handleBetaAction} from '${path('beta/actions.js')}';\nimport {installPocketTouchDrag} from '${path('beta/pocket-touch-drag.js')}';\nimport {betaPath,betaPush,betaReplace,captureBetaShell,restoreBetaShell,commitBetaRender,mountBetaScenery,installBetaRuntime,transitionTripNavigation,transitionTripHistory,waitForTripGlide} from '${path('beta/runtime.js')}';\nfunction installBetaItineraryDrag(options){\n installItineraryDrag(options);\n installPocketTouchDrag({...options,getContext:()=>({store,owner:store?.user?.id||'',account:store?.authUser?.id||store?.user?.id||''})});\n}\n`+source;
 replace('installItineraryDrag({','installBetaItineraryDrag({');
 replace('  header,','  header,\n  connectionsPage,\n  youPage,');
 replace('            featuredTrips,\n            new Date(),\n            !store.local && (!navigator.onLine || store.offlineHome),','            featuredTrips,\n            new Date(),\n            !store.local && (!navigator.onLine || store.offlineHome),\n            store.guest?null:store.user,');
 replace('const realPage = () =>','const realPage = () =>\n  /^\\/you\\/?$/.test(betaPath()) ? \"you\" :\n  /^\\/connections\\/?$/.test(betaPath()) ? \"connections\" :');
 replace('    : page() === \"notifications\"','    : page() === \"you\"\n      ? youPage(store.guest?null:store.user,!navigator.onLine)\n    : page() === \"connections\"\n      ? connectionsPage() + footer()\n    : page() === \"notifications\"');
 source=source.replaceAll('[\"help\",\"notifications\"]','[\"help\",\"notifications\",\"connections\",\"you\"]');
 replace('  mountCollectionTools(app);','  mountCollectionTools(app);\n  void mountBetaConnectionsPage(app,store);');
 replace('async function navigate(path, { fromTour = false, replace = false } = {}) {','async function navigate(path, options = {}) {\n  return transitionTripNavigation(app,path,()=>navigateBetaPage(path,options));\n}\nasync function navigateBetaPage(path, { fromTour = false, replace = false } = {}) {');
 replace('window.addEventListener("popstate", () => route());','window.addEventListener("popstate", () => {void transitionTripHistory(app,route).catch(error=>toast(error,true));});');
 replace('async function route() {','async function route() {\n  const betaPreviousSnapshot=snapshot;');
 replace('  trips = [],','  trips = [],\n  betaLibraryOwner = null,');
 replace('      trips = rows;','      trips = rows;betaLibraryOwner=owner;');
 replace('    app.prepend(loading);','    const betaWarmHome=!id&&page()===\"dashboard\"&&featuredOwner===store.user?.id&&trips.length,betaWarmTrips=!id&&page()===\"trips\"&&betaLibraryOwner===store.user?.id&&trips.length;\n    if(betaWarmHome||betaWarmTrips){if(betaWarmHome&&betaPreviousSnapshot&&homeTrip(trips)?.id===betaPreviousSnapshot.trip.id)featuredTrips=[{trip:betaPreviousSnapshot.trip,snapshot:betaPreviousSnapshot,loading:false}];render();}else app.prepend(loading);');
 replace('  if (!revealGuideChapter()) window.scrollTo({ top: 0, behavior: \"instant\" });','  revealGuideChapter();');
 replace('function render() {','function render() {\n  const betaShell=captureBetaShell(app);\n  configureWeatherContext({store,snapshot,dialogs});');
 replace('  app.innerHTML =','  commitBetaRender(app,');
 replace('  if (isHome) ensureHomeImage();','  const betaWelcome=main.includes(\'class="elsewhere-landing"\');');
 replace('  homeAtmosphere.hidden = !isHome;','  homeAtmosphere.hidden = !isHome||betaWelcome||Boolean(app.querySelector(".beta-home .ongoing-trip-card"));\n  if (!homeAtmosphere.hidden) ensureHomeImage();');
 replace(' + main;',' + main,{account:store.user?.id||\"\"});');
 replace('  usage.page(page(),','  restoreBetaShell(app,betaShell);\n  usage.page(page(),');
 replace('  mountTripScenery(app, snapshot);','  mountBetaScenery(app);');
 replace('  tab: "itinerary",','  betaRoute: false,\n  tab: "itinerary",');
 replace('    state.tab = ["itinerary",','    state.betaRoute=false;state.betaDayPage=undefined;state.betaDay=null;\n    state.tab = ["itinerary",');
 replace('documentsView({ documents: uploads, _offline: !navigator.onLine }','documentsView({ documents: uploads.map(row=>({...row,trip_name:trips.find(t=>t.id===row.trip_id)?.name||row.trip_name})), trips, _offline: !navigator.onLine }');
 source=source.replaceAll('class="container uploads-page"','class="beta-main beta-documents uploads-page"');
 replace('  const { action, id } = source.dataset;','  const { action, id } = source.dataset;\n  if(action==="welcome-open"){openWelcomeApp();render();window.scrollTo({top:0,behavior:"instant"});document.getElementById("main")?.focus({preventScroll:true});return;}\n  if(await handleBetaAction({action,id,source,snapshot,state,store,dialogs,render,refresh,mutate,openItineraryDay,toast}))return;\n  if(action==="beta-route"&&snapshot){state.betaRoute=true;state.tab="itinerary";render();return;}\n  if(action==="beta-tools"&&snapshot){await dialogs.present({title:"Trip tools",body:`<div class="beta-tools-menu">${[["places","Places"],["documents","Documents"],["checklist","Checklist"],["people","People & settings"]].map(([id,label])=>`<button type="button" class="btn secondary" data-action="tab" data-tab="${id}">${label}</button>`).join("")}</div>`});return;}\n  if(action==="tab"||action==="view-expenses"){state.betaRoute=false;if(modal.open)modal.close();}');
 replace('    if (action === "select-place") {','    if (action === "select-place") {\n      state.betaRoute=Boolean(snapshot.trip.maps_enabled);');
 replace('    if (action === "locate-place") {','    if (action === "locate-place") {\n      state.betaRoute=true;');
 replace('  store = await createStore({ deferLocalSync: true });','  installBetaRuntime({onDayChange:key=>{if(state.betaDay!==key)state.betaDayPage=undefined;state.betaDay=key;},onDaySelect:(key,mode)=>{state.betaDayPage=undefined;if(mode==="map"){state.mapDay=key;render();}else {state.betaDay=key;render();void handleBetaAction({action:"jump-day",source:{dataset:{day:key}},snapshot,state,store,dialogs,render,refresh,mutate,openItineraryDay,toast});}}});\n  store = await createStore({ deferLocalSync: true });');
 // The beta is online-only and must never register/cache its private release.
 replace('if ("serviceWorker" in navigator)', 'if (false && "serviceWorker" in navigator)');
 return betaHomeAgendaSource(betaChecklistFeedbackSource(betaNavigationSource(betaPreloadSource(source,path('beta/trip-preload.js')),path('beta/pocket-navigation.js'),path('beta/dialog-navigation.js'),path('beta/runtime.js')),path('beta/checklist-feedback.js')),path('beta/home-agenda.js'));
}
// Preserve SharePenny source ownership and mutations; adapt only its beta presentation.
function betaSharePennySource(source){return betaSharePennyPresentation(source,path('beta/finance.js'));}
export async function bundlePocket({live=false}={}){
 const adapt=(source,file)=>live?publicPocketSource(source,file):source;
 const result=await build({entryPoints:[path('public/js/app.js')],bundle:true,format:'esm',target:'es2022',platform:'browser',write:false,minify:true,legalComments:'none',plugins:[{name:'journey-beta',setup(plugin){
 // The colour studio is a separate owner-only page. Do not initialise the
 // application store, handlers or realtime subscriptions in its preview.
 if(!live)plugin.onResolve({filter:/\/public\/js\/app\.js$/},args=>args.kind==='entry-point'?{path:'theme-studio-router',namespace:'beta-entry'}:undefined);
 if(!live)plugin.onLoad({filter:/.*/,namespace:'beta-entry'},()=>({contents:`import {mountDarkThemeStudio} from ${JSON.stringify(path('beta/theme-studio.js'))};import {mountWelcomePreview} from ${JSON.stringify(path('beta/welcome-preview.js'))};if(/^\\/beta\\/welcome\\/?$/.test(location.pathname))mountWelcomePreview();else if(/^\\/beta\\/theme-studio\\/?$/.test(location.pathname))mountDarkThemeStudio();else import(${JSON.stringify(path('public/js/app.js'))});`,loader:'js',resolveDir:path('beta/')}));
 plugin.onResolve({filter:/^\.\/views\.js$/},args=>args.importer===path('public/js/app.js')?{path:path('beta/views.js')}:undefined);
 plugin.onResolve({filter:/^\.\/(?:pdf|image)-document-viewer\.js$/},args=>args.importer===path('public/js/dialogs.js')?{path:path('beta/document-viewers.js')}:undefined);
 plugin.onResolve({filter:/^\.\/page-motion\.js$/},args=>args.importer===path('public/js/app.js')?{path:path('beta/runtime.js')}:undefined);
 plugin.onResolve({filter:/^\/js\/maps\.js$/},args=>({path:args.path,external:true}));
 plugin.onResolve({filter:/^\/vendor\//},args=>({path:args.path,external:true}));
 plugin.onResolve({filter:/(^|\/)config\.js$/},()=>({path:'/config.js',external:true}));
 plugin.onLoad({filter:/\/public\/js\/ai-account\.js$/},async args=>({contents:betaConnectionsSource(await readFile(args.path,'utf8')),loader:'js',resolveDir:path('public/js/')}));
 plugin.onLoad({filter:/\/public\/js\/sharepenny-view\.js$/},async args=>({contents:betaSharePennySource(await readFile(args.path,'utf8')),loader:'js',resolveDir:path('public/js/')}));
 plugin.onLoad({filter:/\/public\/js\/dialogs\.js$/},async args=>{
  const source=betaDialogNavigationSource(await readFile(args.path,'utf8'),path('beta/dialog-navigation.js'));
  return{contents:live?source:betaFormPresentationSource(source,path('beta/pocket-forms.js')),loader:'js',resolveDir:path('public/js/')};
 });
 plugin.onLoad({filter:/\/public\/js\/app\.js$/},async args=>({contents:adapt(betaAppSource(await readFile(args.path,'utf8')),args.path),loader:'js',resolveDir:path('public/js/')}));
 if(live)plugin.onLoad({filter:/\/beta\/.*\.js$/},async args=>({contents:adapt(await readFile(args.path,'utf8'),args.path),loader:'js',resolveDir:fileURLToPath(new URL('.',new URL('file://'+args.path)))}));
}}]});
 return live?result.outputFiles[0].text:result.outputFiles[0].text.replaceAll('/assets/welcome/','/beta-assets/welcome/');
}
export async function packageJourneyBeta(){
// Publish artwork only under the beta asset namespace. Keep public app files intact.
for(const [source,target] of [
 ['assets/welcome/holiday-world-desktop.webp','holiday-world-desktop.webp'],
 ['assets/welcome/holiday-world-mobile.webp','holiday-world-mobile.webp'],
 ['assets/welcome/providers/chatgpt.svg','providers/chatgpt.svg'],
 ['assets/welcome/providers/claude.svg','providers/claude.svg'],
 ['assets/welcome/providers/gemini.png','providers/gemini.png'],
 ['assets/fonts/manrope-latin.woff2','manrope-latin.woff2'],
 ['assets/fonts/OFL-Manrope.txt','OFL-Manrope.txt'],
]){
 const destination=path('public/beta-assets/welcome/'+target);
 await mkdir(fileURLToPath(new URL('.',new URL('file://'+destination))),{recursive:true});
 await copyFile(path('public/'+source),destination);
}
const js=await bundlePocket(),publicHtml=await readFile(path('beta/base-index.html'),'utf8');
const styles=[...publicHtml.matchAll(/<link\s+rel="stylesheet"\s+href="([^"]+)"\s*\/?\s*>/g)].map(m=>m[1]);
const cssUrl=(css,source)=>css.replace(/url\((['"]?)(?!data:|https?:|\/|#)([^)'"\s]+)\1\)/g,(_,quote,url)=>`url(${quote}${new URL(url,'https://elsewhere.web.app'+source).pathname}${quote})`);
let css='';for(const url of styles)css+=cssUrl(await readFile(path('public'+url),'utf8'),url)+'\n';
// Production structural/form CSS remains a low-priority foundation. The
// approved Pocket files are the only beta presentation; prior design drafts
// are deliberately not imported or copied into this release.
css='@layer journeyLegacy{'+css.replace(/!important\b/g,'')+'}\n';
for(const filename of ['pocket-base.css','loading.css','pocket-shell.css','pocket-collections.css','pocket-documents.css','pocket-finance.css','pocket-itinerary.css','pocket-touch-drag.css','pocket-scenery.css','pocket-title-motion.css','connections.css','pocket-polish.css','pocket-desktop.css','pocket-foundations.css','activity-details.css','itinerary-sharing.css','theme-studio.css','welcome-page.css'])css+='\n'+await readFile(path('beta/'+filename),'utf8');
css=css.replaceAll('/assets/fonts/manrope-latin.woff2','/beta-assets/welcome/manrope-latin.woff2');
css+='\n'+await readFile(path('beta/itinerary-weather.css'),'utf8');
css+='\n'+await readFile(path('beta/pocket-forms.css'),'utf8');
css+='\n'+await readFile(path('beta/pocket-layout-polish.css'),'utf8');
css+='\n'+await readFile(path('beta/home-agenda.css'),'utf8');
css+='\n'+await readFile(path('beta/home-quick-access.css'),'utf8');
css+='\n'+await readFile(path('beta/itinerary-ai.css'),'utf8');
const body=publicHtml.split('<body>')[1].split('</body>')[0].replace(/(<div id="app">)[\s\S]*?(<\/div>\s*<dialog id="modal")/,`$1${journeyLoader({fullscreen:true})}</div><dialog id="modal"`);
css=(await transform(css,{loader:'css',minify:true,target:'es2022',legalComments:'none'})).code;
const payload={version:'journey-beta-v1',html:body,css,js};
await writeFile(path('supabase/functions/journey-beta/release.mjs'),'// Generated by scripts/package-journey-beta.mjs. Owner-only response; do not publish as a static asset.\nexport const payload='+JSON.stringify(payload)+';\n');
const configFile=path('firebase.json'),firebase=JSON.parse(await readFile(configFile,'utf8'));
const betaRewrite={source:'/beta{,/**}',destination:'/beta.html'};
// Separate patterns avoid glob ambiguities on the root route.
firebase.hosting.rewrites=firebase.hosting.rewrites.filter(row=>!['/beta','/beta/**'].includes(row.source));firebase.hosting.rewrites.unshift({source:'/beta',destination:'/beta.html'},{source:'/beta/**',destination:'/beta.html'});
const base=firebase.hosting.headers.find(row=>row.source==='**').headers.find(row=>row.key==='Content-Security-Policy').value;
const hash="'sha256-"+createHash('sha256').update(js).digest('base64')+"'";
// The beta PDF exporter fetches only its visible map tiles in the originating
// app context. This retains the provider's real origin referrer, checks HTTP
// failures, and embeds blobs into print instead of exporting error images.
const policy=base.replace("script-src 'self'",`script-src 'self' ${hash}`).replace(/(connect-src[^;]*)/,line=>`${line} ${weatherApiOrigins.filter(origin=>!line.split(/\s+/).includes(origin)).join(' ')}`.trimEnd());
firebase.hosting.headers=firebase.hosting.headers.filter(row=>!['/beta{,/**}','/beta{,.html}','/beta/**'].includes(row.source));
for(const source of ['/beta{,.html}','/beta/**'])firebase.hosting.headers.push({source,headers:[{key:'Cache-Control',value:'private, no-store, max-age=0'},{key:'Content-Security-Policy',value:policy},{key:'X-Robots-Tag',value:'noindex, nofollow'},{key:'Referrer-Policy',value:'no-referrer'}]});
await writeFile(configFile,JSON.stringify(firebase,null,2)+'\n');
console.log(JSON.stringify({version:payload.version,javascriptBytes:Buffer.byteLength(js),cssBytes:Buffer.byteLength(css),protectedBundle:true,scriptSha256:hash}));
return payload;
}
if(process.argv[1]===fileURLToPath(import.meta.url))await packageJourneyBeta();
