import {boundedBody} from '../drive/handler.mjs';

const API='https://www.googleapis.com/drive/v3',UPLOAD='https://www.googleapis.com/upload/drive/v3/files';
const ID=/^[A-Za-z0-9_-]{8,200}$/;
const DOC='application/vnd.google-apps.document';
export class DocumentReadError extends Error{constructor(message,status=503){super(message);this.status=status;}}
const errorFor=status=>new DocumentReadError(status===429?'Google Drive is busy. Retry reading this document shortly.':status===401||status===403?'The uploader may need to reconnect Google Drive before this document can be read.':status===400?'Google Drive could not read this document. It may be password protected or damaged.':'The document could not be read just now. Try again.',status===429?429:status===400?422:503);

// Uses the uploader's existing drive.file permission. Only temporary Docs
// created for this read are deleted; the uploaded original is never changed.
export async function extractDriveText({response,document,accessToken,folderId},fetcher=fetch){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),45000);
  const signal=controller.signal,headers={Authorization:`Bearer ${accessToken}`};
  let temporary;
  const call=async(url,options={})=>{
    const res=await fetcher(url,{...options,headers:{...headers,...options.headers},signal,redirect:'error'});
    if(!res.ok){
      const error=await res.json().catch(()=>({})),reasons=(error.error?.errors||[]).map(item=>item.reason||'').join(' ');
      if(/quota|limit/i.test(reasons))throw new DocumentReadError('Google Drive has reached its storage or request allowance. Free some space or retry later; no paid upgrade is enabled.',429);
      throw errorFor(res.status);
    }
    return res;
  };
  try{
    // Recover app-created scratch files after a worker/network interruption.
    // Markers are private to our Google app; names alone never authorise removal.
    try{
      const cutoff=new Date(Date.now()-15*60*1000).toISOString();
      const q=`mimeType='${DOC}' and trashed=false and appProperties has { key='elsewhereReaderTemporary' and value='true' } and createdTime < '${cutoff}'`;
      const old=await (await call(`${API}/files?${new URLSearchParams({q,pageSize:'3',fields:'files(id,appProperties)'})}`)).json();
      for(const file of old.files||[])if(ID.test(file.id)&&file.appProperties?.elsewhereReaderTemporary==='true')await call(`${API}/files/${file.id}`,{method:'DELETE'});
    }catch{/* Best-effort housekeeping never prevents reading the requested file. */}
    const bytes=await boundedBody(response,10485760);
    if(!bytes.length)throw new DocumentReadError('This document is empty. Upload a readable copy.',422);
    const metadata={name:'elsewhere text reader (temporary)',mimeType:DOC,appProperties:{elsewhereReaderTemporary:'true',elsewhereReadDocument:document.id},...(ID.test(folderId||'')?{parents:[folderId]}:{})};
    const initiated=await call(`${UPLOAD}?uploadType=resumable&fields=id,mimeType,appProperties`,{method:'POST',headers:{'Content-Type':'application/json','X-Upload-Content-Type':document.mime,'X-Upload-Content-Length':String(bytes.length)},body:JSON.stringify(metadata)});
    const location=initiated.headers.get('location');
    let session;try{session=new URL(location);}catch{throw new DocumentReadError('Google Drive could not start reading this document. Retry shortly.');}
    if(session.origin!=='https://www.googleapis.com'||session.pathname!=='/upload/drive/v3/files'||session.searchParams.get('uploadType')!=='resumable'||session.username||session.password||session.hash)throw new DocumentReadError('The document conversion address could not be verified.');
    const file=await (await call(session.href,{method:'PUT',headers:{'Content-Type':document.mime},body:bytes})).json();
    if(!ID.test(file.id||'')||file.mimeType!==DOC||file.appProperties?.elsewhereReaderTemporary!=='true'||file.appProperties?.elsewhereReadDocument!==document.id)throw new DocumentReadError('The document conversion could not be verified. Retry shortly.');
    temporary=file.id;
    const exported=await call(`${API}/files/${temporary}/export?mimeType=text%2Fplain`);
    // Drive text exports are bounded; 200,000 characters are retained in cache.
    const content=await boundedBody(exported,10485760),text=new TextDecoder().decode(content).replace(/^\uFEFF/,'');
    return {text:text.slice(0,200000),method:'drive',pages:null,truncated:text.length>200000};
  }catch(error){
    if(error instanceof DocumentReadError)throw error;
    if(signal.aborted)throw new DocumentReadError('Background document reading took too long. Retry shortly; the original file is unchanged.',504);
    throw new DocumentReadError('The document could not be read just now. Retry shortly.');
  }finally{
    clearTimeout(timer);
    if(temporary){
      // Independent timeout: an aborted conversion must still remove its scratch file.
      const cleanup=new AbortController(),end=setTimeout(()=>cleanup.abort(),5000);
      try{await fetcher(`${API}/files/${temporary}`,{method:'DELETE',headers,signal:cleanup.signal,redirect:'error'});}catch{}finally{clearTimeout(end);}
    }
  }
}
