import {ApiError,insist} from './firestore.mjs';
import {tokenCipher} from '../drive/handler.mjs';
import {parseJoinCode,joinCodeHash} from './source.mjs';

const unavailable=()=>new ApiError('This group code is unavailable. Check the code or ask the admin for an invitation.',404,'invitation_unavailable');
const letters='ABCDEFGHIJKLMNOPQRSTUVWXYZ';
function randomCode(){
  let code='';
  while(code.length<6)for(const byte of crypto.getRandomValues(new Uint8Array(12))){
    if(byte<234)code+=letters[byte%26];
    if(code.length===6)break;
  }
  return code;
}

// Short codes are aliases, never Firestore invitation credentials. Store their
// encrypted targets privately; every resolution is throttled and checked again
// with the caller's Firebase identity and the existing invitation rules.
export function createInvitationCodes({store,throttle,hash,encryptionKey,siteUrl}){
  const site=new URL(siteUrl).origin;
  const slot=async code=>'invite-alias:'+await hash(code);
  const save=(key,value)=>store('put','link',key,{value,expires_at:'infinity'});
  async function rate(uid){
    try{await throttle('invite-alias-global',300);await throttle('invite-alias-user:'+uid,20);}
    catch(error){if(error.status===429)throw new ApiError('Too many attempts. Wait a minute before trying another code.',429,'rate_limit');throw error;}
  }
  async function readTarget(context,parsed){
    const kind=parsed.legacy?'invites':'joinCodes',id=parsed.legacy?await hash(parsed.value):await joinCodeHash(parsed.value);
    try{
      const row=await context.db.get(kind+'/'+id),d=row?.data;
      if(!d||d.revokedAt||parsed.legacy&&d.status!=='pending')throw unavailable();
      let group=null;
      // Members/admins may read an old invitation even after reset. Check that
      // case explicitly. For outsiders, the successful invitation read already
      // enforces usability in Firestore; their private group read stays denied.
      try{group=(await context.db.get('groups/'+d.groupId))?.data;if(!group)throw unavailable();}
      catch(error){if(error.status!==403)throw error;}
      if(group){
        if(group.deleted||group.importing||!parsed.legacy&&d.joinVersion!==(group.joinVersion||0))throw unavailable();
        if(parsed.legacy){const person=group.people?.[d.personId];if(!person||person.active===false||(person.inviteVersion||0)!==d.personVersion||Object.values(group.personUsers||{}).includes(d.personId))throw unavailable();}
      }
      return {row,id,kind,parsed,group};
    }catch(error){if(error.status===403||error.status===404)throw unavailable();throw error;}
  }
  async function resolve(context,input){
    const parsed=parseJoinCode(input);
    if(!parsed.short)return parsed;
    await rate(context.uid);
    const key=await slot(parsed.value),record=await store('get','link',key);
    if(!record?.cipher)throw unavailable();
    let target;
    try{target=JSON.parse(await tokenCipher(encryptionKey,'sharepenny-invite-alias:'+key,record.cipher,true));}
    catch{throw unavailable();}
    const canonical=parseJoinCode(target.token);
    if(canonical.short)throw unavailable();
    const current=await readTarget(context,canonical);
    if(current.id!==target.id||current.kind!==target.kind)throw unavailable();
    return canonical;
  }
  async function issue(context,input){
    await rate(context.uid);
    let parsed=parseJoinCode(input);
    if(parsed.short)parsed=await resolve(context,input);
    const target=await readTarget(context,parsed),g=target.group;
    insist(g?.adminIds?.includes(context.uid),'Only group admins can create invitation codes.',403,'permission');
    insist(!g.deleted&&!g.importing,'This group cannot accept invitations.',409);
    if(!parsed.legacy)insist(target.row.data.joinVersion===(g.joinVersion||0),'Reset this invitation before sharing it.',409);
    else insist(g.people?.[target.row.data.personId]&&g.people[target.row.data.personId].active!==false
      &&(g.people?.[target.row.data.personId]?.inviteVersion||0)===target.row.data.personVersion
      &&!Object.values(g.personUsers||{}).includes(target.row.data.personId),'This person’s invitation changed.',409);
    const reverse='invite-alias-for:'+target.kind+':'+target.id;
    const result=code=>({code,url:site+'/?join='+code});
    const existing=await store('get','link',reverse);
    if(existing?.code&&/^[A-Z]{6}$/.test(existing.code))return result(existing.code);
    for(let attempt=0;attempt<8;attempt++){
      const code=randomCode(),key=await slot(code);
      if(await store('get','link',key))continue;
      const cipher=await tokenCipher(encryptionKey,'sharepenny-invite-alias:'+key,JSON.stringify({token:parsed.value,id:target.id,kind:target.kind}));
      try{await save(key,{cipher});}
      catch(error){if(await store('get','link',key))continue;throw error;}
      try{await save(reverse,{code});}
      catch(error){const winner=await store('get','link',reverse);if(winner?.code&&/^[A-Z]{6}$/.test(winner.code))return result(winner.code);throw error;}
      return result(code);
    }
    throw new ApiError('Could not prepare a group code. Try again.',503);
  }
  return {issue,resolve};
}

export function createInvitationCodeRoutes({oauth,readBody}){
  return async(request,path)=>{
    if(!['/invitations/shorten','/invitations/resolve'].includes(path))return null;
    insist(request.method==='POST','Use POST for invitation codes.',405);
    insist((request.headers.get('content-type')||'').includes('application/json'),'Send a JSON request.',415);
    const context=await oauth.invitations.browserContext(request);
    let input;try{input=JSON.parse(await readBody(request,4096));}catch(error){if(error.status)throw error;throw new ApiError('Send a valid invitation code.');}
    insist(input&&typeof input==='object'&&!Array.isArray(input)&&Object.keys(input).every(k=>k==='code')
      &&typeof input.code==='string'&&input.code.length<=2048,'Send an invitation link or code.');
    const value=path.endsWith('/shorten')?await oauth.invitations.issue(context,input.code):await oauth.invitations.resolve(context,input.code);
    return new Response(JSON.stringify(value),{headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
  };
}
