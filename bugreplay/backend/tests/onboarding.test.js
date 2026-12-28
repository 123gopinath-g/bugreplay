const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const config=require('../src/config');
const {connectDatabase,db}=require('../src/db');
const {app}=require('../src/index');

test('website setup isolates projects and verifies the generated snippet without ingesting a report',{timeout:15000},async t=>{
  const dir=fs.mkdtempSync(path.join(require('os').tmpdir(),'br-setup-'));
  Object.assign(config,{mongodbUri:'',localDbPath:path.join(dir,'db.json'),geminiApiKey:'',githubToken:''});
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  await connectDatabase();
  const server=app.listen(0,'127.0.0.1');
  await require('events').once(server,'listening');
  t.after(()=>server.close());
  const base='http://127.0.0.1:'+server.address().port;
  const api=async(route,data,token,method='POST',status=201)=>{
    const r=await fetch(base+'/api/'+route,{method,headers:{'Content-Type':'application/json',
      Authorization:'Bearer '+(token||'')},body:JSON.stringify(data)});
    assert.equal(r.status,status,route);
    if(status<300)return r.json();
  };
  const register=async name=>(await api('auth/register',{name,email:name+'@example.test',password:'local-test-pass'})).token;
  const owner=await register('newowner'), other=await register('other');
  const {project}=await api('projects',{name:'Test site'},owner);
  const {project:second}=await api('projects',{name:'Second site'},owner);
  const origin='https://site.example';
  const save=(value,status=200,user=owner)=>api('projects/'+project.id+'/sdk-origin',{origin:value},user,'PUT',status);
  await save(origin,404,other);
  for(const value of ['*','null','https://*.example','http://public.example','https://example.com/path','file:///tmp',{}])
    await save(value,400);
  await save('http://localhost:5173');
  await save(origin);
  const list=await api('projects',undefined,owner,'GET',200);
  assert.equal(list.projects.find(p=>p.id===project.id).sdkOrigin,origin);
  const route=base+'/api/bugs/ingest/'+project.id;
  async function preflight(site,url=route){
    return fetch(url,{method:'OPTIONS',headers:{Origin:site,'Access-Control-Request-Method':'POST',
      'Access-Control-Request-Headers':'content-type,x-bugreplay-key'}});
  }
  const allowed=await preflight(origin);
  assert.equal(allowed.status,204);
  assert.equal(allowed.headers.get('access-control-allow-origin'),origin);
  assert.equal(allowed.headers.get('access-control-allow-credentials'),null);
  assert.match(allowed.headers.get('access-control-allow-headers'),/x-bugreplay-key/i);
  for(const url of [base+'/api/projects',base+'/api/bugs/ingest',base+'/api/bugs/ingest/'+second.id])
    assert.equal((await preflight(origin,url)).headers.get('access-control-allow-origin'),null);
  assert.equal((await preflight(origin+'.other.example')).status,403);
  const post=(site,key,body)=>fetch(route,{method:'POST',headers:{origin:site,'x-bugreplay-key':key,
    'Content-Type':'application/json'},body:JSON.stringify(body)});
  assert.equal((await post(origin,second.apiKey,{connectionCheck:true})).status,401);
  assert.equal((await post('https://wrong.example',project.apiKey,{consentGranted:true})).status,403);
  assert.equal((await post(origin,project.apiKey,{consentGranted:false})).status,403);
  const {siteSnippet}=await import('../../frontend/src/utils/siteSetup.js');
  const snippet=siteSnippet(new URL(base+'/api'),project);
  const sdkResponse=await fetch(base+'/sdk/bugreplay.js');
  const sdk=await sdkResponse.text();
  assert.ok(snippet.includes('src="'+base+'/sdk/bugreplay.js"'));
  const events={},sent=[];
  let finish;
  const confirmation=new Promise(resolve=>{finish=resolve;});
  let approved=false;
  const w={location:{href:origin+'/#bugreplay-check',origin,hash:'#bugreplay-check'},
    addEventListener:(name,fn)=>{events[name]=fn;},confirm:()=>approved,alert:finish,
    fetch:async(url,opts)=>{
      sent.push({url,opts});
      return fetch(url,{...opts,headers:{...opts.headers,origin}});
    }};
  const context=vm.createContext({window:w,URL});
  vm.runInContext(sdk,context);
  const init=snippet.split('<script>')[1].split('</script>')[0];
  vm.runInContext(init,context);
  assert.equal(sent.length,0);
  approved=true;
  vm.runInContext(init,context);
  assert.match(await confirmation,/BugReplay connected/);
  assert.equal(sent.length,1);
  assert.equal(sent[0].url,route);
  assert.equal(sent[0].opts.credentials,'omit');
  assert.deepEqual(JSON.parse(sent[0].opts.body),{connectionCheck:true});
  assert.deepEqual(await db.bugs.findAll({projectId:project.id}),[]);
  assert.equal((await w.BugReplay.report({title:'before consent'})).skipped,true);
  w.BugReplay.setConsent(true);
  assert.ok((await w.BugReplay.report({title:'after consent'})).bug.id);
  w.BugReplay.setConsent(false);
  assert.equal((await w.BugReplay.report({title:'withdrawn'})).skipped,true);
  assert.equal((await db.bugs.findAll({projectId:project.id})).length,1);
  await save('');
  assert.equal(await w.BugReplay.checkConnection(),false);
});
