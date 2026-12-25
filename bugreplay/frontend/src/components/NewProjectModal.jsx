import React, { useState } from 'react';
import { FolderPlus, X } from 'lucide-react';
import { bugApi } from '../api/client';

export default function NewProjectModal({ onClose, onCreated, notify }) {
  const [name, setName] = useState('');
  const [environment, setEnvironment] = useState('production');
  const [repoUrl, setRepoUrl] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      const res = await bugApi.createProject({ name, environment, repoUrl });
      onCreated(res.project);
      notify(`Project "${res.project.name}" created with API key`);
      onClose();
    } catch (err) {
      notify(err.response?.data?.error || 'Could not create project', 'danger');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FolderPlus size={18} /> New Project
          </h2>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="field-group">
              <label className="field-label" htmlFor="proj-name">Project name</label>
              <input id="proj-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Customer Portal" required />
            </div>
            <div className="field-group">
              <label className="field-label" htmlFor="proj-env">Environment</label>
              <select id="proj-env" className="select" value={environment} onChange={(e) => setEnvironment(e.target.value)}>
                <option value="production">Production</option>
                <option value="staging">Staging</option>
                <option value="development">Development</option>
              </select>
            </div>
            <div className="field-group">
              <label className="field-label" htmlFor="proj-repo">GitHub repository (optional)</label>
              <input id="proj-repo" className="input mono" value={repoUrl} onChange={(e) => setRepoUrl(e.target.value)} placeholder="owner/repo" />
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Creating...' : 'Create Project'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
