export type UiDrawActionType = 'circle' | 'arrow' | 'underline' | 'write' | 'clear';

export interface UiDrawAction {
  type: UiDrawActionType;
  /** Semantic UI target key, CSS selector, or visible button label */
  target?: string;
  /** Starting target for an arrow */
  fromTarget?: string;
  /** Viewport X percentage (0..100) for freeform drawing */
  xPct?: number;
  /** Viewport Y percentage (0..100) for freeform drawing */
  yPct?: number;
  /** Starting X percentage (0..100) for freeform arrow */
  fromXPct?: number;
  /** Starting Y percentage (0..100) for freeform arrow */
  fromYPct?: number;
  /** Handwritten text / label to write */
  text?: string;
  /** Accent color (default '#78ffe2') */
  color?: string;
  /** Circle written text when using 'write' */
  circle?: boolean;
}

type UiDrawListener = (actions: UiDrawAction[], append: boolean) => void;
type ClearListener = () => void;

export interface InlinePenState {
  x: number;
  y: number;
  writing: boolean;
  sparkBurst?: boolean;
}
type InlinePenListener = (state: InlinePenState | null) => void;
type TopOrbDetachedListener = (detached: boolean) => void;

const drawListeners = new Set<UiDrawListener>();
const clearListeners = new Set<ClearListener>();
const inlinePenListeners = new Set<InlinePenListener>();
const topOrbDetachedListeners = new Set<TopOrbDetachedListener>();

let lastDetachedState = false;

export function setTopOrbDetached(detached: boolean) {
  if (lastDetachedState === detached) return;
  lastDetachedState = detached;
  topOrbDetachedListeners.forEach((fn) => fn(detached));
}

export function subscribeTopOrbDetached(fn: TopOrbDetachedListener): () => void {
  topOrbDetachedListeners.add(fn);
  fn(lastDetachedState);
  return () => {
    topOrbDetachedListeners.delete(fn);
  };
}

export function reportInlinePenPosition(state: InlinePenState | null) {
  inlinePenListeners.forEach((fn) => fn(state));
}

export function subscribeInlinePenPosition(fn: InlinePenListener): () => void {
  inlinePenListeners.add(fn);
  return () => {
    inlinePenListeners.delete(fn);
  };
}

export function dispatchUiDraw(actions: UiDrawAction[], append = false) {
  drawListeners.forEach((fn) => fn(actions, append));
}

export function clearUiDraw() {
  clearListeners.forEach((fn) => fn());
}

export function subscribeUiDraw(
  onDraw: UiDrawListener,
  onClear: ClearListener
): () => void {
  drawListeners.add(onDraw);
  clearListeners.add(onClear);
  return () => {
    drawListeners.delete(onDraw);
    clearListeners.delete(onClear);
  };
}

const TARGET_ALIASES: Record<string, string> = {
  home: 'nav-home',
  'home tab': 'nav-home',
  galaxy: 'nav-galaxy',
  'galaxy tab': 'nav-galaxy',
  'knowledge galaxy': 'nav-galaxy',
  workshop: 'nav-workshop',
  'workshop tab': 'nav-workshop',
  '3d workshop': 'nav-workshop',
  code: 'nav-code',
  'code tab': 'nav-code',
  'code studio': 'nav-code',
  hardware: 'nav-hardware',
  'hardware tab': 'nav-hardware',
  'smart home': 'nav-hardware',
  maps: 'nav-maps',
  map: 'nav-maps',
  'maps tab': 'nav-maps',
  'map tab': 'nav-maps',
  openstreetmap: 'nav-maps',
  'route planner': 'nav-maps',
  'route tracker': 'nav-maps',
  files: 'nav-files',
  'files tab': 'nav-files',
  'file tab': 'nav-files',
  vault: 'nav-files',
  tasks: 'nav-tasks',
  'tasks tab': 'nav-tasks',
  'task tab': 'nav-tasks',
  task: 'nav-tasks',
  'test tab': 'nav-tasks',
  'tests tab': 'nav-tasks',
  settings: 'nav-settings',
  'settings tab': 'nav-settings',
  mic: 'voice-mic',
  microphone: 'voice-mic',
  voice: 'voice-mic',
  attach: 'attach-files',
  upload: 'attach-files',
  paperclip: 'attach-files',
  input: 'command-input',
  chat: 'command-input',
  send: 'send-button',
  screen: 'vision-screen',
  'screen share': 'vision-screen',
  camera: 'vision-webcam',
  webcam: 'vision-webcam',
  audio: 'audio-mute',
  mute: 'audio-mute',
  drawer: 'drawer-toggle',
  orb: 'jarvis-orb',
};

