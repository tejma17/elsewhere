import {icon} from '../public/js/icons.js';
import {placeType} from '../public/js/place-types.js';

const installedDocuments=new WeakSet();
const collectionMenus='details.beta-person-actions,details.beta-trip-card-menu,details.beta-place-tags';
const checklistMenus='details.beta-checklist-actions,details.beta-checklist-reminders';
const mobile=()=>Boolean(globalThis.matchMedia?.('(max-width:760px)').matches);
const textLabel=button=>[...button.childNodes].filter(node=>node.nodeType===3).map(node=>node.textContent).join(' ').replace(/\s+/g,' ').trim();
let documentTripChoice='all';

function installInteractions(_ownerDocument){
 // Template fragments have an inert ownerDocument; listeners and viewport
 // queries must use the live page that receives their serialised markup.
 const doc=globalThis.document;
 if(!doc||installedDocuments.has(doc))return;
 installedDocuments.add(doc);
 const media=doc.defaultView?.matchMedia('(max-width:760px)');
 media?.addEventListener('change',event=>{
  doc.querySelectorAll('.beta-library-controls').forEach(toolbar=>{if(!toolbar.classList.contains('pocket-place-library'))arrangeCollection(toolbar,event.matches);});
  doc.querySelectorAll('.beta-compact-place').forEach(card=>arrangePlace(card,event.matches));
  doc.querySelectorAll(collectionMenus).forEach(menu=>{menu.open=!event.matches&&!doc.documentElement.hasAttribute('data-pocket-beta');});
 });
 doc.addEventListener('change',event=>{
  if(event.target.matches?.('select[data-beta-document-trip]'))documentTripChoice=event.target.value;
  const select=event.target.closest('[data-beta-collection-select]');
  if(!select)return;
  const toolbar=select.closest('.beta-library-controls'),kind=select.dataset.betaCollectionSelect;
  const button=[...toolbar.querySelectorAll('[data-action]')].find(node=>kind==='trips'?node.dataset.action==='filter-trips'&&node.dataset.filter===select.value:node.dataset.action==='document-filter'&&node.dataset.kind===select.value);
  button?.click();
 });
 doc.addEventListener('click',event=>{
  for(const menu of doc.querySelectorAll(collectionMenus+','+checklistMenus+',details.beta-collection-filters')){
   if(!mobile(doc)&&!menu.matches(checklistMenus))continue;
   if(!menu.contains(event.target)||event.target.closest('[data-action]'))menu.open=false;
  }
 },true);
 doc.addEventListener('toggle',event=>{
  const target=event.target;
  if((!mobile(doc)&&!target.matches?.(checklistMenus))||!target.matches?.(collectionMenus+','+checklistMenus)||!target.open)return;
  for(const other of doc.querySelectorAll(collectionMenus+','+checklistMenus))if(other!==target)other.open=false;
 },true);
 doc.addEventListener('keydown',event=>{
  if(event.key!=='Escape'||doc.querySelector('dialog[open]'))return;
  const open=[...doc.querySelectorAll(mobile(doc)?collectionMenus+','+checklistMenus+',details.beta-collection-filters':checklistMenus)].filter(menu=>menu.open),focused=open.find(menu=>menu.contains(doc.activeElement));
  open.forEach(menu=>{menu.open=false;});
  focused?.querySelector('summary')?.focus({preventScroll:true});
 });
}

function categorySelect(doc,kind,buttons){
 const label=doc.createElement('label');label.className='beta-collection-select';
 const caption=doc.createElement('span');caption.textContent=kind==='trips'?'Status':'File type';
 const select=doc.createElement('select');select.dataset.betaCollectionSelect=kind;select.setAttribute('aria-label',kind==='trips'?'Filter trips by status':'Filter documents by type');
 for(const button of buttons){const option=doc.createElement('option');option.value=kind==='trips'?button.dataset.filter:button.dataset.kind;const count=button.querySelector('span')?.textContent.trim();option.textContent=textLabel(button)+(count&&/^\d+$/.test(count)?` (${count})`:'');option.toggleAttribute('selected',button.classList.contains('active')||button.getAttribute('aria-pressed')==='true');select.append(option);}
 label.append(caption,select);return label;
}

