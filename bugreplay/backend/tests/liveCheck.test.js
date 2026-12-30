const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const config = require('../src/config');
const {connectDatabase} = require('../src/db');
const {app} = require('../src/index');

test('live checks bind to owner and site without changing bug status', async t => {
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
  const receipt=await call('bugs/ingest','','POST',{title:'Checkout',consentGranted:true},201,project.apiKey);
  const route='bugs/'+receipt.bug.id;
  const origin='https://site.example';
  const liveCheck={outcome:'passed',origin,checkedAt:'invalid',extra:'ignored'};
  await call(route,b,'PATCH',{liveCheck},404);
  await call(route,a,'PATCH',{liveCheck},400);
  await call('projects/'+project.id+'/sdk-origin',a,'PUT',{origin});
  for(const input of [null,{origin,outcome:'maybe'},{...liveCheck,origin:'practice'}])
    await call(route,a,'PATCH',{liveCheck:input},400);
  await call(route,a,'PATCH',{liveCheck,status:'verified'},400);
  for(const outcome of ['failed','passed','inconclusive']){
    await call(route,a,'PATCH',{liveCheck:{...liveCheck,outcome}});
    const {bug}=await call(route,a);
    assert.equal(bug.status,'unresolved');
    assert.equal(bug.liveCheck.outcome,outcome);
    assert.ok(Date.parse(bug.liveCheck.checkedAt));
    assert.equal(bug.liveCheck.extra,undefined);
  }
  for(const [url,policy] of [['/check.html','SAMEORIGIN'],['/api/health','DENY']]){
    const response=await fetch(base+url);
    assert.equal(response.headers.get('x-frame-options'),policy);
  }
});
