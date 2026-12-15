import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {bundlePocket,packageJourneyBeta} from './package-journey-beta.mjs';
const root=new URL('../',import.meta.url),read=file=>readFile(new URL(file,root),'utf8');
const output=new URL('dist/pocket-live/',root);
await mkdir(new URL('pocket-assets/',output),{recursive:true});await mkdir(new URL('js/',output),{recursive:true});
const config=JSON.parse(await read('firebase.json')),policy=config.hosting.headers.find(rule=>rule.source==='**').headers.find(header=>header.key==='Content-Security-Policy');
if(!policy.value.includes("connect-src 'self' https://tile.openstreetmap.org"))policy.value=policy.value.replace("connect-src 'self'","connect-src 'self' https://tile.openstreetmap.org");
await writeFile(new URL('firebase.json',root),JSON.stringify(config,null,2)+'\n');
const beta=await packageJourneyBeta(),js=await bundlePocket({live:true});
const css=beta.css+'\nhtml[data-pocket-live]{color-scheme:light;--boot-paper:#eaf2f7}html[data-pocket-live] [data-action="toggle-theme"]{display:none!important}html[data-pocket-live] #app>.initial-loading .boot-loader-logo{width:68px;height:68px}@media(max-width:600px){html[data-pocket-live] #app>.initial-loading .boot-loader-logo{width:64px;height:64px}}';
const hash=text=>createHash('sha256').update(text).digest('hex').slice(0,16),jsPath=`/pocket-assets/app.${hash(js)}.js`,cssPath=`/pocket-assets/app.${hash(css)}.css`;
await writeFile(new URL('.'+jsPath,output),js);await writeFile(new URL('.'+cssPath,output),css);
let html=await read('beta/base-index.html');
html=html.replace('<html lang="en-IN">','<html lang="en-IN" data-journey-beta data-pocket-beta data-pocket-live data-theme="light">')
 .replace('width=device-width, initial-scale=1','width=device-width, initial-scale=1, viewport-fit=cover')
 .replace('<meta name="theme-color" content="#121e24" />','<meta name="theme-color" content="#eaf2f7" />')
 .replace(/\s*<link\s+rel="(?:stylesheet|modulepreload)"\s+href="[^\"]+"\s*\/?\s*>/g,'')
 .replace('<script type="module" src="/js/app.js" data-app-entry></script>',`<link rel="stylesheet" href="${cssPath}"><script type="module" src="${jsPath}" data-app-entry></script>`)
 .replace('<meta name="apple-mobile-web-app-title" content="elsewhere" />','<meta name="apple-mobile-web-app-title" content="elsewhere" /><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />');
await writeFile(new URL('index.html',output),html);
// The legacy static Connections entry otherwise wins over the SPA rewrite on refresh.
await writeFile(new URL('connections.html',output),html);
const theme=await read('public/js/theme.js');await writeFile(new URL('js/theme.js',output),theme);
const manifest=JSON.parse(await read('public/manifest.webmanifest'));manifest.background_color='#eaf2f7';manifest.theme_color='#eaf2f7';
await writeFile(new URL('manifest.webmanifest',output),JSON.stringify(manifest,null,2)+'\n');
let sw=await read('beta/base-sw.js');sw=sw.replace(/const CACHE = "[^"]+";/,`const CACHE = "elsewhere-shell-pocket-${hash(js+css+theme)}";`).replace('const SHELL = [',`const SHELL = [\n  ${JSON.stringify(jsPath)},\n  ${JSON.stringify(cssPath)},\n  "/beta-assets/home-islands-mobile.webp",\n  "/beta-assets/home-islands-wide.webp",\n  "/beta-assets/assets/islands-small.jpg",\n  "/beta-assets/assets/himalayan-morning-small.jpg",\n  "/beta-assets/assets/heritage-morning-small.jpg",`);
await writeFile(new URL('sw.js',output),sw);
await mkdir(new URL('legal/',output),{recursive:true});
await writeFile(new URL('legal/privacy.html',output),await read('public/legal/privacy.html'));
const paths=['/index.html','/connections.html','/js/theme.js','/manifest.webmanifest','/sw.js','/legal/privacy.html',jsPath,cssPath];
const files=await Promise.all(paths.map(async path=>({path,source:fileURLToPath(new URL('.'+path,output)),sha256:createHash('sha256').update(await readFile(new URL('.'+path,output))).digest('hex')})));
const release={version:'pocket-live-v1',createdAt:new Date().toISOString(),files,jsPath,cssPath};
await writeFile(new URL('release.json',output),JSON.stringify(release,null,2)+'\n');
// Keep the standard Hosting directory deployable; immutable generated assets
// are also mirrored in the guarded candidate for exact-byte verification.
await mkdir(new URL('public/pocket-assets/',root),{recursive:true});
for(const file of files)await writeFile(new URL('public'+file.path,root),await readFile(file.source));
console.log(JSON.stringify({publicRelease:true,javascriptBytes:Buffer.byteLength(js),cssBytes:Buffer.byteLength(css),jsPath,cssPath,files:paths}));