function arrangeCollection(toolbar,phone){
 const doc=toolbar.ownerDocument;
 let region=toolbar.closest('.beta-collection-region');
 if(!region){region=doc.createElement('div');region.className='beta-collection-region';toolbar.before(region);region.append(toolbar);}
 const details=toolbar.querySelector('.beta-collection-filters'),body=details?.querySelector('.beta-collection-filter-body');if(!body)return;
 const categories=region.querySelector('.beta-collection-category-buttons'),sort=region.querySelector('.collection-sort'),count=region.querySelector('.collection-count'),trip=region.querySelector('.beta-document-trip-filter');
 const kind=toolbar.dataset.betaCollectionKind,container=region.parentNode,home=container?.querySelector(`[data-beta-collection-add-home="${kind}"]`),add=container?.querySelector(`[data-beta-collection-add="${kind}"]`);
 if(phone){for(const node of [categories,...region.querySelectorAll('.beta-collection-select'),sort,trip,count])if(node)body.append(node);if(add)toolbar.append(add);details.open=false;}
 else{if(categories)region.insertBefore(categories,toolbar);if(sort)toolbar.insertBefore(sort,details);if(count)toolbar.insertBefore(count,details);if(trip)region.append(trip);if(add&&home)home.after(add);details.open=false;}
}

function filterControls(content,kind){
 const intro=content.querySelector('.content-toolbar');
 if(intro&&['places','documents'].includes(kind)){
  intro.classList.add('beta-collection-intro',`beta-collection-intro--${kind}`);
  if(kind==='places'){const description=intro.querySelector('p');if(description)description.textContent='Places for your trip.';}
  const add=intro.querySelector(kind==='places'?'[data-action=add-place],[data-action=add-transport]':'[data-action=upload]');
  if(add&&!add.dataset.betaCollectionAdd){const marker=content.ownerDocument.createElement('span');marker.hidden=true;marker.dataset.betaCollectionAddHome=kind;add.before(marker);add.dataset.betaCollectionAdd=kind;add.setAttribute('aria-label',add.textContent.trim());const glyph=add.querySelector('.icon')?.outerHTML||icon('plus');add.innerHTML=glyph+`<span>${add.textContent.trim()}</span>`;}
 }
 const existing=content.querySelector(`.beta-library-controls[data-beta-collection-kind="${kind}"]`);if(existing){arrangeCollection(existing,mobile(content.ownerDocument));return;}
 const selector=kind==='places'?'.category-tabs':kind==='trips'?'.trip-filters':'.document-filters:not(.trip-filters)';
 const categories=content.querySelector(selector);if(!categories)return;
 const previous=categories.closest('.beta-library-controls');if(previous){arrangeCollection(previous,mobile(content.ownerDocument));return;}
 const doc=content.ownerDocument;
 let toolbar=content.querySelector(`[data-collection-tools="${kind}-results"]`);
 if(!toolbar){toolbar=doc.createElement('div');toolbar.className='collection-toolbar';categories.before(toolbar);}
 else categories.before(toolbar);
 toolbar.classList.add('beta-library-controls');toolbar.dataset.betaCollectionKind=kind;
 const details=doc.createElement('details');details.className='beta-collection-filters';details.open=!mobile(doc);
 const summary=doc.createElement('summary');summary.innerHTML=`${icon('list')}<span>Filters</span>${icon('down')}`;
 const active=categories.querySelector('button.active,button[aria-pressed="true"]');
 if(active&&!(active.dataset.category==='all'||active.dataset.filter==='all'||active.dataset.kind==='all')){const chosen=doc.createElement('small');chosen.textContent=textLabel(active);summary.append(chosen);}
 const body=doc.createElement('div');body.className='beta-collection-filter-body';
 categories.classList.add('beta-collection-category-buttons');body.append(categories);
 const oldSelect=kind==='places'?content.querySelector('.mobile-place-category'):null;
 if(oldSelect){oldSelect.classList.add('beta-collection-select');body.append(oldSelect);}
 else if(kind!=='places')body.append(categorySelect(doc,kind,[...categories.querySelectorAll('button')]));
 const sort=toolbar.querySelector('.collection-sort'),count=toolbar.querySelector('.collection-count');
 if(sort)body.append(sort);
 if(kind==='documents'){const tripFilter=content.querySelector('.beta-document-trip-filter');if(tripFilter)body.append(tripFilter);}
 if(count)body.append(count);
 details.append(summary,body);toolbar.append(details);
 toolbar.classList.toggle('beta-library-controls--no-search',!toolbar.querySelector('.collection-search'));
 arrangeCollection(toolbar,mobile(doc));
}

