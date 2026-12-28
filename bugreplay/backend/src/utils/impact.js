const DAY=86400000;
const recent=(bug,now)=> {
  const age=now-new Date(bug.createdAt).getTime();
  return age>=0 && age<DAY;
};
function validRule(rule){
  return rule && (rule.step===undefined||['Checkout','Payment','Subscription','Other'].includes(rule.step)) &&
    ['INR','USD','EUR','GBP'].includes(rule.currency) &&
    Number.isSafeInteger(rule.unitMinor) && rule.unitMinor>0 && rule.unitMinor<=10000000000 &&
    Number.isInteger(rule.rateBps) && rule.rateBps>=0 && rule.rateBps<=10000 &&
    typeof rule.alerts==='boolean';
}

// All amounts in minor units. Round once per group, after applying conversion.
function estimate(rule,sessions){
  if(!validRule(rule)||!Number.isSafeInteger(sessions)||sessions<1)return null;
  const total=(BigInt(rule.unitMinor)*BigInt(sessions)*BigInt(rule.rateBps)+5000n)/10000n;
  if(total>BigInt(Number.MAX_SAFE_INTEGER))return null;
  return Number(total);
}
function practice(page){
  return ['/check.html','/accuracy.html','/notification-practice'].includes(page);
}

async function alertImpact(db,project,bug){
  const rule=project.impactRules?.[bug.fingerprint];
  if(!validRule(rule)||!rule.alerts||!bug.sessionDigest)return;
  const now=Date.now();
  const rows=await db.bugs.impactRows(project.id,now-DAY);
  const {currentFingerprint}=require('./clustering');
  const sessions=new Set();
  for(const row of rows){
    if(row.sessionDigest && recent(row,now) && currentFingerprint(row)===bug.fingerprint)
      sessions.add(row.sessionDigest);
  }
  const amount=estimate(rule,sessions.size);
  if(amount===null)return;
  const money=new Intl.NumberFormat(rule.currency==='INR'?'en-IN':'en-US',
    {style:'currency',currency:rule.currency,minimumFractionDigits:0,maximumFractionDigits:2}).format(amount/100);
  const label=rule.step && rule.step!=='Other'?rule.step+' error · ':'';
  return (practice(bug.page)?'Practice · ':'')+label+sessions.size+' page session'+(sessions.size===1?'':'s')+
    ' · '+money+' estimated at risk (24h). ';
}
module.exports={recent,validRule,estimate,practice,alertImpact};
