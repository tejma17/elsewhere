import {escapeHtml as e} from '../public/js/domain.js';

// The real elsewhere waypoint, drawn inline so its route can animate without an
// image request. Status text is spoken only.
export function journeyLoader({fullscreen=false,label='Opening elsewhere'}={}){
 return `<div class="beta-journey-loader${fullscreen?' beta-journey-loader--screen':''}" data-beta-loader role="status" aria-live="polite"><div class="beta-loader-brand" aria-hidden="true"><svg class="beta-loader-logo" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="68" height="68" focusable="false"><rect x="1" y="1" width="46" height="46" rx="14" fill="#14243b"/><path class="beta-loader-track" d="M13 32V19a8 8 0 0 1 16 0v6a7 7 0 0 1-14 0h20" fill="none" stroke="#76f0c4" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><path class="beta-loader-route" pathLength="1" d="M13 32V19a8 8 0 0 1 16 0v6a7 7 0 0 1-14 0h20" fill="none" stroke="#76f0c4" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><circle class="beta-loader-destination" cx="35" cy="25" r="4" fill="#ff856e"/><circle cx="13" cy="33" r="3" fill="#f4f7ff"/></svg></div><span class="beta-loader-status">${e(label)}</span></div>`;
}

export function initBetaLoading(root=document){
 const app=root.querySelector?.('#app')||(root.matches?.('#app')?root:null);if(!app)return;
 const show=(placeholder,options)=>{
  if(placeholder.matches('[data-beta-loader]')||placeholder.querySelector('[data-beta-loader]'))return;
  const template=document.createElement('template');template.innerHTML=journeyLoader(options);
  const loader=template.content.firstElementChild;
  if(placeholder.id)loader.id=placeholder.id;
  if(placeholder.hasAttribute('tabindex'))loader.tabIndex=placeholder.tabIndex;
  placeholder.replaceWith(loader);
 };
 app.querySelectorAll(':scope > .initial-loading').forEach(node=>{
  // Public startup already owns a centred, animated logo and recovery timer.
  // Keep that exact SVG mounted rather than replacing/restarting it at boot.
  if(document.documentElement.hasAttribute('data-pocket-live'))node.dataset.betaLoader='';
  else show(node,{fullscreen:true});
 });
 app.querySelectorAll('.beta-skeleton').forEach(node=>show(node,{label:'Opening your itinerary'}));
 app.querySelectorAll('[data-sharepenny-expenses] .sp-status[role="status"], [data-sharepenny-expenses] > p').forEach(node=>{
  if(/^Loading (?:SharePenny expenses|expense history)[….]*$/.test(node.textContent.trim()))show(node,{label:node.textContent.trim()});
 });
}
