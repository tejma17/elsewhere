import {icon} from '../public/js/icons.js';
import {icon as pocketIcon} from './icons.js';

// Decorate the live views after refineMobileCollections. Original controls,
// permissions, record ids and preview targets are moved, never re-created.
const installed=new WeakSet();
const menus='details.pocket-collection-actions';
const onlyText=node=>[...node.childNodes].filter(child=>child.nodeType===3).map(child=>child.textContent).join(' ').replace(/\s+/g,' ').trim();

function installInteractions(){
 const doc=globalThis.document;
 if(!doc||installed.has(doc))return;
 installed.add(doc);
 const active=()=>doc.documentElement.hasAttribute('data-pocket-beta');
 doc.addEventListener('click',event=>{
  if(!active())return;
  for(const menu of doc.querySelectorAll(menus)){
   if(!menu.contains(event.target)||event.target.closest('[data-action]'))menu.open=false;
  }
 },true);
 doc.addEventListener('toggle',event=>{
  if(!active()||!event.target.matches?.(menus)||!event.target.open)return;
  for(const menu of doc.querySelectorAll(menus))if(menu!==event.target)menu.open=false;
 },true);
 doc.addEventListener('keydown',event=>{
  if(!active()||event.key!=='Escape'||doc.querySelector('dialog[open]'))return;
  const open=[...doc.querySelectorAll(menus)].filter(menu=>menu.open);
  const focused=open.find(menu=>menu.contains(doc.activeElement));
  open.forEach(menu=>{menu.open=false;});
  focused?.querySelector('summary')?.focus({preventScroll:true});
 });
 globalThis.matchMedia?.('(min-width:1000px)').addEventListener('change',event=>{
  if(active())doc.querySelectorAll('.pocket-person').forEach(person=>arrangePocketPersonActions(person,event.matches));
 });
 // The older collection refiner opens desktop menus at its breakpoint. Pocket
 // keeps one quiet options control at every width, including after a resize.
 globalThis.matchMedia?.('(max-width:760px)').addEventListener('change',()=>{
  if(!active())return;
  doc.querySelectorAll(menus).forEach(menu=>{menu.open=false;});
  doc.querySelectorAll('.pocket-place').forEach(card=>{
   const note=card.querySelector(':scope>.pocket-place-note'),header=card.querySelector(':scope>.row.between');
   if(note&&header)header.after(note);
  });
  doc.querySelectorAll('.pocket-library-controls').forEach(arrangeLibrary);
 });
 const modal=doc.querySelector('#modal');
 if(modal&&globalThis.MutationObserver){
  new MutationObserver(()=>{if(active()){refineChecklistDialog(modal);refinePocketPlaceSearch(modal);}}).observe(modal,{childList:true,subtree:true,attributes:true,attributeFilter:['open']});
 }
}

function options(doc,label,controls){
 const menu=doc.createElement('details');menu.className='pocket-collection-actions';
 const summary=doc.createElement('summary');summary.innerHTML=icon('more');summary.setAttribute('aria-label',label);summary.title=label;
 const body=doc.createElement('div');body.className='pocket-collection-action-list';body.setAttribute('role','group');body.setAttribute('aria-label',label);
 for(const control of controls){
  if(!control.textContent.trim()){
   const name=doc.createElement('span');name.className='pocket-action-label';name.textContent=control.getAttribute('aria-label')||control.title||'Options';control.append(name);
  }
  body.append(control);
 }
 menu.append(summary,body);return menu;
}

/** A visual subtype, inferred from real metadata without changing stored kind. */
export function pocketDocumentStyle(record={}){
 const kind=String(record.kind||'').toLowerCase(),name=String(record.filename||'').toLowerCase();
 if(/flight|boarding|plane/.test(kind)||kind==='tickets'&&/\b(flight|boarding|airline|airways)\b/.test(name))return {type:'flight',glyph:'plane',label:'Flight'};
 if(/booking|hotel|stay/.test(kind))return {type:'stay',glyph:'bed',label:'Stay'};
 if(/ticket|rail|train/.test(kind))return {type:'ticket',glyph:'train',label:'Ticket'};
 if(kind==='ids')return {type:'identity',glyph:'lock',label:'ID'};
 if(/guide|itinerary|map|plan/.test(kind)||/\b(guide|itinerary|travel[ _-]?plan|route[ _-]?map)\b/.test(name))return {type:'guide',glyph:'map',label:'Travel guide'};
 if(String(record.mime||'').startsWith('image/'))return {type:'file',glyph:'file',label:'Image'};
 return {type:'file',glyph:'file',label:'Document'};
}

