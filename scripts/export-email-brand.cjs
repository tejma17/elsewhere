// Development-only export of the existing site logo + Sora wordmark for email clients.
// Generated PNGs are static assets; production has no browser/build dependency.
const {readFile,writeFile,unlink,mkdir}=require('node:fs/promises');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const root=path.resolve(__dirname,'..'),assets=path.join(root,'public/assets');
 const svg=await readFile(path.join(assets,'waypoint.svg'),'utf8');
 const directory=path.join(root,'output/activity-email');await mkdir(directory,{recursive:true});
 const fixture=path.join(directory,'brand-export.html');
 const font=pathToFileURL(path.join(assets,'fonts/sora-variable.ttf')).href;
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN,headless:true});
 try{
  for(const [theme,ink] of [['light','#233b3a'],['dark','#edf4f1']]){
   await writeFile(fixture,`<!doctype html><html><head><style>@font-face{font-family:Sora;src:url("${font}");font-weight:100 800}html,body{margin:0;background:transparent}.brand{width:204px;height:40px;display:flex;align-items:center;gap:10px;color:${ink};font:600 25px/1.2 Sora,"Avenir Next",sans-serif;letter-spacing:-1px}.brand svg{width:34px;height:34px;flex:none}</style></head><body><div class="brand">${svg}<span>elsewhere</span></div></body></html>`);
   const page=await browser.newPage({viewport:{width:230,height:60},deviceScaleFactor:3});
   await page.goto(pathToFileURL(fixture).href);await page.evaluate(()=>document.fonts.ready);
   await page.locator('.brand').screenshot({path:path.join(assets,`email-brand-${theme}.png`),omitBackground:true});await page.close();
  }
 }finally{await browser.close();await unlink(fixture).catch(()=>{});}
 console.log('Exported email wordmarks from waypoint.svg and the site Sora font.');
})().catch(error=>{console.error(error);process.exitCode=1;});
