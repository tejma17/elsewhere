import {escapeHtml as e} from './domain.js';

const normal=name=>String(name||'').normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase();

export function matchingRows(preview){
  const people=preview.people,members=preview.group.members;
  return people.map(person=>{
    const saved=Object.hasOwn(person,'saved_person_id')?person.saved_person_id:person.person_id||null,verified=person.verified_person_id;
    const reserved=id=>Object.entries(preview.reserved_people||{}).some(([user,pid])=>user!==person.user_id&&pid===id)||people.some(other=>other.user_id!==person.user_id&&(other.saved_person_id===id||other.person_id===id||other.verified_person_id===id));
    const current=members.find(m=>m.id===saved),sameName=members.filter(m=>normal(m.name)===normal(person.name));
    const duplicateName=!!sameName.length||people.some(other=>other.user_id!==person.user_id&&normal(other.name)===normal(person.name));
    const available=members.filter(m=>m.active&&!reserved(m.id));
    if(current?.active&&!available.some(m=>m.id===current.id))available.unshift(current);
    const candidates=sameName.filter(m=>!m.joined&&available.some(a=>a.id===m.id));
    const selected=verified||(current?.active?saved:null)||(sameName.length===1&&candidates.length===1?candidates[0].id:duplicateName?'later':'new');
    const conflict=!!verified&&reserved(verified);
    const message=conflict&&person.transfer_from_user_id
      ?'This verified SharePenny person is still matched to an inactive Elsewhere account.'
      :conflict?'This account is matched to another traveller. Review the matching first.':verified
      ?saved&&saved!==verified?'Connected account found. Previous shares stay with the previous person; balances are not merged.':'Matched to their verified SharePenny account.'
      :current?.active?current.joined?'Existing match kept. This traveller can connect SharePenny to verify their account.':'Named person ready for splits. They can connect SharePenny later.'
      :sameName.some(m=>m.joined)?'A person with this name has joined SharePenny. Ask this traveller to connect their existing account in Elsewhere.'
      :sameName.length?'Confirm an existing named person, or leave unmatched until their account is connected.':'A named person will be added for splits. No account is created.';
    return {...person,saved,verified,current,sameName,duplicateName,available,selected,conflict,message};
  });
}

export function matchingBody(preview,linked){
  const rows=matchingRows(preview),members=preview.group.members;
  const represented=new Set(rows.flatMap(p=>[p.saved,p.verified].filter(Boolean)));
  const extra=members.filter(p=>!represented.has(p.id));
  return `<p class="field-hint">${linked?'This group is already linked. Review people only.':'Match travellers to their existing SharePenny person before linking.'} People who only use SharePenny stay in its expense group; they do not get access to this trip.</p><div class="sp-matches">${rows.map(p=>`<div class="sp-match-row" data-match-row="${e(p.user_id)}"><div><strong>${e(p.name)}</strong><small id="match-note-${e(p.user_id)}">${e(p.message)}</small></div><div class="sp-match-choice">${p.verified?`<input type="hidden" name="match_${e(p.user_id)}" value="${e(p.verified)}"><span>${e(members.find(m=>m.id===p.verified)?.name||p.name)} · Account verified</span>`:`<select name="match_${e(p.user_id)}" aria-label="Match ${e(p.name)}" aria-describedby="match-note-${e(p.user_id)}"><option value="later" ${p.selected==='later'?'selected':''}>Wait for account connection</option>${p.available.map(m=>`<option value="${e(m.id)}" ${p.selected===m.id?'selected':''}>${e(m.name)} · ${m.joined?(m.id===p.saved?'Keep existing match':'Joined SharePenny'):'Named person'}</option>`).join('')}<option value="new" ${p.selected==='new'?'selected':''}>${p.duplicateName?'Add a separate person with this name':'Add a named person for splits'}</option></select>`}${linked&&p.conflict&&p.verified&&p.transfer_from_user_id?`<details class="sp-transfer-match"><summary class="btn secondary sm">Transfer match</summary><p class="field-hint">Use the verified SharePenny person for ${e(p.name)}’s active Elsewhere account.</p>${p.saved&&p.saved!==p.verified?'<p class="field-hint">This replaces the traveller’s current Elsewhere match.</p>':''}<button type="button" class="btn sm" data-sp-transfer-match="${e(p.user_id)}">Confirm transfer</button></details>`:''}<label class="check-field sp-match-confirm" data-duplicate-confirm ${p.selected==='new'&&p.duplicateName?'':'hidden'}><input type="checkbox" name="duplicate_${e(p.user_id)}"> These are different people with the same name. Add a separate person for this traveller.</label><label class="check-field sp-match-confirm" data-joined-confirm hidden><input type="checkbox" name="joined_${e(p.user_id)}"> These are the same person. They must connect their own SharePenny account to access expenses.</label><label class="check-field sp-match-confirm" data-remap-confirm ${p.saved&&p.saved!==p.selected?'':'hidden'}><input type="checkbox" name="remap_${e(p.user_id)}"> Change this match. Previous expenses and balances stay with the previous person.</label></div></div>`).join('')}</div>${extra.length?`<details class="sp-other-people"><summary>Other SharePenny people (${extra.length})</summary><p class="field-hint">They remain available in expense splits. Joining SharePenny does not join this Elsewhere trip.</p><ul>${extra.map(m=>`<li>${e(m.name)} <small>${!m.active?'Inactive':m.joined?'Joined SharePenny':'Named person; not connected'}</small></li>`).join('')}</ul></details>`:''}${!linked&&preview.has_native_expenses?'<p class="sp-warning">Existing Elsewhere expenses stay preserved separately and stop contributing to totals. No expenses or settlements are transferred or merged.</p>':''}${!linked?'<label class="check-field"><input type="checkbox" required> Use this SharePenny group for trip expenses.</label>':''}`;
}

