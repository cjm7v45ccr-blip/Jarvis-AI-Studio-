export type WatcherKind = 'price' | 'news' | 'custom';

export interface JarvisWatcher {
  id: string;
  title: string;
  kind: WatcherKind;
  query: string;
  targetPrice?: number;
  intervalMinutes: number;
  active: boolean;
  createdAt: number;
  lastRunAt?: number;
  lastSummary?: string;
}

const STORAGE_KEY = 'jarvis_watchers_v1';

export function getWatchers(): JarvisWatcher[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveWatchers(list: JarvisWatcher[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    window.dispatchEvent(new CustomEvent('jarvis-watchers-changed', { detail: list }));
  } catch {}
}

export function addWatcher(input: {
  title: string;
  kind: WatcherKind;
  query: string;
  targetPrice?: number;
  intervalMinutes?: number;
}): JarvisWatcher {
  const list = getWatchers();
  const watcher: JarvisWatcher = {
    id: `watch_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: input.title.trim() || input.query.trim(),
    kind: input.kind,
    query: input.query.trim(),
    targetPrice: typeof input.targetPrice === 'number' && Number.isFinite(input.targetPrice) ? input.targetPrice : undefined,
    intervalMinutes: Math.max(1, Math.min(1440, Number(input.intervalMinutes) || 15)),
    active: true,
    createdAt: Date.now(),
  };
  saveWatchers([watcher, ...list]);
  return watcher;
}

export function removeWatcher(idOrTitle: string): boolean {
  const needle = idOrTitle.trim().toLowerCase();
  const list = getWatchers();
  const next = list.filter(
    (w) => w.id.toLowerCase() !== needle && !w.title.toLowerCase().includes(needle) && !w.query.toLowerCase().includes(needle)
  );
  if (next.length === list.length) return false;
  saveWatchers(next);
  return true;
}

export function updateWatcherRun(id: string, lastSummary: string, deactivate = false) {
  const list = getWatchers();
  const next = list.map((w) =>
    w.id === id
      ? { ...w, lastRunAt: Date.now(), lastSummary: lastSummary.slice(0, 300), active: deactivate ? false : w.active }
      : w
  );
  saveWatchers(next);
}
