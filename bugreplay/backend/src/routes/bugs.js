const express = require('express');
const { db } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { sanitizeBugPayload } = require('../utils/privacy');
const { regressionReference, currentFingerprint, sessionDigest, computeFingerprint, groupBugsIntoClusters } = require('../utils/clustering');
const { analyzeBugWithAI } = require('../utils/aiDebugger');
const { generatePlaywrightTest } = require('../utils/playwrightGen');
const { createGitHubIssue, formatBugAsGitHubMarkdown } = require('../utils/github');

const {recent,validRule}=require('../utils/impact');
const {reserve} = require('../plans');
const router = express.Router();
function publicReport({sessionDigest: omitted,comments,...bug}){
  return {...bug,fingerprint:currentFingerprint(bug)};
}
function cleanClicks(events){
  if(!Array.isArray(events))return [];
  const pct=n=>Number.isFinite(n)?Math.min(100,Math.max(0,n)):0;
  return events.slice(-40).filter(e=>e&&typeof e==='object').map(e=>({
    type:['click','navigate','input','scroll'].includes(e.type)?e.type:'event',
    target:['button','a','input','select','label','div','Buy now','Calculate total','Load catalog','Submit order','Apply coupon','Save','Sign in','Continue'].includes(e.target)?e.target:'element',
    timestampMs:Math.min(86400000,Math.max(0,Number(e.timestampMs)||0)),
    x:pct(e.x),y:pct(e.y),
    layout:Array.isArray(e.layout)?e.layout.slice(0,60).filter(row=>Array.isArray(row)&&row.length===5&&
      row.every(Number.isFinite)&&Number.isInteger(row[0])&&row[0]>=0&&row[0]<10&&row[3]>row[1]&&row[4]>row[2]).map(row=>row.map(pct)):[]
  }));
}
function sourceInfo(s){
  if(!s || typeof s!=='object') return undefined;
  const id=v=>typeof v==='string'&&/^[a-zA-Z_$][\w$]{0,47}$/.test(v)?v:'';
  const pos=v=>Number.isSafeInteger(v)&&v>0&&v<100000000?v:undefined;
  const file=typeof s.file==='string'&&/^[\w.-]{1,90}$/.test(s.file)?s.file:'';
  return {file,bindingHint:['number','null'].includes(s.bindingHint)?s.bindingHint:undefined,line:pos(s.line),column:pos(s.column),fn:id(s.fn),property:id(s.property),variable:id(s.variable),kind:s.kind==='promise'?'promise':'error'};
}

/**
 * Public SDK / Chrome Extension ingestion endpoint (authenticated via Project API Key).
 * Applies privacy masking BEFORE storing anything in the database.
 */
