import {insist} from './firestore.mjs';
import {isSettlement,shares,hasExactShares,expenseNet} from './source.mjs';

const money=(minor,currency)=>`${(minor/100).toFixed(2)} ${currency}`;
const line=value=>String(value||'').replace(/[\r\n\t\u0000-\u001f]/g,' ').trim();
function involvement(expense,self){
  const share=hasExactShares(expense)?shares(expense)[self]||0:null;
  const net=expenseNet(expense)[self]||0;
  return net>0?'You get back '+money(net,expense.currency):net<0?'You owe '+money(-net,expense.currency):share>0?'Your share is paid':'You are not involved';
}

// This adapter exposes two fixed reads, never arbitrary MCP tools. Old add-only
// keys must not acquire expense/history access when the template is upgraded.
export async function readShortcut({context,action,groupId,service,destination}){
  insist(context.scope.includes('shortcut:read')&&context.shortcut.mode==='commands'&&context.shortcut.access==='all_groups','This shortcut can only add expenses. Connect the new Add and show shortcut in Sharepenny to allow reading.',403,'scope');
  insist(['show','balance'].includes(action),'Choose Show or Balance.');
  const target=await destination(context,groupId),reader=service(context);
  if(action==='balance'){
    if(groupId==='personal')return {message:'Personal expenses are private and have no shared balance. Choose Show to list your personal expenses.'};
    const result=await reader.get_balances({group_id:groupId});
    const lines=Object.entries(result.balances).map(([currency,people])=>{
      const net=people[result.your_person_id]||0;
      insist(Number.isSafeInteger(net),'This balance could not be read safely.',503);
      return net>0?'You get back '+money(net,currency):net<0?'You owe '+money(-net,currency):'You are settled in '+currency;
    });
    return {message:line(target.name)+'\n'+(lines.join('\n')||'You are settled. No shared spending yet.')+'\nThis does not transfer or record money.'};
  }
  const rows=[];let cursor=null;
  for(let page=0;page<5;page++){
    const result=await reader.list_expenses({group_id:groupId,limit:20,sort:'newest',...(cursor?{cursor}:{})});
    rows.push(...result.expenses.filter(expense=>!isSettlement(expense)));cursor=result.next_cursor;
    if(rows.length>=10||!cursor)break;
  }
  const visible=rows.slice(0,10);
  const lines=visible.map(expense=>line(expense.date)+' · '+line(expense.description)+' · '+(expense.imported?.recordType==='refund'?'Refund ':'Cost ')+money(expense.amount,expense.currency)+(groupId==='personal'?'':'\n'+involvement(expense,target.self)));
  const more=rows.length>visible.length||!!cursor;
  return {message:line(target.name)+'\n'+(lines.length?'Latest '+lines.length+' expenses:\n\n'+lines.join('\n\n'):'No expenses '+(more?'in the records checked.':'yet.'))+'\n\nRecorded payments are separate from expenses.'+(more?' More records are available in Sharepenny.':'')};
}
