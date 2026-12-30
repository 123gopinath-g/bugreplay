import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {propose} from '../src/utils/guardFix.js';
import {checkGuard} from '../src/utils/guardChecks.js';

const source={file:'notification-items.js',fn:'firstPrice',line:3,column:19,property:'price'};
const bug={source,errorMessage:"TypeError: Cannot read properties of undefined (reading 'price')"};
const sample=readFileSync(new URL('../../examples/notification-items.js',import.meta.url),'utf8');
const fix=text=>propose(bug,source.file,text);

test('array guard handles missing items and preserves values with one read',()=>{
  const text=sample.replaceAll('\n','\r\n');
  const plan=fix(text);
  assert.equal(plan.checks.total,10);
  assert.equal(plan.fixed,text.replace('items[0].price','items?.[0]?.price'));
  const first=vm.runInNewContext(plan.fixed+';firstPrice');
  for(const items of [null,undefined,[],Array(2),[null],[undefined]])assert.equal(first(items),undefined);
  for(const price of [0,false,'',null,125]){
    let reads=0;
    assert.equal(first([{get price(){reads++;return price;}}]),price);
    assert.equal(reads,1);
  }
  assert.throws(()=>fix(plan.fixed));
  for(const after of ['return items?.[1]?.price;','return items[0]?.price;','return items?.[0]?.cost;']){
    assert.throws(()=>checkGuard({...plan,after},'price'));
  }
});

test('supports a parameter index, a local literal and inline HTML',()=>{
  const dynamic=fix(sample.replace('(items)','(items,i)').replace('[0]','[i]'));
  assert.equal(vm.runInNewContext(dynamic.fixed+';firstPrice')([null,{price:7}],1),7);
  const local=sample.replace('(items) {','() { const items=[];');
  assert.match(fix(local).after,/items\?\.\[0\]\?\.price/);
  const file='shop.html';
  const html='<script>'+sample+'</script>';
  assert.equal(propose({...bug,source:{...source,file}},file,html).fixed,html.replace('items[0].price','items?.[0]?.price'));
});

test('refuses ambiguous reads, side effects and mismatched reports',()=>{
  for(const expr of ['items[next()].price','items[i++].price','items[i].price','items[-1].price',
    'items[4294967295].price','other[0].price','items[0].cost','items[0]?.price','items[0].data.price']){
    assert.throws(()=>fix(sample.replace('items[0].price',expr)),expr);
  }
  assert.throws(()=>fix(sample.replace('return','if(items) return')));
  for(const change of [{line:2},{fn:'second'},{variable:'other'},{property:'cost'},{file:'other.js'}]){
    assert.throws(()=>propose({...bug,source:{...source,...change}},source.file,sample));
  }
});
