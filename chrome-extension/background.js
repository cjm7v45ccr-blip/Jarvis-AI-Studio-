const WS_URL = 'ws://localhost:3000/ws/extension';

let ws = null;
let paused = false;
let recentLogs = [];
let heartbeatTimer = null;

function stopHeartbeat() {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
}

function startHeartbeat() {
  stopHeartbeat();
  // Chrome MV3 terminates idle service workers after ~30s; a 20s WS ping/pong keeps it alive
  heartbeatTimer = setInterval(() => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
      } catch {}
    } else {
      connectWebSocket();
    }
  }, 20000);
}

function addLog(text) {
  const entry = `${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })} · ${text}`;
  recentLogs = [entry, ...recentLogs].slice(0, 12);
  chrome.storage.local.set({ jarvisLogs: recentLogs });
}

chrome.storage.local.get(['jarvisPaused', 'jarvisLogs'], (res) => {
  paused = Boolean(res.jarvisPaused);
  if (Array.isArray(res.jarvisLogs)) recentLogs = res.jarvisLogs;
});

async function connectWebSocket() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    return;
  }
  try {
    // Pre-check HTTP health silently so Chrome doesn't log noisy WS connection errors when server is restarting
    const health = await fetch('http://localhost:3000/api/extension/status').catch(() => null);
    if (!health || !health.ok) {
      chrome.storage.local.set({ jarvisConnected: false });
      setTimeout(connectWebSocket, 2500);
      return;
    }

    ws = new WebSocket(WS_URL);
    ws.onopen = () => {
      chrome.storage.local.set({ jarvisConnected: true });
      startHeartbeat();
      addLog('Connected to J.A.R.V.I.S. server');
    };
    ws.onclose = () => {
      stopHeartbeat();
      chrome.storage.local.set({ jarvisConnected: false });
      ws = null;
      setTimeout(connectWebSocket, 1500);
    };
    ws.onerror = () => {
      stopHeartbeat();
      chrome.storage.local.set({ jarvisConnected: false });
    };
    ws.onmessage = async (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      if (msg?.type === 'pong') return;
      if (!msg?.id || !msg?.command) return;

      if (paused) {
        ws?.send(
          JSON.stringify({
            id: msg.id,
            result: { ok: false, error: 'J.A.R.V.I.S. Browser Bridge is currently PAUSED in the Chrome Mini-HUD.' },
          })
        );
        return;
      }

      const result = await executeExtensionCommand(msg.command, msg.args || {});
      ws?.send(JSON.stringify({ id: msg.id, result }));
    };
  } catch {
    setTimeout(connectWebSocket, 2500);
  }
}

async function getActiveTab() {
  const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tabs[0] || null;
}

async function sendToTab(tabId, action, args) {
  try {
    return await chrome.tabs.sendMessage(tabId, { action, args });
  } catch {
    // Inject content script dynamically if page was already open before extension load
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
    return await chrome.tabs.sendMessage(tabId, { action, args });
  }
}

