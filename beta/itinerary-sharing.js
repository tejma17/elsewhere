import {openItinerarySharing} from '../public/js/itinerary-sharing.js';
import {friendlyMessage} from '../public/js/errors.js';
import {escapeHtml as e} from '../public/js/domain.js';
import {icon} from './icons.js';

// Keep link creation, permissions and rotation in the shared implementation.
// This adapter adds beta-only PDF choices without opening a second modal.
export async function openPocketItinerarySharing({store,snapshot,dialogs,toast,exportPdf}) {
 const sharedDialogs=Object.create(dialogs);
 sharedDialogs.present=options=>{
  let mounted=true;
  return dialogs.present({
   ...options,
   actions:'',
   body:`<div class="pocket-share-tabs" role="tablist" aria-label="Share itinerary"><button type="button" role="tab" id="pocket-share-link-tab" aria-controls="pocket-share-link-panel" aria-selected="true" tabindex="0" data-pocket-share-tab="link">${icon('link')}<span>Read-only link</span></button><button type="button" role="tab" id="pocket-share-pdf-tab" aria-controls="pocket-share-pdf-panel" aria-selected="false" tabindex="-1" data-pocket-share-tab="pdf">${icon('file')}<span>Export PDF</span></button></div><section id="pocket-share-link-panel" class="pocket-share-panel" role="tabpanel" aria-labelledby="pocket-share-link-tab" tabindex="0">${options.body}</section><section id="pocket-share-pdf-panel" class="pocket-share-panel" role="tabpanel" aria-labelledby="pocket-share-pdf-tab" tabindex="0" hidden><p class="pocket-share-pdf-intro">Save a themed itinerary with your places, visit notes and a map. Planning notes stay out of the PDF.</p><fieldset class="pocket-share-pdf-choices"><legend>Include in the PDF</legend><label><input type="checkbox" id="pocket-pdf-stays" checked><span>Stays<small>Hotels and check-in details</small></span></label><label><input type="checkbox" id="pocket-pdf-transport" checked><span>Transport<small>Connections between your places</small></span></label></fieldset><p class="pocket-share-pdf-hint">Untick both to export just your places. Missing pins use labelled approximate areas where available.</p><button type="button" class="btn pocket-share-export" id="pocket-share-export">${icon('file')} Export PDF</button><p class="pocket-share-export-status" id="pocket-share-export-status" role="status" hidden></p></section>`,
   onClose:()=>{mounted=false;options.onClose?.();},
   onMount:form=>{
    options.onMount?.(form);
    form.closest('dialog')?.classList.add('trip-share-modal','pocket-share-modal');
    const tabs=[...form.querySelectorAll('[data-pocket-share-tab]')];
    const panels={link:form.querySelector('#pocket-share-link-panel'),pdf:form.querySelector('#pocket-share-pdf-panel')};
    const select=tab=>{
     for(const item of tabs){const active=item===tab;item.setAttribute('aria-selected',String(active));item.tabIndex=active?0:-1;panels[item.dataset.pocketShareTab].hidden=!active;}
    };
    for(const tab of tabs){
     tab.addEventListener('click',()=>select(tab));
     tab.addEventListener('keydown',event=>{
      if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
      event.preventDefault();
      const current=tabs.indexOf(tab),index=event.key==='Home'?0:event.key==='End'?tabs.length-1:(current+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
      select(tabs[index]);tabs[index].focus();
     });
    }
    const button=form.querySelector('#pocket-share-export'),status=form.querySelector('#pocket-share-export-status');
    const message=(text,error=false)=>{if(!mounted||!status.isConnected)return;status.hidden=!text;status.textContent=text;status.classList.toggle('share-error',error);};
    button.addEventListener('click',async()=>{
     if(button.disabled)return;
     const choices={includeStays:form.querySelector('#pocket-pdf-stays').checked,includeTransport:form.querySelector('#pocket-pdf-transport').checked};
     button.disabled=true;button.setAttribute('aria-busy','true');message('Preparing your PDF…');
     try{await exportPdf(choices);message('Your PDF is ready.');}
     catch(error){if(error?.name==='AbortError')message('');else message(friendlyMessage(error),true);}
     finally{if(mounted&&button.isConnected){button.disabled=false;button.removeAttribute('aria-busy');}}
    });
   },
  });
 };
 if(store.local||store.demo||globalThis.navigator?.onLine===false){
  const description=store.local||store.demo?'Save this trip to your account on the connected website to create a read-only link.':'Reconnect to share a read-only itinerary link.';
  return sharedDialogs.present({title:'Share itinerary',description:e(snapshot.trip.name),body:`<div class="itinerary-share-dialog"><p class="share-access-description">${description}</p><p class="share-private-note">You can still export a PDF from the Export PDF tab.</p></div>`});
 }
 return openItinerarySharing({store,snapshot,dialogs:sharedDialogs,toast,allowInvitations:false,allowPreview:false});
}
