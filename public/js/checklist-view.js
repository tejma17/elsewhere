import { escapeHtml as e, dateLabel, tripClock } from "./domain.js";
import { icon } from "./icons.js";
import { orderedChecklist, reminderLabel } from "./checklist.js";

export function checklistView(snapshot, { local = false } = {}) {
  const items = orderedChecklist(snapshot.checklist), done = items.filter(item => item.completed).length;
  const today = tripClock(snapshot.trip).date;
  const control = (name, label, action, item, extra = "") => `<button type="button" class="icon-btn" data-action="${action}" data-id="${e(item.id)}" aria-label="${e(label)}" title="${e(label)}" ${extra}>${icon(name)}</button>`;
  return `<section class="checklist-view" aria-label="Trip checklist"><div class="content-toolbar"><div><h2>Checklist</h2><p>Bookings, packing and everything to sort before you go.</p></div><button type="button" class="btn secondary sm" data-action="add-checklist">${icon("plus")} Add with details</button></div><form class="checklist-quick-add"><label class="sr-only" for="checklist-title">New checklist item</label><input id="checklist-title" name="title" maxlength="200" required placeholder="Book the train, pack your charger…"><button class="btn sm" type="submit">${icon("plus")} Add item</button></form><div class="checklist-overview"><span>${done} of ${items.length} done</span><progress value="${done}" max="${items.length || 1}" aria-label="Checklist completed items"></progress><button type="button" class="btn ghost sm" data-action="checklist-notifications">${icon("bell")} Enable reminders</button></div><p class="checklist-reminder-status field-hint" role="status">${local ? "Saved in this browser. Sign in to receive reminders when the site is closed." : "Enable reminders on this device to receive scheduled notifications, including when the site is closed."}</p>${items.length ? `<ol class="checklist-items" aria-label="Reorderable checklist">${items.map((item, index) => `<li class="checklist-item ${item.completed ? "is-complete" : ""}" data-checklist-id="${e(item.id)}" draggable="true"><span class="checklist-grip" aria-hidden="true">${icon("grip")}</span><button type="button" class="checklist-tick" data-action="toggle-checklist" data-id="${e(item.id)}" aria-pressed="${item.completed}" aria-label="${e(`${item.completed ? "Mark incomplete" : "Complete"}: ${item.title}`)}">${item.completed ? icon("check") : ""}</button><div class="checklist-item-content"><button type="button" class="checklist-title" data-action="edit-checklist" data-id="${e(item.id)}">${e(item.title)}</button>${item.notes ? `<p>${e(item.notes)}</p>` : ""}<div class="checklist-meta">${item.private ? `<span class="checklist-private">${icon("lock")} Only me</span>` : ""}${item.priority !== "normal" ? `<span class="checklist-priority priority-${item.priority}">${item.priority === "high" ? "High priority" : "Low priority"}</span>` : ""}${item.due_date ? `<span class="${!item.completed && item.due_date < today ? "checklist-overdue" : ""}">${icon("calendar")}${e(dateLabel(item.due_date,{year:"numeric"}))}${item.due_time ? ` · ${e(item.due_time.slice(0, 5))} <small>${e(item.timezone)}</small>` : ""}</span>` : ""}${item.remind_before_minutes != null ? `<span>${icon("bell")}${e(reminderLabel(item.remind_before_minutes))}</span>` : ""}</div></div><div class="checklist-controls">${control("up", `Move ${item.title} up`, "move-checklist", item, `data-direction="-1" ${index === 0 ? "disabled" : ""}`)}${control("down", `Move ${item.title} down`, "move-checklist", item, `data-direction="1" ${index === items.length - 1 ? "disabled" : ""}`)}${control("edit", `Edit ${item.title}`, "edit-checklist", item)}${control("trash", `Remove ${item.title}`, "delete-checklist", item)}</div></li>`).join("")}</ol>` : `<div class="checklist-empty">${icon("checklist")}<h3>A little less to remember.</h3><p>Add your own tasks, or import a plan with AI to include booking and preparation tasks in priority order.</p></div>`}<p class="field-hint">Drag to reorder, or use the up and down buttons. Dates are optional and may be before your trip.</p></section>`;
}
export function mountChecklist(root, { add, move, onError }) {
  const list = root.querySelector(".checklist-items"), form = root.querySelector(".checklist-quick-add");
  if (form) form.addEventListener("submit", async event => {
    event.preventDefault();
    const input = form.elements.title, button = form.querySelector("button");
    if (!input.value.trim() || button.disabled) return;
    button.disabled = true;
    try {
      await add(input.value.trim());
      if (form.isConnected) { input.value=""; button.disabled=false; input.focus(); }
      else root.querySelector("#checklist-title")?.focus();
    } catch (error) { onError(error); button.disabled = false; }
  });
  if (!list) return;
  let dragged = null, pointer = null, saving = false, originalOrder=[];
  const preview=(row,y)=>{
    const target=[...list.children].filter(node=>node!==row).find(node=>y<node.getBoundingClientRect().top+node.getBoundingClientRect().height/2)||null;
    if(row.nextElementSibling===target||(!target&&!row.nextElementSibling))return;
    const positions=new Map([...list.children].map(node=>[node,node.getBoundingClientRect().top]));
    list.insertBefore(row,target);
    if(!matchMedia('(prefers-reduced-motion:reduce)').matches)for(const node of list.children){if(node===row)continue;const delta=positions.get(node)-node.getBoundingClientRect().top;if(delta)node.animate([{transform:`translateY(${delta}px)`},{transform:'none'}],{duration:180,easing:'ease-out'});}
  };
  const save=async row=>{if(saving)return;saving=true;const before=row.nextElementSibling?.dataset.checklistId||null;row.classList.remove('is-dragging');try{await move(row.dataset.checklistId,before);}catch(error){if(list.isConnected)list.append(...originalOrder.filter(node=>node.isConnected));onError(error);}finally{saving=false;}};
  list.addEventListener('dragstart',event=>{const row=event.target.closest('[data-checklist-id]');if(!row||saving||pointer){event.preventDefault();return;}dragged=row;originalOrder=[...list.children];event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',row.dataset.checklistId);row.classList.add('is-dragging');});
  list.addEventListener('dragover',event=>{if(!dragged)return;event.preventDefault();preview(dragged,event.clientY);});
  list.addEventListener('drop',event=>{if(!dragged)return;event.preventDefault();const row=dragged;dragged=null;void save(row);});
  list.addEventListener('dragend',()=>{dragged?.classList.remove('is-dragging');dragged=null;});
  list.addEventListener('pointerdown',event=>{const grip=event.target.closest('.checklist-grip'),row=grip?.closest('[data-checklist-id]');if(!row||saving||event.button!==0)return;event.preventDefault();originalOrder=[...list.children];pointer={row,start:event.clientY,moved:false,id:event.pointerId};grip.setPointerCapture(event.pointerId);});
  list.addEventListener('pointermove',event=>{if(!pointer||pointer.id!==event.pointerId)return;if(Math.abs(event.clientY-pointer.start)>5)pointer.moved=true;if(!pointer.moved)return;event.preventDefault();pointer.row.classList.add('is-dragging');preview(pointer.row,event.clientY);if(event.clientY<80)window.scrollBy(0,-12);else if(event.clientY>innerHeight-80)window.scrollBy(0,12);});
  const release=event=>{if(!pointer||pointer.id!==event.pointerId)return;const current=pointer;pointer=null;if(current.moved)void save(current.row);else current.row.classList.remove('is-dragging');};
  list.addEventListener('pointerup',release);list.addEventListener('pointercancel',()=>{if(!pointer)return;pointer.row.classList.remove('is-dragging');pointer=null;if(list.isConnected)list.append(...originalOrder.filter(node=>node.isConnected));});
}
