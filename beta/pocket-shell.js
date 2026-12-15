// Pocket is a presentation of the existing account/trip controller, never a copy
// of its data. All controls below retain the production delegated actions.
import {icon} from './icons.js';
import {icon as appIcon} from '../public/js/icons.js';
import {escapeHtml as e,dateLabel,datesBetween,tripStatus} from '../public/js/domain.js';
import {tripTheme} from '../public/js/trip-context.js';
import {hasCustomTripCover,pocketCover} from './pocket-scenery.js';

export const pocketTripNotificationButton=()=>`<button type="button" class="pocket-icon pocket-trip-notifications" data-action="beta-trip-notifications" aria-label="Trip notifications">${icon('bell')}</button>`;

export function pocketNativeHeader({page,inTrip=false,back='/beta'}){
 // Home owns its brand/notification row; trips own their back/title chrome.
 // Other destinations already have page headings and bottom navigation.
 if(!inTrip&&page!=='dashboard')return '';
 return `<header class="pocket-native-top" aria-label="${inTrip?'Trip navigation':'Home navigation'}">${inTrip?`<a class="pocket-icon" href="${back}" data-nav data-pocket-back aria-label="Back">${icon('back')}</a><span class="pocket-top-space"></span>${pocketTripNotificationButton()}`:`<a class="pocket-native-brand" href="/beta" data-nav><img src="/assets/waypoint.svg" width="24" height="24" alt="">elsewhere</a><a class="pocket-icon" href="/beta/notifications" data-nav data-activity-bell aria-label="Notifications">${icon('bell')}<span data-activity-count hidden></span></a>`}</header>`;
}

export function pocketBottomNavigation(){
 const path=location.pathname.replace(/^\/beta/,'')||'/',inTrip=/^\/trips\//.test(path);
 const active=inTrip?(history.state?.tripReturn==='/'?'/':'/trips'):/^\/(?:you|connections|notifications|how-to-use)/.test(path)?'/you':path;
 const items=[['/','home','Home'],['/trips','map','Trips'],['/uploads','file','Docs'],['/you','user','You']];
 return `<nav class="pocket-bottom-nav" data-beta-shell="bottom-nav" aria-label="Main navigation" ${inTrip?'aria-hidden="true" inert':''}>${items.map(([url,glyph,label])=>`<a href="/beta${url==='/'?'':url}" data-nav ${active===url?'aria-current="page"':''}>${icon(glyph)}<span>${label}</span></a>`).join('')}</nav>${path==='/'?`<button type="button" class="pocket-ai-fab" data-action="home-ai-plan" aria-label="Plan with AI">${icon('spark')}</button>`:''}`;
}

