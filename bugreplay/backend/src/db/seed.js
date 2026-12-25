const { computeFingerprint } = require('../utils/clustering');
const { buildHeuristicDiagnosis } = require('../utils/aiDebugger');
const { generatePlaywrightTest } = require('../utils/playwrightGen');
const { hashPassword } = require('../utils/password');

function minutesAgo(mins) {
  return new Date(Date.now() - mins * 60 * 1000).toISOString();
}

function makeSeedBugs(projectId) {
  const specs = [
    {
      code: 'BUG-024',
      title: 'Checkout button not responding',
      description: 'Clicking "Place Order" on checkout page shows no UI feedback while POST /api/checkout fails with HTTP 500.',
      severity: 'high',
      status: 'unresolved',
      page: '/checkout',
      errorMessage: 'POST /api/checkout 500 - Internal Server Error',
      stackTrace: 'AxiosError: Request failed with status code 500\n    at settle (axios.js:124)\n    at handleCheckoutSubmit (CheckoutPage.jsx:88:19)',
      browser: 'Chrome 131',
      os: 'Windows 11',
      viewport: '1440x900',
      failedRequest: {
        method: 'POST',
        url: '/api/checkout',
        status: 500,
        statusText: 'Internal Server Error',
        durationMs: 842,
        payload: { cartId: 'cart_9812', currency: 'INR', total: 2499, cardNumber: '****-****-****-4242', cvv: '[REDACTED]' },
        responseBody: { error: 'TypeError: Cannot read properties of undefined (reading "taxRate")', traceId: 'tr_94f1c' },
      },
      consoleLogs: [
        { level: 'info', message: '[BugReplay] Session recording active (privacy masking ON)', timestampMs: 200 },
        { level: 'log', message: 'Cart validated: 2 items, subtotal ₹2,499', timestampMs: 2600 },
        { level: 'warn', message: 'Coupon code WINTER26 expired — ignored', timestampMs: 5200 },
        { level: 'error', message: 'POST /api/checkout failed: 500 Internal Server Error (traceId: tr_94f1c)', timestampMs: 7450 },
        { level: 'error', message: 'Uncaught (in promise) AxiosError: Request failed with status code 500', timestampMs: 7520 },
      ],
      networkLogs: [
        { method: 'GET', url: '/api/cart', status: 200, durationMs: 112, timestampMs: 600 },
        { method: 'POST', url: '/api/coupons/validate', status: 200, durationMs: 185, timestampMs: 4950 },
        { method: 'POST', url: '/api/checkout', status: 500, durationMs: 842, timestampMs: 6600 },
      ],
      interactions: [
        { type: 'navigate', target: '/checkout', selector: 'window', x: 50, y: 12, timestampMs: 300 },
        { type: 'input', target: 'Shipping Email', selector: '#shipping-email', value: 'a***@gfornex.dev', x: 42, y: 34, timestampMs: 1800 },
        { type: 'input', target: 'Card Number', selector: '#card-number', value: '****-****-****-4242', x: 42, y: 52, timestampMs: 3900 },
        { type: 'click', target: 'Apply Coupon', selector: '#apply-coupon-btn', x: 68, y: 63, timestampMs: 4900 },
        { type: 'click', target: 'Place Order', selector: '#checkout-submit-btn', x: 58, y: 78, timestampMs: 6550 },
      ],
      minsAgo: 12,
    },
    {
      code: 'BUG-023',
      title: 'Checkout tax calculation returns 500 on empty state field',
      description: 'Same backend checkout failure reproduced on Firefox when billing state is omitted.',
      severity: 'high',
      status: 'unresolved',
      page: '/checkout',
      errorMessage: 'POST /api/checkout 500 - Internal Server Error',
      stackTrace: 'AxiosError: Request failed with status code 500\n    at handleCheckoutSubmit (CheckoutPage.jsx:88:19)',
      browser: 'Firefox 133',
      os: 'macOS 15',
      viewport: '1512x982',
      failedRequest: {
        method: 'POST',
        url: '/api/checkout',
        status: 500,
        statusText: 'Internal Server Error',
        durationMs: 710,
        payload: { cartId: 'cart_9740', currency: 'INR', total: 999 },
        responseBody: { error: 'Missing billingState for taxRate lookup' },
      },
      consoleLogs: [
        { level: 'log', message: 'Billing state left empty by user', timestampMs: 2100 },
        { level: 'error', message: 'POST /api/checkout failed: 500 Internal Server Error', timestampMs: 4820 },
      ],
      networkLogs: [
        { method: 'GET', url: '/api/cart', status: 200, durationMs: 95, timestampMs: 500 },
        { method: 'POST', url: '/api/checkout', status: 500, durationMs: 710, timestampMs: 4100 },
      ],
      interactions: [
        { type: 'navigate', target: '/checkout', selector: 'window', x: 50, y: 15, timestampMs: 200 },
        { type: 'click', target: 'Place Order', selector: '#checkout-submit-btn', x: 60, y: 76, timestampMs: 4050 },
      ],
      minsAgo: 45,
    },
    {
      code: 'BUG-022',
      title: 'Session expired modal does not refresh JWT automatically',
      description: 'Users idle for 15 minutes see a 401 error on project settings save instead of a clean re-auth prompt.',
      severity: 'high',
      status: 'unresolved',
      page: '/settings/billing',
      errorMessage: 'PUT /api/settings/billing 401 - Unauthorized',
      stackTrace: 'Error: TokenExpiredError: jwt expired\n    at apiClient (client.js:42:11)',
      browser: 'Chrome 131',
      os: 'macOS 15',
      viewport: '1440x900',
      failedRequest: {
        method: 'PUT',
        url: '/api/settings/billing',
        status: 401,
        statusText: 'Unauthorized',
        durationMs: 118,
        payload: { plan: 'startup', authorization: '[REDACTED]' },
        responseBody: { error: 'jwt expired' },
      },
      consoleLogs: [
        { level: 'warn', message: 'Token TTL under 0s; no refresh token handler registered', timestampMs: 3100 },
        { level: 'error', message: 'PUT /api/settings/billing 401 Unauthorized', timestampMs: 3320 },
      ],
      networkLogs: [
        { method: 'PUT', url: '/api/settings/billing', status: 401, durationMs: 118, timestampMs: 3200 },
      ],
      interactions: [
        { type: 'navigate', target: '/settings/billing', selector: 'window', x: 25, y: 20, timestampMs: 300 },
        { type: 'click', target: 'Upgrade to Startup', selector: '#upgrade-plan-btn', x: 54, y: 61, timestampMs: 3150 },
      ],
      minsAgo: 95,
    },
    {
      code: 'BUG-021',
      title: 'Dashboard filter crashes with TypeError on null tag',
      description: 'Selecting "Unassigned" filter crashes the issue list when a report has no tags array.',
      severity: 'high',
      status: 'unresolved',
      page: '/dashboard',
      errorMessage: "TypeError: Cannot read properties of undefined (reading 'includes')",
      stackTrace: "TypeError: Cannot read properties of undefined (reading 'includes')\n    at filterReports (Dashboard.jsx:142:31)",
      browser: 'Edge 131',
      os: 'Windows 11',
      viewport: '1920x1080',
      failedRequest: null,
      consoleLogs: [
        { level: 'log', message: 'Applied filter: unassigned', timestampMs: 2800 },
        { level: 'error', message: "TypeError: Cannot read properties of undefined (reading 'includes')", timestampMs: 2910 },
      ],
      networkLogs: [{ method: 'GET', url: '/api/bugs', status: 200, durationMs: 140, timestampMs: 500 }],
      interactions: [
        { type: 'click', target: 'Filter dropdown', selector: '#filter-select', x: 72, y: 22, timestampMs: 1900 },
        { type: 'click', target: 'Unassigned option', selector: '[data-filter="unassigned"]', x: 72, y: 34, timestampMs: 2790 },
      ],
      minsAgo: 160,
    },
    {
      code: 'BUG-020',
      title: 'Webhook test endpoint blocked by CORS on staging subdomain',
      description: 'Testing a webhook from staging.app.gfornex.in fails with network CORS error.',
      severity: 'medium',
      status: 'unresolved',
      page: '/integrations',
      errorMessage: 'Network Error: CORS policy blocked Access-Control-Allow-Origin',
      stackTrace: 'AxiosError: Network Error\n    at XMLHttpRequest.handleError (xhr.js:117)',
      browser: 'Chrome 130',
      os: 'Ubuntu 24.04',
      viewport: '1440x900',
      failedRequest: {
        method: 'POST',
        url: 'https://staging-api.example.com/webhooks/test',
        status: 0,
        statusText: 'CORS Blocked',
        durationMs: 214,
      },
      consoleLogs: [
        { level: 'error', message: 'Access to XMLHttpRequest blocked by CORS policy', timestampMs: 4100 },
      ],
      networkLogs: [
        { method: 'POST', url: '/webhooks/test', status: 0, durationMs: 214, timestampMs: 3900 },
      ],
      interactions: [
        { type: 'click', target: 'Send Test Webhook', selector: '#send-webhook-btn', x: 64, y: 55, timestampMs: 3850 },
      ],
      minsAgo: 260,
    },
    {
      code: 'BUG-019',
      title: 'Team invite email returns 404 when workspace slug contains dots',
      description: 'Sending an invite inside org "gfornex.tech" calls an unencoded route path.',
      severity: 'medium',
      status: 'unresolved',
      page: '/team',
      errorMessage: 'POST /api/orgs/gfornex.tech/invite 404 - Not Found',
      browser: 'Safari 18',
      os: 'macOS 15',
      viewport: '1280x800',
      failedRequest: {
        method: 'POST',
        url: '/api/orgs/gfornex.tech/invite',
        status: 404,
        statusText: 'Not Found',
        durationMs: 92,
      },
      consoleLogs: [{ level: 'error', message: 'POST /api/orgs/gfornex.tech/invite 404 Not Found', timestampMs: 2950 }],
      networkLogs: [{ method: 'POST', url: '/api/orgs/gfornex.tech/invite', status: 404, durationMs: 92, timestampMs: 2800 }],
      interactions: [
        { type: 'input', target: 'Teammate email', selector: '#invite-email', value: 'd***@gfornex.dev', x: 45, y: 40, timestampMs: 1400 },
        { type: 'click', target: 'Send Invite', selector: '#send-invite-btn', x: 66, y: 40, timestampMs: 2780 },
      ],
      minsAgo: 400,
    },
    {
      code: 'BUG-018',
      title: 'Mobile drawer stays frozen after rapid double tap',
      description: 'Double-tapping navigation menu on 390px viewport leaves backdrop overlay stuck.',
      severity: 'low',
      status: 'unresolved',
      page: '/reports',
      errorMessage: 'UI responsiveness warning: transition lock not cleared on animation cancel',
      browser: 'Mobile Safari',
      os: 'iOS 18',
      viewport: '390x844',
      failedRequest: null,
      consoleLogs: [{ level: 'warn', message: 'Animation aborted before onTransitionEnd fired', timestampMs: 3200 }],
      networkLogs: [{ method: 'GET', url: '/api/reports', status: 200, durationMs: 165, timestampMs: 700 }],
      interactions: [
        { type: 'click', target: 'Menu button', selector: '#mobile-menu-btn', x: 12, y: 6, timestampMs: 2100 },
        { type: 'click', target: 'Menu button', selector: '#mobile-menu-btn', x: 12, y: 6, timestampMs: 2220 },
      ],
      minsAgo: 580,
    },
    {
      code: 'BUG-017',
      title: 'PDF export times out on reports with >50 console events',
      description: 'Export spinner hangs indefinitely when generating summary report PDF.',
      severity: 'medium',
      status: 'unresolved',
      page: '/reports/export',
      errorMessage: 'Request timeout exceeded (10000ms) on GET /api/reports/pdf',
      browser: 'Chrome 131',
      os: 'Windows 11',
      viewport: '1440x900',
      failedRequest: {
        method: 'GET',
        url: '/api/reports/pdf',
        status: 504,
        statusText: 'Gateway Timeout',
        durationMs: 10021,
      },
      consoleLogs: [{ level: 'error', message: 'timeout of 10000ms exceeded', timestampMs: 10800 }],
      networkLogs: [{ method: 'GET', url: '/api/reports/pdf', status: 504, durationMs: 10021, timestampMs: 800 }],
      interactions: [{ type: 'click', target: 'Export PDF', selector: '#export-pdf-btn', x: 78, y: 18, timestampMs: 780 }],
      minsAgo: 720,
    },
  ];

  // Add 16 realistic resolved/verified bugs to match proposal overview (24 total: 8 unresolved, 16 resolved)
  const resolvedTemplates = [
    ['BUG-016', 'Search bar loses focus after debounced query', '/dashboard', 'low', 'Chrome 131', 'Windows 11', 'Focus lost on key re-render'],
    ['BUG-015', 'Checkout button not responding on mobile Chrome', '/checkout', 'high', 'Mobile Chrome', 'Android 15', 'POST /api/checkout 500 - Internal Server Error'],
    ['BUG-014', 'Date range picker off by 1 day in IST timezone', '/analytics', 'medium', 'Chrome 131', 'Windows 11', 'UTC conversion shifted midnight boundary'],
    ['BUG-013', 'Avatar upload rejects valid PNG >2MB silently', '/profile', 'low', 'Firefox 132', 'Ubuntu 24.04', 'POST /api/upload 413 - Payload Too Large'],
    ['BUG-012', 'Password reset link returns 404 after redirect', '/auth/reset', 'high', 'Safari 18', 'macOS 15', 'GET /api/auth/verify 404 - Not Found'],
    ['BUG-011', 'Dark mode chart labels unreadable in Firefox', '/analytics', 'low', 'Firefox 132', 'Windows 11', 'Canvas label contrast mismatch'],
    ['BUG-010', 'CSV export drops commas inside error messages', '/bugs', 'medium', 'Chrome 130', 'macOS 15', 'Unescaped CSV field separator'],
    ['BUG-009', 'Duplicate toast notification on double submit', '/settings', 'low', 'Edge 130', 'Windows 11', 'Missing submit debounce guard'],
    ['BUG-008', 'Pagination jumps to page 1 after resolving bug', '/bugs', 'medium', 'Chrome 130', 'Windows 11', 'State reset on refetch'],
    ['BUG-007', 'API key copy button fails on HTTP localhost', '/projects', 'low', 'Chrome 130', 'Ubuntu 24.04', 'navigator.clipboard undefined fallback missing'],
    ['BUG-006', 'SSO login callback throws TypeError on missing state', '/auth/callback', 'high', 'Chrome 129', 'macOS 15', "TypeError: Cannot read properties of undefined (reading 'redirect')"],
    ['BUG-005', 'Console filter hides warnings when searching text', '/replay', 'low', 'Edge 130', 'Windows 11', 'Boolean precedence error in filter'],
    ['BUG-004', 'Billing invoice total ignores GST rounding', '/billing', 'medium', 'Chrome 129', 'Windows 11', 'Floating point rounding drift'],
    ['BUG-003', 'Sidebar badge count stale after closing issue', '/bugs', 'low', 'Firefox 131', 'macOS 15', 'Cache invalidation omitted on PATCH'],
    ['BUG-002', 'Playwright export drops query string on route', '/bugs/export', 'medium', 'Chrome 129', 'Ubuntu 24.04', 'Route split removed query params'],
    ['BUG-001', 'Registration rejects valid email with + alias', '/register', 'medium', 'Safari 17', 'iOS 17', 'Email regex rejected plus addressing'],
  ];

  resolvedTemplates.forEach(([code, title, page, severity, browser, os, errorMessage], idx) => {
    const isCheckoutDup = code === 'BUG-015';
    specs.push({
      code,
      title,
      description: `Captured and verified fix for ${title.toLowerCase()}.`,
      severity,
      status: idx % 2 === 0 ? 'verified' : 'resolved',
      page,
      errorMessage,
      browser,
      os,
      viewport: browser.includes('Mobile') ? '412x915' : '1440x900',
      failedRequest: isCheckoutDup
        ? { method: 'POST', url: '/api/checkout', status: 500, statusText: 'Internal Server Error', durationMs: 690 }
        : errorMessage.includes('404')
        ? { method: 'GET', url: '/api/auth/verify', status: 404, statusText: 'Not Found', durationMs: 112 }
        : errorMessage.includes('413')
        ? { method: 'POST', url: '/api/upload', status: 413, statusText: 'Payload Too Large', durationMs: 380 }
        : null,
      consoleLogs: [
        { level: 'info', message: '[BugReplay] Diagnostics captured with masking enabled', timestampMs: 250 },
        { level: 'error', message: errorMessage, timestampMs: 2450 },
      ],
      networkLogs: [{ method: 'GET', url: `/api${page === '/' ? '/overview' : page}`, status: 200, durationMs: 118, timestampMs: 420 }],
      interactions: [
        { type: 'navigate', target: page, selector: 'window', x: 50, y: 12, timestampMs: 200 },
        { type: 'click', target: 'Primary action button', selector: '#action-btn', x: 52, y: 60, timestampMs: 2300 },
      ],
      minsAgo: 1200 + idx * 360,
      verificationNotes: 'Fix verified via Playwright regression check and staging smoke test.',
    });
  });

  return specs.map((s) => {
    const createdAt = minutesAgo(s.minsAgo);
    const base = {
      code: s.code,
      projectId,
      title: s.title,
      description: s.description,
      severity: s.severity,
      status: s.status,
      page: s.page,
      errorMessage: s.errorMessage,
      stackTrace: s.stackTrace || `Error: ${s.errorMessage}\n    at handler (${s.page.replace(/\W/g, '') || 'App'}.jsx:48:12)`,
      environment: {
        browser: s.browser,
        os: s.os,
        viewport: s.viewport,
        userAgent: `${s.browser} (${s.os})`,
        appVersion: 'v1.4.2',
      },
      failedRequest: s.failedRequest,
      consoleLogs: s.consoleLogs,
      networkLogs: s.networkLogs,
      interactions: s.interactions,
      sessionReplayAvailable: true,
      replayDurationMs: Math.max(6000, ...(s.consoleLogs || []).map((c) => c.timestampMs + 1200)),
      rrwebEvents: [],
      privacyMasked: true,
      consentGranted: true,
      reporter: 'BugReplay SDK',
      verificationNotes: s.verificationNotes || '',
      createdAt,
      updatedAt: createdAt,
    };

    base.fingerprint = computeFingerprint(base).fingerprint;
    base.aiDiagnosis = buildHeuristicDiagnosis(base);
    base.playwrightTest = generatePlaywrightTest(base);
    base.githubIssue = null;
    return base;
  });
}

function buildSeedPayload() {
  const user = {
    name: 'Arjun Mehta',
    email: 'demo@gfornex.dev',
    passwordHash: hashPassword('bugreplay123'),
    role: 'lead-developer',
    plan: 'startup',
    createdAt: minutesAgo(20000),
  };

  const project = {
    name: 'Gfornex Web Store',
    slug: 'gfornex-web-store',
    apiKey: 'br_live_gfornex_9f3a72c81b04e6d2',
    environment: 'production',
    repoUrl: 'gfornex/web-store',
    createdAt: minutesAgo(19500),
  };

  return { user, project, makeSeedBugs };
}

module.exports = { buildSeedPayload };
