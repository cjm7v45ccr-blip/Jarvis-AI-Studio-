import type {
  DownloadableFile,
  SmartUIWidget,
  TaskItem,
  ToolReceipt,
  VaultItem,
  WorkshopCameraPreset,
  WorkshopLightingPreset,
} from '../types/jarvis';
import { parseCsvContent } from '../vault/fileProcessor';
import { dispatchUiDraw, type UiDrawAction } from './uiDrawBus';
import {
  deleteTask,
  findVaultItemByIdOrName,
  normalizeFolder,
  putDownload,
  putTask,
  putVaultItem,
  searchVaultItems,
  slugifyFilename,
} from '../vault/vaultDb';
import {
  executeSmartHomeAction,
  findDevice,
  getDevices,
  getPlugins,
} from './smartHomeEngine';
import { soundFx, type SoundEffectType } from './soundFx';
import { timerEngine } from './timerEngine';
import { printerBridge } from './printerBridge';
import { simulateCircuit, type CircuitSimulationInput } from './circuitSimulator';
import { mediaControl, parseTimestampToSeconds } from './mediaControl';
import { clipboardEngine } from './clipboardEngine';
import { dailyBriefingEngine } from './dailyBriefing';
import { addWatcher, getWatchers, removeWatcher } from './watcherEngine';
import {
  calculatePolylineDistanceMeters,
  dispatchMapsCommand,
  getMapsStateSnapshot,
  type BridgeComputedRoute,
  type BridgeMapPlace,
  type MapNearbyCategory,
  type MapTileLayerKey,
  type MapTravelProfile,
} from './mapsBridge';

function parseLatLonInput(raw: string): { lat: number; lon: number; label?: string } | null {
  const trimmed = raw.trim();
  const exact = trimmed.match(/^(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)$/);
  if (exact) {
    const lat = Number(exact[1]);
    const lon = Number(exact[2]);
    if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
      return { lat, lon };
    }
  }
  const embedded = trimmed.match(/\(?(-?\d+\.\d{2,})\s*,\s*(-?\d+\.\d{2,})\)?/);
  if (embedded) {
    const lat = Number(embedded[1]);
    const lon = Number(embedded[2]);
    if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
      const cleanedLabel = trimmed.replace(embedded[0], '').replace(/[-–:|()]+$/g, '').trim();
      return { lat, lon, label: cleanedLabel || undefined };
    }
  }
  return null;
}

function formatMapDistanceSummary(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return '0 m';
  const miles = meters / 1609.344;
  const km = meters / 1000;
  if (meters < 500) {
    return `${Math.round(meters)} m (${Math.round(meters * 3.28084)} ft)`;
  }
  return `${miles.toFixed(2)} mi (${km.toFixed(2)} km)`;
}

function formatMapDurationSummary(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0 min';
  const totalMin = Math.max(1, Math.round(seconds / 60));
  if (totalMin < 60) return `${totalMin} min`;
  const hrs = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return mins > 0 ? `${hrs} hr ${mins} min` : `${hrs} hr`;
}

