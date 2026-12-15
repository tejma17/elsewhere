import {escapeHtml as e} from '../public/js/domain.js';
import {tripMemberLink} from '../public/js/trip-links.js';
import {icon} from './icons.js';
import {friendlyMessage} from '../public/js/errors.js';

// A member link identifies the trip, but contains no invitation code or public
// reader token. Opening this dialog never enables sharing or changes access.
export async function openMemberTripSharing({store,snapshot,dialogs}) {
 if(store.local||store.demo)throw new Error('Save this trip to your account before sharing its trip link.');
 const link=tripMemberLink(snapshot.trip);
 await dialogs.present({
  title:'Trip link',description:e(snapshot.trip.name),
  body:`<div class="itinerary-share-dialog"><p class="share-access-description">Already joined? This opens your trip. New travellers need to sign in and enter the trip’s joining code.</p><label class="share-link-label" for="member-trip-url">Member trip link</label><input class="share-url-input" id="member-trip-url" type="url" readonly value="${e(link.link)}" aria-label="Member trip link" spellcheck="false"><div class="share-primary-actions"><button type="button" class="btn" id="copy-member-trip-link">${icon('link')} Copy trip link</button><button type="button" class="btn secondary" id="share-member-trip-link">${icon('share')} Share trip link</button></div><p class="share-private-note">${icon('shield')} This link does not grant access. Share a read-only plan with Share itinerary.</p><p class="share-status" id="member-trip-status" role="status" hidden></p></div>`,
  onMount:form=>{
   form.closest('dialog').classList.add('trip-member-share-modal');
   const input=form.querySelector('#member-trip-url'),status=form.querySelector('#member-trip-status');
   const message=text=>{if(!status.isConnected)return;status.textContent=text;status.hidden=!text;};
   input.addEventListener('click',()=>input.select());
   const copy=async()=>{try{await navigator.clipboard.writeText(link.link);message('Trip link copied.');}catch{if(input.isConnected){input.focus();input.select();message('Select Copy to copy this trip link.');}}};
   const bind=(selector,fn)=>form.querySelector(selector).addEventListener('click',async event=>{
    const button=event.currentTarget;if(button.disabled)return;button.disabled=true;
    try{await fn();}catch(error){if(error.name!=='AbortError')message(friendlyMessage(error));}
    finally{if(button.isConnected)button.disabled=false;}
   });
   bind('#copy-member-trip-link',copy);
   bind('#share-member-trip-link',()=>navigator.share?navigator.share({title:link.title,text:link.message,url:link.link}):copy());
  },
 });
}
