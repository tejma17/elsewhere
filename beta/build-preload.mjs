// Beta-only controller adaptation. The public app and store keep their existing
// fetch/mutation paths; only beta's opening reads share a short-lived warm plan.
export function betaPreloadSource(source, modulePath) {
  const replace = (before, after) => {
    if (!source.includes(before)) throw new Error('Pocket preload adapter needs review: ' + before.slice(0, 90));
    source = source.replace(before, after);
  };
  source = `import {createPocketTripPreload} from ${JSON.stringify(modulePath)};\n` + source;
  replace('let store,', `let betaOpeningPreview=null,betaOpeningTrip=null;
const betaTripPreload=createPocketTripPreload({getStore:()=>store,onPreview:(id,plan)=>{
 const generation=routeGeneration;
 const commit=()=>{
  if(generation===routeGeneration&&currentTrip()===id&&!snapshot){betaOpeningPreview=plan;previewTrip=plan.trip;state.betaDay??=plan._pocketDay;render();}
 };
 const glide=waitForTripGlide(app,id);
 if(glide)void glide.then(commit).catch(()=>{});else commit();
}});
let store,`);
  replace('  const betaPreviousSnapshot=snapshot;', '  const betaPreviousSnapshot=snapshot;\n  betaOpeningPreview=null;betaOpeningTrip=currentTrip();');
  replace('    const betaWarmHome=', `    if(id&&!snapshot){const prepared=betaTripPreload.peek(id);if(prepared?._pocketPartial){betaOpeningPreview=prepared;previewTrip=prepared.trip;state.betaDay??=prepared._pocketDay;}else if(prepared){snapshot=prepared;previewTrip=null;}else{const known=trips.find(trip=>trip.id===id);if(known)void betaTripPreload.warm(known,{opening:true}).catch(()=>{});}}
    const betaWarmHome=`);
  replace('if(betaWarmHome||betaWarmTrips){', 'if(betaWarmHome||betaWarmTrips||Boolean(id&&(snapshot||betaOpeningPreview))){');
  replace('next=await store.snapshot(id,{cacheItinerary:true});', 'next=await betaTripPreload.load(id,{cacheItinerary:true,reuse:betaOpeningTrip===id});if(betaOpeningTrip===id)betaOpeningTrip=null;');
  replace('    snapshot = next;', '    snapshot = next;betaOpeningPreview=null;');
  replace('    if (currentTrip() !== id) return;\n    if(skipUnchanged', `    if (currentTrip() !== id) return;
    const glide=waitForTripGlide(app,id);
    if(glide){
      const generation=routeGeneration,owner=store.user?.id;
      await glide;
      if(generation!==routeGeneration||owner!==store.user?.id||currentTrip()!==id)return;
    }
    if(skipUnchanged`);
  replace('      if(error.kind==="permission")', '      if(error.kind==="pocket-superseded")return;\n      if(error.kind==="permission")');
  replace('snapshot: old?.snapshot || null, loading: !old?.snapshot', 'snapshot: old?.snapshot?._pocketPartial?{...old.snapshot,trip:{...old.snapshot.trip,total_minor:chosen.total_minor,_totalsLoading:chosen._totalsLoading}}:old?.snapshot || betaTripPreload.peek(chosen.id), loading: !(old?.snapshot || betaTripPreload.peek(chosen.id))');
  replace('      featuredTrips = chosen ?', '      if(chosen)betaTripPreload.updateMetadata(chosen);\n      featuredTrips = chosen ?');
  replace('void store.snapshot(chosen.id).then(plan => {', `void betaTripPreload.warm(chosen,{onDay:plan=>{
        if(!current()||featuredTrips[0]?.trip.id!==chosen.id)return;
        featuredTrips[0]={...featuredTrips[0],snapshot:plan,loading:false};render();
      }}).then(plan => {`);
  replace('workspaceLoading(previewTrip, { tripReturn:', 'workspaceLoading(previewTrip, { ...state, preview:betaOpeningPreview, tripReturn:');
  replace('  const { action, id } = source.dataset;', `  const { action, id } = source.dataset;
  if(betaOpeningPreview&&!snapshot&&currentTrip()){
    if(action==='tab'&&['itinerary','places','checklist','documents','expenses','people'].includes(source.dataset.tab)){state.tab=source.dataset.tab;state.betaRoute=false;render();}
    else if(action==='view-expenses'){state.tab='expenses';state.betaRoute=false;render();}
    else if(action==='beta-route'){state.betaRoute=true;render();}
    return;
  }`);
  replace('state.betaDay=key;render();void handleBetaAction', 'state.betaDay=key;if(!snapshot){render();return;}void handleBetaAction');
  replace('if (!tourDemo && page() === "trip" && state.tab === "checklist")', 'if (!tourDemo && page() === "trip" && snapshot && state.tab === "checklist")');
  replace('async function mutate(fn, source, allowOffline = false) {', 'async function mutate(fn, source, allowOffline = false) {\n  betaTripPreload.invalidate(currentTrip());');
  replace('  store.onAuthChange = () => {', '  store.onAuthChange = () => {\n    betaTripPreload.clear();betaOpeningPreview=null;');
  replace('  } catch (error) {\n    app.innerHTML =', '  } catch (error) {\n    if(generation!==routeGeneration)return;\n    app.innerHTML =');
  return source;
}
