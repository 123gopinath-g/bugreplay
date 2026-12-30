import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {propose,target} from '../src/utils/guardFix.js';
import {checkGuard} from '../src/utils/guardChecks.js';

const source={file:'notification-coupon.js',fn:'couponExample',line:4,bindingHint:'number'};
const bug={source,errorMessage:'TypeError: coupon is not a function'};
const sample=readFileSync(new URL('../../examples/notification-coupon.js',import.meta.url),'utf8');
const fix=text=>propose(bug,source.file,text);

test('numeric edit preserves zero, negatives, decimals and CRLF in the test fixture',()=>{
  for (const n of [20,0,-7,0.25]) {
    const text=sample.replace('20',String(n)).replaceAll('\n','\r\n');
    const plan=fix(text);
    assert.equal(plan.fixed,text.replace('return coupon();','return coupon;'));
    assert.equal(plan.checks.kind,'number');
    assert.throws(()=>vm.runInNewContext(text+';couponExample()'),/not a function/);
    assert.equal(vm.runInNewContext(plan.fixed+';couponExample()'),n);
    assert.throws(()=>fix(plan.fixed));
    assert.throws(()=>checkGuard({...plan,after:'return other;'}));
    assert.throws(()=>checkGuard({...plan,after:'return coupon();'}));
  }
});

test('original accuracy example changes only the numeric call in a copy',()=>{
  const html=readFileSync(new URL('../public/accuracy.html',import.meta.url),'utf8');
  const report={...bug,source:{...source,file:'accuracy.html',line:41,fn:'applyCoupon'}};
  const plan=propose(report,'accuracy.html',html);
  assert.equal(plan.fixed,html.replace('return coupon();','return coupon;'));
});

test('refuse ambiguous bindings, mismatched evidence and calls with arguments',()=>{
  for (const patch of [{bindingHint:undefined},{bindingHint:'null'},{variable:'other'}])
    assert.equal(target({...bug,source:{...source,...patch}}),null);
  for (const declaration of ['let coupon = 20','const coupon = null','const coupon = "20"',
    'const coupon = () => 20','const coupon = read()','const coupon = 1e999','const other = 20',
    'const coupon = 20, other = 5','const coupon = 20; log()'])
    assert.throws(()=>fix(sample.replace('const coupon = 20',declaration)));
  for (const value of ['coupon(log())','coupon?.()','other()','cart.coupon()','coupon(/*keep*/)','coupon() + 1'])
    assert.throws(()=>fix(sample.replace('return coupon()', 'return '+value)));
  assert.throws(()=>fix('\n'+sample));
  assert.throws(()=>fix(sample+sample));
});
