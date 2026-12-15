import {tripClock,tripStatus,dateLabel} from '../public/js/domain.js';

// Reuse the live amount and trip link. The cover stays mounted only so its
// existing palette sampler can tint this small summary without another fetch.
export function refineActiveHomeHeader(root,trip,now=new Date()){
 if(!trip||tripStatus(trip,now)!=='ongoing')return false;
 const card=root.querySelector('.ongoing-trip-card'),banner=card?.querySelector('.beta-home-trip-banner'),copy=banner?.querySelector('.trip-intro-copy');if(!copy)return false;
 const clock=tripClock(trip,now),doc=copy.ownerDocument;
 root.querySelectorAll('.beta-home-welcome,.pocket-next-heading').forEach(node=>node.remove());
 card.dataset.homeCompact='true';
 let current=copy.querySelector('.home-active-clock');
 if(!current){current=doc.createElement('p');current.className='home-active-clock';copy.querySelector('h2')?.after(current);}
 current.replaceChildren();
 const date=doc.createElement('time');date.dateTime=clock.date;date.textContent=dateLabel(clock.date,{weekday:'short',month:'short',day:'numeric'});
 const time=doc.createElement('time');time.dateTime=now.toISOString();time.textContent=clock.displayTime;
 current.append(date,time);current.setAttribute('aria-label',`${date.textContent}, ${time.textContent} (${clock.timezone})`);
 const spending=copy.querySelector('.beta-trip-spending');
 if(spending&&!spending.querySelector('.home-spending-label')){const label=doc.createElement('span');label.className='home-spending-label';label.textContent='Spent so far';spending.prepend(label);}
 return true;
}
