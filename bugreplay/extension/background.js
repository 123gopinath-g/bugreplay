chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.set({
    endpoint: 'http://localhost:4000/api/bugs/ingest',
    apiKey: '',
    consentGranted: false,
  });
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === 'BUGREPLAY_SUBMIT') {
    chrome.storage.local.get(['endpoint', 'apiKey', 'consentGranted'], async (cfg) => {
      if (!cfg.consentGranted) {
        sendResponse({ ok: false, error: 'Enable consent before capturing diagnostics.' });
        return;
      }
      try {
        const res = await fetch(cfg.endpoint || 'http://localhost:4000/api/bugs/ingest', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-bugreplay-key': cfg.apiKey || '',
          },
          body: JSON.stringify({ ...msg.payload, consentGranted: true, reporter: 'Chrome Extension MV3' }),
        });
        const data = await res.json();
        sendResponse({ ok: res.ok, data });
      } catch (err) {
        sendResponse({ ok: false, error: err.message });
      }
    });
    return true;
  }
  return false;
});
