// Connected beta navigation only. Public routing, stores and permissions stay intact.
export function betaNavigationSource(source,modulePath,dialogModulePath,runtimePath){
 const replace=(before,after)=>{if(!source.includes(before))throw new Error('Pocket navigation adapter needs review: '+before.slice(0,90));source=source.replace(before,after);};
 source=`import {createPocketNavigation,setPocketNavigation,pocketTripView} from ${JSON.stringify(modulePath)};\nimport {syncPocketDialogNavigation,closePocketDialogsForNavigation} from ${JSON.stringify(dialogModulePath)};\nimport {betaUrl} from ${JSON.stringify(runtimePath)};\nlet betaNavigation;\n`+source;
 const begin=source.indexOf('async function navigateBetaPage('),end=source.indexOf('\nfunction render() {',begin);
 if(begin<0||end<0)throw new Error('Pocket navigation adapter needs the beta navigate boundary');
 source=source.slice(0,begin)+`async function navigateBetaPage(path, {fromTour=false,replace=false}={}) {
  if(!fromTour)tour.close("skipped",false);
  await closePocketDialogsForNavigation();
  if(!await betaNavigation.navigate(betaUrl(path))){betaPush({tripReturn:"/"},"",path);await route();}
  if(fromTour)return;
  const main=document.getElementById("main");
  if(main&&!main.contains(document.activeElement))main.focus({preventScroll:true});
  revealGuideChapter();
}`+source.slice(end);
 replace('window.addEventListener("popstate", () => {void transitionTripHistory(app,route).catch(error=>toast(error,true));});','window.addEventListener("popstate", event => {void betaNavigation?.handlePop(event)?.catch(error=>toast(error,true));});');
 replace('  const { action, id } = source.dataset;',`  const { action, id } = source.dataset;
  if(source.hasAttribute('data-pocket-back')){await betaNavigation.back();return;}
  if(currentTrip()&&['tab','view-expenses','beta-route'].includes(action)){
    const tab=action==='beta-route'?'map':action==='view-expenses'?'expenses':source.dataset.tab;
    if(['itinerary','map','places','checklist','documents','expenses','people'].includes(tab)){
      if(snapshot?._offline&&!['itinerary','places','documents','expenses'].includes(tab))return;
      await closePocketDialogsForNavigation();
      await betaNavigation.navigate('/beta/trips/'+currentTrip()+'?tab='+tab);return;
    }
  }`);
 replace('    const url = new URL(nav.href);',`    if(nav.hasAttribute('data-pocket-back')){await betaNavigation.back();return;}
    const url = new URL(nav.href);`);
 replace('    state.betaRoute=false;state.betaDayPage=undefined;state.betaDay=null;','    state.betaRoute=pocketTripView(location.href).betaRoute;state.betaDayPage=undefined;state.betaDay=null;');
 replace('  store.onAuthChange = () => {','  store.onAuthChange = async () => {');
 replace('    betaTripPreload.clear();betaOpeningPreview=null;','    betaTripPreload.clear();betaOpeningPreview=null;\n    await closePocketDialogsForNavigation();await betaNavigation.dismissDialogs();');
 replace('  dialogs = createLazyDialogs({',`  betaNavigation=createPocketNavigation({history,location,base:document.documentElement.hasAttribute('data-pocket-live')?'':'/beta',onChange:async change=>{
    await syncPocketDialogNavigation(change);
    if(change.to?.kind==='dialog'||change.from?.url===change.to?.url)return;
    const update=()=>{
      const id=currentTrip();
      if(id&&(snapshot?.trip.id===id||betaOpeningPreview?.trip.id===id)){
        Object.assign(state,pocketTripView(location.href));render();return;
      }
      return route();
    };
    if(change.source==='pop')await transitionTripHistory(app,update);else await update();
  }});
  setPocketNavigation(betaNavigation);
  await betaNavigation.recover();
  dialogs = createLazyDialogs({`);
 return source;
}