function compactChecklist(content,snapshot){
 const checklist=content.querySelector('.checklist-view');if(!checklist||checklist.classList.contains('beta-compact-checklist'))return;
 const doc=content.ownerDocument;checklist.classList.add('beta-compact-checklist');
 const add=checklist.querySelector('[data-action="add-checklist"]');
 if(add){add.innerHTML=`${icon('plus')}<span>Add item</span>`;add.setAttribute('aria-label','Add checklist item');}
 checklist.querySelector('.checklist-quick-add')?.remove();
 const overview=checklist.querySelector('.checklist-overview'),list=checklist.querySelector('.checklist-items'),empty=checklist.querySelector('.checklist-empty'),status=checklist.querySelector('.checklist-reminder-status'),reminder=checklist.querySelector('[data-action="checklist-notifications"]');
 const paper=doc.createElement('div');paper.className='beta-checklist-paper';(overview||list||empty)?.before(paper);
 if(overview){
  if(reminder){const details=doc.createElement('details');details.className='beta-checklist-reminders';const summary=doc.createElement('summary');summary.innerHTML=`${icon('bell')}<span>Reminders</span>`;const body=doc.createElement('div');body.className='beta-checklist-reminder-body';if(status)body.append(status);body.append(reminder);details.append(summary,body);overview.append(details);}
  paper.append(overview);
 }
 if(list)paper.append(list);if(empty)paper.append(empty);
 for(const row of checklist.querySelectorAll('.checklist-item')){
  const item=snapshot?.checklist?.find(item=>item.id===row.dataset.checklistId),priority=['high','low'].includes(item?.priority)?item.priority:'normal';row.dataset.priority=priority;
  if(priority==='normal')row.querySelector('.checklist-priority')?.remove();
  const actions=row.querySelector('.checklist-controls');if(actions){const title=row.querySelector('.checklist-title')?.textContent.trim()||'item',buttons=[...actions.querySelectorAll('button')];for(const button of buttons){const label=doc.createElement('span');label.className='beta-overflow-label';label.textContent=button.dataset.action==='move-checklist'?Number(button.dataset.direction)<0?'Move up':'Move down':button.dataset.action==='edit-checklist'?'Edit item':'Remove item';button.append(label);}actions.replaceWith(overflowActions(doc,`Options for ${title}`,buttons,'beta-checklist-actions',false));}
 }
 // The title opens the existing details editor, including full notes and dates.
 checklist.querySelectorAll(':scope>.field-hint:not(.checklist-reminder-status)').forEach(node=>node.remove());
}

function overflowActions(doc,label,buttons,className,desktopOpen=true){
 const details=doc.createElement('details');details.className=className;details.open=desktopOpen&&!mobile(doc);
 const summary=doc.createElement('summary');summary.innerHTML=icon('more');summary.setAttribute('aria-label',label);summary.title=label;
 const body=doc.createElement('div');body.className='beta-collection-action-list';body.setAttribute('role','group');body.setAttribute('aria-label',label);
 for(const button of buttons){if(!textLabel(button)&&!button.querySelector('.beta-overflow-label')){const text=doc.createElement('span');text.className='beta-overflow-label';text.textContent=button.getAttribute('aria-label')||button.title;button.append(text);}body.append(button);}
 details.append(summary,body);return details;
}

function arrangePlace(card,phone){
 const title=card.querySelector('h3'),header=card.querySelector(':scope>.row.between'),notes=card.querySelector('button.place-note-preview'),notesHome=card.querySelector('[data-beta-place-notes-home]'),footer=card.querySelector('.place-bottom'),tags=card.querySelector('.beta-place-tags-row'),more=tags?.querySelector('.beta-place-tags');
 if(title&&header)header.insertBefore(title,header.querySelector('.place-card-actions'));
 if(phone){if(notes&&footer)footer.prepend(notes);if(more){const all=[...tags.querySelectorAll('span.pill')];for(const tag of all.slice(1))more.querySelector('.beta-place-tags-body').append(tag);more.open=false;}}
 else{if(notes&&notesHome)notesHome.after(notes);if(more){for(const tag of [...tags.querySelectorAll('span.pill')])tags.insertBefore(tag,more);more.open=false;}}
}

