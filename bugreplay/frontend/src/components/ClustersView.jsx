import React from 'react';
import { Layers, ArrowRight, Globe, AlertTriangle } from 'lucide-react';
import { formatRelativeTime } from '../utils/captureSdk';

export default function ClustersView({ clusters, onSelectBug }) {
  return (
    <div>
      <div className="page-heading">
        <div>
          <h1>Bug Clusters</h1>
          <p>Similar errors automatically grouped by normalized message, endpoint, and route fingerprint.</p>
        </div>
        <span className="badge badge-neutral mono">{clusters.length} unique groups</span>
      </div>

      <div className="card">
        {clusters.length === 0 ? (
          <div className="card-pad" style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
            No error clusters found yet.
          </div>
        ) : (
          clusters.map((cluster) => (
            <div key={cluster.fingerprint} className="cluster-card">
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
                  <span className="badge badge-neutral mono">{cluster.fingerprint}</span>
                  <span className={`badge badge-${cluster.severity}`}>
                    {cluster.severity.toUpperCase()}
                  </span>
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
                    <Globe size={12} /> {cluster.affectedBrowsers.join(', ')}
                  </span>
                  <span>Pages: {cluster.affectedPages.join(', ')}</span>
                  <span>Latest: {formatRelativeTime(cluster.lastSeen)}</span>
                </div>
              </div>

              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onSelectBug(cluster.sampleBugId)}
              >
                Inspect {cluster.sampleBugCode}
                <ArrowRight size={13} />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
