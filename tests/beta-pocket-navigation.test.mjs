import test from 'node:test';
import assert from 'node:assert/strict';
import {createPocketNavigation,pocketPageChain,pocketTripView} from '../beta/pocket-navigation.js';
const id='4be9e877-f6a5-4a0e-b05b-41d75a2ce551',trip=`/beta/trips/${id}`;
function browser(initial='/beta',saved,render=()=>{}){
 const location={origin:'https://elsewhere.web.app'},entries=[{url:'/outside',state:null},{url:initial,state:saved}],changes=[];
 let index=1,navigation,exits=0;
 const update=()=>{const url=new URL(entries[index].url,location.origin);Object.assign(location,{href:url.href,pathname:url.pathname,search:url.search,hash:url.hash});};update();
 const history={get state(){return structuredClone(entries[index].state);},pushState(state,title,url){entries.splice(++index);entries.push({url,state:structuredClone(state)});update();},replaceState(state,title,url){entries[index]={url,state:structuredClone(state)};update();},go(delta){index+=delta;update();if(index===0){exits++;return;}queueMicrotask(()=>navigation.handlePop({state:this.state}));},back(){this.go(-1);}};
 navigation=createPocketNavigation({history,location,makeId:()=>`root-${id}`,onChange:change=>{changes.push(change);return render(change);}});
 const settle=async()=>{await new Promise(setImmediate);await new Promise(setImmediate);};
 return {navigation,history,location,entries,changes,settle,nativeBack:async()=>{history.back();await settle();},nativeForward:async()=>{history.go(1);await settle();},get index(){return index;},get exits(){return exits;}};
}
test('Trips-origin tab changes replace a single leaf; Back reveals Itinerary, Trips, Home, then leaves app',async()=>{
 const b=browser();await b.navigation.navigate('/beta/trips');await b.navigation.navigate(trip);
 for(const tab of ['expenses','places','checklist','people','map','expenses'])await b.navigation.navigate(`${trip}?tab=${tab}`);
 assert.deepEqual(b.entries.slice(1).map(e=>e.url),['/beta','/beta/trips',`${trip}?tab=itinerary`,`${trip}?tab=expenses`]);
 await b.nativeBack();assert.equal(b.location.search,'?tab=itinerary');
 await b.nativeBack();assert.equal(b.location.pathname,'/beta/trips');assert.equal(b.history.state.tripReturn,'/trips');
 await b.nativeBack();assert.equal(b.location.pathname,'/beta');
 await b.nativeBack();assert.equal(b.exits,1);
});
test('Home cards and external trip deep links retain Home while Trips retains its original query/hash',async()=>{
 const home=browser();await home.navigation.navigate(trip);await home.nativeBack();assert.equal(home.location.pathname,'/beta');
 const library=browser();await library.navigation.navigate('/beta/trips?filter=past#saved');await library.navigation.navigate(trip+'?tab=expenses');
 assert.equal(library.history.state.tripReturn,'/trips');await library.nativeBack();assert.equal(library.location.search,'?tab=itinerary');await library.nativeBack();assert.equal(library.location.pathname,'/beta/trips');assert.equal(library.location.search,'?filter=past');assert.equal(library.location.hash,'#saved');
});
test('main destinations replace one another and Back goes Home rather than replaying tabs',async()=>{
 const b=browser();for(const target of ['trips','uploads','you','trips'])await b.navigation.navigate(`/beta/${target}`);
 assert.equal(b.entries.length,3);await b.nativeBack();assert.equal(b.location.pathname,'/beta');
});
test('app Back and Home navigation collapse the hierarchy without duplicate Home entries',async()=>{
 const b=browser(`${trip}?tab=expenses`);await b.navigation.back();assert.equal(b.location.search,'?tab=itinerary');
 await b.navigation.navigate('/beta');assert.equal(b.index,1);assert.equal(b.navigation.chain.length,1);
 await b.navigation.navigate('/beta/uploads');await b.navigation.navigate('/beta');assert.equal(b.index,1);
});
test('deep links seed the real parent route and refresh reuses the managed chain',async()=>{
 const b=browser(`${trip}?tab=places`);assert.equal(b.entries.length,4);
 const before=structuredClone(b.entries),state=b.history.state;
 const reloaded=createPocketNavigation({history:b.history,location:b.location,makeId:()=>{throw Error('Do not reseed');}});
 assert.deepEqual(b.entries,before);assert.deepEqual(reloaded.chain,state.pocketNavigation.chain);
 await b.nativeBack();assert.equal(b.location.search,'?tab=itinerary');
});
test('nested account screens return to their previous screen before the main Home parent',async()=>{
 const b=browser();await b.navigation.navigate('/beta/you');await b.navigation.navigate('/beta/connections');await b.navigation.navigate('/beta/notifications');
 await b.nativeBack();assert.equal(b.location.pathname,'/beta/connections');
 await b.nativeBack();assert.equal(b.location.pathname,'/beta/you');
 await b.nativeBack();assert.equal(b.location.pathname,'/beta');
});
test('nested dialogs use actual parent history entries and dismiss removes the whole dialog stack once',async()=>{
 const b=browser(`${trip}?tab=people`);await b.navigation.openDialog('settings');await b.navigation.openDialog('currency');
 await b.nativeBack();assert.equal(b.navigation.current.id,'settings');assert.equal(b.changes.at(-1).from.id,'currency');
 await b.navigation.dismissDialogs();assert.equal(b.navigation.current.kind,'page');assert.equal(b.location.search,'?tab=people');
 await b.navigation.back();assert.equal(b.location.search,'?tab=itinerary');
});
test('a Home dialog closes back to Home; refreshed dialog states recover without reopening private DOM',async()=>{
 const b=browser();await b.navigation.openDialog('create');await b.navigation.dismissDialogs();assert.equal(b.index,1);
 await b.navigation.openDialog('profile');await b.navigation.recover();assert.equal(b.navigation.current.kind,'page');assert.equal(b.index,1);
});
test('changing destinations from a nested trip discards the old branch without breaking Forward',async()=>{
 const b=browser(`${trip}?tab=expenses`);await b.navigation.navigate('/beta/connections');await b.navigation.navigate('/beta/uploads');
 assert.deepEqual(b.navigation.chain.map(p=>p.url),['/beta','/beta/uploads']);
 await b.nativeForward();assert.equal(b.location.search,'?tab=expenses');
 await b.nativeBack();assert.equal(b.location.search,'?tab=itinerary');await b.nativeBack();assert.equal(b.location.pathname,'/beta');
});
test('rapid app Back requests serialize to Itinerary and Home',async()=>{
 const b=browser(`${trip}?tab=map`);await Promise.all([b.navigation.back(),b.navigation.back()]);assert.equal(b.location.pathname,'/beta');assert.equal(b.index,1);
});
test('replacement writes retain navigation metadata, mapped trip parents and help anchors',async()=>{
 const b=browser(`${trip}?tab=expenses`),next='01375f81-4529-44f9-8570-73fa2973f506';
 b.navigation.replaceLocation({},'',`/beta/trips/${next}?tab=expenses`);
 assert.ok(b.history.state.pocketNavigation);assert.equal(b.navigation.chain[1].url,`/beta/trips/${next}?tab=itinerary`);
 await b.navigation.back();assert.equal(b.location.pathname,`/beta/trips/${next}`);assert.equal(b.location.search,'?tab=itinerary');
 await b.navigation.navigate('/beta/how-to-use');b.navigation.replaceLocation({},'','/beta/how-to-use#help-trips');
 assert.ok(b.history.state.pocketNavigation);assert.equal(b.navigation.current.url,'/beta/how-to-use#help-trips');
});
test('scope and view parsing keeps external/auth routes outside Pocket and supports Route aliases',()=>{
 assert.equal(pocketPageChain('/legal/privacy'),null);assert.equal(pocketPageChain('https://example.com/beta'),null);
 assert.deepEqual(pocketTripView(`${trip}?tab=map`),{tab:'itinerary',betaRoute:true});
 assert.deepEqual(pocketTripView(`${trip}?tab=not-a-tab`),{tab:'itinerary',betaRoute:false});
});
test('a pending trip read cannot hold native Back or the next main-tab rendering in its queue',async()=>{
 let release;const waiting=new Promise(resolve=>{release=resolve;});
 const b=browser('/beta',undefined,event=>event.to.url.includes('/trips/')?waiting:undefined);
 const opening=b.navigation.navigate(trip);await b.settle();
 await b.nativeBack();assert.equal(b.location.pathname,'/beta');assert.equal(b.changes.at(-1).to.url,'/beta');
 await b.navigation.navigate('/beta/uploads');assert.equal(b.changes.at(-1).to.url,'/beta/uploads');
 release();await opening;
});
test('initial and linked quick-plan queries and guide hashes survive until their source handler consumes them',async()=>{
 for(const initial of [`${trip}?plan=prompt#notes`,'/beta?welcome=1']){
  const b=browser(initial);assert.ok(b.location.search.includes(initial.includes('plan=')?'plan=prompt':'welcome=1'));
 }
 const b=browser();await b.navigation.navigate(`${trip}?plan=prompt#notes`);
 assert.equal(new URLSearchParams(b.location.search).get('plan'),'prompt');assert.equal(b.location.hash,'#notes');
 b.navigation.replaceLocation(b.history.state,'',trip);assert.equal(b.location.search,'');assert.ok(b.history.state.pocketNavigation);
});
