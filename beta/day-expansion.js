import {itineraryDates} from '../public/js/domain.js';

// Render receives a shallow copy of controller state. Its Sets retain their
// identity, so choices survive realtime refreshes and trip-tab changes.
const contexts=new WeakMap();
export function initialisePocketDays(snapshot,state,user){
 const account=String(user?.id||''),trip=String(snapshot.trip.id),previous=contexts.get(state.collapsed);
 if(!previous||previous.account!==account||previous.trip!==trip){
  state.collapsed.clear();state.expandedDays.clear();
  contexts.set(state.collapsed,{account,trip});
 }
 // The production renderer otherwise automatically closes past dates. Mark
 // all readable dates expanded while respecting each explicit collapse.
 for(const date of itineraryDates(snapshot))if(!state.collapsed.has(date))state.expandedDays.add(date);
}
