const brand='BugReplay';
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('push',event=>{
  const data=event.data?.json()||{};
  const id=/^[a-zA-Z0-9_-]{1,100}$/.test(data.id||'')?data.id:'';
  if(['assigned','resolved'].includes(data.kind) && /^[a-f0-9]{24}$/.test(data.project) && /^[a-f0-9]{24}$/.test(id)){
    event.waitUntil(self.registration.showNotification(brand,{
      body:data.kind==='assigned'?'A bug was assigned to you. Tap to view the team board.':'A bug was resolved. Tap to review.',
      tag:'team-'+id,data:{team:data.project+'.'+id}
    }));
    return;
  }
  const severity=['high','medium','low'].includes(data.severity)?data.severity:'';
  const ticket=id&&data.ticket;
  const buttons=ticket && typeof Notification!=='undefined' && Notification.maxActions>=2;
  const options={
    body:data.test?'Your browser alerts are working.':ticket?
      (buttons?'Open a fix PR in '+data.repo+'?':'Open the report to approve a fix for '+data.repo+'.'):
      (severity?'New '+severity+' priority report.':'New report.')+' Tap to view the diagnosis.',
    tag:id||'alert-test',data:{id,ticket}
  };
  if(!data.test && typeof data.impact==='string')options.body=data.impact+options.body;
  if(!data.test && data.regression===true)options.body='Possible regression. A closed bug returned. '+options.body;
  if(buttons)options.actions=[{action:'yes',title:'Yes, open PR'},{action:'no',title:'No'}];
  event.waitUntil(self.registration.showNotification(brand,options));
});
async function respond(id,ticket,decision){
  let result={};
  try{
    const response=await fetch('/api/autofix/respond',{method:'POST',credentials:'omit',redirect:'error',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket,decision})});
    if(response.ok)result=await response.json();
  }catch{}
  if(decision==='no'&&result.status==='declined')return;
  const messages={
    opened:'Pull request opened. Tap to review on GitHub.',
    branch:'Branch created. Open the report to finish the pull request.',
    working:'Already working on this report.',declined:'Fix declined. No changes made.',
    expired:'Approval expired. Open the report to check the connection.',
    review:'AutoFix needs review. Check the report and repository.'
  };
  const url=result.status==='opened'&&/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/.test(result.url)?result.url:null;
  await self.registration.showNotification(brand,{tag:id,body:messages[result.status]||
    'Could not confirm this action. Open the report to check its status.',data:{id,url}});
}
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const {id,ticket,url}=event.notification.data||{};
  if(ticket&&['yes','no'].includes(event.action)){
    event.waitUntil(respond(id,ticket,event.action));
    return;
  }
  const report=new URL('/',self.location.origin);
  const team=event.notification.data?.team;
  if(typeof team==='string' && /^[a-f0-9]{24}\.[a-f0-9]{24}$/.test(team))report.hash='team='+team;
  else if(id)report.hash='report='+encodeURIComponent(id);
  const destination=/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/.test(url)?url:report.href;
  event.waitUntil(self.clients.openWindow(destination));
});
