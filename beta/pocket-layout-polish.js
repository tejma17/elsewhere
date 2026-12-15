// Presentation only: retain the original records, actions, map nodes and files.
export function refinePocketLayout(content){
 const view=content.matches?.('.pocket-itinerary')?content:content.querySelector('.pocket-itinerary');
 if(!view)return;
 const list=view.querySelector('.journal-day-list'),notes=view.querySelector('.trip-research');
 if(list&&notes){list.append(notes);notes.classList.add('pocket-planning-notes');}
 const toolbar=view.querySelector('.beta-plan-toolbar'),actions=toolbar?.querySelector('.beta-mobile-direct-actions'),add=toolbar?.querySelector('.beta-mobile-add-menu');
 if(!toolbar||!actions)return;
 if(add){
  if(add.parentElement!==actions)actions.prepend(add);
  const label=add.querySelector('summary>span');
  if(label){label.classList.add('beta-toolbar-label');label.textContent='Add';}
 }
 for(const button of actions.querySelectorAll(':scope>button')){
  if(button.querySelector('.beta-toolbar-label'))continue;
  const name=button.dataset.action==='beta-toggle-days'?(button.getAttribute('aria-expanded')==='true'?'Collapse all':'Expand all'):'Share itinerary';
  const label=button.ownerDocument.createElement('span');label.className='beta-toolbar-label';label.textContent=name;button.append(label);
 }
 toolbar.classList.add('pocket-toolbar-aligned');
}

function section(doc,title,nodes,className=''){
 nodes=nodes.filter(Boolean);if(!nodes.length)return null;
 const value=doc.createElement('section'),heading=doc.createElement('h3');
 value.className='pocket-detail-section'+(className?' '+className:'');
 heading.className='pocket-detail-section-title';heading.textContent=title;value.append(heading,...nodes);return value;
}
export function sectionPocketDetails(form){
 const root=form.querySelector('.beta-place-details,.pocket-stay-detail,.pocket-transport-detail');
 if(!root?.ownerDocument||root.dataset.pocketSections)return;
 root.dataset.pocketSections='true';const doc=root.ownerDocument;
 const groups=[];
 const append=(title,nodes,cls)=>{const group=section(doc,title,nodes,cls);if(group)groups.push(group);};
 const route=root.querySelector('.pocket-transport-endpoints');
 append('Route',[route]);
 append('Details',[...root.querySelectorAll(':scope>.place-detail-info,:scope>.pocket-stay-stage,:scope>.pocket-stay-dates,:scope>.pocket-transport-dates')]);
 const notes=[...root.querySelectorAll(':scope>.beta-place-detail-notes,:scope>.pocket-stay-note,:scope>.pocket-transport-note')];
 append('Notes',notes);
 const files=root.querySelector(':scope>.pocket-stay-bookings');
 append('Files',[files]);
 const weather=root.querySelector('[data-place-weather]');
 append('Weather',[weather],'pocket-detail-weather');
 const location=[...root.querySelectorAll(':scope>.beta-place-map,:scope>.beta-place-map-status,:scope>.beta-place-map-unavailable,:scope>.pocket-stay-map,:scope>.pocket-stay-map-status,:scope>.pocket-stay-map-unavailable')];
 if(location.length){
  const address=form.closest('dialog')?.querySelector('.modal-header>div>p');
  if(address?.textContent.trim()){address.classList.add('pocket-detail-address');location.unshift(address);}
 }
 append('Location',location);
 root.append(...groups);
}

/** Extend the terrain itself, rather than stretching trees or architecture. */
export function fullWidthPocketGround(markup){
 if(markup.includes('data-pocket-panorama'))return markup;
 const scene=markup.match(/<svg class="pocket-ground-scene"[^>]*>([\s\S]*?)<\/svg>/);
 if(!scene)return markup;
 const paths=[...scene[1].matchAll(/<path\b[^>]*\/>/g)].map(match=>match[0]);
 const terrain=paths.filter(path=>/\bd="M0(?:\s|\d)/.test(path));
 if(terrain.length<2)return markup;
 // Native SVG sizing keeps the original recognisable objects proportional.
 // Full-width contours remain under the drawing, even on ultrawide displays.
 return markup.replace('class="beta-theme-ground pocket-theme-ground"','class="beta-theme-ground pocket-theme-ground" data-pocket-panorama')
  .replace(/(<svg class="pocket-ground-bank"[^>]*>)[\s\S]*?<\/svg>/,(_,open)=>open+terrain.join('')+'</svg>');
}