export function resolveUiTargetRect(target?: string): DOMRect | null {
  if (!target || typeof document === 'undefined') return null;
  const raw = target.trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();

  // 1. Direct data-jarvis-target match
  const aliased = TARGET_ALIASES[lower] || raw;
  const byAttr =
    document.querySelector(`[data-jarvis-target="${CSS.escape(aliased)}"]`) ||
    document.querySelector(`[data-jarvis-target="${CSS.escape(lower)}"]`);
  if (byAttr) {
    const r = byAttr.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return r;
  }

  // 2. Match visible button/link text, title, or aria-label
  const candidates = Array.from(
    document.querySelectorAll<HTMLElement>('button, a, input, [role="button"], h1, h2, h3')
  );
  for (const el of candidates) {
    const text = (el.innerText || el.textContent || '').trim().toLowerCase();
    const title = (el.getAttribute('title') || '').toLowerCase();
    const aria = (el.getAttribute('aria-label') || '').toLowerCase();
    if (text === lower || title.includes(lower) || aria.includes(lower) || (text && text.includes(lower) && text.length < 40)) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return r;
    }
  }

  return null;
}

const KNOWN_UI_TARGETS: Array<{ phrase: string; target: string; label: string }> = [
  { phrase: '3d workshop', target: 'nav-workshop', label: 'Workshop' },
  { phrase: 'workshop', target: 'nav-workshop', label: 'Workshop' },
  { phrase: 'code tab', target: 'nav-code', label: 'Code' },
  { phrase: 'code', target: 'nav-code', label: 'Code' },
  { phrase: 'playlist vault', target: 'nav-playlist-vault', label: 'Playlist Vault' },
  { phrase: 'playlists', target: 'nav-playlist-vault', label: 'Playlist Vault' },
  { phrase: 'quick jump', target: 'nav-quick-jump', label: 'Quick Jump' },
  { phrase: 'search', target: 'nav-quick-jump', label: 'Quick Jump' },
  { phrase: 'knowledge galaxy', target: 'nav-galaxy', label: 'Galaxy' },
  { phrase: 'galaxy', target: 'nav-galaxy', label: 'Galaxy' },
  { phrase: 'smart home', target: 'nav-hardware', label: 'Hardware' },
  { phrase: 'hardware', target: 'nav-hardware', label: 'Hardware' },
  { phrase: 'maps tab', target: 'nav-maps', label: 'Maps' },
  { phrase: 'map tab', target: 'nav-maps', label: 'Maps' },
  { phrase: 'openstreetmap', target: 'nav-maps', label: 'Maps' },
  { phrase: 'maps', target: 'nav-maps', label: 'Maps' },
  { phrase: 'map', target: 'nav-maps', label: 'Maps' },
  { phrase: 'files', target: 'nav-files', label: 'Files' },
  { phrase: 'file tab', target: 'nav-files', label: 'Files' },
  { phrase: 'vault', target: 'nav-files', label: 'Files' },
  { phrase: 'tasks', target: 'nav-tasks', label: 'Tasks' },
  { phrase: 'task', target: 'nav-tasks', label: 'Tasks' },
  { phrase: 'test tab', target: 'nav-tasks', label: 'Tasks' },
  { phrase: 'tests tab', target: 'nav-tasks', label: 'Tasks' },
  { phrase: 'settings', target: 'nav-settings', label: 'Settings' },
  { phrase: 'home', target: 'nav-home', label: 'Home' },
  { phrase: 'microphone', target: 'voice-mic', label: 'Mic' },
  { phrase: 'mic', target: 'voice-mic', label: 'Mic' },
  { phrase: 'voice', target: 'voice-mic', label: 'Voice' },
  { phrase: 'attach', target: 'attach-files', label: 'Attach' },
  { phrase: 'paperclip', target: 'attach-files', label: 'Attach' },
  { phrase: 'input', target: 'command-input', label: 'Input' },
  { phrase: 'send', target: 'send-button', label: 'Send' },
  { phrase: 'screen share', target: 'vision-screen', label: 'Screen' },
  { phrase: 'screen', target: 'vision-screen', label: 'Screen' },
  { phrase: 'webcam', target: 'vision-webcam', label: 'Camera' },
  { phrase: 'camera', target: 'vision-webcam', label: 'Camera' },
  { phrase: 'audio', target: 'audio-mute', label: 'Audio' },
  { phrase: 'mute', target: 'audio-mute', label: 'Mute' },
  { phrase: 'drawer', target: 'drawer-toggle', label: 'Drawer' },
  { phrase: 'orb', target: 'jarvis-orb', label: 'Orb' },
];

