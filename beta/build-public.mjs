// Public URL adaptation is confined to presentation modules. The canonical
// controller, store, database RPCs and permission checks remain the same code.
export function publicPocketSource(source,filename) {
 const name=filename.replaceAll('\\','/').split('/').pop();
 if(name==='app.js')return source
  .replace('if (false && "serviceWorker" in navigator)','if ("serviceWorker" in navigator)')
  .replaceAll("'/beta/trips/'","'/trips/'");
 if(!['views.js','pocket-shell.js','connections.js','trip-notifications.js'].includes(name))return source;
 return source
  .replace("'/beta'+(target.pathname==='/'?'':target.pathname)",'target.pathname')
  .replaceAll("/beta${href==='/'?'':href}",'${href}')
  .replaceAll("/beta${url==='/'?'':url}",'${url}')
  .replaceAll('/beta${activityLink(item)}','${activityLink(item)}')
  .replace(/(["'`])\/beta\//g,'$1/')
  .replaceAll("'/beta'","'/'").replaceAll('"/beta"','"/"')
  .replace('<span class="beta-label">Beta</span>','')
  .replace('<a href="/">Exit beta</a>','')
  .replace('<a href="/">${row(\'external\',\'Current website\')}</a>','');
}