async function siteAccess(req,res,next){
  try {
    const project=await db.projects.findById(req.params.siteProject);
    res.vary('Origin');
    if(!project?.sdkOrigin || project.sdkOrigin!==req.get('Origin'))return res.sendStatus(403);
    res.set({'Access-Control-Allow-Origin':project.sdkOrigin,
      'Access-Control-Allow-Methods':'POST',
      'Access-Control-Allow-Headers':'Content-Type, X-BugReplay-Key'});
    if(req.method==='OPTIONS')return res.sendStatus(204);
    if(req.get('x-bugreplay-key')!==project.apiKey)return res.sendStatus(401);
    if(req.body?.connectionCheck===true)return res.json({connected:true});
    req.siteProject=project;
    next();
  }catch(error){next(error);}
}
router.options('/ingest/:siteProject',siteAccess);
router.post('/ingest/:siteProject',siteAccess,ingest);
router.post('/ingest',ingest);
async function ingest(req,res){
  let refund;
  try {
    const apiKey = req.headers['x-bugreplay-key'] || req.body?.apiKey;
    const project = req.siteProject || (typeof apiKey === 'string' && apiKey && await db.projects.findByApiKey(apiKey));
    if (!project) return res.status(401).json({error:'Invalid project key.'});
    if (req.body?.consentGranted !== true) return res.status(403).json({error:'Explicit consent required.'});
    const body=req.body;
    if(['title','errorMessage','page','description','stackTrace','reporter'].some(k=>body[k]!=null&&typeof body[k]!=='string') ||
       ['consoleLogs','networkLogs'].some(k=>body[k]!=null&&(!Array.isArray(body[k])||body[k].some(x=>!x||typeof x!=='object'||Object.values(x).some(v=>v&&typeof v==='object')))) ||
       ['environment','failedRequest'].some(k=>body[k]!=null&&(typeof body[k]!=='object'||Object.values(body[k]).some(v=>v&&typeof v==='object'))))
       return res.status(400).json({error:'Invalid report fields.'});
    refund = await reserve(project.ownerId,res);
    if (!refund) return;
    const rules = await db.settings.get();
    const sanitized = sanitizeBugPayload(req.body || {}, rules);
    const code = await db.bugs.nextCode();
    const failedRequest = sanitized.failedRequest || null;
    const errorMessage = sanitized.errorMessage || (failedRequest ? `${failedRequest.method} ${failedRequest.url} ${failedRequest.status}` : '');

    const rawBug = {
      code,
      projectId: project.id,
      title: sanitized.title || 'Captured Runtime Error',
      description: sanitized.description || 'Captured automatically via BugReplay SDK.',
      severity: ['high', 'medium', 'low'].includes(sanitized.severity)
        ? sanitized.severity
        : failedRequest && failedRequest.status >= 500
        ? 'high'
        : 'medium',
      status: 'unresolved',
      page: sanitized.page || '/',
      errorMessage,
      source:sourceInfo(sanitized.source),
      stackTrace: sanitized.stackTrace || '',
      environment: sanitized.environment || {
        browser: 'Unknown',
        os: 'Unknown',
        viewport: '1440x900',
        userAgent: '',
      },
      failedRequest,
      consoleLogs: Array.isArray(sanitized.consoleLogs) ? sanitized.consoleLogs.slice(-80) : [],
      networkLogs: Array.isArray(sanitized.networkLogs) ? sanitized.networkLogs.slice(-60) : [],
      interactions: cleanClicks(sanitized.interactions),
      sessionReplayAvailable: true,
      replayDurationMs: Number(sanitized.replayDurationMs) || 8000,
      rrwebEvents: [],
      privacyMasked: true,
      consentGranted: sanitized.consentGranted !== false,
      reporter: sanitized.reporter || 'BugReplay SDK',
      verificationNotes: '',
    };

    rawBug.fingerprint = computeFingerprint(rawBug).fingerprint;
    const regression=regressionReference(rawBug,await db.bugs.regressionHistory(rawBug));
    if (regression) rawBug.regressionOf=regression.id;
    rawBug.aiDiagnosis = await analyzeBugWithAI(rawBug);
    rawBug.playwrightTest = generatePlaywrightTest(rawBug);
    rawBug.githubIssue = null;

    rawBug.sessionDigest = sessionDigest(project.id,rawBug.fingerprint,body.pageSession);
    const saved = await db.bugs.create(rawBug);
    void require('../push').sendAlert(project.ownerId, saved, project, regression?.first);
    refund = null;
    return res.status(201).json({ bug: { id: saved.id, code: saved.code }, masked: true });
  } catch (err) {
    if (refund) await refund().catch(()=>console.error('Quota reconciliation needed'));
    return res.status(500).json({error:'Report could not be saved.'});
  }
}

