const test=require('node:test');
const assert=require('node:assert/strict');
const {estimate,validRule,alertImpact}=require('../src/utils/impact');
const {groupBugsIntoClusters}=require('../src/utils/clustering');
const rule={currency:'INR',unitMinor:100000,rateBps:5000,alerts:false};
const now=Date.now(),fp='cls_123456789a';
const bug={fingerprint:fp,projectId:'p',page:'/checkout',createdAt:new Date(now-1000),sessionDigest:'a'};
const rules=new Map([['p',{[fp]:rule}]]);
test('impact is rounded once to minor units, including a zero conversion rate',()=>{
  assert.equal(estimate(rule,47),2350000);
  assert.equal(estimate({...rule,unitMinor:1},3),2);
  assert.equal(estimate({...rule,rateBps:0},1),0);
  assert.equal(estimate(rule,0),null);
  assert.equal(estimate(null,1),null);
  for(const patch of [{unitMinor:0},{rateBps:-1},{rateBps:10001},{unitMinor:0.5},{alerts:'yes'},{currency:'invalid'},{step:'private input'}])
    assert.ok(!validRule({...rule,...patch}));
});
test('four occurrences in one session contribute once, excluding old and unknown sessions',()=>{
  const rows=[bug,bug,bug,bug,{...bug,sessionDigest:undefined},{...bug,sessionDigest:'b',createdAt:new Date(now-86400000)}];
  const [c]=groupBugsIntoClusters(rows,rules,now);
  assert.equal(c.unknown24h,1);
  assert.deepEqual(c.impact,{rule,sessions:1,amount:50000});
  assert.equal(groupBugsIntoClusters(rows,rules,now+86400000)[0].impact.amount,null);
  assert.equal(groupBugsIntoClusters([{...bug,projectId:'other'}],rules,now)[0].impact.amount,null);
});
test('alert amounts are opt-in, scoped to one group and use known sessions only',async()=>{
  const db={bugs:{impactRows:async()=>[bug,bug,{...bug,fingerprint:'other',sessionDigest:'b'}]}};
  const project={id:'p',impactRules:{[fp]:rule}};
  assert.equal(await alertImpact(db,project,bug),undefined);
  project.impactRules[fp]={...rule,alerts:true};
  assert.equal(await alertImpact(db,project,{...bug,sessionDigest:null}),undefined);
  assert.match(await alertImpact(db,project,bug),/1 page session · ₹500 estimated at risk/);
});
