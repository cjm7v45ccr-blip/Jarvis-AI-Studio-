import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  HUD_SPRING_ITEM,
  HUD_SPRING_POPOVER,
  hudBackdropMotion,
  hudBottomToastMotion,
  hudDrawerRightMotion,
  hudModalMotion,
  hudPopoverMotion,
} from './engine/hudMotion';
import {
  Box,
  Camera,
  Check,
  CheckSquare,
  ChevronDown,
  ClipboardCheck,
  Code2,
  Cpu,
  Disc3,
  Folder,
  Hand,
  Home,
  Map as MapIcon,
  MessageSquare,
  Monitor,
  MonitorOff,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  ActiveWorkspaceView,
  AgentRunState,
  ChatMessage,
  ChatThread,
  CodeFile,
  CodeProject,
  DownloadableFile,
  LiveConnectionState,
  SmartUIWidget,
  TaskItem,
  ToolReceipt,
  VaultFolder,
  VaultItem,
  VisionPrecheckResult,
  WorkshopLightingPreset,
  WorkshopState,
} from './types/jarvis';
import {
  buildVaultSummaryForModel,
  deleteTask,
  deleteVaultItem,
  findVaultItemByIdOrName,
  getAllDownloads,
  getAllTasks,
  getAllVaultItems,
  initVaultAndSeed,
  putTask,
  putVaultItem,
  slugifyFilename,
} from './vault/vaultDb';
import { processUploadedFile } from './vault/fileProcessor';
import { isUrlMuted } from './engine/audioEngine';
import { JarvisLiveClient } from './engine/liveClient';
import { VisionCapture, type VisionSourceKind } from './engine/visionCapture';
import { describeToolActivity, executeJarvisTool, type ToolExecutionContext } from './engine/toolExecutor';
import {
  dispatchUiDraw,
  parseUiDrawFromText,
  subscribeTopOrbDetached,
} from './engine/uiDrawBus';
import { runAutonomousAgentLoop } from './engine/agentLoop';
import {
  matchInstantStageCommand,
  runWorkshopStreamRequest,
  serializePartsForEdit,
} from './workshop/workshopController';
import { JarvisRing } from './components/JarvisRing';
import { JarvisDynamicIsland } from './components/JarvisDynamicIsland';
import { JarvisPlaylistVaultModal } from './components/JarvisPlaylistVaultModal';
import { CommandPalette } from './components/CommandPalette';
import { ShortcutsModal } from './components/ShortcutsModal';
import { FloatingCameraOrb } from './components/FloatingCameraOrb';
import { mediaControl } from './engine/mediaControl';
import { GlobalUIDrawingOverlay } from './components/GlobalUIDrawingOverlay';
import { HomeStage } from './components/HomeStage';
import { extractSmartUIWidgets } from './components/smart-ui/SmartUIRenderer';
import { CommandBar, type PromptAttachment } from './components/CommandBar';
import { KnowledgeGalaxy } from './components/KnowledgeGalaxy';
import type { WorkshopStageHandle } from './components/WorkshopStage';
import { CodeStage } from './components/CodeStage';
import { VaultPanel } from './components/VaultPanel';
import { AgentTasksPanel } from './components/AgentTasksPanel';
import { SettingsPanel } from './components/SettingsPanel';
import { AssistantDrawer } from './components/AssistantDrawer';
import { TimerHud } from './components/TimerHud';
import { MediaHud } from './components/MediaHud';

const WorkshopStage = lazy(() =>
  import('./components/WorkshopStage').then((m) => ({ default: m.WorkshopStage }))
);
const HardwareStage = lazy(() =>
  import('./components/HardwareStage').then((m) => ({ default: m.HardwareStage }))
);
const MapsStage = lazy(() =>
  import('./components/MapsStage').then((m) => ({ default: m.MapsStage }))
);
const RoverHud = lazy(() =>
  import('./components/RoverHud').then((m) => ({ default: m.RoverHud }))
);
import { BootSequenceOverlay } from './components/BootSequenceOverlay';
import {
  getBootVoicePrompt,
  getHudTheme,
  getNextHudPersona,
  getPersonalizedHandoff,
  HUD_THEMES,
  HUD_THEME_ORDER,
  matchPersonaSwitchCommand,
  type HudPersona,
} from './engine/hudTheme';
import { ArcReactorRadialMenu } from './components/ArcReactorRadialMenu';
import { TetheredLockScreen } from './components/TetheredLockScreen';
import { AmbientHudOverlay } from './components/AmbientHudOverlay';
import { BarehandsHudLayer } from './components/BarehandsHudLayer';
import { LiveVisorHud, type VisorIntensity } from './components/LiveVisorHud';
import { HudDiagnosticSweep } from './components/HudDiagnosticSweep';
import { StarkProtocolsModal, type StarkProtocolId } from './components/StarkProtocolsModal';
import {
  PersistentHudWidgets,
  loadPersistentHudWidgets,
  savePersistentHudWidgets,
  type PersistentHudWidget,
} from './components/PersistentHudWidgets';
import { dailyBriefingEngine } from './engine/dailyBriefing';
import { getWatchers, updateWatcherRun, type JarvisWatcher } from './engine/watcherEngine';
import { userProfileEngine } from './engine/userProfile';
import { soundFx } from './engine/soundFx';

const INITIAL_WORKSHOP: WorkshopState = {
  title: '',
  statusLine: '',
  isBuilding: false,
  isExploded: false,
  isSpinning: false,
  physicsEnabled: false,
  lighting: 'studio',
  parts: [],
  lastSay: '',
  lastError: null,
};

