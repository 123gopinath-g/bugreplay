const titleInput = document.getElementById('title');
const apiKeyInput = document.getElementById('apiKey');
const consentInput = document.getElementById('consent');
const statusEl = document.getElementById('status');

chrome.storage.local.get(['apiKey', 'consentGranted'], (cfg) => {
  apiKeyInput.value = cfg.apiKey || '';
  consentInput.checked = cfg.consentGranted === true;
});

consentInput.onchange = () => chrome.storage.local.set({consentGranted:consentInput.checked});
apiKeyInput.onchange = () => chrome.storage.local.set({apiKey:apiKeyInput.value.trim()});
document.getElementById('captureBtn').addEventListener('click', async () => {
  const apiKey = apiKeyInput.value.trim();
  const consentGranted = consentInput.checked;
  await chrome.storage.local.set({ apiKey, consentGranted });

  if (!consentGranted) {
    statusEl.textContent = 'Blocked: enable consent to capture diagnostics.';
    return;
  }

  statusEl.textContent = 'Collecting masked diagnostics...';
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  chrome.tabs.sendMessage(tab.id, { type: 'BUGREPLAY_COLLECT' }, (collected) => {
    const payload = {
      title: titleInput.value.trim() || 'Browser bug',
      severity: 'medium',
      ...(collected || { page: '/', consoleLogs: [], interactions: [] }),
    };

    chrome.runtime.sendMessage({ type: 'BUGREPLAY_SUBMIT', payload }, (resp) => {
      if (resp?.ok) {
        statusEl.textContent = `Captured ${resp.data.bug.code}! View in BugReplay dashboard.`;
      } else {
        statusEl.textContent = `Error: ${resp?.error || 'Ensure backend is running on port 4000.'}`;
      }
    });
  });
});
