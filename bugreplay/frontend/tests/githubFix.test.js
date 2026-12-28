import test from 'node:test';
import assert from 'node:assert/strict';
import {previewGitHub,publishGitHub} from '../src/utils/githubFix.js';
import {example} from '../src/utils/guardFix.js';

const token='github_pat_'+'test'.repeat(12);
const bug={errorMessage:"TypeError: Cannot read properties of null (reading 'price')",
  source:{file:'checkout.js',line:2,fn:'checkout',variable:'product',property:'price'},
  aiDiagnosis:{codeSnippet:'UNTRUSTED'},description:'PRIVATE'};
const repo='sample/shop';
const base='a'.repeat(40),tree='b'.repeat(40),blob='c'.repeat(40),next='d'.repeat(40),commit='e'.repeat(40);
const options={repo,bug,token};
const code=example+'// ₹\n';
function mock(t,source=code){
  const state={head:base,log:[],files:[{path:'src/checkout.js',mode:'100644',type:'blob',size:Buffer.byteLength(source),sha:blob}]};
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    const path=url.slice(('https://api.github.com/repos/'+repo).length);
    state.log.push({url,path,method:init.method,body:init.body&&JSON.parse(init.body),redirect:init.redirect});
    const routes={
      '':{full_name:repo,default_branch:'trunk'},
      '/git/ref/heads/trunk':{object:{sha:state.head}},
      ['/git/commits/'+base]:{tree:{sha:tree}},
      ['/git/trees/'+tree+'?recursive=1']:{tree:state.files},
      ['/git/blobs/'+blob]:{encoding:'base64',content:Buffer.from(source).toString('base64'),sha:blob},
      '/git/trees':{sha:next},'/git/commits':{sha:commit},
      '/git/refs':{ref:state.log.at(-1).body?.ref,object:{sha:commit}},
      '/pulls':{number:5}
    };
    return Response.json(routes[path]||{},{status:path===state.fail?403:200});
  });
  return state;
}

test('preview reads a pinned source, approval creates a single-file PR without merging',async t=>{
  const state=mock(t);
  const plan=await previewGitHub(options);
  assert.ok(state.log.every(item=>item.method==='GET'));
  assert.ok(!JSON.stringify(plan).includes(token));
  const result=await publishGitHub(plan,token);
  assert.equal(result.url,'https://github.com/sample/shop/pull/5');
  const writes=state.log.filter(item=>item.method!=='GET');
  assert.deepEqual(writes.map(i=>i.path),['/git/trees','/git/commits','/git/refs','/pulls']);
  assert.deepEqual(writes[0].body,{base_tree:tree,tree:[{path:'src/checkout.js',type:'blob',mode:'100644',content:plan.fixed}]});
  assert.match(plan.fixed,/if \(product == null\)/);
  assert.ok(plan.fixed.endsWith('// ₹\n'));
  assert.deepEqual(writes[1].body.parents,[base]);
  assert.equal(writes[2].body.ref,'refs/heads/'+plan.branch);
  assert.equal(writes[3].body.base,'trunk');
  assert.equal(writes[3].body.head,plan.branch);
  assert.ok(state.log.every(i=>i.url.startsWith('https://api.github.com/repos/sample/shop')&&i.redirect==='error'));
  assert.doesNotMatch(JSON.stringify(state.log),/UNTRUSTED|PRIVATE|github_pat_/);
});
test('stale previews stop before writing',async t=>{
  const state=mock(t);
  const plan=await previewGitHub(options);
  state.head=commit;
  await assert.rejects(publishGitHub(plan,token),/changed/);
  assert.ok(state.log.every(item=>item.method==='GET'));
});
test('rejects unsafe paths and ambiguous sources, allows exact disambiguation',async t=>{
  const state=mock(t);
  for(const patch of [{repo:'example.org/a/b'},{path:'../checkout.js'},{path:'.github/workflows/checkout.js'},{token:'invalid'}])
    await assert.rejects(previewGitHub({...options,...patch}));
  assert.equal(state.log.length,0);
  state.files.push({...state.files[0],path:'other/checkout.js'});
  await assert.rejects(previewGitHub(options),/Several/);
  const plan=await previewGitHub({...options,path:'src/checkout.js'});
  assert.equal(plan.path,'src/checkout.js');
  state.files[0].mode='120000';
  await assert.rejects(previewGitHub({...options,path:'src/checkout.js'}),/No matching/);
});
test('failed PR creation keeps a path to the existing branch',async t=>{
  const state=mock(t);
  state.fail='/pulls';
  const plan=await previewGitHub(options);
  const result=await publishGitHub(plan,token);
  assert.equal(result.manual,true);
  assert.equal(result.url,'https://github.com/sample/shop/compare/trunk...'+plan.branch+'?expand=1');
});

test('JSON approval opens one PR with JSON-specific review instructions',async t=>{
  const state=mock(t,'function catalog(text) {\n  return JSON.parse(text);\n}\n');
  const report={errorMessage:'SyntaxError: JSON parsing failed',source:{file:'checkout.js',fn:'catalog',line:2}};
  const plan=await previewGitHub({...options,bug:report});
  assert.ok(state.log.every(item=>item.method==='GET'));
  await publishGitHub(plan,token);
  const pulls=state.log.filter(i=>i.path==='/pulls');
  assert.equal(pulls.length,1);
  assert.match(pulls[0].body.title,/JSON/);
  assert.match(pulls[0].body.body,/valid JSON/);
  assert.match(plan.fixed,/catch \(error\)/);
});

test('an edited copy of a checked preview cannot be published',async t=>{
  const state=mock(t);
  const plan=await previewGitHub(options);
  assert.equal(plan.checks.total,6);
  assert.ok(Object.isFrozen(plan.checks));
  await assert.rejects(publishGitHub({...plan,fixed:'different code'},token),/Preview/);
  assert.ok(state.log.every(entry=>entry.method==='GET'));
});
