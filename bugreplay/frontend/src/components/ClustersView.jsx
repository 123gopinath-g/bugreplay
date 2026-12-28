import {PriorityDetails} from './Priority';
import {rankClusters} from '../utils/priority';
import {Impact} from './Impact';
import React from 'react';
import { Layers, ArrowRight, Globe, AlertTriangle } from 'lucide-react';
import { formatRelativeTime } from '../utils/captureSdk';

export default function ClustersView({ clusters, onSelectBug, saveImpact }) {
  const [onlyRepeats,setOnlyRepeats] = React.useState(false);
  const [sort,setSort] = React.useState('priority');
  const ranked = rankClusters(clusters);
  if (sort==='latest') ranked.sort((a,b)=>Date.parse(b.lastSeen)-Date.parse(a.lastSeen));
  if (sort==='reports') ranked.sort((a,b)=>b.count-a.count);
  const repeated = ranked.filter(group=>group.count>1);
  const visible = onlyRepeats ? repeated : ranked;
  const extra = repeated.reduce((n,group)=>n+group.count-1,0);
  return (
    <div>
      <div className="page-heading">
        <div>
          <h1>Bug Clusters</h1>
          <p>Matching reports are grouped per project. For five minutes after an alert, only a higher severity or a return after closure triggers another alert for that group.</p>
        </div>
        <span className="badge badge-neutral mono">{clusters.length} unique {clusters.length===1?'group':'groups'}</span>
      </div>

      <div className="card card-pad" style={{marginBottom:16,display:'flex',gap:12,flexWrap:'wrap',alignItems:'center',justifyContent:'space-between'}}>
        <div>
          <strong>{extra} repeat {extra===1?'report':'reports'} across {repeated.length} {repeated.length===1?'group':'groups'}</strong>
          <p style={{marginBottom:0,fontSize:13}}>A page session starts when the SDK gets consent and resets on reload or renewed consent. One person can have multiple sessions. Each report still counts toward usage.</p>
        </div>
        <label>Sort by <select className="input" value={sort} onChange={e=>setSort(e.target.value)}>
          <option value="priority">Smart priority</option>
          <option value="latest">Latest report</option>
          <option value="reports">Most reports</option>
        </select></label>
        <details style={{flex:'1 1 240px',fontSize:13}}>
          <summary style={{cursor:'pointer'}}>How priority works</summary>
          <p>Open issues come first, with practice groups below live ones. Scores guide review and leave alerts unchanged.</p>
          <p>Highest open severity gives 10, 25 or 40 points. In the last 24 hours each open report adds 3 points up to 15, and each distinct tracked page session adds 4 up to 20.</p>
          <p>Select Checkout, Payment or Subscription under Estimate impact for 10 points. The largest positive open estimate gets 15 points and smaller estimates scale proportionally within the same currency and project. Practice estimates are compared separately.</p>
        </details>
        <label><input type="checkbox" checked={onlyRepeats} onChange={e=>setOnlyRepeats(e.target.checked)}/> Repeats only</label>
      </div>
      <div className="card">
        {visible.length === 0 ? (
          <div className="card-pad" style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
            {onlyRepeats?'No repeated errors yet.':'No error clusters found yet.'}
          </div>
        ) : (
          visible.map((cluster) => (
            <div key={cluster.projectId+cluster.fingerprint} className="cluster-card" style={{flexWrap:'wrap'}}>
              <div style={{ minWidth: 0, flex: '1 1 320px',overflowWrap:'anywhere' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
                  <span className="badge badge-neutral mono">{cluster.fingerprint}</span>
                  <span className={`badge badge-${cluster.severity}`}>
                    {cluster.severity.toUpperCase()}
                  </span>
                  {cluster.regression && <span className="badge badge-high">Regression</span>}
                  {cluster.unresolvedCount > 0 && (
                    <span className="badge badge-unresolved">
                      <AlertTriangle size={11} /> {cluster.unresolvedCount} open
                    </span>
                  )}
                  {cluster.count > 1 && (
                    <span className="badge badge-accent">
                      <Layers size={11} /> {cluster.count} occurrences
                    </span>
                  )}
                </div>

                <div style={{ fontWeight: 600, fontSize: 14.5, marginBottom: 3 }}>
                  {cluster.title}
                </div>
                <div className="mono" style={{ fontSize: 12, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {cluster.signature}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 6, display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <Globe size={12} /> {cluster.affectedBrowsers.join(', ')||'Unknown browser'}
                  </span>
                  <span>Pages: {cluster.affectedPages.join(', ')}</span>
                  <span>{cluster.pageSessions ? cluster.pageSessions+' page '+(cluster.pageSessions===1?'session':'sessions') : 'Session count unavailable'}</span>
                  {cluster.pageSessions>0 && cluster.untrackedCount>0 && <span>{cluster.untrackedCount} {cluster.untrackedCount===1?'report':'reports'} without session data</span>}
                  <span>First seen {formatRelativeTime(cluster.firstSeen)}</span>
                  <span>Latest: {formatRelativeTime(cluster.lastSeen)}</span>
                </div>
                <PriorityDetails cluster={cluster}/>
                {cluster.impact && <Impact cluster={cluster} save={saveImpact}/>}
                {cluster.count>1 && <details style={{marginTop:12}}>
                  <summary style={{cursor:'pointer'}}>View all {cluster.count} reports</summary>
                  <div style={{display:'flex',gap:6,flexWrap:'wrap',maxHeight:180,overflow:'auto',marginTop:8}}>
                    {cluster.bugIds.map(item=><button key={item.id} type="button" className="btn btn-sm" onClick={()=>onSelectBug(item.id)}>
                      {item.code} · {item.status.replace('_',' ')}
                    </button>)}
                  </div>
                </details>}
              </div>

              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onSelectBug(cluster.lead?.id||cluster.sampleBugId)}
              >
                Inspect {cluster.lead?.code||cluster.sampleBugCode}
                <ArrowRight size={13} />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
