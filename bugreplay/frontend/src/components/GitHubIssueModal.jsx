import React, { useEffect, useState } from 'react';
import { Github, X, Copy, Check, ExternalLink } from 'lucide-react';
import { bugApi } from '../api/client';

export default function GitHubIssueModal({ bug, defaultRepo, onClose, onCreated, notify }) {
  const [repo, setRepo] = useState(defaultRepo || 'gfornex/web-store');
  const [labels, setLabels] = useState('bug, bugreplay');
  const [markdown, setMarkdown] = useState('');
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    bugApi
      .getGitHubMarkdown(bug.id)
      .then((res) => setMarkdown(res.markdown))
      .catch(() => setMarkdown(`## ${bug.code}: ${bug.title}\n\n${bug.errorMessage || ''}`))
      .finally(() => setLoading(false));
  }, [bug]);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(markdown);
      setCopied(true);
      notify('GitHub issue Markdown copied');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      notify('Select and copy Markdown manually');
    }
  }

  async function handleCreate() {
    setCreating(true);
    try {
      const labelList = labels.split(',').map((s) => s.trim()).filter(Boolean);
      const res = await bugApi.createGitHubIssue(bug.id, { repo, labels: labelList });
      onCreated(res.bug, res.issue);
      notify(res.issue.mode === 'live' ? `Created GitHub issue #${res.issue.issueNumber}` : `Preview issue #${res.issue.issueNumber} created (configure GITHUB_TOKEN for live API)`);
      onClose();
    } catch (err) {
      notify(err.response?.data?.error || 'Failed to create GitHub issue', 'danger');
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Github size={18} /> Convert {bug.code} to GitHub Issue
          </h2>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <div className="grid-2">
            <div className="field-group">
              <label className="field-label" htmlFor="gh-repo">Target repository (owner/repo)</label>
              <input id="gh-repo" className="input mono" value={repo} onChange={(e) => setRepo(e.target.value)} />
            </div>
            <div className="field-group">
              <label className="field-label" htmlFor="gh-labels">Labels (comma-separated)</label>
              <input id="gh-labels" className="input" value={labels} onChange={(e) => setLabels(e.target.value)} />
            </div>
          </div>

          <div className="field-group">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <label className="field-label" style={{ marginBottom: 0 }}>Formatted Issue Body (Markdown)</label>
              <button type="button" className="btn btn-sm" onClick={handleCopy}>
                {copied ? <Check size={13} /> : <Copy size={13} />}
                {copied ? 'Copied' : 'Copy Markdown'}
              </button>
            </div>
            {loading ? (
              <div style={{ color: 'var(--text-muted)', padding: 12 }}>Generating issue preview...</div>
            ) : (
              <pre className="code-block" style={{ maxHeight: 280, overflowY: 'auto' }}>{markdown}</pre>
            )}
          </div>

          {bug.githubIssue && (
            <div className="callout info">
              <ExternalLink size={15} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>
                Existing issue: <strong>#{bug.githubIssue.issueNumber}</strong> on <code className="mono">{bug.githubIssue.repo}</code> ({bug.githubIssue.mode} mode)
              </span>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={handleCreate} disabled={creating}>
            <Github size={14} />
            {creating ? 'Submitting...' : 'Create GitHub Issue'}
          </button>
        </div>
      </div>
    </div>
  );
}
