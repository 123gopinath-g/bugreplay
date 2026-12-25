const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {validSignature,entitlement}=require('../src/routes/billing');
const {usage}=require('../src/plans');
test('Webhook verification binds signature to original body',()=>{
 const secret='test-value',raw=Buffer.from('{"event":"subscription.charged"}');
 const sig=crypto.createHmac('sha256',secret).update(raw).digest('hex');
 assert.equal(validSignature(raw,sig,secret),true);
 assert.equal(validSignature(Buffer.from('{}'),sig,secret),false);
 assert.equal(validSignature(raw,'',secret),false);
});
test('Entitlements require a paid active matching subscription and expire',()=>{
 process.env.RZP_PLAN_DEVELOPER='plan_test';
 const b={tier:'developer',id:'sub_test'};
 const sub={id:b.id,plan_id:'plan_test',paid_count:1,status:'active',current_end:2000000000};
 const eligible=entitlement(b,sub);
 assert.equal(usage({billing:eligible},new Date(1900000000000)).plan.id,'developer');
 assert.equal(usage({billing:eligible},new Date(2100000000000)).plan.id,'free');
 assert.equal(entitlement(b,{...sub,paid_count:0}).until,0);
 assert.equal(entitlement(b,{...sub,status:'halted'}).until,0);
 assert.throws(()=>entitlement(b,{...sub,plan_id:'plan_other'}));
});
test('Malformed local database remains intact',()=>{
 const fs=require('node:fs');
 const folder=fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'br5-'));
 try{
  const file=folder+'/data.json';
  fs.writeFileSync(file,'{bad');
  assert.throws(()=>new (require('../src/db/localStore').LocalStore)(file));
  assert.equal(fs.readFileSync(file,'utf8'),'{bad');
 }finally{fs.rmSync(folder,{recursive:true});}
});
