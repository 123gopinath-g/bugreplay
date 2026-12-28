const test=require('node:test');
const assert=require('node:assert/strict');
const {groupBugsIntoClusters}=require('../src/utils/clustering');
const now=Date.now();
const report={projectId:'p',fingerprint:'abc',status:'unresolved',severity:'medium',createdAt:new Date(now-5000),sessionDigest:'session-secret'};
const rules=new Map([['p',{abc:{currency:'INR',unitMinor:100000,rateBps:5000,alerts:false,step:'Checkout'}}]]);
test('priority uses only recent open reports and deduplicates tracked sessions',()=>{
  const items=[report,report,report,report,{...report,sessionDigest:null},
    {...report,createdAt:new Date(now-86400000),sessionDigest:'old'},
    {...report,sessionDigest:'closed',status:'verified',severity:'high',createdAt:new Date(now)}];
  const [c]=groupBugsIntoClusters(items,rules,now);
  assert.equal(c.severity,'medium');
  assert.equal(c.openReports24h,5);
  assert.equal(c.openSessions24h,1);
  assert.equal(c.openRisk24h,50000);
  assert.equal(c.impact.amount,100000);
  assert.ok(!JSON.stringify(c).includes('session-secret'));
  const [expired]=groupBugsIntoClusters(items,rules,now+86400000);
  assert.equal(expired.openRisk24h,null);
  assert.equal(expired.openReports24h,0);
});
test('inspect targets most recent highest-severity open report regardless of input order',()=>{
  const items=[{...report,id:'now',severity:'high',status:'in_progress'},
    {...report,id:'old',severity:'high',createdAt:new Date(now-8000)},
    {...report,id:'newer',createdAt:new Date(now-3000)},
    {...report,id:'closed',status:'resolved',createdAt:new Date(now)}];
  for(const order of [items,items.slice().reverse()]){
    const [c]=groupBugsIntoClusters(order,rules,now);
    assert.equal(c.lead.id,'now');
    assert.equal(c.sampleBugId,'closed');
    assert.equal(c.severity,'high');
  }
  const [closed]=groupBugsIntoClusters([items[3]],rules,now);
  assert.equal(closed.lead,null);
  assert.equal(closed.openRisk24h,null);
});
