import { createDriveHandler, boundedBody } from "../drive/handler.mjs";
import {extractDriveText,DocumentReadError} from './drive-text.mjs';

export function createDocumentReadHandler(config, fetcher = fetch) {
  const headers = { "Content-Type":"application/json", "Cache-Control":"no-store", "Access-Control-Allow-Origin":"*", "X-Content-Type-Options":"nosniff" };
  const reply = (body, status=200) => new Response(JSON.stringify(body), { status, headers });
  return async request => {
    if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{...headers,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type'}});
    if(request.method!=='POST')return reply({message:'Open the document reader to continue.'},405);
    const token=(request.headers.get('authorization')||'').replace(/^Bearer /,'');
    if(!/^[a-f0-9]{64}$/.test(token))return reply({message:'This reader expired. Open the document again.'},401);
    const action=new URL(request.url).searchParams.get('action');
    if(!['download','save','prepare'].includes(action))return reply({message:'Choose a valid document reader action.'},400);
    const rpc=async(action,data={})=>{
      const response=await fetcher(`${config.supabaseUrl}/rest/v1/rpc/ew_document_read_service`,{
        method:'POST',headers:{Authorization:`Bearer ${config.serviceKey}`,apikey:config.serviceKey,'Content-Type':'application/json'},
        body:JSON.stringify({p_token:token,p_action:action,p_data:data}),
      });
      if(!response.ok)throw new Error('Reader unavailable');
      return response.json();
    };
    try {
      const authorised=await rpc('authorize');
      if(action==='download'||action==='prepare'){
        // Only this gateway can provide the download identity. The Drive handler
        // still checks the actor's file access and the original file type/size.
        const drive=createDriveHandler(config,fetcher,{authenticateDownload:async()=>({document_id:authorised.document_id,user:{id:authorised.user_id,identities:[{provider:'google',id:'document-reader'}]}}),...(action==='prepare'?{transformDownload:async file=>{
          try{const text=await extractDriveText(file,fetcher);return reply(await rpc('save',text));}
          catch(error){return reply({message:error instanceof DocumentReadError?error.message:'The document changed or access is no longer available. Retry the read from your AI.'},error instanceof DocumentReadError?error.status:409);}
        }}:{})});
        return await drive(request);
      }
      if(!(request.headers.get('content-type')||'').includes('application/json'))return reply({message:'The document text could not be saved. Try again.'},415);
      const bytes=await boundedBody(request,1250000),data=JSON.parse(new TextDecoder().decode(bytes));
      return reply(await rpc('save',data));
    } catch {
      return reply({message:'This reader expired, the file changed, or trip access is no longer available. Open the document again to retry.'},409);
    }
  };
}
