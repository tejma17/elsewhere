import { config } from '/config.js';
import { extractDocumentText } from './document-text.js';
import { friendlyMessage } from './errors.js';

const byId=id=>document.getElementById(id),params=new URLSearchParams(location.search);
const status=byId('reader-status'),progress=byId('reader-progress'),retry=byId('reader-retry'),cancel=byId('reader-cancel');
const endpoint=`${config.supabaseUrl}/functions/v1/document-read`;
try{document.documentElement.dataset.theme=localStorage.getItem('elsewhere-theme')==='light'?'light':'dark';}catch{}
let context,controller,store,timeout;
try{
  if(location.hash){context=JSON.parse(decodeURIComponent(location.hash.slice(1)));history.replaceState(null,'',location.pathname+location.search);}
}catch{context=null;}
const notify=(state)=>{if(window.parent!==window)window.parent.postMessage({type:'elsewhere-document-read',document_id:context?.document_id,status:state},'*');};
async function request(action,body){
  const response=await fetch(`${endpoint}?action=${action}`,{method:'POST',headers:{Authorization:`Bearer ${context.read_token}`,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,signal:controller.signal,credentials:'omit',redirect:'error'});
  if(!response.ok){const data=await response.json().catch(()=>({}));throw new Error(friendlyMessage(data.message||'The document could not be opened. Try again.'));}
  return response;
}
async function prepare(){
  controller=new AbortController();timeout=setTimeout(()=>controller.abort('timeout'),180000);
  retry.hidden=true;cancel.hidden=false;progress.hidden=false;byId('reader-preview').hidden=true;byId('reader-warning').textContent='';
  try{
    if(!context?.read_token){
      const {RemoteStore}=await import('./store.js');store=await new RemoteStore().init();
      if(!store.user){
        status.textContent='Sign in with your trip account to read this shared document.';progress.hidden=true;cancel.hidden=true;
        const signin=byId('reader-signin');signin.hidden=false;signin.onclick=async()=>{sessionStorage.setItem('elsewhere-return',location.pathname+location.search);await store.signIn();};return;
      }
      const trip=params.get('trip'),id=params.get('document');
      if(!/^[0-9a-f-]{36}$/i.test(trip||'')||!/^[0-9a-f-]{36}$/i.test(id||''))throw new Error('Open the document reader link from your AI.');
      const {data,error}=await store.client.rpc('ew_begin_document_read',{p_trip:trip,p_document:id});
      if(error)throw new Error(friendlyMessage(error));context={...data,trip_id:trip};
    }
    byId('reader-filename').textContent=context.filename||'Shared document';
    byId('reader-trip').href=`/trips/${encodeURIComponent(context.trip_id)}`;
    status.textContent='Retrieving the document from Google Drive…';
    const response=await request('download');
    if(Number(response.headers.get('content-length'))>10485760)throw new Error('This document is larger than the 10 MB limit.');
    const reader=response.body.getReader(),chunks=[];let size=0;
    for(;;){const{done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>10485760){await reader.cancel();throw new Error('This document is larger than the 10 MB limit.');}chunks.push(value);}
    const file=new File(chunks,context.filename,{type:context.mime});
    const result=await extractDocumentText(file,{signal:controller.signal,onProgress:message=>status.textContent=message});
    if(controller.signal.aborted)throw new DOMException('Reading cancelled','AbortError');
    status.textContent='Saving text for your AI…';await request('save',result);
    status.textContent=result.text.trim()?'Text is ready. Your AI can now read this document.':'No readable text was found. Try a clearer image or an unlocked text-based PDF.';
    byId('reader-warning').textContent=[result.truncated?'Only part of this document was processed. Split large documents to read the rest.':'',result.method.includes('ocr')?'Check names, dates, amounts and booking references against the original; image recognition can make mistakes.':''].filter(Boolean).join(' ');
    const preview=byId('reader-preview');preview.textContent=result.text.slice(0,12000);preview.hidden=!result.text.trim();
    notify('ready');
  }catch(error){
    status.textContent=controller.signal.aborted?(controller.signal.reason==='timeout'?'Reading took too long. Try again or use a smaller document.':'Reading cancelled. The original document is unchanged.'):friendlyMessage(error);
    // A new browser session can obtain a fresh capability; an inline expired
    // session must be reopened through read_trip_document.
    if(store)context=null;
    retry.hidden=false;notify('failed');
  }finally{clearTimeout(timeout);cancel.hidden=true;progress.hidden=true;}
}
cancel.onclick=()=>controller?.abort();retry.onclick=()=>{void prepare();};
window.addEventListener('pagehide',()=>controller?.abort(),{once:true});
void prepare();
