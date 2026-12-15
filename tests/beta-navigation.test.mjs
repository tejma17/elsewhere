import test from 'node:test';
import assert from 'node:assert/strict';
import {transitionTripNavigation,transitionTripHistory,animatePageChange,waitForTripGlide} from '../beta/runtime.js';
import {queueHomeAgendaFocus} from '../beta/home-agenda.js';

test('Home banner transitions once its trip header is ready, without waiting for all trip data',async()=>{
  let finishData,transitionFinished=false,navigations=0;
  const attributes=new Set(),root={querySelector:selector=>selector==='.beta-home-trip-banner'||(navigations&&selector==='.beta-trip-main [data-beta-trip-id]')?{dataset:{betaTripId:'trip'}}:null};
  globalThis.matchMedia=()=>({matches:false});globalThis.window={scrollTo(){}};
  globalThis.document={documentElement:{setAttribute:name=>attributes.add(name),removeAttribute:name=>attributes.delete(name)},startViewTransition(update){const updateCallbackDone=Promise.resolve().then(update);return{updateCallbackDone,finished:updateCallbackDone.then(()=>{transitionFinished=true;})};}};
  const pending=transitionTripNavigation(root,'/trips/trip',()=>{
    navigations++;animatePageChange(root,{pageKey:'trip',viewKey:'itinerary'});
    return new Promise(resolve=>{finishData=resolve;});
  });
  await new Promise(setImmediate);
  assert.equal(transitionFinished,true);assert.equal(navigations,1);
  finishData();await pending;assert.equal(attributes.size,0);
});

test('reduced motion and unavailable transitions navigate normally',async()=>{
  let navigations=0;
  globalThis.matchMedia=()=>({matches:true});globalThis.document={startViewTransition(){throw Error('Should not animate');}};
  const root={querySelector:()=>({dataset:{betaTripId:'trip'}})},navigate=()=>++navigations;
  assert.equal(await transitionTripNavigation(root,'/trips/trip',navigate),1);
  globalThis.matchMedia=()=>({matches:false});delete document.startViewTransition;
  assert.equal(await transitionTripNavigation(root,'/trips/trip',navigate),2);
});

test('returning Home transitions from its cached banner before the refresh finishes',async()=>{
  let finishRefresh,closed=false;
  const attributes=new Set(),root={querySelector:selector=>selector==='.beta-trip-main [data-beta-trip-id]'?{dataset:{betaTripId:'trip'}}:selector.includes('beta-home-trip-banner')?{dataset:{betaTripId:'trip'}}:selector.includes('beta-home')?{}:null};
  globalThis.matchMedia=()=>({matches:false});globalThis.window={scrollTo(){}};
  globalThis.document={documentElement:{setAttribute:name=>attributes.add(name),removeAttribute:name=>attributes.delete(name)},startViewTransition(update){const updateCallbackDone=Promise.resolve().then(update);return{updateCallbackDone,finished:updateCallbackDone.then(()=>{closed=true;})};}};
  const pending=transitionTripNavigation(root,'/',()=>{
    animatePageChange(root,{pageKey:'dashboard',viewKey:''});
    return new Promise(resolve=>{finishRefresh=resolve;});
  });
  await new Promise(setImmediate);
  assert.equal(closed,true);
  finishRefresh();await pending;assert.equal(attributes.size,0);
});


