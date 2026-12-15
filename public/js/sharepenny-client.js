import {config} from '../config.js';
import {recordConnectionDevice} from './connection-details.js';
const b64=bytes=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
export function createSharePennyClient(getClient){
  async function call(action,data={}){
    if(!navigator.onLine)throw new Error('Connect to the internet to use linked SharePenny expenses. You can record offline expenses in SharePenny.');
    const client=typeof getClient==='function'?getClient():getClient;
    if(!client)throw new Error('Sign in to elsewhere before connecting SharePenny.');
    const {data:session,error}=await client.auth.getSession();
    if(error||!session.session)throw new Error('Sign in to elsewhere to connect SharePenny.');
    const signal=action==='summary'?AbortSignal.timeout(10000):undefined;
    const response=await fetch(`${config.supabaseUrl}/functions/v1/sharepenny`,{method:'POST',headers:{Authorization:`Bearer ${session.session.access_token}`,apikey:config.supabasePublishableKey,'Content-Type':'application/json'},body:JSON.stringify({action,...data}),signal});
    let result;try{result=await response.json();}catch{throw new Error('SharePenny is unavailable. Please try again.');}
    if(!response.ok){const error=new Error(result.error||'SharePenny could not complete this request. Please retry.');error.kind=result.kind;error.status=response.status;throw error;}
    return result;
  }
  async function connect(){
    // Open synchronously from the user's click, before any asynchronous work.
    const popup=window.open('about:blank','elsewhere-sharepenny','popup,width=520,height=740');
    if(!popup)throw new Error('Allow pop-ups for elsewhere to sign in to SharePenny.');
    popup.opener=null;
    try{
      const verifier=b64(crypto.getRandomValues(new Uint8Array(32))),challenge=b64(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))));
      const pending=await call('start_connection',{challenge});
      const url=new URL(pending.url);
      if(url.origin!=='https://sharepenny.web.app'||url.pathname!=='/connect')throw new Error('The SharePenny sign-in address could not be verified.');
      popup.location.replace(url.href);
      const until=Date.now()+10*60*1000;
      while(Date.now()<until){
        await new Promise(resolve=>setTimeout(resolve,1800));
        const status=await call('connection_status',{id:pending.id});
        if(status.status==='approved'){const result=await call('claim_connection',{id:pending.id,verifier});await recordConnectionDevice(typeof getClient==='function'?getClient():getClient,{p_sharepenny:true});try{popup.close();}catch{}return result;}
        if(popup.closed)throw new Error('SharePenny sign-in was closed. Choose Connect to try again.');
      }
      throw new Error('The SharePenny connection expired. Please connect again.');
    }catch(error){try{popup.close();}catch{}throw error;}
  }
  return {call,connect};
}
