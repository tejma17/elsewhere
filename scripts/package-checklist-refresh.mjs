// Apply the reviewed checklist changes to an exact published beta. This keeps
// unrelated concurrent presentation and notification work byte-for-byte intact
// before the guarded edits. A changed baseline fails closed and needs review.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {transform} from 'esbuild';
export function patchChecklistPrivacy(source){
 const edits=[];
 const replace=(before,after)=>{if(source.split(before).length!==2)throw Error('Checklist release baseline needs review: '+before.slice(0,90));source=source.replace(before,after);edits.push(before.slice(0,100));};
 replace('  return { title: r, notes: i, priority: n, due_date: o, due_time: l, timezone: s, remind_before_minutes: d, completed: e.completed ?? false };','  if(e.private != null && typeof e.private !== "boolean")throw new Error("Choose who can see this checklist item.");\n  return { title: r, notes: i, priority: n, due_date: o, due_time: l, timezone: s, remind_before_minutes: d, completed: e.completed ?? false, private:e.private ?? false };');
 replace('<div class="checklist-meta">${o.priority','<div class="checklist-meta">${o.private ? `<span class="checklist-private">${N("lock")} Only me</span>` : ""}${o.priority');
 replace('new Set(["title", "notes", "priority", "due_date", "due_time", "timezone", "remind_before_minutes", "completed"])','new Set(["title", "notes", "priority", "due_date", "due_time", "timezone", "remind_before_minutes", "completed", "private"])');
 replace('One list for the whole trip.','A little less to remember.');
 replace('description: "A shared task for this trip. Dates and reminders are optional.",','description: "Keep a task for everyone, or just for you.",');
 replace('${De("Task", "title", L?.title || "", "text", \'required maxlength="200" autofocus\')}', '${De("Task", "title", L?.title || "", "text", \'required maxlength="200" autofocus\')}${Ge("Who can see this?","checklist_visibility",[["shared","Everyone on this trip"],["private","Only me"]],L?.private?"private":"shared")}${L && L.created_by !== e.store.user.id ? \'<p class="field-hint">Only the person who added a task can change its visibility.</p>\' : ""}');
 replace('Enable reminders in Checklist on each device. Everyone can edit this shared task.','Enable reminders in Checklist on each device. Private tasks and their reminders are only visible to you.');
 replace('      j.elements.reminder.addEventListener("change", R), R();','      j.elements.checklist_visibility.disabled=Boolean(P && P.created_by !== e.store.user.id);\n      j.elements.reminder.addEventListener("change", R), R();');
 replace('Y = Yr({ title: pe(j, "title"), notes: pe(j, "notes"), priority:','Y = Yr({ title: pe(j, "title"), notes: pe(j, "notes"), private:pe(j,"checklist_visibility")==="private", priority:');
 replace('p("What needs doing?", d(["title", "notes", "priority"]))','p("What needs doing?", d(["title", "checklist_visibility", "notes", "priority"]))');
 replace('a.checklist = ja(a.checklist), a.documents','a.checklist = ja(a.checklist).filter(item=>!item.private||item.created_by===this.user.id), a.documents');
 replace('async saveChecklist(e, t, a) {\n      (a?.deleted || Object.hasOwn(t, "deleted") && t.deleted !== !!a?.deleted) && tt(this.data(e), this.user);\n      let r = this.data(e), i = Yr(t, r.trip.timezone);','async saveChecklist(e, t, a) {\n      (a?.deleted || Object.hasOwn(t, "deleted") && t.deleted !== !!a?.deleted) && !(a?.private&&a.created_by===this.user.id) && tt(this.data(e), this.user);\n      let r = this.data(e), i = Yr({...a,...t}, r.trip.timezone);');
 replace('let o = r.checklist.find((s) => s.id === a.id);\n        this.check(o, a.version);','let o = r.checklist.find((s) => s.id === a.id);\n        if(!o || o.private&&o.created_by!==this.user.id || i.private!==Boolean(o.private)&&o.created_by!==this.user.id)throw new Error("This checklist item is no longer available.");\n        this.check(o, a.version);');
 replace('["due_date", "due_time", "timezone", "remind_before_minutes", "completed"].some((s) => i[s] !== o[s])','["due_date", "due_time", "timezone", "remind_before_minutes", "completed", "private"].some((s) => i[s] !== o[s])');
 replace('if (ja(r.checklist).length >= 500)','if (ja(r.checklist).filter(item=>!item.private||item.created_by===this.user.id).length >= 500)');
 replace('let a = this.data(e), r = ja(a.checklist);','let a = this.data(e), r = ja(a.checklist).filter(item=>!item.private||item.created_by===this.user.id);');
 replace('let r = Yr(t, t.timezone || "UTC");','let r = Yr({...a,...t}, t.timezone || a?.timezone || "UTC");');
 replace('for (let n of r.checklist || []) n.deleted || Object.assign(n,','for (let n of r.checklist || []) n.deleted || n.private&&n.created_by!==this.user.id || Object.assign(n,');
 replace('if (vs.has(r.dataset.action)) {','if (vs.has(r.dataset.action) && !(r.dataset.action === "delete-checklist" && __ewOwnPrivateTask(t,a,r.dataset.id))) {');
 replace('if (Q && vs.has(n) && tt(Q, G.user),','if (Q && vs.has(n) && !(n === "delete-checklist" && __ewOwnPrivateTask(Q,G.user,o)) && tt(Q, G.user),');
 source+='\nfunction __ewOwnPrivateTask(snapshot,user,id){return Boolean(snapshot?.checklist?.some(item=>item.id===id&&item.private&&item.created_by===user?.id));}\n';
 return {source,edits};
}
export async function packageChecklistRefresh({baseline,output,styles}){
 const {payload:live}=await import(pathToFileURL(baseline));
 const original=(await transform(live.js,{loader:'js',minify:false})).code;
 const {source,edits}=patchChecklistPrivacy(original);
 const js=(await transform(source,{loader:'js',minify:true,target:'es2022',legalComments:'none'})).code;
 const css=live.css+'\n'+(await transform(await readFile(styles,'utf8')+'\nhtml[data-journey-beta][data-pocket-beta] #modal .field:has([name=checklist_visibility]){grid-column:1/-1}',{loader:'css',minify:true,target:'es2022'})).code;
 const payload={...live,js,css};
 await mkdir(output,{recursive:true});
 await writeFile(output+'/release.mjs','// Published beta plus private checklist and sea-mist presentation.\nexport const payload='+JSON.stringify(payload)+';\n');
 const digest=value=>"'sha256-"+createHash('sha256').update(value).digest('base64')+"'";
 const proof={baselineHash:digest(live.js),scriptHash:digest(js),javascriptBytes:Buffer.byteLength(js),cssBytes:Buffer.byteLength(css),htmlPreserved:payload.html===live.html,originalCssPreserved:css.startsWith(live.css),guardedEdits:edits};
 await writeFile(output+'/build-proof.json',JSON.stringify(proof,null,2));return proof;
}
if(process.argv[1]===fileURLToPath(import.meta.url)){const [baseline,output,styles]=process.argv.slice(2);console.log(JSON.stringify(await packageChecklistRefresh({baseline,output,styles})));}
