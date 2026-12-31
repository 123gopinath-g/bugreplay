const router=require('express').Router();
const {rateLimit}=require('express-rate-limit');
const mail=require('nodemailer');
const crypto=require('node:crypto');
const {db}=require('./db');

const hash=token=>crypto.createHash('sha256').update(token).digest('hex');
const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res)).catch(next);
const throttle=rateLimit({windowMs:3600000,limit:5,keyGenerator:req=>req.user.id});
const link=fragment=>new URL('/#'+fragment,process.env.APP_ORIGIN).href;
function configured(){
  return !!(process.env.SMTP_URL && process.env.MAIL_FROM && process.env.APP_ORIGIN);
}
async function send(address,subject,text){
  if(!configured() || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(address))throw Error('Email unavailable');
  const transport=mail.createTransport({url:process.env.SMTP_URL,connectionTimeout:8000,greetingTimeout:8000,socketTimeout:12000});
  await transport.sendMail({from:process.env.MAIL_FROM,to:{address,name:''},subject:'BugReplay · '+subject,text});
}

// Mounted behind the existing authenticated alerts router.
router.get('/preferences',wrap(async(req,res)=>{
  const user=await db.users.findById(req.user.id);
  res.json({emailAlerts:!!user.emailAlerts,teamPush:!!user.teamPush,configured:configured()});
}));
router.put('/team-push',wrap(async(req,res)=>{
  const teamPush=req.body?.enabled;
  if(typeof teamPush!=='boolean')return res.sendStatus(400);
  await db.users.alertSettings(req.user.id,{teamPush});
  res.json({teamPush});
}));
router.post('/email/request',throttle,wrap(async(req,res)=>{
  if(!configured())return res.status(503).json({error:'Email is not configured.'});
  const token=crypto.randomBytes(32).toString('hex');
  await db.users.alertSettings(req.user.id,{alertDigest:hash(token),alertUntil:Date.now()+1800000});
  try{
    await send(req.user.email,'Confirm email alerts',
      'Open this link and confirm while signed in within 30 minutes to receive bug, assignment and resolution alerts. Ignore this email if you did not request it.\n\n'+link('alerts='+token));
    res.sendStatus(204);
  }catch{res.status(502).json({error:'Email delivery failed. Try again later.'});}
}));
const clear={alertDigest:null,alertUntil:null};
router.post('/email/confirm',wrap(async(req,res)=>{
  const token=req.body?.token;
  if(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token) ||
    !await db.users.alertSettings(req.user.id,{...clear,emailAlerts:true},hash(token)))
    return res.status(400).json({error:'Check your account or request a fresh confirmation link.'});
  res.sendStatus(204);
}));
router.delete('/email',wrap(async(req,res)=>{
  await db.users.alertSettings(req.user.id,{...clear,emailAlerts:false});
  res.sendStatus(204);
}));
router.post('/email/test',throttle,wrap(async(req,res)=>{
  if(!(await db.users.findById(req.user.id)).emailAlerts)return res.sendStatus(403);
  try{
    await send(req.user.email,'Test alert','Your email alerts are enabled. Manage them in Plans & Settings.');
    res.sendStatus(204);
  }catch{res.status(502).json({error:'Email delivery failed.'});}
}));

// Separate from Web Push so a failed channel cannot suppress the other.
const recent=new Map(),counts=new Map();
function bounded(map,key,value){
  if(map.size>=4096 && !map.has(key))map.delete(map.keys().next().value);
  map.set(key,value);
}
async function notify(user,key,subject,fragment,level=1,episode){
  const now=Date.now(),prior=recent.get(key);
  if(prior?.until>now && prior.level>=level && (!episode || prior.episode===episode))return;
  const count=counts.get(user.id);
  const window=count?.until>now?count:{until:now+3600000,total:0};
  if(window.total>=20)return;
  window.total++;
  bounded(counts,user.id,window);
  const entry={level,episode,until:now+300000};
  bounded(recent,key,entry);
  try{
    await send(user.email,subject,subject+'. Open BugReplay to review.\n\n'+link(fragment)+
      '\n\nTo stop these emails, open Plans & Settings and turn off email alerts.');
  }catch{
    if(recent.get(key)===entry)recent.delete(key);
    console.warn('Alert email delivery failed.');
  }
}
async function report(owner,bug,returned){
  try{
    const user=await db.users.findById(owner);
    if(!user?.emailAlerts)return;
    const key=JSON.stringify([owner,bug.projectId,bug.fingerprint||bug.id]);
    const severity=['low','medium','high'].includes(bug.severity)?bug.severity:'medium';
    await notify(user,key,returned?'Possible regression':'New '+severity+' priority report',
      'report='+encodeURIComponent(bug.id),{low:1,medium:2,high:3}[severity],returned?bug.regressionOf:null);
  }catch{console.warn('Report alerts unavailable.');}
}
function team(user,{kind,project,id}){
  return notify(user,JSON.stringify([user.id,kind,id]),kind==='assigned'?'A bug was assigned to you':'A bug was resolved',
    'team='+project+'.'+id);
}
module.exports={router,report,team};
