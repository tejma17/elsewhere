import {icon} from '../public/js/icons.js';

let dismissInstalled=false;
const menuSelector='details.beta-mobile-itinerary-menu[open]';

function installDismissal(){
 if(dismissInstalled)return;
 dismissInstalled=true;
 // The existing delegated action still receives the original button data.
 document.addEventListener('click',event=>{
  for(const menu of document.querySelectorAll(menuSelector)){
   if(!menu.contains(event.target)||event.target.closest('[data-action]'))menu.open=false;
  }
 },true);
 document.addEventListener('keydown',event=>{
  if(event.key!=='Escape')return;
  const open=[...document.querySelectorAll(menuSelector)];
  if(!open.length)return;
  const focused=open.find(menu=>menu.contains(document.activeElement));
  open.forEach(menu=>{menu.open=false;});
  focused?.querySelector('summary')?.focus({preventScroll:true});
 });
}

function actionMenu(label,glyph,buttons,className){
 const menu=document.createElement('details');
 menu.className=`beta-mobile-itinerary-menu beta-mobile-toolbar-menu ${className}`;
 menu.name='beta-itinerary-tools';
 const summary=document.createElement('summary');
  summary.setAttribute('aria-label',label);
 summary.innerHTML=`${icon(glyph)}<span>${label}</span>${icon('down')}`;
 const body=document.createElement('div');
 body.className='beta-mobile-menu-body';
 body.setAttribute('role','group');
 body.setAttribute('aria-label','Add to the itinerary');
 buttons.forEach(button=>body.append(button.cloneNode(true)));
 menu.append(summary,body);
 return menu;
}

function refineJourneyTickets(content){
 content.querySelectorAll('.beta-journey').forEach(card=>{
  if(card.dataset.betaTicketRefined)return;card.dataset.betaTicketRefined='true';card.classList.add('beta-ticket-inline');
  const main=card.querySelector('.transport-main'),details=main?.querySelector('.transport-details'),summary=details?.querySelector(':scope>summary');if(!summary)return;
  const route=summary.querySelector('.transport-route'),heading=summary.querySelector('.transport-heading'),meta=summary.querySelector('.transport-summary-meta');
  if(route){
   const arrow=route.querySelector('.beta-journey-mode');if(arrow){arrow.className='beta-ticket-arrow';arrow.textContent='→';}
   card.prepend(route);
  }else if(heading?.querySelector('strong')){
   const title=document.createElement('p');title.className='transport-route beta-ticket-legacy-title';title.append(heading.querySelector('strong'));card.prepend(title);
  }
  const subline=document.createElement('div');subline.className='beta-ticket-meta';
  const glyph=card.querySelector(':scope>.transport-glyph');if(glyph){glyph.removeAttribute('hidden');glyph.className='beta-ticket-kind-icon';subline.append(glyph);}
  if(meta)subline.append(meta);if(heading)subline.append(heading);summary.prepend(subline);
  summary.title=subline.textContent.trim();
  const side=document.createElement('div');side.className='beta-ticket-side';
  const files=card.querySelector('.beta-ticket-action');if(files)side.append(files);
  let count=0;
  for(const button of card.querySelectorAll(':scope>.icon-btn')){
   if(button.dataset.action==='locate-place'){const extra=document.createElement('div');extra.className='beta-ticket-map-action';extra.append(button);details.querySelector('.transport-expanded')?.append(extra);}
   else{side.append(button);count++;}
  }
  if(side.childElementCount){card.append(side);card.style.setProperty('--beta-ticket-actions-width',`${(files?80:0)+count*44}px`);}
 });
}

