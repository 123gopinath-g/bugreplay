const express = require('express');
const config = require('../config');
const { db } = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

router.get('/', requireAuth, async (req, res) => {
  const settings = await db.settings.get();
  return res.json({
    settings,
    integrations: {
      database: db.getMode(),
      geminiConfigured: Boolean(config.geminiApiKey),
      geminiModel: config.geminiModel,
      githubConfigured: Boolean(config.githubToken),
      githubDefaultRepo: config.githubDefaultRepo || 'gfornex/web-store',
    },
  });
});

const {rateLimit} = require('express-rate-limit');
const {analyzeBugWithAI} = require('../utils/aiDebugger');
router.post('/test-gemini', requireAuth, rateLimit({windowMs:60000,limit:3}), async (req,res,next)=>{
  try {
    const result = await analyzeBugWithAI({title:'TypeError',errorMessage:"Cannot read properties of null (reading 'price')"});
    const connected = result.provider.startsWith('gemini:');
    res.json({connected,message:connected?'Gemini returned a valid diagnosis.':result.providerNote});
  } catch(error){next(error);}
});

// These operations affect all accounts. Keep them off the public API.
router.use(requireAuth, (req,res) => res.status(403).json({error:'Global settings are read-only.'}));
module.exports = router;
