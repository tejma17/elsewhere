// Release assets are sent only after a verified website session passes the existing owner RPC.
export function createJourneyBetaHandler({supabaseUrl,publishableKey,payload,fetchImpl=fetch,allowedOrigins=['https://elsewhere.web.app','https://plantrips.firebaseapp.com']}){
 const origins=new Set(allowedOrigins),base=String(supabaseUrl||'').replace(/\/$/,'');
 return async request=>{
  const origin=request.headers.get('Origin'),headers={'Cache-Control':'private, no-store, max-age=0','Pragma':'no-cache','X-Content-Type-Options':'nosniff','Content-Type':'application/json','Vary':'Origin'};
  if(origin&&origins.has(origin))Object.assign(headers,{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'});
  const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers});
  if(origin&&!origins.has(origin))return reply(403,{message:'The beta is available only on elsewhere.'});
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(request.method!=='POST')return reply(405,{message:'Open the beta on elsewhere to continue.'});
  const authorization=request.headers.get('Authorization')||'';
  if(!/^Bearer [A-Za-z0-9._-]{20,}$/.test(authorization))return reply(401,{message:'Sign in to open the beta.'});
  if(!base||!publishableKey||!payload)return reply(503,{message:'The beta is temporarily unavailable. Please try again later.'});
  try{
   const authHeaders={apikey:publishableKey,Authorization:authorization,'Content-Type':'application/json'};
   const account=await fetchImpl(base+'/auth/v1/user',{headers:authHeaders,signal:AbortSignal.timeout(10000)});
   if(!account.ok)return reply(account.status>=500?503:401,{message:'Please sign in again to continue.'});
   const user=await account.json();if(!user?.id)return reply(401,{message:'Please sign in again to continue.'});
   const owner=await fetchImpl(base+'/rest/v1/rpc/ew_usage_owner',{method:'POST',headers:authHeaders,body:'{}',signal:AbortSignal.timeout(10000)});
   if(!owner.ok)return reply(owner.status>=500?503:403,{message:owner.status>=500?'Access could not be checked. Please retry.':'This beta is restricted to the site owner.'});
   if(await owner.json()!==true)return reply(403,{message:'This beta is restricted to the site owner.'});
   return reply(200,payload);
  }catch{return reply(503,{message:'Access could not be checked. Check your connection and retry.'});}
 };
}
