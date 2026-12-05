const statusDot = document.getElementById('statusDot');
const statusText = document.getElementById('statusText');
const pauseBtn = document.getElementById('pauseBtn');
const openJarvisBtn = document.getElementById('openJarvisBtn');
const logsBox = document.getElementById('logsBox');

let isPaused = false;

function renderStatus(connected, paused) {
  isPaused = Boolean(paused);
  statusDot.className = 'dot ' + (paused ? 'paused' : connected ? 'online' : '');
  statusText.textContent = paused ? 'BRIDGE PAUSED' : connected ? 'LINKED TO J.A.R.V.I.S.' : 'SERVER OFFLINE';
  pauseBtn.textContent = paused ? 'Resume Control' : 'Pause Control';
  pauseBtn.classList.toggle('paused', paused);
}

function renderLogs(logs) {
  if (!Array.isArray(logs) || logs.length === 0) {
    logsBox.textContent = 'Waiting for J.A.R.V.I.S. tool calls…';
    return;
  }
  logsBox.innerHTML = logs.map((l) => `<div>${l.replace(/</g, '&lt;')}</div>`).join('');
}

chrome.storage.local.get(['jarvisConnected', 'jarvisPaused', 'jarvisLogs'], (res) => {
  renderStatus(Boolean(res.jarvisConnected), Boolean(res.jarvisPaused));
  renderLogs(res.jarvisLogs || []);
});

chrome.storage.onChanged.addListener((changes) => {
  if (changes.jarvisConnected || changes.jarvisPaused) {
    chrome.storage.local.get(['jarvisConnected', 'jarvisPaused'], (res) => {
      renderStatus(Boolean(res.jarvisConnected), Boolean(res.jarvisPaused));
    });
  }
  if (changes.jarvisLogs) {
    renderLogs(changes.jarvisLogs.newValue || []);
  }
});

pauseBtn.addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'set_paused', paused: !isPaused });
});

openJarvisBtn.addEventListener('click', async () => {
  const tabs = await chrome.tabs.query({ url: 'http://localhost:3000/*' });
  if (tabs[0]?.id) {
    await chrome.tabs.update(tabs[0].id, { active: true });
    if (tabs[0].windowId) await chrome.windows.update(tabs[0].windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url: 'http://localhost:3000/' });
  }
  window.close();
});
