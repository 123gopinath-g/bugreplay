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
const enabled=()=>db.getMode()==='mongo' && !!(env.RZP_ID && env.RZP_SECRET && env.RZP_WEBHOOK &&
 ['developer','startup','business'].every(id=>/^plan_[a-zA-Z0-9]+$/.test(planKey(id))));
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
async function sync(user){
 const old=user.billing;
 if(!old?.id)return;
 const current=await request('subscriptions/'+old.id);
 const next=entitlement(old,current);
 const changed=await User.updateOne({_id:user._id,'billing.id':old.id,'billing.version':old.version},
   {$set:{billing:{...next,version:old.version+1},plan:next.until>Date.now()?old.tier:'free'}});
 if(!changed.matchedCount)throw new Error('Retry subscription update');
}
router.post('/webhook',express.raw({type:'application/json',limit:'128kb'}),async(req,res)=>{
 if(!enabled())return res.sendStatus(503);
 if(!validSignature(req.body,req.get('x-razorpay-signature'),env.RZP_WEBHOOK))return res.sendStatus(401);
 try{
  const id=JSON.parse(req.body.toString()).payload?.subscription?.entity?.id;
  if(typeof id==='string'){
   const user=await User.findOne({'billing.id':id});
   if(user)await sync(user);
  }
  res.sendStatus(204);
 }catch{res.sendStatus(503);}
});
router.use(requireAuth,rateLimit({limit:10,windowMs:60000}),express.json({limit:'2kb'}),(req,res,next)=>enabled()?next():res.sendStatus(503));
router.post('/checkout',async(req,res)=>{
 const tier=req.body?.tier;
 if(!['developer','startup','business'].includes(tier))return res.sendStatus(400);
 const plan=require('../plans').plans.find(p=>p.id===tier);
 const uid=req.user.id;
 const lock=crypto.randomUUID();
 try{
  const user=await User.findOneAndUpdate({_id:uid,$or:[{billing:{$exists:false}},
    {'billing.status':{$in:['cancelled','expired','completed']},'billing.until':{$lte:Date.now()}}]},
    {$set:{billing:{lock,status:'creating',tier}}},{new:true});
  if(!user)return res.status(409).json({error:'Refresh your existing subscription first.'});
  const remote=await request('plans/'+planKey(tier));
  if(remote.period!=='monthly'||remote.interval!==1||remote.item?.amount!==plan.price*100||remote.item.currency!=='INR')throw new Error();
  const sub=await request('subscriptions',{plan_id:planKey(tier),total_count:12,quantity:1,customer_notify:1,expire_by:Math.floor(Date.now()/1000)+1800});
  if(!/^sub_[a-zA-Z0-9]+$/.test(sub.id)||!/^https:\/\/(rzp\.io|rzp\.io\.in|razorpay\.com)\//.test(sub.short_url))throw new Error();
  const saved=await User.updateOne({_id:uid,'billing.lock':lock},{$set:{billing:{id:sub.id,url:sub.short_url,status:'created',tier,version:1,until:0}}});
  if(!saved.matchedCount)throw new Error();
  res.json({url:sub.short_url});
 }catch{
  await User.updateOne({_id:uid,'billing.lock':lock},{$unset:{billing:1}}).catch(()=>{});
  res.status(502).json({error:'Could not start checkout. Check the plan settings.'});
 }
});
router.post('/sync',async(req,res)=>{
 try{await sync(await User.findById(req.user.id));res.json({ok:true});}catch{res.sendStatus(502);}
});
router.post('/cancel',async(req,res)=>{
 try{
  const user=await User.findById(req.user.id);
  if(!user.billing?.id||user.billing.status!=='active')return res.sendStatus(409);
  const id=user.billing.id;
  await request('subscriptions/'+id+'/cancel',{cancel_at_cycle_end:1});
  await User.updateOne({_id:user._id,'billing.id':id},{$set:{'billing.stopping':true},$inc:{'billing.version':1}});
  res.json({ok:true});
 }catch{res.sendStatus(502);}
});
module.exports=Object.assign(router,{enabled,validSignature,entitlement});
