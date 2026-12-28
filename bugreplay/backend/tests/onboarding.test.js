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
  const pending=[];
  const w={crypto:require('node:crypto'),location:{href:origin+'/#bugreplay-check',origin,hash:'#bugreplay-check'},
    addEventListener:(name,fn)=>{events[name]=fn;},confirm:()=>approved,alert:finish,
    fetch:async(url,opts)=>{
      sent.push({url,opts});
      const sending=fetch(url,{...opts,headers:{...opts.headers,origin}});
      pending.push(sending);
      return sending;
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
  // Four independent click events in a single consent period.
  w.BugReplay.setConsent(true);
  const start=pending.length;
  const file=origin+'/index.html';
  for(let i=0;i<4;i++){
    events.click({target:{tagName:'BUTTON'},clientX:10,clientY:10});
    const error=new TypeError("Cannot read properties of null (reading 'price')");
    error.stack=error.toString()+'\n    at checkout ('+file+':31:18)';
    events.error({error,filename:file,lineno:31,colno:18});
  }
  const results=await Promise.all(pending.slice(start));
  assert.deepEqual(results.map(r=>r.status),[201,201,201,201]);
  const dashboard=await api('bugs?projectId='+project.id,undefined,owner,'GET',200);
  const group=dashboard.clusters.find(row=>row.title==='TypeError');
  assert.equal(group.count,4);
  assert.equal(group.pageSessions,1);
  assert.equal(new Set(group.bugIds.map(row=>row.code)).size,4);
  assert.equal(dashboard.stats.total,5);
  await save('');
  assert.equal(await w.BugReplay.checkConnection(),false);
});

test('checkout test shows real receipts, tracks out-of-order arrivals and labels failed requests',async()=>{
  const html=fs.readFileSync(path.join(__dirname,'../../frontend/public/check.html'),'utf8');
  const elements={};
  const createElement=()=>({dataset:{},children:[],append(child){this.children.push(child);},
    prepend(child){this.children.unshift(child);}});
  const document={createElement,querySelector:id=>elements[id]??=createElement()};
  const queue=[];
  const window={fetch:()=>new Promise((resolve,reject)=>queue.push({resolve,reject}))};
  const location=new URL('https://test.example/check.html#sample');
  const ctx=vm.createContext({window,document,URL,location,history:{replaceState(){}}});
  const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  vm.runInContext(scripts[0][1],ctx);
  Object.assign(window,{location,addEventListener(){}});
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../../sdk/bugreplay.js'),'utf8'),ctx);
  ctx.BugReplay=window.BugReplay;
  vm.runInContext(scripts[1][1],ctx);
  const consent=elements['#consent'];
  consent.checked=true;
  consent.onchange();
  const reports=Array.from({length:4},()=>window.BugReplay.report({title:'test'}));
  assert.match(elements['#result'].textContent,/0 saved · 4 pending/);
  queue[2].resolve(Response.json({bug:{code:'BUG-003'}},{status:201}));
  queue[0].resolve(Response.json({bug:{code:'BUG-001'}},{status:201}));
  queue[1].resolve(Response.json({},{status:429}));
  queue[3].reject(Error('Network unavailable'));
  await Promise.all(reports);
  assert.equal(elements['#result'].textContent,'2 saved · 0 pending · 2 unconfirmed');
  const rows=elements['#log'].children.map(row=>row.children[0].textContent);
  assert.match(rows[0],/Network error/);
  assert.match(rows[1],/BUG-003/);
  assert.match(rows[2],/Limit reached/);
  assert.match(rows[3],/BUG-001/);
});
