import React from 'react';

export default function PolicyLinks() {
  return (
    <nav aria-label="BugReplay policies" style={{ display: 'flex', justifyContent: 'center', gap: '8px 16px', flexWrap: 'wrap', marginTop: 18, fontSize: 13 }}>
      <a href="/privacy.html" target="_blank" rel="noreferrer">Privacy</a>
      <a href="/terms.html" target="_blank" rel="noreferrer">Terms</a>
      <a href="/refunds.html" target="_blank" rel="noreferrer">Refunds &amp; cancellation</a>
    </nav>
  );
}
