const router = require('express').Router();
const {rateLimit} = require('express-rate-limit');
const crypto = require('node:crypto');
const mailer = require('nodemailer');
const config = require('../config');
const {db} = require('../db');
const {hashPassword} = require('../utils/password');
const {requireAuth} = require('../middleware/auth');
const {plans,preview,usage} = require('../plans');
const digest = token => crypto.createHash('sha256').update(token).digest('hex');
const limit = rateLimit({windowMs:15*60*1000, limit:15, message:{error:'Please try again in 15 minutes.'}});
const origin = process.env.APP_ORIGIN || 'http://localhost:5173';
const smtp = process.env.SMTP_URL;
const from = process.env.MAIL_FROM;
if (config.production && (!smtp || !from || !process.env.APP_ORIGIN || new URL(origin).protocol !== 'https:')) {
  throw new Error('Set SMTP_URL, MAIL_FROM and an HTTPS APP_ORIGIN for password reset.');
}
async function deliver(email) {
  const user = await db.users.findByEmail(email);
  if (!user || (!smtp && !preview())) return;
  const token = crypto.randomBytes(32).toString('hex');
  const link = new URL('/#reset='+token,origin).href;
  if (!await db.users.issue(user.id,digest(token),Date.now())) return;
  if (!smtp) return console.log('[Local password reset] '+link);
  await mailer.createTransport(smtp).sendMail({from,to:{address:user.email,name:''},
    subject:'Reset your BugReplay password',
    text:'Use this link within 15 minutes to change your password. If you did not request this, ignore this email.\n\n'+link});
}
router.post('/forgot-password',limit,(req,res)=>{
  res.json({message:'If the account exists, a reset link will be sent.',local:!smtp && preview()});
  const email = req.body?.email;
  if (typeof email==='string' && email.length<=254 && /^[^\s@,;<>]+@[^\s@,;<>]+$/.test(email.trim()))
    deliver(email.trim()).catch(()=>console.error('Password reset delivery failed.'));
});
router.post('/reset-password',limit,async (req,res,next)=>{
  try {
    const {token,password}=req.body || {};
    if(typeof password!=='string'||password.length<10||password.length>128)
      return res.status(400).json({error:'Use 10 to 128 characters.'});
    if(typeof token!=='string'|| !/^[a-f0-9]{64}$/.test(token) ||
        !await db.users.redeem(digest(token),hashPassword(password),Date.now()))
      return res.status(400).json({error:'Invalid or expired link. Request another one.'});
    res.json({changed:true});
  } catch(e){ next(e); }
});
router.get('/subscription',requireAuth,async(req,res,next)=>{
  try {res.json(usage(await db.users.findById(req.user.id)));} catch(e){next(e);}
});
router.post('/subscription/preview',requireAuth,async(req,res,next)=>{
  if(!preview()) return res.sendStatus(403);
  if(!plans.some(p=>p.id===req.body?.plan)) return res.sendStatus(400);
  try {res.json(usage(await db.users.previewPlan(req.user.id,req.body.plan)));} catch(e){next(e);}
});
module.exports=router;