async function executeExtensionCommand(command, args) {
  try {
    if (command === 'tabs') {
      const sub = String(args.action || 'list').toLowerCase();
      if (sub === 'list') {
        const tabs = await chrome.tabs.query({});
        return {
          ok: true,
          tabs: tabs.map((t) => ({ id: t.id, title: t.title, url: t.url, active: t.active })),
        };
      }
      if (sub === 'switch' && typeof args.tabId === 'number') {
        await chrome.tabs.update(args.tabId, { active: true });
        addLog(`Switched to tab #${args.tabId}`);
        return { ok: true, tabId: args.tabId };
      }
      if (sub === 'close' && typeof args.tabId === 'number') {
        await chrome.tabs.remove(args.tabId);
        addLog(`Closed tab #${args.tabId}`);
        return { ok: true, closedTabId: args.tabId };
      }
      return { ok: false, error: 'Invalid tabs action.' };
    }

    if (command === 'navigate') {
      const url = String(args.url || '').trim();
      const newTab = Boolean(args.newTab);
      if (url === 'back') {
        const tab = await getActiveTab();
        if (!tab?.id) return { ok: false, error: 'No active tab.' };
        await chrome.tabs.goBack(tab.id);
        addLog('Navigated back');
        return { ok: true, action: 'back' };
      }
      if (url === 'forward') {
        const tab = await getActiveTab();
        if (!tab?.id) return { ok: false, error: 'No active tab.' };
        await chrome.tabs.goForward(tab.id);
        addLog('Navigated forward');
        return { ok: true, action: 'forward' };
      }
      if (!url) return { ok: false, error: 'URL is required.' };
      const normalizedUrl = /^https?:\/\//i.test(url) ? url : `https://${url}`;

      let tab;
      if (newTab) {
        tab = await chrome.tabs.create({ url: normalizedUrl, active: true });
      } else {
        const active = await getActiveTab();
        if (active?.id) {
          tab = await chrome.tabs.update(active.id, { url: normalizedUrl });
        } else {
          tab = await chrome.tabs.create({ url: normalizedUrl, active: true });
        }
      }

      // Wait briefly for initial load
      await new Promise((r) => setTimeout(r, 1500));
      addLog(`Opened ${normalizedUrl}`);
      return { ok: true, tabId: tab.id, url: normalizedUrl };
    }

    const tab = typeof args.tabId === 'number'
      ? await chrome.tabs.get(args.tabId).catch(() => null)
      : await getActiveTab();

    if (!tab?.id) {
      return { ok: false, error: 'No active Chrome tab found.' };
    }
    if (!tab.url || !/^https?:\/\//i.test(tab.url)) {
      return {
        ok: false,
        error: `Cannot inspect or control internal Chrome page (${tab.url || 'unknown'}). Switch to an http/https website tab.`,
      };
    }

    if (command === 'screenshot') {
      await chrome.tabs.update(tab.id, { active: true });
      await new Promise((r) => setTimeout(r, 150));
      const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 65 });
      const base64 = dataUrl.split(',')[1] || '';
      addLog(`Captured screenshot of ${tab.title || tab.url}`);
      return { ok: true, title: tab.title, url: tab.url, screenshotBase64: base64 };
    }

    if (command === 'read_page') {
      const res = await sendToTab(tab.id, 'read_page', args);
      addLog(`Read ${tab.title || tab.url}`);
      return res;
    }

    if (command === 'click') {
      const res = await sendToTab(tab.id, 'click', args);
      if (res?.ok) {
        addLog(`Clicked "${res.clicked}"`);
        // Allow SPA/page navigation to settle before next read_page
        await new Promise((r) => setTimeout(r, 950));
      }
      return res;
    }

    if (command === 'type') {
      const res = await sendToTab(tab.id, 'type', args);
      if (res?.ok) addLog(`Typed ${res.typedLength} chars`);
      return res;
    }

    if (command === 'press_key') {
      const res = await sendToTab(tab.id, 'press_key', args);
      if (res?.ok) addLog(`Pressed key "${res.key}"`);
      return res;
    }

    if (command === 'scroll') {
      const res = await sendToTab(tab.id, 'scroll', args);
      if (res?.ok) addLog(`Scrolled ${args.direction || 'down'}`);
      return res;
    }

    if (command === 'highlight_element') {
      const res = await sendToTab(tab.id, 'highlight_element', args);
      if (res?.ok) addLog(`Highlighted "${res.label}"`);
      return res;
    }

    if (command === 'scrape_tables') {
      const res = await sendToTab(tab.id, 'scrape_tables', args);
      if (res?.ok) addLog(`Scraped ${res.tableCount} table(s)`);
      return res;
    }

    if (command === 'sync_youtube') {
      const res = await sendToTab(tab.id, 'sync_youtube', args);
      if (res?.ok) addLog(`Synced YouTube: ${res.title}`);
      return res;
    }

    return { ok: false, error: `Unknown command: ${command}` };
  } catch (err) {
    return { ok: false, error: String(err?.message || err) };
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'set_paused') {
    paused = Boolean(msg.paused);
    chrome.storage.local.set({ jarvisPaused: paused });
    addLog(paused ? 'Bridge PAUSED' : 'Bridge RESUMED');
    sendResponse({ ok: true, paused });
    return true;
  }
  if (msg?.type === 'reconnect') {
    connectWebSocket();
    sendResponse({ ok: true });
    return true;
  }
});

connectWebSocket();
chrome.alarms?.create?.('jarvis-keepalive', { periodInMinutes: 1 });
chrome.alarms?.onAlarm?.addListener?.(() => connectWebSocket());
chrome.runtime?.onStartup?.addListener?.(() => connectWebSocket());
chrome.runtime?.onInstalled?.addListener?.(() => {
  connectWebSocket();
  try {
    chrome.contextMenus?.removeAll?.(() => {
      chrome.contextMenus?.create?.({
        id: 'jarvis-ask-selection',
        title: 'Ask J.A.R.V.I.S. about "%s"',
        contexts: ['selection'],
      });
      chrome.contextMenus?.create?.({
        id: 'jarvis-summarize-page',
        title: 'Summarize this page with J.A.R.V.I.S.',
        contexts: ['page'],
      });
      chrome.contextMenus?.create?.({
        id: 'jarvis-save-vault',
        title: 'Save to J.A.R.V.I.S. Vault',
        contexts: ['page', 'selection', 'link'],
      });
    });
  } catch {}
});

chrome.contextMenus?.onClicked?.addListener?.((info, tab) => {
  const payload = {
    type: 'context_menu_action',
    menuItemId: info.menuItemId,
    selectionText: info.selectionText || '',
    linkUrl: info.linkUrl || '',
    pageUrl: info.pageUrl || tab?.url || '',
    pageTitle: tab?.title || '',
  };
  if (ws && ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(payload));
      addLog(`Sent context action: ${info.menuItemId}`);
    } catch {}
  }
});
