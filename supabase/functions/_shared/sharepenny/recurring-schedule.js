// Shared form/API validation. PostgreSQL independently enforces the same contract.
const DAY=86400000,DATE=/^\d{4}-\d{2}-\d{2}$/,TIME=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const fail=message=>{throw new Error(message);};
export function isScheduleDate(value){if(typeof value!=='string'||!DATE.test(value)||value<'2020-01-01'||value>'2100-12-31')return false;const date=new Date(value+'T12:00:00Z');return Number.isFinite(+date)&&date.toISOString().slice(0,10)===value;}
export function scheduleLocal(at=Date.now(),zone='UTC'){
 const date=new Date(at);if(!Number.isFinite(+date))fail('Choose a valid date.');
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date).map(p=>[p.type,p.value]));
 return {date:`${parts.year}-${parts.month}-${parts.day}`,time:`${parts.hour}:${parts.minute}`};
}
const earliest=now=>Math.ceil((+new Date(now)+60000)/60000)*60000;
export function repeatBounds(config,{existing=null,group=null,now=Date.now()}={}){
 const local=scheduleLocal(now,config.zone),first=scheduleLocal(earliest(now),config.zone);
 const initial=existing?.initial_start||existing?.config?.start;
 const minStart=[initial||first.date,group?.kind==='Trip'?group.startDate:''].filter(isScheduleDate).sort().at(-1)||local.date;
 const maxStart=group?.kind==='Trip'&&isScheduleDate(group.endDate)?group.endDate:'2100-12-31';
 return {minStart,maxStart,minEnd:[config.start,local.date].filter(isScheduleDate).sort().at(-1)||local.date,maxEnd:maxStart,minTime:!existing&&config.start===first.date?first.time:'',today:local.date};
}
export function validateRepeatConfig(input,{existing=null,group=null,now=Date.now(),historical=false}={}){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['frequency','start','end','time','zone'].includes(k)))fail('Choose valid repeat settings.');
 const c={frequency:input.frequency,start:input.start,end:input.end===undefined?'':input.end,time:input.time,zone:input.zone};
 if(!['daily','weekly','monthly'].includes(c.frequency))fail('Choose daily, weekly or monthly.');
 if(!isScheduleDate(c.start)||typeof c.end!=='string'||c.end&&!isScheduleDate(c.end))fail('Choose valid start and end dates.');
 if(typeof c.time!=='string'||!TIME.test(c.time))fail('Choose a valid time.');
 if(typeof c.zone!=='string'||c.zone.length>79||c.zone!=='UTC'&&!c.zone.includes('/'))fail('Choose a valid timezone.');
 try{scheduleLocal(now,c.zone);}catch{fail('Choose a valid timezone.');}
 if(c.end&&c.end<c.start)fail('Choose an end date on or after the start date with a future occurrence.');
 if(historical)return c;
 const bounds=repeatBounds(c,{existing,group,now});
 if(c.start<bounds.minStart)fail(existing?'The start date cannot be before this repeat’s original start date.':'Choose today or a future start date.');
 if(c.start>bounds.maxStart||group?.kind==='Trip'&&group.startDate&&c.start<group.startDate)fail('Keep repeats within the trip dates.');
 if(c.end&&(c.end<c.start||c.end<bounds.today))fail('Choose an end date on or after the start date with a future occurrence.');
 if(group?.kind==='Trip'&&isScheduleDate(group.endDate)&&(!c.end||c.end>group.endDate))fail('Keep repeats within the trip dates.');
 if(!existing){const first=scheduleLocal(earliest(now),c.zone);if(c.start+'T'+c.time<first.date+'T'+first.time)fail('Choose a start time at least one minute from now.');}
 return c;
}
