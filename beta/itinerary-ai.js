import {icon} from '../public/js/icons.js';
export {aiPlanningRoute} from '../public/js/ai-launch.js';

// The original delegated ai-plan action owns prompts, connection checks and
// provider handoff. Move only its entry point as the itinerary gains stops.
export function refineItineraryAI(content,snapshot){
 const view=content?.matches?.('.itinerary-view')?content:content?.querySelector('.itinerary-view');
 const toolbar=view?.querySelector('.beta-plan-toolbar');
 const menu=toolbar?.querySelector('.beta-mobile-add-menu>.beta-mobile-menu-body');
 if(!view||!toolbar||!menu)return;
 const doc=view.ownerDocument;
 let button=view.querySelector('[data-action="ai-plan"]');
 if(!button){button=doc.createElement('button');button.type='button';button.dataset.action='ai-plan';button.innerHTML=icon('sparkle')+'<span>Plan with AI</span>';}
 for(const duplicate of view.querySelectorAll('[data-action="ai-plan"]'))if(duplicate!==button)duplicate.remove();
 button.className='button pocket-itinerary-ai-button';
 button.disabled=Boolean(snapshot?._offline);
 if(button.disabled)button.title='Connect to the internet to plan with AI';else button.removeAttribute('title');
 // Keep the action in Add until a partial trip has finished loading. Stay and
// transport bookings alone do not hide the empty itinerary's planning action.
 const hasPlaces=Boolean(snapshot?._pocketPartial||view.querySelector('.day-route>.entry'));
 if(hasPlaces){button.classList.add('quiet');menu.append(button);view.querySelector('.pocket-itinerary-ai-empty')?.remove();}
 else{
  let empty=view.querySelector('.pocket-itinerary-ai-empty');
  if(!empty){empty=doc.createElement('div');empty.className='pocket-itinerary-ai-empty';toolbar.after(empty);}
  button.classList.add('primary');empty.append(button);
 }
}