// A public write key never grants dashboard access.
router.use(requireAuth);
router.use(async (req, res, next) => {
  try {
    const projects = (await db.projects.findAll()).filter(p => p.ownerId === req.user.id);
    const ids = new Set(projects.map(p => p.id));
    const requested = req.method === 'POST' && req.path === '/' ? req.body?.projectId : req.query.projectId;
    if (requested !== undefined && !ids.has(requested)) return res.sendStatus(404);
    if (['status','severity','search'].some(k => req.query[k] !== undefined &&
        (typeof req.query[k] !== 'string' || req.query[k].length > 200))) return res.sendStatus(400);
    req.impactRules=new Map(projects.filter(p=>!requested||p.id===requested).map(p=>[p.id,p.impactRules||{}]));
    req.ownedBugs = async filter => {
      const selected = requested ? [requested] : [...ids];
      return (await Promise.all(selected.map(projectId => db.bugs.findAll({...filter, projectId})))).flat();
    };
    req.defaultProject = projects[0]?.id;
    next();
  } catch (err) { next(err); }
});
router.param('id', async (req, res, next, id) => {
  try {
    const bug = await db.bugs.findById(id);
    const project = bug && await db.projects.findById(bug.projectId);
    if (project?.ownerId !== req.user.id) return res.sendStatus(404);
    req.ownedBug = bug;
    next();
  } catch (err) { next(err); }
});
router.put('/:id/impact',async(req,res,next)=>{
  try{
    const bug=req.ownedBug,fp=currentFingerprint(bug);
    const input=req.body?.rule;
    if(input!==null&&!validRule(input))return res.status(400).json({error:'Invalid impact settings.'});
    const rule=input===null?null:{step:input.step||'Other',currency:input.currency,unitMinor:input.unitMinor,rateBps:input.rateBps,alerts:input.alerts};
    if(!await db.projects.setImpact(bug.projectId,req.user.id,fp,rule))return res.sendStatus(404);
    return res.json({rule});
  }catch(error){next(error);}
});
router.get('/', async (req, res) => {
  const { projectId, status, severity, search } = req.query;
  const allForProject = await req.ownedBugs({ projectId });
  const now=Date.now();
  const revision = require('node:crypto').createHash('sha256')
    .update(JSON.stringify([...req.impactRules]))
    .update(JSON.stringify(allForProject.map(b => [b.id,b.updatedAt,b.status,b.severity,recent(b,now)])))
    .digest('hex');
  res.set('Cache-Control','private, no-store');
  if (!status && !severity && !search && req.query.since === revision)
    return res.json({revision,unchanged:true});
  const bugs = status || severity || search
    ? await req.ownedBugs({ projectId, status, severity, search }) : allForProject;

  const resolvedCount = allForProject.filter((b) => b.status === 'resolved' || b.status === 'verified').length;
  const verifiedCount = allForProject.filter((b) => b.status === 'verified').length;
  const highPriorityOpen = allForProject.filter((b) => b.severity === 'high' && b.status !== 'resolved' && b.status !== 'verified').length;
  const clusters = groupBugsIntoClusters(allForProject,req.impactRules,now);

  return res.json({
    bugs:bugs.map(publicReport), revision, clusters,
    stats: {
      total: allForProject.length,
      unresolved: allForProject.length - resolvedCount,
      resolved: resolvedCount,
      verified: verifiedCount,
      highPriorityOpen,
      clusters: clusters.length,
    },
  });
});

router.post('/intelligence',require('express-rate-limit').rateLimit({
  windowMs:60000,limit:10,keyGenerator:req=>req.user.id
}),require('../utils/questionIntent'));

router.get('/clusters', async (req, res) => {
  const bugs = await req.ownedBugs({ projectId: req.query.projectId });
  return res.json({ clusters: groupBugsIntoClusters(bugs,req.impactRules) });
});

router.get('/:id', async (req, res) => {
  const bug = req.ownedBug;
  if (!bug) return res.status(404).json({ error: 'Bug report not found.' });
  return res.json({ bug:publicReport(bug) });
});

router.post('/', async (req, res) => {
  let refund;
  try {
    const projectId = req.body?.projectId || req.defaultProject;
    if (!projectId) return res.status(400).json({ error: 'Create a project first.' });

    const rules = await db.settings.get();
    const sanitized = sanitizeBugPayload(req.body || {}, rules);
    const code = await db.bugs.nextCode();
    refund = await reserve(req.user.id,res);
    if (!refund) return;
    const bugData = {
      code,
      projectId,
      title: sanitized.title || 'New Bug Report',
      description: sanitized.description || '',
      severity: sanitized.severity || 'medium',
      status: 'unresolved',
      page: sanitized.page || '/',
      errorMessage: sanitized.errorMessage || '',
      source:sourceInfo(sanitized.source),
      stackTrace: sanitized.stackTrace || '',
      environment: sanitized.environment || { browser: 'Unknown', os: 'Windows 11', viewport: '1440x900' },
      failedRequest: sanitized.failedRequest || null,
      consoleLogs: sanitized.consoleLogs || [],
      networkLogs: sanitized.networkLogs || [],
      interactions: sanitized.interactions || [],
      sessionReplayAvailable: true,
      replayDurationMs: Number(sanitized.replayDurationMs) || 8000,
      rrwebEvents: sanitized.rrwebEvents || [],
      privacyMasked: true,
      consentGranted: true,
      reporter: sanitized.reporter || req.user.name,
      verificationNotes: '',
    };
    bugData.fingerprint = computeFingerprint(bugData).fingerprint;
    const regression=regressionReference(bugData,await db.bugs.regressionHistory(bugData));
    if (regression) bugData.regressionOf=regression.id;
    bugData.aiDiagnosis = await analyzeBugWithAI(bugData);
    bugData.playwrightTest = generatePlaywrightTest(bugData);
    bugData.githubIssue = null;

    const saved = await db.bugs.create(bugData);
    if (regression?.first) void require('../push').sendAlert(req.user.id,saved,null,true);
    refund = null;
    return res.status(201).json({ bug: saved });
  } catch (err) {
    if (refund) await refund().catch(()=>console.error('Quota reconciliation needed'));
    return res.status(500).json({error:'Report could not be saved.'});
  }
});