function documents(content,snapshot){
 const doc=content.ownerDocument;
 content.querySelectorAll('.document-grid').forEach(grid=>grid.classList.add('pocket-document-grid'));
 for(const card of content.querySelectorAll('.document-card')){
  if(card.classList.contains('pocket-document'))continue;
  card.classList.add('pocket-document');
  const id=card.querySelector('[data-document-preview]')?.dataset.documentPreview||card.querySelector('[data-id]')?.dataset.id;
  const record=snapshot?.documents?.find(row=>row.id===id);
  const kind=record?.kind||'other';
  const style=pocketDocumentStyle(record);
  card.dataset.pocketDocumentKind=['tickets','bookings','ids'].includes(kind)?kind:'other';
  card.dataset.pocketDocumentStyle=style.type;
  const visual=card.querySelector('.document-visual'),type=card.querySelector('.document-gradient>span');
  if(visual&&type){
   type.classList.add('pocket-document-kind');
   type.textContent=style.label;
   const glyph=doc.createElement('span');glyph.setAttribute('aria-hidden','true');glyph.innerHTML=icon(style.glyph);
   type.prepend(glyph);visual.append(type);
  }
  const privacy=card.querySelector('.document-sharing');
  if(privacy){
   const label=onlyText(privacy),text=doc.createElement('span');text.className='pocket-document-privacy-copy';text.textContent=label;
   for(const child of [...privacy.childNodes])if(child.nodeType===3)child.remove();
   privacy.append(text);privacy.title=label;
  }
  const actions=card.querySelector('.document-card-actions>.row');
  const controls=actions?[...actions.querySelectorAll('button')]:[];
  if(controls.length){
   const menu=options(doc,`Options for ${record?.filename||card.querySelector('h3')?.textContent.trim()||'document'}`,controls);
   actions.append(menu);
  }
 }
}

function placeCaption(snapshot,place){
 const visits=(snapshot?.entries||[]).filter(row=>!row.deleted&&row.place_id===place.id&&row.date).sort((a,b)=>`${a.date} ${a.time||''}`.localeCompare(`${b.date} ${b.time||''}`));
 if(!visits.length)return 'Ideas for later';
 const days=[...new Set(visits.map(row=>{
  const index=1+Math.round((Date.parse(row.date)-Date.parse(snapshot.trip.start_date))/86400000);
  return Number.isFinite(index)&&index>0?`Day ${index}`:row.date;
 }))];
 return days.length===1?`${days[0]}${visits.length===1&&visits[0].time?` · ${visits[0].time.slice(0,5)}`:''}`:`${days.slice(0,2).join(', ')}${days.length>2?` +${days.length-2}`:''}`;
}

