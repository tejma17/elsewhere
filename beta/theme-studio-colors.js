export const STUDIO_THEMES = Object.freeze([
 ['winter','Snow'],['alpine','Mountains'],['woodland','Forest'],['classic','Coast'],
 ['tropical','Island'],['urban','City'],['desert','Desert'],['countryside','Countryside'],['heritage','Heritage'],
]);
export const STUDIO_COLORS = Object.freeze([
 ['page','Page background'],['surface','Cards'],['secondary','Controls & panels'],
 ['accent','Accent'],['ink','Main text'],['muted','Secondary text'],['on-accent','Text on accent'],
]);
export const STUDIO_STORAGE = 'elsewhere:dark-theme-studio:v1';
export function normalizeHex(value) {
 const text=String(value||'').trim();
 const match=/^#?([\da-f]{3}|[\da-f]{6})$/i.exec(text);
 if(!match)return null;
 return '#'+(match[1].length===3?[...match[1]].map(c=>c+c).join(''):match[1]).toLowerCase();
}
export function cssColorHex(value) {
 const hex=normalizeHex(value);if(hex)return hex;
 const match=/^rgba?\(\s*(\d+)\s*[, ]\s*(\d+)\s*[, ]\s*(\d+)(?:\s*[,/]\s*1)?\s*\)$/.exec(String(value).trim());
 return match&&match.slice(1).every(c=>Number(c)<=255)?'#'+match.slice(1).map(c=>Number(c).toString(16).padStart(2,'0')).join(''):null;
}
export function sanitizeDraft(value) {
 const result={};if(!value||typeof value!=='object'||Array.isArray(value))return result;
 for(const [theme]of STUDIO_THEMES){
  if(!value[theme]||typeof value[theme]!=='object')continue;
  const colors={};for(const [key]of STUDIO_COLORS){const hex=normalizeHex(value[theme][key]);if(hex)colors[key]=hex;}
  if(Object.keys(colors).length)result[theme]=colors;
 }
 return result;
}
export function readDraft(storage) {try{return sanitizeDraft(JSON.parse(storage.getItem(STUDIO_STORAGE)));}catch{return {};}}
export function hexToHsv(hex) {
 const rgb=normalizeHex(hex).slice(1).match(/../g).map(n=>parseInt(n,16)/255),[r,g,b]=rgb,max=Math.max(...rgb),min=Math.min(...rgb),d=max-min;
 let h=0;if(d)h=max===r?((g-b)/d)%6:max===g?(b-r)/d+2:(r-g)/d+4;
 return {h:(h*60+360)%360,s:max?d/max:0,v:max};
}
export function hsvToHex({h,s,v}) {
 h=((h%360)+360)%360;s=Math.min(1,Math.max(0,s));v=Math.min(1,Math.max(0,v));
 const c=v*s,x=c*(1-Math.abs((h/60)%2-1)),m=v-c;
 const rgb=h<60?[c,x,0]:h<120?[x,c,0]:h<180?[0,c,x]:h<240?[0,x,c]:h<300?[x,0,c]:[c,0,x];
 return '#'+rgb.map(n=>Math.round((n+m)*255).toString(16).padStart(2,'0')).join('');
}
export function wheelColor(x,y,radius,value=1) {
 return {h:(Math.atan2(y,x)*180/Math.PI+360)%360,s:Math.min(1,Math.hypot(x,y)/radius),v:value};
}
export function contrastRatio(a,b) {
 const luminance=hex=>normalizeHex(hex).slice(1).match(/../g).map(n=>parseInt(n,16)/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4).reduce((total,n,i)=>total+n*[.2126,.7152,.0722][i],0);
 const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
}
