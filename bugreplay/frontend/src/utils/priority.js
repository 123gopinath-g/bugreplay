// Open issues compete only with the same project's groups in the same currency.
// Keep practice traffic out of the reference amounts for live issues.
const bucket = c => JSON.stringify([c.projectId,Boolean(c.practice),c.impact?.rule?.currency]);

export function rankClusters(clusters=[]) {
  const peaks=new Map();
  for (const c of clusters) {
    if (c.unresolvedCount>0 && c.openRisk24h>0) {
      const key=bucket(c);
      peaks.set(key,Math.max(peaks.get(key)||0,c.openRisk24h));
    }
  }
  return clusters.map(c=>{
    if (!c.unresolvedCount) return {...c,priority:null};
    const step=c.impact?.rule?.step;
    const peak=peaks.get(bucket(c));
    const points={
      severity:({high:40,medium:25,low:10})[c.severity] || 25,
      reports:Math.min(15,3*(c.openReports24h||0)),
      sessions:Math.min(20,4*(c.openSessions24h||0)),
      business:['Payment','Checkout','Subscription'].includes(step)?10:0,
      risk:peak && c.openRisk24h>0 ? Math.round(15*c.openRisk24h/peak) : 0
    };
    const score=Object.values(points).reduce((a,b)=>a+b,0);
    return {...c,priority:{score,points}};
  }).sort((a,b)=>
    Number(!a.priority)-Number(!b.priority) ||
    Number(Boolean(a.practice))-Number(Boolean(b.practice)) ||
    (b.priority?.score||0)-(a.priority?.score||0) ||
    (b.priority?.points.severity||0)-(a.priority?.points.severity||0) ||
    Date.parse(b.lastSeen)-Date.parse(a.lastSeen) ||
    a.fingerprint.localeCompare(b.fingerprint));
}
