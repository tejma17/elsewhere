// Print palettes keep the selected destination recognizable on white paper.
// Scenery is inline SVG, so the PDF needs no illustration network requests.
const palettes=Object.freeze({
 classic:['#edf5fa','#d5e7f2','#183d56','#486779','#b8d2e2','#236784','#bddbe9','#80b9d0','#dbeaf1','#437b83'],
 tropical:['#e8f6f9','#cceaf0','#123e4b','#416674','#b4d9e4','#126e87','#addce8','#6ebcd0','#d9edf0','#3d887f'],
 alpine:['#f0f6f9','#e1edf2','#183b4b','#506c79','#bfd5df','#237899','#bad4df','#88b5c5','#dce9e9','#4e7f87'],
 urban:['#f3f4fa','#e6eaf5','#283551','#5c6880','#c8d0e3','#5569a3','#c7cde3','#969fc3','#e0e4f2','#6a7d9a'],
 woodland:['#f1f6ed','#e1ecda','#29412d','#5a6e56','#c5d5bd','#4b7a40','#bad0ad','#8eaf7b','#dce8d1','#4a7751'],
 desert:['#faf5e6','#efe3bf','#51401e','#75643e','#e2cca0','#876013','#ead6a7','#d7b775','#f2e7c9','#9a8750'],
 countryside:['#f4f7eb','#e8eed8','#34462b','#647252','#d0d9b9','#637c35','#c6d8ad','#a1bd7c','#e6edcd','#668b50'],
 heritage:['#faf0f2','#f0dce2','#59313e','#795460','#e0bfc9','#a14565','#e8cbd3','#c893a5','#f0dce2','#8a8d60'],
 winter:['#eff7fc','#dfedf7','#173f58','#506e83','#bfd7e8','#347daf','#bdd9ec','#8cb9d7','#dfedf7','#5e8eac'],
});
const names=['page','secondary','ink','muted','line','accent','scene-back','scene-mid','scene-front','scene-tree'];
const shared=Object.freeze({paper:'#fff','place-temple':'#97642b','place-church':'#97642b','place-mosque':'#97642b','place-attraction':'#97642b','place-museum':'#97642b','place-food':'#ad5c41','place-cafe':'#ad5c41','place-shopping':'#82638b','place-nature':'#4c7b52','place-beach':'#347e80','place-viewpoint':'#4f7b6b','place-stay':'#60749b','place-station':'#39798d','place-bus':'#39798d','place-airport':'#39798d','place-ferry':'#39798d','place-transport':'#39798d','place-nightlife':'#a05e75','place-other':'#637582'});
export function pocketPdfThemeValues(theme){
 const values=palettes[theme]||palettes.classic;
 return Object.freeze({...shared,...Object.fromEntries(names.map((name,index)=>[name,values[index]]))});
}
export function pocketPdfThemeCss(theme){
 return `:root{${Object.entries(pocketPdfThemeValues(theme)).map(([name,value])=>`--${name}:${value}`).join(';')}}`;
}
/** CSS variables in SVG presentation attributes are inconsistently supported
 * by PDF engines. Resolve only those attributes, keeping one palette source. */
export function resolvePocketPdfSvg(markup,theme,{color}={}){
 const values=pocketPdfThemeValues(theme);
 return markup.replace(/\b(fill|stroke|color)="([^"]*)"/g,(attribute,name,value)=>{
  if(value==='currentColor')return `${name}="${color||values.accent}"`;
  const variable=value.match(/^var\(--([\w-]+)(?:,\s*([^)]*))?\)$/);
  return variable?`${name}="${values[variable[1]]||variable[2]||color||values.accent}"`:attribute;
 });
}
