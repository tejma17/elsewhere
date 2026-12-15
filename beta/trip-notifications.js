import {escapeHtml as e} from '../public/js/domain.js';
import {activityLink,ACTIVITY_CATEGORIES} from '../public/js/activity-notifications.js';
import {icon} from './icons.js';

// Reuse the inbox table's recipient/membership/document RLS. This trip sheet
// never loads the global inbox, changes subscriptions or marks another trip read.
export async function loadTripNotifications(store,trip,{now=new Date()}={}){
 const owner=store.authUser?.id||store.user?.id,client=store.authClient||store.client;
 if(!owner||store.local||store.demo||!client)return [];
 const {data,error}=await client.from('activity_notifications')
  .select('id,trip_id,category,event_type,title,body,created_at,read_at')
  .eq('recipient_id',owner).eq('trip_id',trip)
  .gte('created_at',new Date(+now-30*86400000).toISOString())
  .order('created_at',{ascending:false}).order('id',{ascending:false}).limit(50);
 if(error)throw error;
 return (data||[]).filter(item=>item.trip_id===trip);
}
export function tripNotificationsBody(items,{offline=false}={}){
 if(offline)return '<div class="pocket-trip-notice-empty"><p>Connect to see this trip’s notifications.</p></div>';
 if(!items.length)return '<div class="pocket-trip-notice-empty"><p>No recent updates for this trip.</p></div>';
 return `<div class="pocket-trip-notice-list"><p class="settings-help">Recent updates · last 30 days</p>${items.map(item=>{
  const kind=ACTIVITY_CATEGORIES.find(([id])=>id===item.category)?.[1]||'Trip';
  const when=new Date(item.created_at),stamp=Number.isFinite(+when)?when.toLocaleString('en-IN',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit'}):'';
  return `<a class="pocket-trip-notice ${item.read_at?'':'is-unread'}" href="/beta${activityLink(item)}" data-nav><span class="pocket-trip-notice-icon">${icon(({expenses:'wallet',documents:'file',settings:'settings',trip:'people',itinerary:'route'})[item.category]||'bell')}</span><span class="pocket-trip-notice-copy"><small>${e(kind)} · ${e(stamp)}</small><strong>${e(item.title)}</strong><span>${e(item.body)}</span></span>${icon('chevron')}</a>`;
 }).join('')}</div>`;
}