function compactSavedPlaces(content,snapshot){
 const doc=content.ownerDocument;
 for(const card of content.querySelectorAll('.place-card')){
  if(!card.classList.contains('beta-compact-place')){
   card.classList.add('beta-compact-place');
   const type=card.querySelector('.category-tag'),notes=card.querySelector('button.place-note-preview'),tags=card.querySelector(':scope>.row.wrap');
   const place=snapshot?.places?.find(row=>row.id===card.dataset.place),kind=place?placeType(place):null;
   if(type){const label=kind?.label||type.textContent.trim();type.setAttribute('aria-label',label);type.title=label;type.innerHTML=(kind?icon(kind.icon):type.querySelector('.icon')?.outerHTML||icon('pin'));if(kind)type.style.setProperty('--category',kind.color);}
   // The source renders a note placeholder when no notes exist. Remove it
   // before responsive rules can turn the empty placeholder into a button box.
   card.querySelectorAll('.place-note-preview[aria-hidden=true]').forEach(node=>node.remove());
   if(notes){const marker=doc.createElement('span');marker.hidden=true;marker.dataset.betaPlaceNotesHome='';notes.before(marker);notes.querySelector('span')?.classList.add('beta-place-notes-copy');const label=doc.createElement('span');label.className='beta-place-notes-label';label.innerHTML=icon('file')+'Notes';notes.append(label);}
   if(tags){tags.classList.add('beta-place-tags-row');const all=[...tags.querySelectorAll(':scope>span.pill')];if(all.length>1){const more=doc.createElement('details');more.className='beta-place-tags';const summary=doc.createElement('summary');summary.textContent=`+${all.length-1}`;summary.setAttribute('aria-label',`${all.length-1} more tags`);const body=doc.createElement('div');body.className='beta-place-tags-body';more.append(summary,body);tags.append(more);}}
  }
  arrangePlace(card,mobile());
 }
}

function retainDocumentTrip(content){
 const select=content.querySelector('select[data-beta-document-trip]');if(!select)return;
 const liveDocument=globalThis.document,previous=liveDocument?.querySelector('select[data-beta-document-trip]')?.value||documentTripChoice;
 const value=[...select.options].some(option=>option.value===previous)?previous:'all';
 documentTripChoice=value;
 for(const option of select.options)option.toggleAttribute('selected',option.value===value);
 // Rendering serialises an inert template. Apply the initial selection after
 // the real collection listeners have mounted, including after a type change.
 queueMicrotask(()=>{const mounted=liveDocument?.querySelector('select[data-beta-document-trip]');if(mounted?.value===value&&value!=='all')mounted.dispatchEvent(new Event('change',{bubbles:true}));});
}

function peopleActions(content){
 const doc=content.ownerDocument;
 for(const person of content.querySelectorAll('.settings-grid .person')){
  const actions=person.querySelector(':scope>.row');if(!actions||person.querySelector('.beta-person-actions'))continue;
  const name=person.querySelector('.person-name')?.textContent.trim()||'traveller';
  const menu=overflowActions(doc,`Manage ${name}`,[...actions.querySelectorAll('button')],'beta-person-actions');actions.replaceWith(menu);
 }
}

function tripCardActions(content){
 const doc=content.ownerDocument;
 for(const card of content.querySelectorAll('.trip-card')){
  const actions=card.querySelector('.trip-card-actions');if(!actions||card.querySelector('.beta-trip-card-menu'))continue;
  const name=card.querySelector('h3')?.textContent.trim()||'trip';
  const menu=overflowActions(doc,`Options for ${name}`,[...actions.querySelectorAll('button')],'beta-trip-card-menu');actions.remove();card.append(menu);
 }
}

/** Presentation only. Original controls retain their delegated actions and ids. */
export function refineMobileCollections(content,_snapshot,_state){
 if(!content?.querySelector)return;
 installInteractions(content.ownerDocument);
 if(content.querySelector('.trip-filters')){const description=content.querySelector('.content-toolbar>div>p');if(description)description.textContent='Your upcoming and past trips.';}
 if(content.querySelector('.category-tabs'))filterControls(content,'places');
 else if(content.querySelector('.trip-filters'))filterControls(content,'trips');
 else if(content.querySelector('.document-filters'))filterControls(content,'documents');
 retainDocumentTrip(content);
 compactChecklist(content,_snapshot);compactSavedPlaces(content,_snapshot);peopleActions(content);tripCardActions(content);
}