/** Reuse the existing record actions in a more compact itinerary. */
export function refineMobileItinerary(content,s,state){
 if(!content)return;
 installDismissal();
 refineJourneyTickets(content);
 const toolbar=content.querySelector('.beta-plan-toolbar');
 if(toolbar&&!toolbar.querySelector('.beta-mobile-toolbar-menu')){
  const add=[...toolbar.querySelectorAll('.beta-plan-actions>button')];
  const view=[...toolbar.querySelectorAll('.beta-plan-view-actions>button')];
  if(add.length)toolbar.append(actionMenu('Add stop or transport','plus',add,'beta-mobile-add-menu'));
  if(view.length){
   const actions=document.createElement('div');
   actions.className='beta-mobile-direct-actions';
   actions.setAttribute('role','group');
   actions.setAttribute('aria-label','Itinerary controls');
   for(const button of view){
    const copy=button.cloneNode(true),expand=button.dataset.action==='beta-toggle-days';
    const label=expand?(button.getAttribute('aria-expanded')==='true'?'Collapse all days':'Expand all days'):'Share itinerary';
    copy.classList.add('beta-mobile-icon-action');
    copy.setAttribute('aria-label',label);
    copy.title=label;
    copy.innerHTML=expand?'<svg viewBox="0 0 24 24" class="icon" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+(button.getAttribute('aria-expanded')==='true'?'<path d="m8 4 4 4 4-4M8 20l4-4 4 4M4 12h16"/>':'<path d="m8 8 4-4 4 4M8 16l4 4 4-4M4 12h16"/>')+'</svg>':icon('share');
    actions.append(copy);
   }
   toolbar.append(actions);
  }
 }
 content.querySelectorAll('.day-route>.entry').forEach(entry=>{
  const main=entry.querySelector('.entry-main'),footer=entry.querySelector('.entry-footer');
  if(!main||!footer||entry.dataset.betaMobileRefined)return;
  entry.dataset.betaMobileRefined='true';
  const marker=entry.querySelector('.visit-check'),kind=main.querySelector('.place-kind-label')?.textContent.trim();
  if(marker&&kind)marker.setAttribute('aria-label',`${kind}. ${marker.getAttribute('aria-label')||marker.title}`);
  const title=main.querySelector('.entry-title');
  if(title){
   const button=title.tagName==='BUTTON'?title:document.createElement('button');
   if(button!==title){button.type='button';button.className=title.className;button.textContent=title.textContent;title.replaceWith(button);}
   button.dataset.action='beta-place-details';button.dataset.id=entry.dataset.entry;button.setAttribute('aria-label',`View ${button.textContent.trim()} details`);
  }
  // Place name opens the complete notes and map together, on every screen size.
  main.querySelectorAll('.entry-note-slot,.beta-mobile-note').forEach(node=>node.remove());
  const controls=main.querySelector('.entry-actions .entry-controls');
  if(controls){
   for(const move of footer.querySelectorAll('.beta-entry-moves [data-action]')){
    const copy=move.cloneNode(true);
    copy.classList.add('beta-mobile-move');
    const label=document.createElement('span');
    label.textContent=move.getAttribute('aria-label')||move.title||'Move stop';
    copy.append(label);
    controls.append(copy);
   }
  }
  const tags=main.querySelector('.entry-tags'),custom=[...(tags?.querySelectorAll('.entry-custom-tag')||[])];
  if(custom.length){
   const extra=document.createElement('details');
   extra.className='beta-mobile-itinerary-menu beta-mobile-extra-tags';
   extra.name='beta-itinerary-tools';
   const summary=document.createElement('summary');
   summary.innerHTML='<svg viewBox="0 0 24 24" class="icon" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4h8l10 10-7 7L3 10Z"/><circle cx="7.5" cy="8" r="1"/></svg>';
   summary.setAttribute('aria-label',`Show ${custom.length} ${custom.length===1?'tag':'tags'}`);
   summary.title='Show tags';
   const list=document.createElement('div');
   list.className='beta-mobile-extra-tags-list';
   custom.forEach(tag=>{tag.classList.add('beta-desktop-extra-tag');list.append(tag.cloneNode(true));});
   list.querySelectorAll('.beta-desktop-extra-tag').forEach(tag=>tag.classList.remove('beta-desktop-extra-tag'));
   extra.append(summary,list);
   footer.insertBefore(extra,footer.querySelector('.beta-entry-moves'));
  }
 });
}
