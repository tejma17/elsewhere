// Sample only the already-loaded cover. No upload, image refetch or stored trip
// change is needed to choose an independent, readable photographic palette.
const cache=new Map(),mounted=new WeakMap();
const luminance=rgb=>rgb.map(value=>value/255).map(value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4).reduce((sum,value,index)=>sum+value*[.2126,.7152,.0722][index],0);
// Wikimedia explicitly permits anonymous CORS. Set this before the rendered
// image loads, so its existing request can also supply the cover palette.
// Other/private image hosts keep their original request and fallback behavior.
export function preparePocketCover(media){
 for(const image of media?.querySelectorAll('img')||[]){
  try{if(new URL(image.getAttribute('src'),'https://elsewhere.web.app').origin==='https://upload.wikimedia.org')image.setAttribute('crossorigin','anonymous');}catch{}
 }
 return media;
}
export function coverPhotoPalette(pixels){
 const totals=[0,0,0];let count=0;
 for(let i=0;i<pixels.length;i+=4){if(pixels[i+3]<128)continue;for(let c=0;c<3;c++)totals[c]+=pixels[i+c];count++;}
 if(!count)return null;
 const average=totals.map(value=>Math.round(value/count)),light=luminance(average),dark=luminance([20,38,45]);
 const tone=(light+.05)/(dark+.05)>1.05/(light+.05)?'dark':'light';
 // Strengthen the sampled hue only underneath the short fade, not the photo.
 const base=average.map(value=>Math.round(tone==='dark'?value+(255-value)*.18:value*.78));
 return {tone,base};
}

// A warm destination header can be captured before its image has decoded.
// Carry only the matching cover's presentation, never any trip or theme state.
export function inheritPocketCoverContrast(source,target){
 if(!source?.dataset?.coverContrast||!target?.style||source===target)return false;
 if(!source.dataset.betaTripId||source.dataset.betaTripId!==target.dataset?.betaTripId||source.dataset.betaCoverKey!==target.dataset.betaCoverKey)return false;
 const base=source.style?.getPropertyValue('--p-cover-base');if(!base)return false;
 target.dataset.coverContrast=source.dataset.coverContrast;target.style.setProperty('--p-cover-base',base);return true;
}

export function mountPocketCoverContrast(root=globalThis.document){
 for(const card of root.querySelectorAll('.beta-home-trip-banner,.beta-trip-main>.beta-live-hero')){
  const image=card.querySelector('.holiday-scene img');if(!image)continue;
  const apply=()=>{
   if(!image.isConnected||!image.naturalWidth)return;
   // Sample the same part of the photograph at every card/header size. A
   // resize, theme change or opening transition must never choose new ink.
   const key=image.currentSrc||image.src;
   let palette=cache.get(key);
   if(!palette){
    try{
     const doc=card.ownerDocument,canvas=doc.createElement('canvas');canvas.width=40;canvas.height=24;
     const context=canvas.getContext('2d',{willReadFrequently:true});if(!context)return;
     context.drawImage(image,0,0,image.naturalWidth*.38,image.naturalHeight,0,0,40,24);
     palette=coverPhotoPalette(context.getImageData(0,0,40,24).data);if(!palette)return;
     if(cache.size>=48)cache.delete(cache.keys().next().value);cache.set(key,palette);
    }catch{return;} // Cross-origin covers retain the neutral photographic fallback.
   }
   card.dataset.coverContrast=palette.tone;card.style.setProperty('--p-cover-base',`rgb(${palette.base.join(' ')})`);
  };
  // Persistent headers may be redrawn while keeping the same image node.
  // Its load listener always uses the current host, without duplicate work.
  let binding=mounted.get(image);
  if(!binding){binding={apply};mounted.set(image,binding);image.addEventListener('load',()=>binding.apply());}
  else binding.apply=apply;
  if(image.complete)apply();
 }
}
