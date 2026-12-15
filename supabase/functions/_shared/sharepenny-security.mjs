// Server-only safeguards. Do not trust Origin, caller-supplied UIDs or browser
// flags as authorization; callers still authenticate and check membership.
export class RequestError extends Error {
  constructor(message,status){super(message);this.status=status;}
}

export async function readBoundedJson(request,limit=24000){
  if(Number(request.headers.get('content-length')||0)>limit)throw new RequestError('Request too large.',413);
  const reader=request.body?.getReader(),decoder=new TextDecoder();let size=0,raw='';
  if(reader)try{
    while(true){
      const {value,done}=await reader.read();if(done)break;
      size+=value.byteLength;if(size>limit)throw new RequestError('Request too large.',413);
      raw+=decoder.decode(value,{stream:true});
    }
    raw+=decoder.decode();
  }finally{await reader.cancel();}
  let input;try{input=JSON.parse(raw);}catch{throw new RequestError('Use a valid JSON request.',400);}
  if(!input||typeof input!=='object'||Array.isArray(input))throw new RequestError('Use a valid JSON request.',400);
  return input;
}

// Use the existing service-only atomic counter. Store a hash of the authenticated
// account and minute, never an IP, email, ID token or raw account identifier.
export async function accountRateLimit(config,fetcher,namespace,uid,limit,now=Date.now()){
  const bytes=new TextEncoder().encode(`${namespace}:${uid}:${Math.floor(now/60000)}`);
  const key=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  const response=await fetcher(config.supabaseUrl+'/rest/v1/rpc/sp_mcp_store',{
    method:'POST',signal:AbortSignal.timeout(10000),
    headers:{apikey:config.serviceKey,Authorization:'Bearer '+config.serviceKey,'Content-Type':'application/json'},
    body:JSON.stringify({p_action:'throttle',p_kind:'',p_key:key,p_data:{limit}})
  });
  if(!response.ok)throw new RequestError('Please try again shortly.',503);
  const result=await response.json();
  if(result.allowed!==true)throw new RequestError('Too many requests. Please wait a minute.',429);
}