function places(content,snapshot){
 const doc=content.ownerDocument;
 content.querySelectorAll('.places-grid').forEach(grid=>grid.classList.add('pocket-place-list'));
 for(const card of content.querySelectorAll('.place-card')){
  if(card.classList.contains('pocket-place'))continue;
  card.classList.add('pocket-place');
  const record=snapshot?.places?.find(row=>row.id===card.dataset.place);
  if(record?.category==='transport')card.classList.add('pocket-place-ticket');
  const actions=card.querySelector('.place-card-actions'),footer=card.querySelector('.place-bottom'),attachments=card.querySelector('.entry-documents');
  const controls=[...(footer?.querySelectorAll('a,button')||[]),...(attachments?.querySelectorAll('a,button')||[]),...(actions?.querySelectorAll('button')||[])];
  const note=card.querySelector('button.place-note-preview');
  const title=card.querySelector('h3');
  if(title&&record){
   const open=doc.createElement('button');open.type='button';open.className='pocket-place-open';open.dataset.action='locate-place';open.dataset.id=record.id;open.setAttribute('aria-label',`View ${record.title}`);
   const name=doc.createElement('span');name.className='pocket-place-name';name.textContent=record.title;
   const caption=doc.createElement('small');caption.className='pocket-place-schedule';caption.textContent=placeCaption(snapshot,record);
   open.append(name,caption);
   const copy=note?.querySelector('.beta-place-notes-copy');
   if(copy){copy.className='pocket-place-preview';open.append(copy);}
   title.replaceChildren(open);
  }
  if(note){note.className='btn ghost pocket-place-note-source';controls.unshift(note);}
  if(controls.length){const menu=options(doc,`Options for ${record?.title||title?.textContent.trim()||'place'}`,[...new Set(controls)]);if(actions)actions.replaceWith(menu);else card.querySelector(':scope>.row.between')?.append(menu);
   const tags=card.querySelector('.beta-place-tags-row');if(tags){const allTags=[...tags.querySelectorAll('.pill')],group=doc.createElement('div');group.className='pocket-place-menu-tags';group.setAttribute('aria-label','Tags');const preview=allTags.slice(0,3).map(tag=>tag.cloneNode(true));group.append(...allTags);menu.querySelector('.pocket-collection-action-list').append(group);tags.replaceChildren(...preview);tags.classList.add('pocket-place-tags');}
  }else actions?.remove();
  const tagRow=card.querySelector('.beta-place-tags-row');if(tagRow){tagRow.classList.add('pocket-place-tags');for(const tag of [...tagRow.querySelectorAll('.pill')].slice(3))tag.remove();}
  // Empty placeholders from the base template must never become visible cards.
  card.querySelectorAll('.place-note-preview[aria-hidden=true]').forEach(node=>node.remove());
  if(footer&&!footer.children.length)footer.hidden=true;
  if(attachments&&!attachments.children.length)attachments.hidden=true;
 }
}

function checklist(content){
 const view=content.querySelector('.checklist-view');if(!view)return;
 view.classList.add('pocket-checklist');
 view.querySelector('.beta-checklist-reminders>summary')?.setAttribute('aria-label','Checklist reminder settings');
 const paper=view.querySelector('.beta-checklist-paper'),overview=view.querySelector('.checklist-overview'),add=view.querySelector('[data-action="add-checklist"]');
 if(paper&&overview)paper.before(overview);
 if(add){add.classList.add('pocket-checklist-add');add.innerHTML=`${icon('plus')}<span>Add item</span>`;view.append(add);}
 for(const menu of view.querySelectorAll('.beta-checklist-actions')){menu.classList.add('pocket-collection-actions');menu.open=false;menu.querySelector('.beta-collection-action-list')?.classList.add('pocket-collection-action-list');}
 // Keep the exact tick/content/meta DOM consumed by checklist-feedback.js and
 // mountChecklist: completion remains optimistic, versioned and reversible.
}

