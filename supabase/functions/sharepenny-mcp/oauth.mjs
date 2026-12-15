import {tokenCipher} from '../drive/handler.mjs';
import {firestore,ApiError,insist} from './firestore.mjs';
import {createInvitationCodes} from './invitation-codes.mjs';
import {createNotificationBridge} from './notification-bridge.mjs';
import {createUsageBridge,usageProvider} from '../sharepenny-metrics/bridge.mjs';
import {createAIBeta,isAIBetaUser,tokenBetaUser,aiPlatform} from './ai-beta.mjs';
const SCOPES=['read','write','admin'];
export const randomToken=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');
export const hash=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),n=>n.toString(16).padStart(2,'0')).join('');
const challenge=async value=>btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const scopes=value=>{const selected=Array.isArray(value)?value:String(value||'read write admin').split(' ');insist(selected.includes('read')&&selected.every(s=>SCOPES.includes(s)),'Choose valid connector permissions.');return [...new Set(selected)];};
const redirectUri=value=>{let url;try{url=new URL(value);}catch{throw new ApiError('Use a valid OAuth redirect URI.');}insist(!url.hash&&!url.username&&!url.password&&value.length<2048&&(url.protocol==='https:'||url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname)),'Use HTTPS or a loopback redirect URI.');return value;};
// Display-only fallback from the token returned by Firebase's refresh endpoint.
// Authorization still uses the validated connection UID and Firestore rules.
const tokenName=token=>{try{const encoded=token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'),claims=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))));return typeof claims.name==='string'&&claims.name.trim()?claims.name.trim().slice(0,50):'You';}catch{return 'You';}};
const tokenMoneyTools=token=>{try{const claims=JSON.parse(atob(token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));return claims.email_verified===true&&claims.email?.toLowerCase()==='tejasmane1710@gmail.com'&&claims.firebase?.sign_in_provider==='google.com';}catch{return false;}};
export async function body(request,max=350000){insist(Number(request.headers.get('content-length')||0)<=max,'The request is too large.',413);const reader=request.body?.getReader(),chunks=[];let size=0;if(reader)for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){await reader.cancel();throw new ApiError('The request is too large.',413);}chunks.push(value);}const all=new Uint8Array(size);let offset=0;for(const chunk of chunks){all.set(chunk,offset);offset+=chunk.length;}return new TextDecoder().decode(all);}
export function createOAuth(config,fetcher=fetch){
  const resource=config.resourceUrl.replace(/\/$/,''),site=new URL(config.siteUrl).origin,issuer=site,cache=new Map();
  const json=(value,status=200,headers={})=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','Referrer-Policy':'no-referrer',...headers}});
  async function store(action,kind='',key='',data={}){const res=await fetcher(config.supabaseUrl+'/rest/v1/rpc/sp_mcp_store',{method:'POST',signal:AbortSignal.timeout(15000),headers:{apikey:config.serviceKey,Authorization:'Bearer '+config.serviceKey,'Content-Type':'application/json'},body:JSON.stringify({p_action:action,p_kind:kind,p_key:key,p_data:data})});insist(res.ok,'The Sharepenny connector is temporarily unavailable.',503,'storage');return res.json();}
  const put=(kind,key,value,seconds)=>store('put',kind,key,{value,expires_at:new Date(Date.now()+seconds*1000).toISOString()});
  async function throttle(key,limit){const bucket=Math.floor(Date.now()/60000),result=await store('throttle','',await hash(key+':'+bucket),{limit});insist(result.allowed,'Too many connector requests. Please wait a minute.',429,'rate_limit');}
  const invitationCodes=createInvitationCodes({store,throttle,hash,encryptionKey:config.encryptionKey,siteUrl:site});
  async function refresh(token){const res=await fetcher('https://securetoken.googleapis.com/v1/token?key='+encodeURIComponent(config.firebaseKey),{method:'POST',signal:AbortSignal.timeout(15000),headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'refresh_token',refresh_token:token})});const value=await res.json();insist(res.ok&&value.id_token&&value.user_id,'Reconnect Sharepenny with Google to continue.',401,'connection');return value;}
  async function browserUser(request,allowAnonymous=false){insist(request.headers.get('origin')===site,'Finish this action in Sharepenny.',403);const token=(request.headers.get('authorization')||'').match(/^Bearer (.{20,16000})$/i)?.[1];insist(token,allowAnonymous?'Open the invitation again to continue.':'Sign in to Sharepenny with Google.',401);const res=await fetcher('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key='+encodeURIComponent(config.firebaseKey),{method:'POST',signal:AbortSignal.timeout(15000),headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken:token})});const user=(await res.json()).users?.[0];insist(res.ok&&user&&!user.disabled&&(allowAnonymous||user.providerUserInfo?.some(p=>p.providerId==='google.com')),allowAnonymous?'Open the invitation again to continue.':'Sign in to Sharepenny with Google.',401);return user;}
  async function clientAuth(request,form){let client_id=form.get('client_id'),secret=form.get('client_secret');const basic=request.headers.get('authorization');if(basic?.startsWith('Basic ')){try{const pair=atob(basic.slice(6)),index=pair.indexOf(':');client_id=decodeURIComponent(pair.slice(0,index));secret=decodeURIComponent(pair.slice(index+1));}catch{throw new ApiError('Invalid OAuth client.',401,'invalid_client');}}
    const client=await store('get','client',String(client_id||''));insist(client,'Invalid OAuth client.',401,'invalid_client');if(client.method!=='none')insist(secret&&await hash(secret)===client.secret_hash,'Invalid OAuth client.',401,'invalid_client');return {...client,client_id};}
  const metadata={issuer,authorization_endpoint:resource+'/authorize',token_endpoint:resource+'/token',registration_endpoint:resource+'/register',revocation_endpoint:resource+'/revoke',response_types_supported:['code'],grant_types_supported:['authorization_code','refresh_token'],code_challenge_methods_supported:['S256'],token_endpoint_auth_methods_supported:['none','client_secret_post','client_secret_basic'],scopes_supported:SCOPES,authorization_response_iss_parameter_supported:true};
  async function route(request,path){
    const url=new URL(request.url);
    if(request.method==='GET'&&['/.well-known/oauth-authorization-server','/oauth-authorization-server'].includes(path))return json(metadata);
    if(request.method==='GET'&&['/.well-known/oauth-protected-resource','/oauth-protected-resource'].includes(path))return json({resource,authorization_servers:[issuer],scopes_supported:SCOPES,resource_name:'Sharepenny',resource_documentation:site+'/ai-connections',resource_policy_uri:site+'/privacy',resource_tos_uri:site+'/terms'});
    if(path==='/register'&&request.method==='POST'){
      await throttle('register-global',120);await throttle('register:'+request.headers.get('x-forwarded-for'),15);
      let input;try{input=JSON.parse(await body(request,16000));}catch{throw new ApiError('Send valid client metadata.');}
      insist(typeof input.client_name==='string'&&input.client_name.trim().length>0&&input.client_name.length<=100&&Array.isArray(input.redirect_uris)&&input.redirect_uris.length>0&&input.redirect_uris.length<=10,'Supply a client name and its exact redirect URIs.');
      const method=input.token_endpoint_auth_method||'none';insist(['none','client_secret_post','client_secret_basic'].includes(method),'Unsupported OAuth client authentication method.');
      insist(!input.grant_types||input.grant_types.every(g=>['authorization_code','refresh_token'].includes(g)),'Only authorization-code and refresh-token grants are supported.');
      const client_id=randomToken(),secret=method==='none'?null:randomToken(),redirect_uris=input.redirect_uris.map(redirectUri);
      await put('client',client_id,{name:input.client_name.trim(),redirect_uris,method,...(secret?{secret_hash:await hash(secret)}:{})},604800);
      return json({client_id,client_id_issued_at:Math.floor(Date.now()/1000),client_name:input.client_name.trim(),redirect_uris,token_endpoint_auth_method:method,grant_types:['authorization_code','refresh_token'],response_types:['code'],...(secret?{client_secret:secret,client_secret_expires_at:0}:{})},201);
    }
    if(path==='/authorize'&&request.method==='GET'){
      await throttle('authorize-global',600);const p=url.searchParams,client=await store('get','client',p.get('client_id')||'');insist(client&&client.redirect_uris.includes(p.get('redirect_uri')),'This client or redirect URI is not registered.');
      insist(p.get('response_type')==='code'&&p.get('code_challenge_method')==='S256'&&/^[A-Za-z0-9_-]{43}$/.test(p.get('code_challenge')||'')&&p.get('resource')===resource&&p.get('state')?.length>0&&p.get('state').length<=2048,'Use authorization code, S256 PKCE, state and the exact Sharepenny resource URL.');
      const key=randomToken();await put('request',key,{client_id:client.id,client_name:client.name,redirect_uri:p.get('redirect_uri'),resource,scope:scopes(p.get('scope')),challenge:p.get('code_challenge'),state:p.get('state')},600);
      return new Response(null,{status:302,headers:{Location:site+'/ai/authorize?request='+key,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
    }
    if(path==='/approval'&&request.method==='GET'){
      const pending=await store('get','request',url.searchParams.get('request')||'');insist(pending&&!pending.used,'This request expired. Start the connection again.',404);return json({name:pending.client_name,scope:pending.scope,callback_origin:new URL(pending.redirect_uri).origin,expires_at:pending.expires_at});
    }
    if(path==='/approval'&&request.method==='POST'){
      const user=await browserUser(request);await throttle('approve:'+user.localId,10);const input=JSON.parse(await body(request,24000));insist(typeof input.refresh_token==='string'&&input.refresh_token.length<16000,'Reconnect your Google account.');
      const pending=await store('get','request',String(input.request||''));insist(pending&&!pending.used,'This connection request expired.',400);const selected=scopes(input.scope);insist(selected.every(s=>pending.scope.includes(s)),'You cannot grant permissions the AI did not request.');
      const proof=await refresh(input.refresh_token);insist(proof.user_id===user.localId,'Use the same Google account for this connection.',401);
      const connection=randomToken(),code=randomToken(),cipher=await tokenCipher(config.encryptionKey,'sharepenny-mcp:'+connection+':'+user.localId,proof.refresh_token||input.refresh_token);
      const result=await store('approve','',input.request,{uid:user.localId,scope:selected,connection,code_hash:await hash(code),cipher});insist(!result.error,'This connection expired. Start again.');
      const back=new URL(result.redirect_uri);back.searchParams.set('code',code);back.searchParams.set('state',result.state);back.searchParams.set('iss',issuer);return json({redirect:back.href});
    }
    if(path==='/deny'&&request.method==='POST'){
      insist(request.headers.get('origin')===site,'Use Sharepenny.',403);const input=JSON.parse(await body(request,4000)),pending=await store('deny','',String(input.request||''));insist(pending&&!pending.used,'This request expired.');const back=new URL(pending.redirect_uri);back.searchParams.set('error','access_denied');back.searchParams.set('state',pending.state);back.searchParams.set('iss',issuer);return json({redirect:back.href});
    }
    if(path==='/token'&&request.method==='POST'){
      const form=new URLSearchParams(await body(request,16000)),client=await clientAuth(request,form);await throttle('token:'+client.client_id,60);insist(form.get('resource')===resource,'The token resource must match this Sharepenny connector.',400,'invalid_target');
      const grant=form.get('grant_type'),isCode=grant==='authorization_code';insist(isCode||grant==='refresh_token','Unsupported OAuth grant.',400,'unsupported_grant_type');
      const raw=form.get(isCode?'code':'refresh_token');insist(/^[a-f0-9]{64}$/.test(raw||''),'This authorization grant is invalid.',400,'invalid_grant');let proof;
      if(isCode){const verifier=form.get('code_verifier');insist(/^[A-Za-z0-9._~-]{43,128}$/.test(verifier||''),'PKCE verification is required.',400,'invalid_grant');proof=await challenge(verifier);}
      const access=randomToken(),refresh_token=randomToken(),result=await store('exchange',isCode?'code':'refresh',await hash(raw),{client_id:client.client_id,resource,redirect_uri:form.get('redirect_uri'),challenge:proof,access_hash:await hash(access),refresh_hash:await hash(refresh_token)});
      insist(!result.error,'The authorization grant expired or was already used. Reconnect Sharepenny.',400,'invalid_grant');return json({access_token:access,refresh_token,token_type:'Bearer',expires_in:900,scope:result.scope.join(' '),resource});
    }
    if(path==='/revoke'&&request.method==='POST'){
      const form=new URLSearchParams(await body(request,16000)),client=await clientAuth(request,form);await store('revoke_token','',await hash(form.get('token')||''),{client_id:client.client_id});return new Response(null,{status:200,headers:{'Cache-Control':'no-store'}});
    }
    if(path==='/connections'&&request.method==='GET'){const user=await browserUser(request);return json({connections:await store('connections','',user.localId)});}
    if(path==='/connections/revoke'&&request.method==='POST'){const user=await browserUser(request),input=JSON.parse(await body(request,4000));await store('revoke','',String(input.id||''),{uid:user.localId});cache.delete(input.id);return json({revoked:true});}
    return null;
  }
  async function authenticate(request){
    const raw=(request.headers.get('authorization')||'').match(/^Bearer ([a-f0-9]{64})$/i)?.[1];insist(raw,'Connect Sharepenny to this AI to continue.',401,'unauthorized');
    const connection=await store('authenticate','',await hash(raw));insist(connection&&connection.resource===resource&&connection.scope.includes('read'),'Reconnect Sharepenny to this AI.',401,'unauthorized');await throttle('mcp:'+connection.id,120);
    return contextFor(connection,{userAgent:request.headers.get('user-agent')||''});
  }
  async function contextFor(connection,client={}){
    let session=cache.get(connection.id);
    if(!session||session.until<Date.now()||session.cipher!==connection.cipher){const refreshToken=await tokenCipher(config.encryptionKey,'sharepenny-mcp:'+connection.id+':'+connection.uid,connection.cipher,true),value=await refresh(refreshToken);insist(value.user_id===connection.uid,'Reconnect the same Sharepenny account.',401);
      let cipher=connection.cipher;if(value.refresh_token&&value.refresh_token!==refreshToken){cipher=await tokenCipher(config.encryptionKey,'sharepenny-mcp:'+connection.id+':'+connection.uid,value.refresh_token);await store('rotate_firebase','',connection.id,{previous:connection.cipher,cipher});}session={token:value.id_token,name:tokenName(value.id_token),cipher,until:Date.now()+120000};if(cache.size>200)cache.clear();cache.set(connection.id,session);}
    const db=firestore(config.firebaseProject,session.token,fetcher),invitationContext={uid:connection.uid,db};
    const platform=aiPlatform({clientName:connection.client_name,userAgent:client.userAgent});
    const aiBeta=createAIBeta({enabled:connection.type!=='shortcut'&&tokenBetaUser(session.token),config,uid:connection.uid,name:session.name,connection,db,fetcher,platform});
    return {uid:connection.uid,name:session.name,scope:connection.scope,moneyTools:tokenMoneyTools(session.token),db,aiBeta,usage:createUsageBridge(config,connection.uid,connection.type==='shortcut'?'siri':'mcp',connection.type==='shortcut'?'Siri':usageProvider(connection.client_name),fetcher),notifications:createNotificationBridge(config,connection.uid,fetcher,connection.type==='shortcut'?'siri':'mcp'),invitations:{issue:input=>invitationCodes.issue(invitationContext,input),resolve:input=>invitationCodes.resolve(invitationContext,input)},links:{get:async(uid,gid)=>{const key=await hash(uid+':'+gid),row=await store('get','link',key);return row?JSON.parse(await tokenCipher(config.encryptionKey,'sharepenny-mcp-link:'+key,row.cipher,true)):null;},set:async(uid,gid,value)=>{const key=await hash(uid+':'+gid);await store('save_link','',key,{cipher:await tokenCipher(config.encryptionKey,'sharepenny-mcp-link:'+key,JSON.stringify(value))});}}};
  }
  const invitations={
    ...invitationCodes,
    async browserContext(request){
      await throttle('invite-alias-ip:'+String(request.headers.get('x-forwarded-for')||'unknown').slice(0,500),20);
      const user=await browserUser(request,true);
      return {uid:user.localId,db:firestore(config.firebaseProject,request.headers.get('authorization').slice(7),fetcher)};
    },
  };
  const shortcuts={
    async browserContext(request){
      const user=await browserUser(request);await throttle('shortcut-browser:'+user.localId,30);
      const token=request.headers.get('authorization').slice(7);
      return {uid:user.localId,name:user.displayName||'You',scope:['read'],db:firestore(config.firebaseProject,token,fetcher)};
    },
    async connect(request,input,settings){
      const user=await browserUser(request);await throttle('shortcut-connect:'+user.localId,5);
      insist(typeof input.refresh_token==='string'&&input.refresh_token.length>20&&input.refresh_token.length<16000,'Reconnect your Google account.');
      const proof=await refresh(input.refresh_token);insist(proof.user_id===user.localId,'Use the same Sharepenny account.',401);
      const key='sp_siri_'+randomToken(),connection=await hash(key),cipher=await tokenCipher(config.encryptionKey,'sharepenny-mcp:'+connection+':'+user.localId,proof.refresh_token||input.refresh_token);
      const commands=settings.mode==='commands';
      await put('connection',connection,{uid:user.localId,client_id:'sharepenny-siri',client_name:commands?'Siri · Add and show':settings.access==='all_groups'?'Siri · All my groups':'Siri · '+settings.group_name,scope:commands?['shortcut:add','shortcut:read']:['shortcut:add'],type:'shortcut',resource,cipher,revoked:false,shortcut:settings},90*86400);
      return {key,id:connection,expires_at:new Date(Date.now()+90*86400000).toISOString()};
    },
    async authenticate(request){
      const key=(request.headers.get('authorization')||'').match(/^Bearer (sp_siri_[a-f0-9]{64})$/)?.[1];
      insist(key,'Connect this shortcut at Sharepenny → Siri Shortcut.',401,'unauthorized');
      const connection=await store('get','connection',await hash(key));
      insist(connection&&!connection.revoked&&connection.type==='shortcut'&&connection.resource===resource&&Array.isArray(connection.scope)&&connection.scope.includes('shortcut:add')&&new Set(connection.scope).size===connection.scope.length&&connection.scope.every(value=>['shortcut:add','shortcut:read'].includes(value))&&connection.scope.length===(connection.shortcut?.mode==='commands'?2:1)&&(!connection.scope.includes('shortcut:read')||connection.shortcut?.mode==='commands'),'This Siri connection expired or was disconnected. Create a new one in Sharepenny.',401,'unauthorized');
      await throttle('shortcut:'+connection.id,20);
      // Shortcut tokens never reach MCP or receive the broad write scope.
      // Only the fixed shortcut adapter below can call the expense writer.
      return {...await contextFor(connection),shortcut:connection.shortcut,connection_id:connection.id};
    },
    async prepare(context,value){
      return tokenCipher(config.encryptionKey,'sharepenny-siri-preparation:'+context.connection_id+':'+context.uid,JSON.stringify({...value,expires_at:Date.now()+600000}));
    },
    async preparation(context,ticket){
      insist(typeof ticket==='string'&&ticket.length>20&&ticket.length<16000,'Use the current Sharepenny shortcut to choose a group first.');
      let value;try{value=JSON.parse(await tokenCipher(config.encryptionKey,'sharepenny-siri-preparation:'+context.connection_id+':'+context.uid,ticket,true));}catch{throw new ApiError('This expense confirmation is invalid. Start the shortcut again.');}
      insist(Number.isFinite(value.expires_at)&&value.expires_at>Date.now(),'This expense confirmation expired. Start the shortcut again.',409);
      return value;
    },
  };
  const aiBeta={
    async browserContext(request){const user=await browserUser(request);insist(isAIBetaUser(user),'Sign in with a verified Google account.',403);const token=request.headers.get('authorization').slice(7);return {uid:user.localId,name:user.displayName||'You',moneyTools:tokenMoneyTools(token),db:firestore(config.firebaseProject,token,fetcher),notifications:createNotificationBridge(config,user.localId,fetcher,'manual')};},
    async connection(key,uid){const value=await store('get','connection',key);insist(value&&value.uid===uid&&!value.revoked&&value.scope?.includes('write'),'This AI connection was disconnected or no longer allows changes.',403);return value;},
  };
  return {route,authenticate,shortcuts,invitations,aiBeta,metadata,challengeHeaders:()=>({'WWW-Authenticate':`Bearer resource_metadata="${site}/.well-known/oauth-protected-resource", scope="read write admin"`})};
}