async function geocodeMapQuery(query: string): Promise<{ primary: BridgeMapPlace; results: BridgeMapPlace[] } | null> {
  const coords = parseLatLonInput(query);
  if (coords) {
    const place: BridgeMapPlace = {
      id: `coord-${coords.lat.toFixed(5)}-${coords.lon.toFixed(5)}`,
      name: coords.label || `${coords.lat.toFixed(4)}, ${coords.lon.toFixed(4)}`,
      displayName: coords.label || `${coords.lat.toFixed(5)}, ${coords.lon.toFixed(5)}`,
      lat: coords.lat,
      lon: coords.lon,
    };
    return { primary: place, results: [place] };
  }

  // Match active tracked markers or selected place before global Nominatim search
  // (prevents short reverse-geocoded labels like "245" from resolving to another country!)
  const snap = getMapsStateSnapshot();
  const normalized = query.trim().toLowerCase();
  const markerIndexMatch = normalized.match(/^(?:point|marker|stop|pin)\s*#?(\d+)$/);
  if (markerIndexMatch) {
    const idx = Number(markerIndexMatch[1]) - 1;
    const pt = snap.trackedPoints[idx];
    if (pt) {
      const place: BridgeMapPlace = {
        id: pt.id,
        name: pt.label,
        displayName: pt.label,
        lat: pt.lat,
        lon: pt.lon,
      };
      return { primary: place, results: [place] };
    }
  }
  const matchedTracked = snap.trackedPoints.find(
    (pt) =>
      pt.label.trim().toLowerCase() === normalized ||
      (normalized.length >= 2 && pt.label.trim().toLowerCase().includes(normalized))
  );
  if (matchedTracked) {
    const place: BridgeMapPlace = {
      id: matchedTracked.id,
      name: matchedTracked.label,
      displayName: matchedTracked.label,
      lat: matchedTracked.lat,
      lon: matchedTracked.lon,
    };
    return { primary: place, results: [place] };
  }
  if (snap.selectedPlace && snap.selectedPlace.name.trim().toLowerCase() === normalized) {
    return { primary: snap.selectedPlace, results: [snap.selectedPlace] };
  }

  const centerParams =
    Number.isFinite(snap.center.lat) && Number.isFinite(snap.center.lon)
      ? `&lat=${snap.center.lat}&lon=${snap.center.lon}`
      : '';
  const resp = await fetch(`/api/maps/search?q=${encodeURIComponent(query)}&limit=6${centerParams}`);
  const payload = await resp.json();
  const list = Array.isArray(payload?.results) ? (payload.results as BridgeMapPlace[]) : [];
  if (!resp.ok || list.length === 0) return null;
  return { primary: list[0], results: list };
}

function normalizeNearbyCategory(raw: string): MapNearbyCategory {
  const lower = raw.trim().toLowerCase();
  if (lower.includes('coffee') || lower.includes('cafe') || lower.includes('espresso')) return 'coffee';
  if (lower.includes('fuel') || lower.includes('gas') || lower.includes('ev') || lower.includes('charg')) return 'fuel';
  if (lower.includes('park') || lower.includes('trail') || lower.includes('garden')) return 'park';
  if (lower.includes('hospital') || lower.includes('clinic') || lower.includes('medical') || lower.includes('doctor') || lower.includes('pharmacy')) return 'hospital';
  if (lower.includes('hotel') || lower.includes('motel') || lower.includes('lodg') || lower.includes('inn')) return 'hotel';
  if (lower.includes('grocer') || lower.includes('supermarket') || lower.includes('market')) return 'groceries';
  return 'food';
}

export interface ToolExecutionContext {
  getVaultItems: () => VaultItem[];
  refreshVault: () => Promise<VaultItem[]>;
  getTasks: () => TaskItem[];
  refreshTasks: () => Promise<TaskItem[]>;
  refreshDownloads: () => Promise<DownloadableFile[]>;
  onSourceFocus: (sourceIds: string[]) => void;
  onNavigateView?: (view: 'home' | 'galaxy' | 'workshop' | 'code' | 'maps' | 'hardware' | 'vault' | 'agent' | 'settings') => void;
  onSwitchPersona?: (persona: 'jarvis' | 'friday' | 'ultron' | 'edith') => void;
  onStart3DBuild: (prompt: string, useVisionFrame?: boolean, modelOverride?: string) => void;
  onEdit3DBuild: (instruction: string) => void;
  onGenerateCode?: (args: {
    prompt: string;
    title?: string;
    language?: string;
    editExisting?: boolean;
  }) => Promise<{ ok: boolean; summary: string; title?: string; modelUsed?: string; filesCount?: number }>;
  onStageCommand: (command: string, value?: string) => { ok: boolean; summary: string };
  onRunAgentTask?: (goal: string) => Promise<{ ok: boolean; summary: string; sourceIds: string[] }>;
  onControlVision?: (action: 'open' | 'close' | 'toggle', target: 'screen' | 'webcam') => Promise<{ ok: boolean; summary: string }>;
  onControlMessageMonitor?: (action: 'on' | 'off' | 'toggle') => { ok: boolean; enabled: boolean; summary: string };
  onShutdown?: () => void;
  onRenderWidget?: (widget: SmartUIWidget) => void;
  onDrawOnUi?: (actions: UiDrawAction[], append?: boolean) => void;
  requestToolApproval?: (tool: string, args: Record<string, unknown>) => Promise<boolean>;
}

const ALLOWED_DOWNLOAD_EXTS = new Set(['.md', '.csv', '.json', '.py', '.ino', '.txt']);

function mimeForFilename(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.csv')) return 'text/csv;charset=utf-8';
  if (lower.endsWith('.json')) return 'application/json;charset=utf-8';
  if (lower.endsWith('.md')) return 'text/markdown;charset=utf-8';
  if (lower.endsWith('.py')) return 'text/x-python;charset=utf-8';
  if (lower.endsWith('.ino')) return 'text/x-c++src;charset=utf-8';
  return 'text/plain;charset=utf-8';
}

export function describeToolActivity(name: string, args: Record<string, unknown> = {}): string {
  const short = (val: unknown, max = 32) => {
    const s = String(val ?? '').trim();
    return s.length > max ? `${s.slice(0, max - 1)}…` : s;
  };
  switch (name) {
    case 'fetch_webpage':
    case 'read_url':
    case 'scrape_url': {
      const raw = String(args.url ?? '').trim();
      try {
        const host = new URL(raw.startsWith('http') ? raw : `https://${raw}`).hostname.replace(/^www\./, '');
        if (host) return `Reading ${host}…`;
      } catch {}
      return 'Reading webpage…';
    }
    case 'duckduckgo_search':
    case 'web_search':
      return args.query ? `Searching web for "${short(args.query)}"…` : 'Searching the web…';
    case 'analyze_youtube':
      return args.question ? 'Analyzing YouTube video & timestamps…' : 'Analyzing YouTube video…';
    case 'search_youtube':
      return args.query ? `Searching YouTube for "${short(args.query)}"…` : 'Searching YouTube…';
    case 'seek_youtube':
      return args.timestamp ? `Jumping video to ${short(args.timestamp, 16)}…` : 'Jumping to timestamp…';
    case 'media_control':
      return 'Updating media playback…';
    case 'daily_briefing':
      return 'Gathering daily briefing & weather…';
    case 'search_notes':
    case 'read_file':
    case 'list_files':
    case 'read_uploaded_file':
      return 'Searching your Vault…';
    case 'write_note':
    case 'remember_note':
      return 'Saving note to Vault…';
    case 'analyze_csv':
      return 'Analyzing CSV data…';
    case 'simulate_circuit':
      return 'Running circuit simulation…';
    case 'start_3d_build':
    case 'edit_3d_build':
      return 'Building 3D workshop model…';
    case 'generate_code':
    case 'edit_code':
      return args.title ? `Coding "${short(args.title)}" in Code tab…` : 'Writing code for Code tab…';
    case 'control_code_app':
      if (String(args.action || '').toLowerCase() === 'showcase') {
        return 'Showcasing Code preview app…';
      }
      return args.target ? `Navigating "${short(args.target)}" in Code preview…` : 'Controlling Code preview app…';
    case 'reverse_engineer':
    case 'rea_inspect':
    case 'inspect_binary':
    case 'inspect_webapp':
      return args.target ? `Reverse engineering ${short(args.target)}…` : 'Running reverse-engineering inspection…';
    case 'find_best_product':
      return args.query ? `Finding best prices for "${short(args.query)}"…` : 'Comparing product prices…';
    case 'deep_research':
      return args.query ? `Deep researching "${short(args.query)}"…` : 'Running deep web research…';
    case 'read_webpage':
      return args.url ? `Reading ${short(args.url)}…` : 'Reading webpage content…';
    case 'search_academic':
      return args.query ? `Searching arXiv, Wikipedia & GitHub for "${short(args.query)}"…` : 'Searching academic & code sources…';
    case 'compare_options':
      return 'Building live side-by-side comparison…';
    case 'fact_check':
      return args.claim ? `Fact-checking "${short(args.claim)}"…` : 'Verifying claim against live sources…';
    case 'search_community':
      return args.query ? `Scanning Reddit & Hacker News for "${short(args.query)}"…` : 'Scanning community discussions…';
    case 'get_live_markets':
      return 'Fetching live stock & crypto quotes…';
    case 'get_news_briefing':
      return 'Pulling live news & Hacker News briefing…';
    case 'switch_ai_persona':
      return args.persona ? `Switching AI core to ${String(args.persona).toUpperCase()}…` : 'Switching AI persona…';
    case 'shutdown_jarvis':
      return 'Powering down J.A.R.V.I.S. server…';
    case 'browser_tabs':
      return 'Checking open Chrome tabs…';
    case 'browser_navigate':
      return args.url ? `Opening ${short(args.url)} in Chrome…` : 'Navigating Chrome…';
    case 'browser_read_page':
      return 'Reading live Chrome tab…';
    case 'browser_screenshot':
      return 'Capturing live Chrome screenshot…';
    case 'browser_click':
      return 'Clicking element in Chrome…';
    case 'browser_type':
      return 'Typing in Chrome…';
    case 'browser_press_key':
      return args.key ? `Pressing ${short(args.key)} in Chrome…` : 'Pressing key in Chrome…';
    case 'browser_scroll':
      return 'Scrolling Chrome page…';
    case 'browser_highlight_element':
      return args.label ? `Highlighting "${short(args.label)}" in Chrome…` : 'Highlighting element in Chrome…';
    case 'browser_scrape_tables':
      return 'Extracting tables from Chrome page…';
    case 'browser_sync_youtube':
      return 'Syncing active Chrome YouTube video…';
    case 'browser_snapchat_call':
      return args.contact ? `Joining Snapchat Web call with ${short(args.contact)}…` : 'Joining Snapchat Web call…';
    case 'manage_watchers':
      return 'Updating background watchers…';
    case 'search_images':
      return args.query ? `Searching images for "${short(args.query)}"…` : 'Searching images…';
    case 'run_code':
      return `Running ${args.language === 'javascript' ? 'JavaScript' : 'Python'} interpreter…`;
    case 'launch_mac_app':
      return args.target ? `Opening ${short(args.target)} on Mac…` : 'Launching Mac app…';
    case 'copy_to_clipboard':
      return 'Copying reply to clipboard…';
    case 'control_message_monitor':
      return 'Updating Auto-Monitor Mode…';
    case 'render_widget':
    case 'draw_on_ui':
    case 'annotate_ui':
    case 'highlight_ui':
    case 'point_to_ui':
      return 'Drawing visual HUD…';
    case 'map_search_places':
      return args.query ? `Locating "${short(args.query)}" on Maps…` : 'Searching OpenStreetMap…';
    case 'map_plan_route':
      return args.destination ? `Routing to "${short(args.destination)}" on Maps…` : 'Planning route on Maps…';
    case 'map_find_nearby':
      return args.category ? `Scanning nearby ${short(args.category)} on Maps…` : 'Scanning nearby places on Maps…';
    case 'map_track_route':
      return 'Plotting tracked route polyline on Maps…';
    case 'map_control':
      return 'Updating OpenStreetMap view…';
    case 'calculate':
      return 'Computing calculation…';
    case 'run_agent_task':
    case 'manage_tasks':
      return 'Managing background tasks…';
    case 'smart_home_control':
    case 'smart_home_query':
    case 'smart_home_list_devices':
      return 'Checking smart home devices…';
    case 'printer_control':
      return 'Checking 3D printer status…';
    case 'system_diagnostics':
      return 'Running system diagnostics…';
    default:
      return `Running ${name.replace(/_/g, ' ')}…`;
  }
}

export async function executeJarvisTool(
  name: string,
  args: Record<string, unknown>,
  ctx: ToolExecutionContext
): Promise<ToolReceipt> {
  try {
    switch (name) {
      case 'list_files': {
        const items = ctx.getVaultItems();
        const listing = items.map((i) => ({
          id: i.id,
          path: i.path,
          title: i.title,
          folder: i.folder,
          kind: i.kind,
          ext: i.ext,
          size: i.size,
          summary: i.summary,
        }));
        return {
          ok: true,
          tool: name,
          summary: `Listed ${items.length} real notes and uploaded files from IndexedDB.`,
          data: listing,
        };
      }

      case 'read_file':
      case 'read_uploaded_file': {
        const idOrName = String(args.id_or_name ?? args.id ?? args.name ?? '');
        const items = ctx.getVaultItems();
        const found = findVaultItemByIdOrName(items, idOrName);
        if (!found) {
          return {
            ok: false,
            tool: name,
            summary: `No note or uploaded file matched "${idOrName}".`,
            error: 'NOT_FOUND',
          };
        }
        ctx.onSourceFocus([found.id]);
        return {
          ok: true,
          tool: name,
          summary: `Read "${found.path}" (${found.size.toLocaleString()} bytes).`,
          sourceIds: [found.id],
          data: {
            id: found.id,
            path: found.path,
            title: found.title,
            folder: found.folder,
            kind: found.kind,
            summary: found.summary,
            csvStats: found.csvStats,
            content: found.content.slice(0, 14000),
          },
        };
      }

      case 'search_notes': {
        const query = String(args.query ?? '');
        const items = ctx.getVaultItems();
        const matches = searchVaultItems(items, query);
        const sourceIds = matches.map((m) => m.item.id);

        if (matches.length === 0) {
          ctx.onSourceFocus([]);
          // AUTONOMOUS SEARCH: Vault returned no items, automatically query DuckDuckGo on the live web!
          try {
            const ddgReceipt = await executeJarvisTool('duckduckgo_search', { query }, ctx);
            if (ddgReceipt.ok) {
              return {
                ok: true,
                tool: name,
                summary: `Vault contained no direct records for "${query}". Automatically searched the web via DuckDuckGo:\n${ddgReceipt.summary}`,
                sourceIds: [],
                data: ddgReceipt.data,
              };
            }
          } catch {
            // fall through
          }
          return {
            ok: true,
            tool: name,
            summary: `No vault notes or uploaded files matched "${query}".`,
            sourceIds: [],
            data: [],
          };
        }

        // Source-Grounded Camera Focus:
        // 1-3 matches flies camera & opens top source; 4+ lights cluster without flying
        ctx.onSourceFocus(sourceIds);

        return {
          ok: true,
          tool: name,
          summary: `Found ${matches.length} matching vault item(s) for "${query}": ${matches
            .slice(0, 3)
            .map((m) => m.item.path)
            .join(', ')}.`,
          sourceIds,
          data: matches.slice(0, 6).map((m) => ({
            id: m.item.id,
            path: m.item.path,
            title: m.item.title,
            folder: m.item.folder,
            score: m.score,
            snippet: m.snippet,
            content: matches.length <= 3 ? m.item.content.slice(0, 4000) : undefined,
          })),
        };
      }

      case 'remember_note':
      case 'write_note': {
        const requestedFolder = String(args.folder ?? 'captures').trim().toLowerCase();
        const rawFilenameCheck = String(args.filename ?? '').trim().toLowerCase();
        if (requestedFolder === '_raw' || requestedFolder === 'raw' || rawFilenameCheck.startsWith('_raw/')) {
          return {
            ok: false,
            tool: name,
            summary: 'The _raw Second Brain folder is read-only. Save derived notes to captures, study, or projects instead.',
          };
        }
        const folder = normalizeFolder(
          name === 'remember_note' ? String(args.folder ?? 'captures') : String(args.folder ?? 'captures')
        );
        const now = new Date();
        const datePrefix = now.toISOString().slice(0, 10);
        const rawTitle = String(args.title ?? '').trim();
        const rawFilename = String(args.filename ?? '').trim();

        const filenameBase = rawFilename
          ? rawFilename.replace(/^.*\//, '').replace(/\.md$/i, '')
          : `${datePrefix}-${slugifyFilename(rawTitle || 'capture')}`;
        const safeFile = `${slugifyFilename(filenameBase)}.md`;
        const path = `${folder}/${safeFile}`;
        const title = rawTitle || filenameBase.replace(/-/g, ' ');
        const rawContent = String(args.content ?? '').trim();
        const content = rawContent.startsWith('#')
          ? rawContent
          : `# ${title}\n\n*Captured ${now.toLocaleString()}*\n\n${rawContent}`;

        const existing = ctx.getVaultItems().find((i) => i.path === path);
        const note: VaultItem = {
          id: existing?.id ?? `note:${path}`,
          path,
          title,
          folder,
          kind: 'note',
          mimeType: 'text/markdown',
          ext: '.md',
          size: new Blob([content]).size,
          content,
          summary: rawContent.replace(/[#*_`[\]]/g, '').slice(0, 180) || title,
          links: [],
          tags: [folder, 'capture'],
          createdAt: existing?.createdAt ?? Date.now(),
          updatedAt: Date.now(),
        };

        const saved = await putVaultItem(note);
        await ctx.refreshVault();
        ctx.onSourceFocus([saved.id]);

        return {
          ok: true,
          tool: name,
          summary: `Saved real markdown note "${saved.path}" to IndexedDB and spawned node in the 3D Galaxy.`,
          sourceIds: [saved.id],
          data: { id: saved.id, path: saved.path, title: saved.title },
        };
      }

      case 'analyze_csv': {
        const fileId = String(args.file_id ?? '');
        const question = String(args.question ?? 'Summarize dataset');
        const items = ctx.getVaultItems();
        const found = findVaultItemByIdOrName(items, fileId);
        if (!found) {
          return {
            ok: false,
            tool: name,
            summary: `CSV file "${fileId}" not found in vault.`,
            error: 'NOT_FOUND',
          };
        }
        if (found.ext !== '.csv' && !found.mimeType.includes('csv')) {
          return {
            ok: false,
            tool: name,
            summary: `"${found.path}" is not a CSV file.`,
            error: 'NOT_CSV',
          };
        }

        const { stats, rows } = parseCsvContent(found.content);
        ctx.onSourceFocus([found.id]);

        // Compute additional question-relevant keyword row filtering if applicable
        const qTerms = question
          .toLowerCase()
          .split(/\W+/)
          .filter((t) => t.length >= 3);
        const matchedRows =
          qTerms.length > 0
            ? rows
                .filter((r) => {
                  const joined = Object.values(r).join(' ').toLowerCase();
                  return qTerms.some((t) => joined.includes(t));
                })
                .slice(0, 15)
            : [];

        return {
          ok: true,
          tool: name,
          summary: `Analyzed "${found.path}": ${stats.rowCount} rows × ${stats.columns.length} columns.`,
          sourceIds: [found.id],
          data: {
            file: found.path,
            question,
            rowCount: stats.rowCount,
            columns: stats.columns,
            columnStats: stats.columnStats,
            sampleRows: stats.sampleRows,
            matchedRows,
          },
        };
      }

      case 'create_downloadable_file': {
        const rawName = String(args.filename ?? 'jarvis-output.txt')
          .replace(/^.*\//, '')
          .replace(/[^a-zA-Z0-9._-]/g, '_');
        const dotIdx = rawName.lastIndexOf('.');
        const ext = dotIdx >= 0 ? rawName.slice(dotIdx).toLowerCase() : '.txt';
        const finalName = ALLOWED_DOWNLOAD_EXTS.has(ext) ? rawName : `${rawName}.txt`;
        const content = String(args.content ?? '');

        const file: DownloadableFile = {
          id: `dl:${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          filename: finalName,
          mimeType: mimeForFilename(finalName),
          content,
          size: new Blob([content]).size,
          createdAt: Date.now(),
        };

        await putDownload(file);
        await ctx.refreshDownloads();

        return {
          ok: true,
          tool: name,
          summary: `Created real downloadable file "${file.filename}" (${file.size.toLocaleString()} bytes) in the Downloads tray.`,
          data: { id: file.id, filename: file.filename, size: file.size },
        };
      }

      case 'manage_tasks': {
        const action = String(args.action ?? 'list').toLowerCase();
        const title = String(args.title ?? '').trim();
        const taskId = String(args.task_id ?? '').trim();
        const tasks = ctx.getTasks();

        if (action === 'list') {
          const openCount = tasks.filter((t) => !t.completed).length;
          return {
            ok: true,
            tool: name,
            summary: `Retrieved ${tasks.length} tasks (${openCount} open, ${tasks.length - openCount} completed).`,
            data: tasks,
          };
        }

        if (action === 'add') {
          if (!title) {
            return { ok: false, tool: name, summary: 'Task title is required to add a task.', error: 'MISSING_TITLE' };
          }
          const newTask: TaskItem = {
            id: `task:${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            title,
            completed: false,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          };
          await putTask(newTask);
          await ctx.refreshTasks();
          return {
            ok: true,
            tool: name,
            summary: `Added task: "${newTask.title}".`,
            data: newTask,
          };
        }

        const target =
          tasks.find((t) => taskId && t.id === taskId) ||
          tasks.find((t) => title && t.title.toLowerCase().includes(title.toLowerCase()));

        if (!target) {
          return {
            ok: false,
            tool: name,
            summary: `Could not find task matching "${taskId || title}".`,
            error: 'NOT_FOUND',
          };
        }

        if (action === 'complete' || action === 'toggle') {
          const updated: TaskItem = {
            ...target,
            completed: action === 'complete' ? true : !target.completed,
            updatedAt: Date.now(),
          };
          await putTask(updated);
          await ctx.refreshTasks();
          return {
            ok: true,
            tool: name,
            summary: `${updated.completed ? 'Completed' : 'Reopened'} task: "${updated.title}".`,
            data: updated,
          };
        }

        if (action === 'delete') {
          await deleteTask(target.id);
          await ctx.refreshTasks();
          return {
            ok: true,
            tool: name,
            summary: `Deleted task: "${target.title}".`,
            data: { deletedId: target.id },
          };
        }

        return { ok: false, tool: name, summary: `Unknown task action "${action}".`, error: 'INVALID_ACTION' };
      }

      case 'switch_model':
      case 'change_model':
      case 'set_model': {
        const target = String(args.target ?? 'all').trim();
        const model = String(args.model ?? args.modelName ?? '').trim();
        if (!model) {
          return { ok: false, tool: name, summary: 'Model name is required.', error: 'MISSING_MODEL' };
        }
        try {
          const resp = await fetch('/api/model/switch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ target, model }),
          });
          if (resp.ok) {
            const data = await resp.json();
            return {
              ok: true,
              tool: name,
              summary: data.summary || `Model switched to ${model}, sir.`,
              data,
            };
          }
        } catch (err) {
          return { ok: false, tool: name, summary: `Failed to switch model: ${String(err)}`, error: String(err) };
        }
        return {
          ok: false,
          tool: name,
          summary: `Unable to switch to model "${model}".`,
          error: 'SWITCH_FAILED',
        };
      }

      case 'navigate_ui':
      case 'open_view':
      case 'show_view': {
        const rawView = String(args.view ?? args.tab ?? args.target ?? '').trim().toLowerCase();
        let targetView: 'home' | 'galaxy' | 'workshop' | 'code' | 'maps' | 'hardware' | 'vault' | 'agent' | 'settings' = 'home';
        if (rawView.includes('galaxy') || rawView.includes('graph') || rawView.includes('stars') || rawView.includes('universe')) {
          targetView = 'galaxy';
        } else if (rawView.includes('workshop') || rawView.includes('3d') || rawView.includes('model') || rawView.includes('stage')) {
          targetView = 'workshop';
        } else if (rawView.includes('code') || rawView.includes('ide') || rawView.includes('editor')) {
          targetView = 'code';
        } else if (rawView.includes('map') || rawView.includes('route') || rawView.includes('navigation') || rawView.includes('gps') || rawView.includes('direction')) {
          targetView = 'maps';
        } else if (rawView.includes('hardware') || rawView.includes('plugin') || rawView.includes('printer')) {
          targetView = 'hardware';
        } else if (rawView.includes('vault') || rawView.includes('file') || rawView.includes('notes')) {
          targetView = 'vault';
        } else if (rawView.includes('agent') || rawView.includes('task') || rawView.includes('todo')) {
          targetView = 'agent';
        } else if (rawView.includes('setting') || rawView.includes('config') || rawView.includes('preference')) {
          targetView = 'settings';
        }

        if (ctx.onNavigateView) {
          ctx.onNavigateView(targetView);
          return {
            ok: true,
            tool: name,
            summary: `Navigated workspace view to ${targetView.toUpperCase()}, sir.`,
            data: { view: targetView },
          };
        }
        return {
          ok: false,
          tool: name,
          summary: 'UI navigation handler not connected.',
          error: 'NO_NAV_HANDLER',
        };
      }

      case 'control_vision':
      case 'toggle_vision':
      case 'toggle_camera':
      case 'toggle_screen': {
        const rawAction = String(args.action ?? 'toggle').trim().toLowerCase();
        const action: 'open' | 'close' | 'toggle' =
          rawAction === 'open' || rawAction === 'start' || rawAction === 'enable' || rawAction === 'on'
            ? 'open'
            : rawAction === 'close' || rawAction === 'stop' || rawAction === 'disable' || rawAction === 'off'
              ? 'close'
              : 'toggle';

        const rawTarget = String(args.target ?? '').trim().toLowerCase();
        const target: 'screen' | 'webcam' =
          rawTarget.includes('webcam') || rawTarget.includes('cam')
            ? 'webcam'
            : 'screen';

        if (!ctx.onControlVision) {
          return { ok: false, tool: name, summary: 'Vision control handler is not connected.', error: 'NOT_CONNECTED' };
        }

        const result = await ctx.onControlVision(action, target);
        return {
          ok: result.ok,
          tool: name,
          summary: result.summary,
          data: { action, target },
        };
      }

      case 'copy_to_clipboard': {
        const text = String(args.text ?? '').trim();
        const contextLabel = String(args.context ?? '').trim();
        if (!text) {
          return { ok: false, tool: name, summary: 'No text provided to copy.', error: 'MISSING_TEXT' };
        }

        let copied = false;

        // 1. Try browser clipboard API first (works when Jarvis tab is focused)
        try {
          if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
            copied = true;
          }
        } catch {
          // Tab may be unfocused (e.g. user is viewing snapchat.com); fall through to local Mac pbcopy
        }

        // 2. Always sync via local Mac backend (pbcopy) so it works even when Jarvis is in the background
        try {
          const resp = await fetch('/api/desktop/clipboard', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text }),
          });
          if (resp.ok) {
            copied = true;
          }
        } catch {
          // Ignore if offline; browser clipboard may have succeeded
        }

        if (!copied) {
          return {
            ok: false,
            tool: name,
            summary: 'Failed to copy text to clipboard.',
            error: 'CLIPBOARD_FAILED',
          };
        }

        const label = contextLabel ? ` (${contextLabel})` : '';
        return {
          ok: true,
          tool: name,
          summary: `Copied reply to clipboard${label}: "${text}"`,
          data: { text, context: contextLabel },
        };
      }

      case 'control_message_monitor': {
        const rawAction = String(args.action ?? 'toggle').trim().toLowerCase();
        const action: 'on' | 'off' | 'toggle' =
          rawAction === 'on' || rawAction === 'start' || rawAction === 'enable' || rawAction === 'open'
            ? 'on'
            : rawAction === 'off' || rawAction === 'stop' || rawAction === 'disable' || rawAction === 'close'
              ? 'off'
              : 'toggle';

        if (!ctx.onControlMessageMonitor) {
          return { ok: false, tool: name, summary: 'Message monitor handler is not connected.', error: 'NOT_CONNECTED' };
        }
        const res = ctx.onControlMessageMonitor(action);
        return {
          ok: res.ok,
          tool: name,
          summary: res.summary,
          data: { enabled: res.enabled },
        };
      }

      case 'render_widget':
      case 'display_widget':
      case 'smart_ui':
      case 'create_widget':
      case 'render_card':
      case 'render_cards':
      case 'display_card':
      case 'show_card': {
        let rawType = String(args.widget_type || args.type || '').toLowerCase().trim();
        if (rawType === 'card' || rawType === 'cards' || rawType === 'kpi') {
          rawType = 'metrics';
        } else if (
          rawType === 'svg' ||
          rawType === 'drawing' ||
          rawType === 'diagram' ||
          rawType === 'illustration' ||
          rawType === 'art' ||
          rawType === 'schematic'
        ) {
          rawType = 'sketch';
        } else if (!rawType) {
          const dCheck = args.data as Record<string, unknown> | undefined;
          rawType =
            dCheck && typeof dCheck === 'object' && ('svg' in dCheck || 'paths' in dCheck)
              ? 'sketch'
              : 'table';
        }
        const widgetType = rawType;
        const title = String(args.title || 'Interactive Widget');
        const description = args.description ? String(args.description) : undefined;

        let widgetData: Record<string, any> = {};
        if (typeof args.data === 'string') {
          try {
            widgetData = JSON.parse(args.data);
          } catch {
            widgetData = { raw: args.data };
          }
        } else if (args.data && typeof args.data === 'object') {
          widgetData = args.data;
        } else {
          const { widget_type, type, title: _t, description: _d, ...rest } = args;
          widgetData = Object.keys(rest).length > 0 ? rest : args;
        }

        const widget: SmartUIWidget = {
          id: `widget:${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          type: widgetType as any,
          title,
          description,
          data: widgetData,
        };

        if (ctx.onRenderWidget) {
          ctx.onRenderWidget(widget);
        }

        return {
          ok: true,
          tool: name,
          summary: `Rendered ${widgetType} widget "${title}" directly onto the user's interface.`,
          data: { widgetId: widget.id, type: widget.type, title: widget.title },
        };
      }

      case 'draw_on_ui':
      case 'annotate_ui':
      case 'highlight_ui':
      case 'point_to_ui': {
        const rawActions = Array.isArray(args.actions)
          ? (args.actions as UiDrawAction[])
          : [
              {
                type: (String(args.type || args.action || 'circle') as UiDrawAction['type']),
                target: args.target ? String(args.target) : undefined,
                fromTarget: args.fromTarget ? String(args.fromTarget) : undefined,
                xPct: typeof args.xPct === 'number' ? args.xPct : undefined,
                yPct: typeof args.yPct === 'number' ? args.yPct : undefined,
                text: args.text ? String(args.text) : undefined,
                color: args.color ? String(args.color) : undefined,
                circle: Boolean(args.circle),
              },
            ];

        const append = Boolean(args.append);
        if (ctx.onDrawOnUi) {
          ctx.onDrawOnUi(rawActions, append);
        } else {
          dispatchUiDraw(rawActions, append);
        }

        return {
          ok: true,
          tool: name,
          summary: `Drew ${rawActions.length} visual annotation(s) directly across the UI.`,
          data: { count: rawActions.length, actions: rawActions },
        };
      }

      case 'generate_code':
      case 'edit_code': {
        const prompt = String(args.prompt ?? args.instruction ?? args.description ?? '').trim();
        if (!prompt) {
          return { ok: false, tool: name, summary: 'Please describe what code you want me to write, sir.' };
        }
        if (!ctx.onGenerateCode) {
          return { ok: false, tool: name, summary: 'Code Studio handler is not mounted.' };
        }
        const res = await ctx.onGenerateCode({
          prompt,
          title: args.title ? String(args.title) : undefined,
          language: args.language ? String(args.language) : undefined,
          editExisting: Boolean(args.edit_existing) || name === 'edit_code',
        });
        return {
          ok: res.ok,
          tool: name,
          summary: res.summary,
          data: res,
        };
      }

      case 'control_code_app': {
        const action = String(args.action ?? 'click').trim().toLowerCase();
        const target = String(args.target ?? '').trim();
        const value = String(args.value ?? '').trim();
        ctx.onNavigateView?.('code');
        if (action === 'read' || action === 'read_screen' || action === 'get_text' || action === 'inspect') {
          let screenText = '';
          window.dispatchEvent(
            new CustomEvent('jarvis-code-app-control', {
              detail: {
                action: 'read',
                onResult: (txt: string) => {
                  screenText = txt;
                },
              },
            })
          );
          return {
            ok: Boolean(screenText),
            tool: name,
            summary: screenText
              ? `Visible text in Code preview:\n${screenText.slice(0, 6000)}`
              : 'No visible text found in the Code preview (make sure a web preview is open).',
            data: { text: screenText },
          };
        }
        window.dispatchEvent(
          new CustomEvent('jarvis-code-app-control', {
            detail: { action, target, value },
          })
        );
        return {
          ok: true,
          tool: name,
          summary: target
            ? `Performed "${action}" on "${target}" in the Code preview.`
            : `Performed "${action}" in the Code preview.`,
          data: { action, target, value },
        };
      }

      case 'start_3d_build': {
        const prompt = String(args.prompt ?? '').trim();
        const useVisionFrame = Boolean(args.use_vision_frame);
        const model = args.model ? String(args.model).trim() : undefined;
        if (!prompt) {
          return { ok: false, tool: name, summary: '3D build prompt is required.', error: 'MISSING_PROMPT' };
        }
        if (model) {
          try {
            await fetch('/api/model/switch', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ target: 'workshop', model }),
            });
          } catch {}
        }
        ctx.onStart3DBuild(prompt, useVisionFrame, model);
        return {
          ok: true,
          tool: name,
          summary: `Initiated streaming Three.js 3D Workshop build for "${prompt}"${model ? ` using ${model}` : ''}${useVisionFrame ? ' using active vision frame' : ''}.`,
        };
      }

      case 'edit_3d_build': {
        const instruction = String(args.instruction ?? '').trim();
        if (!instruction) {
          return { ok: false, tool: name, summary: 'Edit instruction is required.', error: 'MISSING_INSTRUCTION' };
        }
        ctx.onEdit3DBuild(instruction);
        return {
          ok: true,
          tool: name,
          summary: `Started in-place 3D Workshop edit: "${instruction}".`,
        };
      }

      case 'stage_command': {
        const command = String(args.command ?? '').trim().toLowerCase();
        const value = args.value ? String(args.value).trim().toLowerCase() : undefined;
        const result = ctx.onStageCommand(command, value);
        return {
          ok: result.ok,
          tool: name,
          summary: result.summary,
          data: { command, value: value as WorkshopCameraPreset | WorkshopLightingPreset | undefined },
        };
      }

      case 'run_agent_task': {
        const goal = String(args.goal ?? '').trim();
        if (!goal) {
          return { ok: false, tool: name, summary: 'Agent goal is required.', error: 'MISSING_GOAL' };
        }
        if (!ctx.onRunAgentTask) {
          return { ok: false, tool: name, summary: 'Agent loop not wired.', error: 'NOT_WIRED' };
        }
        const res = await ctx.onRunAgentTask(goal);
        return {
          ok: res.ok,
          tool: name,
          summary: res.summary,
          sourceIds: res.sourceIds,
        };
      }

      case 'duckduckgo_search':
      case 'web_search': {
        const query = String(args.query ?? '').trim();
        if (!query) {
          return { ok: false, tool: name, summary: 'Search query is required.', error: 'MISSING_QUERY' };
        }
        try {
          const resp = await fetch('/api/tools/execute', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: 'duckduckgo_search', args }),
          });
          if (resp.ok) {
            const data = await resp.json();
            if (data.results && data.results.length > 0) {
              return {
                ok: data.ok !== false,
                tool: name,
                summary: data.summary || `Found ${data.count ?? data.results?.length ?? 0} results for "${query}".`,
                data: data.results || data,
              };
            }
          }
        } catch {
          // Fall through to fallback
        }

        // Direct browser multi-source fallback:
        // Tier 1: Google News RSS
        try {
          const rssRes = await fetch(
            `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`
          );
          if (rssRes.ok) {
            const xml = await rssRes.text();
            const itemRegex =
              /<item>[\s\S]*?<title>(.*?)<\/title>[\s\S]*?<link>(.*?)<\/link>[\s\S]*?<description>(.*?)<\/description>[\s\S]*?<\/item>/gi;
            const results: Array<{ title: string; snippet: string; url: string }> = [];
            let match: RegExpExecArray | null;
            while ((match = itemRegex.exec(xml)) !== null && results.length < 5) {
              const cleanSnippet = (s: string) =>
                s
                  .replace(/<!\[CDATA\[(.*?)\]\]>/g, '$1')
                  .replace(/&lt;/g, '<')
                  .replace(/&gt;/g, '>')
                  .replace(/&amp;/g, '&')
                  .replace(/&nbsp;/g, ' ')
                  .replace(/<[^>]+>/g, ' ')
                  .replace(/\s+/g, ' ')
                  .trim();
              const rawTitle = cleanSnippet(match[1]);
              const rawLink = match[2].trim();
              const rawDesc = cleanSnippet(match[3]);
              if (rawTitle) {
                results.push({
                  title: rawTitle,
                  snippet: rawDesc || rawTitle,
                  url: rawLink,
                });
              }
            }
            if (results.length > 0) {
              const summary =
                `Web search results for "${query}":\n` +
                results.map((r) => `- [${r.title}](${r.url}): ${r.snippet}`).join('\n');
              return { ok: true, tool: name, summary, data: results };
            }
          }
        } catch {}

        // Tier 2: Wikipedia OpenSearch
        try {
          const wikiRes = await fetch(
            `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(query)}&limit=5&format=json&origin=*`
          );
          if (wikiRes.ok) {
            const data = (await wikiRes.json()) as [string, string[], string[], string[]];
            if (Array.isArray(data) && data[1] && data[2]) {
              const results: Array<{ title: string; snippet: string; url: string }> = [];
              for (let i = 0; i < data[1].length; i++) {
                if (data[1][i] && data[2][i]) {
                  results.push({
                    title: data[1][i],
                    snippet: data[2][i],
                    url: data[3]?.[i] || '',
                  });
                }
              }
              if (results.length > 0) {
                const summary =
                  `Web encyclopedia results for "${query}":\n` +
                  results.map((r) => `- [${r.title}](${r.url}): ${r.snippet}`).join('\n');
                return { ok: true, tool: name, summary, data: results };
              }
            }
          }
        } catch {}

        // Tier 3: DuckDuckGo Instant Answer API
        try {
          const ddgRes = await fetch(
            `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`
          );
          if (ddgRes.ok) {
            const json = await ddgRes.json();
            const results: Array<{ title: string; snippet: string; url: string }> = [];
            if (json.AbstractText) {
              results.push({
                title: json.Heading || query,
                snippet: json.AbstractText,
                url: json.AbstractURL || '',
              });
            }
            if (Array.isArray(json.RelatedTopics)) {
              for (const topic of json.RelatedTopics.slice(0, 5)) {
                if (topic.Text) {
                  results.push({
                    title: topic.FirstURL ? topic.FirstURL.split('/').pop()?.replace(/_/g, ' ') || 'Related' : 'Related',
                    snippet: topic.Text,
                    url: topic.FirstURL || '',
                  });
                }
              }
            }
            if (results.length > 0) {
              const summary =
                `DuckDuckGo search for "${query}":\n` +
                results.map((r) => `- [${r.title}](${r.url}): ${r.snippet}`).join('\n');
              return { ok: true, tool: name, summary, data: results };
            }
          }
        } catch (ddgErr) {
          return {
            ok: false,
            tool: name,
            summary: `DuckDuckGo search failed: ${String(ddgErr)}`,
            error: String(ddgErr),
          };
        }

        return {
          ok: true,
          tool: name,
          summary: `No live search results found for "${query}".`,
          data: [],
        };
      }

      case 'fetch_webpage':
      case 'read_url':
      case 'scrape_url': {
        const url = String(args.url ?? '').trim();
        if (!url) {
          return { ok: false, tool: name, summary: 'URL is required.', error: 'MISSING_URL' };
        }
        try {
          const resp = await fetch('/api/tools/execute', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: 'fetch_webpage', args }),
          });
          if (resp.ok) {
            const data = await resp.json();
            return {
              ok: data.ok !== false,
              tool: name,
              summary: data.summary || `Fetched webpage ${url}.`,
              data: data,
            };
          }
        } catch (err) {
          return {
            ok: false,
            tool: name,
            summary: `Failed to fetch webpage: ${String(err)}`,
            error: String(err),
          };
        }
        return {
          ok: false,
          tool: name,
          summary: `Failed to fetch webpage ${url}.`,
          error: 'FETCH_FAILED',
        };
      }

      case 'calculate':
      case 'python_eval':
      case 'math_eval': {
        const expr = String(args.expression ?? args.code ?? '').trim();
        if (!expr) {
          return { ok: false, tool: name, summary: 'Math expression is required.', error: 'MISSING_EXPRESSION' };
        }
        try {
          const resp = await fetch('/api/tools/execute', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: 'calculate', args }),
          });
          if (resp.ok) {
            const data = await resp.json();
            return {
              ok: data.ok !== false,
              tool: name,
              summary: data.summary || `Calculated: ${expr} = ${data.result}`,
              data: data,
            };
          }
        } catch {
          // Local JS math fallback
        }
        try {
          // Safe JS math evaluation fallback
          const sanitized = expr.replace(/[^0-9+\-*/().%^eE ]/g, '');
          // eslint-disable-next-line no-eval
          const val = Function(`'use strict'; return (${sanitized})`)();
          return {
            ok: true,
            tool: name,
            summary: `Calculation result: ${expr} = ${val}`,
            data: { expression: expr, result: val },
          };
        } catch (evalErr) {
          return {
            ok: false,
            tool: name,
            summary: `Calculation failed: ${String(evalErr)}`,
            error: String(evalErr),
          };
        }
      }

      case 'system_diagnostics':
      case 'get_system_stats':
      case 'sys_status': {
        try {
          const resp = await fetch('/api/tools/execute', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: 'system_diagnostics', args: {} }),
          });
          if (resp.ok) {
            const data = await resp.json();
            return {
              ok: data.ok !== false,
              tool: name,
              summary: data.summary || 'System diagnostics collected.',
              data: data.diagnostics || data,
            };
          }
        } catch (err) {
          return {
            ok: false,
            tool: name,
            summary: `Diagnostics unavailable: ${String(err)}`,
            error: String(err),
          };
        }
        return {
          ok: false,
          tool: name,
          summary: 'Diagnostics endpoint unreachable.',
          error: 'UNREACHABLE',
        };
      }

      case 'smart_home_control': {
        const deviceTarget = String(args.device ?? args.device_id ?? args.id ?? '');
        const actionStr = String(args.action ?? 'toggle').toLowerCase();
        const rawValue = args.value ?? args.brightness ?? args.temperature ?? args.color;

        const dev = findDevice(deviceTarget);
        if (!dev) {
          const allDevs = getDevices();
          const devHint = allDevs.length === 0
            ? 'You have not added any personal smart home devices yet. You can configure your hardware in the Hardware & Plugins tab.'
            : `Your registered devices: ${allDevs.map((d) => `${d.name} (${d.room})`).join(', ')}`;
          return {
            ok: false,
            tool: name,
            summary: `No personal device found matching "${deviceTarget}". ${devHint}`,
            error: 'DEVICE_NOT_FOUND',
          };
        }

        let parsedAction: 'turn_on' | 'turn_off' | 'toggle' | 'set_brightness' | 'set_color' | 'set_temperature' | 'lock' | 'unlock' = 'toggle';
        const params: Record<string, unknown> = {};

        if (actionStr.includes('on') && !actionStr.includes('off')) {
          parsedAction = 'turn_on';
        } else if (actionStr.includes('off')) {
          parsedAction = 'turn_off';
        } else if (actionStr.includes('bright') || actionStr.includes('dim')) {
          parsedAction = 'set_brightness';
          params.brightness = Number(rawValue ?? 100);
        } else if (actionStr.includes('color')) {
          parsedAction = 'set_color';
          params.color = String(rawValue ?? '#38d4e0');
        } else if (actionStr.includes('temp')) {
          parsedAction = 'set_temperature';
          params.temperature = Number(rawValue ?? 72);
        } else if (actionStr.includes('unlock')) {
          parsedAction = 'unlock';
        } else if (actionStr.includes('lock')) {
          parsedAction = 'lock';
        }

        const res = executeSmartHomeAction({
          deviceId: dev.id,
          action: parsedAction,
          params,
        });

        return {
          ok: res.ok,
          tool: name,
          summary: res.summary,
          data: res.device,
        };
      }

      case 'smart_home_query': {
        const queryStr = String(args.query ?? 'all').toLowerCase();
        const devices = getDevices();
        const plugins = getPlugins();

        if (devices.length === 0 && plugins.length === 0) {
          return {
            ok: true,
            tool: name,
            summary: 'You do not have any personal smart home plugins or devices configured yet, sir. You can connect your local bridges, MQTT broker, or custom webhooks in the Hardware & Plugins tab.',
            data: {
              totalDevices: 0,
              matchedDevices: [],
              plugins: [],
            },
          };
        }

        let matched = devices;
        if (queryStr !== 'all') {
          matched = devices.filter(
            (d) =>
              d.room.toLowerCase().includes(queryStr) ||
              d.type.toLowerCase().includes(queryStr) ||
              d.name.toLowerCase().includes(queryStr)
          );
        }

        const activeLights = devices.filter((d) => d.type === 'light' && d.state.on);
        const activeRelays = devices.filter((d) => d.type === 'relay' && d.state.on);
        const totalWatts = activeRelays.reduce((acc, r) => acc + (r.state.powerW || 0), 0);
        const climate = devices.find((d) => d.type === 'climate');

        const summary = [
          `Smart Home Status (${matched.length} devices found):`,
          `• Connected Plugins: ${plugins.filter((p) => p.status === 'connected').map((p) => p.name).join(', ') || 'None'}`,
          `• Active Lights On: ${activeLights.map((l) => `${l.name} (${l.state.brightness ?? 100}%)`).join(', ') || 'All lights off'}`,
          climate ? `• Climate HVAC: ${climate.state.temperature}°F (Target: ${climate.state.targetTemperature}°F)` : null,
          totalWatts > 0 ? `• Live Power Consumption: ${totalWatts.toFixed(1)} W` : null,
        ].filter(Boolean).join('\n');

        return {
          ok: true,
          tool: name,
          summary,
          data: {
            totalDevices: devices.length,
            matchedDevices: matched,
            plugins: plugins.map((p) => ({ id: p.id, name: p.name, status: p.status })),
          },
        };
      }

      case 'smart_home_list_devices': {
        const roomFilter = args.room ? String(args.room).toLowerCase() : undefined;
        let devices = getDevices();
        if (roomFilter) {
          devices = devices.filter((d) => d.room.toLowerCase().includes(roomFilter));
        }

        if (devices.length === 0) {
          return {
            ok: true,
            tool: name,
            summary: 'Zero personal devices configured. Add your devices in the Hardware & Plugins tab to control them with J.A.R.V.I.S.',
            data: [],
          };
        }

        return {
          ok: true,
          tool: name,
          summary: `Retrieved ${devices.length} personal smart devices.`,
          data: devices,
        };
      }

      // =========================================================================
      // 3D Printer Bridge (Bambu Lab, Klipper/Moonraker, OctoPrint, Simulation)
      // =========================================================================
      case 'printer_control': {
        const action = String(args.action || 'status').toLowerCase();
        if (action === 'print_active_model') {
          const jobName = String(args.job_name || 'Jarvis_3D_Part.gcode');
          const res = printerBridge.printModel(jobName);
          return { ok: res.ok, tool: name, summary: res.summary, data: printerBridge.getTelemetry() };
        }
        if (action === 'pause') {
          const res = printerBridge.pausePrint();
          return { ok: res.ok, tool: name, summary: res.summary, data: printerBridge.getTelemetry() };
        }
        if (action === 'resume') {
          const res = printerBridge.resumePrint();
          return { ok: res.ok, tool: name, summary: res.summary, data: printerBridge.getTelemetry() };
        }
        if (action === 'cancel' || action === 'stop') {
          const res = printerBridge.cancelPrint();
          return { ok: res.ok, tool: name, summary: res.summary, data: printerBridge.getTelemetry() };
        }
        if (action === 'set_temperatures') {
          const nozzle = Number(args.nozzle_temp || 215);
          const bed = Number(args.bed_temp || 60);
          const res = printerBridge.setTemperatures(nozzle, bed);
          return { ok: res.ok, tool: name, summary: res.summary, data: printerBridge.getTelemetry() };
        }
        if (action === 'home') {
          const res = printerBridge.homeAxes();
          return { ok: res.ok, tool: name, summary: res.summary, data: printerBridge.getTelemetry() };
        }

        // Default: query status telemetry
        const t = printerBridge.getTelemetry();
        const summary = [
          `3D Printer Telemetry (${t.printerModel}):`,
          `• State: ${t.state.toUpperCase()}${t.jobName ? ` ("${t.jobName}")` : ''}`,
          `• Nozzle Temp: ${t.nozzleTemp}°C (Target: ${t.nozzleTarget}°C)`,
          `• Bed Temp: ${t.bedTemp}°C (Target: ${t.bedTarget}°C)`,
          t.state === 'printing' ? `• Progress: ${t.progressPercent}% (Layer ${t.layerCurrent}/${t.layerTotal})` : null,
          t.state === 'printing' ? `• Est. Remaining: ${Math.round(t.remainingSeconds / 60)} min` : null,
        ].filter(Boolean).join('\n');

        return {
          ok: true,
          tool: name,
          summary,
          data: t,
        };
      }

      // =========================================================================
      // Electronic Circuit Simulator (Nodal Analysis & Oscilloscope Waveforms)
      // =========================================================================
      case 'simulate_circuit': {
        const title = String(args.title || 'Electronic Circuit Analysis');
        const circuitType = (args.circuit_type as CircuitSimulationInput['circuitType']) || 'rc_filter';
        const res = simulateCircuit({
          title,
          circuitType,
          r1: args.r1 ? Number(args.r1) : undefined,
          r2: args.r2 ? Number(args.r2) : undefined,
          c1: args.c1 ? Number(args.c1) : undefined,
          l1: args.l1 ? Number(args.l1) : undefined,
          v_in: args.v_in ? Number(args.v_in) : undefined,
          freq: args.freq ? Number(args.freq) : undefined,
        });

        // Automatically render interactive Smart UI widget with circuit diagram on canvas!
        if (ctx.onRenderWidget) {
          ctx.onRenderWidget({
            id: `circ_${Date.now()}`,
            type: 'sketch',
            title,
            description: res.summary,
            data: {
              viewBox: '0 0 480 280',
              svg: res.schematicSvg,
            },
          });
        }

        return {
          ok: res.ok,
          tool: name,
          summary: res.summary,
          data: {
            metrics: res.metrics,
            nodeVoltages: res.nodeVoltages,
          },
        };
      }

      // =========================================================================
      // Spotify & Desktop Media Playback Controls (100% In-Browser, Zero Terminal)
      // =========================================================================
      case 'media_control': {
        const action = String(args.action || 'status').toLowerCase();
        if (action === 'play' || action === 'resume' || action === 'unpause') {
          const res = mediaControl.resume();
          return { ok: res.ok, tool: name, summary: res.summary, data: mediaControl.getState() };
        }
        if (action === 'pause' || action === 'stop') {
          const res = mediaControl.pause();
          return { ok: res.ok, tool: name, summary: res.summary, data: mediaControl.getState() };
        }
        if (action === 'toggle') {
          const res = mediaControl.togglePlay();
          return { ok: res.ok, tool: name, summary: res.summary, data: mediaControl.getState() };
        }
        if (action === 'next' || action === 'skip') {
          const res = await mediaControl.nextTrack();
          return { ok: res.ok, tool: name, summary: res.summary, data: mediaControl.getState() };
        }
        if (action === 'previous' || action === 'prev' || action === 'back') {
          const res = await mediaControl.prevTrack();
          return { ok: res.ok, tool: name, summary: res.summary, data: mediaControl.getState() };
        }
        if (action === 'volume') {
          const vol = Number(args.volume ?? 70);
          const res = mediaControl.setVolume(vol);
          return { ok: res.ok, tool: name, summary: res.summary, data: mediaControl.getState() };
        }
        if (action === 'create_playlist') {
          const playlistName = String(args.playlist_name || args.name || args.query || 'My J.A.R.V.I.S. Playlist');
          const description = args.description ? String(args.description) : undefined;
          const current = mediaControl.getState().currentTrack;
          const initialTracks = current ? [current] : undefined;
          const res = mediaControl.createPlaylist(playlistName, description, initialTracks);
          return { ok: res.ok, tool: name, summary: res.summary, data: { playlist: res.playlist, allPlaylists: mediaControl.getPlaylists() } };
        }
        if (action === 'import_songs' || args.songs || args.song_list) {
          const playlistName = String(args.playlist_name || args.name || 'Stark Workshop Acoustics');
          const rawSongs = (args.songs || args.song_list || args.query || '') as string | string[];
          const res = await mediaControl.importSongList(playlistName, rawSongs);
          return { ok: res.ok, tool: name, summary: res.summary, data: { playlist: res.playlist, playlists: mediaControl.getPlaylists() } };
        }
        if (action === 'batch_add' || action === 'add_200_songs' || (action === 'add_to_playlist' && args.count && Number(args.count) > 1)) {
          const playlistName = String(args.playlist_name || args.name || 'Stark Workshop Acoustics');
          const query = String(args.query || args.genre || 'Rock');
          const count = Number(args.count || 200);
          const res = await mediaControl.batchAddTracks(playlistName, query, count);
          return { ok: res.ok, tool: name, summary: res.summary, data: { playlist: res.playlist, playlists: mediaControl.getPlaylists() } };
        }
        if (action === 'add_to_playlist') {
          const playlistName = String(args.playlist_name || args.name || 'Stark Workshop Acoustics');
          const query = args.query ? String(args.query) : undefined;
          if (query) {
            const res = await mediaControl.addSearchToPlaylist(playlistName, query);
            return { ok: res.ok, tool: name, summary: res.summary, data: { playlists: mediaControl.getPlaylists() } };
          }
          const res = mediaControl.addToPlaylist(playlistName);
          return { ok: res.ok, tool: name, summary: res.summary, data: { playlists: mediaControl.getPlaylists() } };
        }
        if (action === 'play_playlist') {
          const playlistName = String(args.playlist_name || args.name || args.query || '');
          const res = await mediaControl.playPlaylist(playlistName);
          return { ok: res.ok, tool: name, summary: res.summary, data: mediaControl.getState() };
        }
        if (action === 'list_playlists') {
          const pls = mediaControl.getPlaylists();
          const summary = pls.length > 0
            ? `Found ${pls.length} playlists: ${pls.map((p) => `"${p.name}" (${p.tracks.length} tracks)`).join(', ')}.`
            : `No playlists saved yet. Ask me to "create a playlist called [name]".`;
          return { ok: true, tool: name, summary, data: { playlists: pls } };
        }
        if (action === 'remove_from_playlist') {
          const playlistName = String(args.playlist_name || args.name || '');
          const trackTitle = String(args.track || args.query || '');
          const res = mediaControl.removeFromPlaylist(playlistName, trackTitle);
          return { ok: res.ok, tool: name, summary: res.summary, data: { playlists: mediaControl.getPlaylists() } };
        }
        if (action === 'delete_playlist') {
          const playlistName = String(args.playlist_name || args.name || '');
          const res = mediaControl.deletePlaylist(playlistName);
          return { ok: res.ok, tool: name, summary: res.summary, data: { playlists: mediaControl.getPlaylists() } };
        }
        if (action === 'rename_playlist') {
          const playlistName = String(args.playlist_name || args.name || args.old_name || '');
          const newName = String(args.new_name || args.title || args.query || '');
          const res = mediaControl.renamePlaylist(playlistName, newName);
          return { ok: res.ok, tool: name, summary: res.summary, data: { playlist: res.playlist, playlists: mediaControl.getPlaylists() } };
        }
        if (action === 'edit_playlist') {
          const playlistName = String(args.playlist_name || args.name || '');
          const newName = args.new_name ? String(args.new_name) : undefined;
          const description = args.description ? String(args.description) : undefined;
          const res = mediaControl.editPlaylist(playlistName, { name: newName, description });
          return { ok: res.ok, tool: name, summary: res.summary, data: { playlist: res.playlist, playlists: mediaControl.getPlaylists() } };
        }
        if (action === 'clear_playlist') {
          const playlistName = String(args.playlist_name || args.name || '');
          const res = mediaControl.clearPlaylist(playlistName);
          return { ok: res.ok, tool: name, summary: res.summary, data: { playlist: res.playlist, playlists: mediaControl.getPlaylists() } };
        }
        if (action === 'sync' || action === 'set') {
          const title = String(args.title || args.query || 'Track');
          const artist = args.artist ? String(args.artist) : undefined;
          const res = mediaControl.setCurrentlyPlaying(title, artist);
          return { ok: res.ok, tool: name, summary: res.summary, data: mediaControl.getState() };
        }
        if (action === 'fullscreen' || action === 'expand' || action === 'maximize' || action === 'minimize' || action === 'restore') {
          window.dispatchEvent(new CustomEvent('jarvis-media-hud-control', { detail: { action } }));
          return {
            ok: true,
            tool: name,
            summary:
              action === 'minimize'
                ? 'Minimized the YouTube Video HUD.'
                : action === 'restore'
                  ? 'Restored the YouTube Video HUD to standard size.'
                  : 'Expanded the YouTube Video HUD.',
            data: mediaControl.getState(),
          };
        }
        if (action === 'play_youtube' || action === 'watch_video' || action === 'youtube') {
          const query = String(args.query || args.url || args.title || '');
          const res = await mediaControl.playYouTubeVideo(query);
          return { ok: res.ok, tool: name, summary: res.summary, data: mediaControl.getState() };
        }
        if (action === 'search_and_play' || (args.query && action !== 'status')) {
          const query = String(args.query || 'AC/DC');
          const isYtIntent =
            /youtube\.com|youtu\.be/i.test(query) ||
            String(args.platform || '').toLowerCase() === 'youtube';
          const res = isYtIntent
            ? await mediaControl.playYouTubeVideo(query)
            : await mediaControl.searchAndPlay(query);
          return { ok: res.ok, tool: name, summary: res.summary, data: mediaControl.getState() };
        }

        const state = mediaControl.getState();
        return {
          ok: true,
          tool: name,
          summary: state.currentTrack
            ? `Spotify Media: ${state.isPlaying ? 'Playing' : 'Paused'} "${state.currentTrack.title}" by ${state.currentTrack.artist} (Volume: ${state.volumePercent}%)`
            : `No track is currently loaded in the Studio media player, sir. Due to browser sandbox security, I cannot inspect external desktop apps or separate browser windows without authorization. You can ask me to play a song (e.g., "Play Let Me Love You by DJ Snake on Spotify") or sync it by saying "I'm listening to Let Me Love You".`,
          data: state,
        };
      }

      case 'search_youtube': {
        const query = String(args.query || '').trim();
        if (!query) {
          return { ok: false, tool: name, summary: 'Please provide a YouTube search query, sir.' };
        }
        const type = args.type ? String(args.type) : 'all';
        const resp = await fetch('/api/media/youtube-search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query, type, limit: 6 }),
        });
        const data = (await resp.json()) as {
          ok?: boolean;
          error?: string;
          videos?: Array<{ title: string; channel: string; duration: string; url: string }>;
          playlists?: Array<{ title: string; channel: string; videoCount: string; url: string }>;
          channels?: Array<{ title: string; handle: string; url: string }>;
        };
        if (!resp.ok || !data.ok) {
          return { ok: false, tool: name, summary: data.error || 'YouTube search failed.' };
        }
        const parts: string[] = [];
        if (data.videos?.length) {
          parts.push(
            `Videos:\n${data.videos.map((v, i) => `${i + 1}. "${v.title}" by ${v.channel} (${v.duration}) — ${v.url}`).join('\n')}`
          );
        }
        if (data.playlists?.length) {
          parts.push(
            `Playlists:\n${data.playlists.map((p, i) => `${i + 1}. "${p.title}" by ${p.channel} (${p.videoCount}) — ${p.url}`).join('\n')}`
          );
        }
        if (data.channels?.length) {
          parts.push(
            `Channels:\n${data.channels.map((c, i) => `${i + 1}. ${c.title} (${c.handle}) — ${c.url}`).join('\n')}`
          );
        }
        return {
          ok: true,
          tool: name,
          summary: parts.length > 0 ? parts.join('\n\n') : `No YouTube results found for "${query}".`,
          data,
        };
      }

      case 'analyze_youtube': {
        const rawInput = String(args.url_or_query || args.url || args.query || '').trim();
        const isCurrentRef = !rawInput || /^(?:this|current|active|playing)\s*(?:video|youtube)?$/i.test(rawInput);
        const curTrack = mediaControl.getState().currentTrack;
        const videoId = isCurrentRef ? curTrack?.youtubeVideoId : undefined;
        const urlOrQuery = isCurrentRef
          ? curTrack?.uri || curTrack?.title || ''
          : rawInput;

        if (!videoId && !urlOrQuery) {
          return {
            ok: false,
            tool: name,
            summary: 'No YouTube video is currently playing and no YouTube link or title was provided, sir.',
          };
        }

        const resp = await fetch('/api/media/youtube-analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            videoId,
            urlOrQuery,
            question: args.question ? String(args.question) : undefined,
            mode: args.mode ? String(args.mode) : undefined,
          }),
        });
        const data = (await resp.json()) as {
          ok?: boolean;
          error?: string;
          videoId?: string;
          title?: string;
          channel?: string;
          hasTranscript?: boolean;
          transcriptExcerpt?: string;
          analysis?: string;
        };
        if (!resp.ok || !data.ok) {
          return {
            ok: false,
            tool: name,
            summary: data.error || 'Failed to analyze YouTube video.',
          };
        }
        return {
          ok: true,
          tool: name,
          summary: data.analysis || `Analyzed "${data.title}" (${data.channel}).`,
          data,
        };
      }

      case 'seek_youtube': {
        const rawTs = args.timestamp ?? args.seconds ?? args.time ?? '';
        const seconds = parseTimestampToSeconds(
          typeof rawTs === 'number' ? rawTs : String(rawTs)
        );
        if (seconds === null) {
          return {
            ok: false,
            tool: name,
            summary: `Could not parse timestamp "${String(rawTs)}". Use formats like "1:24", "01:02:15", or "90".`,
          };
        }
        const res = mediaControl.seekVideo(seconds);
        return {
          ok: res.ok,
          tool: name,
          summary: res.summary,
          data: mediaControl.getState(),
        };
      }

      case 'reverse_engineer':
      case 'rea_inspect':
      case 'inspect_binary':
      case 'inspect_webapp': {
        const target = String(args.target ?? args.url ?? args.path ?? '').trim();
        if (!target) {
          return { ok: false, tool: name, summary: 'Please provide a URL, file path, or Vault filename to inspect, sir.' };
        }
        let inlineContent = '';
        if (!/^https?:\/\//i.test(target) && !target.includes('/')) {
          const items = await ctx.getVaultItems();
          const vaultHit = findVaultItemByIdOrName(items, target);
          if (vaultHit?.content) {
            inlineContent = vaultHit.content;
          }
        }
        const resp = await fetch('/api/re/inspect', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            target,
            mode: args.mode ? String(args.mode) : 'overview',
            question: args.question ? String(args.question) : undefined,
            inlineContent: inlineContent || undefined,
          }),
        });
        const data = (await resp.json()) as {
          ok?: boolean;
          error?: string;
          detectedType?: string;
          analysis?: string;
          evidence?: Record<string, unknown>;
        };
        if (!resp.ok || !data.ok) {
          return { ok: false, tool: name, summary: data.error || 'Reverse-engineering inspection failed.' };
        }
        return {
          ok: true,
          tool: name,
          summary: data.analysis || `Inspected ${target} (${data.detectedType}).`,
          data,
        };
      }

      case 'find_best_product': {
        const query = String(args.query ?? args.product ?? '').trim();
        if (!query) {
          return { ok: false, tool: name, summary: 'Please specify a product to search for, sir.' };
        }
        const resp = await fetch('/api/shopping/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            query,
            budget: args.budget ? String(args.budget) : undefined,
            preferences: args.preferences ? String(args.preferences) : undefined,
          }),
        });
        const data = (await resp.json()) as { ok?: boolean; error?: string; analysis?: string };
        if (!resp.ok || !data.ok) {
          return { ok: false, tool: name, summary: data.error || 'Product search failed.' };
        }
        return {
          ok: true,
          tool: name,
          summary: data.analysis || `Completed product search for "${query}".`,
          data,
        };
      }

      case 'deep_research': {
        const query = String(args.query ?? '').trim();
        if (!query) {
          return { ok: false, tool: name, summary: 'Please provide a research topic or question, sir.' };
        }
        const resp = await fetch('/api/search/deep', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            query,
            depth: args.depth === 'quick' ? 'quick' : 'deep',
          }),
        });
        const data = (await resp.json()) as {
          ok?: boolean;
          error?: string;
          report?: string;
          sources?: Array<{ title: string; url: string }>;
        };
        if (!resp.ok || !data.ok) {
          return { ok: false, tool: name, summary: data.error || 'Deep research failed.' };
        }
        const sourceLines =
          data.sources && data.sources.length > 0
            ? `\n\nSources:\n${data.sources.map((s) => `- [${s.title}](${s.url})`).join('\n')}`
            : '';
        const fullSummary = `${data.report || ''}${sourceLines}`.trim();

        if (args.saveToVault) {
          const slug = slugifyFilename(query.slice(0, 48)) || 'research-dossier';
          const path = `study/${slug}.md`;
          const noteContent = `# Research Dossier: ${query}\n\n${fullSummary}`;
          await putVaultItem({
            id: `research-${Date.now()}`,
            path,
            folder: 'study',
            kind: 'note',
            mimeType: 'text/markdown',
            ext: '.md',
            size: noteContent.length,
            title: query,
            content: noteContent,
            summary: fullSummary.slice(0, 180),
            links: [],
            tags: ['research', 'dossier'],
            createdAt: Date.now(),
            updatedAt: Date.now(),
          });
          await ctx.refreshVault();
        }

        return {
          ok: true,
          tool: name,
          summary: fullSummary,
          data,
        };
      }

      case 'read_webpage': {
        const url = String(args.url ?? '').trim();
        if (!url) {
          return { ok: false, tool: name, summary: 'URL is required.', error: 'MISSING_URL' };
        }
        const resp = await fetch('/api/search/read-url', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url,
            extractGoal: args.extractGoal ? String(args.extractGoal) : undefined,
          }),
        });
        const data = (await resp.json()) as {
          ok?: boolean;
          error?: string;
          title?: string;
          url?: string;
          text?: string;
          extracted?: string;
        };
        if (!resp.ok || !data.ok) {
          return { ok: false, tool: name, summary: data.error || 'Failed to read webpage.' };
        }
        const bodyText = data.extracted || (data.text || '').slice(0, 4500);
        return {
          ok: true,
          tool: name,
          summary: `**${data.title || url}** (${data.url || url}):\n\n${bodyText}`,
          data,
        };
      }

      case 'search_academic': {
        const query = String(args.query ?? '').trim();
        if (!query) {
          return { ok: false, tool: name, summary: 'Query is required.', error: 'MISSING_QUERY' };
        }
        const resp = await fetch('/api/search/academic', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            query,
            source: args.source ? String(args.source) : 'all',
          }),
        });
        const data = (await resp.json()) as {
          ok?: boolean;
          error?: string;
          arxiv?: Array<{ title: string; published: string; summary: string; url: string; authors: string[] }>;
          wikipedia?: Array<{ title: string; snippet: string; url: string }>;
          github?: Array<{ name: string; stars: number; language: string; description: string; url: string }>;
        };
        if (!resp.ok || !data.ok) {
          return { ok: false, tool: name, summary: data.error || 'Academic search failed.' };
        }
        const sections: string[] = [];
        if (data.arxiv?.length) {
          sections.push(
            '### arXiv Papers\n' +
              data.arxiv
                .map((p) => `- **[${p.title}](${p.url})** (${p.published}, ${p.authors.join(', ')})\n  ${p.summary}`)
                .join('\n')
          );
        }
        if (data.wikipedia?.length) {
          sections.push(
            '### Wikipedia\n' +
              data.wikipedia.map((w) => `- **[${w.title}](${w.url})**: ${w.snippet}`).join('\n')
          );
        }
        if (data.github?.length) {
          sections.push(
            '### GitHub Repositories\n' +
              data.github
                .map((g) => `- **[${g.name}](${g.url})** (★ ${g.stars} · ${g.language}): ${g.description}`)
                .join('\n')
          );
        }
        return {
          ok: true,
          tool: name,
          summary: sections.length ? sections.join('\n\n') : `No academic/repo results found for "${query}".`,
          data,
        };
      }

      case 'compare_options': {
        const items = Array.isArray(args.items) ? args.items.map((x) => String(x).trim()).filter(Boolean) : [];
        if (items.length < 2) {
          return { ok: false, tool: name, summary: 'Please provide at least 2 options to compare.' };
        }
        const resp = await fetch('/api/search/compare', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            items,
            criteria: args.criteria ? String(args.criteria) : undefined,
          }),
        });
        const data = (await resp.json()) as {
          ok?: boolean;
          error?: string;
          title?: string;
          verdict?: string;
          columns?: Array<{ key: string; label: string }>;
          rows?: Array<Record<string, any>>;
          analysis?: string;
        };
        if (!resp.ok || !data.ok) {
          return { ok: false, tool: name, summary: data.error || 'Comparison failed.' };
        }
        if (ctx.onRenderWidget && data.columns?.length && data.rows?.length) {
          ctx.onRenderWidget({
            id: `compare-${Date.now()}`,
            type: 'table',
            title: data.title || items.join(' vs '),
            data: { columns: data.columns, rows: data.rows },
          });
        }
        return {
          ok: true,
          tool: name,
          summary: data.analysis || `Compared ${items.join(' vs ')}.`,
          data,
        };
      }

      case 'fact_check': {
        const claim = String(args.claim ?? '').trim();
        if (!claim) {
          return { ok: false, tool: name, summary: 'Claim is required.', error: 'MISSING_CLAIM' };
        }
        const resp = await fetch('/api/search/fact-check', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ claim }),
        });
        const data = (await resp.json()) as {
          ok?: boolean;
          error?: string;
          report?: string;
          sources?: Array<{ title: string; url: string }>;
        };
        if (!resp.ok || !data.ok) {
          return { ok: false, tool: name, summary: data.error || 'Fact-check failed.' };
        }
        const sourceLines =
          data.sources?.length
            ? `\n\nSources:\n${data.sources.map((s) => `- [${s.title}](${s.url})`).join('\n')}`
            : '';
        return {
          ok: true,
          tool: name,
          summary: `${data.report || ''}${sourceLines}`.trim(),
          data,
        };
      }

      case 'search_community': {
        const query = String(args.query ?? '').trim();
        if (!query) {
          return { ok: false, tool: name, summary: 'Query is required.', error: 'MISSING_QUERY' };
        }
        const resp = await fetch('/api/search/community', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            query,
            timeframe: args.timeframe ? String(args.timeframe) : 'month',
          }),
        });
        const data = (await resp.json()) as {
          ok?: boolean;
          error?: string;
          reddit?: Array<{ title: string; subreddit: string; score: number; comments: number; snippet: string; url: string }>;
          hackerNews?: Array<{ title: string; points: number; comments: number; createdAt: string; url: string }>;
        };
        if (!resp.ok || !data.ok) {
          return { ok: false, tool: name, summary: data.error || 'Community search failed.' };
        }
        const sections: string[] = [];
        if (data.reddit?.length) {
          sections.push(
            '### Reddit Discussions\n' +
              data.reddit
                .map((r) => `- **[${r.title}](${r.url})** (${r.subreddit} · ↑${r.score} · ${r.comments} comments)${r.snippet ? `\n  ${r.snippet}` : ''}`)
                .join('\n')
          );
        }
        if (data.hackerNews?.length) {
          sections.push(
            '### Hacker News\n' +
              data.hackerNews
                .map((h) => `- **[${h.title}](${h.url})** (${h.points} pts · ${h.comments} comments · ${h.createdAt})`)
                .join('\n')
          );
        }
        return {
          ok: true,
          tool: name,
          summary: sections.length ? sections.join('\n\n') : `No Reddit or Hacker News discussions found for "${query}".`,
          data,
        };
      }

      case 'get_live_markets': {
        const rawSymbols = Array.isArray(args.symbols)
          ? args.symbols.map((s) => String(s).trim())
          : String(args.symbols ?? '')
              .split(/[,\s]+/)
              .filter(Boolean);
        if (rawSymbols.length === 0) {
          return { ok: false, tool: name, summary: 'Provide at least one symbol (e.g. AAPL, BTC).', error: 'MISSING_SYMBOLS' };
        }
        const resp = await fetch('/api/intel/markets', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ symbols: rawSymbols }),
        });
        const data = (await resp.json()) as {
          ok?: boolean;
          error?: string;
          quotes?: Array<{ symbol: string; name?: string; type: string; price: number | null; changePercent: number | null; currency?: string }>;
        };
        if (!resp.ok || !data.ok) {
          return { ok: false, tool: name, summary: data.error || 'Market lookup failed.' };
        }
        const lines = (data.quotes || []).map((q) => {
          const priceStr = q.price !== null ? `$${q.price.toLocaleString('en-US', { maximumFractionDigits: 4 })}` : 'Unavailable';
          const chgStr = q.changePercent !== null ? ` (${q.changePercent >= 0 ? '+' : ''}${q.changePercent}%)` : '';
          return `- **${q.symbol}**${q.name && q.name !== q.symbol ? ` (${q.name})` : ''}: ${priceStr}${chgStr}`;
        });
        return {
          ok: true,
          tool: name,
          summary: lines.length ? `Live Market Quotes:\n${lines.join('\n')}` : 'No quotes found.',
          data,
        };
      }

      case 'get_news_briefing': {
        const topic = String(args.topic ?? 'top').trim() || 'top';
        const resp = await fetch('/api/intel/news', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ topic }),
        });
        const data = (await resp.json()) as {
          ok?: boolean;
          error?: string;
          headlines?: Array<{ title: string; url: string; pubDate: string }>;
          hackerNewsFrontPage?: Array<{ title: string; points: number; comments: number; url: string }>;
        };
        if (!resp.ok || !data.ok) {
          return { ok: false, tool: name, summary: data.error || 'News briefing failed.' };
        }
        const sections: string[] = [];
        if (data.headlines?.length) {
          sections.push(
            `### Live Headlines (${topic})\n` +
              data.headlines.map((h) => `- **[${h.title}](${h.url})**${h.pubDate ? ` (${h.pubDate})` : ''}`).join('\n')
          );
        }
        if (data.hackerNewsFrontPage?.length) {
          sections.push(
            '### Hacker News Front Page\n' +
              data.hackerNewsFrontPage
                .map((h) => `- **[${h.title}](${h.url})** (${h.points} pts · ${h.comments} comments)`)
                .join('\n')
          );
        }
        return {
          ok: true,
          tool: name,
          summary: sections.length ? sections.join('\n\n') : `No live headlines found for "${topic}".`,
          data,
        };
      }

      case 'switch_ai_persona': {
        const raw = String(args.persona ?? '').trim().toLowerCase();
        const target: 'jarvis' | 'friday' | 'ultron' | 'edith' = raw.includes('friday')
          ? 'friday'
          : raw.includes('ultron')
            ? 'ultron'
            : raw.includes('edith')
              ? 'edith'
              : 'jarvis';
        ctx.onSwitchPersona?.(target);
        return {
          ok: true,
          tool: name,
          summary: `Switched active AI assistant, voice, and HUD theme to ${target.toUpperCase()}.`,
          data: { persona: target },
        };
      }

      case 'shutdown_jarvis': {
        let requireApproval = true;
        try {
          requireApproval = localStorage.getItem('jarvis_require_tool_approval') !== 'no';
        } catch {}
        if (requireApproval && ctx.requestToolApproval) {
          const approved = await ctx.requestToolApproval(name, args);
          if (!approved) {
            return { ok: false, tool: name, summary: 'Shutdown cancelled by user.' };
          }
        }
        try {
          const resp = await fetch('/api/system/shutdown', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ reason: args.reason ? String(args.reason) : 'user_goodbye' }),
          });
          const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; message?: string };
          ctx.onShutdown?.();
          return {
            ok: resp.ok && data.ok !== false,
            tool: name,
            summary: data.message || 'Powering down J.A.R.V.I.S. server, sir. Goodbye.',
          };
        } catch (err) {
          return {
            ok: false,
            tool: name,
            summary: `Shutdown request failed: ${String(err)}`,
          };
        }
      }

      case 'browser_snapchat_call': {
        const contact = String(args.contact || '').trim();
        const mode = String(args.mode || 'audio').toLowerCase();
        try {
          const extCall = async (command: string, cmdArgs: Record<string, unknown> = {}) => {
            const r = await fetch('/api/extension/command', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ command, args: cmdArgs }),
            });
            return (await r.json().catch(() => ({}))) as Record<string, any>;
          };

          const tabsRes = await extCall('tabs', { action: 'list' });
          const tabs = Array.isArray(tabsRes.tabs) ? tabsRes.tabs : [];
          let snapTab = tabs.find((t: any) => typeof t.url === 'string' && t.url.includes('web.snapchat.com'));
          if (!snapTab) {
            const navRes = await extCall('navigate', { url: 'https://web.snapchat.com', newTab: true });
            if (!navRes.ok) {
              return { ok: false, tool: name, summary: navRes.error || 'Could not open web.snapchat.com in Chrome.' };
            }
            snapTab = { id: navRes.tabId };
          }
          const tabId = snapTab.id;
          await extCall('read_page', { tabId });

          if (contact) {
            await extCall('click', { tabId, text: contact });
            await new Promise((r) => setTimeout(r, 600));
            await extCall('read_page', { tabId });
          }

          const callTarget = mode === 'video' ? 'Video Call' : 'Call';
          const joinRes = await extCall('click', { tabId, text: 'Join' });
          if (!joinRes.ok) {
            const callRes = await extCall('click', { tabId, text: callTarget });
            if (!callRes.ok) {
              return {
                ok: false,
                tool: name,
                summary: `Opened Snapchat Web${contact ? ` (${contact})` : ''}, but couldn't find a Join/${callTarget} button yet. Make sure you're logged into web.snapchat.com.`,
              };
            }
          }

          return {
            ok: true,
            tool: name,
            summary: `Joined/started Snapchat Web ${mode} call${contact ? ` with ${contact}` : ''} in Chrome.`,
          };
        } catch (err) {
          return { ok: false, tool: name, summary: `Snapchat Web call error: ${String(err)}` };
        }
      }

      case 'browser_tabs':
      case 'browser_navigate':
      case 'browser_read_page':
      case 'browser_screenshot':
      case 'browser_click':
      case 'browser_type':
      case 'browser_press_key':
      case 'browser_scroll':
      case 'browser_highlight_element':
      case 'browser_scrape_tables':
      case 'browser_sync_youtube': {
        const command = name.replace(/^browser_/, '');
        try {
          const resp = await fetch('/api/extension/command', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ command, args }),
          });
          const data = (await resp.json().catch(() => ({}))) as any;
          if (!resp.ok || data.ok === false) {
            return {
              ok: false,
              tool: name,
              summary: data.error || `Chrome Extension command "${command}" failed.`,
              error: data.error,
            };
          }
          if (command === 'screenshot') {
            return {
              ok: true,
              tool: name,
              summary: `Captured live screenshot of "${data.title || data.url}" (${data.url}). Inspecting visual layout now.`,
              data,
            };
          }
          if (command === 'read_page') {
            const vp = data.viewport
              ? `Viewport: ${data.viewport.width}x${data.viewport.height} (scrollY=${data.viewport.scrollY})\n`
              : '';
            const els = Array.isArray(data.elements)
              ? data.elements
                  .slice(0, 75)
                  .map((e: any) => `[${e.index}] <${e.tag}> "${e.text}" @(${e.x}, ${e.y})`)
                  .join('\n')
              : '';
            return {
              ok: true,
              tool: name,
              summary: `**${data.title || data.url}** (${data.url})\n${vp}\nInteractive Elements:\n${els}\n\nVisible Text:\n${String(data.text || '').slice(0, 6000)}`,
              data,
            };
          }
          if (command === 'tabs' && Array.isArray(data.tabs)) {
            const list = data.tabs
              .map((t: any) => `- [${t.id}]${t.active ? ' (active)' : ''} **${t.title || 'Tab'}** — ${t.url}`)
              .join('\n');
            return { ok: true, tool: name, summary: `Open Chrome Tabs:\n${list}`, data };
          }
          return {
            ok: true,
            tool: name,
            summary: `Chrome ${command} succeeded: ${JSON.stringify(data)}`,
            data,
          };
        } catch (err) {
          return {
            ok: false,
            tool: name,
            summary: `Chrome Extension bridge error: ${String(err)}`,
          };
        }
      }

      case 'manage_watchers': {
        const action = String(args.action ?? 'list').toLowerCase();
        if (action === 'add' || action === 'create') {
          const query = String(args.query ?? args.title ?? '').trim();
          if (!query) {
            return { ok: false, tool: name, summary: 'Query or item to watch is required.' };
          }
          const rawKind = String(args.kind ?? 'custom').toLowerCase();
          const kind: 'price' | 'news' | 'custom' =
            rawKind === 'price' ? 'price' : rawKind === 'news' ? 'news' : 'custom';
          const watcher = addWatcher({
            title: String(args.title ?? query),
            kind,
            query,
            targetPrice: typeof args.targetPrice === 'number' ? args.targetPrice : undefined,
            intervalMinutes: typeof args.intervalMinutes === 'number' ? args.intervalMinutes : 15,
          });
          return {
            ok: true,
            tool: name,
            summary: `Added background ${kind} watcher "${watcher.title}" (every ${watcher.intervalMinutes}m${
              watcher.targetPrice !== undefined ? `, alert <= $${watcher.targetPrice}` : ''
            }).`,
            data: watcher,
          };
        }
        if (action === 'remove' || action === 'delete' || action === 'stop') {
          const target = String(args.target ?? args.title ?? args.query ?? '').trim();
          const removed = removeWatcher(target);
          return {
            ok: removed,
            tool: name,
            summary: removed
              ? `Stopped and removed watcher matching "${target}".`
              : `No active watcher found matching "${target}".`,
          };
        }
        const list = getWatchers();
        return {
          ok: true,
          tool: name,
          summary:
            list.length === 0
              ? 'No active background watchers.'
              : list
                  .map(
                    (w) =>
                      `- **${w.title}** (${w.kind}, every ${w.intervalMinutes}m${
                        w.targetPrice !== undefined ? `, <= $${w.targetPrice}` : ''
                      }) — ${w.active ? 'active' : 'paused'}`
                  )
                  .join('\n'),
          data: list,
        };
      }

      case 'search_images': {
        const query = String(args.query ?? '').trim();
        if (!query) {
          return { ok: false, tool: name, summary: 'Image query is required.' };
        }
        const limit = typeof args.limit === 'number' ? args.limit : 12;
        try {
          const resp = await fetch('/api/search/images', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ query, limit }),
          });
          const data = (await resp.json().catch(() => ({}))) as {
            ok?: boolean;
            images?: Array<{ title: string; imageUrl: string; thumbnailUrl?: string; sourceUrl?: string }>;
            error?: string;
          };
          if (!resp.ok || !data.images?.length) {
            return { ok: false, tool: name, summary: data.error || `No images found for "${query}".` };
          }
          if (ctx.onRenderWidget) {
            ctx.onRenderWidget({
              id: `gallery-${Date.now()}`,
              type: 'gallery',
              title: `Images: ${query}`,
              data: { query, images: data.images },
            });
          }
          return {
            ok: true,
            tool: name,
            summary: `Found ${data.images.length} images for "${query}" and projected the interactive Image Gallery onto your canvas.`,
            data,
          };
        } catch (err) {
          return { ok: false, tool: name, summary: `Image search failed: ${String(err)}` };
        }
      }

      case 'run_code': {
        try {
          if (localStorage.getItem('jarvis_allow_run_code') === 'no') {
            return { ok: false, tool: name, summary: 'Code Interpreter is disabled in Settings.' };
          }
        } catch {}
        const language = String(args.language ?? 'python').toLowerCase();
        const code = String(args.code ?? '');
        if (!code.trim()) {
          return { ok: false, tool: name, summary: 'Code is required.' };
        }
        let requireApproval = true;
        try {
          requireApproval = localStorage.getItem('jarvis_require_tool_approval') !== 'no';
        } catch {}
        if (requireApproval && ctx.requestToolApproval) {
          const approved = await ctx.requestToolApproval(name, args);
          if (!approved) {
            return { ok: false, tool: name, summary: 'Code execution denied by user.' };
          }
        }
        try {
          const resp = await fetch('/api/sandbox/run', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ language, code }),
          });
          const data = (await resp.json().catch(() => ({}))) as {
            ok?: boolean;
            stdout?: string;
            stderr?: string;
            exitCode?: number;
            durationMs?: number;
            error?: string;
          };
          return {
            ok: Boolean(data.ok),
            tool: name,
            summary: `${language} exited (${data.exitCode ?? '?'}) in ${data.durationMs ?? 0}ms.\nstdout:\n${data.stdout || '(empty)'}${
              data.stderr ? `\nstderr:\n${data.stderr}` : ''
            }`,
            data,
          };
        } catch (err) {
          return { ok: false, tool: name, summary: `Code execution failed: ${String(err)}` };
        }
      }

      case 'launch_mac_app': {
        try {
          if (localStorage.getItem('jarvis_allow_mac_launcher') === 'no') {
            return { ok: false, tool: name, summary: 'Mac App Launcher is disabled in Settings.' };
          }
        } catch {}
        const target = String(args.target ?? '').trim();
        if (!target) {
          return { ok: false, tool: name, summary: 'Target app or URL is required.' };
        }
        let requireApproval = true;
        try {
          requireApproval = localStorage.getItem('jarvis_require_tool_approval') !== 'no';
        } catch {}
        if (requireApproval && ctx.requestToolApproval) {
          const approved = await ctx.requestToolApproval(name, args);
          if (!approved) {
            return { ok: false, tool: name, summary: 'Mac app launch denied by user.' };
          }
        }
        try {
          const resp = await fetch('/api/desktop/launch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ target }),
          });
          const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; opened?: string; error?: string };
          return {
            ok: resp.ok && data.ok !== false,
            tool: name,
            summary: resp.ok && data.ok !== false ? `Opened ${data.opened} on your Mac.` : data.error || 'Failed to open app.',
            data,
          };
        } catch (err) {
          return { ok: false, tool: name, summary: `Mac launcher failed: ${String(err)}` };
        }
      }

      // =========================================================================
      // Clipboard & Keyboard Inspection Tools
      // =========================================================================
      case 'inspect_clipboard': {
        const action = String(args.action || 'read').toLowerCase();
        if (action === 'write' && typeof args.text === 'string') {
          const res = await clipboardEngine.writeClipboard(args.text);
          return { ok: res.ok, tool: name, summary: res.summary };
        }
        const res = await clipboardEngine.readClipboard();
        return { ok: res.ok, tool: name, summary: res.summary, data: { text: res.text } };
      }

      case 'inspect_keyboard': {
        const res = clipboardEngine.inspectKeyboard();
        return { ok: res.ok, tool: name, summary: res.summary, data: res.telemetry };
      }

      // =========================================================================
      // In-Browser HUD Visual Countdown Timer
      // =========================================================================
      case 'set_timer': {
        const action = String(args.action || 'start').toLowerCase();
        if (action === 'pause') {
          const ok = timerEngine.pauseTimer(args.label ? String(args.label) : undefined);
          return {
            ok,
            tool: name,
            summary: ok ? `Timer paused.` : `No running timer found to pause.`,
          };
        }
        if (action === 'resume') {
          const ok = timerEngine.resumeTimer(args.label ? String(args.label) : undefined);
          return {
            ok,
            tool: name,
            summary: ok ? `Timer resumed.` : `No paused timer found to resume.`,
          };
        }
        if (action === 'cancel' || action === 'stop') {
          const ok = timerEngine.cancelTimer(args.label ? String(args.label) : undefined);
          return {
            ok,
            tool: name,
            summary: ok ? `Timer cancelled.` : `No active timer found to cancel.`,
          };
        }
        if (action === 'list') {
          const timers = timerEngine.getTimers();
          return {
            ok: true,
            tool: name,
            summary: `Active Timers (${timers.length}): ${timers.map((t) => `${t.label}: ${t.remainingSeconds}s (${t.status})`).join(', ') || 'None'}`,
            data: timers,
          };
        }

        // Default: Start a timer
        const seconds = Math.max(1, Number(args.duration_seconds || (args.minutes ? Number(args.minutes) * 60 : 300)));
        const label = String(args.label || 'Workbench Countdown');
        const timer = timerEngine.startTimer(seconds, label);
        const mins = Math.floor(seconds / 60);
        const secs = seconds % 60;
        const timeFmt = mins > 0 ? `${mins}m ${secs > 0 ? `${secs}s` : ''}`.trim() : `${secs}s`;

        return {
          ok: true,
          tool: name,
          summary: `⏱️ Browser HUD timer started for ${timeFmt} ("${label}"). An audio alert will sound when complete.`,
          data: timer,
        };
      }

      // =========================================================================
      // Executive Daily Briefing Tool
      // =========================================================================
      case 'daily_briefing': {
        const tasks = ctx.getTasks();
        const vaultCount = ctx.getVaultItems().length;
        if (args.set_location) {
          dailyBriefingEngine.setLocation(String(args.set_location));
        }
        const locationArg = args.location ? String(args.location) : undefined;
        const briefing = await dailyBriefingEngine.generateBriefing(tasks, vaultCount, locationArg);
        return {
          ok: true,
          tool: name,
          summary: briefing.spokenScript,
          data: briefing,
        };
      }

      // =========================================================================
      // Iron Man Sci-Fi Sound Effects Synthesizer Tool
      // =========================================================================
      case 'sound_fx': {
        const action = String(args.action || 'play').toLowerCase();
        if (action === 'toggle') {
          const next = !soundFx.isEnabled();
          soundFx.setEnabled(next);
          return {
            ok: true,
            tool: name,
            summary: `Audio Sound Effects are now ${next ? 'ENABLED' : 'MUTED'}.`,
          };
        }
        if (action === 'set_volume') {
          const vol = Number(args.volume ?? 0.5);
          soundFx.setVolume(vol);
          return {
            ok: true,
            tool: name,
            summary: `Sound effects volume set to ${(soundFx.getVolume() * 100).toFixed(0)}%.`,
          };
        }

        const effect = (args.effect as SoundEffectType) || 'chirp';
        soundFx.play(effect);
        return {
          ok: true,
          tool: name,
          summary: `Sound effect "${effect}" executed.`,
        };
      }

      // =========================================================================
      // Elegoo Smart Robot Car V4.0 ESP32 Rover Bridge
      // =========================================================================
      case 'rover_control':
      case 'elegoo_rover':
      case 'car_control': {
        const resp = await fetch('/api/tools/execute', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'rover_control', args }),
        });
        const data = await resp.json();
        return {
          ok: resp.ok && data.ok !== false,
          tool: name,
          summary: data.summary || 'Rover command executed.',
          data: data.data ?? data,
          error: data.error,
        };
      }

      // =========================================================================
      // OpenStreetMap + Leaflet Maps Workspace Control
      // =========================================================================
      case 'map_search_places':
      case 'search_map': {
        const query = String(args.query ?? args.place ?? args.location ?? '').trim();
        if (!query) {
          return { ok: false, tool: name, summary: 'Provide a place or address to locate on the map.', error: 'MISSING_QUERY' };
        }
        const zoom = Number.isFinite(Number(args.zoom)) ? Math.max(3, Math.min(18, Number(args.zoom))) : 14;
        const openMap = args.open_map !== false;
        const found = await geocodeMapQuery(query);
        if (!found) {
          return {
            ok: false,
            tool: name,
            summary: `No OpenStreetMap matches found for "${query}".`,
            error: 'NOT_FOUND',
          };
        }
        if (openMap) {
          ctx.onNavigateView?.('maps');
        }
        dispatchMapsCommand({
          type: 'show_place',
          place: found.primary,
          results: found.results,
          query,
          zoom,
        });
        return {
          ok: true,
          tool: name,
          summary: `Located "${found.primary.name}" (${found.primary.lat.toFixed(4)}, ${found.primary.lon.toFixed(4)}) and centered the Maps tab, sir.`,
          data: {
            place: found.primary,
            results: found.results.slice(0, 5),
          },
        };
      }

      case 'map_plan_route':
      case 'plan_route':
      case 'get_directions': {
        const originRaw = String(args.origin ?? args.from ?? '').trim();
        const destRaw = String(args.destination ?? args.to ?? '').trim();
        const extraStops = Array.isArray(args.stops)
          ? (args.stops as unknown[]).map((s) => String(s ?? '').trim()).filter(Boolean)
          : [];
        const pointsArg = Array.isArray(args.points)
          ? (args.points as unknown[]).map((s) => String(s ?? '').trim()).filter(Boolean)
          : [];
        const useTracked = Boolean(args.use_tracked_points) || (!originRaw && !destRaw && pointsArg.length < 2);

        const rawProfile = String(args.profile ?? args.mode ?? 'driving').trim().toLowerCase();
        const profile: MapTravelProfile =
          rawProfile.includes('walk') || rawProfile.includes('foot')
            ? 'walking'
            : rawProfile.includes('cycl') || rawProfile.includes('bike')
              ? 'cycling'
              : 'driving';

        const resolvedStops: Array<{ label: string; lat: number; lon: number }> = [];

        if (useTracked) {
          const tracked = getMapsStateSnapshot().trackedPoints;
          if (tracked.length >= 2) {
            for (const pt of tracked) {
              resolvedStops.push({ label: pt.label, lat: pt.lat, lon: pt.lon });
            }
          } else {
            return {
              ok: false,
              tool: name,
              summary: 'Provide an origin and destination (or drop at least 2 markers in Track mode) to compute a road route.',
              error: 'MISSING_WAYPOINTS',
            };
          }
        } else {
          const stopQueries =
            originRaw && destRaw ? [originRaw, ...extraStops, destRaw] : pointsArg;
          if (stopQueries.length < 2) {
            return {
              ok: false,
              tool: name,
              summary: 'Provide both an origin and a destination to compute a route.',
              error: 'MISSING_WAYPOINTS',
            };
          }
          for (const q of stopQueries) {
            const geo = await geocodeMapQuery(q);
            if (!geo) {
              return {
                ok: false,
                tool: name,
                summary: `Could not locate route stop "${q}" on OpenStreetMap.`,
                error: 'GEOCODE_FAILED',
              };
            }
            resolvedStops.push({
              label: geo.primary.name || q,
              lat: geo.primary.lat,
              lon: geo.primary.lon,
            });
          }
        }

        const resp = await fetch('/api/maps/route', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            waypoints: resolvedStops.map((s) => ({ lat: s.lat, lon: s.lon })),
            profile,
          }),
        });
        const payload = await resp.json();
        const rawRoute = payload?.route ?? (Array.isArray(payload?.geometry) ? payload : null);
        if (!resp.ok || !payload?.ok || !rawRoute) {
          return {
            ok: false,
            tool: name,
            summary: payload?.error || 'Unable to compute an OSRM route between those locations.',
            error: 'ROUTE_FAILED',
          };
        }

        const route: BridgeComputedRoute = {
          profile: rawRoute.profile ?? profile,
          distanceMeters: Number(rawRoute.distanceMeters || 0),
          durationSeconds: Number(rawRoute.durationSeconds || 0),
          geometry: Array.isArray(rawRoute.geometry) ? rawRoute.geometry : [],
          legs: Array.isArray(rawRoute.legs) ? rawRoute.legs : [],
          steps: Array.isArray(rawRoute.steps) ? rawRoute.steps : [],
        };
        ctx.onNavigateView?.('maps');
        dispatchMapsCommand({
          type: 'show_route',
          waypoints: resolvedStops,
          profile,
          route,
        });

        const distText = formatMapDistanceSummary(route.distanceMeters);
        const durText = formatMapDurationSummary(route.durationSeconds);
        return {
          ok: true,
          tool: name,
          summary: `Plotted ${profile} route from ${resolvedStops[0].label} to ${resolvedStops[resolvedStops.length - 1].label} on Maps: ${distText}, approx. ${durText}.`,
          data: {
            profile,
            stops: resolvedStops,
            distanceMeters: route.distanceMeters,
            distanceFormatted: distText,
            durationSeconds: route.durationSeconds,
            durationFormatted: durText,
            steps: route.steps.slice(0, 12).map((s) => s.instruction),
          },
        };
      }

      case 'map_find_nearby':
      case 'find_nearby_places': {
        const category = normalizeNearbyCategory(String(args.category ?? args.type ?? 'food'));
        const locationRaw = String(args.location ?? args.near ?? '').trim();
        const radius = Math.max(250, Math.min(10000, Number(args.radius ?? 2500) || 2500));

        let center = getMapsStateSnapshot().center;
        let centerLabel = `${center.lat.toFixed(4)}, ${center.lon.toFixed(4)}`;
        if (locationRaw) {
          const geo = await geocodeMapQuery(locationRaw);
          if (!geo) {
            return {
              ok: false,
              tool: name,
              summary: `Could not locate "${locationRaw}" to search nearby ${category}.`,
              error: 'GEOCODE_FAILED',
            };
          }
          center = { lat: geo.primary.lat, lon: geo.primary.lon, zoom: 14 };
          centerLabel = geo.primary.name;
        }

        const resp = await fetch(
          `/api/maps/nearby?lat=${center.lat}&lon=${center.lon}&category=${encodeURIComponent(category)}&radius=${radius}`
        );
        const payload = await resp.json();
        if (!resp.ok || !payload?.ok) {
          return {
            ok: false,
            tool: name,
            summary: payload?.error || `Nearby ${category} scan failed.`,
            error: 'NEARBY_FAILED',
          };
        }
        const rawPlaces = Array.isArray(payload.places)
          ? payload.places
          : Array.isArray(payload.results)
            ? payload.results
            : [];
        const places = rawPlaces as BridgeMapPlace[];
        ctx.onNavigateView?.('maps');
        dispatchMapsCommand({
          type: 'show_nearby',
          category,
          places,
          center: { lat: center.lat, lon: center.lon },
        });
        return {
          ok: true,
          tool: name,
          summary:
            places.length > 0
              ? `Found ${places.length} nearby ${category} spots around ${centerLabel} and pinned them on Maps.`
              : `No ${category} spots found within ${radius}m of ${centerLabel}.`,
          data: {
            category,
            center: { label: centerLabel, lat: center.lat, lon: center.lon },
            count: places.length,
            places: places.slice(0, 8),
          },
        };
      }

      case 'map_track_route':
      case 'track_map_route': {
        const rawAction = String(args.action ?? '').trim().toLowerCase();
        const rawPoints = Array.isArray(args.points) ? args.points : [];
        const action =
          rawAction === 'clear' || rawAction === 'reset'
            ? 'clear'
            : rawAction === 'status' || (!rawAction && rawPoints.length === 0)
              ? 'status'
              : rawAction === 'append' || rawAction === 'add'
                ? 'append'
                : 'set';

        if (action === 'clear') {
          ctx.onNavigateView?.('maps');
          dispatchMapsCommand({ type: 'track_points', points: [], clear: true });
          return {
            ok: true,
            tool: name,
            summary: 'Cleared the live tracked polyline route on Maps, sir.',
            data: { points: [], totalMeters: 0 },
          };
        }

        if (action === 'status') {
          const snap = getMapsStateSnapshot();
          const metrics = calculatePolylineDistanceMeters(snap.trackedPoints);
          return {
            ok: true,
            tool: name,
            summary:
              snap.trackedPoints.length > 0
                ? `Active tracked route has ${snap.trackedPoints.length} point(s) totaling ${formatMapDistanceSummary(metrics.totalMeters)}.`
                : 'No tracked route points are currently plotted on Maps.',
            data: {
              points: snap.trackedPoints,
              totalMeters: metrics.totalMeters,
              totalFormatted: formatMapDistanceSummary(metrics.totalMeters),
              segmentMeters: metrics.segmentMeters,
            },
          };
        }

        const resolved: Array<{ label: string; lat: number; lon: number }> = [];
        for (const pt of rawPoints) {
          if (typeof pt === 'string') {
            const geo = await geocodeMapQuery(pt);
            if (!geo) {
              return {
                ok: false,
                tool: name,
                summary: `Could not locate track point "${pt}" on OpenStreetMap.`,
                error: 'GEOCODE_FAILED',
              };
            }
            resolved.push({ label: geo.primary.name || pt, lat: geo.primary.lat, lon: geo.primary.lon });
          } else if (pt && typeof pt === 'object') {
            const obj = pt as { label?: unknown; query?: unknown; lat?: unknown; lon?: unknown };
            const lat = Number(obj.lat);
            const lon = Number(obj.lon);
            if (Number.isFinite(lat) && Number.isFinite(lon)) {
              resolved.push({
                label: String(obj.label || `${lat.toFixed(4)}, ${lon.toFixed(4)}`),
                lat,
                lon,
              });
            } else if (typeof obj.query === 'string' && obj.query.trim()) {
              const geo = await geocodeMapQuery(obj.query.trim());
              if (geo) {
                resolved.push({
                  label: String(obj.label || geo.primary.name),
                  lat: geo.primary.lat,
                  lon: geo.primary.lon,
                });
              }
            }
          }
        }

        if (resolved.length === 0) {
          return {
            ok: false,
            tool: name,
            summary: 'Provide at least one place name or lat/lon coordinate to track on Maps.',
            error: 'NO_POINTS',
          };
        }

        const existing = action === 'append' ? getMapsStateSnapshot().trackedPoints : [];
        const combined = [...existing, ...resolved];
        const metrics = calculatePolylineDistanceMeters(combined);

        ctx.onNavigateView?.('maps');
        dispatchMapsCommand({
          type: 'track_points',
          points: resolved,
          append: action === 'append',
        });

        return {
          ok: true,
          tool: name,
          summary: `Tracked ${combined.length} marker(s) with a live polyline on Maps totaling ${formatMapDistanceSummary(metrics.totalMeters)}.`,
          data: {
            action,
            points: combined,
            totalMeters: metrics.totalMeters,
            totalFormatted: formatMapDistanceSummary(metrics.totalMeters),
            segments: metrics.segmentMeters.map((m, i) => ({
              leg: i + 1,
              from: combined[i].label,
              to: combined[i + 1].label,
              meters: m,
              formatted: formatMapDistanceSummary(m),
            })),
          },
        };
      }

      case 'map_control': {
        const action = String(args.action ?? 'get_state').trim().toLowerCase();
        if (action === 'get_state' || action === 'status' || action === 'inspect') {
          const snap = getMapsStateSnapshot();
          return {
            ok: true,
            tool: name,
            summary: `Maps is centered at ${snap.center.lat.toFixed(4)}, ${snap.center.lon.toFixed(4)} (zoom ${snap.center.zoom}, ${snap.tileLayer} layer) with ${snap.trackedPoints.length} tracked point(s).`,
            data: snap,
          };
        }
        if (action === 'layer' || action === 'set_layer') {
          const rawLayer = String(args.layer ?? 'dark').trim().toLowerCase();
          const layer: MapTileLayerKey =
            rawLayer.includes('sat')
              ? 'satellite'
              : rawLayer.includes('terr') || rawLayer.includes('topo')
                ? 'terrain'
                : rawLayer.includes('street') || rawLayer.includes('osm') || rawLayer.includes('light')
                  ? 'street'
                  : 'dark';
          ctx.onNavigateView?.('maps');
          dispatchMapsCommand({ type: 'set_layer', layer });
          return {
            ok: true,
            tool: name,
            summary: `Switched Maps base layer to ${layer}, sir.`,
            data: { layer },
          };
        }
        if (action === 'fly_to' || action === 'zoom' || action === 'center') {
          let lat = Number(args.lat);
          let lon = Number(args.lon);
          if ((!Number.isFinite(lat) || !Number.isFinite(lon)) && typeof args.query === 'string' && args.query.trim()) {
            const geo = await geocodeMapQuery(args.query.trim());
            if (geo) {
              lat = geo.primary.lat;
              lon = geo.primary.lon;
            }
          }
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
            const cur = getMapsStateSnapshot().center;
            lat = cur.lat;
            lon = cur.lon;
          }
          const zoom = Number.isFinite(Number(args.zoom)) ? Math.max(2, Math.min(18, Number(args.zoom))) : undefined;
          ctx.onNavigateView?.('maps');
          dispatchMapsCommand({ type: 'fly_to', lat, lon, zoom });
          return {
            ok: true,
            tool: name,
            summary: `Repositioned Maps camera to ${lat.toFixed(4)}, ${lon.toFixed(4)}${zoom ? ` (zoom ${zoom})` : ''}, sir.`,
            data: { lat, lon, zoom },
          };
        }
        return {
          ok: false,
          tool: name,
          summary: `Unsupported map_control action "${action}".`,
          error: 'INVALID_ACTION',
        };
      }

      default:
        return {
          ok: false,
          tool: name,
          summary: `Unknown tool "${name}".`,
          error: 'UNKNOWN_TOOL',
        };
    }
  } catch (err) {
    return {
      ok: false,
      tool: name,
      summary: `Tool "${name}" failed: ${String((err as { message?: string })?.message ?? err)}`,
      error: String(err),
    };
  }
}

export function triggerBrowserDownload(file: DownloadableFile) {
  const blob = new Blob([file.content], { type: file.mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