const ALL_SIDEBAR_TABS: Array<{ target: string; label: string }> = [
  { target: 'nav-home', label: 'Home' },
  { target: 'nav-galaxy', label: 'Galaxy' },
  { target: 'nav-workshop', label: 'Workshop' },
  { target: 'nav-code', label: 'Code' },
  { target: 'nav-hardware', label: 'Hardware' },
  { target: 'nav-maps', label: 'Maps' },
  { target: 'nav-files', label: 'Files' },
  { target: 'nav-tasks', label: 'Tasks' },
  { target: 'nav-settings', label: 'Settings' },
];

function findKnownTargets(clause: string): Array<{ target: string; label: string }> {
  const lower = clause.toLowerCase();
  const hits: Array<{ idx: number; target: string; label: string }> = [];
  const seenTargets = new Set<string>();

  for (const entry of KNOWN_UI_TARGETS) {
    const escaped = entry.phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = lower.match(new RegExp(`\\b${escaped}\\b`, 'i'));
    if (match && match.index !== undefined && !seenTargets.has(entry.target)) {
      seenTargets.add(entry.target);
      hits.push({ idx: match.index, target: entry.target, label: entry.label });
    }
  }

  hits.sort((a, b) => a.idx - b.idx);
  return hits.map(({ target, label }) => ({ target, label }));
}

function findKnownTarget(clause: string): string | undefined {
  return findKnownTargets(clause)[0]?.target;
}

/**
 * Parses natural UI-drawing requests (e.g. "Circle the Workshop tab and point to Settings",
 * or "Show me where the workshop tab is, the hardware tab, the files tab, and the tasks tab")
 * so global UI drawing responds reliably across both voice and fast text turns.
 */
export function parseUiDrawFromText(raw: string): UiDrawAction[] {
  const lowerAll = raw.toLowerCase();
  const isExplicitDrawIntent =
    /(circle|arrow|point|underline|highlight|write|draw|clear\s+ink)/.test(lowerAll);
  const isSpatialShowIntent =
    /(show\s+(?:me\s+)?where|where\s+(?:is|are)\b|(?:each|every|all(?:\s+of)?\s+the)\s+tabs?\b)/.test(
      lowerAll
    );

  if (!isExplicitDrawIntent && !isSpatialShowIntent) {
    return [];
  }

  const clauses = raw
    .split(/\s*(?:,\s*then|\bthen\b|\band\b|,)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);

  const actions: UiDrawAction[] = [];
  const seenActionTargets = new Set<string>();
  let currentActionType: 'circle' | 'arrow' | 'underline' = /arrow|point/.test(lowerAll)
    ? 'arrow'
    : /underline/.test(lowerAll)
      ? 'underline'
      : 'circle';
  const shouldLabelTabs = isSpatialShowIntent;

  for (const c of clauses) {
    const lc = c.toLowerCase();
    if (/^clear\b/.test(lc)) {
      actions.push({ type: 'clear' });
      continue;
    }

    const writeMatch = c.match(
      /write\s+["']?(.+?)["']?\s+(?:next to|beside|by|near|above|under|on)\s+(?:the\s+)?(.+?)(?:\.|$)/i
    );
    if (writeMatch) {
      const target = findKnownTarget(writeMatch[2]) || writeMatch[2].trim();
      actions.push({ type: 'write', text: writeMatch[1].trim(), target });
      continue;
    }

    if (/arrow|point/.test(lc)) {
      currentActionType = 'arrow';
    } else if (/underline/.test(lc)) {
      currentActionType = 'underline';
    } else if (/circle|highlight|draw|show|where/.test(lc)) {
      currentActionType = 'circle';
    }

    if (/(?:each|every|all(?:\s+of)?\s+the)\s+tabs?\b/.test(lc)) {
      for (const tab of ALL_SIDEBAR_TABS) {
        if (!seenActionTargets.has(tab.target)) {
          seenActionTargets.add(tab.target);
          actions.push({
            type: currentActionType,
            target: tab.target,
            text: shouldLabelTabs ? tab.label : undefined,
          });
        }
      }
      continue;
    }

    const targets = findKnownTargets(c);
    for (const hit of targets) {
      if (!seenActionTargets.has(hit.target)) {
        seenActionTargets.add(hit.target);
        actions.push({
          type: currentActionType,
          target: hit.target,
          text: shouldLabelTabs ? hit.label : undefined,
        });
      }
    }
  }

  return actions;
}
