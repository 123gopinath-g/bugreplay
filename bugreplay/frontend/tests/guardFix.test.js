import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {demo,example,propose} from '../src/utils/guardFix.js';

const source={file:'accuracy.html',line:26,fn:'checkout',variable:'product',property:'price'};
const bug={source,errorMessage:"TypeError: Cannot read properties of null (reading 'price')"};
const html=readFileSync(new URL('../public/accuracy.html',import.meta.url),'utf8');

test('the practice copy stops on missing data and preserves valid prices',()=>{
  let count=0;
  const checkout=vm.runInNewContext(demo().fixed+';checkout',{window:{alert(){count++;}}});
  assert.equal(checkout(null),undefined);
  assert.equal(checkout(undefined),undefined);
  assert.equal(checkout({price:0}),0);
  assert.equal(checkout({price:150}),150);
  assert.equal(count,2);
});

test('matches the inline checkout in the accuracy lab and preserves line endings',()=>{
  const text=html.replace(/\r?\n/g,'\r\n');
  const {fixed,before}=propose(bug,'accuracy.html',text);
  assert.equal(before,'return product.price;');
  assert.ok(fixed.includes('if (product == null) {\r\n'));
  assert.equal(fixed.slice(fixed.indexOf(before)),text.slice(text.indexOf(before)));
  assert.throws(()=>propose(bug,'accuracy.html',fixed));
});

test('rejects mismatched locations, unsupported syntax and untrusted report code',()=>{
  for(const patch of [{file:'bad.js'},{line:25},{fn:'other'},{variable:'token'},{property:'other'}])
    assert.throws(()=>propose({...bug,source:{...source,...patch}},'accuracy.html',html));
  const js={...bug,source:{...source,file:'checkout.js',line:2},aiDiagnosis:{codeSnippet:'untrusted'}};
  assert.ok(!propose(js,'checkout.js',example).fixed.includes('untrusted'));
  for(const v of ['product.price()','product["price"]','product.price + 1','product?.price'])
    assert.throws(()=>propose(js,'checkout.js',example.replace('product.price',v)));
  assert.throws(()=>propose(js,'checkout.js',example.replace('(product)','()')));
});

const jsonReport={errorMessage:'SyntaxError: JSON parsing failed',
  source:{file:'catalog.js',fn:'catalog',line:2}};
const catalog='function catalog(text) {\n  return JSON.parse(text);\n}\n';

test('JSON guard preserves valid values, stops on malformed input and propagates unrelated exceptions',()=>{
  const plan=propose(jsonReport,'catalog.js',catalog);
  const messages=[];
  const run=vm.runInNewContext(plan.fixed+';catalog',{window:{alert:m=>messages.push(m)}});
  for(const text of ['0','false','null','""','[]','{"ok":true}'])
    assert.equal(JSON.stringify(run(text)),text);
  assert.equal(messages.length,0);
  for(const text of ['','{"private":','[1,]','<html>'])assert.equal(run(text),undefined);
  assert.deepEqual(messages,Array(4).fill('Invalid data. Please try again.'));
  assert.throws(()=>run({toString(){throw Error('other');}}),/other/);
  assert.throws(()=>propose(jsonReport,'catalog.js',plan.fixed));
});

test('matches the SDK report for the inline async lab and preserves CRLF and surrounding HTML',()=>{
  const input=html.replace(/\r?\n/g,'\r\n');
  const report={...jsonReport,source:{file:'accuracy.html',fn:'loadCatalog',line:34}};
  const plan=propose(report,'accuracy.html',input);
  assert.equal(plan.before,'return JSON.parse(text);');
  assert.equal(plan.fixed,input.replace(plan.before,plan.after.replaceAll('\n','\r\n  ')));
});

test('rejects unrelated syntax failures, unbound inputs, shadowed globals and complex calls',()=>{
  const fix=code=>propose(jsonReport,'catalog.js',code);
  assert.throws(()=>propose({...jsonReport,errorMessage:'SyntaxError'},'catalog.js',catalog));
  for(const expression of ['JSON.parse(other)','JSON.parse(text, reviver)','JSON.parse(read())',
    'JSON?.parse(text)','JSON.parse?.(text)','custom.parse(text)','JSON["parse"](text)','JSON.parse(text).price'])
    assert.throws(()=>fix(catalog.replace('JSON.parse(text)',expression)));
  for(const name of ['window','JSON','SyntaxError']){
    assert.throws(()=>fix(catalog.replace('catalog(text)','catalog(text,'+name+')')));
    assert.throws(()=>fix('const '+name+' = {}; '+catalog));
  }
});

test('sample checks agree with actual fixture behavior and reject incorrect edits',async()=>{
  const {checkGuard}=await import('../src/utils/guardChecks.js');
  const price=demo();
  const json=propose(jsonReport,'catalog.js',catalog);
  assert.equal(price.checks.total,6);
  assert.equal(json.checks.total,9);
  for(const [patch,from,to] of [
    [price,'== null','=== null'],[price,'return;','return 0;'],
    [price,'window.alert','window.log'],[price,'product.price','product.other'],
    [json,'JSON.parse(text)','JSON.parse(other)'],[json,'SyntaxError','Error'],
    [json,'return;','return false;'],[json,'throw error;','return;']
  ]){
    assert.ok(patch.after.includes(from));
    assert.throws(()=>checkGuard({...patch,after:patch.after.replace(from,to)},'price'),/Guard checks failed/);
  }
});

test('no source-defined side effects run during checks',()=>{
  const input='function catalog(text) {\n  const ignored = globalThis.untrusted();\n  return JSON.parse(text);\n}';
  const report={...jsonReport,source:{...jsonReport.source,line:3}};
  assert.equal(propose(report,'catalog.js',input).checks.total,9);
  const checkout={...bug,source:{...source,file:'checkout.js',line:2}};
  assert.throws(()=>propose(checkout,'checkout.js',example.replace('(product)','(product, window)')));
});
