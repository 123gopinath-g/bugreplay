import React, { useState } from 'react';
import { Radio, ShieldCheck, AlertOctagon, CheckCircle2, Bug, ArrowRight } from 'lucide-react';
import { api, bugApi } from '../api/client';
import { detectBrowser, detectOS, maskPreviewValue } from '../utils/captureSdk';

/**
 * Interactive "Target App" Sandbox inside BugReplay.
 * Lets developers experience real end-to-end capture in VS Code:
 *  1. Toggle consent & privacy masking
 *  2. Fill sensitive fields (masked BEFORE leaving browser!)
 *  3. Trigger real failing HTTP calls (500/401/404) or uncaught JS TypeError
 *  4. Automatically ingest into BugReplay -> cluster -> AI diagnose -> Playwright test!
 */
export default function CaptureSandbox({ activeProject, onBugCaptured, notify }) {
  const [consent, setConsent] = useState(true);
  const [simulateFixed, setSimulateFixed] = useState(false);
  const [email, setEmail] = useState('customer@gfornex.dev');
  const [cardNumber, setCardNumber] = useState('4242 4242 4242 4242');
  const [password, setPassword] = useState('hunter2secret');
  const [busy, setBusy] = useState(false);
  const [lastResult, setLastResult] = useState(null);
  const [events, setEvents] = useState([
    { time: '0.2s', text: 'Sandbox loaded /checkout (BugReplay capture hook ready)' },
  ]);

  const startTs = React.useRef(Date.now());
  const addEvent = (text) => {
    const t = `${((Date.now() - startTs.current) / 1000).toFixed(1)}s`;
    setEvents((prev) => [...prev.slice(-8), { time: t, text }]);
  };

  async function captureBugReport({ title, page, errorMessage, failedRequest, consoleLogs, networkLogs, interactions, severity }) {
    if (!consent) {
      notify('Consent is disabled — BugReplay blocked diagnostic capture per privacy policy.', 'danger');
      addEvent('Capture blocked: user consent is OFF');
      return;
    }

    const payload = {
      title,
      page,
      severity,
      errorMessage,
      stackTrace: `${errorMessage}\n    at handleAction (CaptureSandbox.jsx:58:15)\n    at onClick (react-dom.development.js:1864)`,
      environment: {
        browser: detectBrowser(),
        os: detectOS(),
        viewport: `${window.innerWidth}x${window.innerHeight}`,
        userAgent: navigator.userAgent,
        appVersion: 'v1.4.2-sandbox',
      },
      failedRequest,
      consoleLogs,
      networkLogs,
      interactions,
      rrwebEvents: [
        { type: 4, timestamp: Date.now() - 4000, data: { href: window.location.origin + page } },
        { type: 2, timestamp: Date.now() - 3200, data: { node: 'checkout-form-snapshot' } },
        { type: 3, timestamp: Date.now() - 800, data: { source: 2, x: 58, y: 74 } },
      ],
      replayDurationMs: 7000,
      consentGranted: consent,
      reporter: 'Live Capture Sandbox',
    };

    if (!activeProject) return notify('Create a project first.', 'danger');
    let receipt;
    try { receipt = await bugApi.ingestBug(payload, activeProject.apiKey); }
    catch (err) { return notify(err.response?.data?.error || 'Report failed', 'danger'); }
    const res = await bugApi.getBug(receipt.bug.id);
    setLastResult(res.bug);
    onBugCaptured(res.bug);
    notify(`Captured ${res.bug.code} with privacy masking + AI diagnosis!`);
  }

  async function triggerCheckout(e) {
    e.preventDefault();
    setBusy(true);
    addEvent(`Clicked "Place Order" (simulateFixed=${simulateFixed})`);
    const t0 = Date.now();
    try {
      const url = simulateFixed ? '/demo/checkout?fixed=true' : '/demo/checkout';
      const resp = await api.post(url, {
        email: maskPreviewValue('email', email),
        cardNumber: maskPreviewValue('card', cardNumber),
        password: maskPreviewValue('password', password),
        total: 2499,
      });
      addEvent(`✓ 200 OK — Order ${resp.data.orderId} confirmed!`);
      notify(`Fix verified! Backend returned 200 OK (${resp.data.orderId})`);
    } catch (err) {
      const duration = Date.now() - t0;
      const status = err.response?.status || 500;
      const errMsg = `POST /api/demo/checkout ${status} - ${err.response?.data?.error || 'Internal Server Error'}`;
      addEvent(`✕ ${errMsg}`);
      await captureBugReport({
        title: 'Checkout button not responding (Live Sandbox)',
        page: '/checkout',
        severity: 'high',
        errorMessage: errMsg,
        failedRequest: {
          method: 'POST',
          url: '/api/demo/checkout',
          status,
          statusText: err.response?.statusText || 'Internal Server Error',
          durationMs: duration,
          payload: { email, cardNumber, password, total: 2499 }, // intentionally raw so backend proves masking!
          responseBody: err.response?.data || { error: 'Server error' },
        },
        consoleLogs: [
          { level: 'info', message: '[BugReplay] Recording started with privacy masking ON', timestampMs: 250 },
          { level: 'error', message: errMsg, timestampMs: 4200 },
        ],
        networkLogs: [
          { method: 'GET', url: '/api/health', status: 200, durationMs: 42, timestampMs: 600 },
          { method: 'POST', url: '/api/demo/checkout', status, durationMs: duration, timestampMs: 4000 },
        ],
        interactions: [
          { type: 'navigate', target: '/checkout', selector: 'window', x: 50, y: 12, timestampMs: 250 },
          { type: 'input', target: 'Email', selector: '#sb-email', value: email, x: 40, y: 36, timestampMs: 1400 },
          { type: 'input', target: 'Card Number', selector: '#sb-card', value: cardNumber, x: 40, y: 54, timestampMs: 2600 },
          { type: 'click', target: 'Place Order', selector: '#sb-checkout-btn', x: 58, y: 78, timestampMs: 3900 },
        ],
      });
    } finally {
      setBusy(false);
    }
  }

  async function triggerAuth401() {
    setBusy(true);
    addEvent('Triggered GET /api/demo/auth-check');
    try {
      await api.get('/demo/auth-check');
    } catch (err) {
      const msg = 'GET /api/demo/auth-check 401 - TokenExpiredError: jwt expired';
      addEvent(`✕ ${msg}`);
      await captureBugReport({
        title: 'JWT expired while saving workspace settings',
        page: '/settings/billing',
        severity: 'high',
        errorMessage: msg,
        failedRequest: {
          method: 'GET',
          url: '/api/demo/auth-check',
          status: 401,
          statusText: 'Unauthorized',
          durationMs: 65,
          responseBody: err.response?.data,
        },
        consoleLogs: [
          { level: 'warn', message: 'Access token expired 120s ago', timestampMs: 1800 },
          { level: 'error', message: msg, timestampMs: 2900 },
        ],
        networkLogs: [{ method: 'GET', url: '/api/demo/auth-check', status: 401, durationMs: 65, timestampMs: 2800 }],
        interactions: [
          { type: 'navigate', target: '/settings/billing', selector: 'window', x: 45, y: 14, timestampMs: 300 },
          { type: 'click', target: 'Test 401 Error', selector: '#sb-401-btn', x: 52, y: 66, timestampMs: 2700 },
        ],
      });
    } finally {
      setBusy(false);
    }
  }

  async function triggerTypeError() {
    setBusy(true);
    const msg = "TypeError: Cannot read properties of undefined (reading 'discountPercent')";
    addEvent(`✕ ${msg}`);
    try {
      await captureBugReport({
        title: 'Uncaught TypeError applying promo code',
        page: '/cart',
        severity: 'medium',
        errorMessage: msg,
        failedRequest: null,
        consoleLogs: [
          { level: 'log', message: 'Promo code submitted: GFORNEX20', timestampMs: 1900 },
          { level: 'error', message: msg, timestampMs: 2600 },
        ],
        networkLogs: [{ method: 'GET', url: '/api/cart', status: 200, durationMs: 88, timestampMs: 500 }],
        interactions: [
          { type: 'navigate', target: '/cart', selector: 'window', x: 48, y: 15, timestampMs: 250 },
          { type: 'click', target: 'Trigger TypeError', selector: '#sb-typeerr-btn', x: 64, y: 64, timestampMs: 2500 },
        ],
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="page-heading">
        <div>
          <h1>Live Capture Sandbox</h1>
          <p>Trigger real API failures and JS exceptions to watch BugReplay mask secrets, capture diagnostics, cluster errors, and generate AI diagnoses + Playwright tests.</p>
        </div>
        <span className="badge badge-accent">
          <Radio size={12} /> Connected to {activeProject?.name || 'Project'}
        </span>
      </div>

      <div className="grid-2">
        {/* Simulated Target App Form */}
        <div className="card card-pad">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <h2 style={{ margin: 0, fontSize: 16 }}>Demo Store Checkout Page</h2>
            <span className="badge badge-neutral mono">/checkout</span>
          </div>

          <form onSubmit={triggerCheckout}>
            <div className="field-group">
              <label className="field-label" htmlFor="sb-email">Customer Email (auto-masked)</label>
              <input id="sb-email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="field-group">
              <label className="field-label" htmlFor="sb-card">Payment Card (auto-masked)</label>
              <input id="sb-card" className="input mono" value={cardNumber} onChange={(e) => setCardNumber(e.target.value)} />
            </div>
            <div className="field-group">
              <label className="field-label" htmlFor="sb-pass">Account Password (always redacted)</label>
              <input id="sb-pass" type="password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>

            <div style={{ padding: '10px 12px', borderRadius: 8, background: 'var(--bg-elevated)', border: '1px solid var(--border)', marginBottom: 16 }}>
              <div className="toggle-row" style={{ padding: '4px 0', borderBottom: '1px solid var(--border)' }}>
                <span style={{ fontSize: 13 }}>User Diagnostic Consent</span>
                <label className="switch">
                  <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                  <span className="slider" />
                </label>
              </div>
              <div className="toggle-row" style={{ padding: '8px 0 2px', borderBottom: 'none' }}>
                <span style={{ fontSize: 13 }}>Simulate Fixed Backend (<code className="mono">?fixed=true</code>)</span>
                <label className="switch">
                  <input type="checkbox" checked={simulateFixed} onChange={(e) => setSimulateFixed(e.target.checked)} />
                  <span className="slider" />
                </label>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button id="sb-checkout-btn" type="submit" className={`btn ${simulateFixed ? 'btn-primary' : 'btn-danger'}`} disabled={busy}>
                {simulateFixed ? <CheckCircle2 size={15} /> : <AlertOctagon size={15} />}
                {busy ? 'Sending...' : simulateFixed ? 'Place Order (Verify 200 OK Fix)' : 'Place Order (Trigger Real 500 Error)'}
              </button>
              <div style={{ display: 'flex', gap: 8 }}>
                <button id="sb-401-btn" type="button" className="btn btn-sm" style={{ flex: 1 }} onClick={triggerAuth401} disabled={busy}>
                  Trigger 401 JWT Error
                </button>
                <button id="sb-typeerr-btn" type="button" className="btn btn-sm" style={{ flex: 1 }} onClick={triggerTypeError} disabled={busy}>
                  Trigger JS TypeError
                </button>
              </div>
            </div>
          </form>
        </div>

        {/* Live Privacy Preview & Capture Stream */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card card-pad">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              <ShieldCheck size={16} color="var(--success)" />
              <h2 style={{ margin: 0, fontSize: 15 }}>Before-Capture Privacy Masking Preview</h2>
            </div>
            <pre className="code-block">
{JSON.stringify(
  {
    email: maskPreviewValue('email', email),
    cardNumber: maskPreviewValue('card', cardNumber),
    password: maskPreviewValue('password', password),
    consentGranted: consent,
  },
  null,
  2
)}
            </pre>
          </div>

          <div className="card card-pad">
            <h2 style={{ margin: '0 0 10px', fontSize: 15 }}>Live Capture Log</h2>
            <div className="log-list" style={{ maxHeight: 150 }}>
              {events.map((ev, i) => (
                <div key={i} className="log-row" style={{ padding: '6px 0' }}>
                  <span className="log-time">{ev.time}</span>
                  <span style={{ color: ev.text.startsWith('✕') ? 'var(--danger)' : ev.text.startsWith('✓') ? 'var(--success)' : 'var(--text-secondary)' }}>
                    {ev.text}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {lastResult && (
            <div className="callout success" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Bug size={16} />
                <span>
                  Ingested <strong>{lastResult.code}</strong> — AI diagnosed &amp; Playwright test generated!
                </span>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => onBugCaptured(lastResult, true)}
              >
                Open {lastResult.code} <ArrowRight size={13} />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
