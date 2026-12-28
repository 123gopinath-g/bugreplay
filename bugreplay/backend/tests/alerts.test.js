const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const config = require('../src/config');
const {connectDatabase} = require('../src/db');
const {app} = require('../src/index');

test('web push isolates owners, groups duplicates and removes expired devices', async t => {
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
  const provider=require('web-push');
  const sub={endpoint:'https://fcm.googleapis.com/fcm/send/test',
    keys:{auth:'a'.repeat(22),p256dh:provider.generateVAPIDKeys().publicKey}};
  const sent=[];
  let expired=false;
  t.mock.method(provider,'sendNotification',async (target,data,options)=>{
    if(expired) throw Object.assign(Error(),{statusCode:410});
    const request=provider.generateRequestDetails(target,data,options);
    sent.push({data:JSON.parse(data),encrypted:Buffer.isBuffer(request.body)});
  });
  await call('alerts/key','','GET',undefined,401);
  const keys=await call('alerts/key',a);
  assert.deepEqual(Object.keys(keys),['publicKey']);
  assert.equal(keys.publicKey,(await call('alerts/key',b)).publicKey);
  const post=(route,token,body=sub,status=204)=>call('alerts/'+route,token,'POST',body,status);
  await post('subscribe',a,{...sub,endpoint:'https://example.org/fake'},400);
  await post('subscribe',a);
  await post('test',b,sub,404);
  await post('unsubscribe',b);
  await post('test',a);
  assert.deepEqual(sent,[{data:{test:true},encrypted:true}]);
  const ingest=()=>call('bugs/ingest','','POST',{title:'Sensitive text',consentGranted:true,severity:'high'},201,project.apiKey);
  const {bug}=await ingest();
  await ingest();
  assert.equal(sent.length,2);
  assert.deepEqual(sent[1].data,{id:bug.id,severity:'high'});
  const {sendAlert}=require('../src/push');
  const repeat=(severity,projectId=project.id)=>sendAlert(project.ownerId,
    {projectId,id:'example',fingerprint:'repeat',severity});
  const start=Date.now();
  const clock=t.mock.method(Date,'now',()=>start);
  await Promise.all(Array.from({length:100},()=>repeat('medium')));
  assert.equal(sent.length,3);
  await repeat('low');
  assert.equal(sent.length,3);
  await repeat('high');
  await repeat('medium');
  assert.equal(sent.length,4);
  assert.equal(sent.at(-1).data.severity,'high');
  await repeat('medium','second');
  assert.equal(sent.length,5);
  clock.mock.mockImplementation(()=>start+300001);
  await repeat('medium');
  assert.equal(sent.length,6);
  clock.mock.restore();
  const event={title:'Checkout',errorMessage:'Failed checkout',page:'/check.html',consentGranted:true,
    pageSession:'10000000-0000-4000-8000-000000000001'};
  const send=payload=>call('bugs/ingest','','POST',payload,201,project.apiKey);
  const first=await send(event);
  const uri='bugs/'+first.bug.id+'/impact';
  const rule={step:'Checkout',currency:'INR',unitMinor:100000,rateBps:5000,alerts:true};
  const before=await call('bugs?projectId='+project.id,a);
  await call(uri,b,'PUT',{rule},404);
  await call(uri,a,'PUT',{rule:{...rule,rateBps:20000}},400);
  await call(uri,a,'PUT',{rule});
  const updated=await call('bugs?projectId='+project.id+'&since='+before.revision,a);
  const group=updated.clusters.find(c=>c.title==='Checkout');
  assert.equal(group.impact.amount,50000);
  assert.equal(group.practice,true);
  assert.ok(!sent.at(-1).data.impact);
  await send({...event,severity:'high'});
  for(let i=0;i<40&&!sent.at(-1).data.impact;i++)await new Promise(done=>setTimeout(done,10));
  assert.match(sent.at(-1).data.impact,/Practice · Checkout error · 1 page session · ₹500/);
  assert.ok(!JSON.stringify(sent).includes(event.pageSession));
  await call(uri,a,'PUT',{rule:null});
  assert.equal((await call('bugs/clusters',a)).clusters.find(c=>c.title==='Checkout').impact.rule,null);
  // The previous alert is still cooling down. Closing one of two reports isn't a fix.
  const close=(id,status)=>call('bugs/'+id,a,'PATCH',{status,verificationNotes:'Private fix notes'});
  await close(first.bug.id,'verified');
  const third=await send(event);
  assert.equal((await call('bugs/'+third.bug.id,a)).bug.regressionOf,undefined);
  const list=async()=> (await call('bugs?projectId='+project.id,a)).bugs.filter(r=>r.title==='Checkout');
  for (const r of await list()) if (r.status!=='verified') await close(r.id,'resolved');
  const beforeReturn=sent.length;
  const returned=await send({...event,regressionOf:'spoofed'});
  for(let i=0;i<50 && sent.length===beforeReturn;i++) await new Promise(done=>setTimeout(done,10));
  assert.equal(sent.length,beforeReturn+1);
  assert.deepEqual(sent.at(-1).data,{id:returned.bug.id,severity:'medium',regression:true});
  const detail=(await call('bugs/'+returned.bug.id,a)).bug;
  assert.ok(detail.regressionOf && detail.regressionOf!=='spoofed');
  assert.equal((await call('bugs/'+detail.regressionOf,a)).bug.verificationNotes,'Private fix notes');
  await call('bugs/'+detail.regressionOf,b,'GET',undefined,404);
  const again=await send(event);
  assert.equal((await call('bugs/'+again.bug.id,a)).bug.regressionOf,detail.regressionOf);
  assert.equal(sent.length,beforeReturn+1);
  const current=async()=> (await call('bugs/clusters',a)).clusters.find(c=>c.title==='Checkout');
  assert.equal((await current()).regression,true);
  await close(returned.bug.id,'resolved');
  await close(again.bug.id,'verified');
  assert.ok(!(await current()).regression);
  const next=await send(event);
  assert.ok([returned.bug.id,again.bug.id].includes((await call('bugs/'+next.bug.id,a)).bug.regressionOf));
  assert.equal(sent.length,beforeReturn+2);
  assert.ok(!JSON.stringify(sent).includes('Private fix notes'));
  expired=true;
  await post('test',a,sub,502);
  assert.equal((await post('status',a,sub,200)).enabled,false);
  await post('subscribe',a);
  await post('unsubscribe',a);
  await post('test',a,sub,404);
});

