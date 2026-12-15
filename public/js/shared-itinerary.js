import { applyDialogTripTheme } from "./dialog-theme.js";
import { config } from "../config.js";
import { RemoteStore } from "./store.js";
import { escapeHtml as e } from "./domain.js";
import { friendlyMessage } from "./errors.js";
import { readerPage, itineraryOnly, readerBookingTargets } from "./itinerary-reader.js";
import { createSharedBookings } from "./shared-bookings.js";
import { exportItineraryPdf } from "./itinerary-pdf.js";
import { TripMap } from "./maps.js";
import { mapPlaces, mapDayRoutes } from "./map-routes.js";
import { sharedItineraryIdentifier, sharedItineraryPath, safeReadOnlyPath } from "./itinerary-links.js";

const root=document.getElementById("reader-app"), dialog=document.getElementById("join-dialog"), map=new TripMap();
const fragment=location.hash.slice(1), printMode=fragment.startsWith("print-"), storageKey="elsewhere-itinerary-guest";
const initialIdentifier=sharedItineraryIdentifier(location);
let shareId=initialIdentifier;
let store, snapshot, bookings, selectedDay="all", timer, busy=false, requested=false, lastContent="", guest, printReadOnlyPath="";
async function poll(){await refresh();if(snapshot)timer=setTimeout(poll,snapshot.access==="pending"?15000:60000);}
const local={get(key){try{return localStorage.getItem(key);}catch{return null;}},set(key,value){try{localStorage.setItem(key,value);return true;}catch{return false;}}};
try{guest=JSON.parse(local.get(storageKey));}catch{}
function guestIdentity(name) {
  const token=/^[a-f0-9]{64}$/.test(guest?.token||"")?guest.token:Array.from(crypto.getRandomValues(new Uint8Array(32)),byte=>byte.toString(16).padStart(2,"0")).join("");
  guest={token,name};
  if(!local.set(storageKey,JSON.stringify(guest)))throw new Error("Allow browser storage to remember your guest name and request, or sign in with Google instead.");
  return guest;
}
function failure(error) {
  bookings?.close();
  map.destroy();snapshot=null;clearTimeout(timer);
  root.innerHTML=`<main id="main" class="reader-loading"><img src="/assets/waypoint.svg" alt="" width="42" height="42"><h1>Itinerary unavailable</h1><p>${e(friendlyMessage(error))}</p><p>Ask someone in the trip for a current sharing link.</p><a href="/">elsewhere</a></main>`;
}
async function mountMap() {
  const host=document.getElementById("reader-map");if(!host)return;
  try {
    await map.mount(host,{tripId:snapshot.trip.id,places:mapPlaces(snapshot,selectedDay),routes:mapDayRoutes(snapshot,selectedDay),onSelect:id=>{
      document.querySelectorAll(".reader-stop.selected").forEach(row=>row.classList.remove("selected"));
      const row=[...document.querySelectorAll(".reader-stop")].find(row=>row.dataset.place===id);
      if(row){row.closest("details").open=true;row.classList.add("selected");row.scrollIntoView({behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth",block:"center"});}
    },onTileError:()=>{const status=document.getElementById("reader-map-status");if(status){status.hidden=false;status.textContent="The street map couldn’t load. Saved pins and day routes are still shown.";}}});
  }catch{const status=document.getElementById("reader-map-status");if(status){status.hidden=false;status.textContent="Map unavailable. Your day-by-day itinerary is still here.";}}
}
function updateAccess() {
  const button=document.getElementById("request-join"), status=document.getElementById("join-status");if(!button||!snapshot)return;
  button.disabled=busy||snapshot.access==="pending";
  if(snapshot.access==="member") {button.textContent="Open trip";status.textContent="You’re a participant. Open the full trip workspace to contribute.";}
  else if(snapshot.access==="pending") {button.textContent="Requested";status.textContent=store?.user?"Your request is waiting for approval. The full trip opens after you’re approved.":`${snapshot.guest_name||guest?.name||"Your"}${snapshot.guest_name||guest?.name?"’s":""} guest request is waiting for approval. Guest access is itinerary-only.`;}
  else if(!store?.user&&snapshot.access==="approved") {button.textContent="Sign in to contribute";status.textContent=`Joined as ${snapshot.guest_name||guest?.name||"a guest"} · Read-only itinerary. Sign in and request participant approval to add expenses, upload files or edit plans.`;}
  else if(snapshot.access==="rejected") {button.textContent="Request declined";button.disabled=true;status.textContent="Contact someone in the trip about your request. You can still view this shared itinerary.";}
  else {button.textContent="Request to join";status.textContent="View the itinerary without an account. Joining and contributing need approval.";}
}
async function render() {
  const content=JSON.stringify({plan:itineraryOnly(snapshot),booking_targets:readerBookingTargets(snapshot)});
  if(content!==lastContent) {
    const closed=new Set([...root.querySelectorAll(".reader-day:not([open])")].map(day=>day.dataset.date));
    map.detach();root.innerHTML=readerPage(snapshot,{print:printMode,readOnlyPath:printReadOnlyPath});lastContent=content;
    document.body.classList.toggle("reader-no-map",!root.querySelector("#reader-map"));
    const cover=root.querySelector(".reader-cover>img");
    if(cover){const ready=()=>cover.classList.add("is-loaded");if(cover.complete&&cover.naturalWidth)ready();else cover.addEventListener("load",ready,{once:true});}
    for(const link of root.querySelectorAll("[data-reader-day]"))link.onclick=event=>{
      if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
      const day=document.getElementById(link.dataset.readerDay);if(!day)return;
      event.preventDefault();
      day.open=true;
      if(location.hash!==link.hash)history.pushState(history.state,"",link.hash);
      day.scrollIntoView({behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth",block:"start"});
    };
    if(!printMode)for(const day of root.querySelectorAll(".reader-day"))if(closed.has(day.dataset.date))day.open=false;
    const filter=document.getElementById("reader-map-day");if(filter){if([...filter.options].some(option=>option.value===selectedDay))filter.value=selectedDay;else selectedDay="all";filter.onchange=()=>{selectedDay=filter.value;void mountMap();};}
    root.querySelector("#export-pdf")?.addEventListener("click",async()=>{try{await exportItineraryPdf(snapshot,{share:{slug:shareId,token:shareId}});}catch(error){document.getElementById("join-status").textContent=friendlyMessage(error);}});
    for(const button of root.querySelectorAll("[data-reader-booking-kind]"))button.onclick=()=>void bookings.open(button.dataset.readerBookingKind,button.dataset.readerBookingId);
    document.title=`${snapshot.trip.name} · Itinerary · elsewhere`;
    await mountMap();
  }
  if(!printMode){updateAccess();root.querySelector("#request-join").onclick=()=>{if(snapshot.access==="member")location.assign(`/trips/${snapshot.trip.id}`);else if(!store.user&&snapshot.access==="approved")void signIn();else openJoin();};}
}
async function refresh() {
  if(busy||document.hidden||!navigator.onLine)return;
  try {
    const next=await store.rpc("shared_itinerary",{p_token:shareId,p_guest_token:guest?.token||null});
    if(next.share_slug){shareId=next.share_slug;const canonical=sharedItineraryPath(next);if(location.pathname!==canonical)history.replaceState({},"",canonical);}
    if(snapshot?.access==="member"&&next.access!=="member")bookings?.close();
    if(requested&&store.user&&next.access==="member"){location.replace(`/trips/${next.trip.id}`);return;}
    snapshot=next;await render();
  }catch(error){failure(error);}
}
async function requestJoin(name=null) {
  busy=true;updateAccess();
  try {
    if(!store.user)guestIdentity(name);
    const result=await store.rpc("request_shared_join",{p_token:shareId,p_guest_token:guest?.token||null,p_name:name});
    if(result.error)throw new Error(result.error);
    requested=true;clearTimeout(timer);timer=setTimeout(poll,1500);
    snapshot.access=result.status; snapshot.guest_name=store.user?null:guest.name;
    dialog.close();
    if(result.status==="member"){location.assign(`/trips/${result.trip_id}`);return;}
  } finally {busy=false;updateAccess();}
}
async function signIn() {
  try {
    sessionStorage.setItem("elsewhere-return",snapshot.share_slug?sharedItineraryPath(snapshot):`/itinerary#${shareId}`);
    sessionStorage.setItem("elsewhere-share-join",shareId);
    await store.signIn();
  }catch(error){const status=dialog.open?dialog.querySelector("[role=status]"):document.getElementById("join-status");if(status)status.textContent=friendlyMessage(error);}
}
function openJoin() {
  const signedIn=Boolean(store.user);
  dialog.innerHTML=`<button type="button" class="reader-dialog-close" aria-label="Close">×</button><h2 id="join-title">Join ${e(snapshot.trip.name)}</h2><p>${signedIn?"Send a request to the trip’s participants. After approval, you can edit the plan, share expenses and use documents.":"Join as a named guest to follow the itinerary. No account needed. Guests cannot see documents, expenses or the rest of the workspace."}</p><form id="guest-join-form">${signedIn?"":`<label class="field" for="guest-name">Your name<input id="guest-name" name="name" value="${e(guest?.name||"")}" autocomplete="name" required maxlength="100" placeholder="What should the group call you?"></label>`}<p role="status" id="join-error"></p><button type="submit" class="btn">${signedIn?"Send join request":"Request as guest"}</button></form>${signedIn?"":'<p class="reader-or">Want to edit plans, add expenses or upload files?</p><button type="button" class="btn secondary" id="join-with-google">Sign in with Google</button><p class="reader-or">Your guest name and request are remembered on this browser.</p>'}`;
  dialog.querySelector(".reader-dialog-close").onclick=()=>dialog.close();
  dialog.querySelector("#join-with-google")?.addEventListener("click",()=>void signIn());
  dialog.querySelector("form").onsubmit=async event=>{event.preventDefault();const submit=event.submitter;submit.disabled=true;try{await requestJoin(signedIn?null:dialog.querySelector("input").value.trim());}catch(error){dialog.querySelector("#join-error").textContent=friendlyMessage(error);}finally{submit.disabled=false;}};
  applyDialogTripTheme(dialog); dialog.showModal();
}
async function printReady() {
  document.body.classList.add("print-itinerary");
  document.documentElement.dataset.theme="light";
  const nonce=fragment.slice(6), opener=window.opener;
  if(!opener)throw new Error("Open Export PDF from your trip or shared itinerary to prepare a PDF.");
  const receive=async event=>{
    if(event.origin!==location.origin||event.source!==opener||event.data?.type!=="elsewhere-print-itinerary"||event.data.nonce!==nonce)return;
    window.removeEventListener("message",receive);window.opener=null;
    try {
      printReadOnlyPath=safeReadOnlyPath(event.data.readOnlyPath,location.origin);
      snapshot=itineraryOnly(event.data.snapshot);await render();
      await document.fonts.ready;
      await Promise.race([Promise.all([...document.images].map(image=>image.decode?.().catch(()=>{}))),new Promise(resolve=>setTimeout(resolve,3500))]);
      await new Promise(resolve=>setTimeout(resolve,300));
      window.print();
    }catch(error){failure(error);}
  };
  window.addEventListener("message",receive);
  opener.postMessage({type:"elsewhere-print-ready",nonce},location.origin);
}
async function start() {
  if(printMode){await printReady();return;}
  if(!shareId)throw new Error("Open a read-only itinerary link shared by someone in the trip.");
  if(!config.supabaseUrl||!config.supabasePublishableKey)throw new Error("Itinerary sharing is temporarily unavailable. Please try again later.");
  store=await new RemoteStore().init();
  bookings=createSharedBookings({store,getSnapshot:()=>snapshot,getShareId:()=>shareId,dialog,signIn,requestJoin,refresh});
  store.onAuthChange=()=>{bookings.close();void refresh();};
  await refresh();
  if(!snapshot)return;
  const returning=sessionStorage.getItem("elsewhere-share-join");
  if((returning===shareId||returning===initialIdentifier)&&store.user){sessionStorage.removeItem("elsewhere-share-join");try{await requestJoin();}catch(error){document.getElementById("join-status").textContent=friendlyMessage(error);}}
  clearTimeout(timer);
  timer=setTimeout(poll,snapshot.access==="pending"?15000:60000);
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)void refresh();});
  window.addEventListener("online",()=>void refresh());
}
window.addEventListener("pagehide",()=>{clearTimeout(timer);bookings?.close();map.destroy();});
window.addEventListener("pageshow",event=>{if(event.persisted&&!printMode){lastContent="";clearTimeout(timer);void poll();}});
start().catch(failure);
