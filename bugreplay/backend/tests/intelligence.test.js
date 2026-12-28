const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const config = require('../src/config');
const {connectDatabase} = require('../src/db');
const {app} = require('../src/index');

test('question classification is private, optional and scoped to owned projects', async t => {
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
  const ask=(token,question,status=200)=>call('bugs/intelligence',token,'POST',
    {question,projectId:p.id,extra:'unrelated-private-field'},status);
  await ask('','test',401);
  await ask(b,'test',404);
  await ask(a,' ',400);
  await ask(a,'x'.repeat(241),400);
  assert.deepEqual(await ask(a,'Fix first?'),{intent:null});
  config.geminiApiKey='test-only';
  config.geminiModel='example';
  let label='priority',payload;
  t.mock.method(require('axios'),'post',async(url,data)=>{
    payload=JSON.stringify(data);
    if(label===null)throw Error('Offline');
    return {data:{candidates:[{content:{parts:[{text:label}]}}]}};
  });
  assert.deepEqual(await ask(a,'Fix first?'),{intent:'priority'});
  assert.match(payload,/Fix first/);
  for(const value of [p.id,p.apiKey,'unrelated-private-field','test-only'])assert.ok(!payload.includes(value));
  label='unapproved response';
  assert.deepEqual(await ask(a,'Fix first?'),{intent:null});
  label=null;
  assert.deepEqual(await ask(a,'Fix first?'),{intent:null});
});