/** Keep the same membership buttons when moving between phone and desktop. */
export function arrangePocketPersonActions(person,desktop){
 const menu=person.querySelector('.beta-person-actions'),source=menu?.querySelector('.beta-collection-action-list');if(!source)return;
 let inline=person.querySelector(':scope>.pocket-person-actions');
 if(!inline){inline=person.ownerDocument.createElement('div');inline.className='pocket-person-actions';menu.before(inline);}
 const from=desktop?source:inline,to=desktop?inline:source;
 for(const button of [...from.querySelectorAll(':scope>button')])to.append(button);
 inline.hidden=!desktop;menu.hidden=desktop;menu.open=false;
}
function people(content){
 const settings=content.querySelector('.settings-grid');if(!settings||settings.dataset.pocketPeople)return;
 settings.dataset.pocketPeople='true';settings.classList.add('pocket-people-settings');
 const doc=content.ownerDocument,partyColumn=settings.querySelector('.settings-party-column'),settingsColumn=settings.querySelector('.settings-sharing-column');
 for(const person of settings.querySelectorAll('.person')){
  person.classList.add('pocket-person');
  const menu=person.querySelector('.beta-person-actions');
  if(menu){menu.classList.add('pocket-collection-actions');menu.open=false;menu.querySelector('.beta-collection-action-list')?.classList.add('pocket-collection-action-list');}
  arrangePocketPersonActions(person,Boolean(globalThis.matchMedia?.('(min-width:1000px)').matches));
 }
 const tripSettings=settings.querySelector('#maps-toggle')?.closest('.panel');
 if(tripSettings&&settingsColumn){
  tripSettings.classList.add('pocket-trip-settings-panel');settingsColumn.prepend(tripSettings);
  const edit=content.querySelector('.content-toolbar [data-action="edit-trip"]');
  if(edit){edit.classList.add('pocket-edit-trip');tripSettings.querySelector(':scope>h2')?.after(edit);}
  const toolbar=content.querySelector('.content-toolbar');if(toolbar&&!toolbar.querySelector('button,a,input,select'))toolbar.remove();
 }
 for(const panel of settings.querySelectorAll('.settings-party-column>.panel')){
  const rows=[...panel.querySelectorAll(':scope>.person')];if(!rows.length)continue;
  const list=doc.createElement('div');list.className='pocket-people-list';list.setAttribute('role','list');list.setAttribute('aria-label','Travelling party');rows[0].before(list);
  rows.forEach(row=>{row.setAttribute('role','listitem');list.append(row);});panel.classList.add('pocket-party-panel');
  const heading=panel.querySelector(':scope>h2'),help=panel.querySelector(':scope>p');if(heading)heading.textContent='People';
  if(help){const roles=doc.createElement('details');roles.className='pocket-party-roles';const label=doc.createElement('summary');label.textContent='Roles & access';roles.append(label,help);panel.append(roles);}
  const leave=panel.querySelector('[data-action="leave-trip"]');
  if(tripSettings&&leave){const hint=leave.nextElementSibling;leave.previousElementSibling?.matches('hr')&&leave.previousElementSibling.remove();tripSettings.append(leave);if(hint?.matches('.settings-help'))tripSettings.append(hint);}
 }
 // One invitation section contains the original code, link and access controls.
 const invitation=settings.querySelector('.invite-code')?.closest('.panel');
 if(invitation&&partyColumn){
  const heading=invitation.querySelector(':scope>h2'),details=doc.createElement('details');details.className='pocket-settings-disclosure pocket-invite-setting';
  const summary=doc.createElement('summary');summary.innerHTML=`<span class="pocket-settings-mark">${icon('people')}</span><span><strong>Invite people</strong><small>Joining link and access</small></span>${pocketIcon('chevron')}`;
  heading?.remove();
  const copy=invitation.querySelector('[data-action="copy-invite"]');
  if(copy){const share=doc.createElement('button');share.type='button';share.className='btn secondary sm';share.dataset.action='invite';share.innerHTML=`${icon('share')} Share invitation`;copy.after(share);}
  details.append(summary,invitation);partyColumn.append(details);
 }
}

function arrangeLibrary(toolbar){
 const count=toolbar.querySelector('.collection-count');if(count)toolbar.append(count);
 if(toolbar.dataset.betaCollectionKind==='places')refinePocketPlaceControls(toolbar);
}

/** Keep the source select nodes, ids and handlers; only their grouping changes. */
export function refinePocketPlaceControls(toolbar){
 const category=toolbar.querySelector('.mobile-place-category'),sort=toolbar.querySelector('.collection-sort');
 if(!category&&!sort)return;
 const doc=toolbar.ownerDocument;
 toolbar.classList.add('pocket-place-library');
 let fields=toolbar.querySelector('.pocket-place-controls');
 if(!fields){fields=doc.createElement('div');fields.className='pocket-place-controls';toolbar.append(fields);}
 if(category){const label=category.querySelector('span');if(label)label.textContent='Category';fields.append(category);}
 if(sort){
  const label=sort.querySelector('span'),select=sort.querySelector('select');
  if(label)label.textContent='Sort';
  if(select&&!select.querySelector('option[value="title-desc"]')){const option=doc.createElement('option');option.value='title-desc';option.textContent='Name Z–A';select.append(option);}
  fields.append(sort);
 }
 const count=toolbar.querySelector('.collection-count');if(count)toolbar.append(count);
 const filter=toolbar.querySelector('.beta-collection-filters');if(filter)filter.hidden=true;
 toolbar.closest('.beta-collection-region')?.querySelectorAll('.beta-collection-category-buttons').forEach(node=>{node.hidden=true;});
}

