import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {targetCheck,latestReturn,runCheck} from '../src/utils/liveCheck.js';

const origin='https://store.example', dashboard='https://dashboard.example';
const bug={id:'a',projectId:'p',fingerprint:'cls_0123456789',page:'/shop',liveCheck:{checkedAt:'2026-01-02'}};
const target=targetCheck(bug,origin,dashboard);

test('only the saved site is targeted and later matching reports stay within the project',()=>{
  assert.equal(target.path,'/bugreplay-check.html');
  assert.equal(targetCheck(bug,'http://insecure.example',dashboard),null);
  assert.equal(targetCheck({...bug,page:'/notification-practice'},origin,dashboard),null);
  const checkout={...bug,page:'/check.html',source:{fn:'checkout',property:'price'}};
  assert.equal(targetCheck(checkout,origin,dashboard).origin,dashboard);
  const newer={...bug,id:'b',createdAt:'2026-01-03'};
  assert.equal(latestReturn(bug,[{...newer,projectId:'other'},{...newer,createdAt:'2026-01-01'},{...newer,fingerprint:'other'}]),undefined);
  assert.equal(latestReturn(bug,[newer]),newer);
});

test('SDK accepts only its parent dashboard and runs the registered check once',async()=>{
  const sdk=readFileSync(new URL('../../sdk/bugreplay.js',import.meta.url),'utf8');
  for(const [run,expected] of [[async()=>true,'passed'],[()=>false,'failed'],[()=>{throw Error('private');},'failed'],[()=>1,'inconclusive']]){
    let receive,calls=0;
    const replies=[];
    const parent={postMessage:(data,to)=>replies.push({data,to})};
    const window={fetch(){throw Error('unexpected network');},parent,location:{hash:'#bugreplay-retest'},
      addEventListener:(_,fn)=>receive=fn,removeEventListener:()=>receive=null};
    vm.runInNewContext(sdk,{window,URL});
    window.BugReplay.registerFixCheck(dashboard,target.key,()=>{calls++;return run();});
    const data={type:'br:check',id:crypto.randomUUID(),key:target.key};
    await receive({source:parent,origin,data});
    await receive({source:{},origin:dashboard,data});
    await receive({source:parent,origin:dashboard,data:{...data,key:'other'}});
    assert.equal(calls,0);
    await receive({source:parent,origin:dashboard,data});
    assert.equal(receive,null);
    assert.equal(calls,1);
    assert.equal(replies[0].to,dashboard);
    assert.equal(replies[0].data.outcome,expected);
    assert.ok(!JSON.stringify(replies).includes('private'));
  }
});

test('frame rejects foreign, stale and unrelated results and cleans up on timeout',async t=>{
  let listener,removed=0,request;
  const child={postMessage:data=>request=data};
  globalThis.window={crypto,addEventListener:(_,fn)=>listener=fn,removeEventListener:()=>listener=null};
  globalThis.document={createElement:()=>({contentWindow:child,remove(){removed++;}}),body:{appendChild:f=>f.onload()}};
  t.after(()=>{delete globalThis.window;delete globalThis.document;});
  const signal=new AbortController().signal;
  const result=runCheck(target,signal);
  const data={...request,type:'br:result',outcome:'passed'};
  listener({origin:dashboard,source:child,data});
  listener({origin,source:{},data});
  listener({origin,source:child,data:{...data,id:'old'}});
  listener({origin,source:child,data:{...data,outcome:'failed'}});
  assert.equal(await result,'failed');
  assert.equal(await runCheck(target,signal,2),'inconclusive');
  assert.equal(listener,null);
  assert.equal(removed,2);
});
