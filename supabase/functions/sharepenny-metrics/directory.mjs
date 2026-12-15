// Dedicated Authentication Viewer; no financial write or password-hash access.
const base64=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const encoded=value=>base64(new TextEncoder().encode(JSON.stringify(value)));
const date=value=>{const n=Number(value);return Number.isFinite(n)&&n>0?new Date(n).toISOString():null;};
export function accountMetadata(user){
 if(!user?.localId||!user.email)return null;
 return {uid:user.localId,email:String(user.email).slice(0,320),name:String(user.displayName||'').slice(0,160),createdAt:date(user.createdAt),signedInAt:date(user.lastLoginAt),disabled:user.disabled===true,verified:user.emailVerified===true,providers:[...new Set((user.providerUserInfo||[]).map(p=>p.providerId).filter(p=>['google.com','password','apple.com','microsoft.com'].includes(p)))]};
}
export function firebaseDirectory({credentials,project='sharepenny',fetcher=fetch}){
 let token,inflight;
 async function access(){
  if(token?.until>Date.now()+60000)return token.value;
  if(!inflight)inflight=(async()=>{
   const service=JSON.parse(credentials||'{}');if(service.project_id!==project||!service.private_key||!service.client_email?.endsWith('.iam.gserviceaccount.com'))throw new Error('Account directory reader is not configured.');
   const pem=service.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g,'');
   const key=await crypto.subtle.importKey('pkcs8',Uint8Array.from(atob(pem),c=>c.charCodeAt(0)),{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
   const now=Math.floor(Date.now()/1000),data=encoded({alg:'RS256',typ:'JWT'})+'.'+encoded({iss:service.client_email,scope:'https://www.googleapis.com/auth/identitytoolkit',aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3600});
   const signature=await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,new TextEncoder().encode(data));
   const response=await fetcher('https://oauth2.googleapis.com/token',{method:'POST',signal:AbortSignal.timeout(12000),headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:data+'.'+base64(signature)})});
   const result=await response.json();if(!response.ok||!result.access_token)throw new Error('Account directory access is unavailable.');token={value:result.access_token,until:Date.now()+result.expires_in*1000};return token.value;
  })().finally(()=>{inflight=null;});return inflight;
 }
 return {configured:!!credentials,async page(cursor=''){
  const url=new URL(`https://identitytoolkit.googleapis.com/v1/projects/${project}/accounts:batchGet`);url.searchParams.set('maxResults','1000');if(cursor)url.searchParams.set('nextPageToken',cursor);
  const response=await fetcher(url,{headers:{Authorization:'Bearer '+await access()},signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw new Error(response.status===403?'The directory reader needs Firebase Authentication Viewer access.':'Account directory refresh could not finish.');
  const data=await response.json();return {accounts:(data.users||[]).map(accountMetadata).filter(Boolean),next:data.nextPageToken||null};
 }};
}
