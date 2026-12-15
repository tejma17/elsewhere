import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import {publicApprovedBeta} from '../scripts/package-approved-beta-live.mjs';
import {publicPromotionConfig,publicForecastSources,sameHostingConfig} from '../scripts/lib/live-promotion-config.mjs';
const root=new URL('../',import.meta.url),read=path=>readFile(new URL(path,root),'utf8');
test('public Hosting update changes only connect-src and preserves private beta and security directives',()=>{
 const before={headers:[{glob:'**',headers:{'Content-Security-Policy':"default-src 'self';connect-src 'self' https://example.test;script-src 'self';frame-ancestors 'none'",'X-Frame-Options':'DENY'}},{glob:'/beta/**',headers:{'Content-Security-Policy':"script-src 'sha256-current-beta'"}}],rewrites:[{glob:'**',path:'/index.html'}]};
 const original=structuredClone(before),after=publicPromotionConfig(before);
 assert.deepEqual(before,original);assert.deepEqual(after.headers[1],before.headers[1]);assert.deepEqual(after.rewrites,before.rewrites);
 const csp=after.headers[0].headers['Content-Security-Policy'];for(const source of publicForecastSources)assert(csp.includes(source));
 assert(csp.includes("script-src 'self'"));assert(csp.includes("frame-ancestors 'none'"));assert.deepEqual(publicPromotionConfig(after),after);
 assert.throws(()=>publicPromotionConfig({headers:[]}),/CSP missing/);
 assert(sameHostingConfig({headers:before.headers,rewrites:before.rewrites},{rewrites:before.rewrites,headers:before.headers}));
 assert(!sameHostingConfig(before,after));
});
test('promotion rejects an unreviewed release before changing any compiled application code',async()=>{
 await assert.rejects(publicApprovedBeta('unknown',''),/Approved beta changed/);
});
test('exact reviewed release retains real weather and private editors, excludes owner studio and sample alerts',{skip:!process.env.APPROVED_BETA_RELEASE},async()=>{
 const {payload}=await import(process.env.APPROVED_BETA_RELEASE),app=await read('public/js/app.js'),result=await publicApprovedBeta(payload.js,app);
 assert.equal(result.proof.weatherEnabled,true);assert.equal(result.proof.routeEdits,34);
 assert.match(result.adapted,/qa = \(\) => true/);assert.match(result.adapted,/function jv\(\) \{return \{sync\(\)\{\}\};\}/);
 for(const text of ['air-quality-api.open-meteo.com','geocoding-api.open-meteo.com','Only me','checklist_visibility','What changed','elsewhere-offline-ready'])assert(result.js.includes(text),text);
 for(const text of ['Dark theme colours.','Find your evening colours','67255c39-fa25-4d7f-b8fc-ee9a2a10b84b','Example: rain chance rises'])assert(!result.js.includes(text),text);
 const locationFunction=result.adapted.match(/function od\([\s\S]+?\n\}/)[0];
 const location=vm.runInNewContext(locationFunction+';od',{URL});
 assert.equal(location('/trips'),'/trips');assert.equal(location('/beta/trips'),null);assert.equal(location('https://outside.test/trips'),null);
 const shell=result.adapted.match(/function Tb\([\s\S]+?\n\}/)[0];assert(shell.includes('back: a = "/"'));assert(!shell.includes('href="/beta'));
 assert(!result.adapted.includes('href="/beta/'));assert(!result.adapted.includes('href=\\"/beta/'));
});
test('candidate preserves notification push routing, public metadata, exact assets and offline protection',{skip:!process.env.PROMOTED_RELEASE},async()=>{
 const release=JSON.parse(await readFile(process.env.PROMOTED_RELEASE,'utf8')),files=new Map(await Promise.all(release.files.map(async file=>{
  const content=await readFile(file.source);assert.equal(createHash('sha256').update(content).digest('hex'),file.sha256);return[file.path,content.toString()];
 })));
 assert.equal(files.size,8);const html=files.get('/index.html'),sw=files.get('/sw.js');assert(html.includes(release.jsPath));assert(html.includes(release.cssPath));assert.match(html,/google-site-verification/);assert.equal((html.match(/data-app-entry/g)||[]).length,1);
 assert.equal(files.get('/connections.html'),html);
 const oldSW=await read('beta/base-sw.js');
 for(const text of ['elsewhere-offline-ready','notice=${payload.id}','account!==payload.user_id','/beta']){assert(oldSW.includes(text));assert(sw.includes(text));}
 assert(sw.includes(release.jsPath));assert(sw.includes(release.cssPath));assert(!sw.includes('/pocket-assets/app.2b15ad52db7462ad.js'));
 const manifest=JSON.parse(files.get('/manifest.webmanifest'));assert.equal(manifest.scope,'/');assert.equal(manifest.start_url,'/');assert.equal(manifest.background_color,'#edf6f6');
 assert(files.get(release.jsPath).includes('serviceWorker.register("/sw.js")'));assert.match(files.get('/js/theme.js'),/dataset.theme = "light"/);
});