export function pocketYouPage(user,offline=false){
 const name=user?.name||user?.display_name||'Traveller',initial=name.trim().charAt(0).toUpperCase();
 const drawing=glyph=>['help','logout','download'].includes(glyph)?appIcon(glyph==='help'?'compass':glyph):icon(glyph);
 const row=(glyph,title,extra)=>`<span class="pocket-you-row">${drawing(glyph)}<span>${title}</span>${extra||icon('chevron')}</span>`;
 const accountFooter=`<section class="pocket-you-info" aria-label="Legal and community links"><nav aria-label="Legal information"><a href="/legal/privacy">Privacy</a><a href="/legal/terms">Terms</a></nav><div class="pocket-you-support"><a class="pocket-you-coffee" href="https://buymeacoffee.com/tejasmmane" target="_blank" rel="noopener noreferrer">${appIcon('coffee')}<span>Buy me a coffee</span></a><a class="pocket-you-instagram" href="https://www.instagram.com/planwithelsewhere" target="_blank" rel="noopener noreferrer" aria-label="elsewhere on Instagram" title="Instagram">${appIcon('instagram')}</a></div></section><footer class="pocket-you-footer"><p>Made with <span aria-label="love">♥</span> in Latur, India</p></footer>`;
 // Appearance controls return after the dark palettes are approved.
 const appearance='';
 if(!user)return `<main id="main" class="beta-main beta-you" tabindex="-1"><section class="pocket-you-profile"><span class="pocket-you-avatar">${icon('user')}</span><div><h1>Your travel journal</h1><p>Sign in to plan together and keep your trips with you.</p></div></section><section class="pocket-you-links" aria-label="Your account"><button type="button" data-action="sign-in">${row('user','Sign in with Google')}</button><a href="/beta/how-to-use" data-nav>${row('help','How to use')}</a></section>${accountFooter}</main>`;
 return `<main id="main" class="beta-main beta-you" tabindex="-1"><section class="pocket-you-profile"><span class="pocket-you-avatar">${e(initial)}</span><div><h1>${e(name)}</h1><p>${e(user?.email||'Your travel journal')}</p></div><button type="button" class="pocket-icon" data-action="view-profile" aria-label="Edit profile" ${offline?'disabled':''}>${icon('edit')}</button></section><section class="pocket-you-links" aria-label="Your account"><button type="button" data-action="view-profile" ${offline?'disabled':''}>${row('user','Profile')}</button>${appearance}<a href="/beta/connections" data-nav>${row('spark','Connections')}</a><a href="/beta/notifications" data-nav>${row('bell','Notifications')}</a><button type="button" data-pwa-install hidden>${row('download','Install App')}</button></section><section class="pocket-you-links" aria-label="Help and account"><a href="/beta/how-to-use" data-nav>${row('help','How to use')}</a><a href="/usage" data-usage-owner hidden>${row('chart','Usage dashboard')}</a><a href="/">${row('external','Current website')}</a><button type="button" class="pocket-danger" data-action="sign-out">${row('logout','Sign out')}</button></section>${accountFooter}</main>`;
}

export function refinePocketTrips(root,trips=[]){
 const filters=root.querySelector('.trip-filters'),upcoming=filters?.querySelector('[data-filter="upcoming"]');
 if(upcoming&&trips.some(t=>!t.archived&&tripStatus(t)==='upcoming'))filters.prepend(upcoming);
 const tools=root.querySelector('.content-toolbar>.tool-actions');
 if(tools){const menu=document.createElement('details');menu.className='pocket-create-menu';menu.innerHTML=`<summary aria-label="Create or join a trip">${icon('plus')}</summary><div></div>`;while(tools.firstChild)menu.lastElementChild.append(tools.firstChild);tools.replaceWith(menu);}
 for(const card of root.querySelectorAll('.trip-card')){
  const link=card.querySelector('.trip-card-link'),id=link?.getAttribute('href')?.split('/').pop(),trip=trips.find(t=>t.id===id);if(!trip)continue;
  const theme=tripTheme(trip);
  card.classList.add('pocket-card-theme');card.dataset.pocketTheme=theme;card.dataset.betaOpenTrip=id;link.dataset.betaOpenLink='';link.setAttribute?.('href',`/beta/trips/${id}?tab=itinerary`);
  const cover=card.querySelector('.trip-cover>img');
  if(cover&&!hasCustomTripCover(trip)){
   cover.src=pocketCover(theme).small;
   cover.alt='';
  }
  card.querySelectorAll('.trip-card-chips,.trip-cover>.pill,.beta-trip-card-label,.beta-trip-card-status').forEach(el=>el.remove());
  if(tripStatus(trip)==='upcoming')card.querySelector('.trip-cover')?.insertAdjacentHTML('afterbegin',`<span class="pocket-up-next">${tripStatus(trip)==='ongoing'?'On your trip':'Up next'}</span>`);
  card.querySelectorAll('.trip-card-actions,.beta-trip-card-menu').forEach(node=>node.remove());
  const dates=card.querySelector('.dates'),total=card.querySelector('.trip-card-total'),body=card.querySelector('.trip-card-body'),footer=document.createElement('div');footer.className='pocket-card-footer';
  if(dates){dates.insertAdjacentHTML('beforeend',`<span class="pocket-card-days"> · ${datesBetween(trip.start_date,trip.end_date).length} days</span>`);footer.append(dates);}
  if(total){const amount=document.createElement('a');amount.href=`/beta/trips/${id}?tab=itinerary`;amount.dataset.nav='';amount.className=total.className;amount.setAttribute('aria-label',`Open ${trip.name}`);amount.innerHTML=total.innerHTML;total.replaceWith(amount);amount.querySelector(':scope>span')?.remove();amount.insertAdjacentHTML('afterbegin',icon('wallet'));footer.append(amount);}
  if(body)body.append(footer);
 }
}

