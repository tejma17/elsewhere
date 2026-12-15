// Transactional event mail only. Credentials and recipient addresses stay server-side.
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clean=value=>String(value??'').replace(/[\r\n\x00-\x1f\x7f]+/g,' ').trim();
const email=value=>typeof value==='string'&&value.length<=254&&/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(value);
const uuid=value=>/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value||'');
// Never return provider messages: they may contain addresses, IPs or credentials.
export function providerFailureReason(result,status){
  const message=String(result?.message||result?.error||'').toLowerCase();
  if(/(?:unrecogni[sz]ed|unauthori[sz]ed|unknown|not allowed|blocked).{0,70}\bip\b|\bip\b.{0,70}(?:unrecogni[sz]ed|unauthori[sz]ed|unknown|not allowed|blocked)/.test(message))return 'ip_restricted';
  if(/(?:api.?key|key).{0,50}(?:not found|invalid|expired|missing)|(?:invalid|expired).{0,30}(?:api.?key|key)/.test(message))return 'invalid_api_key';
  if(/(?:smtp|transactional|sending|account).{0,70}(?:not.{0,8}(?:activated|enabled|validated)|disabled|suspended|under review)/.test(message))return 'sending_not_enabled';
  if(/sender.{0,70}(?:not|invalid|verify|verified|validat)/.test(message))return 'sender_not_verified';
  if(result?.code==='not_enough_credits'||status===429)return 'quota_or_rate_limit';
  if(status===401)return 'authentication_rejected';
  if(status===403)return 'access_rejected';
  return 'provider_rejected';
}
export function describeDevice(value=''){
  const ua=String(value).slice(0,512);
  const os=/iPhone|iPad|iPod/.test(ua)?'iOS':/Android/.test(ua)?'Android':/Windows/.test(ua)?'Windows':/Macintosh|Mac OS X/.test(ua)?'macOS':/Linux/.test(ua)?'Linux':'';
  const device=/iPad/.test(ua)?'iPad':/iPhone|iPod/.test(ua)?'iPhone':os==='Android'?(/Mobile/.test(ua)?'Android phone':'Android device'):os?`Computer · ${os}`:'Device not identified';
  const browsers=[['Edge',/(?:Edg|EdgA|EdgiOS)\/([\d.]+)/],['Opera',/OPR\/([\d.]+)/],['Samsung Internet',/SamsungBrowser\/([\d.]+)/],['Firefox',/(?:Firefox|FxiOS)\/([\d.]+)/],['Chrome',/(?:Chrome|CriOS)\/([\d.]+)/],['Safari',/Version\/([\d.]+).*Safari/]];
  for(const [name,pattern] of browsers){const match=ua.match(pattern);if(match)return {device,browser:`${name} ${match[1].split('.')[0]}`};}
  return {device,browser:'Browser not identified'};
}
const signInTime=value=>{
  const date=value?new Date(value):null;
  return date&&Number.isFinite(date.getTime())?new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'}).format(date)+' UTC':'Time not available';
};
// Match public/refinement.css. Emails use the global site palette.
export const EMAIL_PALETTES={
  light:{paper:'#f5f4ef',surface:'#ffffff',surface2:'#edf0eb',ink:'#233b3a',muted:'#596e6d',line:'#d7e0d9',teal:'#286c59',action:'#a14c37',onAction:'#ffffff'},
  dark:{paper:'#121e24',surface:'#1b2a30',surface2:'#23353c',ink:'#edf4f1',muted:'#adbfbe',line:'#34484e',teal:'#a4ddc9',action:'#f3aa8f',onAction:'#331c12'},
};
function layout({title,eyebrow,body,href,button,details='',footer,preheader,siteOrigin,appearance='auto'}){
  const mode=appearance==='dark'?'dark':'light',p=EMAIL_PALETTES[mode],d=EMAIL_PALETTES.dark;
  const logo=theme=>`<img class="email-logo-${theme}" src="${escape(siteOrigin)}/assets/email-brand-${theme}.png" alt="elsewhere" width="204" height="40" style="display:${theme===mode?'block':'none'};width:204px;height:40px;border:0;${theme!==mode?'max-height:0;overflow:hidden;mso-hide:all;':''}">`;
  const darkRules=appearance==='auto'?`@media(prefers-color-scheme:dark){.email-body,.email-background{background:${d.paper}!important}.email-surface{background:${d.surface}!important}.email-detail{background:${d.surface2}!important}.email-line{border-color:${d.line}!important}.email-ink{color:${d.ink}!important}.email-muted{color:${d.muted}!important}.email-accent,.email-pref{color:${d.teal}!important}.email-button{background:${d.action}!important}.email-button-link{color:${d.onAction}!important}.email-logo-light{display:none!important}.email-logo-dark{display:block!important;max-height:40px!important}}`:'';
  const bodyHtml=escape(body).replace(/\belsewhere\b/g,'<em style="font-style:italic">elsewhere</em>');
  return `<!doctype html><html lang="en-IN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="${appearance==='auto'?'light dark':mode}"><meta name="supported-color-schemes" content="${appearance==='auto'?'light dark':mode}"><title>${escape(title)}</title><style>${darkRules}@media(max-width:600px){.email-shell{width:100%!important}.email-pad{padding:24px!important}.email-outer{padding:16px 10px!important}}</style></head><body class="email-body email-ink" style="margin:0;padding:0;background:${p.paper};color:${p.ink};font-family:Manrope,'Avenir Next',Arial,Helvetica,sans-serif"><div style="display:none;max-height:0;overflow:hidden;opacity:0">${escape(preheader)}</div><table class="email-background" role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${p.paper}"><tr><td class="email-outer" align="center" style="padding:36px 16px"><table role="presentation" class="email-shell email-surface email-line" width="560" cellspacing="0" cellpadding="0" style="width:100%;max-width:560px;background:${p.surface};border:1px solid ${p.line};border-radius:16px;overflow:hidden"><tr><td class="email-pad email-line" style="padding:24px 32px;border-bottom:1px solid ${p.line}">${logo(mode)}${appearance==='auto'?logo('dark'):''}</td></tr><tr><td class="email-pad" style="padding:32px"><p class="email-accent" style="margin:0 0 12px;color:${p.teal};font-size:12px;font-weight:bold;letter-spacing:1px;text-transform:uppercase">${escape(eyebrow)}</p><h1 class="email-ink" style="font-family:Sora,'Avenir Next',Arial,sans-serif;color:${p.ink};font-size:26px;font-weight:600;line-height:1.25;letter-spacing:-.6px;margin:0 0 16px">${escape(title)}</h1><p class="email-ink" style="color:${p.ink};font-size:16px;line-height:1.65;margin:0 0 24px">${bodyHtml}</p>${details}<table role="presentation" cellspacing="0" cellpadding="0"><tr><td class="email-button" style="background:${p.action};border-radius:10px"><a class="email-button-link" href="${escape(href)}" style="display:inline-block;padding:14px 22px;color:${p.onAction};text-decoration:none;font-size:14px;font-weight:bold">${escape(button)}</a></td></tr></table><p class="email-muted" style="font-size:12px;line-height:1.7;color:${p.muted};margin:26px 0 0">${footer}</p></td></tr></table><p class="email-muted" style="font-size:11px;color:${p.muted};margin:18px 0 0">A little structure. A lot of possibility.</p></td></tr></table></body></html>`;
}
export function eventEmail(job,siteUrl='https://elsewhere.web.app',appearance='auto'){
  const base=new URL(siteUrl);if(base.protocol!=='https:'||base.username||base.password)throw new Error('Configure the public HTTPS site address.');
  const palette=EMAIL_PALETTES[appearance==='dark'?'dark':'light'];
  const tab={trip:'people',documents:'documents',expenses:'expenses',settings:'people',itinerary:'itinerary'}[job.category]||'itinerary';
  const account=job.category==='account';
  if(!account&&!uuid(job.trip_id))throw new Error('This email has no valid trip.');
  if(account&&['account_created','account_signed_in'].includes(job.event_type)){
    const welcome=job.event_type==='account_created',data=job.account_details||{},device=describeDevice(data.user_agent);
    const rows=[['Device',device.device],['Browser',device.browser],['Time',signInTime(data.occurred_at)],['IP address',clean(data.ip).slice(0,64)||'Not available']];
    const title=welcome?'Welcome to elsewhere':'New sign-in to your account';
    const body=welcome?'Your account is ready. Keep your itinerary, bookings and trip expenses together. Here are the details of your first sign-in.':'Your elsewhere account was signed in on the device below. If this was you, no action is needed.';
    const href=base.origin+(welcome?'/trips':'/connections'),button=welcome?'View your trips':'Review account connections';
    const warning='If you don’t recognise this sign-in, sign out of elsewhere and secure the Google account you use to sign in.';
    const footer='This is an account and security email. These emails cannot be turned off in notification preferences. Trip-update emails remain optional.';
    const details=`<table class="email-detail email-line" role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 14px;background:${palette.surface2};border:1px solid ${palette.line};border-radius:10px"><tr><td style="padding:16px 18px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0">${rows.map(([label,value])=>`<tr><td class="email-muted" valign="top" style="width:88px;padding:6px 8px 6px 0;color:${palette.muted};font-size:13px;line-height:1.5">${escape(label)}</td><td class="email-ink" style="color:${palette.ink};padding:6px 0;font-size:13px;font-weight:600;line-height:1.5;word-break:break-word">${escape(value)}</td></tr>`).join('')}</table></td></tr></table><p class="email-muted" style="font-size:11px;line-height:1.6;color:${palette.muted};margin:0 0 22px">Device details are based on the browser information available at sign-in. Time is shown in UTC.</p><p class="email-ink" style="color:${palette.ink};font-size:13px;line-height:1.65;margin:0 0 24px">${escape(warning).replace(/\belsewhere\b/g,'<em style="font-style:italic">elsewhere</em>')}</p>`;
    return {subject:`elsewhere · ${title}`,htmlContent:layout({title,eyebrow:welcome?'Account created':'Account security',body,href,button,details,footer,siteOrigin:base.origin,appearance,preheader:welcome?'Your elsewhere account is ready.':`Sign-in recorded: ${device.browser} on ${device.device}.`}),textContent:[title,body,...rows.map(([label,value])=>`${label}: ${value}`),warning,`${button}: ${href}`,footer].join('\n\n')};
  }
  const href=base.origin+(uuid(job.notification_id)?`/notifications?notice=${job.notification_id}`:job.event_type==='trip_deleted'?'/trips':account?'/connections':`/trips/${job.trip_id}?tab=${tab}`),preferences=base.origin+'/notifications#email-settings';
  const title=clean(job.title).slice(0,160),trip=account?'Your account':clean(job.trip_name).slice(0,120),body=String(job.body||'There is an update to review.').slice(0,800);
  const footer=`You enabled emails for important updates. No daily digests.<br><a class="email-pref" style="color:${palette.teal}" href="${escape(preferences)}">Manage email preferences</a>`;
  const htmlContent=layout({title,eyebrow:trip,body,href,button:uuid(job.notification_id)?'See what changed':job.event_type==='trip_deleted'?'View your trips':account?'View account connections':'Open trip',footer,preheader:body,siteOrigin:base.origin,appearance});
  return {subject:clean(`elsewhere · ${trip}: ${title}`).slice(0,200),htmlContent,textContent:`${trip}\n\n${title}\n\n${body}\n\nOpen elsewhere: ${href}\n\nManage email preferences: ${preferences}`};
}
export function createEventMailer({apiKey,senderEmail,senderName='elsewhere',siteUrl='https://elsewhere.web.app',fetcher=fetch}){
  const configured=Boolean(apiKey&&email(senderEmail));
  return {configured,async inspect(){
    if(!configured)return {configured:false};
    const get=async path=>{
      try{
        const response=await fetcher('https://api.brevo.com/v3/'+path,{headers:{'api-key':apiKey,Accept:'application/json'},signal:AbortSignal.timeout(15000)});
        let data;try{data=await response.json();}catch{return {ok:false,http_status:response.status,reason:'invalid_provider_response'};}
        return response.ok?{ok:true,http_status:response.status,data}:{ok:false,http_status:response.status,reason:providerFailureReason(data,response.status)};
      }catch{return {ok:false,reason:'provider_unreachable'};}
    };
    const account=await get('account');
    if(!account.ok)return {configured:true,account:{http_status:account.http_status,reason:account.reason}};
    const senders=await get('senders');
    const sender=senders.ok&&Array.isArray(senders.data?.senders)?senders.data.senders.find(item=>typeof item.email==='string'&&item.email.toLowerCase()===senderEmail.toLowerCase()):null;
    return {configured:true,account:{http_status:account.http_status,transactional_enabled:account.data?.relay?.enabled===true},sender:senders.ok?{http_status:senders.http_status,found:Boolean(sender),active:sender?.active===true}:{http_status:senders.http_status,reason:senders.reason}};
  },async send(job,address){
    if(!configured)throw new Error('Email delivery is not configured.');
    if(!email(address)||!uuid(job.id))return {status:'failed'};
    const content=eventEmail(job,siteUrl);
    let response;
    try{
      response=await fetcher('https://api.brevo.com/v3/smtp/email',{
        method:'POST',headers:{'api-key':apiKey,'Content-Type':'application/json',Accept:'application/json'},signal:AbortSignal.timeout(15000),
        body:JSON.stringify({sender:{email:senderEmail,name:clean(senderName).slice(0,100)},...content,
          // Use Brevo's documented batch idempotency path with one recipient.
          messageVersions:[{to:[{email:address}]}],headers:{idempotencyKey:job.id},tags:['elsewhere-activity']}),
      });
    }catch{return {status:'uncertain'};}
    if(response.status===429)return {status:'retry',retry_seconds:Math.max(300,Math.min(86400,Number(response.headers.get('Retry-After'))||300))};
    if(response.status>=500)return {status:'uncertain'};
    let result;try{result=await response.json();}catch{return {status:response.ok?'uncertain':'failed'};}
    if(!response.ok){
      // Known quota refusals can wait. Never purchase credits or upgrade a plan.
      // Brevo explicitly refused this request before acceptance. Retrying after
      // its owner fixes API IP blocking is safe; unknown outcomes remain uncertain.
      if(providerFailureReason(result,response.status)==='ip_restricted')return {status:'retry',retry_seconds:300};
      return result?.code==='not_enough_credits'?{status:'retry',retry_seconds:86400}:{status:'failed'};
    }
    const id=result?.messageId||result?.messageIds?.[0];
    return typeof id==='string'&&id?{status:'sent',provider_id:id.slice(0,512)}:{status:'uncertain'};
  }};
}
