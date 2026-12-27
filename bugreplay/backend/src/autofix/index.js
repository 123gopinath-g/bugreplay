const express=require('express');
const {rateLimit}=require('express-rate-limit');
const {db}=require('../db');
const {requireAuth}=require('../middleware/auth');
const github=require('./github');
const store=require('./store');
const router=express.Router();
const bundled=require('fs').existsSync(__dirname+'/../shared/githubFix.js');
const engine=()=>bundled?import('../shared/githubFix.js'):import('../../../frontend/src/utils/githubFix.js');
const guard=()=>bundled?import('../shared/guardFix.js'):import('../../../frontend/src/utils/guardFix.js');
const valid=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(id);
const run=fn=>(req,res)=>fn(req,res).catch(()=>res.status(409).json({error:'Could not complete this step. Check GitHub access and reconnect if needed.'}));
async function account(owner){
  const auth=await store.get('account:'+owner);
  if(!auth)return null;
  const user=await db.users.findById(owner);
  return user&&auth.version===(user.version||0)?auth:null;
}
async function linked(owner,project){
  const link=await store.get('link:'+project);
  if(!link||link.owner!==owner)return null;
  const auth=await account(owner);
  return auth?.session===link.session?link:null;
}
async function eligible(owner,bug){
  if(!github.settings()||!bug||!['unresolved','in_progress'].includes(bug.status))return null;
  const link=await linked(owner,bug.projectId);
  if(!link||!(await guard()).target(bug))return null;
  const project=await db.projects.findById(bug.projectId);
  if(project?.ownerId!==owner)return null;
  // Keep the deliberately broken accuracy fixture intact in the product repository.
  if(link.name.toLowerCase()==='123gopinath-g/bugreplay'&&bug.source.file==='accuracy.html')return null;
  return link;
}
async function offer(owner,bug,endpoint){
  const link=await eligible(owner,bug);
  if(!link)return {};
  const ticket=github.random();
  await store.put('ticket:'+github.hash(ticket),{owner,bugId:bug.id,revision:link.revision,
    device:github.hash(endpoint),expires:new Date(Date.now()+10*60000)});
  return {ticket,repo:link.name};
}
async function decide(owner,bug,revision,decision){
  const link=await eligible(owner,bug);
  if(!link||link.revision!==revision)return {status:'expired'};
  const key='action:'+bug.id;
  const record={owner,status:decision==='no'?'declined':'working',revision:github.random(),started:Date.now()};
  if(!await store.insert(key,record))return await outcome(owner,bug.id);
  if(decision==='no')return {status:'declined'};
  let result;
  try{
    const token=await github.access(owner,link.session);
    const {previewGitHub,publishGitHub}=await engine();
    const plan=await previewGitHub({bug,repo:link.name,token});
    if(plan.repoId!==link.id)throw Error('Repository changed');
    const current=await eligible(owner,await db.bugs.findById(bug.id));
    if(current?.revision!==revision)throw Error('Project changed');
    const pr=await publishGitHub(plan,token);
    result={status:pr.manual?'branch':'opened',url:pr.url};
  }catch{
    result={status:'review'};
  }
  await store.replace(key,record.revision,{...record,...result});
  return result;
}
async function outcome(owner,id){
  const record=await store.get('action:'+id);
  if(record?.owner!==owner)return null;
  const status=record.status==='working'&&Date.now()-record.started>300000?'review':record.status;
  return {status,url:record.url};
}

// A short-lived capability is sent only inside the encrypted push payload.
// The worker cannot supply a different repository, report, branch or patch.
router.post('/respond',rateLimit({limit:60,windowMs:60000}),run(async(req,res)=>{
  const {ticket,decision}=req.body||{};
  if(!valid(ticket)||!['yes','no'].includes(decision))return res.sendStatus(400);
  const key='ticket:'+github.hash(ticket);
  const item=await store.get(key);
  if(!item||!await require('../push').subscribed(item.owner,item.device))return res.sendStatus(403);
  await store.remove(key);
  res.json(await decide(item.owner,await db.bugs.findById(item.bugId),item.revision,decision));
}));

router.use(requireAuth,rateLimit({limit:60,windowMs:60000,keyGenerator:req=>req.user.id}));
router.get('/report/:id',run(async(req,res)=>{
  const owner=req.user.id;
  const bug=await db.bugs.findById(req.params.id);
  if(!bug||(await db.projects.findById(bug.projectId))?.ownerId!==owner)return res.sendStatus(404);
  const existing=await outcome(owner,bug.id);
  if(existing)return res.json(existing);
  const link=await eligible(owner,bug);
  res.json(link?{status:'ready',repo:link.name,revision:link.revision}:{status:'off'});
}));
router.post('/report/:id',run(async(req,res)=>{
  const {decision,revision}=req.body||{};
  if(!valid(revision)||!['yes','no'].includes(decision))return res.sendStatus(400);
  const result=await decide(req.user.id,await db.bugs.findById(req.params.id),revision,decision);
  res.json(result);
}));
router.post('/disconnect',run(async(req,res)=>{
  await store.remove('account:'+req.user.id);
  res.json({ok:true});
}));
router.post('/:action',run(async(req,res)=>{
  const {project}=req.body||{};
  const owner=req.user.id;
  if(!valid(project)||(await db.projects.findById(project))?.ownerId!==owner)return res.sendStatus(404);
  const settings=github.settings();
  const action=req.params.action;
  if(action==='disable'){
    await store.remove('link:'+project);
    return res.json({ok:true});
  }
  if(!settings)return res.json({configured:false});
  if(action==='start')return res.json(await github.start(req.user,project));
  if(action==='connect'){
    const user=await db.users.findById(owner);
    await github.connect(user,req.body);
    return res.json({ok:true});
  }
  const auth=await account(owner);
  if(action==='status'){
    const link=await linked(owner,project);
    return res.json({configured:true,login:auth?.login,repo:link?.name,install:settings.install});
  }
  if(!auth)return res.sendStatus(403);
  if(action==='repos'||action==='enable'){
    const choices=await github.repos(owner,auth.session);
    if(action==='repos')return res.json({choices});
    const repo=choices.find(r=>r.id===req.body.repoId);
    if(!repo)return res.sendStatus(403);
    await store.put('link:'+project,{owner,session:auth.session,...repo,revision:github.random()});
    return res.json({ok:true});
  }
  res.sendStatus(404);
}));
module.exports={router,offer};
