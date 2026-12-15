// The approved local Pocket artwork, without the preview's fixtures or state.
import {groundScene,dayScene} from './theme-scenes.js';
import {fullWidthPocketGround} from './pocket-layout-polish.js';

// Existing saved themes remain valid. Pocket has four approved compositions;
// related older themes use those compositions with their existing trip palette.
const scenes=Object.freeze({winter:'winter',alpine:'alpine',woodland:'alpine',countryside:'alpine',classic:'tropical',tropical:'tropical',heritage:'heritage',desert:'heritage',urban:'heritage'});
export const pocketSceneTheme=theme=>Object.hasOwn(scenes,theme)?scenes[theme]:'winter';
export const hasCustomTripCover=trip=>Boolean(trip.banner?.kind||trip.banner_url||trip.banner_document_id||trip.cover_url||trip.cover_document_id);

/** Photo choices match Pocket's local cover library; no sample trip is imported. */
export function pocketCover(theme){
 const composition=pocketSceneTheme(theme);
 const name=composition==='tropical'?'islands':composition==='heritage'?'heritage-morning':'himalayan-morning';
 return {src:`/beta-assets/assets/${name}.jpg`,small:`/beta-assets/assets/${name}-small.jpg`};
}

export function pocketThemeGround(theme){
 const composition=pocketSceneTheme(theme),svg=groundScene(composition);
 // Extend only the original low bank on wide displays. The detailed artwork
 // keeps its phone-scale objects instead of stretching trees or architecture.
 const bank=svg.match(/<path\b[^>]*d="M0 104[^>]*\/>/)?.[0]||'';
 return fullWidthPocketGround(`<div class="beta-theme-ground pocket-theme-ground" data-pocket-scene="${composition}" aria-hidden="true">${svg.replace('<svg ','<svg class="pocket-ground-scene" ')}<svg class="pocket-ground-bank" viewBox="0 0 390 140" preserveAspectRatio="none" focusable="false" xmlns="http://www.w3.org/2000/svg">${bank}</svg><span class="pocket-ground-brand">elsewhere</span></div>`);
}

export function pocketThemeDayArt(theme){
 const composition=pocketSceneTheme(theme);
 return dayScene(composition).replace('class="day-art"',`class="day-art pocket-day-scene" data-pocket-scene="${composition}"`);
}

// The latest approved Pocket has quiet sky, chapter art and the filled ground.
// It does not include the earlier Journey outline clouds or animated snow layer.
export const pocketThemeAtmosphere=()=>'';
