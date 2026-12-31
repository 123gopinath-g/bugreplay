const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const axios=require('axios');
const {app}=require('../src/index');
const {db}=require('../src/db');
const {User}=require('../src/db/models');
const {usage,reserve}=require('../src/plans');
const {signToken}=require('../src/middleware/auth');

test('test subscriptions are scoped, validate prices and process signed charges once',async t=>{
 const env=process.env;
 Object.assign(env,{RZP_ID:'rzp_test_local',RZP_SECRET:'placeholder',RZP_WEBHOOK:'test-webhook',
   RZP_PLAN_DEVELOPER:'plan_D',RZP_PLAN_STARTUP:'plan_S',RZP_PLAN_BUSINESS:'plan_B',RZP_TEST_EMAIL:'first@example.test'});
 const user={id:'first',_id:'first',email:env.RZP_TEST_EMAIL,plan:'free',charges:[]};
 const other={id:'second',email:'second@example.test',plan:'free'};
 t.mock.method(db,'getMode',()=> 'mongo');
 t.mock.method(db.users,'findById',async id=>id===user.id?user:other);
 t.mock.method(User,'findById',async()=>user);
 t.mock.method(User,'findOne',async q=>q['testBilling.id']===user.testBilling?.id?user:null);
 t.mock.method(User,'findOneAndUpdate',async(q,patch)=>{
   assert.equal(q._id,user.id);
   if(user.testBilling)return null;
   Object.assign(user,patch.$set);
   return user;
 });
 t.mock.method(User,'updateOne',async(q,patch)=>{
   assert.equal(q._id,user.id);
   for(const [key,value] of Object.entries(q))if(key!=='_id')assert.equal(user.testBilling[key.split('.')[1]],value);
   if(patch.$unset)delete user.testBilling;
   if(patch.$set?.testBilling)user.testBilling=patch.$set.testBilling;
   if(patch.$set?.['testBilling.stopping']){user.testBilling.stopping=true;user.testBilling.version++;}
   if(patch.$push)user.charges.unshift(...patch.$push.charges.$each);
   assert.equal(patch.$set?.plan,undefined);
   return {matchedCount:1};
 });
 let price=100,creates=0;
 const now=Math.floor(Date.now()/1000);
 const sub={id:'sub_One',plan_id:'plan_D',status:'created',short_url:'https://rzp.io/i/example',paid_count:0,current_end:now+86400};
 const previous=axios.defaults.adapter;
 t.after(()=>{axios.defaults.adapter=previous;});
 axios.defaults.adapter=async config=>{
   const path=new URL(config.url).pathname;
   assert.equal(config.auth.username,'rzp_test_local');
   if(path==='/v1/plans/plan_D')return {data:{period:'monthly',interval:1,item:{amount:price,currency:'INR'}}};
   if(path==='/v1/subscriptions'){
     creates++;
     assert.equal(JSON.parse(config.data).total_count,12);
   }else if(path.endsWith('/cancel'))assert.deepEqual(JSON.parse(config.data),{cancel_at_cycle_end:1});
   else assert.equal(path,'/v1/subscriptions/sub_One');
   return {data:sub};
 };
 const server=app.listen(0,'127.0.0.1');
 await require('events').once(server,'listening');
 t.after(()=>server.close());
 async function post(path,data,expected,who=user,sign=true){
   const body=JSON.stringify(data);
   const signature=crypto.createHmac('sha256',env.RZP_WEBHOOK).update(body).digest('hex');
   const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/billing/'+path,
    {method:'POST',body,headers:{'Content-Type':'application/json',Authorization:'Bearer '+signToken(who),
      'x-razorpay-signature':sign?signature:'bad'}});
   assert.equal(response.status,expected,path);
   if(expected===200)return response.json();
 }
 const tier={tier:'developer'};
 assert.equal(usage(other).checkout,false);
 await post('checkout',tier,503,other);
 await post('checkout',tier,502);
 assert.equal(creates,0);
 price=29900;
 assert.equal((await post('checkout',tier,200)).url,sub.short_url);
 await post('checkout',tier,409);
 assert.equal(creates,1);
 await post('sync',{},200);
 assert.equal(usage(user).plan.id,'free');
 const event={event:'subscription.charged',payload:{subscription:{entity:{id:sub.id}},
   payment:{entity:{id:'pay_One',amount:price,currency:'INR',status:'captured',created_at:now,email:'private@example.test'}}}};
 sub.status='active';sub.paid_count=1;
 await post('webhook',event,401,user,false);
 assert.equal(usage(user).plan.id,'free');
 await post('webhook',event,204);
 await post('webhook',event,204);
 assert.equal(usage(user).remaining,2000);
 assert.deepEqual(usage(user).charges,[{id:'pay_One',tier:'developer',amount:price,at:now*1000}]);
 assert.equal(usage(other).charges.length,0);
 await post('cancel',{},200);
 assert.equal(usage(user).billing.stopping,true);
 assert.equal(usage(user).plan.id,'developer');
 await post('cancel',{},409);
 assert.equal(usage(user,new Date((now+90000)*1000)).plan.id,'free');
 env.RZP_ID='rzp_live_placeholder';
 assert.equal(usage(user).plan.id,'free');
 assert.equal(usage(user).billing,null);
 assert.deepEqual(usage(user).charges,[]);
});

test('monthly limits reject excess reports and reset on the UTC boundary',async t=>{
 const user={plan:'developer',monthly:{'2026-12':2000}};
 assert.equal(usage(user,new Date('2026-12-31T23:59:59Z')).remaining,0);
 assert.equal(usage(user,new Date('2027-01-01T00:00:00Z')).remaining,2000);
 t.mock.method(db.users,'findById',async()=>user);
 t.mock.method(db.users,'adjust',async(id,month,delta,limit)=>{
   assert.equal(limit,2000);assert.equal(delta,1);return false;
 });
 let status;
 assert.equal(await reserve('first',{status(code){status=code;return this;},json(){}}),null);
 assert.equal(status,429);
});
