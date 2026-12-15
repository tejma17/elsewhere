import {escapeHtml as e} from './domain.js';
const labels={name:'Trip title',title:'Title',destinations:'Destinations',start_date:'Starts',end_date:'Ends',date:'Day',time:'Time',arrival_date:'Arrival day',arrival_time:'Arrival time',departure_date:'Departure day',departure_time:'Departure time',duration:'Duration',notes:'Notes',visited:'Visited',position:'Order',category:'Category',address:'Address',tags:'Tags',mode:'Travel mode',service:'Service',currency:'Currency',timezone:'Time zone',archived:'Archived',expense_provider:'Expense manager',original_minor:'Amount',base_minor:'Trip-currency amount',amount_minor:'Amount',payer_id:'Paid by',from_id:'From',to_id:'To',method:'Split',split_input:'Shared with'};
const day=value=>{const d=new Date(value+'T00:00:00Z');return Number.isFinite(+d)?d.toLocaleDateString('en-IN',{weekday:'short',day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}):String(value);};
const same=(a,b)=>JSON.stringify(a??null)===JSON.stringify(b??null);
const amount=(value,currency,minor=true)=>{try{const formatter=new Intl.NumberFormat('en-IN',{style:'currency',currency:currency||'INR'});return formatter.format(Number(value)/(minor?10**formatter.resolvedOptions().maximumFractionDigits:1));}catch{return String(value);}};
function valueText(key,value,snapshot,data){
 if(value===null||value===undefined||value==='')return key==='date'?'Ideas':'Not set';
 if(key.endsWith('_id'))return data.people?.[value]||'Traveller';
 if(key.endsWith('_minor'))return amount(value,key==='base_minor'||key==='amount_minor'?data.trip_currency:snapshot.currency);
 if(key==='split_input')return Object.entries(value).map(([id,weight])=>(data.people?.[id]||'Traveller')+(snapshot.method==='percentage'?` · ${weight}%`:snapshot.method==='exact'?` · ${amount(weight,data.trip_currency,false)}`:'')).join(', ');
 if(key==='date'||key.endsWith('_date'))return day(value);
 if(key==='time'||key.endsWith('_time'))return String(value).slice(0,5);
 if(key==='duration')return value+' min';
 if(key==='position')return String(Number(value)+1);
 if(typeof value==='boolean')return value?'Yes':'No';
 if(Array.isArray(value))return value.join(', ');
 if(key==='method')return ({equal:'Equal shares',exact:'Exact amounts',percentage:'Percentages'})[value]||String(value);
 if(key==='expense_provider')return value==='sharepenny'?'SharePenny':'elsewhere';
 return typeof value==='object'?'Updated':String(value);
}
export function activityChangeSummary(change){
 const before=change.before,after=change.after;
 if(!after||after.deleted)return 'Removed';
 if(before?.deleted)return 'Restored';
 if(!before)return 'Added';
 if(change.entity==='entries'&&!same(before.date,after.date))return after.date?`Moved to ${day(after.date)}`:'Moved to Ideas';
 const changed=Object.keys(labels).filter(key=>!same(before[key],after[key]));
 if(changed.length===1)return (labels[changed[0]]||'Details')+' changed';
 return 'Updated';
}
export function activityDetailsMarkup(data,{destination='/trips',back='/notifications'}={}){
 const notice=data.notification||{},changes=Array.isArray(data.changes)?data.changes:[],when=new Date(notice.event_type==='plan_updated'?(notice.changed_at||notice.created_at):notice.created_at);
 const stamp=Number.isFinite(+when)?when.toLocaleString('en-IN',{day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'}):'';
 const rows=changes.map((change,index)=>{
  const before=change.before||{},after=change.after||{},removed=!change.after||after.deleted,statusChanged=before.deleted!==after.deleted;
  const financial=['expenses','settlements'].includes(change.entity),order=financial?['title','original_minor','amount_minor','base_minor','currency','payer_id','from_id','to_id','date','method','split_input','notes']:Object.keys(labels);
  const fields=order.filter(key=>(!same(before[key],after[key])||statusChanged)&&(!statusChanged||before[key]!=null||after[key]!=null)&&(!removed||before[key]!=null)&&!(change.before==null&&[null,undefined,'',false].includes(after[key]))&&!(key==='base_minor'&&data.trip_currency&&(!before.currency||before.currency===data.trip_currency)&&(!after.currency||after.currency===data.trip_currency)));
  const values=fields.map(key=>`<div><dt>${e(labels[key])}</dt><dd>${change.before!=null&&(removed||!same(before[key],after[key]))?`<span class="activity-before">${e(valueText(key,before[key],before,data))}</span><span class="activity-change-arrow" aria-label="changed to">→</span>`:''}<strong>${removed?'Removed':e(valueText(key,after[key],after,data))}</strong></dd></div>`).join('');
  return `<details class="activity-change" ${index===0?'open':''}><summary><span><strong>${e(change.label||'Trip update')}</strong><small>${e(activityChangeSummary(change))}</small></span><span class="activity-change-toggle" aria-hidden="true">⌄</span></summary>${values?`<dl class="activity-change-fields">${values}</dl>`:'<p class="activity-detail-helper">This item’s status changed.</p>'}</details>`;
 }).join('');
 const older=!changes.length&&notice.event_type!=='plan_updated'&&['itinerary','expenses','settings'].includes(notice.category);
 return `<article class="activity-detail"><a href="${e(back)}" data-nav class="activity-detail-back">← All notifications</a><header><p class="activity-detail-kind">${notice.category==='expenses'?'Expense change':notice.event_type==='plan_updated'?'Trip summary':'Trip update'}</p><h2>${e(notice.title||'What changed')}</h2><p>${e(notice.trip_name||'Your account')}</p><small>${e(data.actor_name||'A traveller')}${stamp?` · ${e(stamp)}`:''}</small></header><p class="activity-detail-summary">${e(notice.body||'')}</p>${rows?`<section class="activity-change-list" aria-label="What changed">${rows}</section>`:''}${older?'<p class="activity-detail-helper">Detailed changes weren’t recorded for this older notification.</p>':''}${notice.changes_truncated?'<p class="activity-detail-helper">This summary shows the first 200 changed items. Open the trip to review the full plan.</p>':''}<a class="btn secondary activity-detail-open" href="${e(destination)}" data-nav>${notice.category==='expenses'?'View expenses':notice.category==='itinerary'?'Open itinerary':notice.category==='account'?'View connections':notice.event_type==='trip_deleted'?'View trips':'Open trip'}</a></article>`;
}
