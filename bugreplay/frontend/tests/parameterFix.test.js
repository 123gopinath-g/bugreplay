import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {propose,target} from '../src/utils/guardFix.js';
import {checkGuard} from '../src/utils/guardChecks.js';

const source={file:'notification-discount.js',fn:'discountExample',line:3};
const report={source,errorMessage:'ReferenceError: discountAmuont is not defined'};
const example=readFileSync(new URL('../../examples/notification-discount.js',import.meta.url),'utf8');
const fix=code=>propose(report,source.file,code);

test('one parameter reference changes and zero stays valid',()=>{
  const code=example.replaceAll('\n','\r\n');
  const patch=fix(code);
  assert.equal(patch.fixed,code.replace('discountAmuont','discountAmount'));
  assert.equal(patch.checks.kind,'parameter');
  assert.throws(()=>vm.runInNewContext(code+';discountExample(25)'),/not defined/);
  const total=vm.runInNewContext(patch.fixed+';discountExample');
  assert.equal(total(25),475);
  assert.equal(total(0),500);
  assert.equal(total(7.5),492.5);
  assert.throws(()=>fix(patch.fixed));
  for(const after of ['return 500 - 0;', 'return 600 - discountAmount;', 'return 500 + discountAmount;', 'return discountAmount;'])
    assert.throws(()=>checkGuard({...patch,after}));
});

test('single case typo works for inline HTML, direct returns and JS modules',()=>{
  const bug={source:{file:'cart.html',fn:'price',line:2},errorMessage:'ReferenceError: Coupon is not defined'};
  const html='<script>function price(coupon){\n return Coupon; }</script>';
  assert.equal(propose(bug,'cart.html',html).after,'return coupon;');
  const module=example.replace('function discountExample(discountAmount)','export function discountExample(price,discountAmount)').replace('500','price');
  assert.equal(fix(module).after,'return price - discountAmount;');
});

test('declines absent, ambiguous, shadowed, changed and side-effecting cases',()=>{
  const html=readFileSync(new URL('../public/accuracy.html',import.meta.url),'utf8');
  assert.throws(()=>propose({source:{file:'accuracy.html',fn:'calculateTotal',line:29},
    errorMessage:'ReferenceError: discountAmount is not defined'},'accuracy.html',html),/manually/);
  for(const params of ['','discountAmount,DiscountAmuont','discountAmuont,discountAmount',
    'discountAmount=10','discount','{discountAmount}','...discountAmount','discountAmount,discountAmount'])
    assert.throws(()=>fix(example.replace('(discountAmount)','('+params+')')));
  for(const expr of ['500 - discountAmuont()','500 - cart.discountAmuont','discountAmount - discountAmuont',
    'other - discountAmuont','price() - discountAmuont','500 - discountAmuont * 2','discountAmuont++'])
    assert.throws(()=>fix(example.replace('500 - discountAmuont',expr)));
  assert.throws(()=>fix(example+'const discountAmuont = 25;'));
  assert.throws(()=>fix(example+'export {discountAmuont} from "./external.js";'));
  assert.throws(()=>fix('\n'+example));
  assert.throws(()=>fix(example+example));
  assert.equal(target({...report,source:{...source,variable:'other'}}),null);
  assert.equal(target({...report,errorMessage:'ReferenceError: value() is not defined'}),null);
});
