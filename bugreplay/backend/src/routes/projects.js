const express = require('express');
const crypto = require('crypto');
const { db } = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

router.get('/', requireAuth, async (req, res) => {
  const projects = (await db.projects.findAll()).filter(p => p.ownerId === req.user.id);
  const bugs = await db.bugs.findAll();
  const enriched = projects.map((p) => {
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

router.delete('/:id', requireAuth, async (req, res) => {
  const project = await db.projects.findById(req.params.id);
  if (project?.ownerId !== req.user.id) return res.sendStatus(404);
  await db.projects.delete(req.params.id);
  return res.json({ deleted: true });
});

module.exports = router;
