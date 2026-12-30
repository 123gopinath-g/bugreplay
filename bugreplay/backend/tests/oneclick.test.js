const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const config = require('../src/config');
const {connectDatabase} = require('../src/db');
const {app} = require('../src/index');

test('GitHub consent, repository ownership, refresh and one-time push approvals', async t => {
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
  const oauth=require('../src/autofix/github');
  const store=require('../src/autofix/store');
  const actions=require('../src/autofix');
  const owner=project.ownerId;
  const post=(action,body={},status=200,token=a)=>call('autofix/'+action,token,'POST',{project:project.id,...body},status);
  delete process.env.GITHUB_APP_CLIENT_ID;
  assert.equal((await post('status')).configured,false);
  Object.assign(process.env,{GITHUB_APP_CLIENT_ID:'mock',GITHUB_APP_CLIENT_SECRET:'mocksecret',
    GITHUB_APP_SLUG:'demo',AUTOFIX_ORIGIN:'https://demo.example'});
  const real=global.fetch;
  const writes=[];
  let file='src/checkout.js';
  let example='function checkout(product) {\n  return product.price;\n}\n';
  const ref='a'.repeat(40),tree='b'.repeat(40),blob='c'.repeat(40);
  const repo={id:137,full_name:'example/shop',default_branch:'trunk',permissions:{push:true}};
  let grants=0;
  t.mock.method(global,'fetch',async (url,options)=>{
    if(url.startsWith(base))return real(url,options);
    if(url==='https://github.com/login/oauth/access_token'){
      grants++;
      return Response.json({access_token:'ghu_demo',expires_in:grants===1?30:28800,refresh_token:'refresh_private'});
    }
    const route=url.replace('https://api.github.com','').replace('/repos/example/shop','');
    if(options.method==='POST')writes.push({route,body:JSON.parse(options.body)});
    const data={
      '/user':{login:'alpha',id:100},
      '/user/installations?per_page=100':{installations:[{id:15}]},
      '/user/installations/15/repositories?per_page=100&page=1':{repositories:[repo]},
      '':repo,
      '/git/ref/heads/trunk':{object:{sha:ref}},
      ['/git/commits/'+ref]:{tree:{sha:tree}},
      ['/git/trees/'+tree+'?recursive=1']:{tree:[{type:'blob',path:file,mode:'100644',size:example.length,sha:blob}]},
      ['/git/blobs/'+blob]:{sha:blob,encoding:'base64',content:Buffer.from(example).toString('base64')},
      '/git/trees':{sha:'d'.repeat(40)},'/git/commits':{sha:'e'.repeat(40)},
      '/git/refs':{ref:writes.at(-1)?.body.ref,object:{sha:'e'.repeat(40)}},'/pulls':{number:12}
    };
    return Response.json(data[route]||{},{status:route in data?200:404});
  });
  t.mock.method(provider,'sendNotification',async (_,payload)=>{sent.push(JSON.parse(payload));});
  await call('alerts/subscribe',a,'POST',sub,204);
  await post('start',{},404,b);
  const {state,url}=await post('start');
  assert.ok(url.includes('code_challenge='));
  await post('connect',{state:'wrong',code:'code'},409);
  assert.equal(grants,0);
  await post('connect',{state,code:'code'});
  await post('connect',{state,code:'code'},409);
  assert.ok(!JSON.stringify(await store.get('account:'+owner)).includes('refresh_private'));
  assert.deepEqual((await post('repos')).choices,[{id:137,name:'example/shop'}]);
  assert.equal(grants,2);
  await post('enable',{repoId:138},403);
  await post('enable',{repoId:137});
  const ingest=async severity=>(await call('bugs/ingest','','POST',{
    title:'TypeError',errorMessage:"TypeError: Cannot read properties of null (reading 'price')",
    consentGranted:true,severity,source:{file:'checkout.js',fn:'checkout',property:'price',variable:'product',line:2}
  },201,project.apiKey)).bug.id;
  const id=await ingest('medium');
  for(let n=0;n<30&&!sent.length;n++)await new Promise(ok=>setTimeout(ok,10));
  const {ticket}=sent[0];
  assert.ok(ticket);
  assert.equal(writes.length,0);
  const reply=(ticket,decision,status=200)=>call('autofix/respond','','POST',{ticket,decision},status);
  await reply('invalid','yes',403);
  await call('autofix/report/'+id,b,'GET',undefined,404);
  const other=await actions.offer(owner,await require('../src/db').db.bugs.findById(id),sub.endpoint);
  const result=await Promise.all([reply(ticket,'yes'),reply(other.ticket,'yes')]);
  assert.ok(result.some(r=>r.status==='opened'),JSON.stringify(result));
  assert.deepEqual(writes.map(w=>w.route),['/git/trees','/git/commits','/git/refs','/pulls']);
  assert.match(writes[0].body.tree[0].content,/product == null/);
  assert.ok(writes[3].body.body.includes('6/6'));
  assert.equal(writes[3].body.base,'trunk');
  assert.equal((await call('autofix/report/'+id,a)).url,'https://github.com/example/shop/pull/12');
  await reply(ticket,'yes',403);
  const issue=await ingest('high');
  const propose=async id=>actions.offer(owner,await require('../src/db').db.bugs.findById(id),sub.endpoint);
  assert.equal((await reply((await propose(issue)).ticket,'no')).status,'declined');
  file='examples/notification-catalog.js';
  example=fs.readFileSync(path.join(__dirname,'../../',file),'utf8');
  const {bug:catalog}=await call('bugs/ingest','','POST',{
    consentGranted:true,title:'SyntaxError',errorMessage:'SyntaxError: JSON parsing failed',
    source:{file:'notification-catalog.js',fn:'catalogExample',line:3,column:15},severity:'medium'
  },201,project.apiKey);
  const jsonOffer=await propose(catalog.id);
  assert.equal(writes.length,4);
  assert.equal((await reply(jsonOffer.ticket,'yes')).status,'opened');
  assert.equal(writes[4].body.tree[0].path,file);
  assert.ok(writes[7].body.body.includes('9/9'));
  assert.match(writes[7].body.title,/JSON/);
  // Execute only this checked-in fixture using the exact proposed edit.
  const alerts=[];
  const run=vm.runInNewContext(writes[4].body.tree[0].content+';catalogExample',
    {window:{alert:msg=>alerts.push(msg)}});
  assert.equal(run('0'),0);
  assert.equal(run('['),undefined);
  assert.equal(alerts.length,1);
  file='examples/notification-coupon.js';
  example=fs.readFileSync(path.join(__dirname,'../../',file),'utf8');
  const couponReport={
    consentGranted:true,title:'TypeError',errorMessage:'TypeError: coupon is not a function',
    source:{file:'notification-coupon.js',fn:'couponExample',line:4,column:10,bindingHint:'number',variable:'coupon'},
    severity:'medium'
  };
  const {bug:coupon}=await call('bugs/ingest','','POST',couponReport,201,project.apiKey);
  const numberOffer=await propose(coupon.id);
  assert.equal(writes.length,8);
  assert.equal((await reply(numberOffer.ticket,'yes')).status,'opened');
  assert.equal(writes[8].body.tree[0].content,example.replace('return coupon();','return coupon;'));
  assert.match(writes[11].body.title,/numeric constant/);
  assert.doesNotMatch(writes[11].body.body,/alert|undefined/);
  const {bug:changed}=await call('bugs/ingest','','POST',couponReport,201,project.apiKey);
  example=example.replace('const coupon = 20','const coupon = loadCoupon()');
  assert.equal((await reply((await propose(changed.id)).ticket,'yes')).status,'review');
  assert.equal(writes.length,12);
  file='examples/notification-discount.js';
  example=fs.readFileSync(path.join(__dirname,'../../',file),'utf8');
  const typoReport={
    consentGranted:true,title:'ReferenceError',errorMessage:'ReferenceError: discountAmuont is not defined',
    source:{file:'notification-discount.js',fn:'discountExample',line:3,column:16},severity:'medium'
  };
  const {bug:typo}=await call('bugs/ingest','','POST',typoReport,201,project.apiKey);
  const typoOffer=await propose(typo.id);
  assert.equal(writes.length,12);
  assert.equal((await reply(typoOffer.ticket,'yes')).status,'opened');
  assert.equal(writes[12].body.tree[0].content,example.replace('discountAmuont','discountAmount'));
  assert.match(writes[15].body.title,/misspelled/);
  assert.doesNotMatch(writes[15].body.body,/alert|undefined/);
  const {bug:unknown}=await call('bugs/ingest','','POST',typoReport,201,project.apiKey);
  example=example.replace('discountExample(discountAmount)','discountExample()');
  assert.equal((await reply((await propose(unknown.id)).ticket,'yes')).status,'review');
  assert.equal(writes.length,16);
  file='examples/notification-orders.js';
  example=fs.readFileSync(path.join(__dirname,'../../',file),'utf8');
  const httpReport={consentGranted:true,title:'GET HTTP 500',errorMessage:'GET HTTP 500',
    source:{file:'notification-orders.js',fn:'ordersExample',line:3,column:26},severity:'medium',
    failedRequest:{method:'GET',url:'/orders',status:500}};
  const {bug:orders}=await call('bugs/ingest','','POST',httpReport,201,project.apiKey);
  const httpOffer=await propose(orders.id);
  assert.ok(httpOffer.ticket);
  assert.equal(writes.length,16);
  assert.equal((await reply(httpOffer.ticket,'yes')).status,'opened');
  assert.match(writes[16].body.tree[0].content,/if \(!response\.ok\)/);
  assert.match(writes[19].body.title,/HTTP response/);
  const {bug:mismatch}=await call('bugs/ingest','','POST',httpReport,201,project.apiKey);
  example=example.replace('/orders','/invoices');
  assert.equal((await reply((await propose(mismatch.id)).ticket,'yes')).status,'review');
  assert.equal(writes.length,20);
  file='examples/notification-items.js';
  example=fs.readFileSync(path.join(__dirname,'../../',file),'utf8');
  const arrayReport={consentGranted:true,title:'TypeError',errorMessage:"TypeError: Cannot read properties of undefined (reading 'price')",
    source:{file:'notification-items.js',fn:'firstPrice',line:3,column:19,property:'price'},severity:'medium'};
  const {bug:items}=await call('bugs/ingest','','POST',arrayReport,201,project.apiKey);
  const arrayOffer=await propose(items.id);
  assert.ok(arrayOffer.ticket);
  assert.equal(writes.length,20);
  assert.equal((await reply(arrayOffer.ticket,'yes')).status,'opened');
  assert.equal(writes[20].body.tree[0].content,example.replace('items[0].price','items?.[0]?.price'));
  assert.match(writes[23].body.title,/array/);
  assert.doesNotMatch(writes[23].body.body,/alert/);
  const {bug:badIndex}=await call('bugs/ingest','','POST',arrayReport,201,project.apiKey);
  example=example.replace('items[0]','items[next()]');
  assert.equal((await reply((await propose(badIndex.id)).ticket,'yes')).status,'review');
  assert.equal(writes.length,24);
  const last=await ingest('low');
  const stale=await propose(last);
  await post('disable');
  assert.equal((await reply(stale.ticket,'yes')).status,'expired');
  await post('enable',{repoId:137});
  const unsub=await propose(last);
  await call('alerts/unsubscribe',a,'POST',sub,204);
  await reply(unsub.ticket,'yes',403);
  await post('disconnect');
  assert.equal((await post('status')).login,undefined);
  assert.equal(writes.length,24);
});

test('worker buttons approve explicitly and ordinary taps only navigate',async()=>{
  const events={},shown=[],opened=[],requests=[];
  const self={location:{origin:'https://app.example'},addEventListener:(k,fn)=>events[k]=fn,
    registration:{showNotification:(_,n)=>shown.push(n)},clients:{openWindow:url=>opened.push(url)}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../../frontend/public/alerts-sw.js'),'utf8'),{
    URL,self,Notification:{maxActions:2},fetch:async(url,opts)=>{
      requests.push([url,JSON.parse(opts.body)]);
      return Response.json({status:'opened',url:'https://github.com/example/shop/pull/12'});
    }});
  let done;
  const waitUntil=p=>{done=p;};
  events.push({data:{json:()=>({id:'bug',ticket:'private',repo:'example/shop'})},waitUntil});
  assert.equal(shown[0].actions.length,2);
  const notification={close(){},data:shown[0].data};
  events.notificationclick({notification,waitUntil});
  assert.equal(requests.length,0);
  events.notificationclick({notification,action:'yes',waitUntil});
  await done;
  assert.equal(requests.length,1);
  assert.equal(requests[0][1].decision,'yes');
  assert.equal(shown[1].data.url,'https://github.com/example/shop/pull/12');
});