export function bindMatching(form,preview){
  const rows=matchingRows(preview);
  const update=()=>{
    const values=rows.map(row=>({row,input:form.elements.namedItem('match_'+row.user_id)}));
    const active=new Set(rows.map(row=>row.user_id));
    let blocked=false;
    for(const row of rows){
      const input=form.elements.namedItem('match_'+row.user_id),container=form.querySelector(`[data-match-row="${row.user_id}"]`);
      if(!input||!container)continue;
      input.setCustomValidity('');
      const duplicate=container.querySelector('[data-duplicate-confirm]'),remap=container.querySelector('[data-remap-confirm]'),joined=container.querySelector('[data-joined-confirm]');
      duplicate.hidden=!(input.value==='new'&&row.duplicateName);
      remap.hidden=!(row.saved&&row.saved!==input.value);
      joined.hidden=!!row.verified||input.value===row.saved||!preview.group.members.some(m=>m.id===input.value&&m.joined);
      for(const label of [duplicate,remap,joined]){const check=label.querySelector('input');check.required=!label.hidden;if(label.hidden)check.checked=false;}
      if(!['new','later'].includes(input.value)){
        const conflict=values.some(other=>other.row.user_id!==row.user_id&&other.input?.value===input.value)||Object.entries(preview.reserved_people||{}).some(([user,pid])=>!active.has(user)&&pid===input.value);
        if(conflict){blocked=true;input.setCustomValidity('Each SharePenny person can be matched to only one traveller.');}
        container.querySelector('small').textContent=conflict?(row.transfer_from_user_id?row.message:'This SharePenny person is matched to another traveller. Choose a different match.'):!joined.hidden?'Confirm this existing SharePenny person. No new person or account will be created.':row.conflict?row.saved&&row.saved!==row.verified?'Previous shares stay with the previous person; balances are not merged.':'Matched to their verified SharePenny account.':row.message;
      }else{
        container.querySelector('small').textContent=row.message;
      }
    }
    const submit=form.querySelector('button[type="submit"]');
    if(submit)submit.disabled=blocked;
  };
  for(const select of form.querySelectorAll('.sp-match-row select'))select.addEventListener('change',update);
  update();
}

export function matchingInput(form,preview){
  return {
    matches:Object.fromEntries(preview.people.map(p=>[p.user_id,form.elements.namedItem('match_'+p.user_id).value])),
    separate_people:preview.people.filter(p=>form.elements.namedItem('duplicate_'+p.user_id)?.checked).map(p=>p.user_id),
    confirm_remap:preview.people.filter(p=>form.elements.namedItem('remap_'+p.user_id)?.checked).map(p=>p.user_id),
    confirm_joined:preview.people.filter(p=>form.elements.namedItem('joined_'+p.user_id)?.checked).map(p=>p.user_id)
  };
}
