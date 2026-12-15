import {icon} from './icons.js';
import {isTripAdmin} from './trip-permissions.js';

const dismissed=new Set();
const key=(trip,user)=>`elsewhere:sharepenny-suggestion:${user.id}:${trip.id}`;
export function dismissSharePennySetup(trip,user){
  const id=key(trip,user);dismissed.add(id);
  try{localStorage.setItem(id,'1');}catch{}
}
export function sharePennySetup(snapshot,user){
  if(snapshot.trip.expense_provider==='sharepenny'||!isTripAdmin(snapshot,user))return '';
  const id=key(snapshot.trip,user);
  let compact=dismissed.has(id)||!!snapshot.expenses?.length||!!snapshot.settlements?.length;
  try{compact ||= localStorage.getItem(id)==='1';}catch{}
  const site='<a href="https://sharepenny.web.app" target="_blank" rel="noopener noreferrer">SharePenny<span class="sr-only"> (opens in a new tab)</span></a>';
  return `<section class="sp-provider${compact?' sp-provider--compact':''}" data-sharepenny-setup><div class="sp-provider-promo"><div><strong>Use ${site} for this trip</strong><p>Create a group or connect an existing one. Expenses update in both apps.</p></div><div class="row wrap"><button type="button" class="btn secondary sm" data-sp-action="create">Create SharePenny group</button><button type="button" class="btn secondary sm" data-sp-action="link">Link existing group</button></div><button type="button" class="icon-btn" data-sp-action="dismiss" aria-label="Dismiss SharePenny suggestion" title="Dismiss SharePenny suggestion">${icon('close')}</button></div><div class="sp-provider-more"><span>${site}</span><button type="button" class="btn ghost sm" data-sp-action="link">Connect a group ${icon('arrow')}</button></div></section>`;
}