/** Short copy and aligned icon; the production combobox retains its contract. */
export function refinePocketPlaceSearch(modal){
 if(!globalThis.document?.documentElement.hasAttribute('data-pocket-beta'))return;
 const input=modal.querySelector('.stop-search-input>#stop-search');if(!input||input.dataset.pocketPlaceSearch)return;
 const label=modal.querySelector('label[for="stop-search"]')?.textContent.trim()||'',stay=/stay/i.test(label),find=/^Find /i.test(label);
 input.placeholder=stay?find?'Search stays…':'Stay name…':find?'Search places…':'Place name…';
 input.dataset.pocketPlaceSearch='true';
}

function libraryControls(content){
 for(const toolbar of content.querySelectorAll('.beta-library-controls')){
  const kind=toolbar.dataset.betaCollectionKind;if(!['places','documents'].includes(kind))continue;
  toolbar.classList.add('pocket-library-controls');
  const filter=toolbar.querySelector('.beta-collection-filters>summary');
  if(filter&&!filter.dataset.pocketFilter){const selected=filter.querySelector('small')?.textContent.trim();filter.dataset.pocketFilter='true';filter.setAttribute('aria-label',`Filter and sort ${kind}${selected?`: ${selected}`:''}`);filter.innerHTML=pocketIcon('filter')+(selected?'<i class="pocket-filter-dot" aria-hidden="true"></i>':'');}
  // Prepare the same source button while it is still in the desktop heading,
  // so moving it into the phone toolbar cannot expose a full-width label.
  const add=content.querySelector(`[data-beta-collection-add="${kind}"]`);
  if(add&&!add.classList.contains('pocket-library-add')){const label=add.getAttribute('aria-label')||add.textContent.trim();add.classList.add('pocket-library-add');add.setAttribute('aria-label',label);add.innerHTML=icon('plus')+'<span></span>';add.querySelector('span').textContent=label;}
  const storage=content.querySelector('.document-storage-note'),filterBody=toolbar.querySelector('.beta-collection-filter-body');
  if(storage&&filterBody)filterBody.append(storage);
  arrangeLibrary(toolbar);
 }
}

function refineChecklistDialog(modal){
 const title=modal.querySelector('#modal-title')?.textContent.trim(),form=modal.querySelector('form.modal-body');
 if(!form||form.dataset.pocketChecklistEditor||!['Add checklist item','Edit checklist item'].includes(title))return;
 form.dataset.pocketChecklistEditor='true';form.classList.add('pocket-checklist-editor');
 const grid=form.querySelector('.form-grid');if(!grid)return;
 const doc=modal.ownerDocument,details=doc.createElement('details');details.className='pocket-checklist-optional';
 const summary=doc.createElement('summary');summary.innerHTML=`<span>Priority, date & reminders <small>optional</small></span>${pocketIcon('chevron')}`;
 grid.before(details);details.append(summary,grid);
 const hint=form.querySelector('.dialog-content>.field-hint');if(hint)details.append(hint);
 details.open=Boolean(form.elements.due_date?.value||form.elements.priority?.value&&form.elements.priority.value!=='normal'||form.elements.reminder?.value&&form.elements.reminder.value!=='none');
 form.addEventListener('invalid',event=>{if(details.contains(event.target))details.open=true;},true);
}

/** Production data and action wiring stay owned by the existing application. */
export function refinePocketCollections(content,snapshot,_state,_user){
 if(!content?.querySelector)return;
 installInteractions();
 documents(content,snapshot);places(content,snapshot);checklist(content);people(content);
 libraryControls(content);
}
