const express = require('express');
const router = express.Router();

/**
 * Intentional demo target endpoints used by BugReplay's Live Capture Sandbox
 * and standalone sdk/demo.html so developers can reproduce real 500/401/404
 * failures in VS Code without touching external services.
 */
router.post('/checkout', (req, res) => {
  if (req.query.fixed === 'true') {
    return res.status(200).json({
      ok: true,
      orderId: `ORD-${Math.floor(10000 + Math.random() * 90000)}`,
      message: 'Checkout succeeded (fix verified)!',
    });
  }
  return res.status(500).json({
    error: 'TypeError: Cannot read properties of undefined (reading "taxRate")',
    traceId: `tr_${Date.now().toString(16).slice(-5)}`,
    hint: 'Pass ?fixed=true to simulate the verified fix response.',
  });
});

router.get('/auth-check', (req, res) => {
  return res.status(401).json({
    error: 'TokenExpiredError: jwt expired',
    code: 'AUTH_TOKEN_EXPIRED',
  });
});

router.get('/missing-route', (req, res) => {
  return res.status(404).json({
    error: 'Workspace invite endpoint not found',
  });
});

module.exports = router;
