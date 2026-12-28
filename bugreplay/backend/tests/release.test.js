const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const config = require('../src/config');
const {connectDatabase} = require('../src/db');
const {app} = require('../src/index');

test('local API separates accounts and accepts only keyed, consented reports', async t => {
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
    if(status<300) return r.json();
  }
  const register = async name => (await call('auth/register','','POST',{name,email:name+'@example.test',password:'local-test-pass'},201)).token;
  const a=await register('a'), b=await register('b');
  const {project:p}=await call('projects',a,'POST',{name:'Store'},201);
  assert.deepEqual((await call('projects',b)).projects,[]);
  const pageSession='be73c81b-77cd-4df8-8c56-5d321f4bfb55';
  const ingest = (key,consentGranted,status) => call('bugs/ingest','','POST',{title:'HTTP 500',consentGranted,pageSession},status,key);
  await ingest('',true,401);
  await ingest('invalid',true,401);
  await ingest(p.apiKey,false,403);
  await ingest(p.apiKey,undefined,403);
  const {bug}=await ingest(p.apiKey,true,201);
  assert.deepEqual(Object.keys(bug).sort(),['code','id']);
  assert.equal((await call('bugs/'+bug.id,a)).bug.projectId,p.id);
  assert.equal((await call('bugs',a)).bugs.length,1);
  assert.deepEqual((await call('bugs',b)).bugs,[]);
  assert.deepEqual((await call('bugs/clusters',b)).clusters,[]);
  for(const [method,route] of [['GET','bugs?projectId='+p.id],['GET','bugs/clusters?projectId='+p.id],
    ['DELETE','projects/'+p.id],['POST','bugs'],['GET','bugs/'+bug.code],['PATCH','bugs/'+bug.id],['DELETE','bugs/'+bug.id],
    ['POST','bugs/'+bug.id+'/analyze'],['POST','bugs/'+bug.id+'/playwright'],['POST','bugs/'+bug.id+'/github-issue'],
    ['GET','bugs/'+bug.id+'/github-markdown']]) {
    await call(route,b,method,method==='GET'?undefined:{projectId:p.id},404);
  }
  await call('settings/reset-demo',b,'POST',{},403);
  await call('settings/cleanup',b,'POST',{},403);
  await call('settings',b,'PUT',{},403);
  const snapshot=await call('bugs?projectId='+p.id,a);
  assert.equal(snapshot.clusters.length,1);
  assert.equal(snapshot.clusters[0].pageSessions,1);
  assert.ok(!JSON.stringify(snapshot).includes(pageSession));
  assert.ok(!JSON.stringify(snapshot).includes('sessionDigest'));
  assert.equal((await call('bugs/'+bug.id,a)).bug.sessionDigest,undefined);
  assert.equal((await call('bugs?since='+snapshot.revision,a)).unchanged,true);
  await call('settings/test-gemini','','POST',{},401);
  assert.equal((await call('settings/test-gemini',a,'POST',{})).connected,false);
  await call('bugs/'+bug.id,a,'PATCH',{status:'resolved'});
  assert.notEqual((await call('bugs?since='+snapshot.revision,a)).revision,snapshot.revision);
  await call('bugs/'+bug.id,a,'DELETE');
  assert.equal((await fetch(base+'/sdk/bugreplay.js')).status,200);
  const sub='auth/subscription';
  const {db}=require('../src/db');
  const {usage}=require('../src/plans');
  const usageA=await call(sub,a);
  assert.equal(usageA.used,1); // deleting a report cannot recover quota
  assert.equal((await call(sub,b)).used,0);
  for(let i=1;i<100;i++) await db.users.adjust(p.ownerId,usageA.month,1,100);
  await ingest(p.apiKey,true,429);
  await call('bugs',a,'POST',{projectId:p.id,title:'Manual'},429);
  await call(sub+'/preview',a,'POST',{plan:'invalid'},400);
  const upgrade=await call(sub+'/preview',a,'POST',{plan:'developer'});
  assert.equal(upgrade.remaining,1900);
  await ingest(p.apiKey,true,201);
  const user=await db.users.findById(p.ownerId);
  assert.equal(usage(user,new Date(usageA.reset)).used,0);
  const crypto=require('node:crypto');
  const digest=s=>crypto.createHash('sha256').update(s).digest('hex');
  const expired='a'.repeat(64), fresh='b'.repeat(64);
  const password='replacement-password';
  await db.users.issue(p.ownerId,digest(expired),Date.now()-1000000);
  await call('auth/reset-password','','POST',{token:expired,password},400);
  await db.users.issue(p.ownerId,digest(fresh),Date.now());
  await call('auth/reset-password','','POST',{token:fresh,password});
  await call('auth/reset-password','','POST',{token:fresh,password},400);
  await call('auth/me',a,'GET',undefined,401);
  await call('auth/login','','POST',{email:user.email,password});
  await call('auth/me',b);
});
test('SDK opts in, drops form data and clears click history on withdrawal', async () => {
  const events={},reports=[];
  const w={crypto:require('node:crypto'),location:{href:'https://example.test/'},innerWidth:100,innerHeight:100,
    addEventListener:(name,fn)=>{events[name]=fn;},
    fetch:async (url,opts)=>{if(opts?.body)reports.push(JSON.parse(opts.body));return {status:500,ok:false};}};
  vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,'../../sdk/bugreplay.js'),'utf8'),{window:w,URL});
  const sdk=w.BugReplay;
  sdk.init({endpoint:'/api/bugs/ingest',apiKey:'test'});
  const click=()=>events.click({target:{tagName:'BUTTON',innerText:'private'},clientX:1,clientY:1});
  click();events.error({});assert.equal(reports.length,0);
  sdk.setConsent(true);click();
  assert.equal(events.input,undefined);
  assert.equal((await w.fetch('/private?token=private')).status,500);
  assert.equal(reports[0].interactions.length,1);
  assert.equal(JSON.stringify(reports).includes('private'),false);
  sdk.setConsent(false);click();events.error({});assert.equal(reports.length,1);
  sdk.setConsent(true);events.error({});assert.equal(reports[1].interactions.length,0);
  await sdk.report({title:'second'});
  assert.ok(reports[0].pageSession);
  assert.notEqual(reports[0].pageSession,reports[1].pageSession);
  assert.equal(reports[1].pageSession,reports[2].pageSession);
  delete w.crypto;
  sdk.setConsent(true);
  await sdk.report({title:'no uuid'});
  assert.equal(reports[3].pageSession,undefined);
});
