import { applyDialogTripTheme } from "./dialog-theme.js";
import { escapeHtml as e } from "./domain.js";
import { icon } from "./icons.js";
import { friendlyMessage } from "./errors.js";

// No file metadata is fetched until the authenticated viewer is a participant.
export function createSharedBookings({store,getSnapshot,getShareId,dialog,signIn,requestJoin,refresh}) {
  const modal=document.getElementById("modal");
  let dialogsPromise;
  const dialogs=()=>dialogsPromise||=(import("./dialogs.js").then(({createDialogs})=>createDialogs({store,snapshot:getSnapshot})));
  modal.addEventListener("click",event=>{if(event.target.closest('[data-action="close-modal"]'))modal.close();});
  const current=(owner,form)=>store.user?.id===owner&&getSnapshot()?.access==="member"&&modal.open&&form.isConnected;

  function gate(kind,id) {
    const snapshot=getSnapshot();if(!snapshot)return;
    const signedIn=Boolean(store.user),pending=signedIn&&snapshot.access==="pending",declined=signedIn&&snapshot.access==="rejected";
    const title=!signedIn?"Sign in to view bookings":pending?"Waiting for approval":declined?"Booking access unavailable":"Join to view bookings";
    const description=!signedIn?"Bookings are only available to signed-in, approved trip participants. Sign in with Google to request access."
      :pending?"Your join request is waiting for approval. Tickets and bookings will be available after a trip participant approves you."
      :declined?"Your join request was declined. Ask a trip participant about access to bookings."
      :"Request to join this trip. Tickets and bookings stay locked until a trip participant approves your request.";
    dialog.innerHTML=`<button type="button" class="reader-dialog-close" aria-label="Close">×</button><h2 id="join-title">${title}</h2><p>${description}</p><p role="status"></p>${declined?"":`<button type="button" class="btn" id="booking-access">${!signedIn?"Sign in with Google":pending?"Check approval":"Request to join"}</button>`}`;
    dialog.querySelector(".reader-dialog-close").onclick=()=>dialog.close();
    dialog.querySelector("#booking-access")?.addEventListener("click",async event=>{
      const button=event.currentTarget;button.disabled=true;
      try {
        if(!store.user)await signIn();
        else if(getSnapshot()?.access==="pending") {
          await refresh();
          if(getSnapshot()?.access==="member"){dialog.close();await open(kind,id);}
          else dialog.querySelector('[role="status"]').textContent="Your request is still waiting for approval.";
        } else await requestJoin();
      } catch(error){dialog.querySelector('[role="status"]').textContent=friendlyMessage(error);}
      finally {if(button.isConnected)button.disabled=false;}
    });
    if(!dialog.open){applyDialogTripTheme(dialog); dialog.showModal();}
  }

  async function open(kind,id) {
    if(!store.user||getSnapshot()?.access!=="member"){gate(kind,id);return;}
    const owner=store.user.id;
    let view;
    try {view=await dialogs();}
    catch(error){
      dialogsPromise=null;
      dialog.innerHTML=`<button type="button" class="reader-dialog-close" aria-label="Close">×</button><h2 id="join-title">Bookings couldn’t load</h2><p role="alert">${e(friendlyMessage(error))}</p>`;
      dialog.querySelector("button").onclick=()=>dialog.close();
      if(!dialog.open){applyDialogTripTheme(dialog); dialog.showModal();}
      return;
    }
    if(store.user?.id!==owner||getSnapshot()?.access!=="member")return;
    const form=view.present({title:"Booking attachments",body:'<div class="document-opening" role="status"><span class="document-opening-spinner" aria-hidden="true"></span><p>Loading bookings…</p></div>'});
    const content=form.querySelector(".dialog-content");
    try {
      const files=await store.rpc("shared_booking_documents",{p_token:getShareId(),p_kind:kind,p_id:id});
      if(!current(owner,form))return;
      if(files.length===1){await view.openDocument(files[0],{readOnly:true});return;}
      content.innerHTML=files.length?`<p>Shared with this trip</p><div class="reader-booking-files">${files.map((file,index)=>`<button type="button" class="btn secondary" data-booking-file="${index}">${icon("file")}<span>${e(file.filename)}</span>${icon("arrow")}</button>`).join("")}</div>`:'<p>This booking is no longer available. Refresh the itinerary and try again.</p>';
      for(const button of content.querySelectorAll("[data-booking-file]"))button.onclick=()=>{
        if(current(owner,form))void view.openDocument(files[Number(button.dataset.bookingFile)],{readOnly:true});
      };
    } catch(error) {
      if(current(owner,form))content.innerHTML=`<p role="alert">${e(friendlyMessage(error))}</p><button type="button" class="btn secondary" id="retry-bookings">Try again</button>`;
      content.querySelector("#retry-bookings")?.addEventListener("click",()=>void open(kind,id));
    }
  }
  return {open,close(){modal.close();dialog.close();}};
}
