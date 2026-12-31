import PolicyLinks from "./PolicyLinks";
import React, { useState } from 'react';
import { Bug, ShieldCheck, PlayCircle, Sparkles, TestTube2, Github } from 'lucide-react';
import Recovery from './Recovery';
import { useAuth } from '../context/AuthContext';

export default function AuthScreen() {
  const { login, register } = useAuth();
  const [token] = useState(()=>new URLSearchParams(window.location.hash.slice(1)).get('reset'));
  const [mode, setMode] = useState(token?'reset':'login');
  React.useEffect(()=>{if(token) window.history.replaceState(null,'',window.location.pathname);},[token]);
  const [name, setName] = useState('');
  const [email, setEmail] = useState(import.meta.env.DEV?'demo@gfornex.dev':'');
  const [password, setPassword] = useState(import.meta.env.DEV?'bugreplay123':'');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if(mode==='forgot'||mode==='reset') return <Recovery token={mode==='reset'?token:null} back={()=>{setPassword('');setEmail('');setMode('login');}}/>;
  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email, password);
      } else {
        await register(name, email, password);
      }
    } catch (err) {
      setError(err.response?.data?.error || 'Could not reach BugReplay API. Ensure backend is running on port 4000.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-hero">
        <div className="wordmark"><Bug/> BugReplay</div>
        <div className="intro"><div className="glints">✦ ✦ ✦</div>
        <h1>Find the error.<br/>Replay the <em>moment.</em></h1>
        <p>Trace a failed request back to the clicks that led to it.</p></div>
      </div>
      <div className="auth-panel">
        <div className="auth-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 20 }}>
            <div className="brand-mark">
              <Bug size={18} />
            </div>
            <div>
              <div style={{ fontWeight: 700, fontSize: 17 }}>
                {mode === 'login' ? 'Sign in to BugReplay' : 'Create developer account'}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Gfornex Technologies
              </div>
            </div>
          </div>

          <form onSubmit={handleSubmit}>
            {mode === 'register' && (
              <div className="field-group">
                <label className="field-label" htmlFor="auth-name">Full name</label>
                <input
                  id="auth-name"
                  className="input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Priya Nair"
                  required
                />
              </div>
            )}

            <div className="field-group">
              <label className="field-label" htmlFor="auth-email">Work email</label>
              <input
                id="auth-email"
                type="email"
                className="input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                required
              />
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="auth-password">Password</label>
              <input
                id="auth-password"
                type="password"
                className="input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 10 characters"
                required
              />
            </div>

            {error && (
              <div className="callout" style={{ background: 'var(--danger-soft)', color: 'var(--danger)', borderColor: 'rgba(244,63,94,0.28)', marginBottom: 14 }}>
                {error}
              </div>
            )}

            <button id="auth-submit-btn" type="submit" className="btn btn-primary" style={{ width: '100%', padding: '10px 14px' }} disabled={submitting}>
              {submitting ? 'Authenticating...' : mode === 'login' ? 'Sign in' : 'Create account'}
            </button>
          </form>
          <PolicyLinks />

          {mode === 'login' && <button type="button" className="btn btn-ghost" onClick={()=>setMode('forgot')}>Forgot password?</button>}
          {mode === 'login' && import.meta.env.DEV && (
            <div style={{ marginTop: 14, padding: '10px 12px', borderRadius: 8, background: 'var(--bg-elevated)', border: '1px solid var(--border)', fontSize: 12 }}>
              <div style={{ color: 'var(--text-secondary)', marginBottom: 4 }}>Demo credentials (pre-filled):</div>
              <div className="mono" style={{ color: 'var(--accent)' }}>demo@gfornex.dev / bugreplay123</div>
            </div>
          )}

          <div style={{ marginTop: 18, textAlign: 'center', fontSize: 13, color: 'var(--text-secondary)' }}>
            {mode === 'login' ? 'Need a workspace account? ' : 'Already have an account? '}
            <button
              type="button"
              className="btn-ghost"
              style={{ border: 'none', background: 'none', color: 'var(--accent)', fontWeight: 600, padding: 0 }}
              onClick={() => {
                setMode(mode === 'login' ? 'register' : 'login');
                setError('');
              }}
            >
              {mode === 'login' ? 'Register' : 'Sign in'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
