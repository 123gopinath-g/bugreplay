(() => {
  const startTs = Date.now();
  const interactions = [];
  const consoleLogs = [];

  let allowed = false;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes.consentGranted || changes.apiKey)) {
      interactions.length = consoleLogs.length = 0;
      if (changes.consentGranted) allowed = changes.consentGranted.newValue === true;
    }
  });
  chrome.storage.local.get('consentGranted', cfg => { allowed = cfg.consentGranted === true; });
  const rel = () => Date.now() - startTs;

  window.addEventListener('click', (e) => {
    if (!allowed) return;
    const el = e.target;
    interactions.push({
      type: 'click',
      target: el.tagName || 'element',
      selector: (el.tagName || 'body').toLowerCase(),
      x: Math.round((e.clientX / Math.max(window.innerWidth, 1)) * 100),
      y: Math.round((e.clientY / Math.max(window.innerHeight, 1)) * 100),
      timestampMs: rel(),
    });
    if (interactions.length > 40) interactions.shift();
  }, true);

  window.addEventListener('error', (e) => {
    if (!allowed) return;
    consoleLogs.push({ level: 'error', message: 'Uncaught error', timestampMs: rel() });
    if (consoleLogs.length > 40) consoleLogs.shift();
  });

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg?.type === 'BUGREPLAY_COLLECT') {
      sendResponse({
        page: '/',
        errorMessage: consoleLogs[consoleLogs.length - 1]?.message || '',
        consoleLogs,
        interactions,
        environment: {
          browser: 'Chrome (MV3 Extension)',
          os: navigator.platform || 'Desktop',
          viewport: `${window.innerWidth}x${window.innerHeight}`,
          userAgent: navigator.userAgent,
        },
        replayDurationMs: Math.max(5000, rel()),
      });
    }
  });
})();
