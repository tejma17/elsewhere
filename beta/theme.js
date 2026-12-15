// Original scenery for the owner beta. SVGs are local, decorative and contain no external resources.
// The four banner tokens remain compatible with Home and the persistent trip shell.
export const journeyPalettes=Object.freeze({
 classic:['#17775b','#234d3b','#dcf3e4','#edf8f3'],
 tropical:['#087e70','#164d42','#d1f5e7','#e5faf7'],
 alpine:['#226e8d','#284e60','#dbeff7','#ebf7fc'],
 urban:['#4c60b8','#333f72','#e3e9ff','#eff3ff'],
 woodland:['#467d36','#36522c','#e4f3d5','#eef9e7'],
 desert:['#ad5731','#633d31','#ffe4c7','#fff0de'],
 countryside:['#627e28','#46572e','#ecf4cf','#f1f9e8'],
 heritage:['#a95837','#5e3d31','#fbe3ce','#fff1e7'],
 winter:['#2a6f9c','#294c6b','#deefff','#ecf7ff'],
});
const key=theme=>Object.hasOwn(journeyPalettes,theme)?theme:'classic';
export function paletteStyle(theme){return journeyPalettes[key(theme)].map((value,i)=>`--journey-${['brand','deep','tint','wash'][i]}:${value}`).join(';');}
// Trip workspaces have their own palette. The legacy banner palette above stays
// unchanged for Home and the existing global navigation.
const warmThemes=new Set(['woodland','desert','countryside','heritage']);
const darkTripColours={
 classic:['#102F32','#081D20','#193B3F','#21484B','#7DD3CF'],
 tropical:['#07383D','#04252A','#10474E','#1A535A','#62DDD3'],
 alpine:['#163540','#0D212B','#213F4D','#284852','#7DD3F0'],
 urban:['#222D49','#151C31','#2D385A','#364165','#B9A6FF'],
 woodland:['#243B2A','#162518','#2E472F','#37502F','#A8D17A'],
 desert:['#3B2A20','#251A14','#4A3528','#574030','#F3B87C'],
 countryside:['#2D3C28','#1C2619','#3E4D2F','#475637','#F0886A'],
 heritage:['#382D20','#231B12','#493A27','#55442F','#E3BC70'],
 winter:['#183748','#0E2331','#234459','#2A5068','#A3DDF2'],
};
const lightTripColours={
 classic:['#F1F7F7','#DFEDEE','#126C70','#102A2D'],
 tropical:['#EFF9F8','#DDF0ED','#08746F','#0A2C30'],
 alpine:['#F2F7F9','#E3EDF2','#0C6E8F','#0F2530'],
 urban:['#F3F6F8','#E3EAF0','#48677F','#1B2B38'],
 woodland:['#F4F7F1','#E6EDDF','#3F7A1F','#17260F'],
 desert:['#FAF4EE','#F0E5D9','#9F4F20','#302218'],
 countryside:['#F6F7F0','#EAEEDF','#C0452A','#1F2B1B'],
 heritage:['#F9F5EB','#F0E8D5','#855F18','#2E2618'],
 winter:['#F1F7FB','#DFECF5','#176C94','#0F2837'],
};
// Exact requested accents remain available for fills and decoration. These
// nearby text variants meet AA on the page, card and secondary surfaces.
const accentTextCorrections={dark:{countryside:'#F6B4A1'},light:{woodland:'#3E771E',countryside:'#B94229'}};
const blend=(front,back,weight)=>'#'+[1,3,5].map(index=>Math.round(parseInt(front.slice(index,index+2),16)*weight+parseInt(back.slice(index,index+2),16)*(1-weight)).toString(16).padStart(2,'0')).join('').toUpperCase();
const glowPositions={classic:'0% 0%',tropical:'100% 100%',alpine:'100% 0%',urban:'0% 100%',woodland:'50% 0%',desert:'50% 100%',countryside:'100% 0%',heritage:'50% 0%',winter:'0% 0%'};
export const tripSemantics=Object.freeze({
 light:Object.freeze({danger:'#C62828',dangerText:'#C62828',success:'#1E7A3C',successText:'#1E773B',warning:'#8A5A00',warningText:'#8A5A00'}),
 dark:Object.freeze({danger:'#FF8A8A',dangerText:'#FFAFAF',success:'#7BD88F',successText:'#7BD88F',warning:'#F5C26B',warningText:'#F5C26B'}),
});
export const tripPalettes=Object.freeze(Object.fromEntries(Object.keys(journeyPalettes).map(theme=>{
 const [pageTop,pageBottom,card,secondary,accent]=darkTripColours[theme],warm=warmThemes.has(theme);
 const [lightPage,lightSecondary,lightAccent,lightInk]=lightTripColours[theme];
 return [theme,Object.freeze({
  dark:Object.freeze({pageTop,pageBottom,card,secondary,accent,accentText:accentTextCorrections.dark[theme]||accent,ink:warm?'#F5F0E6':'#EEF4F6',muted:theme==='countryside'?'#CDC2B3':warm?'#CBBFB0':'#B4C5CB',onAccent:pageBottom,glow:theme==='winter'?'#8FD8FF':accent,glowPosition:glowPositions[theme]}),
  light:Object.freeze({pageTop:lightPage,pageBottom:lightPage,card:'#FFFFFF',secondary:lightSecondary,accent:lightAccent,accentText:accentTextCorrections.light[theme]||lightAccent,ink:lightInk,muted:blend(lightInk,lightPage,.7),onAccent:'#FFFFFF',glow:theme==='winter'?'#8FD8FF':lightAccent,glowPosition:glowPositions[theme]}),
 })];
})));
/** Raw tokens only: callers apply these to a trip frame, never the html root. */
export function tripPaletteTokens(theme,mode='light'){
 const selected=tripPalettes[key(theme)][mode==='dark'?'dark':'light'],semantic=tripSemantics[mode==='dark'?'dark':'light'];
 return {'bg':selected.pageTop,'bg-end':selected.pageBottom,'card':selected.card,'secondary':selected.secondary,'ink':selected.ink,'muted':selected.muted,'accent':selected.accent,'accent-text':selected.accentText,'on-accent':selected.onAccent,'glow':selected.glow,'glow-position':selected.glowPosition,...Object.fromEntries(Object.entries(semantic).map(([name,value])=>[name.replace(/[A-Z]/g,letter=>'-'+letter.toLowerCase()),value]))};
}
const colour=(name)=>`var(--scene-${name})`;
const path=(d,fill,extra='')=>`<path d="${d}" ${extra.includes('fill=')?'':`fill="${colour(fill)}"`} ${extra}/>`;
const circle=(x,y,r,fill,extra='')=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${colour(fill)}" ${extra}/>`;
const ellipse=(x,y,rx,ry,fill)=>`<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${colour(fill)}"/>`;
const rect=(x,y,w,h,fill,rx=0)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${colour(fill)}"/>`;
const group=(x,y,scale,body)=>`<g transform="translate(${x} ${y}) scale(${scale})">${body}</g>`;
function pine(x,y,s=1){return group(x,y,s,rect(-4,-75,8,79,'trunk',2)+path('M0-142 34-87H23L47-48H31L60-6H-60L-31-48H-47L-23-87H-34Z','tree')+path('M0-142 34-87H23L47-48H31L60-6H0Z','tree-shade'));}
function snowPine(x,y,s=1){return pine(x,y,s)+group(x,y,s,path('M0-142 34-87 13-95 0-112-13-95-34-87Z M0-89 45-48 13-55 0-69-13-55-45-48Z M0-48 58-6 20-14 0-30-20-14-58-6Z','snow'));}
function tree(x,y,s=1){return group(x,y,s,rect(-4,-75,8,80,'trunk',2)+path('M0-125C-26-139-55-111-46-88-76-67-49-32-24-39-11-20 24-23 33-41 66-36 79-80 48-92 52-121 24-139 0-125Z','tree')+path('M5-124C31-133 55-114 48-92 79-80 66-36 33-41 24-23 4-24 0-28V-123Z','tree-shade'));}
function palm(x,y,s=1){return group(x,y,s,path('M-7 0Q10-65 1-125L10-128Q25-55 5 0Z','trunk')+path('M5-124Q-57-161-85-110-36-131 5-124Z M5-124Q-31-187 18-183 0-158 5-124Z M5-124Q51-171 89-133 44-143 5-124Z M5-124Q77-131 75-79 40-114 5-124Z M5-124Q-45-117-46-68-22-103 5-124Z','tree')+path('M5-124Q51-171 89-133 44-143 5-124Z M5-124Q77-131 75-79 40-114 5-124Z','tree-shade'));}
const pebbles=(x,y)=>group(x,y,1,ellipse(-16,0,13,5,'rock')+ellipse(5,5,9,4,'rock-shade')+ellipse(25,-2,7,3,'rock'));
function shrub(x,y,s=1){return group(x,y,s,path('M-29 0Q-40-19-21-24-24-48-5-43 5-62 19-38 39-41 37-20 58-10 39 0Z','tree')+path('M-3-2Q-11-28 7-42 19-17 18-1Z','tree-shade'));}
function reeds(x,y,s=1){return group(x,y,s,path('M-18 0Q-25-32-43-39-19-36-10 0H-5Q-12-45 1-59 7-24 3 0H13Q18-32 36-39 25-14 22 0Z','tree'));}
function windows(x,y,columns,rows){let result='';for(let row=0;row<rows;row++)for(let col=0;col<columns;col++)result+=rect(x+col*16,y+row*22,6,10,'window',1);return result;}
function groundScene(theme,w,h,compact=false){
 const floor=h-18,left=w*.13,right=w*.87,small=compact?.6:.78;
 const peak=h-(compact?126:178),snowBase=h-(compact?86:128),snowRight=h-(compact?85:127),snowInner=h-(compact?96:140),snowLow=h-(compact?85:129),snowLeft=h-(compact?102:146);
 const base=path(`M0 ${h-46}Q${w*.2} ${h-76} ${w*.46} ${h-40}T${w} ${h-53}V${h}H0Z`,'ground');
 switch(theme){
 case 'tropical': return path(`M0 ${h-95}Q${w*.19} ${h-117} ${w*.36} ${h-93}T${w} ${h-102}V${h}H0Z`,'water')+path(`M${w*.56} ${h-102}Q${w*.67} ${h-154} ${w*.8} ${h-99}Z`,'distant')+path(`M0 ${h-34}Q${w*.26} ${h-83} ${w*.54} ${h-29}T${w} ${h-47}V${h}H0Z`,'sand')+path(`M${w*.32} ${h-45}Q${w*.55} ${h-61} ${w*.83} ${h-37}`,'foam','fill="none" stroke="var(--scene-foam)" stroke-width="4" stroke-linecap="round"')+palm(left,floor-12,small)+shrub(right,floor-4,small)+reeds(right+32,floor,small)+pebbles(left+50,floor+2);
 case 'alpine':return path(`M0 ${h-54} ${w*.15} ${h-142} ${w*.29} ${h-73} ${w*.49} ${peak} ${w*.69} ${h-63} ${w*.85} ${h-136} ${w} ${h-62}V${h}H0Z`,'distant')+path(`M${w*.405} ${snowBase} ${w*.49} ${peak} ${w*.58} ${snowRight} ${w*.519} ${snowInner} ${w*.491} ${snowLow} ${w*.465} ${snowLeft}Z M${w*.098} ${h-112} ${w*.15} ${h-142} ${w*.203} ${h-116} ${w*.157} ${h-122}Z`,'snow')+path(`M0 ${h-45}Q${w*.14} ${h-95} ${w*.35} ${h-37}T${w} ${h-55}V${h}H0Z`,'middle')+base+path(`M${w*.36} ${h-24}Q${w*.52} ${h-60} ${w*.71} ${h-21}V${h}H${w*.29}Z`,'water')+pine(left,floor,small)+pine(left-49,floor+1,small*.66)+pine(right,floor-4,small*.8)+pebbles(right-58,floor+5);
 case 'urban':return path(`M0 ${h-55}H${w}V${h}H0Z`,'middle')+group(w*.2,h-53,compact?.75:1,rect(-79,-83,51,83,'architecture',2)+rect(-23,-126,58,126,'architecture-shade',2)+rect(39,-65,43,65,'architecture',2)+windows(-67,-68,2,3)+windows(-11,-111,2,5)+windows(49,-49,2,2))+group(w*.78,h-53,compact?.65:.85,rect(-60,-100,54,100,'architecture-shade',2)+path('M-60-100-33-119-6-100Z','roof')+rect(1,-143,46,143,'architecture',2)+rect(10,-155,28,12,'architecture-shade',1)+windows(-47,-83,2,4)+windows(12,-128,2,5))+path(`M0 ${h-40}H${w}V${h}H0Z`,'ground')+path(`M0 ${h-22}H${w}`,'ground','stroke="var(--scene-rock)" stroke-width="2"')+tree(left,floor-12,small*.6)+tree(right,floor-9,small*.69)+rect(w*.46,h-29,52,4,'rock',2);
 case 'woodland':return path(`M0 ${h-65}Q${w*.24} ${h-122} ${w*.45} ${h-55}T${w} ${h-66}V${h}H0Z`,'distant')+path(`M0 ${h-48}Q${w*.23} ${h-98} ${w*.49} ${h-44}T${w} ${h-64}V${h}H0Z`,'middle')+base+path(`M${w*.68} ${h-50}Q${w*.56} ${h-29} ${w*.73} ${h-19}T${w*.6} ${h}H${w*.79}Q${w*.9} ${h-30} ${w*.73} ${h-41}Z`,'water')+tree(left,floor,small)+pine(left+58,floor-2,small*.8)+tree(right,floor+2,small*.76)+shrub(left-60,floor+4,small*.7)+reeds(right-53,floor+3,small*.6);
 case 'desert':return path(`M${w*.06} ${h-77} ${w*.105} ${h-131} ${w*.2} ${h-135} ${w*.25} ${h-77}Z`,'distant')+path(`M0 ${h-50}Q${w*.27} ${h-161} ${w*.58} ${h-64}T${w} ${h-94}V${h}H0Z`,'middle')+path(`M0 ${h-45}Q${w*.31} ${h-104} ${w*.61} ${h-34}T${w} ${h-63}V${h}H0Z`,'sand')+path(`M0 ${h-27}Q${w*.24} ${h-63} ${w*.53} ${h-18}T${w} ${h-39}V${h}H0Z`,'ground')+group(right,floor-10,small,path('M-43 0-27-27 11-31 35-13 44 0Z','rock')+path('M11-31 35-13 44 0H-2Z','rock-shade'))+reeds(left,floor+4,small*.55)+pebbles(right-61,floor+4);
 case 'countryside':return path(`M0 ${h-76}Q${w*.18} ${h-155} ${w*.4} ${h-73}T${w} ${h-87}V${h}H0Z`,'distant')+path(`M0 ${h-54}Q${w*.2} ${h-112} ${w*.51} ${h-45}T${w} ${h-76}V${h}H0Z`,'middle')+path(`M0 ${h-44}Q${w*.2} ${h-74} ${w*.44} ${h-32}T${w} ${h-58}V${h}H0Z`,'ground')+path(`M${w*.57} ${h-54}Q${w*.46} ${h-22} ${w*.59} ${h}H${w*.68}Q${w*.54} ${h-25} ${w*.59} ${h-55}Z`,'sand')+group(w*.2,h-66,compact?.66:.85,rect(-44,-43,88,44,'architecture',2)+path('M-54-43 0-80 54-43Z','roof')+rect(-3,-26,17,27,'architecture-shade',1)+rect(-28,-25,12,14,'window',1))+tree(right,floor-5,small*.87)+shrub(left-35,floor+5,small*.6);
 case 'heritage':return path(`M0 ${h-67}Q${w*.21} ${h-115} ${w*.46} ${h-60}T${w} ${h-69}V${h}H0Z`,'distant')+path(`M0 ${h-42}H${w}V${h}H0Z`,'ground')+group(w*.74,h-39,compact?.7:1,rect(-143,-94,286,92,'architecture',3)+rect(-151,-104,302,13,'rock',2)+rect(-136,-86,272,7,'architecture-shade')+[-90,0,90].map(x=>path(`M${x-27} 0V-36Q${x-27}-74 ${x}-74Q${x+27}-74 ${x+27}-36V0Z`,'architecture-shade')).join('')+rect(-153,-6,306,11,'rock')+rect(-166,5,332,10,'rock-shade'))+tree(left,floor-8,small*.7)+shrub(left+32,floor-4,small*.65)+path(`M${w*.38} ${h-18}H${w*.61}L${w*.67} ${h}H${w*.33}Z`,'sand');
 case 'winter':return path(`M0 ${h-66}Q${w*.2} ${h-131} ${w*.39} ${h-62}T${w} ${h-84}V${h}H0Z`,'distant')+path(`M0 ${h-51}Q${w*.22} ${h-99} ${w*.47} ${h-45}T${w} ${h-59}V${h}H0Z`,'middle')+path(`M0 ${h-34}Q${w*.2} ${h-65} ${w*.44} ${h-28}T${w} ${h-44}V${h}H0Z`,'snow')+ellipse(w*.61,h-20,w*.105,15,'water')+path(`M${w*.54} ${h-24}Q${w*.61} ${h-33} ${w*.68} ${h-22}`,'water','stroke="var(--scene-foam)" stroke-width="2"')+snowPine(left,floor-9,small)+snowPine(left+49,floor-4,small*.7)+snowPine(right,floor-3,small*.81)+ellipse(left-30,h-14,35,8,'snow');
 default:return path(`M0 ${h-68}Q${w*.16} ${h-122} ${w*.32} ${h-70}L${w*.39} ${h-52}H0Z M${w*.66} ${h-56}Q${w*.8} ${h-115} ${w} ${h-65}V${h-40}Z`,'distant')+path(`M0 ${h-56}Q${w*.4} ${h-69} ${w} ${h-53}V${h}H0Z`,'water')+path(`M0 ${h-21}Q${w*.22} ${h-57} ${w*.43} ${h-20}T${w} ${h-30}V${h}H0Z`,'sand')+shrub(right,floor-1,small)+pebbles(left,floor+4)+pebbles(left+47,floor-2)+reeds(right+47,floor,small*.5);
 }
}
function cloud(x,y,s=1,variant=0){return group(x,y,s,path(variant?'M-75 10Q-88-5-66-12-56-40-27-27-7-54 18-26 42-38 52-12 82-16 88 9Z':'M-93 10Q-109-4-88-17-73-20-65-17-57-51-27-43-10-65 17-47 48-49 53-19 77-27 83-9 107-7 102 10Z','cloud'));}
function birds(x,y,s=1){return group(x,y,s,path('M-29-2Q-15-14 0 0 14-13 28-3M38-23Q48-31 58-23 68-33 78-26','bird','fill="none" stroke="var(--scene-bird)" stroke-width="2.5" stroke-linecap="round"'));}
const winterPath=(d,name,extra='')=>`<path d="${d}" fill="var(--winter-${name})" ${extra}/>`;
function iceCrystal(x,y,scale=1){return group(x,y,scale,Array.from({length:6},(_,index)=>winterPath('M-2-24H2V-14L9-18 11-15 2-10V-2H-2V-10L-11-15-9-18-2-14Z','ice',`transform="rotate(${index*60})"`)).join('')+winterPath('M0-5 4-2V3L0 5-4 3V-2Z','snow'));}
function winterSpruce(x,y,scale=1){return group(x,y,scale,winterPath('M-3-11H4V13H-3Z','trunk')+winterPath('M0-123 28-83H19L40-47H27L52-8Q0 6-52-8L-27-47H-40L-19-83H-28Z','spruce')+winterPath('M0-123 28-83 12-86 0-99-12-86-28-83Z M0-85 40-47 17-51 0-66-17-51-40-47Z M0-49 52-8 19-16 0-31-19-16-52-8Z','snow')+winterPath('M0-99 12-86 28-83 0-123Z M0-66 17-51 40-47 0-85Z M0-31 19-16 52-8 0-49Z','ice'))}
function winterScene(index=0){
 const ridge=winterPath('M12 145Q56 123 108 140T249 137L260 166H0Z','snow')+winterPath('M9 151Q67 137 120 153T255 150L260 168H0Z','ice');
 if(index===1)return winterPath('M24 143 79 78 115 111 162 47 235 142Z','ridge')+winterPath('M134 88 162 47 190 94 170 87 160 74 150 91Z','snow')+ridge+winterSpruce(205,142,.48)+iceCrystal(67,61,.65);
 if(index===2)return ridge+winterSpruce(67,143,.75)+winterSpruce(125,146,.44)+winterPath('M159 150 176 131 209 129 237 149 216 157 177 158Z','lake')+winterPath('M177 134 199 139 188 146M207 137 220 144','lake','stroke="var(--winter-snow)" stroke-width="2"')+iceCrystal(205,58,.58);
 return ridge+winterSpruce(93,143,.8)+winterSpruce(151,144,.49)+iceCrystal(201,63,.65)+iceCrystal(48,90,.28);
}
function winterSnowfall(){
 const particles=[['left',-17,3,19,-3,14],['left',27,5,25,-17,-9],['left',55,2,23,-9,19],['right',-16,4,22,-12,-12],['right',29,2,27,-6,13],['right',57,3,20,-18,-15]];
 return `<div class="beta-winter-snowfall" aria-hidden="true">${[0,1,2].map(band=>`<div class="beta-winter-snowband beta-winter-snowband--${band+1}">${particles.map(([side,x,size,duration,delay,drift],i)=>`<i class="beta-winter-flake beta-winter-flake--${side}" style="--snow-x:${x}px;--snow-size:${size}px;--snow-duration:${duration+band*2}s;--snow-delay:${delay-band*3-i/3}s;--snow-drift:${drift}px"></i>`).join('')}</div>`).join('')}</div>`;
}
function skyGroup(theme,index){
 const variants=[cloud(128,64,.9)+cloud(66,104,.45,1)+birds(174,118,.58),cloud(155,62,.74,1)+birds(58,112,.7),cloud(106,62,.65)+cloud(182,98,.42,1)+birds(65,133,.55)];
 if(theme==='desert')return index===0?circle(167,57,22,'sun')+cloud(73,108,.55,1):index===1?cloud(130,73,.7,1):cloud(164,60,.5,1)+birds(62,113,.45);
 if(theme==='urban')return index===0?cloud(145,67,.85,1)+circle(61,119,16,'sun'):variants[index];
 if(theme==='winter')return winterScene(index);
 return variants[index];
}
export function themeAtmosphere(theme){const selected=key(theme);return `<div class="beta-theme-atmosphere beta-scene-sky" data-scene-theme="${selected}" data-scene-density="1" aria-hidden="true">${[0,1,2].map((i)=>`<svg class="beta-sky-group beta-sky-group--${i+1}" viewBox="0 0 260 170" width="260" height="170" focusable="false">${skyGroup(selected,i)}</svg>`).join('')}${selected==='winter'?winterSnowfall():''}</div>`;}
const compactSky=theme=>theme==='winter'?winterPath('M29 87Q72 72 129 85T232 82L241 97H21Z','snow')+winterSpruce(120,86,.55)+winterSpruce(164,88,.32)+iceCrystal(64,46,.65)+iceCrystal(208,57,.4):theme==='desert'?circle(179,37,17,'sun')+cloud(93,64,.65,1):theme==='urban'?cloud(130,53,.8,1)+birds(186,79,.34):cloud(111,49,.78)+birds(181,79,.42);
/** Fit decorative artwork into an existing blank row, without reserving space.
 * Called after a trip renders/resizes, never from a scroll handler. */
