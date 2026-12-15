import { isTripAdmin } from "./trip-permissions.js";
import { escapeHtml as e } from "./domain.js";
import { icon } from "./icons.js";
import { friendlyMessage } from "./errors.js";
import { sharedItineraryPath } from "./itinerary-links.js";
import { tripInvitation } from "./trip-share.js";

export async function openItinerarySharing({store,snapshot,dialogs,toast,exportPdf,allowInvitations=true,allowPreview=true}) {
  if(store.demo)throw new Error("Read-only sharing is available on the connected website.");
  const admin=isTripAdmin(snapshot,store.user);
  let state=await store.rpc("itinerary_share",{p_trip:snapshot.trip.id});
  if(admin&&!state.token&&!snapshot.trip.archived)state=await store.rpc("itinerary_share",{p_trip:snapshot.trip.id,p_enabled:true});
  let mode="read";
  await dialogs.present({title:allowInvitations?"Share trip":"Share itinerary",description:e(snapshot.trip.name),actions:exportPdf?`<button type="button" class="btn secondary" id="share-export-pdf">${icon("file")} Export PDF</button>`:"",body:`<div class="itinerary-share-dialog">${allowInvitations?`<div class="share-access-tabs" role="tablist" aria-label="Sharing access"><button type="button" role="tab" id="share-read-tab" aria-controls="share-access-panel" aria-selected="true" data-share-mode="read">${icon("map")}<span>Read-only link<small>Approval required to join</small></span></button><button type="button" role="tab" id="share-code-tab" aria-controls="share-access-panel" aria-selected="false" tabindex="-1" data-share-mode="code">${icon("people")}<span>Invite with code<small>Join without approval</small></span></button></div>`:""}<section id="share-access-panel" role="${allowInvitations?"tabpanel":"region"}" ${allowInvitations?'aria-labelledby="share-read-tab"':'aria-label="Read-only itinerary link"'}><div id="itinerary-share-controls"></div></section><p id="itinerary-share-status" class="share-status" role="status" hidden></p></div>`,onMount:form=>{
    form.closest("dialog").classList.add("trip-share-modal");
    const host=form.querySelector("#itinerary-share-controls"),status=form.querySelector("#itinerary-share-status");
    const enabled=()=>mode==="read"?state.enabled&&!snapshot.trip.archived:snapshot.invite.enabled&&!snapshot.trip.archived;
    const link=()=>mode==="read"?new URL(sharedItineraryPath(state),location.origin).href:tripInvitation(snapshot.trip,snapshot.invite.code).link;
    const message=(text,error=false)=>{status.hidden=!text;status.textContent=text;status.classList.toggle("share-error",error);};
    const change=async(enabled,rotate=false)=>{state=await store.rpc("itinerary_share",{p_trip:snapshot.trip.id,p_enabled:enabled,p_rotate:rotate});draw();};
    const act=fn=>async event=>{const button=event.currentTarget;button.disabled=true;try{message("");await fn();}catch(error){message(friendlyMessage(error),true);}finally{if(button.isConnected)button.disabled=false;}};
    form.querySelector("#share-export-pdf")?.addEventListener("click",act(exportPdf));
    const tabs=[...form.querySelectorAll("[data-share-mode]")];
    function selectMode(tab){mode=tab.dataset.shareMode;for(const item of tabs){item.setAttribute("aria-selected",String(item===tab));item.tabIndex=item===tab?0:-1;}form.querySelector("#share-access-panel").setAttribute("aria-labelledby",tab.id);message("");draw();}
    for(const tab of tabs){tab.onclick=()=>selectMode(tab);tab.onkeydown=event=>{if(["ArrowLeft","ArrowRight","Home","End"].includes(event.key)){event.preventDefault();const next=event.key==="Home"?tabs[0]:event.key==="End"?tabs.at(-1):tabs.find(item=>item!==tab);selectMode(next);next.focus();}};}
    function draw(){
      const read=mode==="read",active=enabled();
      const input=active?`<input class="share-url-input" id="share-trip-url" type="url" readonly value="${e(link())}" aria-label="${read?"Read-only itinerary link":"Contributor invitation link"}" spellcheck="false">`:"";
      host.innerHTML=`<p class="share-access-description">${read?"View only the itinerary and map, without signing in. This link does not open the rest of the trip.":"Anyone with this code can join as a contributor after Google sign-in. No approval needed."}</p>${!read?`<div class="share-trip-code" aria-label="Trip code">${e(snapshot.invite.code)}</div>`:""}${active?`<label class="share-link-label" for="share-trip-url">${read?"Read-only link":"Contributor invitation"}</label>${allowPreview?`<div class="share-url-row">${input}${read?`<a href="${e(link())}" target="_blank" rel="noopener" aria-label="Preview read-only itinerary">Preview ${icon("arrow")}</a>`:""}</div>`:input}<div class="share-primary-actions"><button type="button" class="btn" id="copy-itinerary-link">${icon("copy")} Copy link</button><button type="button" class="btn secondary" id="share-itinerary-link">${icon("share")} Share</button></div>`:`<div class="share-disabled"><p>${snapshot.trip.archived?"Restore this trip to share it.":read?"The read-only link is disabled. Ask a trip admin to enable it.":"Contributor invitations are disabled. Enable them in People & settings."}</p>${read&&admin&&!snapshot.trip.archived?`<button type="button" class="btn" id="enable-itinerary-link">${icon("share")} Enable read-only link</button>`:""}</div>`}${read?`<p class="share-private-note">${icon("lock")} Documents, expenses and participant details stay private.</p>${active&&admin?`<details class="share-link-settings"><summary>Link settings</summary><div><button type="button" id="disable-itinerary-link">Disable link</button><button type="button" id="rotate-itinerary-link">Replace link</button></div></details>`:""}`:""}`;
      host.querySelector("input")?.addEventListener("click",event=>event.target.select());
      host.querySelector("#enable-itinerary-link")?.addEventListener("click",act(()=>change(true)));
      host.querySelector("#disable-itinerary-link")?.addEventListener("click",act(async()=>{await change(false);message("Read-only sharing disabled.");}));
      host.querySelector("#copy-itinerary-link")?.addEventListener("click",act(async()=>{
        try{await navigator.clipboard.writeText(link());message("Link copied. Ready to share.");}
        catch{host.querySelector("input").select();message("Select Copy from your browser to copy this link.");}
      }));
      host.querySelector("#share-itinerary-link")?.addEventListener("click",act(async()=>{
        const text=mode==="read"?`View ${snapshot.trip.name} on elsewhere`:`Join ${snapshot.trip.name} on elsewhere`;
        if(navigator.share){try{await navigator.share({title:snapshot.trip.name,text,url:link()});message("Link ready in your share app.");}catch(error){if(error.name!=="AbortError")throw error;}}
        else window.open(`https://wa.me/?text=${encodeURIComponent(`${text}\n${link()}`)}`,"_blank","noopener,noreferrer");
      }));
      host.querySelector("#rotate-itinerary-link")?.addEventListener("click",()=>dialogs.confirm("Replace the itinerary link?","The previous read-only link will stop working. Existing participants and join requests stay as they are.",async()=>{await change(true,true);toast("New itinerary link ready.");await openItinerarySharing({store,snapshot,dialogs,toast,exportPdf,allowInvitations,allowPreview});},"Replace link"));
    }
    draw();
  }});
}
export function guestPeople(snapshot) {
  const guests=snapshot.guests||[],approved=guests.filter(guest=>guest.status==="approved"),pending=guests.filter(guest=>guest.status==="pending");
  if(!guests.length)return "";
  return `<hr><h3>Read-only guests</h3><p class="settings-help">Guests can view the itinerary and map only. They cannot access documents, expenses or any other trip sections.</p>${approved.map(guest=>`<div class="person"><span class="guest-avatar">${icon("people")}</span><div class="grow"><span class="person-name">${e(guest.display_name)}</span><div class="small muted">Itinerary only · no account</div></div>${icon("lock")}</div>`).join("")}${pending.length?`<h3>Guest requests</h3>${pending.map(guest=>`<div class="join-request row between"><span class="small">${e(guest.display_name)}<small class="guest-request-label">Read-only guest</small></span><div class="row"><button type="button" class="btn sm" data-action="review-guest" data-id="${e(guest.id)}" data-approve="true">Approve</button><button type="button" class="btn ghost sm" data-action="review-guest" data-id="${e(guest.id)}" data-approve="false">Decline</button></div></div>`).join("")}`:""}`;
}
