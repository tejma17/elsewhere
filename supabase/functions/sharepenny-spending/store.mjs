import {tokenCipher} from '../drive/handler.mjs';
import {ApiError} from '../sharepenny-mcp/firestore.mjs';
const hash=async value=>{const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('connected-spending-v1:'+value)));return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');};
export function connectedSpendingStore(config,fetcher=fetch){
 const revisions=new Map(),leases=new Map();
 const call=async(action,key,data={})=>{
  const response=await fetcher(config.supabaseUrl+'/rest/v1/rpc/sp_connected_spending_store',{method:'POST',signal:AbortSignal.timeout(15000),headers:{apikey:config.serviceKey,Authorization:'Bearer '+config.serviceKey,'Content-Type':'application/json'},body:JSON.stringify({p_action:action,p_key:await hash(key),p_data:data})});
  const value=await response.json();if(!response.ok)throw new ApiError(action==='put'?'The connection changed. Refresh and try again.':'Connected spending could not reach its private storage.',action==='put'?409:503);return value;
 };
 const decode=async(key,record)=>{revisions.set(key,record?.revision||0);if(!record?.cipher)return null;return JSON.parse(await tokenCipher(config.encryptionKey,'connected-spending:'+key,record.cipher,true));};
 return {
  async get(key){return decode(key,await call('get',key));},
  async take(key){return decode(key,await call('take',key));},
  async set(key,value){
   if(!revisions.has(key))await decode(key,await call('get',key));
   const cipher=await tokenCipher(config.encryptionKey,'connected-spending:'+key,JSON.stringify(value)),ephemeral=key.startsWith('__flow:')||key.startsWith('__launch:');
   const result=await call('put',key,{cipher,revision:revisions.get(key),lease:leases.get(key)||null,expiresAt:ephemeral?new Date(value.expiresAt).toISOString():null});revisions.set(key,result.revision);
  },
  async withLock(key,task){
   const claimed=await call('lock',key);if(!claimed)throw new ApiError('Another connection update is running. Try again in a moment.',409);
   leases.set(key,claimed.lease);
   try{return await task();}finally{leases.delete(key);await call('unlock',key,{lease:claimed.lease}).catch(()=>{});}
  }
 };
}
