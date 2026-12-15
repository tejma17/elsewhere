// Display only: amounts and balances continue to use integer minor units.
const running=new WeakMap();
const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const format=(value,currency,signed,absolute)=>`${signed&&value>0?'+':signed&&value<0?'−':''}${new Intl.NumberFormat('en-IN',{style:'currency',currency}).format((absolute||signed?Math.abs(value):value)/100)}`;
export function liveMoney(key,value,currency,{signed=false,absolute=false}={}){
  const label=format(value,currency,signed,absolute);
  return `<span class="live-money" data-money-key="${escape(key)}" data-money-value="${value}" data-money-currency="${escape(currency)}"${signed?' data-money-signed':''}${absolute?' data-money-absolute':''} aria-label="${escape(label)}">${escape(label)}</span>`;
}
export function captureLiveMoney(root){
  return new Map([...root.querySelectorAll('[data-money-key]')].map(node=>[node.dataset.moneyKey,{value:running.get(node)?.value??Number(node.dataset.moneyValue),target:Number(node.dataset.moneyValue),currency:node.dataset.moneyCurrency}]));
}
export function animateLiveMoney(root,before){
  const reduced=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  for(const node of root.querySelectorAll('[data-money-key]')){
    const previous=before.get(node.dataset.moneyKey),target=Number(node.dataset.moneyValue),currency=node.dataset.moneyCurrency;
    const old=running.get(node);
    if(!reduced&&old?.target===target){node.textContent=format(Math.round(old.value),currency,node.hasAttribute('data-money-signed'),node.hasAttribute('data-money-absolute'));continue;}
    if(old){cancelAnimationFrame(old.frame);running.delete(node);}
    const label=value=>format(Math.round(value),currency,node.hasAttribute('data-money-signed'),node.hasAttribute('data-money-absolute'));
    node.textContent=label(target);
    if(reduced||!previous||previous.currency!==currency||(previous.target===target&&previous.value===target)||!Number.isSafeInteger(target)||!Number.isFinite(previous.value))continue;
    const start=performance.now(),from=previous.value,animation={value:from,target,frame:0};running.set(node,animation);
    node.animate?.([{transform:`translateY(${target>from?4:-4}px)`,opacity:.55},{transform:'translateY(0)',opacity:1}],{duration:550,easing:'ease-out'});
    const tick=now=>{
      if(!node.isConnected){running.delete(node);return;}
      const progress=Math.min(1,(now-start)/650),eased=1-Math.pow(1-progress,3);
      animation.value=from+(target-from)*eased;node.textContent=label(animation.value);
      if(progress<1)animation.frame=requestAnimationFrame(tick);else{node.textContent=label(target);running.delete(node);}
    };
    node.textContent=label(from);animation.frame=requestAnimationFrame(tick);
  }
}
const key=node=>node.nodeType===1?(node.getAttribute('data-live-key')||node.getAttribute('data-money-key')||node.id):'';
const compatible=(a,b)=>a&&a.nodeType===b.nodeType&&(a.nodeType!==1||a.tagName===b.tagName);
function patchChildren(parent,next){
  const keyed=new Map([...parent.childNodes].filter(key).map(node=>[key(node),node]));
  let cursor=parent.firstChild;
  for(const incoming of next.childNodes){
    const id=key(incoming);
    let node=id?keyed.get(id):cursor&&!key(cursor)?cursor:null;
    if(!compatible(node,incoming)){node=incoming.cloneNode(true);parent.insertBefore(node,cursor);}
    else{
      if(node!==cursor)parent.insertBefore(node,cursor);
      if(node.nodeType===1){
        for(const attr of [...node.attributes])if(!incoming.hasAttribute(attr.name)&&!(node.tagName==='DETAILS'&&attr.name==='open'))node.removeAttribute(attr.name);
        for(const attr of incoming.attributes)if(node.getAttribute(attr.name)!==attr.value)node.setAttribute(attr.name,attr.value);
        if(!incoming.hasAttribute('data-live-preserve'))patchChildren(node,incoming);
      }else if(node.nodeValue!==incoming.nodeValue)node.nodeValue=incoming.nodeValue;
    }
    cursor=node.nextSibling;
  }
  while(cursor){const nextNode=cursor.nextSibling;cursor.remove();cursor=nextNode;}
}
export function updateLiveContent(root,markup,{animate=true}={}){
  const before=animate?captureLiveMoney(root):null,template=document.createElement('template');template.innerHTML=markup;
  patchChildren(root,template.content);if(animate)animateLiveMoney(root,before);
}
