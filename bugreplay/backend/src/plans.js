const {db} = require('./db');
const config = require('./config');
const plans = [
  {id:'free', name:'Free', price:0, limit:100},
  {id:'developer', name:'Developer', price:299, limit:2000},
  {id:'startup', name:'Startup', price:999, limit:10000},
  {id:'business', name:'Business', price:2999, limit:50000},
];
const preview = () => !config.production && db.getMode()==='local';
function usage(user, date = new Date()) {
  const month = date.toISOString().slice(0,7);
  const billing=user.billing;
  const paid=billing?.until>date.getTime();
  const current=billing?(paid?billing.tier:'free'):user.plan;
  const plan = plans.find(p=>p.id===current) || plans[0];
  const used = user.monthly?.[month] || 0;
  const reset = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth()+1,1));
  return {plans,plan,month,used,checkout:require('./routes/billing').enabled(),
    billing:billing?{tier:billing.tier,status:billing.status,stopping:billing.stopping,
      pending:!['expired','completed','cancelled'].includes(billing.status)||paid,
      url:billing.status==='created'?billing.url:undefined}:null,remaining:Math.max(0,plan.limit-used),reset,preview:preview()};
}
async function reserve(id,res) {
  const user = await db.users.findById(id);
  if (!user) { res.sendStatus(404); return null; }
  const {month,plan,reset} = usage(user);
  if (!await db.users.adjust(id,month,1,plan.limit)) {
    res.status(429).json({error:'Monthly report limit reached. Check your plan in Settings.',reset});
    return null;
  }
  return () => db.users.adjust(id,month,-1,plan.limit);
}
module.exports = {plans,usage,preview,reserve};
