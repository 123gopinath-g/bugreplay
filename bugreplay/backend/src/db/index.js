let lastIssuedCode = 24;
const mongoose = require('mongoose');
const config = require('../config');
const { User, Project, BugReport, Settings } = require('./models');
const { LocalStore } = require('./localStore');
const { buildSeedPayload } = require('./seed');

/**
 * Unified database adapter supporting BOTH MongoDB + Mongoose (production / proposal stack)
 * and a zero-config persistent local JSON store (instant run in VS Code without MongoDB).
 */
let mode = 'local'; // 'mongo' | 'local'
let localStore = null;

function serializeDoc(doc) {
  if (!doc) return null;
  const obj = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  obj.id = obj.id || String(obj._id || '');
  delete obj._id;
  delete obj.__v;
  return obj;
}

async function seedIfEmpty() {
  if (config.production) return;
  const existingUsers = await db.users.count();
  if (existingUsers > 0) return;

  const { user, project, makeSeedBugs } = buildSeedPayload();
  const createdUser = await db.users.create(user);
  const createdProject = await db.projects.create({ ...project, ownerId: createdUser.id });
  const bugs = makeSeedBugs(createdProject.id);
  for (const bug of bugs) {
    await db.bugs.create(bug);
  }
  await db.settings.get();
  console.log(`[BugReplay DB] Seeded demo user (${user.email} / bugreplay123), project, and ${bugs.length} bugs.`);
}

async function connectDatabase() {
  if (config.mongodbUri) {
    try {
      await mongoose.connect(config.mongodbUri, { serverSelectionTimeoutMS: 30000});
      mode = 'mongo';
      console.log(`[BugReplay DB] Connected to MongoDB`);
      await seedIfEmpty();
      return mode;
    } catch (err) {
     if (config.production) {
  const info = [err.name, err.code, err.message, err.cause?.message].join(' ');
  const reason =
    /bad auth|authentication failed|AuthFailed/i.test(info) || err.code === 18 ? 'AUTH' :
    /MongoParseError|invalid URL|URI malformed|connection string/i.test(info) ? 'URI' :
    /querySrv|queryTxt|ENOTFOUND|EAI_AGAIN/i.test(info) ? 'DNS' :
    /certificate|SSL|TLS/i.test(info) ? 'TLS' :
    /ServerSelection|timed out|ECONN/i.test(info) ? 'NETWORK' : 'OTHER';
  throw new Error('MongoDB unavailable - ' + reason);
}
      console.warn(`[BugReplay DB] MongoDB unreachable. Falling back to local JSON store.`);
    }
  }
  mode = 'local';
  localStore = new LocalStore();
  console.log(`[BugReplay DB] Using zero-config local JSON store: ${config.localDbPath}`);
  await seedIfEmpty();
  return mode;
}

