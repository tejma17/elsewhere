import {welcomeExamples,welcomeExampleItems} from './welcome-page.js';

let mounted=null,cleanup=()=>{};
export function mountWelcomePage(root=document){
 const page=root.querySelector('.elsewhere-landing');
 if(page===mounted)return;
 cleanup();mounted=page;if(!page)return;
 const controller=new AbortController(),{signal}=controller,reduced=matchMedia('(prefers-reduced-motion:reduce)');
 page.addEventListener('click',event=>{
  const anchor=event.target.closest('a[href^="#welcome"]');
  if(!anchor||event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  const destination=page.querySelector(anchor.getAttribute('href'));if(!destination)return;
  event.preventDefault();
  // Stay on this page instead of adding a route/hash history entry.
  destination.scrollIntoView({behavior:reduced.matches?'instant':'smooth',block:'start'});
  destination.setAttribute('tabindex','-1');destination.focus({preventScroll:true});
 },{signal});
 page.addEventListener('click',event=>{
  const tab=event.target.closest('[data-wl-example]');if(!tab)return;
  const example=welcomeExamples[tab.dataset.wlExample];if(!example)return;
  for(const button of page.querySelectorAll('[data-wl-example]')){const active=button===tab;button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;}
  const panel=page.querySelector('#wl-example-panel');panel.setAttribute('aria-labelledby',tab.id);panel.dataset.example=tab.dataset.wlExample;
  page.querySelector('#wl-example-prompt').textContent='“'+example.prompt+'”';
  page.querySelector('#wl-example-title').textContent=example.title;
  page.querySelector('#wl-example-items').innerHTML=welcomeExampleItems(tab.dataset.wlExample);
  page.querySelector('#wl-example-foot').textContent=example.foot;
  if(!reduced.matches)panel.animate([{opacity:.25,transform:'translateY(8px)'},{opacity:1,transform:'translateY(0)'}],{duration:500,easing:'cubic-bezier(.22,1,.36,1)'});
 },{signal});
 page.querySelector('[role=tablist]').addEventListener('keydown',event=>{
  const tabs=[...page.querySelectorAll('[data-wl-example]')],index=tabs.indexOf(event.target);if(index<0)return;
  const next=event.key==='ArrowRight'?(index+1)%tabs.length:event.key==='ArrowLeft'?(index+tabs.length-1)%tabs.length:event.key==='Home'?0:event.key==='End'?tabs.length-1:null;
  if(next===null)return;event.preventDefault();tabs[next].focus();tabs[next].click();
 },{signal});
 let reveals,words;
 const finishMotion=()=>{reveals?.disconnect();words?.disconnect();page.querySelectorAll('[data-wl-reveal],[data-wl-word]').forEach(node=>node.classList.add('wl-visible'));};
 if(reduced.matches||!('IntersectionObserver'in window))finishMotion();
 else{
  page.classList.add('wl-motion-ready');
  reveals=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){entry.target.classList.add('wl-visible');reveals.unobserve(entry.target);}},{threshold:.08});
  page.querySelectorAll('[data-wl-reveal]').forEach(node=>reveals.observe(node));
  words=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){entry.target.classList.add('wl-visible');words.unobserve(entry.target);}},{rootMargin:'0px 0px -20% 0px',threshold:.5});
  page.querySelectorAll('[data-wl-word]').forEach((word,index)=>{word.style.setProperty('--wl-word-delay',index*60+'ms');words.observe(word);});
 }
 reduced.addEventListener('change',event=>{if(event.matches)finishMotion();},{signal});
 cleanup=()=>{controller.abort();reveals?.disconnect();words?.disconnect();};
}
