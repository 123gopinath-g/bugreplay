import SiteSetup from './SiteSetup';
import {API_BASE} from '../api/client';
import React, { useState } from 'react';
import { Copy, Check, Chrome, Code2, Smartphone } from 'lucide-react';

export default function ExtensionGuideView({ activeProject, notify, onOrigin }) {
  const [copiedKey, setCopiedKey] = useState(false);

  const apiKey = activeProject?.apiKey || '';
  const api = new URL(API_BASE==='/api' && import.meta.env.DEV?'http://localhost:4000/api':API_BASE, window.location.origin);
  async function copy(text, setter, label) {
    try {
      await navigator.clipboard.writeText(text);
      setter(true);
      notify(`${label} copied`);
      setTimeout(() => setter(false), 1800);
    } catch {
      notify('Select and copy manually');
    }
  }

  return (
    <div>
      <div className="page-heading">
        <div>
          <h1>SDK &amp; Chrome Extension</h1>
          <p>Connect a website using the browser SDK or test with the Chrome extension.</p>
        </div>
      </div>

      {apiKey?<SiteSetup key={activeProject.id} project={activeProject} base={api} onOrigin={onOrigin}/>:<p>Create a project to get your website snippet.</p>}
      <div className="grid-2" style={{ marginBottom: 16 }}>
        <div className="card card-pad">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
            <Code2 size={18} color="var(--accent)" />
            <h2 style={{ margin: 0, fontSize: 16 }}>Developer tools</h2>
          </div>

          {apiKey&&<a className="btn btn-primary" target="_blank" rel="noreferrer" href={api.origin+'/check.html#'+encodeURIComponent(apiKey)}>Open checkout test ↗</a>}
          {apiKey&&<a className="btn" target="_blank" rel="noreferrer" href={api.origin+'/accuracy.html'}>Test five errors ↗</a>}
          <p>To name a safe action in replay, add <code>data-br-action="Buy now"</code> to the button. Other supported labels include Save, Sign in, Continue, Calculate total, Load catalog, Submit order and Apply coupon.</p>
          <p>Optional SDK setting <code>{'publicPaths: ["/orders"]'}</code> shows an approved same-origin route on failed requests. For direct GET calls to these paths, the SDK can also send the calling function name, filename, line and column for AutoFix. Only list public paths without personal data. Query strings stay hidden.</p>
          <div className="field-group">
            <label className="field-label">Public project key for reporting</label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input className="input mono" readOnly value={apiKey} />
              <button type="button" className="btn" onClick={() => copy(apiKey, setCopiedKey, 'API key')}>
                {copiedKey ? <Check size={14} /> : <Copy size={14} />}
              </button>
            </div>
          </div>

        </div>

        <div className="card card-pad">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
            <Chrome size={18} color="var(--info)" />
            <h2 style={{ margin: 0, fontSize: 16 }}>Chrome Extension (Manifest V3)</h2>
          </div>
          <ol style={{ paddingLeft: 18, color: 'var(--text-secondary)', fontSize: 13.5, display: 'flex', flexDirection: 'column', gap: 8, marginTop: 0 }}>
            <li>Open Chrome and navigate to <code className="mono">chrome://extensions</code>.</li>
            <li>Enable <strong>Developer mode</strong> in the top-right corner.</li>
            <li>Click <strong>Load unpacked</strong> and select the <code className="mono">bugreplay/extension/</code> folder.</li>
            <li>Click the BugReplay toolbar icon, enter your API key (<code className="mono">{apiKey.slice(0, 16)}…</code>), grant consent, and click <strong>Capture Bug</strong>.</li>
          </ol>

          <div className="callout info" style={{ marginTop: 14 }}>
            <Smartphone size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong>Android companion</strong><br />
              The Android Studio project is in frontend/android. Configure the server before installing it.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