const db = {
  getMode: () => mode,

  users: {
    async alertSettings(id,patch,digest){
      const valid=digest?{alertDigest:digest,alertUntil:{$gt:Date.now()}}:{};
      if(mode==='mongo')return !!await User.findOneAndUpdate({_id:id,...valid},{$set:patch});
      const user=localStore.data.users.find(u=>u.id===id);
      if(!user || (digest && (user.alertDigest!==digest || !(user.alertUntil>Date.now()))))return false;
      Object.assign(user,patch);
      localStore.save();
      return true;
    },
    async previewPlan(id,plan) {
      if(mode !== 'local' || config.production) throw new Error('Preview unavailable');
      const user=localStore.data.users.find(u=>u.id===id);
      user.plan=plan;
      localStore.save();
      return user;
    },
    async adjust(id,month,delta,limit) {
      const path='monthly.'+month;
      if(mode==='mongo'){
        const filter=delta>0 ? {$or:[{[path]:{$exists:false}},{[path]:{$lt:limit}}]} : {[path]:{$gt:0}};
        return !!await User.findOneAndUpdate({_id:id,...filter},{$inc:{[path]:delta}});
      }
      const user=localStore.data.users.find(u=>u.id===id);
      user.monthly ||= {};
      const used=user.monthly[month]||0;
      if(delta>0 ? used>=limit : used<=0) return false;
      user.monthly[month]=used+delta;
      localStore.save();
      return true;
    },
    async issue(id,resetDigest,now) {
      const patch={resetDigest,resetUntil:now+900000,lastReset:now};
      if(mode==='mongo') return !!await User.findOneAndUpdate({_id:id,$or:[
        {lastReset:{$exists:false}},{lastReset:{$lte:now-60000}}]},{$set:patch});
      const user=localStore.data.users.find(u=>u.id===id);
      if(!user || user.lastReset>now-60000) return false;
      Object.assign(user,patch);
      localStore.save();
      return true;
    },
    async redeem(resetDigest,passwordHash,now) {
      if(mode==='mongo') return !!await User.findOneAndUpdate({resetDigest,resetUntil:{$gt:now}},
        {$set:{passwordHash},$inc:{version:1},$unset:{resetDigest:1,resetUntil:1}});
      const user=localStore.data.users.find(u=>u.resetDigest===resetDigest && u.resetUntil>now);
      if(!user) return false;
      user.passwordHash=passwordHash;
      user.version=(user.version||0)+1;
      delete user.resetDigest;
      delete user.resetUntil;
      localStore.save();
      return true;
    },
    async count() {
      if (mode === 'mongo') return User.countDocuments();
      return localStore.data.users.length;
    },
    async findByEmail(email) {
      const normalized = String(email).toLowerCase().trim();
      if (mode === 'mongo') return serializeDoc(await User.findOne({ email: normalized }));
      return localStore.data.users.find((u) => u.email === normalized) || null;
    },
    async findById(id) {
      if (mode === 'mongo') return serializeDoc(await User.findById(id).catch(() => null));
      return localStore.data.users.find((u) => u.id === id) || null;
    },
    async create(data) {
      if (mode === 'mongo') return serializeDoc(await User.create(data));
      const rec = { id: localStore.newId(), ...data, email: data.email.toLowerCase().trim(), updatedAt: new Date().toISOString() };
      localStore.data.users.push(rec);
      localStore.save();
      return rec;
    },
  },

  projects: {
    async findAll() {
      if (mode === 'mongo') return (await Project.find().sort({ createdAt: 1 })).map(serializeDoc);
      return [...localStore.data.projects].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    },
    async findById(id) {
      if (mode === 'mongo') return serializeDoc(await Project.findById(id).catch(() => null));
      return localStore.data.projects.find((p) => p.id === id) || null;
    },
    async saveTeam(id,version,team) {
      if(mode==='mongo'){
        const guard=version?{teamVersion:version}:{teamVersion:{$exists:false}};
        return !!await Project.findOneAndUpdate({_id:id,...guard},{$set:{team},$inc:{teamVersion:1}});
      }
      const project=localStore.data.projects.find(p=>p.id===id);
      if(!project || (project.teamVersion||0)!==version)return false;
      Object.assign(project,{team,teamVersion:version+1});
      localStore.save();
      return true;
    },
    async setImpact(id,ownerId,fp,rule) {
      if(!/^cls_[a-f0-9]{10}$/.test(fp))throw Error('Invalid cluster');
      const path='impactRules.'+fp;
      if(mode==='mongo'){
        const change=rule?{$set:{[path]:rule}}:{$unset:{[path]:1}};
        return !!(await Project.findOneAndUpdate({_id:id,ownerId},change));
      }
      const project=localStore.data.projects.find(p=>p.id===id&&p.ownerId===ownerId);
      if(!project)return false;
      project.impactRules ||= {};
      if(rule)project.impactRules[fp]=rule;
      else delete project.impactRules[fp];
      localStore.save();
      return true;
    },
    async setSdkOrigin(id,ownerId,sdkOrigin) {
      if (mode === 'mongo') return serializeDoc(await Project.findOneAndUpdate(
        {_id:id,ownerId}, {$set:{sdkOrigin}}, {new:true}));
      const project=localStore.data.projects.find(p=>p.id===id && p.ownerId===ownerId);
      if(!project)return null;
      project.sdkOrigin=sdkOrigin;
      localStore.save();
      return project;
    },
    async findByApiKey(apiKey) {
      if (mode === 'mongo') return serializeDoc(await Project.findOne({ apiKey }));
      return localStore.data.projects.find((p) => p.apiKey === apiKey) || null;
    },
    async create(data) {
      if (mode === 'mongo') return serializeDoc(await Project.create(data));
      const rec = {
        id: localStore.newId(),
        ...data,
        createdAt: data.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      localStore.data.projects.push(rec);
      localStore.save();
      return rec;
    },
    async delete(id) {
      if (mode === 'mongo') {
        await BugReport.deleteMany({ projectId: id });
        await Project.findByIdAndDelete(id);
        return true;
      }
      localStore.data.bugs = localStore.data.bugs.filter((b) => b.projectId !== id);
      localStore.data.projects = localStore.data.projects.filter((p) => p.id !== id);
      localStore.save();
      return true;
    },
  },

  bugs: {
    async setTeamStatus(id,previous,patch){
      if(mode==='mongo')return !!await BugReport.findOneAndUpdate({_id:id,status:previous},{$set:patch});
      const bug=localStore.data.bugs.find(b=>b.id===id);
      if(!bug || bug.status!==previous)return false;
      return this.update(id,patch);
    },
    async comment(id,projectId,entry){
      if(mode==='mongo')return !!await BugReport.findOneAndUpdate({_id:id,projectId,'comments.99':{$exists:false}},
        {$push:{comments:entry}});
      const bug=localStore.data.bugs.find(b=>b.projectId===projectId && b.id===id);
      if(!bug || bug.comments?.length>=100)return false;
      (bug.comments ||= []).push(entry);
      bug.updatedAt=entry.at;
      localStore.save();
      return true;
    },
    async unassign(projectId,assignedTo){
      if(mode==='mongo')return BugReport.updateMany({projectId,assignedTo},{$unset:{assignedTo:1}});
      for(const bug of localStore.data.bugs)if(bug.projectId===projectId && bug.assignedTo===assignedTo){
        delete bug.assignedTo;
        bug.updatedAt=new Date().toISOString();
      }
      localStore.save();
    },
    async findAll(filter = {}) {
      if (mode === 'mongo') {
        const q = {};
        if (filter.projectId) q.projectId = filter.projectId;
        if (filter.status && filter.status !== 'all') q.status = filter.status;
        if (filter.severity && filter.severity !== 'all') q.severity = filter.severity;
        if (filter.search) {
          const rx = new RegExp(filter.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
          q.$or = [{ code: rx }, { title: rx }, { errorMessage: rx }, { page: rx }];
        }
        return (await BugReport.find(q).sort({ createdAt: -1 })).map(serializeDoc);
      }

      let items = [...localStore.data.bugs];
      if (filter.projectId) items = items.filter((b) => b.projectId === filter.projectId);
      if (filter.status && filter.status !== 'all') {
        if (filter.status === 'resolved_group') {
          items = items.filter((b) => b.status === 'resolved' || b.status === 'verified');
        } else {
          items = items.filter((b) => b.status === filter.status);
        }
      }
      if (filter.severity && filter.severity !== 'all') items = items.filter((b) => b.severity === filter.severity);
      if (filter.search) {
        const q = filter.search.toLowerCase();
        items = items.filter(
          (b) =>
            (b.code || '').toLowerCase().includes(q) ||
            (b.title || '').toLowerCase().includes(q) ||
            (b.errorMessage || '').toLowerCase().includes(q) ||
            (b.page || '').toLowerCase().includes(q)
        );
      }
      return items.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    },
    async findById(id) {
      if (mode === 'mongo') {
        const byId = await BugReport.findById(id).catch(() => null);
        if (byId) return serializeDoc(byId);
        return serializeDoc(await BugReport.findOne({ code: id }));
      }
      return localStore.data.bugs.find((b) => b.id === id || b.code === id) || null;
    },
    async impactRows(projectId,since) {
      if(mode==='mongo')return BugReport.find({projectId,createdAt:{$gt:new Date(since)},sessionDigest:{$exists:true}})
        .select('sessionDigest createdAt fingerprint failedRequest title errorMessage page source').lean();
      return localStore.data.bugs.filter(b=>b.projectId===projectId&&new Date(b.createdAt).getTime()>since);
    },
    async regressionHistory({projectId,fingerprint,failedRequest}) {
      // Include older HTTP reports whose fingerprint is recomputed on read.
      const candidates=[{fingerprint},{fingerprint:null}];
      if (failedRequest) candidates.push({'failedRequest.status':failedRequest.status});
      if (mode === 'mongo') return (await BugReport.find({projectId,$or:candidates})
        .select('projectId fingerprint title errorMessage page source failedRequest.method failedRequest.url failedRequest.status status regressionOf closedAt updatedAt createdAt')
        .lean()).map(serializeDoc);
      return localStore.data.bugs.filter(b=>b.projectId===projectId);
    },
    async nextCode() {
      const all = await this.findAll();
      let max = lastIssuedCode;
      for (const b of all) {
        const m = /^BUG-(\d+)$/.exec(b.code || '');
        if (m) max = Math.max(max, Number(m[1]));
      }
      lastIssuedCode = max + 1;
      return `BUG-${String(lastIssuedCode).padStart(3, '0')}`;
    },
    async create(data) {
      if (mode === 'mongo') return serializeDoc(await BugReport.create(data));
      const now = new Date().toISOString();
      const rec = { id: localStore.newId(), ...data, createdAt: data.createdAt || now, updatedAt: now };
      localStore.data.bugs.push(rec);
      localStore.save();
      return rec;
    },
    async update(id, patch) {
      if (mode === 'mongo') {
        return serializeDoc(await BugReport.findByIdAndUpdate(id, { $set: patch }, { new: true }));
      }
      const idx = localStore.data.bugs.findIndex((b) => b.id === id || b.code === id);
      if (idx === -1) return null;
      localStore.data.bugs[idx] = {
        ...localStore.data.bugs[idx],
        ...patch,
        updatedAt: new Date().toISOString(),
      };
      localStore.save();
      return localStore.data.bugs[idx];
    },
    async delete(id) {
      if (mode === 'mongo') {
        await BugReport.findByIdAndDelete(id);
        return true;
      }
      localStore.data.bugs = localStore.data.bugs.filter((b) => b.id !== id && b.code !== id);
      localStore.save();
      return true;
    },
    async deleteOlderThan(days) {
      const cutoff = Date.now() - Number(days) * 24 * 60 * 60 * 1000;
      if (mode === 'mongo') {
        const res = await BugReport.deleteMany({ createdAt: { $lt: new Date(cutoff) } });
        return res.deletedCount || 0;
      }
      const before = localStore.data.bugs.length;
      localStore.data.bugs = localStore.data.bugs.filter((b) => new Date(b.createdAt).getTime() >= cutoff);
      localStore.save();
      return before - localStore.data.bugs.length;
    },
    async resetAndSeed() {
      const projects = await db.projects.findAll();
      const projectId = projects[0]?.id;
      if (!projectId) return 0;
      if (mode === 'mongo') {
        await BugReport.deleteMany({ projectId });
      } else {
        localStore.data.bugs = localStore.data.bugs.filter((b) => b.projectId !== projectId);
        localStore.save();
      }
      const { makeSeedBugs } = buildSeedPayload();
      const bugs = makeSeedBugs(projectId);
      for (const b of bugs) await this.create(b);
      return bugs.length;
    },
  },

  settings: {
    async get() {
      if (mode === 'mongo') {
        let s = await Settings.findOne({ key: 'global' });
        if (!s) s = await Settings.create({ key: 'global' });
        return serializeDoc(s);
      }
      return { ...localStore.data.settings };
    },
    async update(patch) {
      if (mode === 'mongo') {
        const s = await Settings.findOneAndUpdate(
          { key: 'global' },
          { $set: patch },
          { new: true, upsert: true }
        );
        return serializeDoc(s);
      }
      localStore.data.settings = {
        ...localStore.data.settings,
        ...patch,
        updatedAt: new Date().toISOString(),
      };
      localStore.save();
      return { ...localStore.data.settings };
    },
  },
};

module.exports = { connectDatabase, db };
