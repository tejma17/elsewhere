// Anchor same-screen refreshes to the visible stop, not the replaced DOM's end.
// Navigation, explicit day selection and map selection retain their own scroll.
const revisions=new WeakMap();
export function captureItineraryViewport(root){
 const main=root.querySelector('.beta-trip-main'),list=root.querySelector('.pocket-itinerary');if(!main||!list)return null;
 const win=root.ownerDocument.defaultView,bar=root.querySelector('.beta-trip-chrome'),edge=Math.max(0,bar?.getBoundingClientRect().bottom||0);
 const anchors=[...list.querySelectorAll('.entry[data-entry],.day-heading')].filter(node=>{const box=node.getBoundingClientRect();return box.bottom>Math.min(edge,150)&&box.top<win.innerHeight;}).slice(0,6).map(node=>({entry:node.dataset.entry,day:node.closest('.day')?.dataset.day,heading:node.classList.contains('day-heading'),top:node.getBoundingClientRect().top}));
 return {trip:main.querySelector('[data-beta-trip-id]')?.dataset.betaTripId||main.dataset.tripId||main.querySelector('#trip-name')?.textContent,path:win.location.href,y:win.scrollY,anchors};
}
export function restoreItineraryViewport(root,previous){
 if(!previous)return;const current=captureItineraryViewport(root);if(!current||current.trip!==previous.trip||current.path!==previous.path)return;
 const revision=(revisions.get(root)||0)+1;revisions.set(root,revision);
 const win=root.ownerDocument.defaultView;
 const restore=()=>{if(revisions.get(root)!==revision)return;let target=previous.y;for(const anchor of previous.anchors){const node=[...root.querySelectorAll(anchor.heading?'.day-heading':'.entry[data-entry]')].find(node=>node.closest('.day')?.dataset.day===anchor.day&&(anchor.heading||node.dataset.entry===anchor.entry));if(node){target=win.scrollY+node.getBoundingClientRect().top-anchor.top;break;}}win.scrollTo({top:Math.max(0,target),behavior:'instant'});};
 restore();
}
