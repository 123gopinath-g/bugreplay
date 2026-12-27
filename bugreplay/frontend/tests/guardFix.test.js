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
