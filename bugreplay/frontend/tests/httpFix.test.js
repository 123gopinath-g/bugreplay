import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {propose,target} from '../src/utils/guardFix.js';
import {checkGuard} from '../src/utils/guardChecks.js';

const source={file:'notification-orders.js',fn:'ordersExample',line:3,column:26};
const bug={source,errorMessage:'GET HTTP 500',failedRequest:{method:'GET',url:'/orders',status:500}};
const sample=readFileSync(new URL('../../examples/notification-orders.js',import.meta.url),'utf8');
const fix=text=>propose(bug,source.file,text);

test('GET guard skips error bodies, preserves JSON values and never retries',async()=>{
  const patch=fix(sample.replaceAll('\n','\r\n'));
  assert.equal(patch.checks.total,7);
  assert.ok(!patch.fixed.replaceAll('\r\n','').includes('\n'));
  assert.throws(()=>fix(patch.fixed));
  for(const status of [200,201,400,404,429,500,503]){
    let calls=0,reads=0,alerts=0;
    const result={status};
    const fetch=async path=>{
      assert.equal(path,'/orders');
      calls++;
      return {status,ok:status<300,json:async()=>{reads++;return result;}};
    };
    const orders=vm.runInNewContext(patch.fixed+';ordersExample',{fetch,window:{alert(){alerts++;}}});
    assert.equal(await orders(),status<300?result:undefined);
    assert.deepEqual([calls,reads,alerts],status<300?[1,1,0]:[1,0,1]);
  }
  const offline=vm.runInNewContext(patch.fixed+';ordersExample',{fetch:async()=>{throw Error('offline');}});
  await assert.rejects(offline(),/offline/);
  for(const after of [patch.after.replace('!response','response'),patch.after.replace('ok','status'),
    patch.after.replace('return;','return 0;'),patch.after.replace('json()','text()')])
    assert.throws(()=>checkGuard({...patch,after}));
});

test('rejects redacted or mismatched evidence, changed paths, options, shadowing and handled calls',()=>{
  for(const invalid of [{method:'POST'},{url:'[redacted]'},{url:'/orders?token=abc'},{status:200},{status:600}])
    assert.equal(target({...bug,failedRequest:{...bug.failedRequest,...invalid}}),null);
  for(const replacement of ["fetch('/other')","fetch('/orders', {})","fetch(path)","fetch('/orders?x')","client.fetch('/orders')"])
    assert.throws(()=>fix(sample.replace("fetch('/orders')",replacement)));
  for(const variant of [sample.replace('Example()','Example(fetch)'),sample.replace('Example()','Example(window)'),
    sample.replace('const response','let response'),sample.replace('return response','if (!response.ok) return;\n  return response'),
    sample.replace('response.json','other.json'),sample.replace('response.json','response.text'),sample+sample,'\n'+sample])
    assert.throws(()=>fix(variant));
});

test('SDK captures only a public GET caller and its report matches actual JS and inline HTML',async()=>{
  const reports=[];
  const w={location:new URL('https://shop.test/store.html'),addEventListener(){},
    fetch:async(url,opts)=>{if(opts?.body)reports.push(JSON.parse(opts.body));return {status:500,ok:false,json:async()=>0};}};
  const context=vm.createContext({window:w,URL});
  vm.runInContext(readFileSync(new URL('../../sdk/bugreplay.js',import.meta.url),'utf8'),context,
    {filename:'https://shop.test/sdk/bugreplay.js'});
  w.BugReplay.init({apiKey:'test',endpoint:'/ingest',publicPaths:['/orders'],consentGranted:true});
  context.fetch=w.fetch;
  const run=(code,file='https://shop.test/notification-orders.js?private=yes')=>
    vm.runInContext(code+';ordersExample()',context,{filename:file});
  await run(sample);
  assert.equal(reports[0].source.fn,'ordersExample');
  assert.equal(reports[0].source.line,3);
  assert.equal(propose(reports[0],source.file,sample).kind,'http');
  const html='<script>\n'+sample+'</script>';
  assert.equal(propose({...bug,source:{...source,file:'store.html',line:4}},'store.html',html).kind,'http');
  await run(sample.replace('/orders','/private'));
  await run(sample.replace('/orders','/orders?private=yes'));
  await run(sample,'https://other.test/notification-orders.js');
  for(const report of reports.slice(1))assert.equal(report.source,undefined);
  assert.equal(reports[1].failedRequest.url,'[redacted]');
  assert.doesNotMatch(JSON.stringify(reports),/private|const response|other\.test/);
  w.BugReplay.setConsent(false);
  await run(sample);
  assert.equal(reports.length,4);
});

test('awaited JSON patch preserves valid results and propagates parse failures',async()=>{
  const code=sample.replace('return response','return await response');
  const patch=fix(code);
  assert.match(patch.fixed,/return await response\.json\(\)/);
  let reads=0;
  const response={ok:false,json:async()=>{reads++;return false;}};
  const run=vm.runInNewContext(patch.fixed+';ordersExample',{fetch:async()=>response,window:{alert(){}}});
  assert.equal(await run(),undefined);
  assert.equal(reads,0);
  response.ok=true;
  assert.equal(await run(),false);
  assert.equal(reads,1);
  response.json=async()=>{throw new SyntaxError('bad body');};
  await assert.rejects(run(),/bad body/);
  assert.throws(()=>checkGuard({...patch,after:patch.after.replace('await ','')}));
  assert.throws(()=>fix(code.replace('await response.json()', 'await other.json()')));
});

test('stale HTTP status or method cannot generate an unrelated patch',()=>{
  for(const errorMessage of ['POST HTTP 500','GET HTTP 404']){
    assert.equal(target({...bug,errorMessage}),null);
  }
});