test('browser Back and Forward animate the existing banner without pushing another history entry',async()=>{
  let finishRefresh,closed=false,transitionCount=0,navigations=0;
  const attributes=new Set(),root={querySelector:selector=>selector==='.beta-trip-main [data-beta-trip-id]'?{dataset:{betaTripId:'trip'}}:selector.includes('beta-home-trip-banner')?{dataset:{betaTripId:'trip'}}:selector.includes('beta-home')?{}:null};
  globalThis.location={pathname:'/beta',search:'',hash:''};
  globalThis.history={pushState(){throw Error('History traversal must not push a route');},replaceState(){throw Error('History traversal must not replace a route');}};
  globalThis.matchMedia=()=>({matches:false});globalThis.window={scrollTo(){}};
  globalThis.document={documentElement:{setAttribute:name=>attributes.add(name),removeAttribute:name=>attributes.delete(name)},startViewTransition(update){transitionCount++;const updateCallbackDone=Promise.resolve().then(update);return{updateCallbackDone,finished:updateCallbackDone.then(()=>{closed=true;})};}};
  const pending=transitionTripHistory(root,()=>{navigations++;animatePageChange(root,{pageKey:'dashboard',viewKey:''});return new Promise(resolve=>{finishRefresh=resolve;});});
  await new Promise(setImmediate);
  assert.equal(closed,true);assert.equal(transitionCount,1);assert.equal(navigations,1);finishRefresh();await pending;assert.equal(attributes.size,0);
  location.pathname='/beta/trips/trip';
  const openingRoot={querySelector:selector=>selector==='.beta-home-trip-banner'||(navigations===2&&selector==='.beta-trip-main [data-beta-trip-id]')?{dataset:{betaTripId:'trip'}}:null};
  await transitionTripHistory(openingRoot,()=>{navigations++;animatePageChange(openingRoot,{pageKey:'trip',viewKey:'itinerary'});});
  assert.equal(transitionCount,2);assert.equal(navigations,2);assert.equal(attributes.size,0);
});

test('Trips library cards transition in both directions and restore the library scroll without awaiting a network refresh',async()=>{
 let view='library',finishRefresh,transitions=0,sourceMarked=false,targetMarked=false;
 const marker=which=>({dataset:which==='hero'?{betaTripId:'trip'}:{betaOpenTrip:'trip'},setAttribute(name){if(name==='data-beta-transition-banner'){if(view==='library')sourceMarked=true;else targetMarked=true;}},removeAttribute(){}});
 const card=marker('card'),hero=marker('hero'),scrolls=[];
 const root={querySelector:selector=>selector==='.beta-home-trip-banner'?null:selector.includes('.trip-card[')?view==='library'?card:null:selector==='.beta-trip-main [data-beta-trip-id]'?view==='trip'?hero:null:selector==='.beta-trips'&&view==='library'?{}:null};
 globalThis.matchMedia=()=>({matches:false});globalThis.window={scrollY:560,scrollTo:value=>scrolls.push(value.top)};
 globalThis.document={documentElement:{setAttribute(){},removeAttribute(){}},startViewTransition(update){transitions++;const updateCallbackDone=Promise.resolve().then(update);return{updateCallbackDone,finished:updateCallbackDone};}};
 await transitionTripNavigation(root,'/beta/trips/trip?tab=itinerary',()=>{view='trip';animatePageChange(root,{pageKey:'trip',viewKey:'itinerary'});});
 assert.equal(sourceMarked,true);assert.equal(targetMarked,true);assert.equal(transitions,1);assert.equal(scrolls.at(-1),0);
 const closing=transitionTripNavigation(root,'/beta/trips',()=>{view='library';animatePageChange(root,{pageKey:'trips',viewKey:''});return new Promise(resolve=>{finishRefresh=resolve;});});
 await new Promise(setImmediate);assert.equal(transitions,2);assert.equal(scrolls.at(-1),560);finishRefresh();await closing;
});

test('closing a scrolled-away hero uses a root transition without a named offscreen flight or a preparatory scroll',async()=>{
 for(const [bounds,expectedGlide]of [[{top:-2200,bottom:-1850},false],[{top:900,bottom:1250},false],[{top:-180,bottom:170},true],[{top:50,bottom:400},true]]){
  let view='trip',transitions=0;const attributes=new Set(),marked=[],scrolls=[];
  const hero={dataset:{betaTripId:'trip'},getBoundingClientRect:()=>bounds,setAttribute:name=>marked.push(['hero',name]),removeAttribute(){}},card={dataset:{betaTripId:'trip'},setAttribute:name=>marked.push(['card',name]),removeAttribute(){}};
  const root={querySelector:selector=>selector==='.beta-trip-main [data-beta-trip-id]'?view==='trip'?hero:null:selector==='.beta-home-trip-banner'?view==='home'?card:null:selector==='.beta-home'&&view==='home'?{}:null};
  globalThis.matchMedia=()=>({matches:false});globalThis.window={innerHeight:800,scrollY:2400,scrollTo:value=>scrolls.push(value.top)};
  globalThis.document={documentElement:{setAttribute:name=>attributes.add(name),removeAttribute:name=>attributes.delete(name)},startViewTransition(update){transitions++;assert.deepEqual(scrolls,[],'a close must never jump to the old photograph before capture');const updateCallbackDone=Promise.resolve().then(update);return{updateCallbackDone,finished:updateCallbackDone};}};
  await transitionTripNavigation(root,'/beta',()=>{assert.deepEqual(scrolls,[]);view='home';animatePageChange(root,{pageKey:'dashboard',viewKey:''});assert.equal(attributes.has('data-beta-trip-glide'),expectedGlide);});
  assert.equal(transitions,1,'a root transition remains available even when the hero has scrolled away');
  assert.equal(marked.length,expectedGlide?2:0,'both snapshots participate together, or neither does');assert.deepEqual(scrolls,[0]);assert.equal(attributes.size,0);
 }
});

