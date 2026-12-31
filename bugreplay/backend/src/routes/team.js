const router=require('express').Router();
const {rateLimit}=require('express-rate-limit');
const crypto=require('node:crypto');
const mail=require('nodemailer');
const {db}=require('../db');
const {requireAuth}=require('../middleware/auth');
const digest=value=>crypto.createHash('sha256').update(value).digest('hex');
const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
const role=(p,id)=>p.ownerId===id?'owner':p.team?.members?.includes(id)?'member':null;
const person=({id,name})=>({id,name});
const valid=id=>typeof id==='string' && /^[a-f0-9]{24}$/.test(id);
const conflict=res=>res.status(409).json({error:'Team changed. Refresh and try again.'});
router.use(requireAuth);
router.get('/',wrap(async(req,res)=>{
  const projects=(await db.projects.findAll()).filter(p=>role(p,req.user.id))
    .map(p=>({id:p.id,name:p.name,role:role(p,req.user.id)}));
  res.json({projects});
}));
router.use('/:project',wrap(async(req,res,next)=>{
  const id=req.params.project;
  const p=valid(id) && await db.projects.findById(id);
  if(!p)return res.sendStatus(404);
  req.teamProject=p;
  req.teamRole=role(p,req.user.id);
  req.team={members:[...(p.team?.members||[])],invites:(p.team?.invites||[]).filter(i=>i.until>Date.now())};
  const version=p.teamVersion||0;
  req.saveTeam=()=>db.projects.saveTeam(id,version,req.team);
  next();
}));
const throttle=rateLimit({windowMs:3600000,limit:12,keyGenerator:req=>req.user.id});
router.post('/:project/accept',throttle,wrap(async(req,res)=>{
  const token=req.body?.token;
  const {team,user}=req;
  if(req.teamRole || typeof token!=='string'|| !/^[a-f0-9]{64}$/.test(token))return res.sendStatus(404);
  const match=team.invites.find(i=>i.digest===digest(token) && i.email===user.email);
  if(!match)return res.sendStatus(404);
  team.invites=team.invites.filter(i=>i!==match);
  team.members.push(user.id);
  if(!await req.saveTeam())return conflict(res);
  res.json({joined:true});
}));
router.use('/:project',(req,res,next)=>req.teamRole?next():res.sendStatus(404));
router.get('/:project',wrap(async(req,res)=>{
  const p=req.teamProject;
  const owner=req.teamRole==='owner';
  const users=await Promise.all([p.ownerId,...req.team.members].map(id=>db.users.findById(id)));
  const people=users.filter(Boolean).map(u=>({...person(u),role:role(p,u.id),...(owner?{email:u.email}:{})}));
  const bugs=(await db.bugs.findAll({projectId:p.id})).map(b=>({
    id:b.id,code:b.code,title:b.title,severity:b.severity,status:b.status,assignedTo:b.assignedTo,
    resolvedBy:b.resolvedBy,closedAt:b.closedAt,comments:b.comments||[]
  }));
  res.json({people,bugs,role:req.teamRole,invites:owner?req.team.invites.map(({email,until})=>({email,until})):[]});
}));
router.post('/:project/invite',throttle,wrap(async(req,res)=>{
  if(req.teamRole!=='owner')return res.sendStatus(404);
  const {team,teamProject:p}=req;
  const email=typeof req.body?.email==='string'?req.body.email.trim().toLowerCase():'';
  if(email.length>254 || !/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email) || email===req.user.email)
    return res.status(400).json({error:'Enter another person’s email address.'});
  const user=await db.users.findByEmail(email);
  if((user && team.members.includes(user.id)) || team.invites.some(i=>i.email===email))
    return res.status(409).json({error:'Already invited or a member.'});
  if(team.members.length+team.invites.length>=50)return res.status(409).json({error:'Team is full.'});
  const {SMTP_URL,MAIL_FROM,APP_ORIGIN}=process.env;
  if(!SMTP_URL||!MAIL_FROM||!APP_ORIGIN)return res.status(503).json({error:'Email delivery is not configured.'});
  const token=crypto.randomBytes(32).toString('hex');
  const url=new URL('/#join='+p.id+'.'+token,APP_ORIGIN);
  const invite={email,digest:digest(token),until:Date.now()+48*3600000};
  const savedVersion=(p.teamVersion||0)+1;
  team.invites.push(invite);
  if(!await req.saveTeam())return conflict(res);
  try{
    await mail.createTransport(SMTP_URL).sendMail({from:MAIL_FROM,to:{address:email,name:''},
      subject:'Invitation to a BugReplay project',
      text:'You have been invited to join a BugReplay project as a member. Open the link and sign in or register with this email address within 48 hours. Only accept invitations you expect.\n\n'+url.href});
  }catch{
    await db.projects.saveTeam(p.id,savedVersion,{...team,invites:team.invites.slice(0,-1)});
    return res.status(502).json({error:'Delivery failed. Check pending invitations before retrying.'});
  }
  res.json({sent:true});
}));
router.post('/:project/remove',wrap(async(req,res)=>{
  if(req.teamRole!=='owner')return res.sendStatus(404);
  const {id,email}=req.body||{};
  const {team}=req;
  if(valid(id) && team.members.includes(id))team.members=team.members.filter(m=>m!==id);
  else if(!id && team.invites.some(i=>i.email===email))team.invites=team.invites.filter(i=>i.email!==email);
  else return res.sendStatus(404);
  if(!await req.saveTeam())return conflict(res);
  if(id)await db.bugs.unassign(req.teamProject.id,id);
  res.json({removed:true});
}));
router.post('/:project/bugs/:bug',rateLimit({windowMs:60000,limit:60,keyGenerator:req=>req.user.id}),wrap(async(req,res)=>{
  const {teamProject:p,user}=req;
  const bug=valid(req.params.bug) && await db.bugs.findById(req.params.bug);
  if(!bug || bug.projectId!==p.id)return res.sendStatus(404);
  const {action,value}=req.body||{};
  if(action==='comment'){
    if(typeof value!=='string'||!value.trim()||value.length>1000)return res.sendStatus(400);
    const entry={author:person(user),text:value.trim(),at:new Date().toISOString()};
    if(!await db.bugs.comment(bug.id,p.id,entry))return res.status(409).json({error:'Comment limit reached.'});
  }else if(action==='assign'){
    if(req.teamRole!=='owner')return res.sendStatus(403);
    if(value!==null && (!valid(value)||!role(p,value)))return res.sendStatus(400);
    if(value!==bug.assignedTo){
      const saved=await db.bugs.update(bug.id,{assignedTo:value});
      if(saved && value)void require('../push').teamAlert('assigned',saved,user.id);
    }
  }else if(action==='status'){
    if(!['unresolved','in_progress','resolved'].includes(value))return res.sendStatus(400);
    if(bug.status==='verified')return res.status(409).json({error:'Only the owner can reopen a verified report.'});
    const changed=value!==bug.status;
    if(changed && !await db.bugs.setTeamStatus(bug.id,bug.status,{status:value,
      closedAt:value==='resolved'?new Date().toISOString():null,resolvedBy:value==='resolved'?person(user):null}))return conflict(res);
    if(changed && value==='resolved')void require('../push').teamAlert('resolved',bug,user.id);
  }else return res.sendStatus(400);
  res.json({saved:true});
}));
module.exports=router;