export default function App() {
  const [activeView, setActiveView] = useState<ActiveWorkspaceView>('home');
  const [barehandsOpen, setBarehandsOpen] = useState(false);
  const barehandsOpenRef = useRef(false);
  barehandsOpenRef.current = barehandsOpen;
  const lastSpatialPromptRef = useRef('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('jarvis_sidebar_collapsed') === 'yes';
    } catch {
      return false;
    }
  });

  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('jarvis_sidebar_collapsed', next ? 'yes' : 'no');
      } catch {}
      return next;
    });
  };

  // Vault, Tasks & Downloads (100% real IndexedDB state)
  const [vaultItems, setVaultItems] = useState<VaultItem[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [downloads, setDownloads] = useState<DownloadableFile[]>([]);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [galaxyInspectorOpen, setGalaxyInspectorOpen] = useState(false);
  const [focusedSourceIds, setFocusedSourceIds] = useState<string[]>([]);
  const [focusNonce, setFocusNonce] = useState(0);
  const [uploadingFiles, setUploadingFiles] = useState(false);

  // Live Voice & Sight
  const [isBooting, setIsBooting] = useState(true);
  const [isPoweredOff, setIsPoweredOff] = useState(false);
  const [extensionConnected, setExtensionConnected] = useState(false);
  const [watchers, setWatchers] = useState<JarvisWatcher[]>(() => getWatchers());
  const [watcherAlert, setWatcherAlert] = useState<{ title: string; body: string } | null>(null);
  const [hudNow, setHudNow] = useState(() => new Date());

  useEffect(() => {
    const checkExt = async () => {
      try {
        const r = await fetch('/api/extension/status');
        if (r.ok) {
          const d = (await r.json()) as { connected?: boolean };
          setExtensionConnected(Boolean(d.connected));
        }
      } catch {}
    };
    void checkExt();
    const id = window.setInterval(() => void checkExt(), 6000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    let intervalId: number | null = null;
    const now = new Date();
    const msUntilNextSecond = 1000 - now.getMilliseconds();
    const timeoutId = window.setTimeout(() => {
      setHudNow(new Date());
      intervalId = window.setInterval(() => setHudNow(new Date()), 1000);
    }, msUntilNextSecond);
    return () => {
      window.clearTimeout(timeoutId);
      if (intervalId !== null) window.clearInterval(intervalId);
    };
  }, []);
  const [bootStage, setBootStage] = useState('Igniting Neural Core...');
  const [bootProgress, setBootProgress] = useState(12);
  const [bootTasksReady, setBootTasksReady] = useState(false);
  const [bootAudioNeedsGesture, setBootAudioNeedsGesture] = useState(false);
  const [bootGreetingSent, setBootGreetingSent] = useState(false);
  const [bootVoiceReady, setBootVoiceReady] = useState(false);
  const [bootVoiceCaption, setBootVoiceCaption] = useState('');
  const [bootRunId, setBootRunId] = useState(0);
  const isBootGreetingTurnRef = useRef(false);
  const bootGreetingSentRef = useRef(false);
  const bootSpokeRef = useRef(false);
  const bootAudioPayloadRef = useRef<{
    audioBase64: string;
    mimeType: string;
    text: string;
    persona: HudPersona;
  } | null>(null);
  const [liveState, setLiveState] = useState<LiveConnectionState>('disconnected');
  const [activeLiveModel, setActiveLiveModel] = useState('');
  const [isJarvisSpeaking, setIsJarvisSpeaking] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(isUrlMuted());
  const urlMuted = isUrlMuted();
  const [visionKind, setVisionKind] = useState<VisionSourceKind>('none');
  const [visionStream, setVisionStream] = useState<MediaStream | null>(null);
  const [autoMonitorMessages, setAutoMonitorMessages] = useState(false);
  const lastMonitoredMsgRef = useRef('');
  const lastMonitoredFrameRef = useRef<string | null>(null);
  const monitorInFlightRef = useRef(false);
  const lastCodeRawBufferRef = useRef<{ projectId: string; rawBuffer: string; prompt: string } | null>(null);
  const [lastVisionPrecheck, setLastVisionPrecheck] = useState<VisionPrecheckResult | null>(null);
  const [visionConfirmRequired, setVisionConfirmRequired] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('jarvis_vision_confirm');
      return saved !== 'no'; // Default to true (Require confirmation for privacy)
    } catch {
      return true;
    }
  });
  const [pendingVisionAuth, setPendingVisionAuth] = useState<{
    target: 'screen' | 'webcam';
    resolve: (value: { ok: boolean; summary: string }) => void;
  } | null>(null);

  const handleToggleVisionConfirmRequired = (required: boolean) => {
    setVisionConfirmRequired(required);
    try {
      localStorage.setItem('jarvis_vision_confirm', required ? 'yes' : 'no');
    } catch {}
  };

  // Persistent Multi-Thread Chat History + Active Conversation
  const [threads, setThreads] = useState<ChatThread[]>(() => {
    try {
      const raw = localStorage.getItem('jarvis_threads_v1');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [activeThreadId, setActiveThreadId] = useState<string>(() => {
    try {
      return localStorage.getItem('jarvis_active_thread_id') || `thread_${Date.now()}`;
    } catch {
      return `thread_${Date.now()}`;
    }
  });
  const [threadsOpen, setThreadsOpen] = useState(false);

  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    try {
      const rawThreads = localStorage.getItem('jarvis_threads_v1');
      const savedId = localStorage.getItem('jarvis_active_thread_id');
      const parsed: ChatThread[] = rawThreads ? JSON.parse(rawThreads) : [];
      const found = Array.isArray(parsed) ? parsed.find((t) => t.id === savedId) : undefined;
      if (found && Array.isArray(found.messages) && found.messages.length > 0) {
        return found.messages;
      }
    } catch {}
    return [];
  });

  useEffect(() => {
    const userMsgs = messages.filter((m) => m.role === 'user');
    if (userMsgs.length === 0) return;
    const title = userMsgs[0].text.replace(/\[Attached Document:[\s\S]*?User Question:\s*/i, '').trim().slice(0, 44) || 'Conversation';
    const trimmedMsgs = messages.slice(-60);
    setThreads((prev) => {
      const next = [
        { id: activeThreadId, title, messages: trimmedMsgs, updatedAt: Date.now() },
        ...prev.filter((t) => t.id !== activeThreadId),
      ].slice(0, 25);
      try {
        localStorage.setItem('jarvis_threads_v1', JSON.stringify(next));
        localStorage.setItem('jarvis_active_thread_id', activeThreadId);
      } catch {}
      return next;
    });
  }, [messages, activeThreadId]);
  const [liveInputTranscript, setLiveInputTranscript] = useState('');
  const [liveOutputTranscript, setLiveOutputTranscript] = useState('');
  const [isChatBusy, setIsChatBusy] = useState(false);
  const [isLiveThinking, setIsLiveThinking] = useState(false);
  const [canvasWidgets, setCanvasWidgets] = useState<SmartUIWidget[]>([]);
  const [chatAttachments, setChatAttachments] = useState<PromptAttachment[]>([]);
  const [topOrbDetached, setTopOrbDetached] = useState(false);
  const [isPlaylistVaultOpen, setIsPlaylistVaultOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [radialMenuOpen, setRadialMenuOpen] = useState(false);
  const [hudLocked, setHudLocked] = useState(false);
  const [ambientHudOpen, setAmbientHudOpen] = useState(false);
  const [hudPersona, setHudPersona] = useState<HudPersona>(() => {
    try {
      const saved = localStorage.getItem('jarvis_hud_persona') as HudPersona | null;
      return saved && HUD_THEME_ORDER.includes(saved) ? saved : 'jarvis';
    } catch {
      return 'jarvis';
    }
  });
  const hudTheme = getHudTheme(hudPersona);
  const [personaMenuOpen, setPersonaMenuOpen] = useState(false);
  const [hudPin] = useState<string>(() => {
    try {
      return localStorage.getItem('jarvis_hud_pin') || '1234';
    } catch {
      return '1234';
    }
  });
  const [persistentWidgets, setPersistentWidgets] = useState<PersistentHudWidget[]>(
    loadPersistentHudWidgets
  );
  const [widgetCreatorOpen, setWidgetCreatorOpen] = useState(false);
  const [visorIntensity, setVisorIntensity] = useState<VisorIntensity>(() => {
    try {
      const saved = localStorage.getItem('jarvis_visor_intensity_v2');
      if (saved === 'off' || saved === 'standard' || saved === 'overdrive') return saved;
      return localStorage.getItem('jarvis_visor_hud_v1') === '0' ? 'off' : 'standard';
    } catch {
      return 'standard';
    }
  });
  const [diagnosticSweepOpen, setDiagnosticSweepOpen] = useState(false);
  const [protocolsOpen, setProtocolsOpen] = useState(false);

  const cycleVisorIntensity = useCallback(() => {
    setVisorIntensity((prev) =>
      prev === 'standard' ? 'overdrive' : prev === 'overdrive' ? 'off' : 'standard'
    );
  }, []);

  useEffect(() => {
    savePersistentHudWidgets(persistentWidgets);
  }, [persistentWidgets]);

  useEffect(() => {
    try {
      localStorage.setItem('jarvis_visor_intensity_v2', visorIntensity);
      localStorage.setItem('jarvis_visor_hud_v1', visorIntensity === 'off' ? '0' : '1');
    } catch {}
  }, [visorIntensity]);

  useEffect(() => {
    try {
      localStorage.setItem('jarvis_hud_persona', hudPersona);
    } catch {}
    const root = document.documentElement.style;
    root.setProperty('--hud-accent', hudTheme.accent);
    root.setProperty('--hud-accent-secondary', hudTheme.secondary);
    root.setProperty('--hud-accent-soft', hudTheme.soft);
    root.setProperty('--hud-accent-glow', hudTheme.glow);
  }, [hudPersona, hudTheme]);

  const upsertCanvasWidget = useCallback((widget: SmartUIWidget) => {
    const prompt = lastSpatialPromptRef.current;
    const wantsBarehands =
      barehandsOpenRef.current ||
      /\b(show me|barehands|in ar|spatial|project|pull up|display)\b/i.test(prompt);
    if (wantsBarehands) {
      setActiveView('home');
      setBarehandsOpen(true);
    }
    setCanvasWidgets((prev) => {
      const normTitle = widget.title.trim().toLowerCase();
      const existingIdx = prev.findIndex(
        (w) =>
          w.id === widget.id ||
          (widget.type !== 'sketch' &&
            w.type === widget.type &&
            w.title.trim().toLowerCase() === normTitle)
      );
      if (existingIdx >= 0) {
        return prev.map((w, idx) => (idx === existingIdx ? { ...widget, id: w.id } : w));
      }
      return [...prev, widget];
    });
  }, []);

  useEffect(() => subscribeTopOrbDetached(setTopOrbDetached), []);

  const hasConversation =
    messages.some((m) => m.id !== 'welcome') ||
    Boolean(liveInputTranscript) ||
    Boolean(liveOutputTranscript) ||
    canvasWidgets.length > 0;
  const [agentRuns, setAgentRuns] = useState<AgentRunState[]>([]);
  const [workshop, setWorkshop] = useState<WorkshopState>(INITIAL_WORKSHOP);
  const [codeProjects, setCodeProjects] = useState<CodeProject[]>(() => {
    try {
      const raw = localStorage.getItem('jarvis_code_projects');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.map((p: CodeProject) => {
            const dedupMap = new Map<string, CodeFile>();
            if (Array.isArray(p.files)) {
              for (const f of p.files) {
                if (f && typeof f.path === 'string') {
                  dedupMap.set(f.path, f);
                }
              }
            }
            return { ...p, files: Array.from(dedupMap.values()), isGenerating: false };
          });
        }
      }
    } catch {}
    return [];
  });
  const [activeCodeProjectId, setActiveCodeProjectId] = useState<string | null>(() => {
    try {
      return localStorage.getItem('jarvis_active_code_project_id');
    } catch {
      return null;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(
        'jarvis_code_projects',
        JSON.stringify(codeProjects.map((p) => ({ ...p, isGenerating: false })))
      );
    } catch {}
  }, [codeProjects]);

  useEffect(() => {
    try {
      if (activeCodeProjectId) {
        localStorage.setItem('jarvis_active_code_project_id', activeCodeProjectId);
      } else {
        localStorage.removeItem('jarvis_active_code_project_id');
      }
    } catch {}
  }, [activeCodeProjectId]);
  const codeProjectsRef = useRef<CodeProject[]>([]);
  codeProjectsRef.current = codeProjects;
  const activeCodeProjectIdRef = useRef<string | null>(null);
  activeCodeProjectIdRef.current = activeCodeProjectId;
  const [activityStatus, setActivityStatus] = useState<string | null>(null);
  const [pendingToolApproval, setPendingToolApproval] = useState<{
    tool: string;
    args: Record<string, unknown>;
    resolve: (approved: boolean) => void;
  } | null>(null);
  const sessionApprovedToolsRef = useRef<Set<string>>(new Set());

  const isAgentRunning = agentRuns.some((r) => r.status === 'running');
  const isThinking = isChatBusy || isLiveThinking || workshop.isBuilding || isAgentRunning;

  // Refs to prevent stale closures inside Live callbacks, tool calls, and sandbox events
  const vaultItemsRef = useRef<VaultItem[]>([]);
  vaultItemsRef.current = vaultItems;
  const tasksRef = useRef<TaskItem[]>([]);
  tasksRef.current = tasks;
  const workshopRef = useRef<WorkshopState>(workshop);
  workshopRef.current = workshop;
  const messagesRef = useRef<ChatMessage[]>(messages);
  messagesRef.current = messages;

  const liveInputAccRef = useRef('');
  const liveOutputAccRef = useRef('');
  const lastLiveUserUtteranceRef = useRef('');
  const liveTurnHadDrawRef = useRef(false);
  const autoPausedMediaRef = useRef(false);
  const isJarvisSpeakingRef = useRef(false);
  const liveTurnEndedRef = useRef(false);
  const mediaResumeTimerRef = useRef<number | null>(null);
  const workshopStageRef = useRef<WorkshopStageHandle | null>(null);
  const visionRef = useRef<VisionCapture | null>(null);
  const liveClientRef = useRef<JarvisLiveClient | null>(null);
  const repairingPartsRef = useRef<Set<string>>(new Set());
  const mainWorkspaceRef = useRef<HTMLElement | null>(null);
  const [orbCenterX, setOrbCenterX] = useState<number | null>(null);
  const hudPersonaRef = useRef<HudPersona>(hudPersona);
  hudPersonaRef.current = hudPersona;
  const liveStateRef = useRef<LiveConnectionState>(liveState);
  liveStateRef.current = liveState;
  const personaSwitchSeqRef = useRef(0);

  // Auto-align the unified Orb & Dynamic Island to the exact live center of the workspace canvas
  // whenever the window resizes, the left sidebar expands/collapses, or the right Sight Drawer toggles.
  useEffect(() => {
    const measureCenter = () => {
      const el = mainWorkspaceRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width > 0) {
        setOrbCenterX(Math.round(rect.left + rect.width / 2));
      }
    };

    measureCenter();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measureCenter) : null;
    if (ro && mainWorkspaceRef.current) {
      ro.observe(mainWorkspaceRef.current);
    }
    window.addEventListener('resize', measureCenter);
    const rafId = window.requestAnimationFrame(measureCenter);
    const settleTimer = window.setTimeout(measureCenter, 320);

    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measureCenter);
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(settleTimer);
    };
  }, [sidebarCollapsed, drawerOpen, activeView, isBooting]);

  const appendMessage = useCallback(
    (msg: Omit<ChatMessage, 'id' | 'timestamp'>) => {
      if (msg.role === 'jarvis' && msg.text) {
        const { extractedWidgets } = extractSmartUIWidgets(msg.text);
        extractedWidgets
          .filter((w) => w.type !== 'math')
          .forEach((w) => upsertCanvasWidget(w));
      }
      setMessages((prev) => [
        ...prev,
        {
          ...msg,
          persona: msg.persona ?? (msg.role === 'jarvis' ? hudPersonaRef.current : undefined),
          id: `msg:${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: Date.now(),
        },
      ]);
    },
    [upsertCanvasWidget]
  );

  // Initialize IndexedDB Vault, live weather cache & Daily Briefing in background during boot
  useEffect(() => {
    try {
      localStorage.removeItem('jarvis_telemetry_widget_pos');
    } catch {
      // ignore
    }
    let cancelled = false;

    const runInitialDataLoad = async () => {
      try {
        const [vaultRes] = await Promise.allSettled([
          initVaultAndSeed(),
          dailyBriefingEngine.fetchCurrentWeather(),
          fetch('/api/system/status').catch(() => null),
        ]);

        if (cancelled) return;

        if (vaultRes.status === 'fulfilled') {
          const { items, tasks: seededTasks, downloads: savedDownloads } = vaultRes.value;
          setVaultItems(items);
          setTasks(seededTasks);
          setDownloads(savedDownloads);
          if (items.length > 0) setSelectedItemId(items[0].id);

          // Automatic Executive Daily Briefing on Startup (runs once per calendar day; can be disabled in Settings)
          if (dailyBriefingEngine.shouldRunToday()) {
            dailyBriefingEngine.markRunToday();
            const briefing = await dailyBriefingEngine.generateBriefing(seededTasks, items.length);
            if (!cancelled) {
              appendMessage({
                role: 'jarvis',
                source: 'agent',
                text: `**Executive Daily Briefing**\n\n${briefing.spokenScript}`,
              });
            }
          }
        }
      } catch {
        // non-blocking
      }
    };

    void runInitialDataLoad();

    visionRef.current = new VisionCapture();
    return () => {
      cancelled = true;
      visionRef.current?.stop();
      liveClientRef.current?.disconnect(false);
      liveClientRef.current?.audioPlayer.dispose();
    };
  }, []);

  // Global Hotkeys: Backslash (\) to toggle voice, Escape to interrupt/close
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement;
      const isInput =
        activeEl instanceof HTMLInputElement ||
        activeEl instanceof HTMLTextAreaElement ||
        (activeEl as HTMLElement)?.isContentEditable;

      if (metaKeyOrCtrl(e) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((v) => !v);
        return;
      }

      if (e.altKey && e.key.toLowerCase() === 'r') {
        e.preventDefault();
        setRadialMenuOpen((v) => !v);
        return;
      }

      if (e.altKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        setHudLocked(true);
        return;
      }

      if (e.key === 'Escape') {
        if (protocolsOpen) {
          setProtocolsOpen(false);
          return;
        }
        if (diagnosticSweepOpen) {
          setDiagnosticSweepOpen(false);
          return;
        }
        if (commandPaletteOpen) {
          setCommandPaletteOpen(false);
          return;
        }
        if (isJarvisSpeaking) {
          liveClientRef.current?.interruptForUserAction();
        }
        if (galaxyInspectorOpen) setGalaxyInspectorOpen(false);
        if (drawerOpen) setDrawerOpen(false);
        return;
      }

      if (e.shiftKey && e.key.toLowerCase() === 'p' && !isInput && !metaKeyOrCtrl(e) && !e.altKey) {
        e.preventDefault();
        soundFx.play('repulsor');
        setProtocolsOpen((v) => !v);
        return;
      }

      if (e.shiftKey && e.key.toLowerCase() === 's' && !isInput && !metaKeyOrCtrl(e) && !e.altKey) {
        e.preventDefault();
        soundFx.play('target_lock');
        setDiagnosticSweepOpen((v) => !v);
        return;
      }

      if (e.key === '?' && !isInput && !metaKeyOrCtrl(e)) {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }

      if (e.key === '\\' && !isInput && !metaKeyOrCtrl(e)) {
        e.preventDefault();
        void handleToggleVoiceOrMic();
      }
    };

    const metaKeyOrCtrl = (ev: KeyboardEvent) => ev.metaKey || ev.ctrlKey;

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isJarvisSpeaking, galaxyInspectorOpen, drawerOpen, commandPaletteOpen, diagnosticSweepOpen, protocolsOpen]);

  const refreshVault = useCallback(async () => {
    const items = await getAllVaultItems();
    setVaultItems(items);
    vaultItemsRef.current = items;
    return items;
  }, []);

  const refreshTasks = useCallback(async () => {
    const t = await getAllTasks();
    setTasks(t);
    tasksRef.current = t;
    return t;
  }, []);

  const refreshDownloads = useCallback(async () => {
    const d = await getAllDownloads();
    setDownloads(d);
    return d;
  }, []);

  /**
   * Source-Grounded Camera Focus:
   * - 1 to 3 source matches: fly camera to top source & open its real content
   * - 4+ matches: light entire cluster WITHOUT flying camera
   * - 0 matches: hold camera still
   */
  const handleSourceFocus = useCallback((sourceIds: string[]) => {
    setFocusedSourceIds(sourceIds);
    setFocusNonce((n) => n + 1);
    if (sourceIds.length >= 1 && sourceIds.length <= 3) {
      setSelectedItemId(sourceIds[0]);
      setGalaxyInspectorOpen(true);
    }
  }, []);

  // Speak via strict FIFO pendingSpokenQueue ONLY through native Gemini Live audio (no robotic browser TTS)
  const enqueueSpokenUpdate = useCallback((line: string) => {
    if (!line.trim() || speakerMuted || urlMuted) return;
    // Always cancel any legacy browser speech synthesis if active
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    // Only speak through the real Gemini Live model stream when connected
    if (liveClientRef.current?.isConnected()) {
      liveClientRef.current.enqueueSpokenAnnouncement(line);
    }
  }, [speakerMuted, urlMuted]);

  useEffect(() => {
    const pushWatchersToBackend = (list: JarvisWatcher[]) => {
      void fetch('/api/watchers/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ watchers: list }),
      }).catch(() => {});
    };

    const syncWatchers = () => {
      const list = getWatchers();
      setWatchers(list);
      pushWatchersToBackend(list);
    };

    syncWatchers();
    window.addEventListener('jarvis-watchers-changed', syncWatchers);

    // Subscribe to backend watcher daemon events (/ws/events)
    let eventsWs: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let disposed = false;

    const connectEventsWs = () => {
      if (disposed) return;
      try {
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(`${proto}//${window.location.host}/ws/events`);
        eventsWs = ws;
        ws.onmessage = (ev) => {
          try {
            const msg = JSON.parse(String(ev.data)) as {
              type?: string;
              id?: string;
              title?: string;
              body?: string;
              spoken?: string;
              fullText?: string;
            };
            if (msg.type === 'watcher_alert' && msg.title && msg.body) {
              if (msg.id) {
                updateWatcherRun(msg.id, msg.body);
                setWatchers(getWatchers());
              }
              setWatcherAlert({ title: msg.title, body: msg.body });
              appendMessage({
                role: 'jarvis',
                text: msg.fullText || `**${msg.title}**\n\n${msg.body}`,
                source: 'agent',
              });
              if (msg.spoken) {
                enqueueSpokenUpdate(msg.spoken);
              }
            }
          } catch {}
        };
        ws.onclose = () => {
          if (!disposed) {
            reconnectTimer = window.setTimeout(connectEventsWs, 5000);
          }
        };
      } catch {}
    };

    connectEventsWs();

    return () => {
      disposed = true;
      window.removeEventListener('jarvis-watchers-changed', syncWatchers);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      try {
        eventsWs?.close();
      } catch {}
    };
  }, [appendMessage, enqueueSpokenUpdate]);

  // Instant Zero-LLM 3D Workshop Stage Commands
  const handleStageCommand = useCallback((command: string, value?: string) => {
    const cmd = command.toLowerCase();
    const val = value?.toLowerCase();
    const hasParts = workshopRef.current.parts.length > 0;

    if (cmd !== 'lighting' && !hasParts) {
      return { ok: false, summary: 'No 3D parts are currently on the Workshop stage.' };
    }

    setActiveView('workshop');
    workshopStageRef.current?.sendStageCommand(cmd, val);

    if (cmd === 'explode') {
      setWorkshop((w) => ({ ...w, isExploded: true, statusLine: 'Exploded assembly view' }));
      return { ok: true, summary: 'Expanded assembly into exploded view with leader labels.' };
    }
    if (cmd === 'assemble') {
      setWorkshop((w) => ({ ...w, isExploded: false, statusLine: 'Assembled view' }));
      return { ok: true, summary: 'Reassembled all parts back to origin.' };
    }
    if (cmd === 'stop_spinning') {
      setWorkshop((w) => ({ ...w, isSpinning: false }));
      return { ok: true, summary: 'Stopped turntable rotation.' };
    }
    if (cmd === 'toggle_spin') {
      const next = !workshopRef.current.isSpinning;
      setWorkshop((w) => ({ ...w, isSpinning: next }));
      return { ok: true, summary: next ? 'Enabled turntable rotation.' : 'Paused turntable rotation.' };
    }
    if (cmd === 'toggle-physics' || cmd === 'toggle_physics') {
      const next =
        val === 'on' ? true : val === 'off' ? false : !workshopRef.current.physicsEnabled;
      setWorkshop((w) => ({
        ...w,
        physicsEnabled: next,
        statusLine: next
          ? 'Physics active — drag, toss, or click parts to interact'
          : 'Physics disabled — parts returned to assembly',
      }));
      return {
        ok: true,
        summary: next
          ? 'Enabled gravity and part collision physics; drag or click parts on stage to interact.'
          : 'Disabled physics and smoothly restored parts to the assembly.',
      };
    }
    if (cmd === 'lighting' && val) {
      const preset = (['studio', 'day', 'sunset', 'night'].includes(val)
        ? val
        : 'studio') as WorkshopLightingPreset;
      setWorkshop((w) => ({ ...w, lighting: preset }));
      return { ok: true, summary: `Switched Workshop lighting to ${preset}.` };
    }
    if (cmd === 'camera') {
      return { ok: true, summary: `Moved Workshop camera to ${val || 'iso'} preset.` };
    }
    if (cmd === 'export_stl') {
      return { ok: true, summary: 'Exporting binary STL files for each part on stage.' };
    }
    return { ok: true, summary: `Executed stage command ${cmd}.` };
  }, []);

  // Human-readable status line for the 3D workshop stage (never displays raw escaped JSON dumps)
  const formatStatusLine = (raw: string): string => {
    const lower = raw.toLowerCase();
    if (
      lower.includes('503') ||
      lower.includes('high demand') ||
      lower.includes('service unavailable') ||
      lower.includes('overload') ||
      lower.includes('unavailable')
    ) {
      return 'Model overload (503): High server demand. Auto-retrying on backup model…';
    }
    if (lower.includes('429') || lower.includes('rate limit') || lower.includes('quota')) {
      return 'Rate limit reached (429). Pausing briefly…';
    }
    if (lower.includes('not_found') || lower.includes('404')) {
      return 'Model endpoint unavailable (404). Switching model…';
    }
    const clean = raw.replace(/[{}[\]"'\\]/g, ' ').replace(/\s+/g, ' ').trim();
    return clean.length > 70 ? clean.slice(0, 70) + '…' : clean || 'Fabrication interrupted.';
  };

  // Converts raw JSON/HTTP error messages into polite, natural spoken butler explanations
  const formatSpokenError = (raw: string): string => {
    const lower = raw.toLowerCase();
    if (
      lower.includes('503') ||
      lower.includes('high demand') ||
      lower.includes('service unavailable') ||
      lower.includes('overload') ||
      lower.includes('unavailable')
    ) {
      return 'Apologies, sir. There was an issue getting this model because the servers are currently experiencing an overload from high demand. I am switching our fabrication pipeline to a backup model.';
    }
    if (lower.includes('429') || lower.includes('rate limit') || lower.includes('quota')) {
      return 'We have momentarily reached the request rate limit with the provider, sir. A brief pause should resolve it.';
    }
    if (lower.includes('not_found') || lower.includes('404')) {
      return 'The requested model endpoint was temporarily unavailable, sir.';
    }
    if (lower.includes('network') || lower.includes('enotfound') || lower.includes('failed to fetch')) {
      return 'I encountered a connection interruption while contacting the generative services, sir.';
    }
    return 'I encountered an unexpected issue while fabricating the model, sir. Standing by for your instructions.';
  };

  // Stream a new 3D build (with optional model override, e.g. gemini-3.8-flash)
  const start3DBuild = useCallback(
    async (prompt: string, useVisionFrame = false, modelOverride?: string) => {
      setActiveView('workshop');
      repairingPartsRef.current.clear();
      workshopStageRef.current?.clear();

      setWorkshop({
        ...INITIAL_WORKSHOP,
        title: prompt.slice(0, 64),
        statusLine: `Streaming modular parts via ${modelOverride || 'gemini-4-hydrogen'}…`,
        isBuilding: true,
        lighting: workshopRef.current.lighting,
      });

      let imageBase64: string | undefined;
      let visionPrecheckSummary: string | undefined;

      if (useVisionFrame && visionRef.current) {
        const frame = visionRef.current.captureFrameBase64();
        if (frame) {
          imageBase64 = frame;
          try {
            const pcResp = await fetch('/api/vision/precheck', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                imageBase64: frame,
                mimeType: 'image/jpeg',
                hint: prompt,
                persona: hudPersonaRef.current,
              }),
            });
            if (pcResp.ok) {
              const pc = (await pcResp.json()) as VisionPrecheckResult;
              setLastVisionPrecheck(pc);
              visionPrecheckSummary = JSON.stringify(pc);
              if (pc.title) {
                setWorkshop((w) => ({ ...w, title: pc.title }));
              }
            }
          } catch {
            // proceed with raw frame
          }
        }
      }

      enqueueSpokenUpdate(`Initiating 3D construction for ${prompt.slice(0, 50)}, sir.`);

      let finalSay = '';

      await runWorkshopStreamRequest(
        {
          mode: 'build',
          prompt,
          imageBase64,
          imageMimeType: imageBase64 ? 'image/jpeg' : undefined,
          visionPrecheck: visionPrecheckSummary,
          model: modelOverride,
        },
        {
          onTitle: (title) => {
            setWorkshop((w) => ({ ...w, title }));
          },
          onWait: (line) => {
            setWorkshop((w) => ({ ...w, statusLine: line }));
            if (line && !line.startsWith('//')) {
              enqueueSpokenUpdate(line);
            }
          },
          onPartStart: (name, status) => {
            setWorkshop((w) => {
              const idx = w.parts.findIndex((p) => p.name === name);
              const nextPart = { name, status, code: '', state: 'building' as const, repairAttempts: 0 };
              const parts =
                idx >= 0
                  ? w.parts.map((p, i) => (i === idx ? nextPart : p))
                  : [...w.parts, nextPart];
              return { ...w, statusLine: status, parts };
            });
            const spokenName = name.replace(/[-_]/g, ' ');
            enqueueSpokenUpdate(`Fabricating the ${spokenName}, sir.`);
          },
          onPartComplete: (name, status, code) => {
            setWorkshop((w) => {
              const idx = w.parts.findIndex((p) => p.name === name);
              const nextPart = { name, status, code, state: 'building' as const, repairAttempts: 0 };
              const parts =
                idx >= 0
                  ? w.parts.map((p, i) => (i === idx ? nextPart : p))
                  : [...w.parts, nextPart];
              return { ...w, statusLine: `Mounted ${name}`, parts };
            });
            workshopStageRef.current?.loadPart(name, code);
            const spokenName = name.replace(/[-_]/g, ' ');
            enqueueSpokenUpdate(`Mounted ${spokenName} to the assembly.`);
          },
          onSay: (line) => {
            finalSay = line;
            setWorkshop((w) => ({ ...w, lastSay: line }));
          },
          onDone: () => {
            setWorkshop((w) => ({
              ...w,
              isBuilding: false,
              statusLine: `${w.parts.length} modular parts assembled`,
            }));
            const announcement = finalSay || `The ${workshopRef.current.title || '3D'} assembly is ready on stage, sir.`;
            appendMessage({ role: 'jarvis', text: announcement, source: 'workshop' });
            enqueueSpokenUpdate(announcement);
          },
          onError: (errMsg) => {
            const cleanStatus = formatStatusLine(errMsg);
            setWorkshop((w) => ({
              ...w,
              isBuilding: false,
              lastError: errMsg,
              statusLine: cleanStatus,
            }));
            appendMessage({ role: 'system', text: `3D Workshop notice: ${cleanStatus}`, source: 'workshop' });
            enqueueSpokenUpdate(formatSpokenError(errMsg));
          },
        }
      );
    },
    [appendMessage, enqueueSpokenUpdate]
  );

  // Conversational in-place edit (rewrites ONLY changed/new parts under existing names)
  const edit3DBuild = useCallback(
    async (instruction: string) => {
      if (workshopRef.current.parts.length === 0) {
        void start3DBuild(instruction, false);
        return;
      }
      setActiveView('workshop');
      setWorkshop((w) => ({
        ...w,
        isBuilding: true,
        statusLine: `Editing in place: ${instruction}`,
      }));

      let finalSay = '';

      await runWorkshopStreamRequest(
        {
          mode: 'edit',
          prompt: instruction,
          existingParts: serializePartsForEdit(workshopRef.current.parts),
        },
        {
          onTitle: (title) => setWorkshop((w) => ({ ...w, title })),
          onWait: (line) => setWorkshop((w) => ({ ...w, statusLine: line })),
          onPartStart: (name, status) => {
            setWorkshop((w) => {
              const idx = w.parts.findIndex((p) => p.name === name);
              const nextPart = { name, status, code: '', state: 'building' as const, repairAttempts: 0 };
              const parts =
                idx >= 0
                  ? w.parts.map((p, i) => (i === idx ? nextPart : p))
                  : [...w.parts, nextPart];
              return { ...w, statusLine: status, parts };
            });
            const spokenName = name.replace(/[-_]/g, ' ');
            enqueueSpokenUpdate(`Modifying the ${spokenName}, sir.`);
          },
          onPartComplete: (name, status, code) => {
            setWorkshop((w) => {
              const idx = w.parts.findIndex((p) => p.name === name);
              const nextPart = { name, status, code, state: 'building' as const, repairAttempts: 0 };
              const parts =
                idx >= 0
                  ? w.parts.map((p, i) => (i === idx ? nextPart : p))
                  : [...w.parts, nextPart];
              return { ...w, statusLine: `Updated ${name}`, parts };
            });
            workshopStageRef.current?.loadPart(name, code);
            const spokenName = name.replace(/[-_]/g, ' ');
            enqueueSpokenUpdate(`Updated and fitted ${spokenName}.`);
          },
          onSay: (line) => {
            finalSay = line;
            setWorkshop((w) => ({ ...w, lastSay: line }));
          },
          onDone: () => {
            setWorkshop((w) => ({ ...w, isBuilding: false, statusLine: 'In-place edit complete' }));
            const announcement = finalSay || 'Your modifications have been fitted in place, sir.';
            appendMessage({ role: 'jarvis', text: announcement, source: 'workshop' });
            enqueueSpokenUpdate(announcement);
          },
          onError: (errMsg) => {
            const cleanStatus = formatStatusLine(errMsg);
            setWorkshop((w) => ({ ...w, isBuilding: false, lastError: errMsg, statusLine: cleanStatus }));
            appendMessage({ role: 'system', text: `3D Edit notice: ${cleanStatus}`, source: 'workshop' });
            enqueueSpokenUpdate(formatSpokenError(errMsg));
          },
        }
      );
    },
    [start3DBuild, appendMessage, enqueueSpokenUpdate]
  );

  // Automatic single-part error repair (up to 2 retries at ThinkingLevel.MEDIUM)
  const handleWorkshopPartError = useCallback(
    async (partName: string, errorMsg: string, brokenCode: string) => {
      const existing = workshopRef.current.parts.find((p) => p.name === partName);
      const nextAttempt = (existing?.repairAttempts ?? 0) + 1;

      if (nextAttempt > 2 || repairingPartsRef.current.has(partName)) {
        setWorkshop((w) => ({
          ...w,
          parts: w.parts.map((p) =>
            p.name === partName ? { ...p, state: 'error', error: errorMsg } : p
          ),
        }));
        return;
      }

      repairingPartsRef.current.add(partName);
      setWorkshop((w) => ({
        ...w,
        statusLine: `Repairing ${partName} (${nextAttempt}/2)…`,
        parts: w.parts.map((p) =>
          p.name === partName
            ? { ...p, state: 'repairing', repairAttempts: nextAttempt, error: errorMsg }
            : p
        ),
      }));

      try {
        await runWorkshopStreamRequest(
          {
            mode: 'repair',
            prompt: `Repair broken part ${partName}`,
            brokenPart: { name: partName, code: brokenCode, error: errorMsg },
          },
          {
            onTitle: () => {},
            onWait: () => {},
            onPartStart: () => {},
            onPartComplete: (fixedName, status, fixedCode) => {
              const targetName = fixedName || partName;
              setWorkshop((w) => ({
                ...w,
                parts: w.parts.map((p) =>
                  p.name === partName
                    ? { ...p, status, code: fixedCode, state: 'building', repairAttempts: nextAttempt }
                    : p
                ),
              }));
              workshopStageRef.current?.loadPart(targetName, fixedCode);
            },
            onSay: () => {},
            onDone: () => {},
            onError: (e) => {
              setWorkshop((w) => ({
                ...w,
                parts: w.parts.map((p) =>
                  p.name === partName ? { ...p, state: 'error', error: e } : p
                ),
              }));
            },
          }
        );
      } finally {
        repairingPartsRef.current.delete(partName);
      }
    },
    []
  );

  const handleWorkshopPartLoaded = useCallback((name: string) => {
    setWorkshop((w) => ({
      ...w,
      parts: w.parts.map((p) => (p.name === name ? { ...p, state: 'ready', error: undefined } : p)),
    }));
  }, []);

  // Real per-part binary .stl downloads from sandbox STLExporter
  const handleStlExported = useCallback(
    (files: Array<{ filename: string; buffer: ArrayBuffer }>) => {
      files.forEach((f, idx) => {
        window.setTimeout(() => {
          const blob = new Blob([f.buffer], { type: 'application/sla' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = f.filename;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          window.setTimeout(() => URL.revokeObjectURL(url), 1500);
        }, idx * 180);
      });
      const line = `Exported ${files.length} printable STL file${files.length === 1 ? '' : 's'} for download, sir.`;
      appendMessage({ role: 'jarvis', text: line, source: 'workshop' });
      enqueueSpokenUpdate(line);
    },
    [appendMessage, enqueueSpokenUpdate]
  );

  // Screen Share & Opt-In Webcam
  const handleToggleVision = useCallback(
    async (target: 'screen' | 'webcam') => {
      const vc = visionRef.current;
      if (!vc) return;
      if (visionKind === target) {
        vc.stop();
        setVisionKind('none');
        setVisionStream(null);
        setLastVisionPrecheck(null);
        return;
      }
      try {
        const stream = await vc.start(
          target,
          (jpegBase64) => {
            liveClientRef.current?.sendVideoFrame(jpegBase64);
          },
          () => {
            setVisionKind('none');
            setVisionStream(null);
          }
        );
        setVisionKind(target);
        setVisionStream(stream);
      } catch (err) {
        appendMessage({
          role: 'system',
          text: `Unable to start ${target}: ${String((err as { message?: string })?.message ?? err)}`,
          source: 'text',
        });
        throw err;
      }
    },
    [visionKind, appendMessage]
  );

  // Autonomous / Voice Vision Control with Privacy Confirmation
  const handleControlVision = useCallback(
    async (
      action: 'open' | 'close' | 'toggle',
      target: 'screen' | 'webcam'
    ): Promise<{ ok: boolean; summary: string }> => {
      const vc = visionRef.current;
      if (!vc) return { ok: false, summary: 'Vision system is not ready.' };

      const isCurrentlyActive = visionKind === target;

      // Close / Stop: Always execute immediately without confirmation
      if (action === 'close' || (action === 'toggle' && isCurrentlyActive)) {
        if (visionKind !== 'none') {
          const stopped = visionKind;
          vc.stop();
          setVisionKind('none');
          setVisionStream(null);
          setLastVisionPrecheck(null);
          const msg = `Stopped ${stopped === 'screen' ? 'screen sharing' : 'camera'}, sir.`;
          enqueueSpokenUpdate(msg);
          return { ok: true, summary: msg };
        }
        return { ok: true, summary: 'Visual capture is already stopped.' };
      }

      // If user requires confirmation before opening
      if (visionConfirmRequired) {
        enqueueSpokenUpdate(
          `I have requested permission to activate your ${
            target === 'screen' ? 'screen share' : 'camera'
          }, sir. Please authorize on screen.`
        );
        return new Promise<{ ok: boolean; summary: string }>((resolve) => {
          setPendingVisionAuth({ target, resolve });
        });
      }

      // Direct activation if confirmation is disabled in settings
      try {
        await handleToggleVision(target);
        const msg = `Activated ${target === 'screen' ? 'screen sharing' : 'webcam camera'}, sir.`;
        enqueueSpokenUpdate(msg);
        return { ok: true, summary: msg };
      } catch (err) {
        const errStr = String((err as { message?: string })?.message ?? err);
        return { ok: false, summary: `Unable to open ${target}: ${errStr}` };
      }
    },
    [visionKind, visionConfirmRequired, enqueueSpokenUpdate, handleToggleVision]
  );

  const handleAuthorizePendingVision = useCallback(async () => {
    if (!pendingVisionAuth) return;
    const { target, resolve } = pendingVisionAuth;
    setPendingVisionAuth(null);
    try {
      await handleToggleVision(target);
      const msg = `Authorization confirmed. ${target === 'screen' ? 'Screen share' : 'Webcam'} active, sir.`;
      enqueueSpokenUpdate(msg);
      resolve({ ok: true, summary: msg });
    } catch (err) {
      const errStr = String((err as { message?: string })?.message ?? err);
      resolve({ ok: false, summary: `Authorization granted but failed to open ${target}: ${errStr}` });
    }
  }, [pendingVisionAuth, handleToggleVision, enqueueSpokenUpdate]);

  const handleDeclinePendingVision = useCallback(() => {
    if (!pendingVisionAuth) return;
    const { target, resolve } = pendingVisionAuth;
    setPendingVisionAuth(null);
    const msg = `Visual access to ${target === 'screen' ? 'screen' : 'camera'} was declined by user for privacy.`;
    enqueueSpokenUpdate('Visual access was declined, sir.');
    resolve({ ok: false, summary: msg });
  }, [pendingVisionAuth, enqueueSpokenUpdate]);

  const handleControlMessageMonitor = useCallback(
    (action: 'on' | 'off' | 'toggle'): { ok: boolean; enabled: boolean; summary: string } => {
      const next = action === 'on' ? true : action === 'off' ? false : !autoMonitorMessages;
      if (next && visionKind !== 'screen') {
        setAutoMonitorMessages(false);
        return {
          ok: false,
          enabled: false,
          summary: 'Start Screen Share first so I can monitor incoming messages, sir.',
        };
      }
      lastMonitoredFrameRef.current = null;
      if (!next) {
        lastMonitoredMsgRef.current = '';
      }
      setAutoMonitorMessages(next);
      return {
        ok: true,
        enabled: next,
        summary: next
          ? 'Auto-Monitor Mode enabled. I will watch your shared screen for new incoming messages and copy first-person replies to your clipboard, sir.'
          : 'Auto-Monitor Mode disabled, sir.',
      };
    },
    [autoMonitorMessages, visionKind]
  );

  useEffect(() => {
    if (visionKind !== 'screen' && autoMonitorMessages) {
      setAutoMonitorMessages(false);
      lastMonitoredFrameRef.current = null;
      lastMonitoredMsgRef.current = '';
    }
  }, [visionKind, autoMonitorMessages]);

  useEffect(() => {
    if (!autoMonitorMessages || visionKind !== 'screen') return;

    const tick = async () => {
      if (monitorInFlightRef.current) return;
      const frame = visionRef.current?.getLatestFrameBase64();
      if (!frame || frame === lastMonitoredFrameRef.current) return;

      lastMonitoredFrameRef.current = frame;
      monitorInFlightRef.current = true;
      try {
        const res = await fetch('/api/desktop/monitor-reply', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            frameBase64: frame,
            lastSeenMessage: lastMonitoredMsgRef.current,
          }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          ok?: boolean;
          hasNew?: boolean;
          senderName?: string;
          incomingMessage?: string;
          draftReply?: string;
        };
        if (data.ok && data.hasNew && data.draftReply && data.incomingMessage) {
          lastMonitoredMsgRef.current = data.incomingMessage;
          try {
            if (navigator.clipboard?.writeText) {
              await navigator.clipboard.writeText(data.draftReply);
            }
          } catch {}
          appendMessage({
            role: 'jarvis',
            text: `**Copied reply for ${data.senderName || 'chat'}** *(in response to: "${data.incomingMessage}")*:\n\n> ${data.draftReply}\n\nReady to \`Cmd+V\` and send, sir.`,
            source: 'text',
          });
          enqueueSpokenUpdate(`New reply for ${data.senderName || 'your chat'} copied to clipboard, sir.`);
        }
      } catch {
        // Ignore transient network errors during background polling
      } finally {
        monitorInFlightRef.current = false;
      }
    };

    void tick();
    const id = window.setInterval(() => {
      void tick();
    }, 4000);
    return () => window.clearInterval(id);
  }, [autoMonitorMessages, visionKind, appendMessage, enqueueSpokenUpdate]);

  // Build tool context helper
  const makeToolContext = useCallback(
    (includeAgent = true): ToolExecutionContext => ({
      getVaultItems: () => vaultItemsRef.current,
      refreshVault,
      getTasks: () => tasksRef.current,
      refreshTasks,
      refreshDownloads,
      onSourceFocus: handleSourceFocus,
      onNavigateView: (targetView) => {
        setActiveView(targetView);
      },
      onStart3DBuild: (prompt, useVision, modelOverride) => {
        void start3DBuild(prompt, useVision, modelOverride);
      },
      onEdit3DBuild: (instruction) => {
        void edit3DBuild(instruction);
      },
      onStageCommand: handleStageCommand,
      onControlVision: handleControlVision,
      onControlMessageMonitor: handleControlMessageMonitor,
      onSwitchPersona: (persona) => {
        void switchAiPersonaRef.current(persona);
      },
      onShutdown: () => {
        setAutoMonitorMessages(false);
        const start = Date.now();
        const waitForFarewell = () => {
          const elapsed = Date.now() - start;
          const stillSpeaking = liveClientRef.current?.audioPlayer?.isPlaying?.() ?? false;
          if (stillSpeaking && elapsed < 4200) {
            window.setTimeout(waitForFarewell, 250);
            return;
          }
          try {
            liveClientRef.current?.disconnect();
          } catch {}
          try {
            visionRef.current?.stop();
          } catch {}
          setVisionKind('none');
          setVisionStream(null);
          setIsPoweredOff(true);
          try {
            window.close();
          } catch {}
        };
        window.setTimeout(waitForFarewell, 1800);
      },
      onRenderWidget: (widget) => {
        if (widget.type === 'math') {
          appendMessage({
            role: 'jarvis',
            text: '',
            source: 'text',
            uiWidget: widget,
          });
        } else {
          // Project onto the multi-drawing adaptive canvas beside chat (tables/charts/metrics/comparisons coexist)
          upsertCanvasWidget(widget);
        }
        setActiveView('home');
      },
      onGenerateCode: async ({ prompt, title, language, editExisting }) => {
        const currentProj =
          codeProjectsRef.current.find((p) => p.id === activeCodeProjectIdRef.current) ??
          codeProjectsRef.current[0] ??
          null;
        const isContinueCommand =
          /^\s*(continue|resume|keep\s+going|finish(\s+it|\s+the\s+rest)?|carry\s+on)\b/i.test(prompt);
        const looksLikeEdit =
          isContinueCommand ||
          (/\b(edit|update|change|modify|fix|add|remove|replace|refactor|style|tweak|improve|make\s+it)\b/i.test(prompt) &&
            !/\b(new\s+project|from\s+scratch|start\s+over|create\s+a\s+new)\b/i.test(prompt));
        const isEdit =
          editExisting === false && !isContinueCommand
            ? false
            : Boolean(
                currentProj &&
                  (isContinueCommand ||
                    ((editExisting || looksLikeEdit) && currentProj.files.length > 0))
              );
        const projId = isEdit && currentProj ? currentProj.id : `code_${Date.now()}`;
        const now = Date.now();
        const savedPartial =
          isContinueCommand && lastCodeRawBufferRef.current?.projectId === projId
            ? lastCodeRawBufferRef.current.rawBuffer
            : isContinueCommand && currentProj && currentProj.files.length > 0
              ? currentProj.files
                  .map((f, idx) => {
                    const isLast = idx === currentProj.files.length - 1;
                    return isLast
                      ? `//@file ${f.path} | ${f.language}\n${f.content}`
                      : `//@file ${f.path} | ${f.language}\n${f.content}\n//@endfile`;
                  })
                  .join('\n')
              : '';
        const effectivePrompt =
          isContinueCommand && currentProj
            ? `${prompt}. Original goal: ${currentProj.prompt}`
            : prompt;

        if (!isEdit) {
          const initialProj: CodeProject = {
            id: projId,
            title: title || prompt.slice(0, 48),
            prompt,
            summary: '',
            modelUsed: 'gemini-4-hydrogen',
            files: [],
            isGenerating: true,
            error: null,
            createdAt: now,
            updatedAt: now,
          };
          setCodeProjects((prev) => [initialProj, ...prev]);
          setActiveCodeProjectId(projId);
        } else if (currentProj) {
          setCodeProjects((prev) =>
            prev.map((p) =>
              p.id === projId ? { ...p, isGenerating: true, error: null, updatedAt: now } : p
            )
          );
          setActiveCodeProjectId(projId);
        }

        setActiveView('code');

        const parseCodeBuffer = (raw: string) => {
          const tMatch = raw.match(/^\s*\/\/@title\s+(.+)$/m);
          const sMatch = raw.match(/^\s*\/\/@summary\s+(.+)$/m);
          const parsedFiles: CodeFile[] = [];
          const fileRe = /\/\/@file\s+([^\|\n]+?)(?:\s*\|\s*([^\n]+))?\n([\s\S]*?)(?=\/\/@endfile|\/\/@file|$)/g;
          let m: RegExpExecArray | null;
          while ((m = fileRe.exec(raw)) !== null) {
            const filePath = m[1].trim();
            const lang = (m[2] || filePath.split('.').pop() || 'text').trim();
            const content = m[3].replace(/\n$/, '');
            if (filePath) {
              parsedFiles.push({ path: filePath, language: lang, content });
            }
          }
          return {
            title: tMatch?.[1]?.trim(),
            summary: sMatch?.[1]?.trim(),
            files: parsedFiles,
          };
        };

        let rawBuffer = savedPartial;
        let resolvedModel = 'gemini-4-hydrogen';

        const mergeFiles = (base: CodeFile[], incoming: CodeFile[]): CodeFile[] => {
          const map = new Map<string, CodeFile>();
          for (const f of base) map.set(f.path, f);
          for (const f of incoming) map.set(f.path, f);
          return Array.from(map.values());
        };
        const baseFilesForContinue =
          isContinueCommand && !savedPartial && currentProj ? currentProj.files : [];

        const runStreamAttempt = async (resumeFromBuffer?: string) => {
          const resp = await fetch('/api/code/stream', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              prompt: effectivePrompt,
              title: title || (isEdit && currentProj ? currentProj.title : undefined),
              language,
              existingFiles:
                !resumeFromBuffer && isEdit && currentProj && currentProj.files.length > 0
                  ? currentProj.files
                  : undefined,
              resumeBuffer: resumeFromBuffer || undefined,
              isContinue: isContinueCommand,
            }),
          });

          if (!resp.ok || !resp.body) {
            throw new Error(`Code stream failed: HTTP ${resp.status}`);
          }

          const reader = resp.body.getReader();
          const decoder = new TextDecoder();
          let sseBuffer = '';

          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            sseBuffer += decoder.decode(value, { stream: true });
            const blocks = sseBuffer.split('\n\n');
            sseBuffer = blocks.pop() || '';

            for (const block of blocks) {
              const eventMatch = block.match(/^event:\s*(\S+)/m);
              const dataMatch = block.match(/^data:\s*(.+)$/m);
              if (!eventMatch || !dataMatch) continue;
              const eventType = eventMatch[1];
              let payload: any = {};
              try {
                payload = JSON.parse(dataMatch[1]);
              } catch {}

              if (eventType === 'chunk' && typeof payload.text === 'string') {
                rawBuffer += payload.text;
                lastCodeRawBufferRef.current = {
                  projectId: projId,
                  rawBuffer,
                  prompt: effectivePrompt,
                };
                const parsed = parseCodeBuffer(rawBuffer);
                const latest = parsed.files[parsed.files.length - 1];
                if (latest) {
                  setActivityStatus(`Writing ${latest.path} (${latest.content.split('\n').length} lines)…`);
                }
                setCodeProjects((prev) =>
                  prev.map((p) =>
                    p.id === projId
                      ? {
                          ...p,
                          title: parsed.title || p.title,
                          summary: parsed.summary || p.summary,
                          files:
                            parsed.files.length > 0
                              ? mergeFiles(baseFilesForContinue, parsed.files)
                              : p.files,
                          updatedAt: Date.now(),
                        }
                      : p
                  )
                );
              } else if (eventType === 'done') {
                if (payload.modelUsed) resolvedModel = String(payload.modelUsed);
              } else if (eventType === 'error') {
                throw new Error(String(payload.message || 'Code generation failed.'));
              }
            }
          }
        };

        try {
          try {
            await runStreamAttempt(savedPartial || undefined);
          } catch (firstErr) {
            const firstMsg = String((firstErr as Error)?.message ?? firstErr);
            if (/network\s*error|failed\s*to\s*fetch|aborted|load\s*failed/i.test(firstMsg)) {
              setActivityStatus('Connection interrupted — resuming Code Studio stream…');
              await new Promise((r) => setTimeout(r, 1200));
              await runStreamAttempt(rawBuffer || savedPartial || undefined);
            } else {
              throw firstErr;
            }
          }

          const finalParsed = parseCodeBuffer(rawBuffer);
          const parsedOrRaw =
            finalParsed.files.length > 0
              ? finalParsed.files
              : [{ path: 'output.txt', language: language || 'text', content: rawBuffer.trim() }];
          const finalFiles = mergeFiles(baseFilesForContinue, parsedOrRaw);
          const finalTitle = finalParsed.title || title || prompt.slice(0, 48);
          const finalSummary =
            finalParsed.summary ||
            `Generated ${finalFiles.length} file(s) using ${resolvedModel} and sent to the Code tab.`;

          setCodeProjects((prev) =>
            prev.map((p) =>
              p.id === projId
                ? {
                    ...p,
                    title: finalTitle,
                    summary: finalSummary,
                    modelUsed: resolvedModel,
                    files: finalFiles,
                    isGenerating: false,
                    updatedAt: Date.now(),
                  }
                : p
            )
          );

          return {
            ok: true,
            title: finalTitle,
            modelUsed: resolvedModel,
            filesCount: finalFiles.length,
            summary: `${finalTitle} (${finalFiles.map((f) => f.path).join(', ')}) generated with ${resolvedModel} and sent to the Code tab. ${finalSummary}`,
          };
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          setCodeProjects((prev) =>
            prev.map((p) =>
              p.id === projId ? { ...p, isGenerating: false, error: msg, updatedAt: Date.now() } : p
            )
          );
          return { ok: false, summary: `Code generation failed: ${msg}` };
        }
      },
      onRunAgentTask: includeAgent
        ? async (goal: string) => {
            const run = await launchAgentRun(goal);
            return {
              ok: run.status === 'completed',
              summary: run.finalAnswer ?? run.spokenSummary ?? 'Agent finished.',
              sourceIds: run.sourceIds,
            };
          }
        : undefined,
      requestToolApproval: async (tool: string, args: Record<string, unknown>) => {
        if (sessionApprovedToolsRef.current.has(tool)) return true;
        return new Promise<boolean>((resolve) => {
          setPendingToolApproval({ tool, args, resolve });
        });
      },
    }),
    [
      refreshVault,
      refreshTasks,
      refreshDownloads,
      handleSourceFocus,
      start3DBuild,
      edit3DBuild,
      upsertCanvasWidget,
      handleStageCommand,
      handleControlVision,
    ]
  );

  // True Multi-Step Autonomous Agent Loop
  const launchAgentRun = useCallback(
    async (goal: string): Promise<AgentRunState> => {
      const innerCtx = makeToolContext(false);
      const activePersona = hudPersonaRef.current;
      const result = await runAutonomousAgentLoop(
        goal,
        innerCtx,
        (updated) => {
          setAgentRuns((prev) => {
            const idx = prev.findIndex((r) => r.id === updated.id);
            if (idx >= 0) return prev.map((r, i) => (i === idx ? updated : r));
            return [updated, ...prev];
          });
        },
        activePersona
      );

      appendMessage({
        role: 'jarvis',
        persona: activePersona,
        text: result.finalAnswer ?? 'Agent run complete.',
        source: 'agent',
        sourceIds: result.sourceIds,
      });

      if (result.spokenSummary) {
        enqueueSpokenUpdate(result.spokenSummary);
      }

      return result;
    },
    [makeToolContext, appendMessage, enqueueSpokenUpdate]
  );

  const toolCtxRef = useRef<ToolExecutionContext>(makeToolContext(true));
  toolCtxRef.current = makeToolContext(true);

  const ensureLiveClient = useCallback(() => {
    if (liveClientRef.current) return liveClientRef.current;

    const client = new JarvisLiveClient({
      onStateChange: (state, model, err) => {
        setLiveState(state);
        if (model) setActiveLiveModel(model);
        if (err) {
          appendMessage({ role: 'system', text: `Live session error: ${err}`, source: 'voice' });
        }
      },
      onInputTranscript: (chunk) => {
        liveTurnEndedRef.current = false;
        liveInputAccRef.current += chunk;
        setLiveInputTranscript(liveInputAccRef.current);
      },
      onOutputTranscript: (chunk) => {
        if (liveInputAccRef.current.trim()) {
          const spoken = liveInputAccRef.current.trim();
          lastLiveUserUtteranceRef.current = spoken;
          lastSpatialPromptRef.current = spoken;
          appendMessage({ role: 'user', text: spoken, source: 'voice' });
          if (/\b(open|launch|start|enter|show)\b.*\bbarehands\b/i.test(spoken)) {
            setActiveView('home');
            setBarehandsOpen(true);
          } else if (/\b(close|exit|leave|stop)\b.*\bbarehands\b/i.test(spoken)) {
            setBarehandsOpen(false);
          } else if (/\b(open|show|switch to|go to)\b.*\b(hardware|rover|lights)\b/i.test(spoken)) {
            setActiveView('hardware');
          } else if (/\b(open|show|switch to|go to)\b.*\b(hud|home)\b/i.test(spoken)) {
            setActiveView('home');
          } else {
            const targetPersona = matchPersonaSwitchCommand(spoken);
            if (targetPersona && targetPersona !== hudPersonaRef.current) {
              void switchAiPersonaRef.current(targetPersona);
            }
          }
          liveInputAccRef.current = '';
          setLiveInputTranscript('');
        }
        liveOutputAccRef.current += chunk;
        setLiveOutputTranscript(liveOutputAccRef.current);
      },
      onTurnComplete: () => {
        if (liveInputAccRef.current.trim()) {
          const spoken = liveInputAccRef.current.trim();
          lastLiveUserUtteranceRef.current = spoken;
          lastSpatialPromptRef.current = spoken;
          appendMessage({ role: 'user', text: spoken, source: 'voice' });
          if (/\b(open|launch|start|enter|show)\b.*\bbarehands\b/i.test(spoken)) {
            setActiveView('home');
            setBarehandsOpen(true);
          } else if (/\b(close|exit|leave|stop)\b.*\bbarehands\b/i.test(spoken)) {
            setBarehandsOpen(false);
          } else if (/\b(open|show|switch to|go to)\b.*\b(hardware|rover|lights)\b/i.test(spoken)) {
            setActiveView('hardware');
          } else if (/\b(open|show|switch to|go to)\b.*\b(hud|home)\b/i.test(spoken)) {
            setActiveView('home');
          } else {
            const targetPersona = matchPersonaSwitchCommand(spoken);
            if (targetPersona && targetPersona !== hudPersonaRef.current) {
              void switchAiPersonaRef.current(targetPersona);
            }
          }
          liveInputAccRef.current = '';
          setLiveInputTranscript('');
        }
        if (liveOutputAccRef.current.trim()) {
          if (isBootGreetingTurnRef.current) {
            isBootGreetingTurnRef.current = false;
          } else {
            appendMessage({ role: 'jarvis', text: liveOutputAccRef.current.trim(), source: 'voice' });
          }
          liveOutputAccRef.current = '';
          setLiveOutputTranscript('');
        }
        if (!liveTurnHadDrawRef.current && lastLiveUserUtteranceRef.current) {
          const fallbackDraw = parseUiDrawFromText(lastLiveUserUtteranceRef.current);
          if (fallbackDraw.length > 0) {
            dispatchUiDraw(fallbackDraw);
          }
        }
        lastLiveUserUtteranceRef.current = '';
        liveTurnHadDrawRef.current = false;
        liveTurnEndedRef.current = true;
        if (!isJarvisSpeakingRef.current && autoPausedMediaRef.current) {
          if (mediaResumeTimerRef.current) window.clearTimeout(mediaResumeTimerRef.current);
          mediaResumeTimerRef.current = window.setTimeout(() => {
            mediaResumeTimerRef.current = null;
            if (autoPausedMediaRef.current && !isJarvisSpeakingRef.current) {
              autoPausedMediaRef.current = false;
              mediaControl.resume();
            }
          }, 350);
        }
      },
      onToolCall: async (calls) => {
        const responses: Array<{ id: string; name: string; response: Record<string, unknown> }> = [];
        try {
          for (const call of calls) {
            if (call.name === 'media_control') {
              autoPausedMediaRef.current = false;
            }
            if (['draw_on_ui', 'annotate_ui', 'highlight_ui', 'point_to_ui'].includes(call.name)) {
              liveTurnHadDrawRef.current = true;
            }
            setActivityStatus(describeToolActivity(call.name, call.args));
            const receipt = await executeJarvisTool(call.name, call.args, toolCtxRef.current);
            responses.push({
              id: call.id,
              name: call.name,
              response: {
                ok: receipt.ok,
                summary: receipt.summary,
                data: receipt.data,
                error: receipt.error,
              },
            });
          }
          return responses;
        } finally {
          setActivityStatus(null);
        }
      },
      onPlaybackChange: (playing) => {
        isJarvisSpeakingRef.current = playing;
        setIsJarvisSpeaking(playing);
        if (playing) {
          if (mediaResumeTimerRef.current) {
            window.clearTimeout(mediaResumeTimerRef.current);
            mediaResumeTimerRef.current = null;
          }
          if (mediaControl.getState().isPlaying) {
            autoPausedMediaRef.current = true;
            mediaControl.pause();
          }
        } else if (autoPausedMediaRef.current) {
          if (mediaResumeTimerRef.current) window.clearTimeout(mediaResumeTimerRef.current);
          mediaResumeTimerRef.current = window.setTimeout(() => {
            mediaResumeTimerRef.current = null;
            if (autoPausedMediaRef.current && !isJarvisSpeakingRef.current) {
              autoPausedMediaRef.current = false;
              mediaControl.resume();
            }
          }, 350);
        }
      },
      onThinkingChange: (thinking) => {
        setIsLiveThinking(thinking);
      },
    });

    liveClientRef.current = client;
    return client;
  }, [appendMessage]);

  const buildLiveRecentHistory = useCallback((activePersona: HudPersona) => {
    const activeTheme = getHudTheme(activePersona);
    // Strict persona history isolation: only include user turns and turns from the ACTIVE assistant
    // so a newly selected assistant never mimics a previous assistant's name, accent, or tone.
    return messagesRef.current
      .filter((m) => m.role === 'user' || (m.role === 'jarvis' && m.persona === activePersona))
      .slice(-12)
      .map((m) => `${m.role === 'user' ? 'User' : activeTheme.label}: ${m.text}`)
      .join('\n');
  }, []);

  const buildLiveUserContext = useCallback(() => {
    const ms = mediaControl.getState();
    const nowPlaying = ms.currentTrack
      ? `${ms.isPlaying ? 'Playing' : 'Paused'}: "${ms.currentTrack.title}" by ${ms.currentTrack.artist}`
      : undefined;
    const base = userProfileEngine.buildUserContextString({
      tasks: tasksRef.current,
      weather: dailyBriefingEngine.getLastWeather(),
      events: dailyBriefingEngine.getEvents(),
      location: dailyBriefingEngine.getLocation(),
      nowPlaying,
    });
    const activeTheme = getHudTheme(hudPersonaRef.current);
    return `${activeTheme.personalityInstruction}\n\n${base}`;
  }, []);

  const switchAiPersona = useCallback(
    async (target: HudPersona) => {
      const switchSeq = ++personaSwitchSeqRef.current;
      const nextTheme = getHudTheme(target);
      soundFx.play('repulsor');

      // Stop any early boot audio immediately so the previous assistant never speaks over the new one
      try {
        (window as unknown as { __jarvisEarlyBoot?: { stop?: () => void } }).__jarvisEarlyBoot?.stop?.();
      } catch {}

      // Clear any half-accumulated transcripts from the outgoing assistant
      liveInputAccRef.current = '';
      liveOutputAccRef.current = '';
      setLiveInputTranscript('');
      setLiveOutputTranscript('');
      isBootGreetingTurnRef.current = false;

      setHudPersona(target);
      hudPersonaRef.current = target;
      try {
        localStorage.setItem('jarvis_hud_persona', target);
      } catch {}

      const client = liveClientRef.current;
      if (!client) return;

      const shouldReconnect = client.isActiveOrConnecting() || liveStateRef.current === 'error';
      const shouldStartMic = client.mic.isActive() && !micMuted;

      // Always flush any playing audio immediately
      client.audioPlayer.stopAndFlush();

      if (shouldReconnect) {
        client.disconnect(true);
        await new Promise((r) => window.setTimeout(r, 90));
        if (personaSwitchSeqRef.current !== switchSeq) return;

        const vaultSummary = buildVaultSummaryForModel(vaultItemsRef.current);
        const recentHistory = buildLiveRecentHistory(target);
        try {
          await client.connect(
            vaultSummary,
            shouldStartMic,
            recentHistory,
            buildLiveUserContext(),
            nextTheme.voiceName,
            target,
            true
          );
          if (personaSwitchSeqRef.current !== switchSeq) return;
          client.mic.setMuted(micMuted);
          client.audioPlayer.setMuted(speakerMuted);
        } catch {
          // surfaced via onStateChange
        }
      }
    },
    [buildLiveRecentHistory, buildLiveUserContext, micMuted, speakerMuted]
  );

  const switchAiPersonaRef = useRef(switchAiPersona);
  switchAiPersonaRef.current = switchAiPersona;

  const handleToggleLiveSession = async () => {
    const client = ensureLiveClient();
    if (liveState === 'connected' || liveState === 'connecting') {
      personaSwitchSeqRef.current++;
      client.disconnect(true);
      return;
    }
    const activePersona = hudPersonaRef.current;
    const activeTheme = getHudTheme(activePersona);
    const connectSeq = ++personaSwitchSeqRef.current;
    const vaultSummary = buildVaultSummaryForModel(vaultItemsRef.current);
    const recentHistory = buildLiveRecentHistory(activePersona);
    try {
      await client.connect(
        vaultSummary,
        true,
        recentHistory,
        buildLiveUserContext(),
        activeTheme.voiceName,
        activePersona,
        true
      );
      if (personaSwitchSeqRef.current !== connectSeq) return;
      client.mic.setMuted(micMuted);
      client.audioPlayer.setMuted(speakerMuted);
    } catch {
      // surfaced via onStateChange
    }
  };

  const handleRunDailyBriefing = async () => {
    dailyBriefingEngine.markRunToday();
    const briefing = await dailyBriefingEngine.generateBriefing(tasksRef.current, vaultItemsRef.current.length);
    appendMessage({
      role: 'jarvis',
      source: 'agent',
      text: `**Executive Daily Briefing**\n\n${briefing.spokenScript}`,
    });

    if (speakerMuted || urlMuted) return;

    const client = ensureLiveClient();
    const activePersona = hudPersonaRef.current;
    const activeTheme = getHudTheme(activePersona);
    if (!client.isConnected() || client.getActivePersona() !== activePersona) {
      const connectSeq = ++personaSwitchSeqRef.current;
      const vaultSummary = buildVaultSummaryForModel(vaultItemsRef.current);
      const recentHistory = buildLiveRecentHistory(activePersona);
      try {
        await client.connect(
          vaultSummary,
          true,
          recentHistory,
          buildLiveUserContext(),
          activeTheme.voiceName,
          activePersona,
          true
        );
        if (personaSwitchSeqRef.current !== connectSeq) return;
        client.mic.setMuted(micMuted);
        client.audioPlayer.setMuted(speakerMuted);
      } catch {
        return;
      }
    }
    client.enqueueSpokenAnnouncement(briefing.spokenScript);
  };

  // Mic button in CommandBar: connects Live if disconnected, activates mic if standby, or toggles mic mute
  const handleToggleVoiceOrMic = async () => {
    const client = liveClientRef.current;
    if (
      (liveState !== 'connected' && liveState !== 'connecting') ||
      (client && client.getActivePersona() !== hudPersonaRef.current)
    ) {
      if (client && client.isActiveOrConnecting()) {
        client.disconnect(true);
      }
      await handleToggleLiveSession();
      return;
    }
    if (client && !client.mic.isActive()) {
      setMicMuted(false);
      client.setMicMuted(false);
      return;
    }
    const next = !micMuted;
    setMicMuted(next);
    client?.setMicMuted(next);
  };

  const triggerLiveBootGreeting = useCallback(
    async (client: JarvisLiveClient, targetPersona: HudPersona) => {
      if (bootGreetingSentRef.current || hudPersonaRef.current !== targetPersona) return;
      const theme = getHudTheme(targetPersona);
      if (!client.isConnected() || client.getActivePersona() !== targetPersona) {
        const vaultSummary = buildVaultSummaryForModel(vaultItemsRef.current);
        try {
          await client.connect(
            vaultSummary,
            false,
            '',
            buildLiveUserContext(),
            theme.voiceName,
            targetPersona
          );
          if (hudPersonaRef.current !== targetPersona) return;
          setMicMuted(true);
          client.audioPlayer.setMuted(speakerMuted);
        } catch {
          return;
        }
      }
      if (bootGreetingSentRef.current || hudPersonaRef.current !== targetPersona) return;
      bootGreetingSentRef.current = true;
      isBootGreetingTurnRef.current = true;
      setBootGreetingSent(true);
      setBootStage(`${theme.label} Voice Core Active`);
      client.sendBootGreeting(getBootVoicePrompt(targetPersona, userProfileEngine.getProfile().preferredName));
    },
    [buildLiveUserContext, speakerMuted]
  );

  // Play pre-fetched native Gemini TTS boot audio through PcmAudioPlayer (drives orb + 28-bar EQ)
  const playBootSpeechPayload = useCallback(
    async (
      client: JarvisLiveClient,
      payload: { audioBase64: string; mimeType: string; text: string; persona: HudPersona }
    ): Promise<boolean> => {
      if (bootGreetingSentRef.current) return true;
      const theme = getHudTheme(payload.persona);
      client.audioPlayer.setMuted(false);
      const started = await client.audioPlayer.playEncodedAudioBase64(
        payload.audioBase64,
        payload.mimeType
      );
      if (!started) return false;
      bootGreetingSentRef.current = true;
      bootSpokeRef.current = true;
      setBootGreetingSent(true);
      setBootAudioNeedsGesture(false);
      setBootVoiceCaption(payload.text);
      setBootStage(`${theme.label} Voice Core Active`);
      return true;
    },
    []
  );

  // Cinematic Boot Choreography + Instant t=0ms Spoken Selected-Assistant Voice while App Loads in BG
  useEffect(() => {
    let cancelled = false;
    let unsubscribeEarly: (() => void) | null = null;
    const activePersona = hudPersonaRef.current;
    const theme = getHudTheme(activePersona);

    bootGreetingSentRef.current = false;
    bootSpokeRef.current = false;
    isBootGreetingTurnRef.current = false;
    bootAudioPayloadRef.current = null;
    setBootGreetingSent(false);
    setBootVoiceReady(false);
    setBootVoiceCaption('');
    setBootTasksReady(false);
    setBootProgress(16);
    setBootStage('Initializing');

    const timers: number[] = [];
    const schedule = (fn: () => void, ms: number) => {
      const id = window.setTimeout(() => {
        if (!cancelled) fn();
      }, ms);
      timers.push(id);
    };

    schedule(() => {
      setBootProgress(26);
      setBootStage('Optical Horizon');
    }, 950);

    schedule(() => {
      setBootProgress(52);
      setBootStage('Materializing Core');
    }, 2250);

    schedule(() => {
      setBootProgress(78);
      setBootStage('Synchronizing Neural Space');
    }, 3850);

    schedule(() => {
      setBootProgress(94);
      setBootStage('Calibrating Voice Link');
    }, 4950);

    schedule(() => {
      setBootProgress(100);
      setBootStage('Online');
      setBootTasksReady(true);
    }, 5800);

    // Warm-connect Live WebSocket silently in background while assistant entertains the user
    if (!speakerMuted && !urlMuted) {
      const client = ensureLiveClient();
      const bootSwitchSeq = personaSwitchSeqRef.current;

      void (async () => {
        if (
          !client.isActiveOrConnecting() &&
          !cancelled &&
          hudPersonaRef.current === activePersona &&
          personaSwitchSeqRef.current === bootSwitchSeq
        ) {
          const vaultSummary = buildVaultSummaryForModel(vaultItemsRef.current);
          try {
            await client.connect(
              vaultSummary,
              false,
              '',
              buildLiveUserContext(),
              theme.voiceName,
              activePersona
            );
            if (
              !cancelled &&
              hudPersonaRef.current === activePersona &&
              personaSwitchSeqRef.current === bootSwitchSeq
            ) {
              setMicMuted(true);
              client.audioPlayer.setMuted(false);
            }
          } catch {
            // Non-blocking background uplink
          }
        }
      })();

      // On initial page open (bootRunId === 0), adopt the t=0ms index.html early boot audio controller!
      const early = (window as unknown as {
        __jarvisEarlyBoot?: {
          persona: string;
          state: 'loading' | 'playing' | 'blocked' | 'ended' | 'failed';
          text: string;
          payload: { audioBase64: string; mimeType: string; text: string; persona: HudPersona } | null;
          subscribe: (fn: (c: any) => void) => () => void;
          unlock: () => boolean;
          stop: () => void;
        };
      }).__jarvisEarlyBoot;

      if (bootRunId === 0 && early && early.persona === activePersona) {
        const syncEarly = (ctrl: typeof early) => {
          if (cancelled) return;
          if (ctrl.payload) {
            bootAudioPayloadRef.current = { ...ctrl.payload, persona: activePersona };
            setBootVoiceReady(true);
          }
          if (ctrl.text) {
            setBootVoiceCaption(ctrl.text);
          }
          if (ctrl.state === 'playing') {
            bootGreetingSentRef.current = true;
            bootSpokeRef.current = true;
            setBootGreetingSent(true);
            setBootAudioNeedsGesture(false);
            setIsJarvisSpeaking(true);
          } else if (ctrl.state === 'blocked') {
            setBootVoiceReady(true);
            setBootAudioNeedsGesture(true);
            setBootStage('Ready');
          } else if (ctrl.state === 'ended') {
            bootSpokeRef.current = true;
            setIsJarvisSpeaking(false);
          } else if (ctrl.state === 'failed') {
            void (async () => {
              const unlocked = await client.audioPlayer.unlock(50);
              if (cancelled) return;
              if (unlocked && !bootGreetingSentRef.current) {
                await triggerLiveBootGreeting(client, activePersona);
              }
            })();
          }
        };

        unsubscribeEarly = early.subscribe(syncEarly);
        syncEarly(early);
      } else {
        // Replay boot sequence (bootRunId > 0): always pop a brand-new live-improvised clip!
        early?.stop();

        void (async () => {
          const hour = new Date().getHours();
          const timeOfDay = hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening';
          const bootUserContext = userProfileEngine.buildUserContextString({
            tasks: tasksRef.current,
            weather: dailyBriefingEngine.getLastWeather(),
            events: dailyBriefingEngine.getEvents(),
            location: dailyBriefingEngine.getLocation(),
          });
          const profileHash = userProfileEngine.getProfileHash(dailyBriefingEngine.getLocation());
          const nextClipKey = `jarvis_next_boot_voice_v6_${activePersona}_${profileHash}`;

          let ttsPayload: {
            audioBase64: string;
            mimeType: string;
            text: string;
            persona: HudPersona;
          } | null = null;

          // Consume a prefetched single-use clip if ready for this persona & profile, otherwise synthesize fresh
          try {
            const raw = window.localStorage.getItem(nextClipKey);
            if (raw) {
              window.localStorage.removeItem(nextClipKey);
              const parsed = JSON.parse(raw) as {
                audioBase64?: string;
                mimeType?: string;
                text?: string;
                timeOfDay?: string;
                ts?: number;
              };
              const freshEnough = parsed?.ts && Date.now() - parsed.ts < 3 * 60 * 60 * 1000;
              if (parsed?.audioBase64 && parsed.timeOfDay === timeOfDay && freshEnough) {
                ttsPayload = {
                  audioBase64: parsed.audioBase64,
                  mimeType: parsed.mimeType || 'audio/wav',
                  text: parsed.text || '',
                  persona: activePersona,
                };
              }
            }
          } catch {
            // ignore
          }

          if (!ttsPayload) {
            ttsPayload = await fetch('/api/boot/speak', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                persona: activePersona,
                timeOfDay,
                userContext: bootUserContext,
                profileHash,
              }),
            })
              .then(async (resp) => {
                if (!resp.ok) return null;
                const json = (await resp.json()) as {
                  ok?: boolean;
                  audioBase64?: string;
                  mimeType?: string;
                  text?: string;
                };
                if (!json?.ok || !json.audioBase64) return null;
                return {
                  audioBase64: json.audioBase64,
                  mimeType: json.mimeType || 'audio/wav',
                  text: json.text || '',
                  persona: activePersona,
                };
              })
              .catch(() => null);
          }

          if (cancelled) return;

          if (ttsPayload) {
            bootAudioPayloadRef.current = ttsPayload;
            setBootVoiceReady(true);

            if (!bootGreetingSentRef.current) {
              const played = await playBootSpeechPayload(client, ttsPayload);
              if (played) return;
            }

            if (!bootGreetingSentRef.current) {
              setBootAudioNeedsGesture(true);
              setBootStage('Ready');
            }
            return;
          }

          const unlocked = await client.audioPlayer.unlock(50);
          if (cancelled) return;
          if (unlocked && !bootGreetingSentRef.current) {
            await triggerLiveBootGreeting(client, activePersona);
          } else if (!bootGreetingSentRef.current) {
            setBootAudioNeedsGesture(true);
          }
        })();
      }
    } else {
      setBootAudioNeedsGesture(false);
    }

    return () => {
      cancelled = true;
      if (unsubscribeEarly) unsubscribeEarly();
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [bootRunId]);

  // Background Rolling Prefetch: once inside the studio (or when switching assistant), quietly queue
  // ONE brand-new live-improvised clip for the NEXT launch so it speaks at t=0ms and never repeats!
  useEffect(() => {
    if (isBooting || speakerMuted || urlMuted) return;
    let cancelled = false;
    const profileHash = userProfileEngine.getProfileHash(dailyBriefingEngine.getLocation());
    const nextClipKey = `jarvis_next_boot_voice_v6_${hudPersona}_${profileHash}`;

    const timerId = window.setTimeout(() => {
      void (async () => {
        const hour = new Date().getHours();
        const timeOfDay = hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening';
        const bootUserContext = userProfileEngine.buildUserContextString({
          tasks: tasksRef.current,
          weather: dailyBriefingEngine.getLastWeather(),
          events: dailyBriefingEngine.getEvents(),
          location: dailyBriefingEngine.getLocation(),
        });

        // Skip if we already have a fresh unused clip queued for this persona, profile & time of day
        try {
          const existingRaw = window.localStorage.getItem(nextClipKey);
          if (existingRaw) {
            const parsed = JSON.parse(existingRaw) as { timeOfDay?: string; ts?: number };
            if (
              parsed?.timeOfDay === timeOfDay &&
              parsed?.ts &&
              Date.now() - parsed.ts < 2 * 60 * 60 * 1000
            ) {
              return;
            }
          }
        } catch {
          // ignore
        }

        try {
          const resp = await fetch('/api/boot/speak', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              persona: hudPersona,
              timeOfDay,
              userContext: bootUserContext,
              profileHash,
            }),
          });
          if (!resp.ok || cancelled) return;
          const json = (await resp.json()) as {
            ok?: boolean;
            audioBase64?: string;
            mimeType?: string;
            text?: string;
            timeOfDay?: string;
          };
          if (!json?.ok || !json.audioBase64 || cancelled) return;
          window.localStorage.setItem(
            nextClipKey,
            JSON.stringify({
              audioBase64: json.audioBase64,
              mimeType: json.mimeType || 'audio/wav',
              text: json.text || '',
              persona: hudPersona,
              timeOfDay: json.timeOfDay || timeOfDay,
              ts: Date.now(),
            })
          );
        } catch {
          // Non-fatal background prefetch
        }
      })();
    }, 1800);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, [hudPersona, isBooting, speakerMuted, urlMuted]);

  // Smart Boot Exit Watcher: hold while assistant speaks out loud (or awaits tap to unlock), dissolve cleanly when finished
  useEffect(() => {
    if (!isBooting) return;

    if (isJarvisSpeaking) {
      bootSpokeRef.current = true;
      const maxSpeakTimer = window.setTimeout(() => {
        setIsBooting(false);
      }, 22000);
      return () => window.clearTimeout(maxSpeakTimer);
    }

    if (!bootTasksReady) return;

    // Assistant just finished speaking its boot intro -> crisp confirmation + dissolve straight into loaded workspace!
    if (bootSpokeRef.current) {
      const doneTimer = window.setTimeout(() => {
        soundFx.confirm();
        setIsBooting(false);
      }, 420);
      return () => window.clearTimeout(doneTimer);
    }

    // Muted mode -> smooth visual finish
    if (speakerMuted || urlMuted) {
      const mutedTimer = window.setTimeout(() => {
        setIsBooting(false);
      }, 650);
      return () => window.clearTimeout(mutedTimer);
    }

    // Browser autoplay blocked AudioContext -> hold cleanly while voice is ready so one tap plays it out loud
    if (bootAudioNeedsGesture) {
      if (bootVoiceReady) return;
      const noTtsTimer = window.setTimeout(() => {
        setIsBooting(false);
      }, 3600);
      return () => window.clearTimeout(noTtsTimer);
    }

    // Voice requested and about to begin playing -> generous wait
    if (bootGreetingSent || bootVoiceReady) {
      const waitAudioTimer = window.setTimeout(() => {
        setIsBooting(false);
      }, 4200);
      return () => window.clearTimeout(waitAudioTimer);
    }

    // Still synthesizing TTS on a slow network -> wait cleanly before falling back
    const fallbackTimer = window.setTimeout(() => {
      setIsBooting(false);
    }, 3200);
    return () => window.clearTimeout(fallbackTimer);
  }, [
    isBooting,
    bootTasksReady,
    isJarvisSpeaking,
    bootGreetingSent,
    bootVoiceReady,
    bootAudioNeedsGesture,
    speakerMuted,
    urlMuted,
  ]);

  const handleUnlockBootAudio = useCallback(() => {
    if (urlMuted) return;
    if (speakerMuted) setSpeakerMuted(false);
    setBootAudioNeedsGesture(false);

    // 1. If the t=0ms early boot audio element is loaded & paused by browser policy, unlock it synchronously (<1ms!)
    const early = (window as unknown as {
      __jarvisEarlyBoot?: { state: string; unlock: () => boolean };
    }).__jarvisEarlyBoot;
    if (bootRunId === 0 && early && early.state === 'blocked') {
      if (early.unlock()) return;
    }

    const client = ensureLiveClient();
    client.audioPlayer.setMuted(false);

    const cachedPayload = bootAudioPayloadRef.current;
    if (cachedPayload && !bootGreetingSentRef.current) {
      void playBootSpeechPayload(client, cachedPayload);
      return;
    }

    void (async () => {
      await client.audioPlayer.unlock(80);
      for (let i = 0; i < 16; i++) {
        await new Promise((r) => window.setTimeout(r, 100));
        if (bootGreetingSentRef.current) return;
        const readyPayload = bootAudioPayloadRef.current;
        if (readyPayload) {
          const played = await playBootSpeechPayload(client, readyPayload);
          if (played) return;
        }
      }

      if (!bootGreetingSentRef.current) {
        await triggerLiveBootGreeting(client, hudPersonaRef.current);
      }
    })();
  }, [bootRunId, ensureLiveClient, playBootSpeechPayload, speakerMuted, triggerLiveBootGreeting, urlMuted]);

  const handleReplayBootSequence = useCallback(() => {
    (window as unknown as { __jarvisEarlyBoot?: { stop: () => void } }).__jarvisEarlyBoot?.stop();
    liveClientRef.current?.audioPlayer.stopAndFlush();
    setIsBooting(true);
    setBootRunId((n) => n + 1);
  }, []);

  const handleRingClick = () => {
    if (isJarvisSpeaking) {
      liveClientRef.current?.interruptForUserAction();
      return;
    }
    void handleToggleLiveSession();
  };

  const handleInspectVisionFrame = async () => {
    const frame = visionRef.current?.captureFrameBase64();
    if (!frame) return;
    try {
      const resp = await fetch('/api/vision/precheck', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: frame,
          mimeType: 'image/jpeg',
          persona: hudPersonaRef.current,
        }),
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        throw new Error(err.error || resp.statusText);
      }
      const data = (await resp.json()) as VisionPrecheckResult;
      setLastVisionPrecheck(data);
      appendMessage({
        role: 'jarvis',
        text: `${data.spoken_line} [${data.kind}: ${data.title}]`,
        source: 'text',
      });
      enqueueSpokenUpdate(data.spoken_line);
    } catch (err) {
      appendMessage({ role: 'system', text: `Vision pre-check error: ${String(err)}`, source: 'text' });
    }
  };

  const handleAddChatAttachments = async (files: FileList | File[]) => {
    const fileList = Array.from(files);
    if (fileList.length === 0) return;

    // Optional Berto Synthesized Web Audio Chime on drop
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        const actx = new AudioCtx();
        const now = actx.currentTime;
        const osc = actx.createOscillator();
        const gain = actx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(523.25, now);
        osc.frequency.exponentialRampToValueAtTime(1046.5, now + 0.16);
        gain.gain.setValueAtTime(0.15, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
        osc.connect(gain);
        gain.connect(actx.destination);
        osc.start(now);
        osc.stop(now + 0.18);
      }
    } catch {}

    for (const file of fileList) {
      const isImg = file.type.startsWith('image/');
      const isVid = file.type.startsWith('video/');
      let content = '';
      let previewUrl: string | undefined = undefined;

      try {
        if (isImg) {
          content = await new Promise((resolve) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(reader.result as string);
            reader.readAsDataURL(file);
          });
          previewUrl = content;
        } else if (isVid) {
          previewUrl = URL.createObjectURL(file);
          content = `[Video File Attached: ${file.name} (${(file.size / (1024 * 1024)).toFixed(2)} MB)]`;
        } else {
          content = await file.text().catch(() => `[Binary File Attached: ${file.name}]`);
        }

        const newAtt: PromptAttachment = {
          id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          size: file.size,
          type: file.type || 'application/octet-stream',
          content,
          isImage: isImg,
          previewUrl,
        };

        setChatAttachments((prev) => [...prev, newAtt]);

        // Also persist dropped/pasted files into the Files tab (Neural Vault)
        void processUploadedFile(file)
          .then((vaultItem) => putVaultItem(vaultItem))
          .then(() => refreshVault())
          .catch(() => {});
      } catch (err) {
        console.error('Failed to attach file:', err);
      }
    }
  };

  const handleAttachVaultItemsToChat = (itemsToAttach: VaultItem[]) => {
    const newAtts: PromptAttachment[] = itemsToAttach.map((item) => ({
      id: `vault-att-${item.id}`,
      name: item.title,
      size: item.size,
      type: item.mimeType || 'text/plain',
      content: item.content,
      isImage: item.mimeType?.startsWith('image/'),
      previewUrl: item.previewDataUrl,
    }));

    setChatAttachments((prev) => {
      const existingIds = new Set(prev.map((a) => a.id));
      const fresh = newAtts.filter((a) => !existingIds.has(a.id));
      return [...prev, ...fresh];
    });

    setActiveView('home');
  };

  const handleSubmitTypedMessage = async (text: string, attachments?: PromptAttachment[]) => {
    const trimmedPrompt = text.trim();
    if (trimmedPrompt) {
      lastSpatialPromptRef.current = trimmedPrompt;
      if (/\b(open|launch|start|enter|show)\b.*\bbarehands\b/i.test(trimmedPrompt)) {
        setActiveView('home');
        setBarehandsOpen(true);
      } else if (/\b(close|exit|leave|stop)\b.*\bbarehands\b/i.test(trimmedPrompt)) {
        setBarehandsOpen(false);
      }
    }
    // Typed submission immediately flushes PCM playback & clears pendingSpokenQueue
    liveClientRef.current?.interruptForUserAction();

    const currentAtts = attachments ?? chatAttachments;
    let fullText = text;

    const attachedFilesMeta = currentAtts.map((a) => ({
      id: a.id,
      name: a.name,
      size: a.size,
      type: a.type,
      isImage: a.isImage,
      previewUrl: a.previewUrl,
    }));

    // Berto Document Ingestion context injection:
    if (currentAtts.length > 0) {
      const docHeader = currentAtts
        .map((a) => `[Attached Document: ${a.name} (${(a.size / 1024).toFixed(1)} KB)]\n${a.content.slice(0, 300000)}`)
        .join('\n\n');
      fullText = text ? `${docHeader}\n\nUser Question:\n${text}` : docHeader;
      setChatAttachments([]);
    }

    appendMessage({
      role: 'user',
      text: fullText,
      source: 'text',
      attachedFiles: attachedFilesMeta.length > 0 ? attachedFilesMeta : undefined,
    });

    const instantPersona = matchPersonaSwitchCommand(text);
    if (instantPersona && instantPersona !== hudPersonaRef.current) {
      void switchAiPersona(instantPersona);
      appendMessage({
        role: 'jarvis',
        persona: instantPersona,
        text: getPersonalizedHandoff(instantPersona, userProfileEngine.getProfile().preferredName),
        source: 'text',
      });
      return;
    }

    const instant = matchInstantStageCommand(text, workshopRef.current.parts.length > 0);
    if (instant) {
      const receipt = handleStageCommand(instant.command, instant.value);
      appendMessage({
        role: 'jarvis',
        text: receipt.summary,
        source: 'workshop',
        toolReceipts: [{ ok: receipt.ok, tool: 'stage_command', summary: receipt.summary }],
      });
      return;
    }

    const cleanLower = text.trim().toLowerCase();
    if (
      cleanLower === 'resume' ||
      cleanLower === 'resume playback' ||
      cleanLower === 'resume music' ||
      cleanLower === 'unpause' ||
      cleanLower === 'continue music'
    ) {
      const res = mediaControl.resume();
      appendMessage({
        role: 'jarvis',
        text: res.summary,
        source: 'agent',
        toolReceipts: [{ ok: res.ok, tool: 'media_control', summary: res.summary }],
      });
      return;
    }

    if (
      cleanLower === 'pause' ||
      cleanLower === 'pause playback' ||
      cleanLower === 'pause music' ||
      cleanLower === 'stop music'
    ) {
      const res = mediaControl.pause();
      appendMessage({
        role: 'jarvis',
        text: res.summary,
        source: 'agent',
        toolReceipts: [{ ok: res.ok, tool: 'media_control', summary: res.summary }],
      });
      return;
    }

    if (
      cleanLower === 'skip' ||
      cleanLower === 'skip song' ||
      cleanLower === 'skip track' ||
      cleanLower === 'next song' ||
      cleanLower === 'next track'
    ) {
      const res = await mediaControl.nextTrack();
      appendMessage({
        role: 'jarvis',
        text: res.summary,
        source: 'agent',
        toolReceipts: [{ ok: res.ok, tool: 'media_control', summary: res.summary }],
      });
      return;
    }

    if (
      cleanLower === 'previous song' ||
      cleanLower === 'prev song' ||
      cleanLower === 'back track' ||
      cleanLower === 'previous track'
    ) {
      const res = await mediaControl.prevTrack();
      appendMessage({
        role: 'jarvis',
        text: res.summary,
        source: 'agent',
        toolReceipts: [{ ok: res.ok, tool: 'media_control', summary: res.summary }],
      });
      return;
    }

    if (
      cleanLower.includes('where can i see my playlist') ||
      cleanLower.includes('where are my playlist') ||
      cleanLower.includes('where is my playlist') ||
      cleanLower.includes('where are the songs') ||
      cleanLower === 'show my playlist' ||
      cleanLower === 'show playlist' ||
      cleanLower === 'open playlist vault' ||
      cleanLower === 'open playlists' ||
      cleanLower === 'playlist vault' ||
      cleanLower === 'my playlists' ||
      cleanLower === 'list playlists' ||
      cleanLower === 'show playlists'
    ) {
      setIsPlaylistVaultOpen(true);
      const pls = mediaControl.getPlaylists();
      const summary = [
        `### J.A.R.V.I.S. Audio Matrix // Playlist Vault`,
        `I have opened the **Playlist Vault Modal** for you right on your screen, sir! You can also click the **Vault** button in the top Audio Matrix HUD anytime.`,
        ``,
        `**Where your playlists and songs live:**`,
        `1. **Active Vault Display**: The full-screen Playlist Vault lets you view all playlists, inspect every individual song with its album artwork, duration, and play or remove tracks.`,
        `2. **Persistent Storage**: All playlists and tracks are stored in \`localStorage\` (\`jarvis_playlists\`). They remain preserved across page reloads and refreshes. You can also click **Backup JSON** in the Vault to export a copy.`,
        `3. **200 Songs at Once**: Yes! I can bulk-synthesize and add up to 200 songs at once to any playlist. Click **Add 200 Songs** in the Vault, or tell me "Add 200 rock songs to Stark Workshop Acoustics".`,
        ``,
        `**Your Current Saved Playlists (${pls.length}):**`,
        ...pls.map((p, i) => `• **${p.name}** — ${p.tracks.length} songs (~${Math.round(p.tracks.reduce((a, t) => a + (t.durationMs || 0), 0) / 60000)} mins)`),
      ].join('\n');

      appendMessage({
        role: 'jarvis',
        text: summary,
        source: 'agent',
        toolReceipts: [{ ok: true, tool: 'media_control', summary: `Opened Playlist Vault with ${pls.length} playlists.` }],
      });
      return;
    }

    // Can Jarvis add 200 songs at once?
    if (
      cleanLower.includes('can jarvis add 200') ||
      cleanLower.includes('can you add 200') ||
      cleanLower.includes('add 200 songs at once')
    ) {
      setIsPlaylistVaultOpen(true);
      const curPl = mediaControl.getPlaylists()[0]?.name || 'Stark Workshop Acoustics';
      const summary = [
        `### Yes, Sir! I Can Add Up to 200 Songs at Once`,
        `I have connected the J.A.R.V.I.S. Audio Synthesizer directly to global music repositories (Apple Music / Spotify metadata API).`,
        ``,
        `**How to execute:**`,
        `• **Instant Voice/Chat Command**: Say *"Add 200 rock songs to ${curPl}"* or *"Add 200 synthwave songs"*.`,
        `• **Playlist Vault Button**: Click the **Add 200 Songs** button in the Playlist Vault modal (now open on your screen), specify your desired genre, and hit **Synthesize & Add**.`,
        ``,
        `All 200 tracks will be imported with high-res album covers, artists, track times, and saved directly to your playlist vault!`,
      ].join('\n');

      appendMessage({
        role: 'jarvis',
        text: summary,
        source: 'agent',
        toolReceipts: [{ ok: true, tool: 'media_control', summary: 'Confirmed 200 songs batch addition capability.' }],
      });
      return;
    }

    // Direct Batch Add 200 Songs Command (e.g. "add 200 rock songs" or "add 200 songs")
    if (cleanLower.startsWith('add 200 ') || cleanLower.includes('add 200 songs')) {
      setIsPlaylistVaultOpen(true);
      const pls = mediaControl.getPlaylists();
      const targetPl = pls[0]?.id || 'Stark Workshop Acoustics';
      let genre = 'Rock';
      const match = cleanLower.match(/add 200 ([\w\s]+) songs/);
      if (match && match[1]) {
        genre = match[1].replace(/to playlist.*/i, '').trim();
      }

      appendMessage({
        role: 'jarvis',
        text: `Synthesizing 200 ${genre} songs from global audio telemetry...`,
        source: 'agent',
      });

      const res = await mediaControl.batchAddTracks(targetPl, genre, 200);
      appendMessage({
        role: 'jarvis',
        text: res.summary,
        source: 'agent',
        toolReceipts: [{ ok: res.ok, tool: 'media_control', summary: res.summary }],
      });
      return;
    }

    // Direct Song List / Bulk Track Import from pasted message (e.g. 5, 20, 50, 100, 200 songs)
    const rawLines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0);
    const isSongListPrompt =
      cleanLower.startsWith('add these songs') ||
      cleanLower.startsWith('add these tracks') ||
      cleanLower.startsWith('add all these songs') ||
      cleanLower.startsWith('import songs') ||
      cleanLower.startsWith('import these songs') ||
      cleanLower.startsWith('add the following songs') ||
      cleanLower.startsWith('add songs:') ||
      (rawLines.length >= 2 && (cleanLower.includes('add') || cleanLower.includes('playlist')));

    if (isSongListPrompt) {
      setIsPlaylistVaultOpen(true);
      const pls = mediaControl.getPlaylists();
      let targetPl = pls[0]?.id || 'Stark Workshop Acoustics';

      // Check if target playlist was mentioned in the prompt (e.g. "Add these songs to Rock Vault:")
      const firstLine = rawLines[0].toLowerCase();
      for (const p of pls) {
        if (firstLine.includes(p.name.toLowerCase())) {
          targetPl = p.id;
          break;
        }
      }

      // Filter out introductory prompt lines like "Add these songs:"
      const songLines = rawLines.filter(
        (l) =>
          !l.toLowerCase().startsWith('add these') &&
          !l.toLowerCase().startsWith('add the following') &&
          !l.toLowerCase().startsWith('here are the songs') &&
          !l.toLowerCase().startsWith('import these') &&
          !l.toLowerCase().startsWith('add all') &&
          !l.toLowerCase().includes('playlist:')
      );

      const itemsToImport = songLines.length > 0 ? songLines : rawLines;

      appendMessage({
        role: 'jarvis',
        text: `Parsing and resolving ${itemsToImport.length} songs for your playlist vault...`,
        source: 'agent',
      });

      const res = await mediaControl.importSongList(targetPl, itemsToImport);
      appendMessage({
        role: 'jarvis',
        text: res.summary,
        source: 'agent',
        toolReceipts: [{ ok: res.ok, tool: 'media_control', summary: res.summary }],
      });
      return;
    }

    if (cleanLower.startsWith('create playlist ') || cleanLower.startsWith('make a playlist called ') || cleanLower.startsWith('make playlist ')) {
      const plName = cleanLower
        .replace(/^create playlist /i, '')
        .replace(/^make a playlist called /i, '')
        .replace(/^make playlist /i, '')
        .replace(/["']/g, '')
        .trim();
      if (plName) {
        const cur = mediaControl.getState().currentTrack;
        const res = mediaControl.createPlaylist(plName, undefined, cur ? [cur] : undefined);
        appendMessage({
          role: 'jarvis',
          text: res.summary,
          source: 'agent',
          toolReceipts: [{ ok: res.ok, tool: 'media_control', summary: res.summary }],
        });
        return;
      }
    }

    if (cleanLower.startsWith('clear playlist ')) {
      const plName = cleanLower.replace(/^clear playlist /i, '').replace(/["']/g, '').trim();
      if (plName) {
        const res = mediaControl.clearPlaylist(plName);
        appendMessage({
          role: 'jarvis',
          text: res.summary,
          source: 'agent',
          toolReceipts: [{ ok: res.ok, tool: 'media_control', summary: res.summary }],
        });
        return;
      }
    }

    if (cleanLower.startsWith('delete playlist ')) {
      const plName = cleanLower.replace(/^delete playlist /i, '').replace(/["']/g, '').trim();
      if (plName) {
        const res = mediaControl.deletePlaylist(plName);
        appendMessage({
          role: 'jarvis',
          text: res.summary,
          source: 'agent',
          toolReceipts: [{ ok: res.ok, tool: 'media_control', summary: res.summary }],
        });
        return;
      }
    }

    if (cleanLower.startsWith('play playlist ')) {
      const plName = cleanLower.replace(/^play playlist /i, '').replace(/["']/g, '').trim();
      if (plName) {
        const res = await mediaControl.playPlaylist(plName);
        appendMessage({
          role: 'jarvis',
          text: res.summary,
          source: 'agent',
          toolReceipts: [{ ok: res.ok, tool: 'media_control', summary: res.summary }],
        });
        return;
      }
    }

    const ytDirectMatch =
      text.match(/(?:https?:\/\/)?(?:www\.)?(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/)([a-zA-Z0-9_-]{11})/i) ||
      text.match(/^(?:play|watch|open|show)\s+(?:a\s+|an\s+|the\s+)?youtube\s+(?:video\s+)?(?:about|for|of|on)?\s*(.+)$/i) ||
      text.match(/^watch\s+(.+?)\s+on\s+youtube$/i);
    if (ytDirectMatch) {
      const ytQuery = ytDirectMatch[0].includes('youtu') ? text.trim() : (ytDirectMatch[1] || '').trim();
      if (ytQuery) {
        const res = await mediaControl.playYouTubeVideo(ytQuery);
        appendMessage({
          role: 'jarvis',
          text: res.summary,
          source: 'agent',
          toolReceipts: [{ ok: res.ok, tool: 'media_control', summary: res.summary }],
        });
        return;
      }
    }

    // Interrupt any active Live voice playback, but ALWAYS execute typed messages through the
    // full 12-round autonomous Hydrogen tool loop (supports Computer-Use, multi-step Chrome control, & step timeline)
    if (liveClientRef.current && liveClientRef.current.getState() === 'connected') {
      liveClientRef.current.interruptForUserAction();
    }

    setIsChatBusy(true);
    setActivityStatus('Analyzing request…');
    try {
      const activePersona = hudPersonaRef.current;
      // Strict persona isolation: only include user messages and assistant turns from the ACTIVE persona
      // so switching assistants NEVER feeds another assistant's speech patterns as model turns.
      const historyForChat = messagesRef.current
        .filter((m) => m.role === 'user' || (m.role === 'jarvis' && m.persona === activePersona))
        .slice(-10)
        .map((m) => {
          let textContent = m.text || '';
          if (m.uiWidget) {
            textContent += `\n[Active Smart UI Widget: type="${m.uiWidget.type}", title="${m.uiWidget.title}", data=${JSON.stringify(m.uiWidget.data)}]`;
          }
          return {
            role: m.role === 'user' ? ('user' as const) : ('model' as const),
            text: textContent.trim(),
          };
        });
      let userMessageText = text;
      if (canvasWidgets.length > 0) {
        userMessageText += `\n[Context: User is viewing ${canvasWidgets.length} active canvas drawing(s): ${canvasWidgets
          .map((w) => `{type="${w.type}", title="${w.title}", data=${JSON.stringify(w.data)}}`)
          .join('; ')}]`;
      }
      historyForChat.push({ role: 'user', text: userMessageText });

      const vaultSummary = buildVaultSummaryForModel(vaultItemsRef.current, text);
      // Auto Memory Recall: inject Second Brain (AGENTS.md + _context), user persona, & top matching vault notes
      const agentsNote = vaultItemsRef.current.find(
        (v) => v.path.toLowerCase().endsWith('agents.md') || v.title.toLowerCase() === 'agents.md'
      );
      const contextNotes = vaultItemsRef.current
        .filter((v) => v.path.toLowerCase().includes('_context') || Boolean(v.tags?.includes('_context')))
        .slice(0, 2);
      const personaNote = vaultItemsRef.current.find((v) => v.path.includes('user-persona'));
      const queryTokens = text.toLowerCase().split(/\W+/).filter((w) => w.length > 3);
      const recalledNotes = vaultItemsRef.current
        .filter(
          (v) =>
            v.id !== personaNote?.id &&
            v.id !== agentsNote?.id &&
            !contextNotes.some((c) => c.id === v.id) &&
            queryTokens.some((tok) => (v.title + ' ' + v.content).toLowerCase().includes(tok))
        )
        .slice(0, 2);
      const memorySnippet = [
        agentsNote ? `[SECOND BRAIN RULES - AGENTS.md]: ${agentsNote.content.slice(0, 800)}` : '',
        ...contextNotes.map((c) => `[SECOND BRAIN CONTEXT - ${c.title}]: ${c.content.slice(0, 500)}`),
        personaNote ? `[USER PROFILE]: ${personaNote.content.slice(0, 500)}` : '',
        ...recalledNotes.map((n) => `[RECALLED NOTE: ${n.title}]: ${n.content.slice(0, 350)}`),
      ]
        .filter(Boolean)
        .join('\n');
      const userContext = [buildLiveUserContext(), memorySnippet].filter(Boolean).join('\n\n');
      const imageBase64 = visionRef.current?.captureFrameBase64() ?? undefined;

      let turn1: any = null;
      let streamedMsgId: string | null = null;
      let streamedAcc = '';

      const streamResp = await fetch('/api/chat/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: historyForChat,
          vaultSummary,
          userContext,
          persona: activePersona,
          imageBase64,
          imageMimeType: imageBase64 ? 'image/jpeg' : undefined,
        }),
      });

      if (streamResp.ok && streamResp.body) {
        const reader = streamResp.body.getReader();
        const decoder = new TextDecoder();
        let sseBuf = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          sseBuf += decoder.decode(value, { stream: true });
          const blocks = sseBuf.split('\n\n');
          sseBuf = blocks.pop() || '';

          for (const block of blocks) {
            const evMatch = block.match(/^event:\s*(\S+)/m);
            const dataMatch = block.match(/^data:\s*(.+)$/m);
            if (!evMatch || !dataMatch) continue;
            const evType = evMatch[1];
            let payload: any = {};
            try {
              payload = JSON.parse(dataMatch[1]);
            } catch {
              continue;
            }
            if (evType === 'chunk' && typeof payload.text === 'string' && payload.text) {
              streamedAcc += payload.text;
              if (!streamedMsgId) {
                streamedMsgId = `jarvis_stream_${Date.now()}`;
                const initialText = streamedAcc;
                setMessages((prev) => [
                  ...prev,
                  {
                    id: streamedMsgId!,
                    role: 'jarvis',
                    persona: activePersona,
                    text: initialText,
                    source: 'text',
                    timestamp: Date.now(),
                  },
                ]);
              } else {
                const currentId = streamedMsgId;
                const currentText = streamedAcc;
                setMessages((prev) =>
                  prev.map((m) => (m.id === currentId ? { ...m, text: currentText } : m))
                );
              }
            } else if (evType === 'done') {
              turn1 = payload;
            } else if (evType === 'error') {
              throw new Error(String(payload.error || 'Chat stream failed'));
            }
          }
        }
      }

      if (!turn1) {
        const resp1 = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messages: historyForChat,
            vaultSummary,
            userContext,
            persona: activePersona,
            imageBase64,
            imageMimeType: imageBase64 ? 'image/jpeg' : undefined,
          }),
        });
        turn1 = await resp1.json();
        if (!resp1.ok || turn1.error) {
          throw new Error(turn1.error || `HTTP ${resp1.status}`);
        }
      }

      if (streamedMsgId && Array.isArray(turn1.functionCalls) && turn1.functionCalls.length > 0) {
        const removeId = streamedMsgId;
        streamedMsgId = null;
        setMessages((prev) => prev.filter((m) => m.id !== removeId));
      }

      const ackPrefix =
        activePersona === 'friday'
          ? 'On it, boss.'
          : activePersona === 'ultron'
            ? 'Done.'
            : activePersona === 'edith'
              ? 'Got it.'
              : 'Right away, sir.';

      if (Array.isArray(turn1.functionCalls) && turn1.functionCalls.length > 0) {
        const fallbackDraw = parseUiDrawFromText(text);
        const explicitNavIntent = /(?:\bopen\b|\bgo\s+to\b|\btake\s+me\s+to\b|\bswitch\s+to\b)/i.test(text);
        const initialCalls =
          fallbackDraw.length > 0 && !explicitNavIntent
            ? turn1.functionCalls.filter((fc: { name: string }) => fc.name !== 'navigate_ui')
            : turn1.functionCalls;

        if (initialCalls.length === 0 && fallbackDraw.length > 0) {
          dispatchUiDraw(fallbackDraw);
          const labels = fallbackDraw
            .map((a) => a.text || a.target)
            .filter(Boolean)
            .join(', ');
          appendMessage({
            role: 'jarvis',
            persona: activePersona,
            text: labels
              ? `${ackPrefix} Circling ${labels} along your navigation sidebar now.`
              : `${ackPrefix} Highlighting those interface controls now.`,
            source: 'text',
          });
          return;
        }

        const liveMsgId = `jarvis_live_${Date.now()}`;
        const steps: Array<{ id: string; label: string; status: 'running' | 'done' | 'error' }> = [];
        setMessages((prev) => [
          ...prev,
          {
            id: liveMsgId,
            role: 'jarvis',
            persona: activePersona,
            text: '',
            source: 'text',
            agentSteps: [],
            timestamp: Date.now(),
          },
        ]);

        const syncLiveSteps = () => {
          setMessages((prev) =>
            prev.map((m) => (m.id === liveMsgId ? { ...m, agentSteps: [...steps] } : m))
          );
        };

        const receipts: ToolReceipt[] = [];
        const allSources = new Set<string>();
        const toolHistory: Array<{
          modelContent: any;
          toolResults: Array<{ id?: string; name: string; response: Record<string, unknown> }>;
          screenshotBase64?: string;
        }> = [];
        let currentModelContent = turn1.modelContent;
        let currentCalls: Array<{ id?: string; name: string; args?: Record<string, unknown> }> = initialCalls;
        let finalTurnText = '';

        // Multi-turn autonomous tool loop (preserves full toolHistory across up to 12 rounds)
        for (let round = 0; round < 12 && currentCalls.length > 0; round++) {
          const toolResults: Array<{ id?: string; name: string; response: Record<string, unknown> }> = [];
          let roundScreenshotBase64: string | undefined;
          for (const fc of currentCalls) {
            const stepLabel = describeToolActivity(fc.name, fc.args ?? {}).replace(/…$/, '');
            const stepId = `step_${round}_${steps.length}`;
            steps.push({ id: stepId, label: stepLabel, status: 'running' });
            syncLiveSteps();
            setActivityStatus(stepLabel + '…');

            const receipt = await executeJarvisTool(fc.name, fc.args ?? {}, toolCtxRef.current);
            receipts.push(receipt);
            receipt.sourceIds?.forEach((id) => allSources.add(id));

            const receiptData = receipt.data as Record<string, any> | undefined;
            if (receiptData && typeof receiptData.screenshotBase64 === 'string' && receiptData.screenshotBase64) {
              roundScreenshotBase64 = receiptData.screenshotBase64;
            }

            const idx = steps.findIndex((s) => s.id === stepId);
            if (idx !== -1) {
              steps[idx] = { ...steps[idx], status: receipt.ok ? 'done' : 'error' };
              syncLiveSteps();
            }

            const sanitizedData =
              receiptData && receiptData.screenshotBase64
                ? { ...receiptData, screenshotBase64: '[attached_image]' }
                : receipt.data;

            toolResults.push({
              id: fc.id,
              name: fc.name,
              response: {
                ok: receipt.ok,
                summary: receipt.summary,
                data: sanitizedData,
                error: receipt.error,
              },
            });
          }

          toolHistory.push({
            modelContent: currentModelContent,
            toolResults,
            screenshotBase64: roundScreenshotBase64,
          });

          setActivityStatus('Planning next step…');
          const nextResp = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              messages: historyForChat,
              vaultSummary,
              userContext,
              persona: activePersona,
              toolHistory,
            }),
          });
          const nextTurn = await nextResp.json();
          if (Array.isArray(nextTurn.functionCalls) && nextTurn.functionCalls.length > 0 && round < 11) {
            currentModelContent = nextTurn.modelContent;
            currentCalls = nextTurn.functionCalls;
          } else {
            finalTurnText = (nextTurn.text ?? '').trim();
            currentCalls = [];
          }
        }

        const onlyUiVisualCalls = receipts.every((r) =>
          ['render_widget', 'render_card', 'draw_on_ui', 'annotate_ui', 'highlight_ui', 'point_to_ui'].includes(r.tool)
        );
        const replyText =
          finalTurnText ||
          (onlyUiVisualCalls ? ackPrefix : receipts.map((r) => r.summary).join(' '));

        const hadDrawCall = receipts.some((r) =>
          ['draw_on_ui', 'annotate_ui', 'highlight_ui', 'point_to_ui'].includes(r.tool)
        );
        if (!hadDrawCall && fallbackDraw.length > 0) {
          dispatchUiDraw(fallbackDraw);
        }

        const ytReceipt = [...receipts]
          .reverse()
          .find((r) => {
            const d = r.data as Record<string, any> | undefined;
            return Boolean(d?.videoId || d?.youtubeVideoId || d?.currentTrack?.youtubeVideoId || d?.results?.[0]?.videoId);
          });
        const ytData = ytReceipt?.data as Record<string, any> | undefined;
        const msgYoutubeVideoId: string | undefined =
          ytData?.videoId ||
          ytData?.youtubeVideoId ||
          ytData?.currentTrack?.youtubeVideoId ||
          ytData?.results?.[0]?.videoId ||
          undefined;
        const msgYoutubeTitle: string | undefined =
          ytData?.title || ytData?.currentTrack?.title || ytData?.results?.[0]?.title || undefined;

        setMessages((prev) =>
          prev.map((m) =>
            m.id === liveMsgId
              ? {
                  ...m,
                  text: replyText,
                  sourceIds: Array.from(allSources),
                  toolReceipts: receipts,
                  agentSteps: [...steps],
                  youtubeVideoId: msgYoutubeVideoId,
                  youtubeTitle: msgYoutubeTitle,
                }
              : m
          )
        );
      } else {
        const rawReply = (turn1.text ?? streamedAcc ?? '').trim() || 'Very good, sir.';
        const fallbackDraw = parseUiDrawFromText(text);
        let finalReply = rawReply;
        if (fallbackDraw.length > 0) {
          dispatchUiDraw(fallbackDraw);
          if (
            /cannot (?:physically )?(?:draw|annotate|circle|point)|can't (?:physically )?(?:draw|annotate)|unable to (?:draw|annotate)|main ring view/i.test(
              rawReply
            )
          ) {
            finalReply = 'Right away, sir. Highlighting and drawing each one across your sidebar now.';
          }
        }

        if (streamedMsgId) {
          const finalId = streamedMsgId;
          const { extractedWidgets } = extractSmartUIWidgets(finalReply);
          extractedWidgets
            .filter((w) => w.type !== 'math')
            .forEach((w) => upsertCanvasWidget(w));
          setMessages((prev) =>
            prev.map((m) => (m.id === finalId ? { ...m, text: finalReply } : m))
          );
        } else {
          appendMessage({
            role: 'jarvis',
            text: finalReply,
            source: 'text',
          });
        }
      }
    } catch (err) {
      appendMessage({
        role: 'system',
        text: `Chat error: ${String((err as { message?: string })?.message ?? err)}`,
        source: 'text',
      });
    } finally {
      setIsChatBusy(false);
      setActivityStatus(null);
    }
  };

  const handleWidgetAction = useCallback(
    (action: string, payload: any) => {
      // Local UI inspection clicks (switching chart series tabs, clicking points, toggling telemetry, selecting rows)
      // should never inject synthetic chat messages or make J.A.R.V.I.S. speak.
      if (
        action === 'switch_chart_series' ||
        action === 'select_chart_point' ||
        action === 'toggle_live_telemetry' ||
        action === 'select_row'
      ) {
        return;
      }
      let promptText = `[User interacting with widget: ${action}]`;
      if (action === 'send_calculation') {
        promptText = `I calculated my loan: loan amount $${payload.loanAmount}, ${payload.interestRate}% interest, ${payload.termMonths} months term. Monthly payment is $${payload.monthlyPayment}. Can you analyze this?`;
      } else if (action === 'submit_form') {
        promptText = `I submitted the form "${payload.title}": ${JSON.stringify(payload.values)}. Please proceed with these parameters.`;
      } else if (action === 'select_comparison_option') {
        promptText = `I selected ${payload.option?.title} from the comparison. What are the next steps?`;
      } else if (action === 'ask_math_explanation') {
        promptText = `Could you explain the derivation and physical intuition behind ${payload.title} (${payload.formula}) in detail, sir?`;
      } else if (action === 'table_row_click') {
        promptText = `Tell me more about this row: ${JSON.stringify(payload.row)}`;
      } else {
        promptText = `Action: ${action}. Data: ${JSON.stringify(payload)}`;
      }
      void handleSubmitTypedMessage(promptText);
    },
    [handleSubmitTypedMessage]
  );

  const handleUploadFiles = async (fileList: FileList) => {
    setUploadingFiles(true);
    const uploadedIds: string[] = [];
    try {
      for (const file of Array.from(fileList)) {
        const item = await processUploadedFile(file);
        await putVaultItem(item);
        uploadedIds.push(item.id);
      }
      await refreshVault();
      if (uploadedIds.length > 0) {
        setSelectedItemId(uploadedIds[0]);
        handleSourceFocus(uploadedIds);
        const line = `Indexed ${uploadedIds.length} uploaded file${uploadedIds.length === 1 ? '' : 's'} into your vault and spawned ${uploadedIds.length === 1 ? 'a new node' : 'new nodes'} in the Knowledge Galaxy, sir.`;
        appendMessage({
          role: 'jarvis',
          text: line,
          source: 'text',
          sourceIds: uploadedIds,
        });
        enqueueSpokenUpdate(line);
      }
    } catch (err) {
      appendMessage({ role: 'system', text: `File upload error: ${String(err)}`, source: 'text' });
    } finally {
      setUploadingFiles(false);
    }
  };

  const handleSaveVaultItem = async (item: VaultItem) => {
    await putVaultItem(item);
    await refreshVault();
  };

  const handleDeleteVaultItem = async (id: string) => {
    await deleteVaultItem(id);
    const remaining = await refreshVault();
    if (selectedItemId === id) {
      setSelectedItemId(remaining[0]?.id ?? null);
      setGalaxyInspectorOpen(false);
    }
  };

  const handleCreateNote = async (folder: VaultFolder, title: string, content: string) => {
    const slug = slugifyFilename(title);
    const path = `${folder}/${slug}.md`;
    const note: VaultItem = {
      id: `note:${path}`,
      path,
      title,
      folder,
      kind: 'note',
      mimeType: 'text/markdown',
      ext: '.md',
      size: new Blob([content]).size,
      content,
      summary: content.replace(/[#*_`[\]]/g, '').slice(0, 180) || title,
      links: [],
      tags: [folder],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    const saved = await putVaultItem(note);
    await refreshVault();
    setSelectedItemId(saved.id);
    handleSourceFocus([saved.id]);
  };

  const handleNavigateWikilink = (linkName: string) => {
    const target = findVaultItemByIdOrName(vaultItemsRef.current, linkName);
    if (target) {
      setSelectedItemId(target.id);
      handleSourceFocus([target.id]);
    }
  };

  const selectedItem = vaultItems.find((i) => i.id === selectedItemId) ?? null;

  const navItems: Array<{
    id: ActiveWorkspaceView;
    label: string;
    icon: typeof Home;
  }> = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'galaxy', label: 'Galaxy', icon: Network },
    { id: 'workshop', label: 'Workshop', icon: Box },
    { id: 'code', label: 'Code', icon: Code2 },
    { id: 'hardware', label: 'Hardware', icon: Cpu },
    { id: 'maps', label: 'Maps', icon: MapIcon },
    { id: 'vault', label: 'Files', icon: Folder },
    { id: 'agent', label: 'Tasks', icon: CheckSquare },
  ];

  const getOutputLevel = useCallback(() => {
    const liveLevel = liveClientRef.current?.audioPlayer.getOutputLevel() ?? 0;
    if (liveLevel > 0.01) return liveLevel;
    if (isJarvisSpeaking) {
      // Natural speech cadence & envelope when speaking through Web Speech API
      const now = performance.now() * 0.001;
      const syllable = 0.5 + 0.5 * Math.sin(now * 11 + Math.cos(now * 4.2) * 2.2);
      const breath = 0.5 + 0.5 * Math.sin(now * 2.5);
      return Math.min(1, (0.35 + 0.65 * syllable) * (0.6 + 0.4 * breath));
    }
    return 0;
  }, [isJarvisSpeaking]);
  const getInputLevel = useCallback(
    () => liveClientRef.current?.mic.getInputLevel() ?? 0,
    []
  );

  if (isPoweredOff) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#04070D] text-slate-200 px-6 select-none animate-in fade-in duration-500">
        <div className="opacity-70 saturate-75">
          <JarvisRing size="lg" liveState="disconnected" />
        </div>
        <h1 className="mt-5 font-display text-xl font-medium tracking-[0.18em] text-[#EEF4FC]">
          J.A.R.V.I.S. Offline
        </h1>
        <p className="mt-2 max-w-sm text-center text-xs leading-relaxed text-[#8BA0BA]">
          All local systems and server processes have shut down cleanly. You may safely close this tab.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-6 rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 py-2 text-xs font-medium text-slate-200 hover:border-[var(--hud-accent)]/45 hover:text-white transition-colors cursor-pointer"
        >
          Reconnect Session
        </button>
      </div>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
    <div className="flex h-screen w-screen overflow-hidden bg-[#04070D] text-[#EEF4FC]">
      {/* Cinematic Stark Boot Sequence with Live Selected-Assistant Voice */}
      <AnimatePresence>
        {isBooting && (
          <BootSequenceOverlay
            persona={hudPersona}
            bootProgress={bootProgress}
            bootStage={bootStage}
            isSpeaking={isJarvisSpeaking}
            liveTranscript={bootVoiceCaption || liveOutputTranscript}
            audioNeedsGesture={bootAudioNeedsGesture}
            speakerMuted={speakerMuted || urlMuted}
            getOutputLevel={getOutputLevel}
            onUnlockAudio={handleUnlockBootAudio}
            onSkip={() => {
              setIsBooting(false);
            }}
          />
        )}
      </AnimatePresence>

      {/* Left Navigation Sidebar (Collapsible) */}
      <aside
        className={`relative flex shrink-0 flex-col border-r border-white/[0.07] bg-[#050912] transition-[width] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          sidebarCollapsed ? 'w-[72px]' : 'w-[224px]'
        }`}
      >
        {/* Subtle persona-tinted top specular edge */}
        <div className="jarvis-specular pointer-events-none absolute inset-x-0 top-0 h-px opacity-55" aria-hidden="true" />

        {/* Brand Header + Collapse Control */}
        <div
          className={`relative flex items-center border-b border-white/[0.06] transition-all ${
            sidebarCollapsed
              ? 'flex-col gap-2.5 px-2 pt-3 pb-3.5'
              : 'justify-between gap-2 px-3.5 py-3.5'
          }`}
        >
          <div className={`flex items-center ${sidebarCollapsed ? 'flex-col' : 'gap-2.5 min-w-0 flex-1'}`}>
            <div className={sidebarCollapsed ? 'scale-90' : 'scale-90 shrink-0'}>
              <JarvisRing
                size="sm"
                isThinking={isThinking}
                persona={hudPersona}
                onClick={() => setActiveView('home')}
              />
            </div>
            {!sidebarCollapsed && (
              <motion.button
                type="button"
                whileHover={{ scale: 1.025, y: -0.5 }}
                whileTap={{ scale: 0.965 }}
                transition={HUD_SPRING_POPOVER}
                onClick={() => {
                  soundFx.play('hud_click');
                  setPersonaMenuOpen((v) => !v);
                }}
                className="group min-w-0 flex-1 rounded-lg px-1.5 py-1 -mx-1 text-left transition-colors hover:bg-white/[0.06] cursor-pointer"
                title="Switch AI Assistant"
              >
                <div className="flex items-center gap-1">
                  <span
                    style={{ color: hudTheme.accent }}
                    className="font-display text-[12px] font-semibold tracking-[0.1em] whitespace-nowrap"
                  >
                    {hudTheme.label}
                  </span>
                  <motion.span
                    animate={{ rotate: personaMenuOpen ? 180 : 0 }}
                    transition={HUD_SPRING_POPOVER}
                    className="inline-flex shrink-0 text-[#6E829C] group-hover:text-slate-200 transition-colors"
                  >
                    <ChevronDown className="h-3 w-3" />
                  </motion.span>
                </div>
                <div className="text-[10.5px] text-[#6E829C] group-hover:text-[#96AEC8] transition-colors whitespace-nowrap">
                  Switch Assistant
                </div>
              </motion.button>
            )}
          </div>

          {personaMenuOpen && !sidebarCollapsed && (
            <div
              className="fixed inset-0 z-40"
              onClick={() => setPersonaMenuOpen(false)}
            />
          )}

          <AnimatePresence>
            {personaMenuOpen && !sidebarCollapsed && (
              <motion.div
                key="persona-switcher-menu"
                {...hudPopoverMotion}
                className="jarvis-hud-plate absolute left-2.5 right-2.5 top-full mt-1.5 z-50 min-w-[200px] overflow-hidden rounded-2xl bg-[#070E1C]/96 p-1.5 shadow-[0_24px_64px_rgba(0,0,0,0.88)] origin-top"
              >
                <div className="px-2.5 py-1.5 text-[10px] font-medium uppercase tracking-[0.14em] text-[#6D839F] whitespace-nowrap">
                  AI Assistant Core
                </div>
                {HUD_THEME_ORDER.map((id, idx) => {
                  const cfg = HUD_THEMES[id];
                  const active = hudPersona === id;
                  return (
                    <motion.button
                      key={id}
                      type="button"
                      initial={{ opacity: 0, x: -8, scale: 0.96 }}
                      animate={{ opacity: 1, x: 0, scale: 1 }}
                      transition={{ ...HUD_SPRING_ITEM, delay: idx * 0.03 }}
                      whileHover={{ x: 4, scale: 1.018 }}
                      whileTap={{ scale: 0.97 }}
                      onClick={() => {
                        soundFx.play('target_lock');
                        setPersonaMenuOpen(false);
                        void switchAiPersona(id);
                      }}
                      className={`group/item relative flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-white/[0.08] text-white'
                          : 'text-[#B9CCE0] hover:bg-white/[0.06] hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <motion.span
                          animate={active ? { scale: [1, 1.22, 1] } : { scale: 1 }}
                          transition={HUD_SPRING_ITEM}
                          className="h-2 w-2 shrink-0 rounded-full transition-transform group-hover/item:scale-125"
                          style={{
                            backgroundColor: cfg.accent,
                            boxShadow: `0 0 10px ${cfg.accent}`,
                          }}
                        />
                        <span className="min-w-0">
                          <span
                            style={active ? { color: cfg.accent } : undefined}
                            className="block font-display text-[11.5px] font-semibold tracking-[0.16em] whitespace-nowrap"
                          >
                            {cfg.label}
                          </span>
                          <span className="block font-mono text-[10px] text-[#6F85A0] group-hover/item:text-[#96AFC9] transition-colors whitespace-nowrap">
                            Voice · {cfg.voiceName}
                          </span>
                        </span>
                      </span>
                      {active && (
                        <motion.span
                          initial={{ scale: 0.4, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          transition={HUD_SPRING_POPOVER}
                          className="shrink-0"
                        >
                          <Check className="h-3.5 w-3.5" style={{ color: cfg.accent }} />
                        </motion.span>
                      )}
                    </motion.button>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>

          <motion.button
            type="button"
            whileHover={{ scale: 1.08 }}
            whileTap={{ scale: 0.92 }}
            transition={HUD_SPRING_POPOVER}
            onClick={toggleSidebarCollapsed}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/[0.06] bg-white/[0.025] text-[#7D91AA] hover:border-white/[0.15] hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
            ) : (
              <PanelLeftClose className="h-3.5 w-3.5" strokeWidth={1.75} />
            )}
          </motion.button>
        </div>

        {/* Quick Jump Command Palette Trigger */}
        <div className={sidebarCollapsed ? 'px-2 pt-3 pb-1 flex justify-center' : 'px-3 pt-3 pb-1'}>
          <button
            type="button"
            data-jarvis-target="nav-quick-jump"
            onClick={() => setCommandPaletteOpen(true)}
            className={`group flex items-center rounded-xl transition-all whitespace-nowrap border border-white/[0.07] bg-white/[0.025] text-[#8FA4BE] hover:text-white hover:bg-white/[0.05] hover:border-white/[0.14] cursor-pointer ${
              sidebarCollapsed
                ? 'h-9 w-9 justify-center px-0'
                : 'w-full justify-between px-3 py-2 text-xs'
            }`}
            title="Command Palette (Cmd+K)"
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Search className="h-3.5 w-3.5 shrink-0 text-[#7387A0] group-hover:text-[var(--hud-accent)] transition-colors" />
              {!sidebarCollapsed && <span className="truncate font-medium">Quick Jump</span>}
            </span>
            {!sidebarCollapsed && (
              <kbd className="rounded-md border border-white/[0.09] bg-[#070D18] px-1.5 py-0.5 font-mono text-[10px] text-[#7890AC]">
                ⌘K
              </kbd>
            )}
          </button>
        </div>

        {/* Primary Navigation Links */}
        <nav className={`mt-2 flex flex-1 flex-col overflow-y-auto ${sidebarCollapsed ? 'px-2 items-center gap-1' : 'px-3 gap-0.5'}`}>
          {!sidebarCollapsed && (
            <div className="px-2.5 pt-2 pb-1.5 text-[10px] font-medium uppercase tracking-[0.14em] text-[#5B708A]">
              Workspace
            </div>
          )}

          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-jarvis-target={`nav-${item.label.toLowerCase()}`}
                onClick={() => {
                  if (activeView !== item.id) soundFx.play('hud_click');
                  setActiveView(item.id);
                }}
                title={sidebarCollapsed ? item.label : undefined}
                className={`group relative flex items-center rounded-xl transition-all whitespace-nowrap active:scale-[0.985] cursor-pointer ${
                  sidebarCollapsed
                    ? 'h-9 w-9 justify-center px-0'
                    : 'w-full gap-3 px-3 py-2 text-[13px]'
                } ${
                  active
                    ? 'border border-white/[0.09] bg-white/[0.065] font-medium text-[#F4F8FD] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                    : 'border border-transparent text-[#8B9FB8] hover:bg-white/[0.035] hover:text-[#E2ECF8]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="sidebarActiveIndicator"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    aria-hidden="true"
                    style={{
                      backgroundColor: hudTheme.accent,
                      boxShadow: `0 0 10px ${hudTheme.accent}`,
                    }}
                    className={`absolute top-1/2 -translate-y-1/2 rounded-full ${
                      sidebarCollapsed ? 'left-0.5 h-3.5 w-[2.5px]' : 'left-1 h-4 w-[3px]'
                    }`}
                  />
                )}
                <Icon
                  style={active ? { color: hudTheme.accent } : undefined}
                  className={`h-[17px] w-[17px] shrink-0 transition-colors ${
                    active ? '' : 'text-[#6D819B] group-hover:text-[#B9CBE0]'
                  }`}
                  strokeWidth={1.75}
                />
                {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}

          <div className={sidebarCollapsed ? 'my-2 w-7 h-px bg-white/[0.07]' : 'my-3 mx-1.5 h-px bg-white/[0.06]'} />

          {!sidebarCollapsed && (
            <div className="px-2.5 pb-1.5 text-[10px] font-medium uppercase tracking-[0.14em] text-[#5B708A]">
              Spatial & Audio
            </div>
          )}

          {/* Playlist Vault Trigger */}
          <button
            type="button"
            data-jarvis-target="nav-playlist-vault"
            onClick={() => setIsPlaylistVaultOpen(true)}
            className={`group relative flex items-center rounded-xl transition-all whitespace-nowrap border border-transparent text-[#8B9FB8] hover:text-[#EEF4FC] hover:bg-white/[0.04] cursor-pointer ${
              sidebarCollapsed
                ? 'h-9 w-9 justify-center px-0'
                : 'w-full gap-3 px-3 py-2 text-[13px]'
            }`}
            title="Open Playlist Vault & Library"
          >
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-[#6D819B] group-hover:text-[var(--hud-accent)] transition-colors">
              <line x1="3" y1="6" x2="15" y2="6" />
              <line x1="3" y1="12" x2="15" y2="12" />
              <line x1="3" y1="18" x2="11" y2="18" />
              <path d="M18 18V9l4-1" />
              <circle cx="16.5" cy="18" r="1.5" />
            </svg>
            {!sidebarCollapsed && <span className="truncate">Playlist Vault</span>}
          </button>

          {/* Arc Reactor Radial Menu Trigger */}
          <button
            type="button"
            data-jarvis-target="nav-arc-radial"
            onClick={() => setRadialMenuOpen(true)}
            className={`group relative flex items-center rounded-xl transition-all whitespace-nowrap border border-transparent text-[#8B9FB8] hover:text-[#EEF4FC] hover:bg-white/[0.04] cursor-pointer ${
              sidebarCollapsed
                ? 'h-9 w-9 justify-center px-0'
                : 'w-full justify-between px-3 py-2 text-[13px]'
            }`}
            title="Arc Reactor Radial HUD (Alt+R)"
          >
            <span className="flex items-center gap-3 min-w-0">
              <Disc3
                className="h-[17px] w-[17px] shrink-0 text-[#6D819B] group-hover:text-[var(--hud-accent)] transition-colors"
                strokeWidth={1.75}
              />
              {!sidebarCollapsed && <span className="truncate">Arc Reactor</span>}
            </span>
            {!sidebarCollapsed && (
              <kbd className="rounded-md border border-white/[0.08] bg-[#070D18] px-1.5 py-0.5 font-mono text-[10px] text-[#6D839F]">
                ⌥R
              </kbd>
            )}
          </button>

          {/* Barehands Spatial AR Trigger */}
          <button
            type="button"
            onClick={() => {
              setBarehandsOpen((v) => !v);
            }}
            title={sidebarCollapsed ? 'Barehands AR' : 'Launch Barehands Spatial Hand-Tracking & AR'}
            className={`group relative flex items-center rounded-xl transition-all whitespace-nowrap cursor-pointer ${
              sidebarCollapsed
                ? 'h-9 w-9 justify-center px-0'
                : 'w-full gap-3 px-3 py-2 text-[13px]'
            } ${
              barehandsOpen
                ? 'border border-[var(--hud-accent)]/40 bg-[var(--hud-accent)]/12 font-medium text-[var(--hud-accent)]'
                : 'border border-transparent text-[#8B9FB8] hover:text-[#EEF4FC] hover:bg-white/[0.04]'
            }`}
          >
            <Hand
              className={`h-[17px] w-[17px] shrink-0 transition-colors ${
                barehandsOpen ? 'text-[var(--hud-accent)]' : 'text-[#6D819B] group-hover:text-[var(--hud-accent)]'
              }`}
              strokeWidth={1.75}
            />
            {!sidebarCollapsed && <span className="truncate">Barehands AR</span>}
          </button>
        </nav>

        {/* Bottom Utility Controls & Settings Section */}
        <div className={sidebarCollapsed ? 'px-2 pb-3.5 pt-2 flex flex-col items-center gap-1.5 border-t border-white/[0.06]' : 'px-3 pb-4 pt-2.5 space-y-2 border-t border-white/[0.06]'}>
          {/* Utility Bar for Screen, Monitor, Camera, Audio, Drawer */}
          <div
            className={`flex items-center rounded-xl bg-white/[0.025] border border-white/[0.06] ${
              sidebarCollapsed ? 'flex-col gap-1 py-1.5 px-1' : 'justify-between px-1.5 py-1'
            }`}
          >
            <button
              type="button"
              data-jarvis-target="vision-screen"
              onClick={() => void handleToggleVision('screen').catch(() => {})}
              title={visionKind === 'screen' ? 'Stop screen share' : `Share screen with ${hudTheme.label}`}
              className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                visionKind === 'screen'
                  ? 'bg-[var(--hud-accent)]/18 text-[var(--hud-accent)]'
                  : 'text-[#7387A0] hover:bg-white/[0.06] hover:text-slate-100'
              }`}
            >
              {visionKind === 'screen' ? (
                <MonitorOff className="h-3.5 w-3.5" strokeWidth={1.75} />
              ) : (
                <Monitor className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
            </button>

            <button
              type="button"
              data-jarvis-target="message-monitor"
              onClick={() => {
                const res = handleControlMessageMonitor('toggle');
                if (!res.ok) {
                  appendMessage({ role: 'jarvis', text: res.summary, source: 'text' });
                }
              }}
              title={
                autoMonitorMessages
                  ? 'Auto-Monitor ON: watching screen for new messages & copying replies'
                  : 'Auto-Monitor Messages (requires Screen Share)'
              }
              className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                autoMonitorMessages
                  ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/35'
                  : 'text-[#7387A0] hover:bg-white/[0.06] hover:text-slate-100'
              }`}
            >
              <ClipboardCheck className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>

            <button
              type="button"
              data-jarvis-target="vision-webcam"
              onClick={() => void handleToggleVision('webcam').catch(() => {})}
              title={visionKind === 'webcam' ? 'Turn off camera' : `Turn on camera for ${hudTheme.label}`}
              className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                visionKind === 'webcam'
                  ? 'bg-[var(--hud-accent)]/18 text-[var(--hud-accent)]'
                  : 'text-[#7387A0] hover:bg-white/[0.06] hover:text-slate-100'
              }`}
            >
              {visionKind === 'webcam' ? (
                <VideoOff className="h-3.5 w-3.5" strokeWidth={1.75} />
              ) : (
                <Camera className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
            </button>

            <button
              type="button"
              data-jarvis-target="audio-mute"
              disabled={urlMuted}
              onClick={() => {
                if (urlMuted) return;
                const next = !speakerMuted;
                setSpeakerMuted(next);
                liveClientRef.current?.audioPlayer.setMuted(next);
              }}
              title={
                urlMuted
                  ? 'Audio strictly muted via URL parameter'
                  : speakerMuted
                    ? `Unmute ${hudTheme.label} voice output`
                    : `Mute ${hudTheme.label} voice output`
              }
              className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors disabled:opacity-40 cursor-pointer ${
                speakerMuted || urlMuted
                  ? 'bg-amber-500/15 text-amber-300'
                  : 'text-[#7387A0] hover:bg-white/[0.06] hover:text-slate-100'
              }`}
            >
              {speakerMuted || urlMuted ? (
                <VolumeX className="h-3.5 w-3.5" strokeWidth={1.75} />
              ) : (
                <Volume2 className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
            </button>

            <button
              type="button"
              data-jarvis-target="drawer-toggle"
              onClick={() => setDrawerOpen((v) => !v)}
              title={drawerOpen ? 'Hide conversation panel' : 'Show conversation & sight panel'}
              className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                drawerOpen
                  ? 'bg-[var(--hud-accent)]/18 text-[var(--hud-accent)]'
                  : 'text-[#7387A0] hover:bg-white/[0.06] hover:text-slate-100'
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          </div>

          <button
            type="button"
            data-jarvis-target="nav-settings"
            onClick={() => {
              if (activeView !== 'settings') soundFx.play('hud_click');
              setActiveView('settings');
            }}
            title={sidebarCollapsed ? 'Settings' : undefined}
            className={`group relative flex items-center rounded-xl transition-all whitespace-nowrap active:scale-[0.985] cursor-pointer ${
              sidebarCollapsed
                ? 'h-9 w-9 justify-center px-0'
                : 'w-full gap-3 px-3 py-2 text-[13px]'
            } ${
              activeView === 'settings'
                ? 'border border-white/[0.09] bg-white/[0.065] font-medium text-[#F4F8FD]'
                : 'border border-transparent text-[#8B9FB8] hover:bg-white/[0.035] hover:text-[#E2ECF8]'
            }`}
          >
            {activeView === 'settings' && (
              <motion.span
                layoutId="sidebarActiveIndicator"
                transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                aria-hidden="true"
                style={{
                  backgroundColor: hudTheme.accent,
                  boxShadow: `0 0 10px ${hudTheme.accent}`,
                }}
                className={`absolute top-1/2 -translate-y-1/2 rounded-full ${
                  sidebarCollapsed ? 'left-0.5 h-3.5 w-[2.5px]' : 'left-1 h-4 w-[3px]'
                }`}
              />
            )}
            <Settings
              style={activeView === 'settings' ? { color: hudTheme.accent } : undefined}
              className={`h-[17px] w-[17px] shrink-0 transition-colors ${
                activeView === 'settings' ? '' : 'text-[#6D819B] group-hover:text-[#B9CBE0]'
              }`}
              strokeWidth={1.75}
            />
            {!sidebarCollapsed && <span>Settings</span>}
          </button>
        </div>
      </aside>

      {/* Main Focal Canvas + Optional Collapsible Assistant Drawer */}
      <div
        className="relative flex min-w-0 flex-1 overflow-hidden bg-[#04070D]"
        style={{
          background: `radial-gradient(ellipse 110% 70% at 50% -12%, ${hudTheme.soft} 0%, #04070D 62%, #03050A 100%)`,
        }}
      >
        {/* Active Stage */}
        <main ref={mainWorkspaceRef} className="relative z-0 isolate flex min-w-0 flex-1 flex-col overflow-hidden">
          {/* 60fps Holographic Live Helmet Visor HUD Overlay */}
          <LiveVisorHud
            enabled={visorIntensity !== 'off'}
            intensity={visorIntensity}
            persona={hudPersona}
            activeView={activeView}
            liveState={liveState}
            isSpeaking={isJarvisSpeaking}
            isThinking={isThinking}
            activityStatus={activityStatus}
            getOutputLevel={getOutputLevel}
            getInputLevel={getInputLevel}
          />

          {/* Clean Floating Top Status Strip on Home Canvas */}
          {activeView === 'home' && (
          <div className="pointer-events-none absolute top-3.5 inset-x-0 z-[45] flex items-center justify-between px-5 sm:px-7">
            <div className="pointer-events-auto flex items-center gap-2.5 text-[11.5px] text-[#8EA4BE]">
              <span className="inline-flex items-center gap-2 font-medium text-[#DCE8F6]">
                <span className="relative flex h-2 w-2">
                  {(liveState === 'connected' || isChatBusy) && (
                    <span
                      className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-70 ${
                        liveState === 'connected' ? 'bg-emerald-400' : 'bg-amber-400'
                      }`}
                    />
                  )}
                  <span
                    className={`relative inline-flex rounded-full h-2 w-2 ${
                      liveState === 'connected'
                        ? 'bg-emerald-400'
                        : isChatBusy
                          ? 'bg-amber-400'
                          : 'bg-[var(--hud-accent)]/75'
                    }`}
                  />
                </span>
                <span>
                  {liveState === 'connected'
                    ? 'Voice Active'
                    : isChatBusy
                      ? 'Processing'
                      : 'Ready'}
                </span>
              </span>
              {(isChatBusy || isJarvisSpeaking) && (
                <span className="inline-flex items-end gap-[2px] h-3">
                  {[0.5, 1, 0.7, 0.9].map((h, i) => (
                    <span
                      key={i}
                      className="w-[2px] rounded-full bg-[var(--hud-accent)] animate-pulse"
                      style={{ height: `${Math.round(h * 10)}px`, animationDelay: `${i * 110}ms` }}
                    />
                  ))}
                </span>
              )}
              <span className={`text-white/20 ${hasConversation ? 'hidden sm:inline' : 'hidden sm:inline lg:hidden'}`}>·</span>
              <span
                className={`font-mono text-[11px] tabular-nums text-[#7F96B1] ${
                  hasConversation ? 'hidden sm:inline' : 'hidden sm:inline lg:hidden'
                }`}
              >
                {hudNow.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} ·{' '}
                {hudNow.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
              </span>
            </div>

            <div className="pointer-events-auto flex items-center gap-3">
              {extensionConnected && (
                <span
                  title="Chrome Extension Bridge connected — J.A.R.V.I.S. can control live Chrome tabs"
                  className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--hud-accent)]"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--hud-accent)]" />
                  Chrome
                </span>
              )}
              {watchers.some((w) => w.active) && (
                <span
                  title="Active background watchers"
                  className="inline-flex items-center gap-1.5 font-mono text-[11px] text-amber-300"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-400 animate-pulse" />
                  {watchers.filter((w) => w.active).length} watch
                </span>
              )}
              {autoMonitorMessages && (
                <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  Monitoring
                </span>
              )}
              {codeProjects.some((p) => p.isGenerating) && (
                <button
                  type="button"
                  onClick={() => setActiveView('code')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--hud-accent)]/30 bg-[var(--hud-accent)]/10 px-2.5 py-1 font-mono text-[11px] text-[var(--hud-accent)] hover:bg-[var(--hud-accent)]/18 transition-colors cursor-pointer"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--hud-accent)] animate-ping" />
                  Coding…
                </button>
              )}

              <div
                className={`items-center gap-2 font-mono text-[11px] tabular-nums text-[#778FA9] ${
                  hasConversation ? 'hidden md:flex' : 'hidden md:flex lg:hidden'
                }`}
              >
                <span>{vaultItems.length} notes</span>
                <span className="text-white/20">·</span>
                <span>
                  {tasks.filter((t) => !t.completed).length === 1
                    ? '1 open task'
                    : `${tasks.filter((t) => !t.completed).length} open tasks`}
                </span>
              </div>

              {threads.length > 0 && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setThreadsOpen((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#080F1B]/80 backdrop-blur-md px-2.5 py-1.5 text-[11.5px] font-medium text-[#A9BED6] hover:border-white/[0.18] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                    title="Switch saved conversation threads"
                  >
                    <span>History</span>
                    <span className="font-mono text-[10.5px] text-[#6E849F] tabular-nums">
                      {threads.length}
                    </span>
                  </button>
                  {threadsOpen && (
                    <div className="jarvis-glass absolute right-0 mt-2 w-76 max-h-80 overflow-y-auto rounded-2xl p-2 z-50">
                      <div className="px-2.5 py-1.5 text-[10px] font-medium uppercase tracking-[0.14em] text-[#6E849F]">
                        Saved Conversations
                      </div>
                      {threads.map((t) => (
                        <div
                          key={t.id}
                          className={`flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-xs cursor-pointer transition-colors ${
                            t.id === activeThreadId
                              ? 'bg-[var(--hud-accent)]/14 text-white border border-[var(--hud-accent)]/25'
                              : 'text-slate-300 hover:bg-white/[0.05] border border-transparent'
                          }`}
                        >
                          <div
                            onClick={() => {
                              setActiveThreadId(t.id);
                              setMessages(t.messages);
                              setCanvasWidgets([]);
                              setThreadsOpen(false);
                              try {
                                localStorage.setItem('jarvis_active_thread_id', t.id);
                              } catch {}
                            }}
                            className="min-w-0 flex-1"
                          >
                            <div className="truncate font-medium">{t.title}</div>
                            <div className="mt-0.5 font-mono text-[10px] text-[#6E849F] tabular-nums">
                              {t.messages.length} msgs · {new Date(t.updatedAt).toLocaleDateString()}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setThreads((prev) => {
                                const next = prev.filter((x) => x.id !== t.id);
                                try {
                                  localStorage.setItem('jarvis_threads_v1', JSON.stringify(next));
                                } catch {}
                                return next;
                              });
                            }}
                            className="rounded-md p-1 text-slate-500 hover:bg-rose-500/15 hover:text-rose-300 transition-colors cursor-pointer"
                            title="Delete thread"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {activeView === 'home' && hasConversation && (
                <button
                  type="button"
                  onClick={() => {
                    const nextId = `thread_${Date.now()}`;
                    setActiveThreadId(nextId);
                    setMessages([]);
                    setCanvasWidgets([]);
                    setThreadsOpen(false);
                    try {
                      localStorage.setItem('jarvis_active_thread_id', nextId);
                    } catch {}
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/[0.09] bg-[#080F1B]/85 backdrop-blur-md px-2.5 py-1.5 text-[11.5px] font-medium text-[#C5D6E9] hover:border-[var(--hud-accent)]/40 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                >
                  New Chat
                </button>
              )}
            </div>
          </div>
          )}

          <div className="relative min-h-0 flex-1 overflow-hidden">
          {activeView === 'home' && (
            <HomeStage
              persona={hudPersona}
              onOpenRadialMenu={() => setRadialMenuOpen(true)}
              onLockHud={() => {
                if (liveState === 'connected' && !micMuted) {
                  liveClientRef.current?.mic.setMuted(true);
                  setMicMuted(true);
                }
                setHudLocked(true);
              }}
              onToggleAmbient={() => setAmbientHudOpen(true)}
              onTogglePersona={() =>
                void switchAiPersona(getNextHudPersona(hudPersona))
              }
              onOpenPlaylistVault={() => setIsPlaylistVaultOpen(true)}
              onOpenWidgetCreator={() => setWidgetCreatorOpen(true)}
              visorEnabled={visorIntensity !== 'off'}
              visorIntensity={visorIntensity}
              onToggleVisor={cycleVisorIntensity}
              onCycleVisorIntensity={cycleVisorIntensity}
              onOpenProtocols={() => {
                soundFx.play('repulsor');
                setProtocolsOpen(true);
              }}
              onRunDiagnosticScan={() => {
                soundFx.play('target_lock');
                setDiagnosticSweepOpen(true);
              }}
              vaultItems={vaultItems}
              tasks={tasks}
              messages={messages}
              agentRuns={agentRuns}
              liveState={liveState}
              isJarvisSpeaking={isJarvisSpeaking}
              micMuted={micMuted}
              isChatBusy={isChatBusy}
              isThinking={isThinking}
              activityStatus={activityStatus}
              liveInputTranscript={liveInputTranscript}
              liveOutputTranscript={liveOutputTranscript}
              getOutputLevel={getOutputLevel}
              getInputLevel={getInputLevel}
              onRingClick={handleRingClick}
              onToggleVoiceOrMic={() => void handleToggleVoiceOrMic()}
              onInterrupt={() => liveClientRef.current?.interruptForUserAction()}
              onSubmitTypedMessage={(txt, atts) => void handleSubmitTypedMessage(txt, atts)}
              onNavigate={setActiveView}
              onOpenSourceItem={(item) => {
                setSelectedItemId(item.id);
                handleSourceFocus([item.id]);
                setActiveView('galaxy');
              }}
              onWidgetAction={handleWidgetAction}
              canvasWidgets={canvasWidgets}
              onDismissCanvasWidget={(id) =>
                setCanvasWidgets((prev) => prev.filter((w) => w.id !== id))
              }
              onClearCanvasWidgets={() => setCanvasWidgets([])}
              onPinWidgetToCanvas={upsertCanvasWidget}
              chatAttachments={chatAttachments}
              onRemoveChatAttachment={(id) => setChatAttachments((prev) => prev.filter((a) => a.id !== id))}
              onAddChatAttachments={handleAddChatAttachments}
              onClearChat={() => {
                setMessages([]);
                setCanvasWidgets([]);
              }}
              barehandsOpen={barehandsOpen}
              onSetBarehandsOpen={setBarehandsOpen}
              onSaveMessageToVault={async (text) => {
                const firstLine = text.split('\n')[0].replace(/[#*`]/g, '').trim().slice(0, 60) || 'Saved Response';
                const slug = slugifyFilename(firstLine) || `note-${Date.now()}`;
                const now = Date.now();
                await putVaultItem({
                  id: `saved-${now}`,
                  path: `study/${slug}.md`,
                  folder: 'study',
                  kind: 'note',
                  mimeType: 'text/markdown',
                  ext: '.md',
                  size: text.length,
                  title: firstLine,
                  content: text,
                  summary: text.slice(0, 180),
                  links: [],
                  tags: ['saved', 'jarvis'],
                  createdAt: now,
                  updatedAt: now,
                });
                await refreshVault();
              }}
            />
          )}

          {/* Keep 3D Knowledge Galaxy mounted so force-graph physics remain warm */}
          <div className={activeView === 'galaxy' ? 'relative h-full w-full' : 'hidden'}>
            <KnowledgeGalaxy
              items={vaultItems}
              focusedSourceIds={focusedSourceIds}
              focusNonce={focusNonce}
              selectedItemId={selectedItemId}
              onSelectNode={(item) => {
                setSelectedItemId(item.id);
                setGalaxyInspectorOpen(true);
              }}
            />

            {/* Floating Command Bar on Galaxy so voice/text queries fly the 3D camera live */}
            <div className="pointer-events-none absolute right-6 bottom-6 left-6 z-20 flex justify-center">
              <div className="pointer-events-auto w-full max-w-[680px]">
                <CommandBar
                  liveState={liveState}
                  isJarvisSpeaking={isJarvisSpeaking}
                  micMuted={micMuted}
                  isChatBusy={isChatBusy}
                  isThinking={isThinking}
                  onToggleVoiceOrMic={() => void handleToggleVoiceOrMic()}
                  onInterrupt={() => liveClientRef.current?.interruptForUserAction()}
                  onSubmit={(txt) => void handleSubmitTypedMessage(txt)}
                  placeholder="Ask about your notes or say 'remember that...' to spawn a live node..."
                />
              </div>
            </div>

            {galaxyInspectorOpen && selectedItem && (
              <div className="jarvis-glass absolute top-14 right-5 z-20 flex max-h-[calc(100%-8rem)] w-96 flex-col overflow-hidden rounded-2xl">
                <div className="flex items-start justify-between gap-2 border-b border-white/[0.07] px-4 py-3.5">
                  <div className="min-w-0">
                    <h3 className="truncate font-display text-sm font-semibold text-[#F0F6FD]">
                      {selectedItem.title}
                    </h3>
                    <div className="mt-0.5 font-mono text-[11px] text-[#7D92AC]">
                      {selectedItem.path}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setActiveView('vault')}
                      className="rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[11px] font-medium text-[var(--hud-accent)] hover:bg-[var(--hud-accent)]/12 transition-colors cursor-pointer"
                    >
                      Open in Files
                    </button>
                    <button
                      type="button"
                      onClick={() => setGalaxyInspectorOpen(false)}
                      aria-label="Close inspector"
                      className="rounded-lg p-1 text-slate-400 hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <div className="overflow-y-auto p-4">
                  {selectedItem.previewDataUrl && (
                    <img
                      src={selectedItem.previewDataUrl}
                      alt={selectedItem.title}
                      className="mb-3 max-h-40 rounded-xl border border-white/[0.08] object-contain"
                    />
                  )}
                  <pre className="whitespace-pre-wrap break-words font-mono text-[11.5px] leading-relaxed text-[#CBD9EA]">
                    {selectedItem.content.slice(0, 3500)}
                  </pre>
                </div>
              </div>
            )}
          </div>

          {/* Keep Sandboxed 3D Workshop mounted so active Three.js scene survives tab switches */}
          <div className={activeView === 'workshop' ? 'h-full w-full' : 'hidden'}>
            <Suspense fallback={<div className="flex h-full w-full items-center justify-center text-xs font-mono text-slate-400">Loading 3D Workshop…</div>}>
              <WorkshopStage
                ref={workshopStageRef}
                workshop={workshop}
                hasVisionFrame={visionKind !== 'none'}
                micMuted={micMuted || liveState !== 'connected'}
                speakerMuted={speakerMuted || urlMuted}
                onToggleMicMute={async () => {
                  if (liveState !== 'connected' && liveState !== 'connecting') {
                    setMicMuted(false);
                    await handleToggleLiveSession();
                    return;
                  }
                  const next = !micMuted;
                  setMicMuted(next);
                  liveClientRef.current?.setMicMuted(next);
                }}
                onToggleSpeakerMute={() => {
                  if (urlMuted) return;
                  const next = !speakerMuted;
                  setSpeakerMuted(next);
                  liveClientRef.current?.audioPlayer.setMuted(next);
                }}
                onPartLoaded={handleWorkshopPartLoaded}
                onPartError={handleWorkshopPartError}
                onStlExported={handleStlExported}
                onStartBuild={(p, useVis) => void start3DBuild(p, useVis)}
                onEditBuild={(inst) => void edit3DBuild(inst)}
                onStageCommand={(cmd, val) => {
                  handleStageCommand(cmd, val);
                }}
              />
            </Suspense>
          </div>

          <div className={activeView === 'code' ? 'h-full w-full' : 'hidden'}>
            <CodeStage
              projects={codeProjects}
              activeProjectId={activeCodeProjectId}
              vaultItems={vaultItems}
              liveState={liveState}
              isJarvisSpeaking={isJarvisSpeaking}
              isThinking={isThinking}
              micMuted={micMuted}
              getOutputLevel={getOutputLevel}
              getInputLevel={getInputLevel}
              onToggleVoiceOrMic={() => void handleToggleVoiceOrMic()}
              onSelectProject={setActiveCodeProjectId}
              onDeleteProject={(id) => {
                setCodeProjects((prev) => prev.filter((p) => p.id !== id));
                if (activeCodeProjectId === id) {
                  setActiveCodeProjectId(null);
                }
              }}
              onGenerateNew={(prompt) => {
                void toolCtxRef.current.onGenerateCode?.({ prompt, editExisting: false });
              }}
              onEditActive={(prompt) => {
                void toolCtxRef.current.onGenerateCode?.({ prompt, editExisting: true });
              }}
              onCreateFile={(projectId, filePath, initialContent = '') => {
                const ext = (filePath.split('.').pop() || 'text').toLowerCase();
                const newFile: CodeFile = { path: filePath, language: ext, content: initialContent };
                const now = Date.now();
                if (!projectId) {
                  const newProjId = `code_manual_${now}`;
                  setCodeProjects((prev) => [
                    {
                      id: newProjId,
                      title: filePath,
                      prompt: `Custom file: ${filePath}`,
                      summary: 'Custom workspace — edit directly or ask J.A.R.V.I.S. below to modify or fix.',
                      modelUsed: 'manual',
                      files: [newFile],
                      isGenerating: false,
                      error: null,
                      createdAt: now,
                      updatedAt: now,
                    },
                    ...prev,
                  ]);
                  setActiveCodeProjectId(newProjId);
                  return;
                }
                setCodeProjects((prev) =>
                  prev.map((p) =>
                    p.id === projectId
                      ? {
                          ...p,
                          files: p.files.some((f) => f.path === filePath)
                            ? p.files
                            : [...p.files, newFile],
                          updatedAt: now,
                        }
                      : p
                  )
                );
              }}
              onUpdateFileContent={(projectId, filePath, content) => {
                setCodeProjects((prev) =>
                  prev.map((p) =>
                    p.id === projectId
                      ? {
                          ...p,
                          files: p.files.map((f) =>
                            f.path === filePath ? { ...f, content } : f
                          ),
                          updatedAt: Date.now(),
                        }
                      : p
                  )
                );
              }}
              onUploadFiles={async (fileList) => {
                const uploadedFiles: CodeFile[] = [];
                for (const file of Array.from(fileList)) {
                  const content = await file.text();
                  const ext = (file.name.split('.').pop() || 'text').toLowerCase();
                  uploadedFiles.push({ path: file.name, language: ext, content });
                }
                if (uploadedFiles.length === 0) return;
                const now = Date.now();
                const projId = `code_upload_${now}`;
                const title =
                  uploadedFiles.length === 1
                    ? uploadedFiles[0].path
                    : `${uploadedFiles[0].path} (+${uploadedFiles.length - 1})`;
                setCodeProjects((prev) => [
                  {
                    id: projId,
                    title,
                    prompt: 'Uploaded local files',
                    summary: `Loaded ${uploadedFiles.length} local file(s) for editing.`,
                    modelUsed: 'local-upload',
                    files: uploadedFiles,
                    isGenerating: false,
                    createdAt: now,
                    updatedAt: now,
                  },
                  ...prev,
                ]);
                setActiveCodeProjectId(projId);
                setActiveView('code');
              }}
              onLoadVaultItem={(item) => {
                const now = Date.now();
                const projId = `code_vault_${now}`;
                const fileName = item.path.split('/').pop() || item.title;
                const lang = (item.ext || '').replace(/^\./, '') || 'markdown';
                setCodeProjects((prev) => [
                  {
                    id: projId,
                    title: item.title || fileName,
                    prompt: `Loaded from Vault: ${item.path}`,
                    summary: item.summary || `Loaded ${item.path} from Neural Vault.`,
                    modelUsed: 'vault-file',
                    files: [{ path: fileName, language: lang, content: item.content }],
                    isGenerating: false,
                    createdAt: now,
                    updatedAt: now,
                  },
                  ...prev,
                ]);
                setActiveCodeProjectId(projId);
                setActiveView('code');
              }}
              onSaveFileToVault={(file, projectTitle) => {
                const safeName = file.path.replace(/[^a-zA-Z0-9._-]/g, '_');
                const now = Date.now();
                const ext = file.path.includes('.') ? `.${file.path.split('.').pop()}` : '.txt';
                void putVaultItem({
                  id: `code_${now}_${safeName}`,
                  path: `projects/${safeName}`,
                  title: `${projectTitle} — ${file.path}`,
                  folder: 'projects',
                  kind: 'note',
                  mimeType: 'text/plain;charset=utf-8',
                  ext,
                  size: file.content.length,
                  content: file.content,
                  summary: `Code file (${file.language}) from ${projectTitle}`,
                  links: [],
                  tags: ['code', file.language],
                  createdAt: now,
                  updatedAt: now,
                }).then(() => refreshVault());
              }}
              onSaveProjectToVault={(project) => {
                const folderSlug =
                  project.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'code-project';
                const now = Date.now();
                void Promise.all(
                  project.files.map((file, idx) => {
                    const cleanPath = file.path.replace(/^\/+/, '');
                    const ext = cleanPath.includes('.') ? `.${cleanPath.split('.').pop()}` : '.txt';
                    return putVaultItem({
                      id: `code_pkg_${now}_${idx}_${cleanPath.replace(/[^a-zA-Z0-9._-]/g, '_')}`,
                      path: `projects/${folderSlug}/${cleanPath}`,
                      title: `${project.title} / ${cleanPath}`,
                      folder: 'projects',
                      kind: 'note',
                      mimeType: 'text/plain;charset=utf-8',
                      ext,
                      size: file.content.length,
                      content: file.content,
                      summary: `Packaged from Code Studio (${project.title})`,
                      links: [],
                      tags: ['code', folderSlug, file.language],
                      createdAt: now,
                      updatedAt: now,
                    });
                  })
                ).then(() => refreshVault());
              }}
            />
          </div>

          {activeView === 'hardware' && (
            <Suspense fallback={<div className="flex h-full w-full items-center justify-center text-xs font-mono text-slate-400">Loading Hardware Bus…</div>}>
              <HardwareStage />
            </Suspense>
          )}

          {activeView === 'maps' && (
            <Suspense fallback={<div className="flex h-full w-full items-center justify-center text-xs font-mono text-slate-400">Loading Maps…</div>}>
              <MapsStage
                persona={hudPersona}
                onSaveTripToVault={async ({ title, content, summary, tags }) => {
                  const now = Date.now();
                  const slug = slugifyFilename(title);
                  const saved = await putVaultItem({
                    id: `map_route_${now}`,
                    path: `notes/${slug}.md`,
                    title,
                    folder: 'notes',
                    kind: 'note',
                    mimeType: 'text/markdown;charset=utf-8',
                    ext: '.md',
                    size: content.length,
                    content,
                    summary,
                    links: [],
                    tags,
                    createdAt: now,
                    updatedAt: now,
                  });
                  await refreshVault();
                  setSelectedItemId(saved.id);
                }}
                onAskAboutPlace={(prompt) => {
                  setActiveView('home');
                  void handleSubmitTypedMessage(prompt);
                }}
              />
            </Suspense>
          )}

          {activeView === 'vault' && (
            <VaultPanel
              items={vaultItems}
              downloads={downloads}
              selectedItemId={selectedItemId}
              uploadingFiles={uploadingFiles}
              onSelectItem={(item) => setSelectedItemId(item.id)}
              onUploadFiles={(files) => void handleUploadFiles(files)}
              onSaveItem={handleSaveVaultItem}
              onDeleteItem={handleDeleteVaultItem}
              onCreateNote={handleCreateNote}
              onNavigateWikilink={handleNavigateWikilink}
              onAttachToChat={handleAttachVaultItemsToChat}
              onOpenInCode={(item) => {
                const now = Date.now();
                const projId = `code_vault_${now}`;
                const fileName = item.path.split('/').pop() || item.title;
                const lang = (item.ext || '').replace(/^\./, '') || 'markdown';
                setCodeProjects((prev) => [
                  {
                    id: projId,
                    title: item.title || fileName,
                    prompt: `Loaded from Vault: ${item.path}`,
                    summary: item.summary || `Loaded ${item.path} from Neural Vault.`,
                    modelUsed: 'vault-file',
                    files: [{ path: fileName, language: lang, content: item.content }],
                    isGenerating: false,
                    createdAt: now,
                    updatedAt: now,
                  },
                  ...prev,
                ]);
                setActiveCodeProjectId(projId);
                setActiveView('code');
              }}
            />
          )}

          {activeView === 'agent' && (
            <AgentTasksPanel
              agentRuns={agentRuns}
              tasks={tasks}
              onRunAgent={(goal) => void launchAgentRun(goal)}
              onAddTask={async (title) => {
                await putTask({
                  id: `task:${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  title,
                  completed: false,
                  createdAt: Date.now(),
                  updatedAt: Date.now(),
                });
                await refreshTasks();
              }}
              onToggleTask={async (taskId) => {
                const target = tasksRef.current.find((t) => t.id === taskId);
                if (!target) return;
                await putTask({ ...target, completed: !target.completed, updatedAt: Date.now() });
                await refreshTasks();
              }}
              onDeleteTask={async (taskId) => {
                await deleteTask(taskId);
                await refreshTasks();
              }}
            />
          )}

          {activeView === 'settings' && (
            <SettingsPanel
              persona={hudPersona}
              onSwitchPersona={(target) => void switchAiPersona(target)}
              liveState={liveState}
              activeLiveModel={activeLiveModel}
              isJarvisSpeaking={isJarvisSpeaking}
              micMuted={micMuted}
              speakerMuted={speakerMuted}
              urlMuted={urlMuted}
              visionKind={visionKind}
              visionStream={visionStream}
              lastVisionPrecheck={lastVisionPrecheck}
              vaultCount={vaultItems.length}
              taskCount={tasks.length}
              downloadCount={downloads.length}
              visionConfirmRequired={visionConfirmRequired}
              onToggleVisionConfirmRequired={handleToggleVisionConfirmRequired}
              onToggleLiveSession={() => void handleToggleLiveSession()}
              onToggleMicMute={() => {
                const next = !micMuted;
                setMicMuted(next);
                liveClientRef.current?.setMicMuted(next);
              }}
              onToggleSpeakerMute={() => {
                if (urlMuted) return;
                const next = !speakerMuted;
                setSpeakerMuted(next);
                liveClientRef.current?.audioPlayer.setMuted(next);
              }}
              onToggleScreenShare={() => void handleToggleVision('screen').catch(() => {})}
              onToggleWebcam={() => void handleToggleVision('webcam').catch(() => {})}
              onInspectVisionFrame={() => void handleInspectVisionFrame()}
              onRunDailyBriefing={() => void handleRunDailyBriefing()}
            />
          )}
          </div>
        </main>

        {/* Optional Collapsible Assistant & Sight Drawer */}
        <AnimatePresence>
          {drawerOpen && (
            <motion.div
              key="assistant-drawer-shell"
              {...hudDrawerRightMotion}
              className="shrink-0 h-full origin-right"
            >
              <AssistantDrawer
                liveState={liveState}
                activeLiveModel={activeLiveModel}
                isJarvisSpeaking={isJarvisSpeaking}
                micMuted={micMuted}
                speakerMuted={speakerMuted}
                urlMuted={urlMuted}
                visionKind={visionKind}
                visionStream={visionStream}
                lastVisionPrecheck={lastVisionPrecheck}
                messages={messages}
                liveInputTranscript={liveInputTranscript}
                liveOutputTranscript={liveOutputTranscript}
                isChatBusy={isChatBusy}
                isThinking={isThinking}
                activityStatus={activityStatus}
                vaultItems={vaultItems}
                getOutputLevel={getOutputLevel}
                getInputLevel={getInputLevel}
                onToggleMicMute={() => {
                  const next = !micMuted;
                  setMicMuted(next);
                  liveClientRef.current?.mic.setMuted(next);
                }}
                onToggleSpeakerMute={() => {
                  if (urlMuted) return;
                  const next = !speakerMuted;
                  setSpeakerMuted(next);
                  liveClientRef.current?.audioPlayer.setMuted(next);
                }}
                onToggleScreenShare={() => void handleToggleVision('screen').catch(() => {})}
                onToggleWebcam={() => void handleToggleVision('webcam').catch(() => {})}
                onInspectVisionFrame={() => void handleInspectVisionFrame()}
                onInterrupt={() => liveClientRef.current?.interruptForUserAction()}
                onSubmitTypedMessage={(txt) => void handleSubmitTypedMessage(txt)}
                onOpenSourceItem={(item) => {
                  setSelectedItemId(item.id);
                  handleSourceFocus([item.id]);
                  if (activeView !== 'vault' && activeView !== 'galaxy') {
                    setActiveView('galaxy');
                  }
                }}
                onWidgetAction={handleWidgetAction}
                onOpenWidgetModal={(w) => {
                  upsertCanvasWidget(w);
                  setActiveView('home');
                }}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Privacy Authorization Modal */}
      <AnimatePresence>
        {pendingVisionAuth && (
          <motion.div
            key="privacy-auth-backdrop"
            {...hudBackdropMotion}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
          >
            <motion.div
              {...hudModalMotion}
              className="jarvis-hud-plate relative w-full max-w-md rounded-2xl p-6 origin-center"
            >
            <div className="flex items-start gap-4">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--hud-accent)]/30 bg-[var(--hud-accent)]/10 text-[var(--hud-accent)]">
                {pendingVisionAuth.target === 'screen' ? <Monitor className="h-5 w-5" /> : <Camera className="h-5 w-5" />}
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-mono text-[10.5px] font-medium uppercase tracking-[0.14em] text-[var(--hud-accent)]">
                  Privacy Authorization
                </div>
                <h3 className="mt-1 font-display text-base font-semibold text-[#F0F6FD]">
                  {pendingVisionAuth.target === 'screen' ? 'Allow Screen Sharing?' : 'Allow Camera Access?'}
                </h3>
                <p className="mt-1.5 text-xs text-[#B5C6DB] leading-relaxed">
                  {hudTheme.label} is requesting permission to open your {pendingVisionAuth.target === 'screen' ? 'screen share' : 'webcam camera'} for live perception and 3D modeling.
                </p>
                <p className="mt-2 text-[11px] text-[#788EA8]">
                  You can adjust this authorization policy anytime in Settings.
                </p>
              </div>
            </div>

            <div className="mt-6 flex items-center justify-end gap-2.5 border-t border-white/[0.07] pt-4">
              <button
                type="button"
                onClick={handleDeclinePendingVision}
                className="rounded-xl border border-white/[0.1] bg-white/[0.03] px-4 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.07] transition-colors cursor-pointer"
              >
                Deny Access
              </button>
              <button
                type="button"
                onClick={() => void handleAuthorizePendingVision()}
                style={{ backgroundColor: hudTheme.accent }}
                className="rounded-xl px-4 py-2 text-xs font-semibold text-[#04070D] hover:brightness-110 transition-all cursor-pointer"
              >
                Authorize {pendingVisionAuth.target === 'screen' ? 'Screen Share' : 'Camera'}
              </button>
            </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top-Right Floating 16:9 YouTube Video HUD */}
      <MediaHud
        drawerOpen={drawerOpen}
        onAnalyzeVideo={(track, prompt) =>
          void handleSubmitTypedMessage(
            prompt
              ? `Regarding the currently playing YouTube video "${track.title}" (ID: ${track.youtubeVideoId || track.uri}): ${prompt}`
              : `Analyze and summarize the currently playing YouTube video: "${track.title}" (ID: ${track.youtubeVideoId || track.uri})`,
          )
        }
      />

      {/* The ONE Unified Assistant Orb & Music Dynamic Island (auto-aligned to exact measured workspace center, tucked behind full-screen modals) */}
      <div
        data-jarvis-target="jarvis-orb"
        style={{
          left:
            isPlaylistVaultOpen || commandPaletteOpen || protocolsOpen || shortcutsOpen || Boolean(pendingVisionAuth)
              ? '50%'
              : orbCenterX !== null
              ? `${orbCenterX}px`
              : sidebarCollapsed
              ? 'calc(36px + 50%)'
              : 'calc(112px + 50%)',
        }}
        className={`fixed ${
          isPlaylistVaultOpen || commandPaletteOpen || protocolsOpen || shortcutsOpen || Boolean(pendingVisionAuth)
            ? 'z-40'
            : 'z-[55]'
        } bg-transparent flex items-center justify-center -translate-x-1/2 ${
          topOrbDetached && activeView === 'home' && hasConversation
            ? 'opacity-0 pointer-events-none'
            : 'transition-[left,top,transform,opacity] duration-300 ease-[cubic-bezier(0.19,1,0.22,1)] opacity-100 scale-100 pointer-events-auto'
        } ${
          activeView === 'home' && !hasConversation
            ? 'top-[36%] -translate-y-1/2'
            : 'top-4 translate-y-0'
        }`}
      >
        <JarvisDynamicIsland
          size={activeView === 'home' && !hasConversation ? 'lg' : 'sm'}
          isHeroMode={activeView === 'home' && !hasConversation}
          isTopPosition={activeView !== 'home' || hasConversation}
          liveState={liveState}
          isSpeaking={isJarvisSpeaking}
          isThinking={isThinking}
          persona={hudPersona}
          getOutputLevel={getOutputLevel}
          getInputLevel={getInputLevel}
          onRingClick={() => void handleToggleVoiceOrMic()}
          title={
            liveState !== 'connected'
              ? 'Click to connect voice microphone'
              : micMuted
              ? 'Microphone muted — Click to unmute'
              : 'Microphone active — Click to mute'
          }
          onOpenPlaylistVault={() => setIsPlaylistVaultOpen(true)}
        />
      </div>

      {/* Dedicated Obsidian Audio Matrix Playlist Vault Modal */}
      <JarvisPlaylistVaultModal
        isOpen={isPlaylistVaultOpen}
        onClose={() => setIsPlaylistVaultOpen(false)}
        persona={hudPersona}
      />

      {/* Global Command Palette (Cmd+K / Ctrl+K) */}
      <CommandPalette
        isOpen={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        persona={hudPersona}
        onSwitchPersona={(target) => void switchAiPersona(target)}
        vaultItems={vaultItems}
        onNavigate={(view) => setActiveView(view)}
        onOpenVaultItem={(item) => {
          setSelectedItemId(item.id);
          setActiveView('vault');
        }}
        onOpenPlaylistVault={() => setIsPlaylistVaultOpen(true)}
        onOpenProtocols={() => setProtocolsOpen(true)}
        onRunDiagnosticScan={() => setDiagnosticSweepOpen(true)}
        onReplayBoot={handleReplayBootSequence}
        onToggleSidebar={toggleSidebarCollapsed}
        onToggleVoice={() => void handleToggleVoiceOrMic()}
        onToggleMute={() => {
          if (urlMuted) return;
          const next = !speakerMuted;
          setSpeakerMuted(next);
          liveClientRef.current?.audioPlayer.setMuted(next);
        }}
        onToggleScreen={() => void handleToggleVision('screen').catch(() => {})}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onSendPrompt={(promptText) => {
          setActiveView('home');
          void handleSubmitTypedMessage(promptText);
        }}
      />

      {/* Studio Keyboard Shortcuts Cheat-Sheet Modal */}
      <ShortcutsModal isOpen={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      {/* Persistent AI-Generated Custom HUD Widgets (saved across reloads) */}
      <PersistentHudWidgets
        widgets={persistentWidgets}
        persona={hudPersona}
        isCreatorOpen={widgetCreatorOpen}
        onCloseCreator={() => setWidgetCreatorOpen(false)}
        onUpdateWidget={(id, patch) =>
          setPersistentWidgets((prev) =>
            prev.map((w) => (w.id === id ? { ...w, ...patch } : w))
          )
        }
        onRemoveWidget={(id) =>
          setPersistentWidgets((prev) => prev.filter((w) => w.id !== id))
        }
        onCreateWidgetFromPrompt={async (widgetPrompt) => {
          const res = await fetch('/api/hud/widget', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ prompt: widgetPrompt, persona: hudPersona }),
          });
          const data = await res.json();
          if (!res.ok || !data.ok) {
            throw new Error(data.error || 'Failed to generate widget');
          }
          const offset = (persistentWidgets.length % 4) * 28;
          const nextWidget: PersistentHudWidget = {
            id: `hudw_${Date.now()}`,
            title: String(data.title || 'Custom Widget'),
            prompt: widgetPrompt,
            html: String(data.html),
            x: Math.max(240, Math.round(window.innerWidth * 0.5 - 155) + offset),
            y: 96 + offset,
            width: 310,
            height: 220,
            minimized: false,
            createdAt: Date.now(),
          };
          setPersistentWidgets((prev) => [...prev, nextWidget]);
        }}
      />

      {/* Arc Reactor Radial Navigation & Quick-Action HUD */}
      <ArcReactorRadialMenu
        isOpen={radialMenuOpen}
        activeView={activeView}
        persona={hudPersona}
        onClose={() => setRadialMenuOpen(false)}
        onNavigate={(view) => setActiveView(view)}
        onToggleAmbient={() => setAmbientHudOpen(true)}
        onLockScreen={() => {
          if (liveState === 'connected' && !micMuted) {
            liveClientRef.current?.mic.setMuted(true);
            setMicMuted(true);
          }
          setHudLocked(true);
        }}
        onTogglePersona={() =>
          void switchAiPersona(getNextHudPersona(hudPersona))
        }
      />

      {/* F.R.I.D.A.Y. / J.A.R.V.I.S. Ambient Standby HUD */}
      <AmbientHudOverlay
        isOpen={ambientHudOpen}
        persona={hudPersona}
        liveState={liveState}
        onDismiss={() => setAmbientHudOpen(false)}
      />

      {/* Tethered-Bubble PIN Lock Screen */}
      <TetheredLockScreen
        isLocked={hudLocked}
        persona={hudPersona}
        pinCode={hudPin}
        onUnlock={() => setHudLocked(false)}
      />

      {/* Global Barehands Hand-Tracking Layer across every tab */}
      <BarehandsHudLayer
        active={barehandsOpen}
        persona={hudPersona}
        onClose={() => setBarehandsOpen(false)}
      />

      {/* Circular floating camera preview orb that moves smoothly with the UI */}
      <FloatingCameraOrb
        stream={visionStream}
        visible={visionKind === 'webcam' && Boolean(visionStream)}
        activeView={activeView}
        hasConversation={hasConversation}
        drawerOpen={drawerOpen}
        hasActiveOverlay={canvasWidgets.length > 0}
        onStopCamera={() => void handleToggleVision('webcam').catch(() => {})}
      />

      {/* Per-Action Safety Approval Modal */}
      <AnimatePresence>
        {pendingToolApproval && (
          <motion.div
            key="tool-approval-backdrop"
            {...hudBackdropMotion}
            className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
          >
            <motion.div
              {...hudModalMotion}
              className="jarvis-hud-plate w-full max-w-md rounded-2xl border-amber-400/30 p-5 space-y-4 origin-center"
            >
              <div className="flex items-center gap-2.5">
                <span className="h-2 w-2 rounded-full bg-amber-400 animate-pulse" />
                <h3 className="font-display text-sm font-semibold text-amber-200">
                  Action Approval · <span className="font-mono text-xs">{pendingToolApproval.tool}</span>
                </h3>
              </div>
              <pre className="max-h-48 overflow-auto rounded-xl border border-white/[0.08] bg-[#040810] p-3 font-mono text-[11px] text-slate-200 whitespace-pre-wrap break-words">
                {pendingToolApproval.tool === 'run_code'
                  ? `[${String(pendingToolApproval.args.language ?? 'python')}]\n${String(pendingToolApproval.args.code ?? '')}`
                  : JSON.stringify(pendingToolApproval.args, null, 2)}
              </pre>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const cur = pendingToolApproval;
                    setPendingToolApproval(null);
                    cur.resolve(false);
                  }}
                  className="rounded-xl border border-rose-500/30 bg-rose-500/12 px-3.5 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/22 transition-colors cursor-pointer"
                >
                  Deny
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const cur = pendingToolApproval;
                    sessionApprovedToolsRef.current.add(cur.tool);
                    setPendingToolApproval(null);
                    cur.resolve(true);
                  }}
                  className="rounded-xl border border-[var(--hud-accent)]/35 bg-[var(--hud-accent)]/14 px-3.5 py-1.5 text-xs font-medium text-[var(--hud-accent)] hover:bg-[var(--hud-accent)]/24 transition-colors cursor-pointer"
                >
                  Allow Session
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const cur = pendingToolApproval;
                    setPendingToolApproval(null);
                    cur.resolve(true);
                  }}
                  className="rounded-xl bg-emerald-500/22 border border-emerald-400/35 px-3.5 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/32 transition-colors cursor-pointer"
                >
                  Allow Once
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Stark Industries Protocol Matrix Modal */}
      <StarkProtocolsModal
        isOpen={protocolsOpen}
        persona={hudPersona}
        visorIntensity={visorIntensity}
        onClose={() => setProtocolsOpen(false)}
        onExecuteProtocol={(protocol: StarkProtocolId) => {
          if (protocol === 'mark_vii_overdrive') {
            setVisorIntensity((prev) => (prev === 'overdrive' ? 'standard' : 'overdrive'));
          } else if (protocol === 'stealth_ops') {
            setVisorIntensity('off');
          } else if (protocol === 'diagnostic_sweep') {
            setDiagnosticSweepOpen(true);
          } else if (protocol === 'executive_sitrep') {
            setActiveView('home');
            void handleSubmitTypedMessage(
              'Give me a sharp executive lab SITREP on my active Vault notes, open directives, and system readiness.'
            );
          } else if (protocol === 'ambient_standby') {
            setAmbientHudOpen(true);
          } else if (protocol === 'lockdown') {
            if (liveState === 'connected' && !micMuted) {
              liveClientRef.current?.mic.setMuted(true);
              setMicMuted(true);
            }
            setHudLocked(true);
          }
        }}
      />

      {/* Live System Diagnostic Sweep Modal */}
      <HudDiagnosticSweep
        isOpen={diagnosticSweepOpen}
        persona={hudPersona}
        liveState={liveState}
        vaultCount={vaultItems.length}
        pendingTaskCount={tasks.filter((t) => !t.completed).length}
        onClose={() => setDiagnosticSweepOpen(false)}
        onAskAnalysis={(prompt) => {
          setActiveView('home');
          void handleSubmitTypedMessage(prompt);
        }}
      />

      {/* Global Roamies click-through UI ink overlay so Jarvis can draw anywhere across the UI */}
      <GlobalUIDrawingOverlay />

      {/* In-Browser Visual Countdown Timer HUD */}
      <TimerHud />

      {/* Live Elegoo Rover V4 Camera & Telemetry HUD */}
      <Suspense fallback={null}>
        <RoverHud />
      </Suspense>

      {/* Proactive Watcher Alert Toast */}
      <AnimatePresence>
        {watcherAlert && (
          <motion.div
            key="watcher-alert-toast"
            {...hudBottomToastMotion}
            className="jarvis-hud-plate fixed bottom-6 left-6 z-50 max-w-sm rounded-2xl border-amber-400/30 px-4 py-3 text-xs text-slate-100 origin-bottom-left"
          >
            <div className="flex items-center justify-between gap-3">
              <span className="font-display text-xs font-semibold text-amber-200">{watcherAlert.title}</span>
              <button
                type="button"
                onClick={() => setWatcherAlert(null)}
                className="rounded-md p-0.5 text-slate-400 hover:bg-white/[0.06] hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <p className="mt-1 text-[11.5px] leading-relaxed text-[#B6C7DC]">{watcherAlert.body}</p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
    </MotionConfig>
  );
}
