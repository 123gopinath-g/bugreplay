const AutoFix = React.lazy(() => import('./AutoFix'));
import React, { useState } from 'react';
import LiveCheck from './LiveCheck';
import {
  ArrowLeft,
  Sparkles,
  TestTube2,
  Github,
  CheckCircle2,
  Copy,
  Check,
  Download,
  Terminal,
  Network,
  ShieldCheck,
  Trash2,
  RefreshCw,
  Wrench,
  AlertTriangle,
} from 'lucide-react';
import SessionReplayPlayer from './SessionReplayPlayer';
import GitHubIssueModal from './GitHubIssueModal';
import { bugApi } from '../api/client';
import { formatRelativeTime } from '../utils/captureSdk';

export default function BugDetailView({ checkOrigin, reports, previous, openPrevious, autoPlay, bug, defaultRepo, onBack, onUpdated, onDeleted, notify }) {
  const [currentMs, setCurrentMs] = useState(0);
  const [inspectorTab, setInspectorTab] = useState('console');
  const [analyzing, setAnalyzing] = useState(false);
  const [regenTest, setRegenTest] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [showGithubModal, setShowGithubModal] = useState(false);
  const [verifyNote, setVerifyNote] = useState(bug.verificationNotes || '');
  const [savingStatus, setSavingStatus] = useState(false);

  const ai = bug.aiDiagnosis || {};
  const src=bug.source||{};
  const pw = bug.playwrightTest || {};

  const steps = [
    { label: '1. Capture', done: true },
    { label: '2. Replay', done: bug.sessionReplayAvailable },
    { label: '3. Diagnosis', done: Boolean(ai.summary) },
    { label: '4. Test Case', done: Boolean(pw.code) },
    { label: '5. Suggested Fix', done: Boolean(ai.suggestedFix) },
    { label: '6. Verify Fix', done: bug.status === 'verified', active: bug.status === 'resolved' },
  ];

  async function handleAnalyze() {
    setAnalyzing(true);
    try {
      const res = await bugApi.analyzeBug(bug.id);
      onUpdated(res.bug);
      notify(`Diagnosis updated (${res.diagnosis.provider})`);
    } catch (err) {
      notify(err.response?.data?.error || 'AI diagnosis failed', 'danger');
    } finally {
      setAnalyzing(false);
    }
  }

  async function handleRegenerateTest() {
    setRegenTest(true);
    try {
      const res = await bugApi.generatePlaywright(bug.id, window.location.origin);
      onUpdated(res.bug);
      notify(`Regenerated ${res.playwrightTest.filename}`);
    } catch (err) {
      notify(err.response?.data?.error || 'Could not regenerate Playwright script', 'danger');
    } finally {
      setRegenTest(false);
    }
  }

  async function handleStatusChange(nextStatus) {
    setSavingStatus(true);
    try {
      const res = await bugApi.updateBug(bug.id, { status: nextStatus, verificationNotes: verifyNote });
      onUpdated(res.bug);
      notify(`${bug.code} marked as ${nextStatus.replace('_', ' ')}`);
    } catch (err) {
      notify(err.response?.data?.error || 'Could not update status', 'danger');
    } finally {
      setSavingStatus(false);
    }
  }

  async function handleDelete() {
    if (!window.confirm(`Delete ${bug.code} permanently?`)) return;
    await bugApi.deleteBug(bug.id);
    notify(`Deleted ${bug.code}`);
    onDeleted(bug.id);
  }

  async function copyText(text, setFlag, label) {
    try {
      await navigator.clipboard.writeText(text);
      setFlag(true);
      notify(`${label} copied`);
      setTimeout(() => setFlag(false), 1800);
    } catch {
      notify('Could not access clipboard');
    }
  }

  function downloadSpec() {
    const blob = new Blob([pw.code || ''], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = pw.filename || `${bug.code.toLowerCase()}.spec.ts`;
    a.click();
    URL.revokeObjectURL(url);
    notify(`Downloaded ${pw.filename}`);
  }

  return (
    <div>
      {/* Top Action Bar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
        <button type="button" className="btn btn-sm" onClick={onBack}>
          <ArrowLeft size={14} /> Back to bugs
        </button>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-sm" onClick={handleAnalyze} disabled={analyzing}>
            <Sparkles size={14} /> {analyzing ? 'Analyzing...' : 'Re-run diagnosis'}
          </button>
          <button type="button" className="btn btn-sm" onClick={() => setShowGithubModal(true)}>
            <Github size={14} /> {bug.githubIssue ? `Issue #${bug.githubIssue.issueNumber}` : 'Create GitHub Issue'}
          </button>
          <button type="button" className="btn btn-sm btn-danger" onClick={handleDelete} title="Delete bug report">
            <Trash2 size={14} />
          </button>
        </div>
      </div>

      {bug.regressionOf && <RegressionHistory previous={previous} open={openPrevious}/>}
      {bug.resolvedBy && <p>Resolved by <strong>{bug.resolvedBy.name}</strong> · {new Date(bug.closedAt).toLocaleString()}</p>}
      {/* Header Card */}
      <div className="card card-pad" style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
              <span className="mono" style={{ fontWeight: 700, color: 'var(--accent)', fontSize: 13 }}>{bug.code}</span>
              <span className={`badge badge-${bug.severity}`}>{bug.severity.toUpperCase()} PRIORITY</span>
              <span className={`badge badge-${bug.status}`}>{bug.status.replace('_', ' ').toUpperCase()}</span>
              {bug.fingerprint && <span className="badge badge-neutral mono">{bug.fingerprint}</span>}
              {bug.privacyMasked && (
                <span className="badge badge-accent">
                  <ShieldCheck size={11} /> Privacy Masked
                </span>
              )}
            </div>
            <h1 style={{ margin: '0 0 6px', fontSize: 22, letterSpacing: '-0.02em' }}>{bug.title}</h1>
            <div style={{ color: 'var(--text-secondary)', fontSize: 13 }}>
              {bug.environment?.browser||'Browser unknown'} · {bug.environment?.os||'OS unknown'} · {bug.environment?.viewport} | Page: <code className="mono">{bug.page}</code> | Captured {formatRelativeTime(bug.createdAt)}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {['unresolved', 'in_progress', 'resolved', 'verified'].map((st) => (
              <button
                key={st}
                type="button"
                className={`btn btn-sm ${bug.status === st ? 'btn-primary' : ''}`}
                disabled={savingStatus || bug.status === st}
                onClick={() => handleStatusChange(st)}
              >
                {st === 'verified' && <CheckCircle2 size={13} />}
                {st.replace('_', ' ')}
              </button>
            ))}
          </div>
        </div>

        {(bug.failedRequest || bug.errorMessage) && (
          <div style={{ marginTop: 14 }}>
            <span className="error-line" style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",display:"block"}}>
              {bug.failedRequest
                ? `${bug.failedRequest.method} ${bug.failedRequest.url} ${bug.failedRequest.status} - ${bug.failedRequest.statusText || 'Error'} (${bug.failedRequest.durationMs || 0}ms)`
                : bug.errorMessage}
            </span>
          </div>
        )}
        {src.kind && <section className="sourceProof">
          <h3>{src.kind==='promise'?'Unhandled promise rejection':'Browser exception'}</h3>
          <div>
            <span>Source<code>{src.file||'Unavailable'}{src.line?':'+src.line:''}{src.column?':'+src.column:''}</code></span>
            <span>Function<code>{src.fn?src.fn+'()':'Unavailable'}</code></span>
            <span>Property<code>{src.property||'Unavailable'}</code></span>
            <span>Likely variable<code>{src.variable||'Unknown'}</code></span>
          </div>
          {src.variable&&<p>Inferred from an inline expression. Runtime variable values were not recorded.</p>}
        </section>}
      </div>

      {/* 6-Stage Proposal Differentiation Workflow Bar */}
      <div className="workflow-bar">
        {steps.map((s) => (
          <div key={s.label} className={`workflow-step ${s.done ? 'done' : s.active ? 'active' : ''}`}>
            <CheckCircle2 size={14} style={{ flexShrink: 0, opacity: s.done ? 1 : 0.35 }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.label}</span>
          </div>
        ))}
      </div>

      {/* Main Split Workspace */}
      <div className="detail-grid">
        {/* LEFT COLUMN: Replay + Inspector + Playwright */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card card-pad">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>Session Replay</h2>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {bug.interactions?.length||0} {bug.interactions?.length===1?'interaction':'interactions'} captured
              </span>
            </div>
            <SessionReplayPlayer autoPlay={autoPlay} bug={bug} currentMs={currentMs} onTimeChange={setCurrentMs} />
          </div>

          {/* Console & Network Inspector synced to replay timestamp */}
          <div className="card" style={{ overflow: 'hidden' }}>
            <div className="tabs">
              <button type="button" className={`tab-btn ${inspectorTab === 'console' ? 'active' : ''}`} onClick={() => setInspectorTab('console')}>
                <Terminal size={14} /> Console ({(bug.consoleLogs || []).length})
              </button>
              <button type="button" className={`tab-btn ${inspectorTab === 'network' ? 'active' : ''}`} onClick={() => setInspectorTab('network')}>
                <Network size={14} /> Network ({(bug.networkLogs || []).length})
              </button>
              <button type="button" className={`tab-btn ${inspectorTab === 'trace' ? 'active' : ''}`} onClick={() => setInspectorTab('trace')}>
                Stack &amp; Payload
              </button>
            </div>

            {inspectorTab === 'console' && (
              <div className="log-list">
                {(bug.consoleLogs || []).length === 0 ? (
                  <div style={{ padding: 16, color: 'var(--text-muted)' }}>No console logs captured.</div>
                ) : (
                  (bug.consoleLogs || []).map((log, i) => {
                    const active = Math.abs(currentMs - (log.timestampMs || 0)) < 900;
                    const color =
                      log.level === 'error' ? 'var(--danger)' : log.level === 'warn' ? 'var(--warning)' : 'var(--text-secondary)';
                    return (
                      <div
                        key={i}
                        className={`log-row ${active ? 'active-moment' : ''}`}
                        onClick={() => setCurrentMs(log.timestampMs || 0)}
                        style={{ cursor: 'pointer' }}
                      >
                        <span className="log-time">{((log.timestampMs || 0) / 1000).toFixed(1)}s</span>
                        <span className={`badge badge-${log.level === 'error' ? 'high' : log.level === 'warn' ? 'medium' : 'neutral'}`} style={{ fontSize: 10 }}>
                          {log.level}
                        </span>
                        <span style={{ color, wordBreak: 'break-word' }}>{log.message}</span>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {inspectorTab === 'network' && (
              <div className="log-list">
                {(bug.networkLogs || []).length === 0 ? (
                  <div style={{ padding: 16, color: 'var(--text-muted)' }}>No network entries recorded.</div>
                ) : (
                  (bug.networkLogs || []).map((net, i) => {
                    const isErr = net.status >= 400 || net.status === 0;
                    const active = Math.abs(currentMs - (net.timestampMs || 0)) < 1000;
                    return (
                      <div
                        key={i}
                        className={`log-row ${active ? 'active-moment' : ''}`}
                        onClick={() => setCurrentMs(net.timestampMs || 0)}
                        style={{ cursor: 'pointer' }}
                      >
                        <span className="log-time">{((net.timestampMs || 0) / 1000).toFixed(1)}s</span>
                        <span className={`badge ${isErr ? 'badge-high' : 'badge-resolved'}`} style={{ fontSize: 10 }}>
                          {net.status || 'CORS'}
                        </span>
                        <span style={{ fontWeight: 600 }}>{net.method}</span>
                        <span style={{ flex: 1, color: isErr ? 'var(--danger)' : 'var(--text-primary)', wordBreak: 'break-all' }}>{net.url}</span>
                        <span style={{ color: 'var(--text-muted)' }}>{net.durationMs}ms</span>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {inspectorTab === 'trace' && (
              <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div>
                  <div className="field-label">Stack Trace</div>
                  <pre className="code-block">{bug.stackTrace || 'No stack trace captured.'}</pre>
                </div>
                {bug.failedRequest?.payload && (
                  <div>
                    <div className="field-label">Sanitized Request Payload</div>
                    <pre className="code-block">{JSON.stringify(bug.failedRequest.payload, null, 2)}</pre>
                  </div>
                )}
                {bug.failedRequest?.responseBody && (
                  <div>
                    <div className="field-label">Server Response Body</div>
                    <pre className="code-block">{JSON.stringify(bug.failedRequest.responseBody, null, 2)}</pre>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Candidate Playwright Test Generator */}
          <div className="card card-pad">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <TestTube2 size={17} color="var(--warning)" />
                <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>Candidate Playwright Test</h2>
                <span className="badge badge-neutral mono">{pw.filename || 'reproduce.spec.ts'}</span>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="btn btn-sm" onClick={handleRegenerateTest} disabled={regenTest}>
                  <RefreshCw size={13} /> Regenerate
                </button>
                <button type="button" className="btn btn-sm" onClick={() => copyText(pw.code || '', setCopiedCode, 'Playwright test')}>
                  {copiedCode ? <Check size={13} /> : <Copy size={13} />} {copiedCode ? 'Copied' : 'Copy'}
                </button>
                <button type="button" className="btn btn-sm btn-primary" onClick={downloadSpec}>
                  <Download size={13} /> .spec.ts
                </button>
              </div>
            </div>

            <pre className="code-block" style={{ maxHeight: 300, overflowY: 'auto' }}>{pw.code || '// Click Regenerate to build test script.'}</pre>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 10, padding: '8px 12px', borderRadius: 8, background: 'var(--bg-elevated)', border: '1px solid var(--border)', fontSize: 12 }}>
              <span className="mono" style={{ color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                $ {pw.runCommand || `npx playwright test tests/${bug.code.toLowerCase()}.spec.ts`}
              </span>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => copyText(pw.runCommand || '', setCopiedCmd, 'Run command')}
              >
                {copiedCmd ? <Check size={12} /> : <Copy size={12} />}
              </button>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: AI Diagnosis + Suggested Fix + Verify Fix */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card card-pad">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Sparkles size={17} color="var(--info)" />
                <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>{ai.geminiNote?'Evidence + Gemini':ai.provider?.startsWith('gemini:')?'Gemini diagnosis':'Local diagnosis'}</h2>
              </div>
              <span className="badge badge-low mono">{ai.confidence || 'Medium'} confidence</span>
            </div>

            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 10 }}>
              Category: <strong style={{ color: 'var(--text-primary)' }}>{ai.category || 'Diagnostic Analysis'}</strong> · Engine: <code className="mono">{ai.provider || 'heuristic-engine'}</code>
            </div>

            <p style={{ margin: '0 0 12px', fontSize: 14, fontWeight: 500 }}>
              {ai.providerNote && <small style={{display:'block',color:'var(--text-secondary)',marginBottom:8}}>{ai.providerNote}</small>}
              {ai.summary || 'Run AI diagnosis to generate root cause hypothesis.'}
            </p>

            <div style={{ marginBottom: 14 }}>
              <div className="field-label">Possible Root Cause</div>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                {ai.possibleCause}
              </div>
            </div>

            <div style={{ marginBottom: 14 }}>
              <div className="field-label">Reproduction Steps</div>
              <ol style={{ margin: 0, paddingLeft: 18, color: 'var(--text-secondary)', fontSize: 13, display: 'flex', flexDirection: 'column', gap: 5 }}>
                {(ai.reproductionSteps || []).map((step, idx) => (
                  <li key={idx}>{step}</li>
                ))}
              </ol>
            </div>

            <div className="callout warning" style={{ fontSize: 11.5 }}>
              <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{ai.disclaimer || 'AI suggestions and generated tests require developer review. Session replay does not guarantee exact reproduction of backend state.'}</span>
            </div>
          </div>

          {/* Suggested Fix */}
          <div className="card card-pad">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              <Wrench size={16} color="var(--accent)" />
              <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>Suggested Fix</h2>
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)', whiteSpace: 'pre-line', marginBottom: 12 }}>
              {ai.suggestedFix}
            </div>
            {ai.verification && <p><strong>How to verify</strong><br />{ai.verification}</p>}
            {ai.geminiNote && <p><strong>Gemini suggestion · unverified</strong><br />{ai.geminiNote}</p>}
            {ai.codeSnippet && <pre className="code-block">{ai.codeSnippet}</pre>}
          </div>

          <React.Suspense fallback={null}><AutoFix key={bug.id} bug={bug} defaultRepo={defaultRepo}/></React.Suspense>
          <LiveCheck bug={bug} origin={checkOrigin} reports={reports} open={openPrevious} onUpdated={onUpdated}/>
          {/* Verify Fix */}
          <div className="card card-pad">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              <CheckCircle2 size={16} color="var(--success)" />
              <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>Verify Fix</h2>
            </div>
            <div className="field-group">
              <label className="field-label" htmlFor="verify-notes">Verification notes (commit SHA, test run result)</label>
              <textarea
                id="verify-notes"
                rows={3}
                className="textarea"
                value={verifyNote}
                onChange={(e) => setVerifyNote(e.target.value)}
                placeholder="e.g., Added taxRate null check in checkout.js; Playwright bug-024.spec.ts passes."
              />
            </div>
            <button
              type="button"
              className="btn btn-primary"
              style={{ width: '100%' }}
              disabled={savingStatus}
              onClick={() => handleStatusChange('verified')}
            >
              <CheckCircle2 size={15} /> Mark Fix Verified
            </button>
          </div>
        </div>
      </div>

      {showGithubModal && (
        <GitHubIssueModal
          bug={bug}
          defaultRepo={defaultRepo}
          onClose={() => setShowGithubModal(false)}
          onCreated={(updatedBug) => onUpdated(updatedBug)}
          notify={notify}
        />
      )}
    </div>
  );
}

export function RegressionHistory({previous,open}) {
  const diagnosis=previous?.aiDiagnosis;
  return <section className="card card-pad" style={{marginBottom:16,overflowWrap:'anywhere'}}>
    <span className="badge badge-high">Regression</span>
    <h2 style={{fontSize:18}}>A previously closed error returned</h2>
    <p>BugReplay matched the error to a closed group in this project. Review the earlier fix and repeat its verification steps to check whether the cause is the same.</p>
    {previous ? <>
      <strong>{previous.code} · {previous.status.replace('_',' ')}{previous.closedAt?' · Closed '+formatRelativeTime(previous.closedAt):''}</strong>
      {diagnosis?.summary && <p><strong>Previous diagnosis</strong><br/>{diagnosis.summary}</p>}
      {diagnosis?.suggestedFix && <p><strong>Earlier suggestion</strong><br/>{diagnosis.suggestedFix}</p>}
      {typeof previous.verificationNotes==='string' && previous.verificationNotes && <p style={{whiteSpace:'pre-wrap'}}><strong>Verification notes</strong><br/>{previous.verificationNotes}</p>}
      <button type="button" className="btn btn-sm" onClick={()=>open(previous.id)}>Review {previous.code} and fix history</button>
    </> : <p>Earlier report unavailable. It may have been removed or may still be loading.</p>}
  </section>;
}
