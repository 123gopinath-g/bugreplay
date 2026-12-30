import {siteOrigin} from './siteSetup.js';

export function targetCheck(bug,origin,dashboard){
  if(bug.page==='/check.html' && bug.source?.fn==='checkout' && bug.source?.property==='price')
    return {key:'practice-checkout',origin:dashboard,path:'/check.html',practice:true};
  if(['/check.html','/accuracy.html','/notification-practice'].includes(bug.page))return null;
  try{
    if(origin && siteOrigin(origin)===origin && /^cls_[a-f0-9]{10}$/.test(bug.fingerprint))
      return {key:bug.fingerprint,origin,path:'/bugreplay-check.html',practice:false};
  }catch{ /* A website must be configured first. */ }
  return null;
}

export function latestReturn(bug,reports=[]){
  if(!bug.fingerprint)return;
  const since=Date.parse(bug.liveCheck?.checkedAt||bug.closedAt);
  return reports.filter(b=>b.id!==bug.id && b.projectId===bug.projectId && b.fingerprint===bug.fingerprint &&
    Date.parse(b.createdAt)>since).sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt))[0];
}

// The dashboard never evaluates site code or uses a URL from the report.
export function runCheck({key,origin,path},signal,timeout=15000){
  return new Promise(resolve=>{
    if(signal.aborted || !window.crypto?.randomUUID)return resolve('inconclusive');
    const id=window.crypto.randomUUID();
    const frame=document.createElement('iframe');
    frame.hidden=true;
    frame.title='BugReplay test';
    frame.referrerPolicy='no-referrer';
    frame.sandbox='allow-scripts allow-same-origin';
    function receive(e){
      const data=e.data;
      if(e.source===frame.contentWindow && e.origin===origin && data?.type==='br:result' &&
        data.key===key && data.id===id && ['passed','failed','inconclusive'].includes(data.outcome))finish(data.outcome);
    }
    function finish(result){
      clearTimeout(timer);
      window.removeEventListener('message',receive);
      signal.removeEventListener('abort',stop);
      frame.onload=null;
      frame.remove();
      resolve(result);
    }
    const stop=()=>finish('inconclusive');
    const timer=setTimeout(stop,timeout);
    signal.addEventListener('abort',stop);
    window.addEventListener('message',receive);
    frame.onload=()=>frame.contentWindow?.postMessage({type:'br:check',key,id},origin);
    frame.src=origin+path+'?run='+id+'#bugreplay-retest';
    document.body.appendChild(frame);
  });
}
