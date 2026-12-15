// One day navigator for Route and Itinerary. Selecting a destination locks
// scroll tracking until it arrives; normal reading never rebuilds the page.
const installed=new WeakMap();
const dayKey=value=>/^(?:\d{4}-\d{2}-\d{2}|unscheduled)$/.test(value||'');

export function createDayScrollLock(){
 let target='',started=0,settled=0;
 return {
  get target(){return target;},
  begin(key,time=0){target=key;started=time;settled=0;},
  cancel(){target='';settled=0;},
  update({top,edge,atBottom=false,stable=true,time=0}){
   if(!target)return false;
   settled=stable&&(Math.abs(top-edge)<=4||atBottom)?settled+1:0;
   if(settled>=3||time-started>5000){target='';settled=0;}
   return Boolean(target);
  },
 };
}

export function jumpPocketDay(key,{openDay=()=>{},doc=globalThis.document,win=globalThis.window}={}){
 if(!dayKey(key))return false;
 openDay(key);
 const day=doc.querySelector(`.day[data-day="${key}"]`);if(!day)return false;
 // Announce before scrolling, including reduced motion and already-open days.
 win.dispatchEvent(new win.CustomEvent('beta-jump-day',{detail:key}));
 day.scrollIntoView({block:'start',behavior:win.matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth'});
 day.querySelector('.day-toggle')?.focus({preventScroll:true});return true;
}

export function installPocketDayNavigation({onDayChange=()=>{},onDaySelect=()=>{},doc=globalThis.document,win=globalThis.window}={}){
 if(installed.has(doc))return installed.get(doc);
 const lock=createDayScrollLock(),disabled=new Map();let frame=0,lastDay='',lastTrip='',lastY=win.scrollY;
 const index=()=>doc.querySelector('.beta-day-index');
 const busy=value=>{
  const rail=index();rail?.toggleAttribute('data-day-scrolling',value);
  if(value)rail?.setAttribute('aria-busy','true');else rail?.removeAttribute('aria-busy');
  if(value){for(const control of rail?.querySelectorAll('button,select')||[]){if(!disabled.has(control))disabled.set(control,control.disabled);control.disabled=true;}}
  else {for(const[control,wasDisabled]of disabled)control.disabled=wasDisabled;disabled.clear();}
 };
 function selectDay(key){
  if(!dayKey(key))return;
  if(key!==lastDay){lastDay=key;onDayChange(key);}
  const rail=index(),select=rail?.querySelector('[data-beta-day-select=itinerary]');
  if(select)select.value=key;
  rail?.querySelectorAll('[data-day]').forEach(button=>button.setAttribute('aria-current',button.dataset.day===key?'step':'false'));
  if(!select||rail.querySelector(`.beta-day-window [data-day="${key}"]`))return;
  const options=[...select.options].filter(option=>dayKey(option.value)&&option.value!=='unscheduled'),position=options.findIndex(option=>option.value===key);
  if(position<0)return;
  const page=Math.floor(position/7),box=rail.querySelector('.beta-day-window');
  if(box){box.replaceChildren(...options.slice(page*7,page*7+7).map(option=>{
   const button=doc.createElement('button');button.type='button';button.dataset.action='jump-day';button.dataset.day=option.value;button.setAttribute('aria-current',option.value===key?'step':'false');
   const[name,...date]=option.textContent.split(' · '),dot=doc.createElement('span'),label=doc.createElement('span'),small=doc.createElement('small');
   dot.className='index-dot';dot.textContent=name.replace('Day ','');label.textContent=name;small.textContent=date.join(' · ');label.append(small);button.append(dot,label);return button;
  }));}
  const controls=rail.querySelector('.beta-day-pagination');if(controls){const buttons=controls.querySelectorAll('button');buttons[0].dataset.page=page-1;buttons[0].disabled=page===0;buttons[1].dataset.page=page+1;buttons[1].disabled=(page+1)*7>=options.length;controls.querySelector('span').textContent=`${page*7+1}–${Math.min(options.length,page*7+7)} / ${options.length}`;}
 }
 function tick(time){
  frame=0;const days=[...doc.querySelectorAll('.beta-itinerary-days .day[data-day]')];
  if(!days.length){lock.cancel();busy(false);return;}
  const trip=doc.querySelector('.beta-trip-main [data-beta-trip-id]')?.dataset.betaTripId||'';
  if(trip!==lastTrip){lastTrip=trip;lastDay='';lock.cancel();busy(false);}
  if(lock.target){
   const target=days.find(day=>day.dataset.day===lock.target);
   if(!target){lock.cancel();busy(false);return;}
   busy(true);
   const root=doc.scrollingElement||doc.documentElement,style=win.getComputedStyle(target),edge=(parseFloat(win.getComputedStyle(doc.documentElement).scrollPaddingTop)||0)+(parseFloat(style.scrollMarginTop)||0),stable=Math.abs(win.scrollY-lastY)<.5;
   const bounds=target.getBoundingClientRect(),atBottom=win.scrollY+win.innerHeight>=root.scrollHeight-2&&bounds.bottom>edge&&bounds.top<win.innerHeight-32;
   const active=lock.update({top:bounds.top,edge,atBottom,stable,time});lastY=win.scrollY;
   if(active)schedule();else busy(false);
   return;
  }
  const edge=Math.max(116,doc.querySelector('.beta-trip-chrome')?.getBoundingClientRect().bottom||0)+8;
  const key=[...days].reverse().find(day=>day.getBoundingClientRect().top<=edge)?.dataset.day||days[0].dataset.day;
  selectDay(key);lastY=win.scrollY;
 }
 function schedule(){if(!frame)frame=win.requestAnimationFrame(tick);}
 const cancel=()=>{if(!lock.target)return;lock.cancel();busy(false);schedule();};
 win.addEventListener('beta-jump-day',event=>{if(!dayKey(event.detail))return;const trip=doc.querySelector('.beta-trip-main [data-beta-trip-id]')?.dataset.betaTripId||'';if(trip!==lastTrip){lastTrip=trip;lastDay='';}selectDay(event.detail);lock.begin(event.detail,win.performance.now());lastY=win.scrollY;busy(true);schedule();});
 doc.addEventListener('change',event=>{const select=event.target.closest?.('[data-beta-day-select]');if(select&&!select.disabled)onDaySelect(select.value,select.dataset.betaDaySelect);});
 doc.addEventListener('keydown',event=>{if(['Escape','PageUp','PageDown','ArrowUp','ArrowDown','Home','End'].includes(event.key)&&!event.target.closest?.('.beta-day-index'))cancel();});
 win.addEventListener('wheel',cancel,{passive:true});win.addEventListener('touchstart',cancel,{passive:true});
 win.addEventListener('scroll',schedule,{passive:true});win.addEventListener('resize',schedule,{passive:true});
 const api={schedule,selectDay,cancel};installed.set(doc,api);schedule();return api;
}