test('notification clicks open only the dashboard report URL',async()=>{
  const listeners={};
  let shown,url;
  const self={location:{origin:'https://dashboard.example'},addEventListener:(name,fn)=>listeners[name]=fn,
    clients:{openWindow:value=>{url=value;}},registration:{showNotification:(_,options)=>{shown=options;}}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../../frontend/public/alerts-sw.js'),'utf8'),{URL,self});
  listeners.push({data:{json:()=>({id:'a123',severity:'high',title:'private'})},waitUntil(){}});
  assert.ok(!shown.body.includes('private'));
  listeners.push({data:{json:()=>({id:'a123',regression:true,ticket:'ticket',repo:'example/test'})},waitUntil(){}});
  assert.match(shown.body,/Possible regression/);
  assert.match(shown.body,/approve a fix/);
  listeners.push({data:{json:()=>({id:'a123',severity:'high',impact:'1 page session · ₹500 estimated at risk (24h). '})},waitUntil(){}});
  assert.match(shown.body,/₹500 estimated at risk/);
  listeners.notificationclick({notification:{data:shown.data,close(){}},waitUntil(){}});
  assert.equal(url,'https://dashboard.example/#report=a123');
});

test('regressions require matching evidence and a fully closed project group',()=>{
  const {regressionReference}=require('../src/utils/clustering');
  const bug={projectId:'a',page:'/orders',errorMessage:'Checkout failed'};
  const old={...bug,id:'old',status:'verified',closedAt:'2026-01-01',updatedAt:'2026-05-01'};
  const last={...old,id:'last',status:'resolved',closedAt:'2026-03-01'};
  for(const other of [{projectId:'b'},{page:'/another'},{errorMessage:'Login failed'}]){
    assert.equal(regressionReference(bug,[{...old,...other}]),null);
  }
  assert.equal(regressionReference({...bug,errorMessage:''},[old]),null);
  assert.equal(regressionReference(bug,[old,{...last,status:'in_progress'}]),null);
  assert.deepEqual(regressionReference(bug,[last,old]),{id:'last',first:true});
  assert.deepEqual(regressionReference(bug,[last,{...bug,regressionOf:'last',status:'unresolved'}]),{id:'last',first:false});
});
