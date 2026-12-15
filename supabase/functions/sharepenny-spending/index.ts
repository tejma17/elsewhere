import {createConnectedSpendingHandler,createSwiggyProvider} from './handler.mjs';
import {connectedSpendingStore} from './store.mjs';
const supabaseUrl=Deno.env.get('SUPABASE_URL')||'',site='https://sharepenny.web.app';
const publicApiUrl=supabaseUrl+'/functions/v1/sharepenny-spending';
const config={supabaseUrl,serviceKey:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),encryptionKey:Deno.env.get('SHAREPENNY_TOKEN_KEY')};
// Parked by the owner until Swiggy approves hosted access. No data is erased.
const CONNECTED_SPENDING_ENABLED=false;
const provider=createSwiggyProvider({redirectUri:publicApiUrl+'/callback'});
Deno.serve(request=>{
 if(!CONNECTED_SPENDING_ENABLED){
  const allowed=request.headers.get('origin')===site;
  const headers={'Content-Type':'application/json','Cache-Control':'no-store',...(allowed?{'Access-Control-Allow-Origin':site,'Access-Control-Allow-Headers':'authorization,content-type','Access-Control-Allow-Methods':'POST,OPTIONS','Vary':'Origin'}:{})};
  if(request.method==='OPTIONS')return new Response(null,{status:allowed?204:403,headers});
  return new Response(JSON.stringify({paused:true,error:'Connected spending is paused while hosted access is being approved.'}),{status:410,headers});
 }
 const store=connectedSpendingStore(config),url=new URL(request.url);
 const tail=url.pathname.replace(/^\/(?:functions\/v1\/)?sharepenny-spending/,'');
 const normalized=new Request(publicApiUrl+tail+url.search,request);
 return createConnectedSpendingHandler({origin:site,publicApiUrl,store,flowStore:store,provider,firebaseKey:Deno.env.get('SHAREPENNY_FIREBASE_KEY')})(normalized);
});
