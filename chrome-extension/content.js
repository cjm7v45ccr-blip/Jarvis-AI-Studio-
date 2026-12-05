(() => {
  'use strict';

  const INTERACTIVE_SELECTOR =
    'a[href], button, input, textarea, select, [role="button"], [role="link"], [role="menuitem"], [role="tab"], [role="textbox"], [contenteditable="true"]';

  const SENSITIVE_TEXT_RE =
    /\b(place\s+order|complete\s+purchase|pay\s+now|buy\s+now|checkout|submit\s+payment|confirm\s+order|delete\s+account|wire\s+transfer|send\s+money)\b/i;

  let indexedElements = [];

  function isVisible(el) {
    if (!el || !(el instanceof HTMLElement)) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function flashElement(el) {
    try {
      const prevOutline = el.style.outline;
      const prevShadow = el.style.boxShadow;
      el.style.outline = '2px solid #38d9f5';
      el.style.boxShadow = '0 0 14px rgba(56, 217, 245, 0.75)';
      setTimeout(() => {
        el.style.outline = prevOutline;
        el.style.boxShadow = prevShadow;
      }, 650);
    } catch {}
  }

  function describeElement(el, idx) {
    const tag = el.tagName.toLowerCase();
    const role = el.getAttribute('role') || '';
    const type = el.getAttribute('type') || '';
    const aria = el.getAttribute('aria-label') || '';
    const placeholder = el.getAttribute('placeholder') || '';
    const text = (el.innerText || el.value || aria || placeholder || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const href = tag === 'a' ? el.getAttribute('href') || '' : '';
    const rect = el.getBoundingClientRect();
    return {
      index: idx,
      tag,
      type: type || role || undefined,
      text: text || placeholder || aria || '(icon/unlabeled)',
      x: Math.round(rect.left + rect.width / 2),
      y: Math.round(rect.top + rect.height / 2),
      href: href ? href.slice(0, 120) : undefined,
    };
  }

  function readPage() {
    const rawEls = Array.from(document.querySelectorAll(INTERACTIVE_SELECTOR)).filter(isVisible);
    indexedElements = rawEls.slice(0, 140);
    const elements = indexedElements.map((el, idx) => describeElement(el, idx));

    const bodyText = (document.body?.innerText || '')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
      .slice(0, 12000);

    return {
      ok: true,
      title: document.title,
      url: window.location.href,
      viewport: { width: window.innerWidth, height: window.innerHeight, scrollY: Math.round(window.scrollY) },
      text: bodyText,
      elements,
    };
  }

  function resolveTarget(args) {
    if (typeof args.x === 'number' && typeof args.y === 'number') {
      const atPt = document.elementFromPoint(args.x, args.y);
      if (atPt instanceof HTMLElement) {
        const clickable = atPt.closest(INTERACTIVE_SELECTOR);
        return clickable instanceof HTMLElement ? clickable : atPt;
      }
    }
    if (typeof args.index === 'number' && indexedElements[args.index]) {
      return indexedElements[args.index];
    }
    if (typeof args.selector === 'string' && args.selector.trim()) {
      const found = document.querySelector(args.selector.trim());
      if (found instanceof HTMLElement) return found;
    }
    if (typeof args.text === 'string' && args.text.trim()) {
      const needle = args.text.trim().toLowerCase();
      const all = Array.from(document.querySelectorAll(INTERACTIVE_SELECTOR)).filter(isVisible);
      const match = all.find((el) => {
        const label = (
          el.innerText ||
          el.getAttribute('aria-label') ||
          el.getAttribute('placeholder') ||
          el.value ||
          ''
        ).toLowerCase();
        return label.includes(needle);
      });
      if (match) return match;
    }
    return null;
  }

  function dispatchHumanClick(el, clientX, clientY) {
    const rect = el.getBoundingClientRect();
    const x = typeof clientX === 'number' ? clientX : rect.left + rect.width / 2;
    const y = typeof clientY === 'number' ? clientY : rect.top + rect.height / 2;
    const opts = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, button: 0 };

    try { el.dispatchEvent(new PointerEvent('pointerover', opts)); } catch {}
    el.dispatchEvent(new MouseEvent('mouseover', opts));
    try { el.dispatchEvent(new PointerEvent('pointerdown', opts)); } catch {}
    el.dispatchEvent(new MouseEvent('mousedown', opts));
    el.focus();
    try { el.dispatchEvent(new PointerEvent('pointerup', opts)); } catch {}
    el.dispatchEvent(new MouseEvent('mouseup', opts));
    el.dispatchEvent(new MouseEvent('click', opts));
    if (typeof el.click === 'function') el.click();
  }

  function handleClick(args) {
    const el = resolveTarget(args);
    if (!el) {
      return { ok: false, error: 'Target element not found on page. Call browser_read_page or browser_screenshot first.' };
    }
    const label = (
      el.innerText ||
      el.getAttribute('aria-label') ||
      el.getAttribute('value') ||
      ''
    )
      .replace(/\s+/g, ' ')
      .trim();

    if (SENSITIVE_TEXT_RE.test(label)) {
      return {
        ok: false,
        blocked: true,
        error: `Safety guardrail: refused to auto-click sensitive action "${label}". Please review and click it yourself.`,
      };
    }

    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    flashElement(el);
    dispatchHumanClick(el, args.x, args.y);
    return { ok: true, clicked: label || el.tagName.toLowerCase(), url: window.location.href };
  }

  function handleType(args) {
    const text = String(args.text ?? '');
    if (!text) return { ok: false, error: 'Text is required.' };

    let el = resolveTarget({
      index: args.index,
      selector: args.selector,
      text: args.targetText,
      x: args.x,
      y: args.y,
    });
    if (!el && document.activeElement instanceof HTMLElement) {
      const active = document.activeElement;
      if (
        active.tagName === 'INPUT' ||
        active.tagName === 'TEXTAREA' ||
        active.isContentEditable
      ) {
        el = active;
      }
    }
    if (!el) {
      return { ok: false, error: 'Input element not found. Try browser_read_page first.' };
    }

    const inputType = (el.getAttribute('type') || '').toLowerCase();
    if (inputType === 'password') {
      return {
        ok: false,
        blocked: true,
        error: 'Safety guardrail: refused to type into a password field.',
      };
    }

    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    flashElement(el);
    el.focus();

    if (el.isContentEditable) {
      document.execCommand('selectAll', false);
      document.execCommand('insertText', false, text);
      el.dispatchEvent(new InputEvent('input', { bubbles: true, data: text }));
    } else if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      const proto =
        el instanceof HTMLTextAreaElement
          ? window.HTMLTextAreaElement.prototype
          : window.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(el, text);
      else el.value = text;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }

    if (args.pressEnter) {
      el.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true })
      );
      el.dispatchEvent(
        new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true })
      );
      if (el.form && typeof el.form.requestSubmit === 'function') {
        try {
          el.form.requestSubmit();
        } catch {}
      }
    }

    return { ok: true, typedLength: text.length, pressedEnter: Boolean(args.pressEnter) };
  }

  function handlePressKey(args) {
    const key = String(args.key || 'Enter').trim();
    const target = document.activeElement instanceof HTMLElement ? document.activeElement : document.body;
    const keyCodeMap = { Enter: 13, Escape: 27, Tab: 9, Backspace: 8, ArrowDown: 40, ArrowUp: 38, ' ': 32 };
    const code = key === ' ' ? 'Space' : key;
    const keyCode = keyCodeMap[key] || 0;
    const opts = { key, code, keyCode, which: keyCode, bubbles: true, cancelable: true };
    target.dispatchEvent(new KeyboardEvent('keydown', opts));
    target.dispatchEvent(new KeyboardEvent('keypress', opts));
    target.dispatchEvent(new KeyboardEvent('keyup', opts));
    return { ok: true, key };
  }

  function handleScroll(args) {
    const dir = String(args.direction || 'down').toLowerCase();
    const amount = Number(args.amount) || Math.round(window.innerHeight * 0.75);
    if (dir === 'top') window.scrollTo({ top: 0, behavior: 'smooth' });
    else if (dir === 'bottom') window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
    else if (dir === 'up') window.scrollBy({ top: -amount, behavior: 'smooth' });
    else window.scrollBy({ top: amount, behavior: 'smooth' });

    return {
      ok: true,
      scrollY: Math.round(window.scrollY),
      scrollHeight: document.body.scrollHeight,
    };
  }

  function handleHighlightElement(args) {
    let target = null;
    if (typeof args.index === 'number' && indexedElements[args.index]) {
      target = indexedElements[args.index];
    } else if (typeof args.selector === 'string' && args.selector.trim()) {
      target = document.querySelector(args.selector.trim());
    }
    if (!target) {
      const searchText = String(args.text || args.query || args.label || '').trim().toLowerCase();
      const compactSearch = searchText.replace(/\s+/g, '');
      if (searchText) {
        const candidates = Array.from(
          document.querySelectorAll(INTERACTIVE_SELECTOR + ', .a-price, .a-offscreen, h1, h2, h3, p, span, a, strong, b')
        ).filter(isVisible);
        const matches = candidates.filter((el) => {
          const raw = (el.innerText || el.textContent || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '').toLowerCase();
          const normalized = raw.replace(/\s+/g, ' ').trim();
          const dotJoined = raw.replace(/\s*\n\s*/g, '.').replace(/\s+/g, '');
          const compact = raw.replace(/\s+/g, '');
          return (
            normalized.includes(searchText) ||
            dotJoined.includes(compactSearch) ||
            compact.includes(compactSearch)
          );
        });
        // Keep only innermost matches (exclude parents that wrap another match), preserving top-to-bottom DOM order
        const innermost = matches.filter(
          (el) => !matches.some((other) => other !== el && el.contains(other))
        );
        target = innermost[0] || matches[0] || null;
      }
    }
    if (!target || !(target instanceof HTMLElement)) {
      return { ok: false, error: 'Target element not found for highlight.' };
    }
    target.scrollIntoView({ behavior: 'instant', block: 'center' });
    const rect = target.getBoundingClientRect();
    const color = String(args.color || '#38d9f5');
    const labelText = String(args.label || 'J.A.R.V.I.S.').slice(0, 60);

    const existing = document.getElementById('jarvis-ext-highlight-overlay');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.id = 'jarvis-ext-highlight-overlay';
    overlay.style.cssText = `
      position: fixed;
      left: ${Math.max(4, rect.left - 6)}px;
      top: ${Math.max(4, rect.top - 6)}px;
      width: ${rect.width + 12}px;
      height: ${rect.height + 12}px;
      border: 2.5px solid ${color};
      border-radius: 10px;
      box-shadow: 0 0 22px ${color}88, inset 0 0 12px ${color}33;
      z-index: 2147483647;
      pointer-events: none;
      transition: opacity 0.25s ease;
    `;

    const badge = document.createElement('div');
    badge.textContent = labelText;
    badge.style.cssText = `
      position: absolute;
      left: 0;
      top: -28px;
      background: #06101c;
      color: #dffaff;
      border: 1px solid ${color};
      border-radius: 999px;
      padding: 2px 10px;
      font: 600 11px/18px ui-monospace, SFMono-Regular, Menlo, monospace;
      white-space: nowrap;
      box-shadow: 0 4px 14px rgba(0,0,0,0.6);
    `;
    overlay.appendChild(badge);
    document.body.appendChild(overlay);
    setTimeout(() => {
      overlay.style.opacity = '0';
      setTimeout(() => overlay.remove(), 300);
    }, Number(args.durationMs) || 6000);

    return { ok: true, label: labelText, rect: { x: Math.round(rect.left), y: Math.round(rect.top), w: Math.round(rect.width), h: Math.round(rect.height) } };
  }

  function handleScrapeTables() {
    const tables = Array.from(document.querySelectorAll('table')).slice(0, 8).map((tbl, idx) => {
      const rows = Array.from(tbl.querySelectorAll('tr')).slice(0, 60).map((tr) =>
        Array.from(tr.querySelectorAll('th, td')).map((cell) => (cell.innerText || '').replace(/\s+/g, ' ').trim())
      ).filter((r) => r.some(Boolean));
      const headers = rows[0] || [];
      return { tableIndex: idx, headers, rows: rows.slice(1) };
    }).filter((t) => t.rows.length > 0 || t.headers.length > 0);

    return {
      ok: true,
      url: window.location.href,
      title: document.title,
      tableCount: tables.length,
      tables,
    };
  }

  function handleSyncYouTube() {
    const url = window.location.href;
    const match = url.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
    if (!match) {
      return { ok: false, error: 'Active Chrome tab is not a YouTube video.' };
    }
    const video = document.querySelector('video');
    const currentTime = video && Number.isFinite(video.currentTime) ? Math.floor(video.currentTime) : 0;
    const duration = video && Number.isFinite(video.duration) ? Math.floor(video.duration) : 0;
    const title = document.title.replace(/\s*-\s*YouTube$/i, '').trim();
    return {
      ok: true,
      videoId: match[1],
      title,
      url,
      currentTime,
      duration,
    };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    try {
      if (msg?.action === 'read_page') sendResponse(readPage());
      else if (msg?.action === 'click') sendResponse(handleClick(msg.args || {}));
      else if (msg?.action === 'type') sendResponse(handleType(msg.args || {}));
      else if (msg?.action === 'press_key') sendResponse(handlePressKey(msg.args || {}));
      else if (msg?.action === 'scroll') sendResponse(handleScroll(msg.args || {}));
      else if (msg?.action === 'highlight_element') sendResponse(handleHighlightElement(msg.args || {}));
      else if (msg?.action === 'scrape_tables') sendResponse(handleScrapeTables());
      else if (msg?.action === 'sync_youtube') sendResponse(handleSyncYouTube());
      else sendResponse({ ok: false, error: `Unknown content action: ${msg?.action}` });
    } catch (err) {
      sendResponse({ ok: false, error: String(err?.message || err) });
    }
    return true;
  });
})();
