export const homeTripDocumentsAction = ({action,id,page,owner,user,featured,preload,dialogs,open}) => `if(${action}==='home-trip-documents'){
    if(${page}()!=="dashboard"||${owner}!==${user}?.id)return;
    const row=${featured}.find(row=>row.trip.id===${id});
    if(!row)return;
    const account=${owner};
    await ${open}({dialogs:${dialogs},trip:row.trip,snapshot:row.snapshot,load:async()=>{
      const plan=await ${preload}.warm(row.trip);
      const current=${featured}.find(row=>row.trip.id===${id});
      if(!current||${page}()!=="dashboard"||${owner}!==account||${user}?.id!==account)return null;
      if(!current.snapshot||current.snapshot._pocketPartial)current.snapshot=plan||current.snapshot;
      return current.snapshot;
    }});
    return;
  }`;

// The same focus request works for a warm day preview and a complete snapshot.
export function betaHomeAgendaSource(source,modulePath){
 const replace=(before,after)=>{if(source.split(before).length!==2)throw Error('Home agenda controller needs review: '+before.slice(0,80));source=source.replace(before,after);};
 source=`import {prepareHomeAgendaFocus,queueHomeAgendaFocus,openHomeTripDocuments} from ${JSON.stringify(modulePath)};\n`+source;
 replace('function render() {','function render() {\n  const homeAgendaFocus=prepareHomeAgendaFocus(snapshot||betaOpeningPreview,state);');
 replace('  restoreBetaShell(app,betaShell);','  restoreBetaShell(app,betaShell);\n  queueHomeAgendaFocus(app,homeAgendaFocus,{replace:url=>betaReplace(history.state,"",url)});');
 const docs=homeTripDocumentsAction({action:'action',id:'id',page:'page',owner:'featuredOwner',user:'store.user',featured:'featuredTrips',preload:'betaTripPreload',dialogs:'dialogs',open:'openHomeTripDocuments'});
 replace('    if (!store) return;','    if (!store) return;\n    '+docs);
 return source;
}
