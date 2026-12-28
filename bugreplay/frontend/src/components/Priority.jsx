import React from 'react';
import {rankClusters} from '../utils/priority';
import {money} from './Impact';

const row={display:'flex',alignItems:'center',gap:10,flexWrap:'wrap'};
const plural=(n,word)=>n+' '+word+(n===1?'':'s');

function signals(c) {
  const parts=[c.severity+' severity',plural(c.openReports24h||0,'open report')+' in 24h'];
  if (c.openSessions24h) parts.push(plural(c.openSessions24h,'tracked session'));
  if (c.priority.points.business) parts.push(c.impact.rule.step);
  if (c.openRisk24h>0) parts.push(money(c.openRisk24h,c.impact.rule.currency)+' estimated at risk');
  return parts.join(' · ');
}

export function PrioritySummary({clusters,open,go}) {
  const active=rankClusters(clusters).filter(c=>c.priority);
  const first=active[0];
  if (!first) return null;
  const top=active.filter(c=>Boolean(c.practice)===Boolean(first.practice)).slice(0,3);
  return <section className="panel" style={{overflowWrap:'anywhere'}}>
    <div className="bar" style={{flexWrap:'wrap',gap:8}}>
      <h2>{first.practice?'Practice priorities':'What to fix first'}</h2>
      <button className="btn" onClick={()=>go('clusters')}>See all priorities</button>
    </div>
    {top.map(c=><div key={c.fingerprint} style={{...row,paddingTop:14,marginTop:12,borderTop:'1px solid var(--border)'}}>
      <span className="badge badge-accent" aria-label={'Priority score '+c.priority.score+' out of 100'}>{c.priority.score}/100</span>
      <div style={{flex:'1 1 260px',minWidth:0}}>
        <strong>{c.title} · {c.affectedPages[0] || c.fingerprint}</strong>
        <div style={{marginTop:4,color:'var(--text-secondary)'}}>{signals(c)}</div>
      </div>
      <button className="btn" onClick={()=>open(c.lead?.id||c.sampleBugId)}>Inspect {c.lead?.code||c.sampleBugCode}</button>
    </div>)}
  </section>;
}

export function PriorityDetails({cluster:c}) {
  if (!c.priority) return <span className="badge badge-resolved">Closed</span>;
  const {score,points:p}=c.priority;
  return <details style={{marginTop:12,marginBottom:8}}>
    <summary style={{cursor:'pointer'}}>
      <span className="badge badge-accent">{c.practice?'Practice · ':''}Priority {score}/100</span> Why this score?
    </summary>
    <div style={{borderLeft:'3px solid var(--accent)',paddingLeft:12,marginTop:10,fontSize:13,lineHeight:1.7}}>
      <div>{c.severity.toUpperCase()} open severity · {p.severity}/40</div>
      <div>{plural(c.openReports24h||0,'open report')} in 24h · {p.reports}/15</div>
      <div>{plural(c.openSessions24h||0,'tracked page session')} in 24h · {p.sessions}/20</div>
      <div>{p.business?c.impact.rule.step:'No critical step selected'} · {p.business}/10</div>
      <div>{c.openRisk24h==null?'No estimate for recent open reports':money(c.openRisk24h,c.impact.rule.currency)+' estimated at risk for open reports'} · {p.risk}/15</div>
      <small>Only open reports count here. The estimate below includes closed reports too. Missing data adds no points.</small>
    </div>
  </details>;
}