router.patch('/:id', async (req, res) => {
  const allowed = ['status', 'severity', 'title', 'description', 'verificationNotes'];
  const patch = {};
  for (const key of allowed) {
    if (req.body?.[key] !== undefined) patch[key] = req.body[key];
  }
  // Owner-submitted browser evidence never changes resolution status.
  if (req.body?.liveCheck!==undefined) {
    const {outcome,origin}=req.body.liveCheck||{};
    const bug=req.ownedBug;
    const practice=bug.page==='/check.html' && bug.source?.fn==='checkout' && bug.source?.property==='price';
    const expected=practice?'practice':(await db.projects.findById(bug.projectId))?.sdkOrigin;
    if (!expected || origin!==expected || !['passed','failed','inconclusive'].includes(outcome) ||
        Object.keys(patch).length) return res.sendStatus(400);
    patch.liveCheck={outcome,origin,checkedAt:new Date().toISOString()};
  }
  if (patch.verificationNotes!==undefined && typeof patch.verificationNotes!=='string') return res.sendStatus(400);
  if (patch.status!==undefined) {
    if (!['unresolved','in_progress','resolved','verified'].includes(patch.status)) return res.sendStatus(400);
    if (['resolved','verified'].includes(patch.status)) {
      if (!['resolved','verified'].includes(req.ownedBug.status)) {
        patch.closedAt=new Date().toISOString();
        patch.resolvedBy={id:req.user.id,name:req.user.name};
      }
    } else {patch.closedAt=null;patch.resolvedBy=null;}
  }
  const updated = await db.bugs.update(req.ownedBug.id, patch);
  if(updated && patch.resolvedBy && updated.assignedTo)
    void require('../push').teamAlert('resolved',updated,req.user.id);
  if (!updated) return res.status(404).json({ error: 'Bug report not found.' });
  return res.json({ bug: publicReport(updated) });
});

router.delete('/:id', async (req, res) => {
  await db.bugs.delete(req.ownedBug.id);
  return res.json({ deleted: true });
});

router.post('/:id/analyze', async (req, res) => {
  const bug = req.ownedBug;
  if (!bug) return res.status(404).json({ error: 'Bug report not found.' });
  const diagnosis = await analyzeBugWithAI(bug);
  const updated = await db.bugs.update(bug.id, { aiDiagnosis: diagnosis });
  return res.json({ bug: publicReport(updated), diagnosis });
});

router.post('/:id/playwright', async (req, res) => {
  const bug = req.ownedBug;
  if (!bug) return res.status(404).json({ error: 'Bug report not found.' });
  const baseUrl = req.body?.baseUrl || 'http://localhost:5173';
  const testObj = generatePlaywrightTest(bug, baseUrl);
  const updated = await db.bugs.update(bug.id, { playwrightTest: testObj });
  return res.json({ bug: publicReport(updated), playwrightTest: testObj });
});

router.get('/:id/github-markdown', async (req, res) => {
  const bug = req.ownedBug;
  if (!bug) return res.status(404).json({ error: 'Bug report not found.' });
  return res.json({ title: `[${bug.code}] ${bug.title}`, markdown: formatBugAsGitHubMarkdown(bug) });
});

router.post('/:id/github-issue', async (req, res) => {
  try {
    const bug = req.ownedBug;
    if (!bug) return res.status(404).json({ error: 'Bug report not found.' });
    if (require('../config').githubToken) return res.status(403).json({error:'Shared GitHub credentials disabled. Use the Markdown export.'});
    const issue = await createGitHubIssue(bug, {
      repo: req.body?.repo,
      labels: req.body?.labels || ['bug', 'bugreplay'],
    });
    const updated = await db.bugs.update(bug.id, { githubIssue: issue });
    return res.json({ bug: publicReport(updated), issue });
  } catch (err) {
    return res.status(502).json({ error: err.response?.data?.message || err.message });
  }
});

module.exports = router;
