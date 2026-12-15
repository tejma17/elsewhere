import {icon} from './icons.js';

let sectionId=0;
const namesOf=form=>new Set([...form.elements].map(input=>input.name).filter(Boolean));

export function editorKind(form,{submit=false,title=''}={}){
 if(!submit||/^(?:Delete|Remove|Reset|Clear|Leave|Reverse|Unlink|Disable|Restore)/i.test(title)||form.elements.namedItem('confirm_reset'))return null;
 const names=namesOf(form),has=name=>names.has(name);
 if(has('start_date')&&has('end_date')&&has('name'))return 'trip';
 if(form.querySelector('.stop-editor'))return 'place';
 if(form.querySelector('.transport-editor'))return 'transport';
 if(has('amount')&&(has('payer_id')||has('payer')))return 'expense';
 if(has('amount')&&(has('from_id')||has('from')))return 'settlement';
 if(has('filename'))return 'document';
 if(has('due_date')&&has('reminder'))return 'checklist';
 if(has('code'))return 'join';
 return form.querySelector('input[name]:not([type=hidden]),select[name],textarea[name]')?'general':null;
}

// Relocate the real controls, retaining listeners, IDs, values and form ownership.
// Every read and write still goes through the existing form submit callback.
export function mountPocketEditor(modal,form,options={}){
 delete modal.dataset.pocketEditor;delete modal.dataset.pocketEditorSize;
 const kind=editorKind(form,options);if(!kind)return ()=>{};
 const doc=form.ownerDocument,active=doc.activeElement,content=form.querySelector('.dialog-content');
 if(!content)return ()=>{};
 const control=name=>{const item=form.elements.namedItem(name);return item?.closest?item:null;};
 const unit=name=>{
  const input=control(name);if(!input)return null;
  return input.closest('#trip-rate-field,#trip-base-rate-field,#checklist-hours-field')||input.closest('.field')||input.closest('label')||input;
 };
 const take=names=>[...new Set(names.map(unit).filter(Boolean))];
 const grid=nodes=>{const node=doc.createElement('div');node.className='pocket-form-grid';node.append(...nodes);return node;};
 const section=(title,nodes,{optional=false,open=false,detail=''}={})=>{
  if(!nodes.length)return null;
  const node=doc.createElement(optional?'details':'section'),heading=doc.createElement(optional?'summary':'h3');
  node.className=optional?'pocket-form-disclosure':'pocket-form-section';
  if(optional){
   const label=doc.createElement('span');label.textContent=title;
   if(detail){const small=doc.createElement('small');small.textContent=detail;label.append(small);}
   heading.append(label);heading.insertAdjacentHTML('beforeend',icon('chevron-right'));node.open=open;
  }else{
   heading.id='pocket-form-heading-'+(++sectionId);heading.textContent=title;node.setAttribute('aria-labelledby',heading.id);
  }
  node.append(heading,grid(nodes));return node;
 };
 const add=(host,...sections)=>host.append(...sections.filter(Boolean));
 const wide=names=>take(names).forEach(node=>node.classList.add('pocket-form-wide'));
 const optionalNotes=()=>{
  const node=unit('notes');if(!node)return null;
  return section('Notes',[node],{optional:true,open:Boolean(control('notes').value.trim()),detail:'Optional'});
 };
 modal.dataset.pocketEditor=kind;
 modal.dataset.pocketEditorSize=['trip','place','transport','expense','document','checklist'].includes(kind)||namesOf(form).size>=4?'page':'compact';
 const context={trip:['map','YOUR TRIP'],place:['pin',/stay/i.test(options.title)?'YOUR STAY':'YOUR ITINERARY'],transport:['ticket','YOUR JOURNEY'],expense:['wallet','SHARED EXPENSES'],settlement:['people','SETTLEMENT'],document:['file','YOUR DOCUMENTS'],checklist:['check','YOUR CHECKLIST'],join:['people','TRAVEL TOGETHER'],general:['settings','TRIP DETAILS']}[kind];
 const titleHost=modal.querySelector('.modal-header>div');
 if(titleHost){const kicker=doc.createElement('p');kicker.className='pocket-editor-context';kicker.innerHTML=icon(context[0]);kicker.append(doc.createTextNode(context[1]));titleHost.prepend(kicker);}
 wide(['title','description','name','destinations','filename','notes','tag_draft','service','method','priority','timezone','from_entry_id','to_entry_id','checklist_visibility']);
 for(const textarea of form.querySelectorAll('textarea[name=notes]'))if(textarea.rows>2)textarea.rows=2;

 if(kind==='trip'){
  const basics=section('The essentials',take(['name','destinations','start_date','end_date']));
  const preferences=section('Trip preferences',take(['currency','timezone','display_inr_rate','inr_rate','tag_draft','maps_enabled']),{optional:true,detail:'Currency, timezone & map options'});
  const cover=content.querySelector('.banner-editor');let photo;
  if(cover){photo=section('Cover photo',[cover],{optional:true,detail:'Choose a photo or keep the illustration'});cover.classList.add('pocket-editor-cover');}
  if(basics)content.prepend(basics);
  add(content,photo,preferences);
 }else if(kind==='place'){
  const details=content.querySelector('#stop-details'),notes=unit('notes');
  if(details){
   const preferences=section('Category & tags',take(['category','tag_draft']),{optional:true,detail:'Help organise this place'});
   if(notes)details.prepend(notes);
   add(details,preferences);
  }
 }else if(kind==='transport'){
  const host=content.querySelector('.transport-editor');
  const journey=section('The journey',take(['from_entry_id','to_entry_id','mode','service']));
  const timings=section('Departure & arrival',take(['departure_date','departure_time','arrival_date','arrival_time']));
  const notes=optionalNotes();
  host.prepend(...[journey,timings].filter(Boolean));add(host,notes);
 }else if(kind==='expense'){
  const host=content.querySelector('.sp-dialog-form')||content;
  wide(['category']);
  const basics=section('The expense',take(['title','description','amount','date','payer_id','payer','category']));
  // Keep exact/percentage share controls and their live calculations connected.
  const shares=content.querySelector('.split-row')?.parentElement||content.querySelector('.sp-split');
  const method=unit('method'),preview=content.querySelector('#expense-preview');
  const split=section('Split between',[method,shares,preview].filter(Boolean));
  if(shares){shares.classList.add('pocket-editor-shares');const duplicate=shares.querySelector('.eyebrow');duplicate?.remove();shares.querySelector('legend')?.classList.add('sr-only');shares.style.removeProperty('margin-top');}
  host.prepend(...[basics,split].filter(Boolean));add(host,optionalNotes());
  unit('amount')?.classList.add('pocket-form-amount');
 }else if(kind==='settlement'){
  content.prepend(...[section('Payment details',take(['from_id','to_id','from','to','amount','currency','date']))].filter(Boolean));
  add(content,optionalNotes());
 }else if(kind==='checklist'){
  // Supersedes the older checklist-only disclosure without wrapping it twice.
  form.dataset.pocketChecklistEditor='true';
  const basics=section('What needs doing?',take(['title','checklist_visibility','notes','priority']));
  const scheduled=Boolean(control('due_date')?.value||control('reminder')?.value!=='none');
  const schedule=section('Date & reminder',take(['due_date','due_time','timezone','reminder','reminder_hours']),{optional:true,open:scheduled,detail:'Optional'});
  content.prepend(...[basics,schedule].filter(Boolean));
  const hint=content.querySelector(':scope>.field-hint');if(hint&&schedule)schedule.append(hint);
 }else if(kind==='document'){
  const metadata=section('Document details',take(['filename','kind','date']));
  const filing=section('Keep it with your trip',take(['attachment_type','place_id','private']),{optional:false});
  const zone=content.querySelector('.upload-zone');if(zone)zone.after(...[metadata,filing].filter(Boolean));else add(content,metadata,filing);
 }

 // Keep potentially destructive edit actions accessible, away from Save.
 const remove=[...form.querySelectorAll('.modal-actions>button')].filter(button=>/^(remove-(?:entry|place|expense|transport)|sp-remove-expense)$/.test(button.id));
 if(remove.length){remove.forEach(button=>button.classList.add('pocket-form-remove'));add(content,section('More actions',remove,{optional:true}));}
 for(const node of [...content.querySelectorAll('.form-grid,.form-grid>div:not([id]),.full,:scope>div[style]')].reverse())if(!node.id&&!node.children.length&&!node.textContent.trim())node.remove();
 for(const node of form.querySelectorAll('label'))if(node.querySelector('input,textarea,select'))node.classList.add('pocket-editor-field');
 // Moving a focused label can blur its input. Preserve the dialog's existing
 // initial focus rather than sending keyboard users back to the page below.
 if(active!==doc.activeElement&&form.contains(active)&&active.getClientRects().length)active.focus({preventScroll:true});

 const controller=new AbortController(),{signal}=controller;
 // Native validation must be able to reach required controls in a closed group.
 form.addEventListener('invalid',event=>{
  for(let parent=event.target.parentElement;parent&&parent!==form;parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;
 },{capture:true,signal});
 const viewport=globalThis.visualViewport;let frame;
 const size=()=>{frame=null;if(!form.isConnected||!modal.contains(form))return;modal.style.setProperty('--p-editor-viewport',`${viewport?.height||innerHeight}px`);};
 const schedule=()=>{if(!frame)frame=requestAnimationFrame(size);};
 viewport?.addEventListener('resize',schedule,{signal,passive:true});
 form.addEventListener('pocket-dialog-restored',schedule,{signal});size();
 return ()=>{controller.abort();if(frame)cancelAnimationFrame(frame);};
}
