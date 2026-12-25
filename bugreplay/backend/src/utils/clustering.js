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
    normalizeMessage(reqSig),
    normalizeMessage(page.split('?')[0]),
  ].join('|');

  if (source?.file || source?.property) basis += '|'+[source.file,source.fn,source.line,source.property].join(':');
  const hash = crypto.createHash('sha1').update(basis).digest('hex').slice(0, 10);
  return {
    fingerprint: `cls_${hash}`,
    signature: errorMessage || (failedRequest ? `${failedRequest.method} ${failedRequest.url} ${failedRequest.status}` : title),
  };
}

function groupBugsIntoClusters(bugs) {
  const map = new Map();

  for (const bug of bugs) {
    const fp = bug.fingerprint || computeFingerprint(bug).fingerprint;
    if (!map.has(fp)) {
      map.set(fp, {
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

    const cluster = map.get(fp);
    cluster.count += 1;
    if (bug.status === 'resolved' || bug.status === 'verified') {
      cluster.resolvedCount += 1;
    } else {
      cluster.unresolvedCount += 1;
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
    if (bug.severity === 'high' || (bug.severity === 'medium' && cluster.severity === 'low')) {
      cluster.severity = bug.severity;
    }
  }

  return Array.from(map.values())
    .map((c) => ({
      ...c,
      affectedBrowsers: Array.from(c.affectedBrowsers),
      affectedPages: Array.from(c.affectedPages),
    }))
    .sort((a, b) => b.unresolvedCount - a.unresolvedCount || b.count - a.count);
}

module.exports = { computeFingerprint, groupBugsIntoClusters, normalizeMessage };
