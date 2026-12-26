const test = require('node:test');
const assert = require('node:assert/strict');
const { sanitizeBugPayload } = require('../src/utils/privacy');
const { computeFingerprint, groupBugsIntoClusters } = require('../src/utils/clustering');
const { buildHeuristicDiagnosis } = require('../src/utils/aiDebugger');
const { generatePlaywrightTest } = require('../src/utils/playwrightGen');
const { hashPassword, verifyPassword } = require('../src/utils/password');

test('privacy sanitizer masks passwords, tokens, JWTs, cards, and emails', () => {
  const input = {
    email: 'developer@gfornex.dev',
    password: 'superSecretPassword123',
    authorization: 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.abcdefg123.xyz987',
    nested: {
      cardNumber: '4242 4242 4242 4242',
      cvv: '999',
      note: 'User email is alice@example.com and token=abc12345',
    },
  };
  const clean = sanitizeBugPayload(input);
  assert.equal(clean.password, '[REDACTED]');
  assert.equal(clean.authorization, '[REDACTED]');
  assert.equal(clean.nested.cvv, '[REDACTED]');
  assert.equal(clean.nested.cardNumber, '****-****-****-4242');
  assert.match(clean.email, /^d\*\*\*@gfornex\.dev$/);
  assert.match(clean.nested.note, /\[REDACTED\]/);
  assert.match(clean.nested.note, /a\*\*\*@example\.com/);
});

test('clustering groups similar 500 checkout errors together', () => {
  const bugA = {
    id: '1',
    code: 'BUG-024',
    title: 'Checkout failed',
    errorMessage: 'POST /api/checkout 500 - Internal Server Error',
    page: '/checkout',
    severity: 'high',
    status: 'unresolved',
    createdAt: new Date().toISOString(),
    environment: { browser: 'Chrome' },
    failedRequest: { method: 'POST', url: '/api/checkout', status: 500 },
  };
  const bugB = {
    ...bugA,
    id: '2',
    code: 'BUG-023',
    environment: { browser: 'Firefox' },
    status: 'unresolved',
  };
  bugA.fingerprint = computeFingerprint(bugA).fingerprint;
  bugB.fingerprint = computeFingerprint(bugB).fingerprint;
  assert.equal(bugA.fingerprint, bugB.fingerprint);

  const clusters = groupBugsIntoClusters([bugA, bugB]);
  assert.equal(clusters.length, 1);
  assert.equal(clusters[0].count, 2);
  assert.equal(clusters[0].affectedBrowsers.length, 2);
});

test('AI heuristic diagnosis generates steps and code snippet for 500 errors', () => {
  const diag = buildHeuristicDiagnosis({
    code: 'BUG-024',
    title: 'Checkout button not responding',
    page: '/checkout',
    environment: { browser: 'Chrome', os: 'Windows 11' },
    failedRequest: { method: 'POST', url: '/api/checkout', status: 500, durationMs: 800 },
    interactions: [{ type: 'click', target: 'Place Order', selector: '#checkout-submit-btn' }],
    consoleLogs: [{ level: 'error', message: '500 Internal Server Error' }],
  });
  assert.equal(diag.confidence, 'Low');
  assert.ok(diag.reproductionSteps.length >= 2);
  assert.match(diag.codeSnippet, /response\.ok/);
});

test('Playwright generator outputs valid runnable test code', () => {
  const result = generatePlaywrightTest({
    code: 'BUG-024',
    title: 'Checkout button not responding',
    page: '/checkout',
    environment: { browser: 'Chrome', os: 'Windows 11' },
    failedRequest: { method: 'POST', url: '/api/checkout', status: 500 },
    interactions: [{ type: 'click', target: 'Place Order', selector: '#checkout-submit-btn' }],
  });
  assert.equal(result.filename, 'bug-024.spec.ts');
  assert.match(result.code, /import \{ test, expect \} from '@playwright\/test'/);
  assert.match(result.code, /#checkout-submit-btn/);
  assert.match(result.code, /expect\(matchingFailure/);
});

test('password hashing verifies matching password and rejects wrong one', () => {
  const hash = hashPassword('bugreplay123');
  assert.equal(verifyPassword('bugreplay123', hash), true);
  assert.equal(verifyPassword('wrongpass', hash), false);
});
