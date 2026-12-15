// A separate IAM read-only account is used only to verify already-committed
// audits during recovery. It cannot create, edit or delete financial records.
const b64=value=>btoa(String.fromCharCode(...new Uint8Array(value))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const encoded=value=>b64(new TextEncoder().encode(JSON.stringify(value)));
const decode=value=>'nullValue'in value?null:'stringValue'in value?value.stringValue:'integerValue'in value?Number(value.integerValue):'doubleValue'in value?value.doubleValue:'booleanValue'in value?value.booleanValue:'timestampValue'in value?value.timestampValue:'arrayValue'in value?(value.arrayValue.values||[]).map(decode):Object.fromEntries(Object.entries(value.mapValue?.fields||{}).map(([k,v])=>[k,decode(v)]));
export function notificationFirestore({credentials,project='sharepenny',fetcher=fetch}){
  let cached=null,inflight=null;
  async function accessToken(){
    if(cached?.until>Date.now()+60000)return cached.token;
    if(!inflight)inflight=(async()=>{
      const service=JSON.parse(credentials);
      if(service.project_id!==project||!service.client_email?.endsWith('.iam.gserviceaccount.com'))throw new Error('Invalid notification reader configuration.');
      const pem=service.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g,'');
      const key=await crypto.subtle.importKey('pkcs8',Uint8Array.from(atob(pem),c=>c.charCodeAt(0)),{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
      const now=Math.floor(Date.now()/1000),header=encoded({alg:'RS256',typ:'JWT'}),claims=encoded({iss:service.client_email,scope:'https://www.googleapis.com/auth/datastore',aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3600});
      const input=header+'.'+claims,signature=await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,new TextEncoder().encode(input));
      const response=await fetcher('https://oauth2.googleapis.com/token',{method:'POST',signal:AbortSignal.timeout(15000),headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:input+'.'+b64(signature)})});
      const result=await response.json();if(!response.ok||!result.access_token)throw new Error('Notification verification is unavailable.');
      cached={token:result.access_token,until:Date.now()+result.expires_in*1000};return cached.token;
    })().finally(()=>{inflight=null;});
    return inflight;
  }
  return {async get(path){
    const response=await fetcher(`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/${path}`,{headers:{Authorization:'Bearer '+await accessToken()},signal:AbortSignal.timeout(15000)});
    if(response.status===404)return null;
    if(!response.ok)throw new Error('Could not verify the saved expense.');
    const result=await response.json();return Object.fromEntries(Object.entries(result.fields||{}).map(([k,v])=>[k,decode(v)]));
  }};
}