export function positionThemeAtmosphere(root){
 const frame=root?.querySelector('.beta-trip-frame'),art=frame?.querySelector(':scope>.beta-theme-atmosphere');if(!art)return;
 const old=frame.querySelector('.beta-sky-pocket');
 const removeOld=()=>{old?.parentElement?.classList.remove('beta-sky-pocket-host');old?.remove();art.removeAttribute('data-scene-pocket');};
 if(!globalThis.matchMedia?.('(max-width:760px)').matches){removeOld();return;}
 const hosts=[...frame.querySelectorAll('.beta-plan-toolbar,.beta-finance-toolbar,.beta-library-controls,.trip-content>.content-toolbar,.beta-trip-finance-row,.beta-hero-side')];
 // Prefer a content toolbar. The header finance row is a safe shared fallback
 // for short tabs whose controls already use the full phone width.
 hosts.sort((a,b)=>Number(Boolean(a.closest('.beta-live-hero')))-Number(Boolean(b.closest('.beta-live-hero'))));
 let placement;
 for(const host of hosts){
  const box=host.getBoundingClientRect();if(box.width<96||box.height<30||box.height>160||host.closest('[hidden]')||getComputedStyle(host).display==='none')continue;
  const height=Math.min(34,box.height-4),top=box.top+(box.height-height)/2,blocked=[];
  const include=rect=>{if(rect.width&&rect.height&&rect.bottom>top&&rect.top<top+height)blocked.push([Math.max(box.left,rect.left)-5,Math.min(box.right,rect.right)+5]);};
  for(const control of host.querySelectorAll('button,a,input,select,textarea,summary,[role=button]'))if(!control.closest('.beta-sky-pocket')&&control.checkVisibility?.()!==false)include(control.getBoundingClientRect());
  const walker=host.ownerDocument.createTreeWalker(host,4);let text;
  while((text=walker.nextNode())){if(!text.textContent.trim()||text.parentElement?.closest('.beta-sky-pocket,script,style,[aria-hidden=true]'))continue;const range=host.ownerDocument.createRange();range.selectNodeContents(text);for(const rect of range.getClientRects())include(rect);}
  const intervals=blocked.filter(([left,right])=>right>box.left&&left<box.right).sort((a,b)=>a[0]-b[0]);let edge=box.left+3,best;
  for(const [left,right] of [...intervals,[box.right-3,box.right]]){if(left-edge>=76&&(!best||left-edge>best[1]-best[0]))best=[edge,left];edge=Math.max(edge,right);}
  if(best){const width=Math.min(96,best[1]-best[0]-4);placement={host,left:best[0]+(best[1]-best[0]-width)/2-box.left,top:top-box.top,width,height};break;}
 }
 if(!placement){removeOld();return;}
 const {host,left,top,width,height}=placement,svg=old||host.ownerDocument.createElementNS('http://www.w3.org/2000/svg','svg');
 const selected=key(art.dataset.sceneTheme);svg.setAttribute('class','beta-sky-pocket');svg.setAttribute('viewBox','0 0 260 100');svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');
 if(svg.dataset.sceneTheme!==selected){svg.innerHTML=compactSky(selected);svg.dataset.sceneTheme=selected;}
 svg.style.cssText=`left:${left}px;top:${top}px;width:${width}px;height:${height}px`;host.classList.add('beta-sky-pocket-host');if(svg.parentElement!==host){old?.parentElement?.classList.remove('beta-sky-pocket-host');host.append(svg);}art.dataset.scenePocket='true';
}
// Ground silhouettes may stretch across an ultra-wide display; palms, trees
// and buildings remain in an independent, fixed-scale layer. All foreground
// objects are produced by the group() helper, including nested architecture.
function groundLayers(theme,width,height,compact=false){
 const source=groundScene(theme,width,height,compact),groups=/<g\b[^>]*>|<\/g>/g;
 let match,depth=0,begin=0,cursor=0,terrain='',objects='';
 while((match=groups.exec(source))){
  if(match[0].startsWith('</')){depth--;if(depth===0){objects+=source.slice(begin,groups.lastIndex);cursor=groups.lastIndex;}}
  else{if(depth===0){terrain+=source.slice(cursor,match.index);begin=match.index;}depth++;}
 }
 terrain+=source.slice(cursor);
 return {terrain,objects};
}
export function themeGround(theme){
 const selected=key(theme),wide=groundLayers(selected,1440,220),compact=groundLayers(selected,480,150,true);
 const layer=(name,width,height,body,terrain=false)=>`<svg class="${terrain?'beta-ground-terrain':'beta-ground-art'} beta-ground-${terrain?'terrain':'art'}--${name}" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" ${terrain?'preserveAspectRatio="none"':''} focusable="false">${body}</svg>`;
 return `<div class="beta-theme-ground" data-scene-theme="${selected}" aria-hidden="true">${layer('wide',1440,220,wide.terrain,true)}${layer('wide',1440,220,wide.objects)}${layer('compact',480,150,compact.terrain,true)}${layer('compact',480,150,compact.objects)}</div>`;
}
export function themeDayArt(theme){const selected=key(theme);return `<svg class="beta-day-vignette" data-scene-theme="${selected}" viewBox="0 0 260 ${selected==='winter'?170:150}" width="130" height="75" aria-hidden="true" focusable="false">${selected==='winter'?winterScene():groundScene(selected,260,150,true)}</svg>`;}
