import { ownsPrivateChecklistItem } from "./checklist.js";
// UI hints mirror database roles. The database is always the authority.
export const ADMIN_ACTIONS = new Set(['delete-trip','archive-trip','archive-current','delete-entry','delete-place','delete-checklist','delete-transport','reset-trip','restore-expense','reverse-settlement','rotate-code','review-join','review-guest','remove-member','change-member-role','remove-trip-document']);
export function tripRole(snapshot,user) {
  return snapshot?.participants?.find(p=>p.user_id===user?.id && p.active)?.role || 'user';
}
export const isTripAdmin=(snapshot,user)=>tripRole(snapshot,user)==='admin';
export function requireTripAdmin(snapshot,user) {
  if(!isTripAdmin(snapshot,user))throw new Error('Only trip admins can do this. Ask an admin for help.');
}
export function tripPermissions(snapshot,user) {
  const role=tripRole(snapshot,user);
  return {role,can_add:true,can_edit:true,can_delete:role==='admin',can_manage_members:role==='admin',can_manage_invitations:role==='admin'};
}
export function applyTripRoleControls(root,snapshot,user) {
  for(const card of root.querySelectorAll('.trip-card[data-role="user"]'))card.querySelector('.trip-card-actions')?.remove();
  if(!snapshot || isTripAdmin(snapshot,user))return;
  for(const button of root.querySelectorAll('[data-action]'))if(ADMIN_ACTIONS.has(button.dataset.action) && !(button.dataset.action === "delete-checklist" && ownsPrivateChecklistItem(snapshot,user,button.dataset.id))){
    const reset=button.closest('.reset-section');if(reset)reset.remove();else button.remove();
  }
  for(const button of root.querySelectorAll('#remove-place,#remove-entry,#remove-transport,#remove-expense,#remove-checklist,#delete-checklist'))button.remove();
  for(const toggle of root.querySelectorAll('#invite-toggle'))toggle.disabled=true;
}