test('a matched Home/header flight carries the ink with one shared banner and cleans up the marker',async()=>{
 let view='home';const attributes=new Set();
 const marker=()=>{const properties=new Map(),attrs=new Set();return {dataset:{betaTripId:'trip',betaCoverKey:'same-photo'},attrs,querySelector:()=>({}),style:{getPropertyValue:key=>properties.get(key)||'',setProperty:(key,value)=>properties.set(key,value)},setAttribute:name=>attrs.add(name),removeAttribute:name=>attrs.delete(name)};};
 const home=marker(),hero=marker();home.dataset.coverContrast='dark';home.style.setProperty('--p-cover-base','rgb(220 230 240)');
 const root={querySelector:selector=>selector==='.beta-home-trip-banner'?view==='home'?home:null:selector==='.beta-trip-main [data-beta-trip-id]'?view==='trip'?hero:null:selector==='.beta-home'&&view==='home'?{}:null};
 globalThis.matchMedia=()=>({matches:false});globalThis.window={scrollTo(){}};
 globalThis.document={documentElement:{setAttribute:name=>attributes.add(name),removeAttribute:name=>attributes.delete(name)},startViewTransition(update){
  assert.deepEqual([...home.attrs],['data-beta-transition-banner']);
  const updateCallbackDone=Promise.resolve().then(update).then(()=>{
   assert.deepEqual([...hero.attrs],['data-beta-transition-banner']);assert.equal(hero.dataset.coverContrast,'dark');assert.equal(hero.style.getPropertyValue('--p-cover-base'),'rgb(220 230 240)');
  });return {updateCallbackDone,finished:updateCallbackDone};
 }};
 await transitionTripNavigation(root,'/beta/trips/trip',()=>{view='trip';animatePageChange(root,{pageKey:'trip',viewKey:'itinerary'});});
 assert.equal(home.attrs.size,0);assert.equal(hero.attrs.size,0);assert.equal(attributes.size,0);
});

test('opening an agenda stop captures its final scroll and focus without a cover flight',async()=>{
 const href='https://elsewhere.web.app/trips/trip?tab=itinerary&focus=stop&stop=entry',log=[];
 let opened=false,frame;
 const attributes=new Set(),html={hasAttribute:name=>attributes.has(name),setAttribute:name=>attributes.add(name),removeAttribute:name=>attributes.delete(name)};
 const hero={dataset:{betaTripId:'trip'},setAttribute:name=>log.push(name)};
 const stop={dataset:{entry:'entry'},scrollIntoView:()=>log.push('scroll stop'),setAttribute(){},focus:()=>log.push('focus stop')};
 const main={querySelector:()=>hero,querySelectorAll:()=>[{dataset:{day:'today'},querySelectorAll:()=>[stop]}]};
 const root={ownerDocument:{documentElement:html},querySelector:selector=>selector==='.beta-home-trip-banner'&&!opened?hero:selector==='.beta-trip-main [data-beta-trip-id]'&&opened?hero:selector==='.beta-trip-main'&&opened?main:null};
 globalThis.matchMedia=()=>({matches:false});
 globalThis.window={location:{href},scrollTo:()=>log.push('scroll top'),requestAnimationFrame:run=>(frame=run,1),cancelAnimationFrame(){}};
 globalThis.document={documentElement:html,startViewTransition(update){
  assert(!html.hasAttribute('data-beta-trip-glide'));
  const updateCallbackDone=Promise.resolve().then(update).then(()=>assert.deepEqual(log,['scroll stop','focus stop','clean URL']));
  return {updateCallbackDone,finished:updateCallbackDone};
 }};
 await transitionTripNavigation(root,href,()=>{
  opened=true;
  queueHomeAgendaFocus(root,{trip:'trip',date:'today',entry:'entry',href,clean:'/trips/trip?tab=itinerary'},{replace:()=>log.push('clean URL')});
  animatePageChange(root,{pageKey:'trip',viewKey:'itinerary'});
 });
 frame();
 assert.deepEqual(log,['scroll stop','focus stop','clean URL']);
 assert.equal(attributes.size,0);
});

