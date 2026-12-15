import {createOAuth,body} from './oauth.mjs';
import {createExpenseService} from './service.mjs';
import {registerTools,instructions} from './tools.mjs';
import {connectorIcon} from './branding.mjs';
import {createShortcutRoutes} from './shortcuts.mjs';
import {createInvitationCodeRoutes} from './invitation-codes.mjs';
import {createAIBetaRoutes} from './ai-beta.mjs';
export function createSharepennyMcp({config,createMcpHandler,McpServer,z,fetcher=fetch}){
  const oauth=createOAuth(config,fetcher),site=new URL(config.siteUrl).origin;
  const shortcuts=createShortcutRoutes({oauth,siteUrl:site}),invitationCodes=createInvitationCodeRoutes({oauth,readBody:body});
  const aiBetaRoutes=createAIBetaRoutes({oauth,config,fetcher,createService:createExpenseService,readBody:body});
  const origins=new Set([site,...(config.origins||[])]);
  const json=(value,status,headers={})=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}});
  return async request=>{
    const origin=request.headers.get('origin'),url=new URL(request.url),marker='/sharepenny-mcp',start=url.pathname.indexOf(marker),path=start>=0?url.pathname.slice(start+marker.length)||'/':url.pathname;
    const cors=origin&&origins.has(origin)?{'Access-Control-Allow-Origin':origin,'Vary':'Origin','Access-Control-Allow-Methods':'GET,POST,DELETE,OPTIONS','Access-Control-Allow-Headers':'Authorization,Content-Type,Accept,MCP-Protocol-Version,MCP-Session-Id','Access-Control-Expose-Headers':'WWW-Authenticate,MCP-Session-Id'}:{};
    if(origin&&!origins.has(origin))return json({error:'This origin cannot access Sharepenny MCP.'},403);
    if(request.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
    try{
      if(!config.serviceKey||!config.firebaseKey||!config.encryptionKey)return json({error:'The Sharepenny connector is not configured.'},503,cors);
      let response=await oauth.route(request,path);
      if(!response)response=await aiBetaRoutes(request,path);
      if(!response)response=await shortcuts(request,path);
      if(!response)response=await invitationCodes(request,path);
      if(!response&&path==='/health'&&request.method==='GET')response=json({name:'Sharepenny',version:'1.2.0',transport:'streamable-http',authentication:'oauth2.1',progress:true,logging:true},200);
      if(!response&&path!=='/'&&path!=='/mcp')return json({error:'Not found.'},404,cors);
      if(!response){
        if(!['GET','POST','DELETE'].includes(request.method))return json({error:'Use Streamable HTTP.'},405,cors);
        const context=await oauth.authenticate(request),service=progress=>createExpenseService({...context,siteUrl:site,progress});
        let req=request;if(request.method==='POST'){if(!(request.headers.get('content-type')||'').includes('application/json'))return json({error:'Use application/json.'},415,cors);req=new Request(request.url,{method:'POST',headers:request.headers,body:await body(request),signal:request.signal});}
        const handler=createMcpHandler(()=>{const server=new McpServer({name:'Sharepenny',title:'Sharepenny',version:'1.2.0',websiteUrl:site,icons:[connectorIcon]},{instructions,capabilities:{logging:{}}});registerTools(server,z,service,context.scope,{moneyTools:context.moneyTools===true});return server;},{responseMode:'auto',keepAliveMs:10000});
        response=await handler.fetch(req);
      }
      const headers=new Headers(response.headers);headers.set('Cache-Control','no-store, no-transform');if((headers.get('Content-Type')||'').includes('text/event-stream'))headers.set('X-Accel-Buffering','no');headers.set('Referrer-Policy','no-referrer');headers.set('X-Content-Type-Options','nosniff');for(const [name,value] of Object.entries(cors))headers.set(name,value);return new Response(response.body,{status:response.status,headers});
    }catch(error){const status=error.status||503,description=error.status?error.message:'The connector could not finish. Check operation status before retrying a change.';return json({error:status===503?'temporarily_unavailable':error.code||'invalid_request',error_description:description,...(path.startsWith('/shortcuts/')?{saved:false,message:description}:{})},status,{...cors,...(status===401?oauth.challengeHeaders():{})});}
  };
}
