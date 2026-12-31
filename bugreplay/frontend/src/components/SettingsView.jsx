import PolicyLinks from "./PolicyLinks";
import {TouchControls} from '../feedback';
import React, { useEffect, useState } from 'react';
import { ShieldCheck, Database, Sparkles, Github, Trash2, RotateCcw } from 'lucide-react';
import Plans from './Plans';
import { api, bugApi } from '../api/client';

export default function SettingsView({ onReset, notify }) {
  const [settings, setSettings] = useState(null);
  const [check,setCheck]=useState('');
  async function testGemini(){
    setCheck('Checking…');
    try {setCheck((await api.post('/settings/test-gemini')).data.message);}
    catch(error){setCheck(error.response?.status===429?'Try again in a minute.':'Check your backend connection.');}
  }
  const [integrations, setIntegrations] = useState(null);


  useEffect(() => {
    bugApi
      .getSettings()
      .then((res) => {
        setSettings(res.settings);
        setIntegrations(res.integrations);
      })
      .catch(() => notify('Could not load settings', 'danger'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!settings) {
    return <div style={{ color: 'var(--text-muted)', padding: 24 }}>Loading settings...</div>;
  }

  return (
    <div>
      <div className="optionsGrid"><Plans/><TouchControls/></div>
      <PolicyLinks />
      <div className="page-heading">
        <div>
          <h1>Privacy, Security &amp; Integrations</h1>
          <p>These server settings are read-only.</p>
        </div>
      </div>

      <div className="grid-2">
        <div className="card card-pad">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <ShieldCheck size={17} color="var(--success)" />
            <h2 style={{ margin: 0, fontSize: 16 }}>Privacy &amp; Masking Rules</h2>
          </div>

          {[
            ['maskPasswords', 'Mask password fields', 'Replace passwords, secrets, and CVVs with [REDACTED]'],
            ['maskTokens', 'Mask JWTs & auth headers', 'Redact Bearer tokens, API keys, and cookies'],
            ['maskCards', 'Mask payment card numbers', 'Keep only last 4 digits (****-****-****-4242)'],
            ['maskEmails', 'Mask email addresses', 'Obfuscate local-part before storage'],
            ['requireConsent', 'Require user consent', 'Reject SDK capture payloads when consentGranted=false'],
            ['autoCluster', 'Automatic bug clustering', 'Group identical error signatures across sessions'],
          ].map(([key, title, desc]) => (
            <div key={key} className="toggle-row">
              <div>
                <div style={{ fontWeight: 500, fontSize: 13.5 }}>{title}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{desc}</div>
              </div>
              <label className="switch">
                <input type="checkbox" checked={Boolean(settings[key])} disabled readOnly />
                <span className="slider" />
              </label>
            </div>
          ))}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card card-pad">
            <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>Integration Status</h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <Database size={15} color="var(--accent)" /> Database
                </span>
                <span className="badge badge-resolved mono">
                  {integrations?.database === 'mongo' ? 'MongoDB + Mongoose' : 'Local JSON Store'}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <Sparkles size={15} color="var(--info)" /> Gemini AI API
                </span>
                <span className={`badge ${integrations?.geminiConfigured ? 'badge-resolved' : 'badge-medium'}`}>
                  {integrations?.geminiConfigured ? integrations.geminiModel : 'Local diagnosis'}
                </span>
              </div>
              <div>
                {integrations?.geminiConfigured ? <>
                  <button className="btn" disabled={check==='Checking…'} onClick={testGemini}>Test Gemini</button>
                  <p>Uses one API request with a sample error. Provider charges may apply.</p>
                  <p role="status">{check}</p>
                </> : <p>Local diagnosis is active. Add GEMINI_API_KEY in backend/.env and restart the backend to test Gemini.</p>}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <Github size={15} color="var(--text-secondary)" /> GitHub Issues
                </span>
                <span className={`badge ${integrations?.githubConfigured ? 'badge-resolved' : 'badge-medium'}`}>
                  {integrations?.githubConfigured ? 'Live API Ready' : 'Markdown / Simulated'}
                </span>
              </div>
            </div>
            <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 12, marginBottom: 0 }}>
              Configure <code className="mono">MONGODB_URI</code>, <code className="mono">GEMINI_API_KEY</code>, or <code className="mono">GITHUB_TOKEN</code> inside <code className="mono">backend/.env</code> to switch to live services.
            </p>
          </div>

        </div>
      </div>
    </div>
  );
}