test('a superseded transition cannot perform stale navigation or clear the next transition',async()=>{
 const attributes=new Set(),updates=[],routes=[];let opened=false;
 const root={querySelector:selector=>selector===(opened?'.beta-trip-main [data-beta-trip-id]':'.beta-home-trip-banner')?{dataset:{betaTripId:'trip'}}:null};
 globalThis.matchMedia=()=>({matches:false});globalThis.window={scrollTo(){}};
 globalThis.document={documentElement:{setAttribute:name=>attributes.add(name),removeAttribute:name=>attributes.delete(name)},startViewTransition(update){
  let resolve;
  const updateCallbackDone=new Promise(done=>{resolve=done;});
  updates.push(async()=>{await update();resolve();});
  return {updateCallbackDone,finished:updateCallbackDone,skipTransition:()=>routes.push('skip')};
 }};
 const previous=transitionTripNavigation(root,'/trips/trip',()=>routes.push('stale route'));
 const latest=transitionTripNavigation(root,'/trips/trip',()=>{routes.push('current route');opened=true;animatePageChange(root,{pageKey:'trip',viewKey:'itinerary'});});
 await updates[0]();await previous;
 assert(attributes.has('data-beta-trip-transition'));
 await updates[1]();await latest;
 assert.deepEqual(routes,['skip','current route']);
 assert.equal(attributes.size,0);
});

test('an arriving itinerary can wait for the painted banner without holding up the first frame',async()=>{
 let opened=false,finish,rendered=false;
 const root={querySelector:selector=>selector===(opened?'.beta-trip-main [data-beta-trip-id]':'.beta-home-trip-banner')?{dataset:{betaTripId:'trip'}}:null};
 globalThis.matchMedia=()=>({matches:false});globalThis.window={scrollTo(){}};
 globalThis.document={documentElement:{setAttribute(){},removeAttribute(){}},startViewTransition(update){
  const updateCallbackDone=Promise.resolve().then(update);
  return {updateCallbackDone,finished:updateCallbackDone.then(()=>new Promise(resolve=>{finish=resolve;}))};
 }};
 const navigation=transitionTripNavigation(root,'/trips/trip',async()=>{
  assert.equal(waitForTripGlide(root,'trip'),undefined);
  opened=true;animatePageChange(root,{pageKey:'trip',viewKey:'itinerary'});
  await waitForTripGlide(root,'trip');rendered=true;
 });
 await new Promise(setImmediate);
 assert.equal(typeof finish,'function');assert.equal(rendered,false);
 finish();await navigation;assert.equal(rendered,true);
});

test('a slow destination releases the browser capture while navigation keeps loading',async()=>{
 let finishLoad,skipped,browserReleased;
 const root={querySelector:selector=>selector==='.beta-home-trip-banner'?{dataset:{betaTripId:'trip'}}:null};
 globalThis.matchMedia=()=>({matches:false});globalThis.window={scrollTo(){throw Error('A pending page should keep its scroll');}};
 globalThis.document={documentElement:{setAttribute(){},removeAttribute(){}},startViewTransition(update){
  const updateCallbackDone=Promise.resolve().then(update);
  browserReleased=updateCallbackDone;
  return {updateCallbackDone,finished:updateCallbackDone,skipTransition(){skipped=true;}};
 }};
 const navigation=transitionTripNavigation(root,'/trips/trip',()=>new Promise(resolve=>{finishLoad=resolve;}));
 await browserReleased;assert.equal(skipped,true);
 finishLoad();await navigation;
});
