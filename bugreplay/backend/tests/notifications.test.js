const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const config = require('../src/config');
const {connectDatabase} = require('../src/db');
const {app} = require('../src/index');

test('alerts respect account consent, grouping, roles and revocation', async t => {
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(),'br-test-'));
  Object.assign(config,{mongodbUri:'',localDbPath:path.join(dir,'db.json'),geminiApiKey:'',githubToken:''});
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  await connectDatabase();
  const server = app.listen(0,'127.0.0.1');
  await require('events').once(server,'listening');
  t.after(()=> server.close());
  const base = 'http://127.0.0.1:'+server.address().port;
  async function call(route,token='',method='GET',data,status=200,key='') {
    const r = await fetch(base+'/api/'+route,{method,headers:{'Content-Type':'application/json',
      Authorization:'Bearer '+token,'x-bugreplay-key':key},body:JSON.stringify(data)});
    assert.equal(r.status,status,method+' '+route+' returned '+r.status);
    if(status<300 && status!==204) return r.json();
  }
  const register = async name => (await call('auth/register','','POST',{name,email:name+'@example.test',password:'local-test-pass'},201)).token;
  const a=await register('alpha'), b=await register('beta');
  const {project}=await call('projects',a,'POST',{name:'Contact'},201);
  Object.assign(process.env,{SMTP_URL:'smtp://example.test',MAIL_FROM:'app@example.test',APP_ORIGIN:base});
  const emails=[],push=[];
  const provider=require('web-push');
  t.mock.method(provider,'sendNotification',async(sub,data)=>push.push({to:sub.endpoint,data:JSON.parse(data)}));
  t.mock.method(require('nodemailer'),'createTransport',()=>({sendMail:async msg=>emails.push(msg)}));
  const alert=(user,path,data,status=204)=>call('alerts/'+path,user,'POST',data,status);
  const team=(user,path,data)=>call('team/'+project.id+'/'+path,user,'POST',data);
  const ingest=severity=>call('bugs/ingest','','POST',{title:'Confidential',errorMessage:'Private exception',severity,consentGranted:true},201,project.apiKey);
  await ingest('low');
  assert.equal(emails.length,0);
  await alert(a,'email/test',{},403);
  for(const who of [a,b]){
    await alert(who,'email/request');
    const token=emails.pop().text.split('#alerts=')[1];
    await alert(who===a?b:a,'email/confirm',{token},400);
    await alert(who,'email/confirm',{token});
    await alert(who,'email/confirm',{token},400);
    const prefs=await call('alerts/preferences',who);
    assert.deepEqual(prefs,{emailAlerts:true,configured:true,teamPush:false});
  }
  await alert(a,'email/test');
  assert.equal(emails.pop().to.address,'alpha@example.test');
  const {bug}=await ingest('low');
  await ingest('low');
  assert.equal(emails.length,1);
  assert.ok(emails.pop().text.includes('#report='+bug.id));
  await ingest('high');
  assert.equal(emails.length,1);
  assert.doesNotMatch(JSON.stringify(emails.pop()),/Confidential|Private exception/);
  await team(a,'invite',{email:'beta@example.test'});
  await team(b,'accept',{token:emails.pop().text.split('#join=')[1].split('.')[1]});
  const member=(await call('team/'+project.id,b)).people.find(p=>p.role==='member').id;
  for(const who of [a,b]){
    await alert(who,'subscribe',{endpoint:'https://fcm.googleapis.com/'+(who===a?'owner':'member'),
      keys:{auth:'a'.repeat(22),p256dh:provider.generateVAPIDKeys().publicKey}});
    await call('alerts/team-push',who,'PUT',{enabled:true});
  }
  const bugPath='bugs/'+bug.id;
  await team(a,bugPath,{action:'assign',value:member});
  await team(a,bugPath,{action:'assign',value:member});
  assert.equal(emails.length,1);
  const assigned=emails.pop();
  assert.equal(assigned.to.address,'beta@example.test');
  assert.ok(assigned.text.includes('#team='+project.id+'.'+bug.id));
  assert.equal(push.length,1);
  assert.deepEqual(push.pop(),{to:'https://fcm.googleapis.com/member',data:{kind:'assigned',project:project.id,id:bug.id}});
  await team(b,bugPath,{action:'status',value:'resolved'});
  await team(b,bugPath,{action:'status',value:'resolved'});
  assert.equal(emails.length,1);
  assert.equal(emails.pop().to.address,'alpha@example.test');
  assert.equal(push.pop().to,'https://fcm.googleapis.com/owner');
  await call(bugPath,a,'PATCH',{status:'in_progress'});
  await call(bugPath,a,'PATCH',{status:'resolved'});
  assert.equal(emails.pop().to.address,'beta@example.test');
  assert.equal(push.pop().data.kind,'resolved');
  await call('alerts/email',b,'DELETE',undefined,204);
  await call('alerts/team-push',b,'PUT',{enabled:false});
  await team(a,'bugs/'+(await ingest('medium')).bug.id,{action:'assign',value:member});
  assert.equal(emails.length,0);
  assert.equal(push.filter(x=>x.to.endsWith('/member')).length,0);
  await alert(b,'email/test',{},403);
});

test('team push opens the scoped board without AutoFix actions',()=>{
  const handlers={};
  let options,url;
  const self={location:{origin:'https://app.example'},addEventListener:(key,fn)=>handlers[key]=fn,
    registration:{showNotification:(_,data)=>options=data},clients:{openWindow:x=>url=x}};
  require('node:vm').runInNewContext(fs.readFileSync(path.join(__dirname,'../../frontend/public/alerts-sw.js'),'utf8'),{self,URL});
  const project='a'.repeat(24),id='b'.repeat(24);
  for(const kind of ['assigned','resolved']){
    handlers.push({data:{json:()=>({project,id,kind,ticket:'ignore'})},waitUntil(){}});
    assert.equal(options.actions,undefined);
    assert.ok(options.body.includes(kind));
    handlers.notificationclick({notification:{data:options.data,close(){}},waitUntil(){}});
    assert.equal(url,'https://app.example/#team='+project+'.'+id);
  }
});
