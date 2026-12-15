const jobs=[];
let scheduled=false;

function schedule(){
 if(globalThis.scheduler?.postTask){void globalThis.scheduler.postTask(drain,{priority:'background'});}
 else if(globalThis.requestIdleCallback)requestIdleCallback(drain,{timeout:120});
 else setTimeout(drain,0);
}

function drain(deadline){
 const start=performance.now();
 do{jobs.shift()?.();}while(jobs.length&&performance.now()-start<5&&(!deadline||deadline.timeRemaining()>1));
 scheduled=Boolean(jobs.length);
 if(scheduled)schedule();
}

// Yield between small batches so forecast work leaves room for input and paint.
export function scheduleWeatherWork(work){
 return new Promise((resolve,reject)=>{
  jobs.push(()=>{try{resolve(work());}catch(error){reject(error);}});
  if(!scheduled){scheduled=true;schedule();}
 });
}
