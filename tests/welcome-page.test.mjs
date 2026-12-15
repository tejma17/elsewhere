import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {welcomePage,shouldShowWelcome,welcomeExamples,welcomeExampleItems,welcomeOpened,openWelcomeApp} from '../beta/welcome-page.js';

test('welcome is only the first empty signed out Home, never a returning or signed in trip list',()=>{
 assert.equal(shouldShowWelcome({user:null,tripCount:0}),true);
 assert.equal(shouldShowWelcome({user:{id:'account'},tripCount:0}),false);
 assert.equal(shouldShowWelcome({user:null,tripCount:1}),false);
 assert.equal(shouldShowWelcome({user:null,tripCount:0,opened:true}),false);
});

test('website entry remains possible when browser storage is blocked',()=>{
 const descriptor=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 Object.defineProperty(globalThis,'localStorage',{configurable:true,get(){throw new Error('Storage blocked');}});
 try{assert.equal(welcomeOpened(),false);openWelcomeApp();assert.equal(welcomeOpened(),true);}
 finally{if(descriptor)Object.defineProperty(globalThis,'localStorage',descriptor);else delete globalThis.localStorage;}
});

test('landing actions use existing sign in and install flows; samples contain no trip or account data',()=>{
 const html=welcomePage();
 assert.match(html,/data-action="welcome-open"/);
 assert.match(html,/data-action="sign-in"/);
 assert.match(html,/data-pwa-install data-pwa-install-help/);
 assert.match(html,/Illustrative example · nothing is being saved/);
 assert.match(html,/ChatGPT/);assert.match(html,/Claude/);assert.match(html,/Gemini/);
 assert.match(html,/SharePenny/);assert.match(html,/Google Drive/);
 assert.match(html,/\/assets\/welcome\/holiday-world-mobile\.webp/);
 assert.doesNotMatch(html,/home-islands|wl-travel-canvas|wl-expense-preview/,'the first impression uses landing artwork instead of the Home cover and app panels');
 assert.doesNotMatch(html,/href="#"|<iframe|data-trip-id|access_token|refresh_token/);
 assert.match(html,/<details class="wl-faq-drawer"><summary/,'longer explanations stay behind an optional disclosure');
 assert.equal((html.match(/<details>/g)||[]).length,7,'all seven practical answers remain available');
 const destinations=[...html.matchAll(/href="#([^"]+)"/g)].map(match=>match[1]);
 for(const id of destinations)assert(html.includes(`id="${id}"`),`Missing anchor ${id}`);
});

test('AI samples represent separate tasks and their shared cab example balances',()=>{
 assert.deepEqual(Object.keys(welcomeExamples),['plan','change','expense','prepare']);
 assert.equal(1240/4,310);
 assert(welcomeExamples.expense.items.includes('₹310 per person'));
 const split=welcomeExampleItems('expense');
 assert.match(split,/₹310/);
 assert(split.indexOf('₹310')<split.indexOf('Airport cab'),'the split amount leads both the visual and reading order');
});

test('preview destinations are escaped and do not change the production entry actions',()=>{
 const html=welcomePage({appHref:'/preview?name="unsafe"',signInHref:'https://elsewhere.web.app/you',aiHref:'/preview-ai'});
 assert(html.includes('href="/preview?name=&quot;unsafe&quot;"'));
 assert(html.includes('href="https://elsewhere.web.app/you"'));
 assert.doesNotMatch(html,/data-action="welcome-open"/);
});

test('landing integration keeps the existing signed in Home and screen styles scoped',async()=>{
 const root=new URL('../',import.meta.url),read=path=>readFile(new URL(path,root),'utf8');
 const [views,runtime,packager,css]=await Promise.all(['beta/views.js','beta/welcome-runtime.js','scripts/package-journey-beta.mjs','beta/welcome-page.css'].map(read));
 assert.match(views,/shouldShowWelcome\(\{user:args\[6\],tripCount:args\[0\]\?\.length\|\|0,opened:welcomeOpened\(\)\}\)/);
 assert.match(views,/dom\(live.dashboard\(\.\.\.args\)\)/);
 assert.match(packager,/if\(action==="welcome-open"\)\{openWelcomeApp\(\);render\(\)/);
 assert.match(packager,/if \(!homeAtmosphere\.hidden\) ensureHomeImage\(\)/,'first visit does not also fetch the hidden legacy Home photo');
 assert.match(runtime,/IntersectionObserver/);assert.match(runtime,/prefers-reduced-motion/);
 assert.match(runtime,/controller.abort\(\)/);
 assert.doesNotMatch(runtime,/addEventListener\(['"]scroll['"]/);
 assert.match(css,/\.elsewhere-landing/);
 assert.match(css,/@media\(max-width:760px\)/);
 assert.match(css,/@media\(prefers-reduced-motion:reduce\)/);
});

test('owner review entry and its assets are isolated from the public app bundle',async()=>{
 const {bundlePocket}=await import('../scripts/package-journey-beta.mjs');
 const protectedApp=await bundlePocket(),publicApp=await bundlePocket({live:true});
 assert.match(protectedApp,/dataset\.welcomePreview/);
 assert.doesNotMatch(publicApp,/dataset\.welcomePreview/);
 assert(protectedApp.includes('/beta-assets/welcome/holiday-world-mobile.webp'));
 assert(publicApp.includes('/assets/welcome/holiday-world-mobile.webp'));
 const preview=await readFile(new URL('../beta/welcome-preview.js',import.meta.url),'utf8');
 assert.doesNotMatch(preview,/createStore|fetch\(|\.rpc\(|\.subscribe\(/,'reviewing the landing page does not load account trips');
});
