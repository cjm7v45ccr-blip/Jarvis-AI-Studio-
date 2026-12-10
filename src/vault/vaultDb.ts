import type { DownloadableFile, TaskItem, VaultFolder, VaultItem } from '../types/jarvis';
import { createStarterNotes, extractWikilinks } from './seedNotes';

const DB_NAME = 'jarvis_vault_v1';
const DB_VERSION = 1;
const STORE_ITEMS = 'items';
const STORE_TASKS = 'tasks';
const STORE_DOWNLOADS = 'downloads';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_ITEMS)) {
        db.createObjectStore(STORE_ITEMS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_TASKS)) {
        db.createObjectStore(STORE_TASKS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_DOWNLOADS)) {
        db.createObjectStore(STORE_DOWNLOADS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function runTx<T>(
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    const req = fn(store);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function syncNoteToDisk(item: VaultItem): void {
  if (typeof fetch === 'undefined') return;
  void fetch('/api/notes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: item.id,
      title: item.title,
      folder: item.folder,
      content: item.content,
      summary: item.summary,
      tags: item.tags ?? [],
    }),
  }).catch(() => {});
}

function deleteNoteFromDisk(id: string): void {
  if (typeof fetch === 'undefined') return;
  void fetch(`/api/notes/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
}

function syncAllNotesToDisk(items: VaultItem[]): void {
  if (typeof fetch === 'undefined' || items.length === 0) return;
  void fetch('/api/notes/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      notes: items.map((item) => ({
        id: item.id,
        title: item.title,
        folder: item.folder,
        content: item.content,
        summary: item.summary,
        tags: item.tags ?? [],
      })),
    }),
  }).catch(() => {});
}

export async function getAllVaultItems(): Promise<VaultItem[]> {
  const items = await runTx<VaultItem[]>(STORE_ITEMS, 'readonly', (s) => s.getAll());
  return items.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function putVaultItem(item: VaultItem): Promise<VaultItem> {
  const enriched: VaultItem = {
    ...item,
    links: extractWikilinks(item.content),
    size: new Blob([item.content]).size,
    updatedAt: Date.now(),
  };
  await runTx(STORE_ITEMS, 'readwrite', (s) => s.put(enriched));
  syncNoteToDisk(enriched);
  return enriched;
}

export async function deleteVaultItem(id: string): Promise<void> {
  await runTx(STORE_ITEMS, 'readwrite', (s) => s.delete(id));
  deleteNoteFromDisk(id);
}

export async function initVaultAndSeed(): Promise<{
  items: VaultItem[];
  tasks: TaskItem[];
  downloads: DownloadableFile[];
}> {
  let items = await getAllVaultItems();
  if (items.length === 0) {
    const starters = createStarterNotes();
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_ITEMS, 'readwrite');
      const store = tx.objectStore(STORE_ITEMS);
      for (const note of starters) {
        store.put(note);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    items = await getAllVaultItems();
  }
  syncAllNotesToDisk(items);

  let tasks = await getAllTasks();
  if (tasks.length === 0) {
    const seedTask: TaskItem = {
      id: 'task:bertopad-fcu-islands',
      title: 'Fix 3 disconnected +3.3V copper pour islands on BertoPad F.Cu before ordering PCB',
      completed: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await putTask(seedTask);
    tasks = await getAllTasks();
  }

  const downloads = await getAllDownloads();
  return { items, tasks, downloads };
}

export async function getAllTasks(): Promise<TaskItem[]> {
  const tasks = await runTx<TaskItem[]>(STORE_TASKS, 'readonly', (s) => s.getAll());
  return tasks.sort((a, b) => Number(a.completed) - Number(b.completed) || b.createdAt - a.createdAt);
}

export async function putTask(task: TaskItem): Promise<TaskItem> {
  await runTx(STORE_TASKS, 'readwrite', (s) => s.put(task));
  return task;
}

export async function deleteTask(id: string): Promise<void> {
  await runTx(STORE_TASKS, 'readwrite', (s) => s.delete(id));
}

export async function getAllDownloads(): Promise<DownloadableFile[]> {
  const files = await runTx<DownloadableFile[]>(STORE_DOWNLOADS, 'readonly', (s) => s.getAll());
  return files.sort((a, b) => b.createdAt - a.createdAt);
}

export async function putDownload(file: DownloadableFile): Promise<DownloadableFile> {
  await runTx(STORE_DOWNLOADS, 'readwrite', (s) => s.put(file));
  return file;
}

export function slugifyFilename(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'note';
}

export function normalizeFolder(folder?: string): VaultFolder {
  const clean = (folder || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return clean || 'captures';
}

const DOMAIN_SYNONYMS: Record<string, string[]> = {
  pcb: ['circuit', 'kicad', 'gerber', 'copper', 'trace', 'fr-4', 'solder', 'pour', 'layer'],
  circuit: ['pcb', 'schematic', 'trace', 'copper', 'vias', 'ground', 'power'],
  hardware: ['esp32', 'mcu', 'pcb', 'schematic', 'component', 'pin', 'gpio', 'voltage'],
  firmware: ['arduino', 'platformio', 'c++', 'ino', 'flash', 'ota', 'ble', 'code'],
  encoder: ['rotary', 'ky-040', 'dial', 'knob', 'pulse', 'step'],
  switch: ['cherry', 'mx', 'key', 'keypress', 'macro', 'mechanical', 'switches'],
  display: ['oled', 'i2c', 'screen', 'ssd1306', '128x64', 'panel'],
  imu: ['mpu-6050', 'gyro', 'accelerometer', 'motion', 'sensor', 'orientation'],
  error: ['fix', 'blocker', 'island', 'drc', 'warning', 'disconnected', 'violation'],
  cad: ['enclosure', '3d', 'threejs', 'stl', 'mesh', 'print', 'case', 'box'],
  wifi: ['wireless', 'ble', 'bluetooth', 'network', 'http', 'api', 'server'],
  power: ['3.3v', '5v', 'ldo', 'vcc', 'gnd', 'rail', 'copper', 'pour'],
};

export function searchVaultItems(
  items: VaultItem[],
  query: string
): Array<{ item: VaultItem; score: number; snippet: string }> {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const rawTerms = q
    .split(/[\s,./_-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);

  // Expand with semantic engineering synonyms
  const terms = new Set<string>(rawTerms);
  for (const t of rawTerms) {
    for (const [key, syns] of Object.entries(DOMAIN_SYNONYMS)) {
      if (t === key || t.startsWith(key) || key.startsWith(t)) {
        syns.slice(0, 4).forEach((s) => terms.add(s));
      }
    }
  }

  const termList = Array.from(terms);
  const scored: Array<{ item: VaultItem; score: number; snippet: string }> = [];

  for (const item of items) {
    const titleL = item.title.toLowerCase();
    const pathL = item.path.toLowerCase();
    const summaryL = item.summary.toLowerCase();
    const contentL = item.content.toLowerCase();
    const tagsL = (item.tags ?? []).join(' ').toLowerCase();

    let score = 0;
    if (titleL.includes(q)) score += 35;
    if (pathL.includes(q)) score += 25;
    if (contentL.includes(q)) score += 18;

    for (const t of termList) {
      const isDirectQueryTerm = rawTerms.includes(t);
      const weight = isDirectQueryTerm ? 1.0 : 0.45;

      if (titleL.includes(t)) score += 10 * weight;
      if (pathL.includes(t)) score += 8 * weight;
      if (tagsL.includes(t)) score += 8 * weight;
      if (summaryL.includes(t)) score += 6 * weight;

      if (contentL.includes(t)) {
        const occ = Math.min(6, contentL.split(t).length - 1);
        score += occ * 3 * weight;
      }
    }

    if (score > 0) {
      // Extract most relevant contextual snippet
      let idx = contentL.indexOf(q);
      if (idx === -1 && rawTerms.length > 0) {
        for (const t of rawTerms) {
          const i = contentL.indexOf(t);
          if (i !== -1) {
            idx = i;
            break;
          }
        }
      }
      const start = Math.max(0, idx - 80);
      const snippet =
        idx >= 0
          ? (start > 0 ? '…' : '') +
            item.content.slice(start, start + 240).replace(/\s+/g, ' ').trim() +
            '…'
          : item.summary;
      scored.push({ item, score: Math.round(score), snippet });
    }
  }

  return scored.sort((a, b) => b.score - a.score);
}

export function findVaultItemByIdOrName(items: VaultItem[], idOrName: string): VaultItem | undefined {
  const needle = idOrName.trim().toLowerCase();
  if (!needle) return undefined;

  return (
    items.find((i) => i.id.toLowerCase() === needle) ||
    items.find((i) => i.path.toLowerCase() === needle) ||
    items.find((i) => i.path.toLowerCase().endsWith('/' + needle) || i.path.toLowerCase().endsWith(needle)) ||
    items.find((i) => i.title.toLowerCase() === needle) ||
    items.find((i) => i.title.toLowerCase().includes(needle) || i.path.toLowerCase().includes(needle))
  );
}

export function buildVaultSummaryForModel(
  items: VaultItem[],
  query?: string,
  maxItems = 12
): string {
  if (items.length === 0) return '(Vault is empty)';
  const limit = Math.max(1, maxItems);
  let selected: VaultItem[];
  if (query && query.trim().length >= 2) {
    const ranked = searchVaultItems(items, query).map((r) => r.item);
    const seen = new Set(ranked.map((r) => r.id));
    selected = [...ranked];
    for (const item of items) {
      if (selected.length >= limit) break;
      if (!seen.has(item.id)) {
        selected.push(item);
        seen.add(item.id);
      }
    }
    selected = selected.slice(0, limit);
  } else {
    selected = [...items].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, limit);
  }

  const lines = selected.map(
    (i) =>
      `- [${i.folder}] ${i.path} (id: ${i.id}, kind: ${i.kind}): ${i.title} — ${i.summary.slice(0, 140)}`
  );
  if (items.length > selected.length) {
    lines.push(
      `(...and ${items.length - selected.length} more notes in vault; use search_vault to query all)`
    );
  }
  return lines.join('\n');
}
