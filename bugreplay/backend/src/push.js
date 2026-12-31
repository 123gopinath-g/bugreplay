const express = require('express');
const mongoose = require('mongoose');
const webpush = require('web-push');
const {rateLimit} = require('express-rate-limit');
const {db} = require('./db');
const {requireAuth} = require('./middleware/auth');

const Device = mongoose.model('AlertDevice', new mongoose.Schema({
  _id:String, owner:{type:String,index:true}, subscription:Object
}));
const Keys = mongoose.model('AlertKey',new mongoose.Schema({_id:String, pair:Object}));
const mongo = () => db.getMode()==='mongo';
const devices = new Map();
let pair;
async function keys(){
  if(pair) return pair;
  const fresh=webpush.generateVAPIDKeys();
  if(!mongo()) return pair=fresh;
  // Atomic first use keeps subscriptions valid across Render restarts.
  const doc=await Keys.findOneAndUpdate({_id:'v1'},{$setOnInsert:{pair:fresh}},
    {upsert:true,new:true}).lean();
  return pair=doc.pair;
}

function validEndpoint(endpoint){
  if(typeof endpoint!=='string'||endpoint.length>2048) return false;
  try{
    const u=new URL(endpoint);
    return u.protocol==='https:' && !u.username && !u.password && !u.port && !u.hash &&
      u.pathname.length>1 && (['fcm.googleapis.com','updates.push.services.mozilla.com',
        'web.push.apple.com','notify.windows.com'].includes(u.hostname) || u.hostname.endsWith('.notify.windows.com'));
  }catch{return false;}
}
function parseSubscription(input){
  const {endpoint,keys}=input||{};
  const valid=(s,n)=>typeof s==='string' && /^[a-zA-Z0-9_-]+$/.test(s) && s.length===n;
  if(!validEndpoint(endpoint)||!valid(keys?.auth,22)||!valid(keys?.p256dh,87)) return null;
  return {endpoint,keys:{auth:keys.auth,p256dh:keys.p256dh}};
}
async function list(owner){
  return mongo()?Device.find({owner}).limit(10).lean():[...devices.values()].filter(d=>d.owner===owner);
}
async function remove(owner,endpoint){
  if(mongo()) await Device.deleteOne({_id:endpoint,owner});
  else if(devices.get(endpoint)?.owner===owner) devices.delete(endpoint);
}
async function deliver(device,data){
  const {subscription,owner}=device;
  if(!validEndpoint(subscription.endpoint)) return false;
  try{
    const subject=process.env.VAPID_SUBJECT || process.env.RENDER_EXTERNAL_URL || 'https://bugreplay-4c37.onrender.com';
    await webpush.sendNotification(subscription,JSON.stringify(data),{
      TTL:300,timeout:8000,vapidDetails:{subject,...await keys()}
    });
    return true;
  }catch(err){
    if([404,410].includes(err.statusCode)) await remove(owner,subscription.endpoint);
    return false;
  }
}

const router=express.Router();
router.use(requireAuth,rateLimit({limit:60,windowMs:60000,keyGenerator:req=>req.user.id}));
const run=handler=>(req,res)=>handler(req,res).catch(()=>res.status(503).json({error:'Alerts temporarily unavailable.'}));
router.get('/key',run(async(req,res)=>res.json({publicKey:(await keys()).publicKey})));
router.post('/status',run(async(req,res)=>{
  const enabled=(await list(req.user.id)).some(d=>d._id===req.body?.endpoint);
  res.json({enabled});
}));
router.post('/subscribe',run(async(req,res)=>{
  const subscription=parseSubscription(req.body);
  if(!subscription) return res.status(400).json({error:'Unsupported browser push subscription. Try Chrome.'});
  const owner=req.user.id, _id=subscription.endpoint;
  const current=await list(owner);
  if(current.length>=10 && !current.some(d=>d._id===_id)) return res.sendStatus(409);
  if(mongo()) await Device.updateOne({_id,owner},{$set:{subscription}},{upsert:true});
  else {
    if(devices.has(_id)&&devices.get(_id).owner!==owner) return res.sendStatus(409);
    devices.set(_id,{_id,owner,subscription});
  }
  res.sendStatus(204);
}));
router.post('/unsubscribe',run(async(req,res)=>{
  if(typeof req.body?.endpoint!=='string') return res.sendStatus(400);
  await remove(req.user.id,req.body.endpoint);
  res.sendStatus(204);
}));
router.post('/test',rateLimit({limit:5,windowMs:60000,keyGenerator:req=>req.user.id}),run(async(req,res)=>{
  const d=(await list(req.user.id)).find(d=>d._id===req.body?.endpoint);
  if(!d) return res.sendStatus(404);
  res.sendStatus(await deliver(d,{test:true})?204:502);
}));

const notifications=require('./notifications');
router.use(notifications.router);

const recent=new Map();
const rank={low:1,medium:2,high:3};
async function sendAlert(owner,bug,project,returned=false){
  void notifications.report(owner,bug,returned);
  const key=JSON.stringify([owner,bug.projectId,bug.fingerprint||bug.id]);
  const now=Date.now();
  const prior=recent.get(key);
  const level=rank[bug.severity]||rank.medium;
  // A newly closed group can return inside the previous alert window.
  const regression=Boolean(returned && bug.regressionOf && prior?.episode!==bug.regressionOf);
  if(!regression && prior?.until>now && prior.level>=level)return;
  if(!prior && recent.size>=4096) recent.delete(recent.keys().next().value);
  const entry={level,until:now+300000,episode:bug.regressionOf};
  recent.set(key,entry);
  // A failed older delivery must not clear a newer escalation.
  function retry(){
    if(recent.get(key)!==entry)return;
    if(prior?.until>Date.now())recent.set(key,prior);
    else recent.delete(key);
  }
  try{
    const targets=await list(owner);
    const data={id:String(bug.id),severity:bug.severity};
    if(regression)data.regression=true;
    if(targets.length && project?.ownerId===owner && project.id===bug.projectId){
      const impact=await require('./utils/impact').alertImpact(db,project,bug).catch(()=>null);
      if(impact)data.impact=impact;
    }
    const results=await Promise.all(targets.map(async d=>{
      const action=await require('./autofix').offer(owner,bug,d._id).catch(()=>({}));
      return deliver(d,{...data,...action});
    }));
    if(!results.some(Boolean)) retry();
  }catch{retry();}
}
async function subscribed(owner,digest){
  const {hash}=require('./autofix/github');
  return (await list(owner)).some(d=>hash(d._id)===digest);
}
async function teamAlert(kind,bug,actor){
  try{
    const project=await db.projects.findById(bug.projectId);
    if(!project)return;
    const recipients=new Set([bug.assignedTo]);
    if(kind==='resolved')recipients.add(project.ownerId);
    recipients.delete(actor);
    const data={kind,project:project.id,id:bug.id};
    for(const id of recipients){
      if(!id || (id!==project.ownerId && !project.team?.members?.includes(id)))continue;
      const user=await db.users.findById(id);
      if(user?.emailAlerts)void notifications.team(user,data);
      if(user?.teamPush)await Promise.all((await list(id)).map(device=>deliver(device,data)));
    }
  }catch{console.warn('Team alert delivery unavailable.');}
}
module.exports={router,sendAlert,validEndpoint,subscribed,teamAlert};
