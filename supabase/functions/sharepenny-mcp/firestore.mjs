// Firestore REST calls always use the connected person's Firebase ID token.
// No Admin SDK/database bypass credentials are used for financial operations.
export class ApiError extends Error {
  constructor(message,status=400,code='invalid_request'){super(message);this.status=status;this.code=code;}
}
export const insist=(condition,message,status=400,code='invalid_request')=>{if(!condition)throw new ApiError(message,status,code);};
class Timestamp {constructor(value){this.value=value;}toJSON(){return this.value;}}
export function decode(v){
  if('nullValue' in v)return null;
  if('stringValue' in v)return v.stringValue;
  if('integerValue' in v)return Number(v.integerValue);
  if('doubleValue' in v)return v.doubleValue;
  if('booleanValue' in v)return v.booleanValue;
  if('timestampValue' in v)return new Timestamp(v.timestampValue);
  if('arrayValue' in v)return (v.arrayValue.values||[]).map(decode);
  if('mapValue' in v)return decodeFields(v.mapValue.fields||{});
  throw new ApiError('This SharePenny record needs a newer app version.',409);
}
export const decodeFields=fields=>Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,decode(v)]));
export function encode(v){
  if(v===null)return {nullValue:null};
  if(v instanceof Timestamp)return {timestampValue:v.value};
  if(typeof v==='string')return {stringValue:v};
  if(typeof v==='boolean')return {booleanValue:v};
  if(typeof v==='number'){insist(Number.isSafeInteger(v),'Use an exact whole minor-unit amount.');return {integerValue:String(v)};}
  if(Array.isArray(v))return {arrayValue:{values:v.map(encode)}};
  if(v&&typeof v==='object')return {mapValue:{fields:encodeFields(v)}};
  throw new ApiError('Check the SharePenny details before saving.');
}
export const encodeFields=object=>Object.fromEntries(Object.entries(object).filter(([,v])=>v!==undefined).map(([k,v])=>[k,encode(v)]));
export function firestore(project,token,fetcher=fetch){
  const root=`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents`;
  const resource=path=>`projects/${project}/databases/(default)/documents/${path}`;
  async function call(path,body,method=body?'POST':'GET'){
      const response=await fetcher(root+path,{method,signal:AbortSignal.timeout(20000),headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
    const result=await response.json();
    if(!response.ok){
      if(response.status===404)return null;
      const status=result.error?.status;
      if(['ABORTED','FAILED_PRECONDITION','ALREADY_EXISTS'].includes(status))throw new ApiError('This expense or group changed. Reload and review your changes.',409,'conflict');
      if(response.status===401)throw new ApiError('Reconnect your SharePenny account to continue.',401,'connection');
      if(response.status===403)throw new ApiError('Your SharePenny group access does not allow this action.',403,'permission');
      if(response.status===429)throw new ApiError('SharePenny has reached its service limit. Please try again later.',429,'quota');
      throw new ApiError('SharePenny is temporarily unavailable. Please retry.',503,'network');
    }
    return result;
  }
  const row=doc=>doc?{id:doc.name.split('/').at(-1),data:decodeFields(doc.fields||{}),updateTime:doc.updateTime}:null;
  return {
    resource,
    async get(path){return row(await call('/'+path));},
    async query(collection,where=null,order=null,limit=500,cursor=null){
      const parts=collection.split('/'),name=parts.pop(),parent=parts.length?'/'+parts.join('/'):'';
      const result=await call(parent+':runQuery',{structuredQuery:{from:[{collectionId:name}],...(where?{where}:{}),...(order?{orderBy:order}:{}),...(cursor?{startAt:{values:[{referenceValue:resource(collection+'/'+cursor)}],before:false}}:{}),limit}});
      return (result||[]).filter(x=>x.document).map(x=>row(x.document));
    },
    async scan(collection,where=null,max=100000){
      const rows=[];let cursor=null;
      for(;;){const page=await this.query(collection,where,[{field:{fieldPath:'__name__'},direction:'ASCENDING'}],500,cursor);rows.push(...page);if(rows.length>max)throw new ApiError('This ledger is too large for one operation. No changes were made.',413);if(page.length<500)return rows;cursor=page.at(-1).id;}
    },
    async page(collection,{field='date',direction='DESCENDING',cursor=null,limit=100}={}){
      insist(['date','amount','description'].includes(field)&&['ASCENDING','DESCENDING'].includes(direction),'Choose a supported expense sort.');
      const parts=collection.split('/'),name=parts.pop(),parent=parts.length?'/'+parts.join('/'):'';
      const result=await call(parent+':runQuery',{structuredQuery:{from:[{collectionId:name}],orderBy:[{field:{fieldPath:field},direction},{field:{fieldPath:'__name__'},direction}],limit,...(cursor?{startAt:{values:[encode(cursor.value),{referenceValue:resource(collection+'/'+cursor.id)}],before:false}}:{})}});
      return (result||[]).filter(x=>x.document).map(x=>row(x.document));
    },
    write(path,data,{previous,create=false,mask,stamps=[]}={}){
      return {update:{name:resource(path),fields:encodeFields(data)},...(mask?{updateMask:{fieldPaths:mask}}:{}),...(create?{currentDocument:{exists:false}}:previous?{currentDocument:{updateTime:previous.updateTime}}:{}),...(stamps.length?{updateTransforms:stamps.map(fieldPath=>({fieldPath,setToServerValue:'REQUEST_TIME'}))}:{})};
    },
    async commit(writes){return call(':commit',{writes});},
  };
}
export const equals=(field,value)=>({fieldFilter:{field:{fieldPath:field},op:'EQUAL',value:encode(value)}});
export const contains=(field,value)=>({fieldFilter:{field:{fieldPath:field},op:'ARRAY_CONTAINS',value:encode(value)}});
