import {sumMinor} from '../public/js/domain.js';
export function directDebts(expenses,settlements){
 const rows=new Map(),key=(a,b)=>a+'\0'+b;
 const add=(from_id,to_id,n)=>{if(n<=0||from_id===to_id)return;const k=key(from_id,to_id),row=rows.get(k)||{from_id,to_id,amount_minor:0};row.amount_minor=sumMinor([row.amount_minor,n]);rows.set(k,row);};
 for(const x of expenses.filter(x=>!x.deleted))for(const part of x.splits)add(part.user_id,x.payer_id,part.amount_minor);
 for(const p of settlements.filter(x=>!x.deleted)){const row=rows.get(key(p.from_id,p.to_id)),used=Math.min(row?.amount_minor||0,p.amount_minor);if(row)row.amount_minor-=used;add(p.to_id,p.from_id,p.amount_minor-used);}
 return [...rows.values()].filter(x=>x.amount_minor>0).sort((a,b)=>a.from_id.localeCompare(b.from_id)||a.to_id.localeCompare(b.to_id));
}
