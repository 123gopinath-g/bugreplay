const express = require('express');
const crypto = require('crypto');
const { db } = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

router.get('/', requireAuth, async (req, res) => {
  const projects = (await db.projects.findAll()).filter(p => p.ownerId === req.user.id);
  const bugs = await db.bugs.findAll();
  const enriched = projects.map(({team,teamVersion,...p}) => {
    const pBugs = bugs.filter((b) => b.projectId === p.id);
    const resolved = pBugs.filter((b) => b.status === 'resolved' || b.status === 'verified').length;
    return {
      ...p,
      stats: {
        total: pBugs.length,
        unresolved: pBugs.length - resolved,
        resolved,
      },
    };
  });
  return res.json({ projects: enriched });
});

router.post('/', requireAuth, async (req, res) => {
  const { name, environment = 'production', repoUrl = '' } = req.body || {};
  if (!name || !String(name).trim()) {
    return res.status(400).json({ error: 'Project name is required.' });
  }
  const slugBase = String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project';
  const slug = `${slugBase}-${crypto.randomBytes(2).toString('hex')}`;
  const apiKey = `br_live_${crypto.randomBytes(10).toString('hex')}`;
  const project = await db.projects.create({
    name: String(name).trim(),
    slug,
    apiKey,
    environment,
    repoUrl: String(repoUrl).trim(),
    ownerId: req.user.id,
  });
  return res.status(201).json({
    project: { ...project, stats: { total: 0, unresolved: 0, resolved: 0 } },
  });
});

// Store an exact browser origin only. No requests are made to the supplied URL.
router.put('/:id/sdk-origin',requireAuth,async(req,res,next)=>{
  try {
    const project=await db.projects.findById(req.params.id);
    if(!project || project.ownerId!==req.user.id)return res.sendStatus(404);
    const value=req.body?.origin;
    if(typeof value!=='string'||value.length>512)return res.sendStatus(400);
    if(value!==''){
      let url;
      try{url=new URL(value);}catch{return res.sendStatus(400);}
      const local=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
      if(url.origin!==value || url.hostname.includes('*') ||
        !(url.protocol==='https:' || (local && url.protocol==='http:')))return res.sendStatus(400);
    }
    const saved=await db.projects.setSdkOrigin(project.id,req.user.id,value);
    if(!saved)return res.sendStatus(404);
    return res.json({origin:saved.sdkOrigin});
  } catch(error){next(error);}
});

router.delete('/:id', requireAuth, async (req, res) => {
  const project = await db.projects.findById(req.params.id);
  if (project?.ownerId !== req.user.id) return res.sendStatus(404);
  await db.projects.delete(req.params.id);
  return res.json({ deleted: true });
});

module.exports = router;
