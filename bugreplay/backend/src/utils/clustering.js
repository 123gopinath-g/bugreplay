const {recent,estimate,practice}=require('./impact');
const crypto = require('crypto');

/**
 * Generates a stable cluster fingerprint from error message, failed endpoint,
 * and route so similar errors across sessions are automatically grouped.
 */
function normalizeMessage(msg = '') {
  return String(msg)
    .toLowerCase()
    .replace(/\b\d+\b/g, '#')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>')
    .replace(/['"`][^'"`]+['"`]/g, '"<val>"')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140);
}

function computeFingerprint({ source, title = '', errorMessage = '', failedRequest = null, page = '' }) {
  const reqSig = failedRequest
    ? `${(failedRequest.method || 'GET').toUpperCase()} ${failedRequest.url || ''} ${failedRequest.status || ''}`
    : '';
  let basis = [
    normalizeMessage(errorMessage || title),
    // Keep HTTP status outside numeric normalization (404 and 500 differ).
    normalizeMessage(reqSig)+(failedRequest ? '|status='+String(failedRequest.status||'') : ''),
    normalizeMessage(page.split('?')[0]),
  ].join('|');

  if (source?.file || source?.property) basis += '|'+[source.file,source.fn,source.line,source.property].join(':');
  const hash = crypto.createHash('sha1').update(basis).digest('hex').slice(0, 10);
  return {
    fingerprint: `cls_${hash}`,
    signature: errorMessage || (failedRequest ? `${failedRequest.method} ${failedRequest.url} ${failedRequest.status}` : title),
  };
}

function sessionDigest(projectId, fingerprint, value) {
  if (typeof value !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value)) return;
  return crypto.createHash('sha256').update(JSON.stringify([projectId,fingerprint,value.toLowerCase()])).digest('hex');
}

// Recompute legacy HTTP keys when reading, without rewriting historic reports.
function currentFingerprint(bug) {
  return bug.fingerprint && !bug.failedRequest ? bug.fingerprint : computeFingerprint(bug).fingerprint;
}

function regressionReference(bug, history) {
  // A title alone (e.g. "Captured Runtime Error") is insufficient evidence.
  if (!bug.errorMessage && !bug.failedRequest) return null;
  const fp=currentFingerprint(bug);
  let closed=null, active=null, open=false;
  const stamp=b=>Date.parse(b.closedAt || b.updatedAt || b.createdAt) || 0;
  for (const previous of history) {
    if (previous.projectId!==bug.projectId || currentFingerprint(previous)!==fp) continue;
    if (previous.status==='verified' || previous.status==='resolved') {
      if (!closed || stamp(previous)>stamp(closed)) closed=previous;
    } else {
      open=true;
      if (previous.regressionOf && (!active || Date.parse(previous.createdAt)>Date.parse(active.createdAt))) active=previous;
    }
  }
  if (open) return active ? {id:active.regressionOf,first:false} : null;
  return closed ? {id:closed.id,first:true} : null;
}

function groupBugsIntoClusters(bugs, rules=new Map(), now=Date.now()) {
  const map = new Map();

  for (const bug of bugs) {
    const fp = currentFingerprint(bug);
    const key = JSON.stringify([bug.projectId,fp]);
    if (!map.has(key)) {
      map.set(key, {
        projectId: bug.projectId,
        sessions: new Set(),
        recentSessions: new Set(),
        openSessions: new Set(),
        openReports24h: 0,
        lead: null,
        unknown24h: 0,
        practice: practice(bug.page),
        untrackedCount: 0,
        fingerprint: fp,
        title: bug.title,
        signature: bug.errorMessage || (bug.failedRequest ? `${bug.failedRequest.method} ${bug.failedRequest.url} ${bug.failedRequest.status}` : bug.title),
        severity: bug.severity || 'medium',
        count: 0,
        unresolvedCount: 0,
        resolvedCount: 0,
        affectedBrowsers: new Set(),
        affectedPages: new Set(),
        bugIds: [],
        lastSeen: bug.createdAt,
        firstSeen: bug.createdAt,
        sampleBugCode: bug.code,
        sampleBugId: bug.id,
      });
    }

    const cluster = map.get(key);
    if (bug.sessionDigest) cluster.sessions.add(bug.sessionDigest);
    else cluster.untrackedCount++;
    if(recent(bug,now)){
      if(bug.sessionDigest)cluster.recentSessions.add(bug.sessionDigest);
      else cluster.unknown24h++;
    }
    cluster.count += 1;
    const closed = bug.status === 'resolved' || bug.status === 'verified';
    const higher = bug.severity === 'high' || (bug.severity === 'medium' && cluster.severity === 'low');
    if (closed && !cluster.unresolvedCount && higher) {
      cluster.severity = bug.severity || 'medium';
    }
    if (closed) {
      cluster.resolvedCount += 1;
    } else {
      cluster.unresolvedCount += 1;
      if (bug.regressionOf) cluster.regression=true;
      if (recent(bug,now)) {
        cluster.openReports24h++;
        if (bug.sessionDigest) cluster.openSessions.add(bug.sessionDigest);
      }
      const severity = bug.severity || 'medium';
      const weight = {low:1,medium:2,high:3};
      const lead = cluster.lead;
      if (!lead || weight[severity] > weight[lead.severity] ||
          (severity === lead.severity && new Date(bug.createdAt) > new Date(lead.createdAt))) {
        cluster.lead = {id:bug.id,code:bug.code,severity,createdAt:bug.createdAt};
      }
      cluster.severity = cluster.lead.severity;
    }
    if (bug.environment?.browser) cluster.affectedBrowsers.add(bug.environment.browser);
    if (bug.page) cluster.affectedPages.add(bug.page);
    cluster.bugIds.push({ id: bug.id, code: bug.code, status: bug.status, createdAt: bug.createdAt });

    if (new Date(bug.createdAt) > new Date(cluster.lastSeen)) {
      cluster.lastSeen = bug.createdAt;
      cluster.sampleBugCode = bug.code;
      cluster.sampleBugId = bug.id;
    }
    if (new Date(bug.createdAt) < new Date(cluster.firstSeen)) {
      cluster.firstSeen = bug.createdAt;
    }

  }

  return Array.from(map.values())
    .map(({sessions,recentSessions,openSessions,...c}) => {
      const rule=rules.get(c.projectId)?.[c.fingerprint]||null;
      return {
        openSessions24h:openSessions.size,
        openRisk24h:estimate(rule,openSessions.size),
        impact:{rule,sessions:recentSessions.size,amount:estimate(rule,recentSessions.size)},
        ...c,
        pageSessions: sessions.size,
        affectedBrowsers: Array.from(c.affectedBrowsers),
        affectedPages: Array.from(c.affectedPages),
      };
    })
    .sort((a, b) => b.unresolvedCount - a.unresolvedCount || b.count - a.count);
}

module.exports = { regressionReference, currentFingerprint, sessionDigest, computeFingerprint, groupBugsIntoClusters, normalizeMessage };
