const express=require('express');
const crypto=require('node:crypto');
const axios=require('axios');
const {rateLimit}=require('express-rate-limit');
const {User}=require('../db/models');
const {db}=require('../db');
const {requireAuth}=require('../middleware/auth');
const router=express.Router();
const env=process.env;
const planKey=id=>env['RZP_PLAN_'+id.toUpperCase()];
const mode=()=>env.RZP_ID?.startsWith('rzp_test_')?'test':env.RZP_ID?.startsWith('rzp_live_')?'live':null;
const field=()=>mode()==='test'?'testBilling':'billing';
const enabled=()=>!!mode() && db.getMode()==='mongo' && !!(env.RZP_ID && env.RZP_SECRET && env.RZP_WEBHOOK &&
 ['developer','startup','business'].every(id=>/^plan_[a-zA-Z0-9]+$/.test(planKey(id))));
function available(user){
 if(!enabled())return false;
 if(mode()==='live')return true;
 return !!env.RZP_TEST_EMAIL && user.email===env.RZP_TEST_EMAIL.trim().toLowerCase();
}
function charge(event,tier){
 const p=event.payload?.payment?.entity;
 if(event.event!=='subscription.charged' || p?.status!=='captured' || p.currency!=='INR' ||
    !/^pay_[a-zA-Z0-9]+$/.test(p.id) || !Number.isSafeInteger(p.amount) || p.amount<=0 ||
    !Number.isSafeInteger(p.created_at) || p.created_at<=0 || p.created_at>8640000000000)return null;
 return {id:p.id,tier,mode:mode(),amount:p.amount,at:p.created_at*1000};
}
function validSignature(raw,signature,secret){
 if(!Buffer.isBuffer(raw)||!secret||!/^([0-9a-f]{64})$/.test(signature||''))return false;
 return crypto.timingSafeEqual(crypto.createHmac('sha256',secret).update(raw).digest(),Buffer.from(signature,'hex'));
}
async function request(path,data){
 const response=await axios({method:data?'post':'get',url:'https://api.razorpay.com/v1/'+path,data,
   auth:{username:env.RZP_ID,password:env.RZP_SECRET},timeout:5500,maxRedirects:0});
 return response.data;
}
function entitlement(billing,sub){
 if(sub.id!==billing.id||sub.plan_id!==planKey(billing.tier))throw new Error('Plan mismatch');
 const paid=['active','completed'].includes(sub.status)&&sub.paid_count>0&&Number.isSafeInteger(sub.current_end);
 return {...billing,status:sub.status,until:paid?sub.current_end*1000:0};
}
async function sync(user,event={}){
 const key=field();
 const old=user[key];
 if(!old?.id)return;
 const current=await request('subscriptions/'+old.id);
 const next=entitlement(old,current);
 const updates={[key]:{...next,version:old.version+1}};
 if(key==='billing')updates.plan=next.until>Date.now()?old.tier:'free';
 const update={$set:updates};
 const record=charge(event,old.tier);
 if(record && !(user.charges||[]).some(c=>c.id===record.id && c.mode===record.mode)){
   update.$push={charges:{$each:[record],$sort:{at:-1},$slice:100}};
 }
 const changed=await User.updateOne({_id:user._id,[key+'.id']:old.id,[key+'.version']:old.version},update);
 if(!changed.matchedCount)throw new Error('Retry subscription update');
}
router.post('/webhook',express.raw({type:'application/json',limit:'128kb'}),async(req,res)=>{
 if(!enabled())return res.sendStatus(503);
 if(!validSignature(req.body,req.get('x-razorpay-signature'),env.RZP_WEBHOOK))return res.sendStatus(401);
 try{
  const event=JSON.parse(req.body.toString());
  const id=event.payload?.subscription?.entity?.id;
  if(typeof id==='string' && /^sub_[a-zA-Z0-9]+$/.test(id)){
   const user=await User.findOne({[field()+'.id']:id});
   if(user)await sync(user,event);
  }
  res.sendStatus(204);
 }catch{res.sendStatus(503);}
});
router.use(requireAuth,rateLimit({limit:10,windowMs:60000,keyGenerator:req=>req.user.id}),express.json({limit:'2kb'}),(req,res,next)=>available(req.user)?next():res.sendStatus(503));
router.post('/checkout',async(req,res)=>{
 const tier=req.body?.tier;
 if(!['developer','startup','business'].includes(tier))return res.sendStatus(400);
 const plan=require('../plans').plans.find(p=>p.id===tier);
 const uid=req.user.id;
 const key=field();
 const lock=crypto.randomUUID();
 try{
  const user=await User.findOneAndUpdate({_id:uid,$or:[{[key]:{$exists:false}},
    {[key+'.status']:{$in:['cancelled','expired','completed']},[key+'.until']:{$lte:Date.now()}},
    {[key+'.status']:'creating',[key+'.lockUntil']:{$lt:Date.now()}}]},
    {$set:{[key]:{lock,lockUntil:Date.now()+120000,status:'creating',tier}}},{new:true});
  if(!user)return res.status(409).json({error:'Refresh your existing subscription first.'});
  const remote=await request('plans/'+planKey(tier));
  if(remote.period!=='monthly'||remote.interval!==1||remote.item?.amount!==plan.price*100||remote.item.currency!=='INR')throw new Error();
  const sub=await request('subscriptions',{plan_id:planKey(tier),total_count:12,quantity:1,customer_notify:1,expire_by:Math.floor(Date.now()/1000)+1800});
  if(sub.plan_id!==planKey(tier)||!/^sub_[a-zA-Z0-9]+$/.test(sub.id)||!/^https:\/\/(rzp\.io|rzp\.io\.in|razorpay\.com)\//.test(sub.short_url))throw new Error();
  const saved=await User.updateOne({_id:uid,[key+'.lock']:lock},{$set:{[key]:{id:sub.id,url:sub.short_url,status:'created',tier,version:1,until:0}}});
  if(!saved.matchedCount)throw new Error();
  res.json({url:sub.short_url});
 }catch{
  await User.updateOne({_id:uid,[key+'.lock']:lock},{$unset:{[key]:1}}).catch(()=>{});
  res.status(502).json({error:'Could not start checkout. Check the plan settings.'});
 }
});
router.post('/sync',async(req,res)=>{
 try{await sync(await User.findById(req.user.id));res.json({ok:true});}catch{res.sendStatus(502);}
});
router.post('/cancel',async(req,res)=>{
 try{
  const user=await User.findById(req.user.id);
  const key=field(),billing=user[key];
  if(!billing?.id||billing.status!=='active'||billing.stopping)return res.sendStatus(409);
  const id=billing.id;
  await request('subscriptions/'+id+'/cancel',{cancel_at_cycle_end:1});
  await User.updateOne({_id:user._id,[key+'.id']:id},{$set:{[key+'.stopping']:true},$inc:{[key+'.version']:1}});
  res.json({ok:true});
 }catch{res.sendStatus(502);}
});
module.exports=Object.assign(router,{enabled,available,mode,validSignature,entitlement});
