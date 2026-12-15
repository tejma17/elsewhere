import {body} from './oauth.mjs';
import {ApiError,insist} from './firestore.mjs';
import {createExpenseService} from './service.mjs';
import {CATEGORIES,joinedMembers,cloudToGroup} from './source.mjs';
import {readShortcut} from './shortcut-read.mjs';

const ID=/^[A-Za-z0-9_-]{1,128}$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const json=value=>new Response(JSON.stringify(value),{headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
async function input(request,allowed){
  insist((request.headers.get('content-type')||'').includes('application/json'),'Send a JSON request.',415);
  let value;try{value=JSON.parse(await body(request,20000));}catch(error){if(error.status)throw error;throw new ApiError('Send a valid JSON request.');}
  insist(value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(key=>allowed.includes(key)),'The shortcut contains unsupported fields. Install the latest Sharepenny shortcut.');
  return value;
}
export function createShortcutRoutes({oauth,siteUrl}){
  // Adapter authentication above each route decides which fixed operation is
  // allowed. Its internal reader must not pass shortcut-only scopes to MCP.
  const service=context=>createExpenseService({...context,scope:['read'],siteUrl});
  async function destination(context,gid){
    insist(typeof gid==='string'&&ID.test(gid),'Choose a Sharepenny group.');
    if(gid==='personal')return {...await service(context).get_group({group_id:gid}),self:null,participants:[]};
    const record=await context.db.get('groups/'+gid);
    insist(record&&!record.data.deleted&&!record.data.importing&&record.data.memberIds.includes(context.uid),'This group is unavailable.',409);
    const group=cloudToGroup(record.id,record.data,context.uid),participants=joinedMembers(group).map(person=>person.id).sort(),self=record.data.personUsers[context.uid];
    insist(participants.includes(self),'Join this group before connecting a shortcut.',403);
    return {id:gid,name:record.data.name,currency:record.data.currency,self,participants,members:group.members,revision:record.updateTime};
  }
  async function checkedDestination(context){
    const saved=context.shortcut,current=await destination(context,saved.group_id);
    insist(current.currency===saved.currency,'The destination currency changed. Reconnect Siri in Sharepenny before adding expenses.',409);
    insist(saved.split!=='all'||JSON.stringify(current.participants)===JSON.stringify(saved.participants),'The group members changed. Reconnect Siri in Sharepenny to review the split.',409);
    return current;
  }
  async function choices(context){
    let groups;
    if(context.shortcut.access==='all_groups'){
      const current=service(context),[result,profile]=await Promise.all([current.list_groups({}),current.get_profile()]);
      groups=result.groups.map(group=>({id:group.id,name:group.name,currency:group.currency||profile.currency}));
    }else{const group=await checkedDestination(context);groups=[{id:group.id,name:group.name,currency:group.currency}];}
    const counts=new Map(),used=new Set(),ids={};
    for(const group of groups)counts.set(group.name,(counts.get(group.name)||0)+1);
    for(const group of groups){
      // Shortcuts interprets ASCII dots in dictionary keys as nested paths.
      // Use a display-equivalent fullwidth stop only in its lookup label;
      // the stored name and final confirmation keep the original spelling.
      let label=group.name.replaceAll('.','．')+(counts.get(group.name)>1?' · '+group.currency+' · '+group.id.slice(-8):''),suffix=1;
      const base=label;while(used.has(label))label=base+' ('+(++suffix)+')';used.add(label);
      // Keep arbitrary group names as dictionary keys, never prototype setters.
      Object.defineProperty(ids,label,{value:group.id,enumerable:true});
    }
    return {group_choices:[...used],group_ids:ids,group_summary:groups.length+' groups:\n'+groups.map(group=>group.name+' · '+group.currency).join('\n')};
  }
  async function prepare(context,gid){
    const saved=context.shortcut,account=saved.access==='all_groups';
    insist(account||gid===saved.group_id,'This older connection is limited to its original group. Create an all-groups connection in Sharepenny.',403);
    const target=account?await destination(context,gid):await checkedDestination(context);
    const splits=gid==='personal'||!account&&saved.split==='self'?['self']:!account?['all']:['self','all'];
    const labels=splits.map(split=>split==='self'?'Only me':'Split equally with all '+target.participants.length+' joined members');
    const splitNames=Object.fromEntries(labels.map((label,index)=>[label,splits[index]]));
    const ticket=await oauth.shortcuts.prepare(context,{group_id:gid,category:saved.category,currency:target.currency,participants:target.participants,self:target.self,split_choices:splitNames,operation_id:crypto.randomUUID()});
    return {ticket,split_choices:labels,amount_prompt:'How much did you pay, in '+target.currency+'?',confirmation:'Group: '+target.name+'. Currency: '+target.currency+'. Category: '+saved.category+'. Paid by you.'+(gid==='personal'?'':' Joined members: '+target.members.filter(member=>member.active!==false&&target.participants.includes(member.id)).map(member=>member.name).join(', ')+'.')};
  }
  return async(request,path)=>{
    if(!path.startsWith('/shortcuts/'))return null;
    if(path==='/shortcuts/options'&&request.method==='GET'){
      const context=await oauth.shortcuts.browserContext(request),current=service(context);
      const [{groups},profile]=await Promise.all([current.list_groups({}),current.get_profile()]);
      return json({groups:groups.map(group=>({id:group.id,name:group.name,currency:group.currency||profile.currency,personal:!!group.personal,joined_count:group.members?.filter(member=>member.joined&&member.active!==false).length||1})),categories:CATEGORIES});
    }
    if(path==='/shortcuts/connections'&&request.method==='POST'){
      const context=await oauth.shortcuts.browserContext(request),a=await input(request,['access','mode','group_id','category','split','refresh_token']);
      if(a.access==='all_groups'){
        insist(CATEGORIES.includes(a.category)&&a.group_id===undefined&&a.split===undefined,'Choose a default category for your account connection.');
        insist(a.mode===undefined||a.mode==='commands','Choose a supported Siri connection.');
        const connection=await oauth.shortcuts.connect(request,a,{access:'all_groups',category:a.category,...(a.mode?{mode:a.mode}:{})});
        return json({...connection,access:'all_groups',category:a.category,mode:a.mode||'add_only'});
      }
      insist(a.access===undefined&&a.mode===undefined,'Choose a supported Siri connection.');
      const target=await destination(context,a.group_id);
      insist(CATEGORIES.includes(a.category)&&['self','all'].includes(a.split),'Choose a category and split.');
      insist(a.group_id!=='personal'||a.split==='self','Personal expenses cannot be shared.');
      const settings={group_id:a.group_id,group_name:target.name,currency:target.currency,category:a.category,split:a.split,participants:a.split==='all'?target.participants:[]};
      const connection=await oauth.shortcuts.connect(request,a,settings);
      return json({...connection,destination:settings.group_name,currency:settings.currency,category:settings.category,split:settings.split});
    }
    if(path==='/shortcuts/context'&&request.method==='GET'){
      const context=await oauth.shortcuts.authenticate(request),options=await choices(context);
      if(context.shortcut.access==='all_groups')return json(options);
      const target=await checkedDestination(context),saved=context.shortcut;
      return json({...options,operation_id:crypto.randomUUID(),destination:target.name,currency:target.currency,category:saved.category,amount_prompt:'How much did you pay, in '+target.currency+'?',title_prompt:'What was the expense for?',confirmation:'Save to '+target.name+' as '+saved.category+'. Paid by you. '+(saved.split==='all'?'Split equally with all '+target.participants.length+' joined members.':'Only your share.')});
    }
    if(path==='/shortcuts/prepare'&&request.method==='POST'){
      const context=await oauth.shortcuts.authenticate(request),a=await input(request,['group_id']);
      return json(await prepare(context,a.group_id));
    }
    if(path==='/shortcuts/read'&&request.method==='POST'){
      const context=await oauth.shortcuts.authenticate(request),a=await input(request,['action','group_id']);
      return json(await readShortcut({context,action:a.action,groupId:a.group_id,service,destination}));
    }
    if(path==='/shortcuts/expense'&&request.method==='POST'){
      const context=await oauth.shortcuts.authenticate(request),a=await input(request,['ticket','split_choice','operation_id','description','amount','date','notes']);
      let selected,target,split,operation;
      if(a.ticket!==undefined){
        selected=await oauth.shortcuts.preparation(context,a.ticket);
        insist(context.shortcut.access==='all_groups'||selected.group_id===context.shortcut.group_id,'Choose the approved group.',403);
        target=await destination(context,selected.group_id);
        insist(target.currency===selected.currency,'The currency changed after confirmation. Choose the group again.',409);
        split=Object.hasOwn(selected.split_choices,a.split_choice)?selected.split_choices[a.split_choice]:null;
        insist(split==='self'||split==='all','Choose who shares this expense before saving.');
        insist(split!=='all'||JSON.stringify(target.participants)===JSON.stringify(selected.participants),'The joined members changed. Choose the group again to review the split.',409);
        insist(selected.self===target.self,'Your group identity changed. Choose the group again.',409);
        operation=selected.operation_id;
        insist(a.operation_id===undefined||a.operation_id===operation,'Keep the operation ID from this confirmation.');
      }else{
        insist(context.shortcut.access!=='all_groups','Install the latest shortcut to choose a group each time.',409);
        target=await checkedDestination(context);selected=context.shortcut;split=selected.split;operation=a.operation_id;
      }
      insist(UUID.test(operation||''),'Use one UUID for this expense. Keep the same ID when retrying.');
      insist(typeof a.description==='string'&&a.description.trim().length>0&&a.description.trim().length<=100,'Use a title of 1–100 characters.');
      insist(typeof a.amount==='string'||typeof a.amount==='number','Enter a positive amount.');
      const spokenAmount=String(a.amount).trim(),amount=/^\d+,\d{1,2}$/.test(spokenAmount)?spokenAmount.replace(',','.'):spokenAmount;
      insist(/^\d+(?:\.\d{1,2})?$/.test(amount),'Enter a positive amount with up to two decimal places, without thousands separators.');
      const args={operation_id:operation,group_id:selected.group_id,description:a.description.trim(),amount,date:a.date,category:selected.category,expected_currency:selected.currency,...(a.notes!==undefined?{notes:a.notes}:{}),...(selected.group_id==='personal'?{}:{payer:target.self,participants:split==='all'?target.participants:[target.self],destination_revision:target.revision})};
      const writer=service({...context,scope:['read','write']}),expense=await writer.add_expense(args);
      return json({saved:true,expense_id:expense.id,replayed:!!expense.replayed,message:'Saved '+(expense.amount/100).toFixed(2)+' '+expense.currency+' for '+expense.description+' to '+target.name+'.'});
    }
    return new Response(JSON.stringify({message:'This Siri action is unavailable.'}),{status:404,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
  };
}