export function refinePocketHome(root,trips=[]){
 const box=root.querySelector('.beta-home-plan-box');box?.querySelector('[data-action="home-ai-plan"]')?.remove();
 const create=box?.querySelector('[data-action="new-trip"]');if(create)create.innerHTML=`${icon('plus')} Create trip`;
 const join=box?.querySelector('[data-action="join"]');if(join)join.innerHTML=`${icon('people')} Join trip`;
 const banner=root.querySelector('.beta-home-trip-banner');if(!banner)return;
 const card=banner.closest('.ongoing-trip-card'),trip=trips.find(t=>t.id===banner.dataset.betaTripId);if(!trip)return;
 for(const node of [card,banner]){node.classList.add('pocket-card-theme');node.dataset.pocketTheme=tripTheme(trip);}
 const status=banner.querySelector('.beta-home-trip-status');
 if(status&&tripStatus(trip)!=='upcoming')status.remove();
 else if(status){const label=status.querySelector('.ongoing-trip-label');if(label)label.textContent=card.classList.contains('beta-home-ongoing')?'On your trip':'Up next';banner.append(status);}
 const row=banner.querySelector('.beta-trip-finance-row'),date=document.createElement('span');date.className='pocket-card-date';date.innerHTML=`${icon('calendar')}<span class="pocket-card-date-copy"><span class="pocket-card-date-range">${e(dateLabel(trip.start_date))}–${e(dateLabel(trip.end_date,{year:'numeric'}))}</span><span class="pocket-card-days">${datesBetween(trip.start_date,trip.end_date).length} days</span></span>`;
 row?.prepend(date);banner.querySelector('.trip-overline')?.remove();banner.querySelector('.trip-subtitle')?.remove();
 const section=card.closest('.ongoing-trip-section');if(section){const heading=document.createElement('div');heading.className='pocket-next-heading';heading.textContent=card.classList.contains('beta-home-ongoing')?'Your journey':'Your next escape';section.prepend(heading);}
}

// Restore the approved inline status strip after production collection controls
// have been attached. Search, sort and filtering retain their source handlers.
export function refinePocketTripLibrary(root){
 const toolbar=root.querySelector('.beta-library-controls[data-beta-collection-kind="trips"]');if(!toolbar)return;
 const region=toolbar.closest('.beta-collection-region'),filters=region?.querySelector('.trip-filters'),menu=toolbar.querySelector('.beta-collection-filters'),body=menu?.querySelector('.beta-collection-filter-body');
 if(!region||!menu||!body)return;
 toolbar.classList.remove('beta-library-controls');toolbar.classList.add('pocket-trip-library-tools');
 if(filters){filters.classList.add('pocket-trip-status-strip');region.prepend(filters);}
 for(const select of body.querySelectorAll('.beta-collection-select'))select.remove();
 const count=region.querySelector('.collection-count');if(count){count.classList.add('pocket-trip-result-count');toolbar.after(count);}
 const summary=menu.querySelector('summary');if(summary){summary.setAttribute('aria-label','Sort trips');summary.innerHTML=icon('filter');}
 menu.classList.add('pocket-trip-sort');
}
