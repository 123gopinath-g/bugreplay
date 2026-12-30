const express = require('express');
const cors = require('cors');
const config = require('./config');
const { connectDatabase, db } = require('./db');

const authRoutes = require('./routes/auth');
const projectRoutes = require('./routes/projects');
const bugRoutes = require('./routes/bugs');
const settingsRoutes = require('./routes/settings');
const demoRoutes = require('./routes/demo');

const app = express();
app.disable('x-powered-by');
app.use((req,res,next)=>{
  res.set({'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':req.path==='/check.html'?'SAMEORIGIN':'DENY'});
  if(req.path.startsWith('/api/'))res.set('Cache-Control','no-store');
  next();
});

// Do not grant dashboard CORS or credential access to customer websites.
const dashboardCors=cors({
    origin: (origin, cb) => {
      if (!origin || config.corsOrigins.includes(origin) || (!config.production && (origin === 'http://localhost' || origin.startsWith('chrome-extension://')))) {
        return cb(null, true);
      }
      return cb(null, false);
    },
    credentials: true,
  });
app.use((req,res,next)=>/^\/api\/bugs\/ingest\/[^/]+\/?$/i.test(req.path)
  ? next() : dashboardCors(req,res,next));

const {rateLimit}=require('express-rate-limit');
app.use(['/api/auth/login','/api/auth/register'],rateLimit({limit:30,windowMs:900000}));
app.use('/api/bugs/ingest',rateLimit({limit:120,windowMs:60000}));
app.use('/api/billing',require('./routes/billing'));
app.use(express.json({ limit: '256kb' }));
app.get('/sdk/bugreplay.js', (req,res) => res.set('Cache-Control','no-cache').sendFile(require('path').resolve(__dirname,'../../sdk/bugreplay.js')));

// Health check
app.get('/api/health', (req, res) => {
  res.json({
    service: 'BugReplay API',
    vendor: 'GFORNEX TECHNOLOGIES',
    status: 'ok',
    dbMode: db.getMode(),
    geminiEnabled: Boolean(config.geminiApiKey),
    githubEnabled: Boolean(config.githubToken),
    timestamp: new Date().toISOString(),
  });
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/auth',require('./routes/account'));
app.use('/api/alerts',require('./push').router);
app.use('/api/autofix',require('./autofix').router);
app.use('/api/team',require('./routes/team'));
app.use('/api/projects', projectRoutes);
app.use('/api/bugs', bugRoutes);
app.use('/api/settings', settingsRoutes);
if (!config.production) app.use('/api/demo', demoRoutes);

app.use(express.static(require('node:path').resolve(__dirname,'../../frontend/dist'),{dotfiles:'deny'}));
app.use((err,req,res,next)=>{
  if(res.headersSent)return next(err);
  res.status(err.status===400?400:500).json({error:'Request failed.'});
});
// 404 handler
app.use('/api/*', (req, res) => {
  res.status(404).json({ error: `Route not found: ${req.method} ${req.originalUrl}` });
});

async function start() {
  await connectDatabase();
  return app.listen(config.port,config.production?'0.0.0.0':'127.0.0.1', () => {
    console.log(`\n  BugReplay API running at http://localhost:${config.port}`);
    console.log(`  Health check  : http://localhost:${config.port}/api/health`);
    console.log(`  DB mode       : ${db.getMode()}`);
    console.log(`  Gemini AI     : ${config.geminiApiKey ? 'ENABLED' : 'Heuristic fallback (set GEMINI_API_KEY in .env)'}`);
    console.log(`  GitHub Issues : ${config.githubToken ? 'LIVE API' : 'Markdown / Simulated (set GITHUB_TOKEN in .env)'}\n`);
  });
}

if (require.main === module) {
  start().catch((err) => {
    console.error('[BugReplay] Startup error:', err);
    process.exit(1);
  });
}

module.exports = { app, start };
