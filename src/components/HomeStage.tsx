import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AudioLines, Box, Calendar, CheckSquare, Code2, Eye, EyeOff, Film, Flame, Folder, Hand, Layers, Lock, Map as MapIcon, MessageSquare, Mic, MicOff, MoonStar, Network, Newspaper, Globe, ArrowUpRight, Plus, ShieldCheck, Sparkles, Volume2, Cpu, Copy, Check, BookmarkPlus, TrendingUp, Tag, Music, Pause, Play, Printer, SkipBack, SkipForward, Zap } from 'lucide-react';
import { mediaControl, type MediaState } from '../engine/mediaControl';
import { JarvisMusicVisualizerPill } from './JarvisMusicVisualizerPill';
import { HolographicWorldMap } from './HolographicWorldMap';
import type { VisorIntensity } from './LiveVisorHud';
import { soundFx } from '../engine/soundFx';
import { getHudTheme, type HudPersona } from '../engine/hudTheme';
import {
  HUD_SPRING_PANEL,
  HUD_SPRING_WING,
  hudBackdropMotion,
  hudModalMotion,
} from '../engine/hudMotion';
import type {
  ActiveWorkspaceView,
  AgentRunState,
  ChatMessage,
  LiveConnectionState,
  TaskItem,
  VaultItem,
} from '../types/jarvis';
import { CommandBar, type PromptAttachment } from './CommandBar';
import {
  extractSmartUIWidgets,
  SmartUIRenderer,
} from './smart-ui/SmartUIRenderer';
import { detectAndSynthesizeMathWidget } from './smart-ui/mathParser';
import { AdaptiveDrawingCanvas } from './smart-ui/AdaptiveDrawingCanvas';
import { ModernAIMessage } from './smart-ui/MarkdownMessage';
import type { SmartUIWidget } from '../types/jarvis';

interface HomeStageProps {
  vaultItems: VaultItem[];
  tasks?: TaskItem[];
  messages: ChatMessage[];
  agentRuns: AgentRunState[];
  liveState: LiveConnectionState;
  isJarvisSpeaking: boolean;
  micMuted: boolean;
  isChatBusy: boolean;
  isThinking?: boolean;
  activityStatus?: string | null;
  liveInputTranscript: string;
  liveOutputTranscript: string;
  getOutputLevel: () => number;
  getInputLevel: () => number;
  onRingClick: () => void;
  onToggleVoiceOrMic: () => void;
  onInterrupt: () => void;
  onSubmitTypedMessage: (text: string, attachments?: PromptAttachment[]) => void;
  onNavigate: (view: ActiveWorkspaceView) => void;
  onOpenSourceItem: (item: VaultItem) => void;
  onWidgetAction?: (action: string, payload: any) => void;
  canvasWidgets?: SmartUIWidget[];
  onDismissCanvasWidget?: (id: string) => void;
  onClearCanvasWidgets?: () => void;
  onPinWidgetToCanvas?: (widget: SmartUIWidget) => void;
  chatAttachments?: PromptAttachment[];
  onRemoveChatAttachment?: (id: string) => void;
  onAddChatAttachments?: (files: FileList | File[]) => void;
  onClearChat?: () => void;
  onSaveMessageToVault?: (text: string) => Promise<void> | void;
  barehandsOpen?: boolean;
  onSetBarehandsOpen?: (open: boolean) => void;
  persona?: HudPersona;
  onOpenRadialMenu?: () => void;
  onLockHud?: () => void;
  onToggleAmbient?: () => void;
  onTogglePersona?: () => void;
  onOpenPlaylistVault?: () => void;
  onOpenWidgetCreator?: () => void;
  visorEnabled?: boolean;
  visorIntensity?: VisorIntensity;
  onToggleVisor?: () => void;
  onCycleVisorIntensity?: () => void;
  onRunDiagnosticScan?: () => void;
  onOpenProtocols?: () => void;
}

export function HomeStage({
  vaultItems,
  tasks = [],
  messages,
  agentRuns,
  liveState,
  isJarvisSpeaking,
  micMuted,
  isChatBusy,
  isThinking = false,
  activityStatus = null,
  liveInputTranscript,
  liveOutputTranscript,
  getOutputLevel,
  getInputLevel,
  onRingClick,
  onToggleVoiceOrMic,
  onInterrupt,
  onSubmitTypedMessage,
  onNavigate,
  onOpenSourceItem,
  onWidgetAction,
  canvasWidgets = [],
  onDismissCanvasWidget,
  onClearCanvasWidgets,
  onPinWidgetToCanvas,
  chatAttachments = [],
  onRemoveChatAttachment,
  onAddChatAttachments,
  onClearChat,
  onSaveMessageToVault,
  barehandsOpen,
  onSetBarehandsOpen,
  persona = 'jarvis',
  onOpenRadialMenu,
  onLockHud,
  onToggleAmbient,
  onTogglePersona,
  onOpenPlaylistVault,
  onOpenWidgetCreator,
  visorEnabled = true,
  visorIntensity = 'standard',
  onToggleVisor,
  onCycleVisorIntensity,
  onRunDiagnosticScan,
  onOpenProtocols,
}: HomeStageProps) {
  const threadRef = useRef<HTMLDivElement | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [savedMsgId, setSavedMsgId] = useState<string | null>(null);
  const [expandedStepsMsgId, setExpandedStepsMsgId] = useState<Record<string, boolean>>({});
  const [media, setMedia] = useState<MediaState>(() => mediaControl.getState());
  const [, setLocalBarehandsOpen] = useState(false);
  const setBarehandsActive = onSetBarehandsOpen ?? setLocalBarehandsOpen;

  // Unified Tactical HUD State
  const [hudNow, setHudNow] = useState(() => new Date());
  const [wavePoints, setWavePoints] = useState<number[]>(() =>
    Array.from({ length: 34 }, (_, i) => 0.34 + Math.sin(i * 0.45) * 0.16)
  );
  const [coreOrbitOpen, setCoreOrbitOpen] = useState(false);
  const [hoveredOrbitId, setHoveredOrbitId] = useState<string | null>(null);
  const [mapExpanded, setMapExpanded] = useState(false);

  const theme = getHudTheme(persona);
  const hudAccent = theme.accent;
  const hudAccentSoft = theme.soft;
  const hudAccentGlow = theme.glow;
  const isOverdrive = visorIntensity === 'overdrive';
  const isVisorActive = visorEnabled && visorIntensity !== 'off';

  useEffect(() => {
    const id = window.setInterval(() => setHudNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    let raf = 0;
    let lastPush = 0;
    const tick = (t: number) => {
      if (t - lastPush > 140) {
        lastPush = t;
        const lvl = Math.max(getOutputLevel(), getInputLevel());
        const next = Math.max(
          0.12,
          Math.min(0.92, 0.28 + lvl * 0.6 + (Math.random() - 0.5) * 0.22)
        );
        setWavePoints((prev) => [...prev.slice(1), next]);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [getInputLevel, getOutputLevel]);

  const rulerTicks = useMemo(() => {
    return Array.from({ length: 60 }).map((_, i) => {
      const rad = (i * 6 * Math.PI) / 180;
      const isMajor = i % 5 === 0;
      const r1 = isMajor ? 166 : 170;
      const r2 = 176;
      return {
        x1: 200 + Math.cos(rad) * r1,
        y1: 200 + Math.sin(rad) * r1,
        x2: 200 + Math.cos(rad) * r2,
        y2: 200 + Math.sin(rad) * r2,
        isMajor,
      };
    });
  }, []);

  const orbitActions = useMemo(
    () => [
      { id: 'galaxy', label: 'MEMORY', icon: Network, onClick: () => onNavigate('galaxy') },
      { id: 'vault', label: 'VAULT', icon: Folder, onClick: () => onNavigate('vault') },
      { id: 'news', label: 'NEWS', icon: Newspaper, onClick: () => onSubmitTypedMessage('Give me the latest news briefing') },
      { id: 'map', label: 'WEATHER', icon: Globe, onClick: () => onSubmitTypedMessage('Show my current weather and local briefing') },
      { id: 'calendar', label: 'BRIEFING', icon: Calendar, onClick: () => onSubmitTypedMessage('Check my daily schedule and briefing') },
      { id: 'hardware', label: 'HARDWARE', icon: Cpu, onClick: () => onNavigate('hardware') },
      { id: 'printers', label: 'PRINTERS', icon: Printer, onClick: () => onNavigate('settings') },
      { id: 'music', label: 'MUSIC', icon: Music, onClick: () => onOpenPlaylistVault?.() },
      { id: 'workshop', label: 'WORKSHOP', icon: Box, onClick: () => onNavigate('workshop') },
      { id: 'code', label: 'CODE LAB', icon: Code2, onClick: () => onNavigate('code') },
      { id: 'voice', label: 'VOICE', icon: AudioLines, onClick: () => onToggleVoiceOrMic() },
      { id: 'tasks', label: 'TASKS', icon: CheckSquare, onClick: () => onNavigate('agent') },
      { id: 'youtube', label: 'YOUTUBE', icon: Film, onClick: () => onSubmitTypedMessage('Search YouTube for trending tech videos') },
      { id: 'maps', label: 'MAPS', icon: MapIcon, onClick: () => onNavigate('maps') },
      { id: 'persona', label: 'PERSONA', icon: Zap, onClick: () => onTogglePersona?.() },
      { id: 'barehands', label: 'BAREHANDS', icon: Hand, onClick: () => setBarehandsActive(true) },
      { id: 'radial', label: 'ARC MENU', icon: Sparkles, onClick: () => onOpenRadialMenu?.() },
      { id: 'lock', label: 'LOCK', icon: Lock, onClick: () => onLockHud?.() },
      { id: 'ambient', label: 'AMBIENT', icon: MoonStar, onClick: () => onToggleAmbient?.() },
      { id: 'sitrep', label: 'SITREP', icon: MessageSquare, onClick: () => onSubmitTypedMessage('Jarvis, give me an ambient lab SITREP.') },
    ],
    [
      onLockHud,
      onNavigate,
      onOpenPlaylistVault,
      onOpenRadialMenu,
      onSubmitTypedMessage,
      onToggleAmbient,
      onTogglePersona,
      onToggleVoiceOrMic,
      setBarehandsActive,
    ]
  );

  useEffect(() => {
    return mediaControl.subscribe(setMedia);
  }, []);

  const formatMmSs = (ms: number) => {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  // Show conversation / canvas once the user has sent a prompt, voice turn, or projected any drawing
  const hasCanvasWidgets = canvasWidgets.length > 0;
  const hasConversation =
    messages.some((m) => m.id !== 'welcome') ||
    Boolean(liveInputTranscript) ||
    Boolean(liveOutputTranscript) ||
    hasCanvasWidgets;

  useEffect(() => {
    const scrollToBottom = () => {
      if (threadRef.current) {
        threadRef.current.scrollTop = threadRef.current.scrollHeight;
      }
    };
    scrollToBottom();
    const rafId = requestAnimationFrame(scrollToBottom);
    const timer = window.setTimeout(scrollToBottom, 120);
    return () => {
      cancelAnimationFrame(rafId);
      window.clearTimeout(timer);
    };
  }, [messages, liveInputTranscript, liveOutputTranscript]);

  const pendingTasks = useMemo(() => tasks.filter((t) => !t.completed), [tasks]);

  // Memoize synthesized math widgets so 60fps audio visualizer re-renders do NOT recreate widget references,
  // and prevent duplicate synthesis when an earlier assistant message in the same turn already projected math!
  const synthMathWidgets = useMemo(() => {
    const map = new Map<string, SmartUIWidget>();
    messages.forEach((m, idx) => {
      if (m.role === 'jarvis') {
        const { extractedWidgets } = extractSmartUIWidgets(m.text);
        if (!m.uiWidget && extractedWidgets.length === 0) {
          // Find index of previous user message
          let prevUserIdx = -1;
          for (let j = idx - 1; j >= 0; j--) {
            if (messages[j].role === 'user') {
              prevUserIdx = j;
              break;
            }
          }
          // Check if any assistant message in the same turn already has a math widget
          const alreadyHasMathInTurn = messages
            .slice(prevUserIdx + 1, idx)
            .some(
              (prevM) =>
                prevM.role === 'jarvis' &&
                (prevM.uiWidget?.type === 'math' ||
                  extractSmartUIWidgets(prevM.text).extractedWidgets.some((w) => w.type === 'math') ||
                  map.has(prevM.id))
            );
          if (alreadyHasMathInTurn) return;

          const userText = prevUserIdx >= 0 ? messages[prevUserIdx].text : '';
          const synth = detectAndSynthesizeMathWidget(userText, m.text);
          if (synth) {
            map.set(m.id, synth);
          }
        }
      }
    });
    return map;
  }, [messages]);

  // Render the conversation message list
  const renderChatMessages = () => (
    <>
      {messages
        .filter((m) => m.id !== 'welcome')
        .map((m) => {
          const sources = (m.sourceIds ?? [])
            .map((id) => vaultItems.find((v) => v.id === id))
            .filter((v): v is VaultItem => Boolean(v));

          const { cleanText, extractedWidgets } = extractSmartUIWidgets(m.text);
          let allWidgets = [
            ...(m.uiWidget ? [m.uiWidget] : []),
            ...extractedWidgets,
          ];

          // Auto-synthesize interactive math chalkboard if Jarvis explains/solves an equation or claims an interactive display
          if (allWidgets.length === 0 && m.role === 'jarvis') {
            const synth = synthMathWidgets.get(m.id);
            if (synth) {
              allWidgets = [synth];
            }
          }

          const isUser = m.role === 'user';

          return (
            <div
              key={m.id}
              className={`jarvis-msg-enter flex flex-col w-full ${isUser ? 'items-end' : 'items-start'}`}
            >
              {isUser ? (
                /* User prompt: sleek elevated obsidian glass bubble */
                <div className="max-w-[78%] ml-auto rounded-2xl border border-white/[0.09] bg-[#0B1424]/92 px-4 py-2.5 text-[14px] leading-relaxed text-[#E8F1FB] shadow-md space-y-2">
                  {m.attachedFiles && m.attachedFiles.length > 0 && (
                    <div className="flex flex-wrap justify-end gap-2 pb-1">
                      {m.attachedFiles.map((file) => (
                        <div
                          key={file.id}
                          className="flex items-center gap-2 rounded-xl border border-white/[0.1] bg-[#070E1A] px-2.5 py-1.5 text-xs text-[#DCE9F6]"
                        >
                          {file.previewUrl && file.isImage ? (
                            <img
                              src={file.previewUrl}
                              alt={file.name}
                              className="h-7 w-7 rounded-lg object-cover border border-white/[0.1]"
                            />
                          ) : (
                            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--hud-accent)]/14 text-[var(--hud-accent)]">
                              <span className="font-mono text-[10px] font-semibold">
                                {(file.name.split('.').pop() || 'FILE').toUpperCase().slice(0, 4)}
                              </span>
                            </div>
                          )}
                          <div className="flex flex-col text-left">
                            <span className="max-w-[140px] truncate font-medium text-xs">
                              {file.name}
                            </span>
                            <span className="font-mono text-[10px] text-[#7A94B0] tabular-nums">
                              {(file.size / 1024).toFixed(1)} KB
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="whitespace-pre-wrap">{cleanText.replace(/\[Attached Document:[\s\S]*?User Question:\s*/, '')}</div>
                </div>
              ) : (
                /* Jarvis reply: clean editorial canvas prose + execution steps + hover actions */
                <div className="group/msg w-full">
                  {m.agentSteps && m.agentSteps.length > 0 && (
                    <div className="mb-3 max-w-[720px]">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedStepsMsgId((prev) => ({
                            ...prev,
                            [m.id]: !(prev[m.id] ?? (!cleanText && (m.agentSteps?.length ?? 0) > 1)),
                          }))
                        }
                        className="inline-flex items-center gap-2 rounded-xl border border-white/[0.09] bg-[#080F1C]/80 px-3 py-1.5 text-[11.5px] font-mono text-[#9CB4CE] hover:border-[var(--hud-accent)]/40 hover:text-white transition-colors cursor-pointer"
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            m.agentSteps.some((s) => s.status === 'running')
                              ? 'bg-amber-400 animate-ping'
                              : 'bg-emerald-400'
                          }`}
                        />
                        <span>
                          {m.agentSteps.some((s) => s.status === 'running')
                            ? m.agentSteps.find((s) => s.status === 'running')?.label + '…'
                            : `Autonomous Execution · ${m.agentSteps.length} ${m.agentSteps.length === 1 ? 'step' : 'steps'}`}
                        </span>
                      </button>
                      {(expandedStepsMsgId[m.id] ?? (!cleanText && m.agentSteps.length > 1)) && (
                        <div className="mt-2 rounded-xl border border-white/[0.07] bg-white/[0.025] px-3.5 py-2.5 space-y-1.5 text-[11.5px] font-mono text-[#8AA4BE]">
                          {m.agentSteps.map((st) => (
                            <div key={st.id} className="flex items-center gap-2">
                              <span
                                className={
                                  st.status === 'running'
                                    ? 'text-amber-300 animate-pulse'
                                    : st.status === 'error'
                                      ? 'text-rose-400'
                                      : 'text-emerald-400'
                                }
                              >
                                {st.status === 'running' ? '●' : st.status === 'error' ? '✕' : '✓'}
                              </span>
                              <span className={st.status === 'running' ? 'text-[#EEF5FD]' : ''}>{st.label}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  {cleanText && (
                    <ModernAIMessage
                      text={cleanText}
                      sourceVaultItems={sources}
                      onOpenSourceItem={onOpenSourceItem}
                      youtubeVideoId={m.youtubeVideoId}
                      youtubeTitle={m.youtubeTitle}
                    />
                  )}
                  {cleanText && (
                    <div className="mt-2.5 flex items-center gap-1.5 opacity-0 group-hover/msg:opacity-100 focus-within:opacity-100 transition-opacity duration-150">
                      <button
                        type="button"
                        onClick={() => {
                          soundFx.play('hud_click');
                          void navigator.clipboard?.writeText(cleanText);
                          setCopiedMsgId(m.id);
                          window.setTimeout(() => setCopiedMsgId((prev) => (prev === m.id ? null : prev)), 1800);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#080F1C]/85 px-2.5 py-1 text-[11px] font-medium text-[#95ACC6] hover:border-white/[0.18] hover:text-white active:scale-95 transition-all cursor-pointer"
                      >
                        {copiedMsgId === m.id ? (
                          <>
                            <Check className="h-3 w-3 text-emerald-400" />
                            <span className="text-emerald-300">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                      {onSaveMessageToVault && (
                        <button
                          type="button"
                          onClick={async () => {
                            soundFx.play('complete');
                            await onSaveMessageToVault(cleanText);
                            setSavedMsgId(m.id);
                            window.setTimeout(() => setSavedMsgId((prev) => (prev === m.id ? null : prev)), 2000);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#080F1C]/85 px-2.5 py-1 text-[11px] font-medium text-[#95ACC6] hover:border-white/[0.18] hover:text-white active:scale-95 transition-all cursor-pointer"
                        >
                          {savedMsgId === m.id ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-400" />
                              <span className="text-emerald-300">Saved</span>
                            </>
                          ) : (
                            <>
                              <BookmarkPlus className="h-3 w-3" />
                              <span>Save to Vault</span>
                            </>
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          soundFx.play('target_lock');
                          setBarehandsActive(true);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--hud-accent)]/25 bg-[var(--hud-accent)]/10 px-2.5 py-1 text-[11px] font-medium text-[var(--hud-accent)] hover:border-[var(--hud-accent)]/50 hover:bg-[var(--hud-accent)]/18 active:scale-95 transition-all cursor-pointer"
                      >
                        <Hand className="h-3 w-3" />
                        <span>Present in AR</span>
                      </button>
                    </div>
                  )}

                  {/* Pure unboxed math handwriting inline in chat, with subtle Pin-to-Canvas action */}
                  {allWidgets
                    .filter((w) => w.type === 'math')
                    .map((w) => (
                      <div key={w.id} className="group/math relative mt-2.5 w-full">
                        {onPinWidgetToCanvas && (
                          <button
                            type="button"
                            onClick={() => onPinWidgetToCanvas(w)}
                            title="Pin drawing onto adaptive canvas"
                            className="absolute top-0 right-0 z-10 flex items-center gap-1 rounded-lg border border-[var(--hud-accent)]/30 bg-[#070E1A]/90 px-2 py-1 font-mono text-[10px] text-[var(--hud-accent)] opacity-0 group-hover/math:opacity-100 hover:bg-[var(--hud-accent)]/14 transition-opacity cursor-pointer"
                          >
                            <ArrowUpRight className="h-2.5 w-2.5" />
                            <span>Pin to canvas</span>
                          </button>
                        )}
                        <SmartUIRenderer widget={w} onAction={onWidgetAction} />
                      </div>
                    ))}

                  {/* Collapsible non-internal tool receipts */}
                  {(() => {
                    const visibleReceipts = (m.toolReceipts ?? []).filter(
                      (r) =>
                        r.tool !== 'render_widget' &&
                        r.tool !== 'render_card' &&
                        r.tool !== 'draw_on_ui' &&
                        r.tool !== 'annotate_ui' &&
                        r.tool !== 'highlight_ui' &&
                        r.tool !== 'point_to_ui'
                    );
                    if (visibleReceipts.length === 0) return null;
                    return (
                      <details className="group mt-2.5 text-[10.5px] font-mono text-[#6F87A1]">
                        <summary className="cursor-pointer select-none hover:text-[var(--hud-accent)] transition-colors flex items-center gap-1.5">
                          <span className="inline-block transition-transform group-open:rotate-90">▸</span>
                          <span>Tool receipts ({visibleReceipts.length})</span>
                        </summary>
                        <div className="mt-1.5 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2 space-y-1">
                          {visibleReceipts.map((r, idx) => (
                            <div key={idx}>
                              <span className={r.ok ? 'text-emerald-400' : 'text-rose-400'}>
                                [{r.ok ? 'ok' : 'err'}]
                              </span>{' '}
                              {r.tool} · {r.summary}
                            </div>
                          ))}
                        </div>
                      </details>
                    );
                  })()}
                </div>
              )}
            </div>
          );
        })}

      {/* Live voice input transcript */}
      {liveInputTranscript && (
        <div className="flex justify-end w-full">
          <div className="max-w-[78%] rounded-2xl border border-[var(--hud-accent)]/25 bg-[#0B1525]/85 backdrop-blur-md px-4 py-2 text-xs italic text-[#D4E6F5]">
            {liveInputTranscript}
          </div>
        </div>
      )}

      {/* Live voice output transcript */}
      {liveOutputTranscript && (
        <div className="flex justify-start w-full">
          <div className="w-full font-sans text-[14.5px] leading-[1.68] text-[#EEF5FD]">
            <ModernAIMessage text={liveOutputTranscript} />
          </div>
        </div>
      )}
    </>
  );

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDraggingOver(true);
      }}
      onDragEnter={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDraggingOver(true);
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        e.stopPropagation();
        // Only disable if we actually left the container
        if (e.currentTarget.contains(e.relatedTarget as Node)) return;
        setIsDraggingOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDraggingOver(false);
        const files = e.dataTransfer.files;
        if (files && files.length > 0 && onAddChatAttachments) {
          onAddChatAttachments(files);
        }
      }}
      className="relative flex h-full w-full flex-col overflow-hidden bg-[#04070D]"
      style={{
        background: `radial-gradient(ellipse 110% 75% at 50% 0%, ${hudAccentSoft} 0%, #04070D 66%, #03050A 100%)`,
      }}
    >
      {/* Drag-and-Drop Overlay */}
      {isDraggingOver && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-[#040914]/92 border-2 border-dashed border-[var(--hud-accent)]/70 backdrop-blur-md animate-in fade-in duration-150 pointer-events-none">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--hud-accent)]/35 bg-[var(--hud-accent)]/15 text-[var(--hud-accent)] mb-3.5">
            <Plus className="h-6 w-6" />
          </div>
          <h3 className="font-display text-lg font-semibold text-[#F0F6FD] tracking-tight">
            Drop files into {theme.label}
          </h3>
          <p className="mt-1 text-xs text-[#8BA4C0]">
            Images, documents, spreadsheets, and source code
          </p>
        </div>
      )}

      {/* Subtle Spatial Dot Matrix */}
      <div
        className="pointer-events-none absolute inset-0 opacity-40"
        style={{
          backgroundImage: `radial-gradient(${hudAccent}18 1px, transparent 1px)`,
          backgroundSize: '28px 28px',
        }}
      />

      {/* Precision Corner Reticles (Home Standby Only) */}
      {!hasConversation && (
        <div className="pointer-events-none absolute inset-4 z-[5]" aria-hidden="true">
          <span style={{ borderColor: `${hudAccent}38` }} className="absolute top-0 left-0 h-4 w-4 border-t border-l rounded-tl-sm" />
          <span style={{ borderColor: `${hudAccent}38` }} className="absolute top-0 right-0 h-4 w-4 border-t border-r rounded-tr-sm" />
          <span style={{ borderColor: `${hudAccent}38` }} className="absolute bottom-0 left-0 h-4 w-4 border-b border-l rounded-bl-sm" />
          <span style={{ borderColor: `${hudAccent}38` }} className="absolute bottom-0 right-0 h-4 w-4 border-b border-r rounded-br-sm" />
        </div>
      )}

      {/* Atmospheric Workbench Glow Arcs (Animated Drift) */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          className="jarvis-aurora-drift absolute -top-32 left-1/2 h-[420px] w-[820px] -translate-x-1/2 rounded-full opacity-65"
          style={{
            background: `radial-gradient(ellipse at center, ${hudAccentSoft} 0%, transparent 72%)`,
          }}
        />
        <div
          className="jarvis-aurora-drift-reverse absolute -right-24 -bottom-44 h-[460px] w-[520px] rounded-full opacity-45"
          style={{
            background: `radial-gradient(circle at 65% 65%, ${hudAccentSoft} 0%, transparent 72%)`,
          }}
        />
        {/* Holographic Stark Fiber-Optic Conduit Lines linking Core to Left & Right Wings */}
        {!hasConversation && !coreOrbitOpen && isVisorActive && (
          <svg
            aria-hidden="true"
            viewBox="0 0 1200 700"
            preserveAspectRatio="none"
            className="hidden lg:block pointer-events-none absolute inset-0 h-full w-full z-[6]"
          >
            {/* Left Wing Upper & Lower Conduits */}
            <path
              d="M 468 232 L 368 232 L 328 202 L 260 202"
              fill="none"
              stroke={hudAccent}
              strokeOpacity={isOverdrive ? 0.36 : 0.2}
              strokeWidth={isOverdrive ? 1.4 : 1}
            />
            <path
              d="M 468 232 L 368 232 L 328 202 L 260 202"
              fill="none"
              stroke={hudAccent}
              strokeOpacity={isOverdrive ? 0.85 : 0.55}
              strokeWidth={isOverdrive ? 1.6 : 1.2}
              className={
                isJarvisSpeaking || isThinking || isOverdrive
                  ? 'jarvis-conduit-dash-fast'
                  : 'jarvis-conduit-dash'
              }
            />
            <path
              d="M 476 266 L 382 266 L 336 336 L 260 336"
              fill="none"
              stroke={hudAccent}
              strokeOpacity={isOverdrive ? 0.28 : 0.14}
              strokeWidth="1"
            />
            <circle cx="328" cy="202" r="2.8" fill={hudAccent} fillOpacity={isOverdrive ? 0.9 : 0.6} />
            <circle cx="336" cy="336" r="2.2" fill={hudAccent} fillOpacity={isOverdrive ? 0.75 : 0.45} />

            {/* Right Wing Upper & Lower Conduits */}
            <path
              d="M 732 232 L 832 232 L 872 202 L 940 202"
              fill="none"
              stroke={hudAccent}
              strokeOpacity={isOverdrive ? 0.36 : 0.2}
              strokeWidth={isOverdrive ? 1.4 : 1}
            />
            <path
              d="M 732 232 L 832 232 L 872 202 L 940 202"
              fill="none"
              stroke={hudAccent}
              strokeOpacity={isOverdrive ? 0.85 : 0.55}
              strokeWidth={isOverdrive ? 1.6 : 1.2}
              className={
                isJarvisSpeaking || isThinking || isOverdrive
                  ? 'jarvis-conduit-dash-fast'
                  : 'jarvis-conduit-dash'
              }
            />
            <path
              d="M 724 266 L 818 266 L 864 336 L 940 336"
              fill="none"
              stroke={hudAccent}
              strokeOpacity={isOverdrive ? 0.28 : 0.14}
              strokeWidth="1"
            />
            <circle cx="872" cy="202" r="2.8" fill={hudAccent} fillOpacity={isOverdrive ? 0.9 : 0.6} />
            <circle cx="864" cy="336" r="2.2" fill={hudAccent} fillOpacity={isOverdrive ? 0.75 : 0.45} />
          </svg>
        )}

        {/* Animated Concentric Tactical HUD Core + 20-Node Orbit centered on JarvisRing orb */}
        {!hasConversation && (
          <>
            <div className="absolute left-1/2 top-[calc(36%-24px)] -translate-x-1/2 -translate-y-1/2 flex items-center justify-center z-[45] pointer-events-none">
              <div className="relative flex h-[340px] w-[340px] items-center justify-center">
                {/* Audio-Reactive / Processing / Overdrive Expanding Shockwave Halo */}
                <motion.div
                  aria-hidden="true"
                  animate={
                    isJarvisSpeaking || isThinking || isOverdrive
                      ? { scale: [0.86, 1.2, 1.28], opacity: [0.62, 0.18, 0] }
                      : { scale: [0.96, 1.04, 0.96], opacity: [0.18, 0.34, 0.18] }
                  }
                  transition={{
                    duration: isJarvisSpeaking || isThinking ? 1.4 : isOverdrive ? 2.1 : 4.0,
                    repeat: Infinity,
                    ease: 'easeOut',
                  }}
                  className="pointer-events-none absolute inset-6 rounded-full border"
                  style={{
                    borderColor: hudAccent,
                    boxShadow: `0 0 34px ${hudAccentGlow}, inset 0 0 26px ${hudAccentSoft}`,
                  }}
                />
                {/* Secondary Offset Shockwave Ring when Speaking / Thinking / Overdrive */}
                {(isJarvisSpeaking || isThinking || isOverdrive) && (
                  <motion.div
                    aria-hidden="true"
                    animate={{ scale: [0.84, 1.26], opacity: [0.46, 0] }}
                    transition={{
                      duration: isJarvisSpeaking || isThinking ? 1.4 : 2.1,
                      delay: 0.65,
                      repeat: Infinity,
                      ease: 'easeOut',
                    }}
                    className="pointer-events-none absolute inset-8 rounded-full border"
                    style={{ borderColor: hudAccent }}
                  />
                )}
                {/* Rotating Conic Radar Sweep */}
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-4 rounded-full transition-opacity duration-300 ${
                    isOverdrive ? 'opacity-45' : 'opacity-30'
                  }`}
                  style={{
                    background: `conic-gradient(from 0deg, transparent 0deg, ${hudAccent} 36deg, transparent 84deg)`,
                    animation: `jarvis-spin-slow ${isThinking || isJarvisSpeaking ? '3.2s' : isOverdrive ? '5.2s' : '8.5s'} linear infinite`,
                    maskImage: 'radial-gradient(circle, transparent 42%, black 66%, transparent 72%)',
                    WebkitMaskImage: 'radial-gradient(circle, transparent 42%, black 66%, transparent 72%)',
                  }}
                />
                <svg viewBox="0 0 400 400" className="pointer-events-none absolute inset-0 h-full w-full">
                  {/* Cardinal Precision Azimuth Brackets + Overdrive Degree Markers */}
                  <g opacity={isOverdrive ? '0.88' : '0.62'}>
                    <line x1="200" y1="8" x2="200" y2="20" stroke={hudAccent} strokeWidth="1.7" />
                    <line x1="200" y1="380" x2="200" y2="392" stroke={hudAccent} strokeWidth="1.7" />
                    <line x1="8" y1="200" x2="20" y2="200" stroke={hudAccent} strokeWidth="1.7" />
                    <line x1="380" y1="200" x2="392" y2="200" stroke={hudAccent} strokeWidth="1.7" />
                    <path d="M 192 13 L 200 8 L 208 13" fill="none" stroke={hudAccent} strokeWidth="1.2" />
                    <path d="M 192 387 L 200 392 L 208 387" fill="none" stroke={hudAccent} strokeWidth="1.2" />
                    {isOverdrive && (
                      <>
                        <text x="200" y="34" textAnchor="middle" fill={hudAccent} fontSize="8" fontFamily="JetBrains Mono, monospace" opacity="0.8">000</text>
                        <text x="366" y="203" textAnchor="middle" fill={hudAccent} fontSize="8" fontFamily="JetBrains Mono, monospace" opacity="0.8">090</text>
                        <text x="200" y="372" textAnchor="middle" fill={hudAccent} fontSize="8" fontFamily="JetBrains Mono, monospace" opacity="0.8">180</text>
                        <text x="34" y="203" textAnchor="middle" fill={hudAccent} fontSize="8" fontFamily="JetBrains Mono, monospace" opacity="0.8">270</text>
                      </>
                    )}
                  </g>
                  <g style={{ transformOrigin: '200px 200px', animation: `jarvis-spin-slow ${isOverdrive ? '36s' : '60s'} linear infinite` }}>
                    {rulerTicks.map((t, idx) => (
                      <line
                        key={idx}
                        x1={t.x1}
                        y1={t.y1}
                        x2={t.x2}
                        y2={t.y2}
                        stroke={hudAccent}
                        strokeOpacity={t.isMajor ? (isOverdrive ? 0.78 : 0.6) : 0.24}
                        strokeWidth={t.isMajor ? 1.5 : 1}
                      />
                    ))}
                  </g>
                  <g style={{ transformOrigin: '200px 200px', animation: `jarvis-spin-slow ${isOverdrive ? '18s' : '32s'} linear infinite` }}>
                    <circle
                      cx="200"
                      cy="200"
                      r="156"
                      fill="none"
                      stroke={hudAccent}
                      strokeOpacity={isOverdrive ? '0.68' : '0.52'}
                      strokeWidth="2"
                      strokeDasharray="68 22 18 22"
                    />
                  </g>
                  <g style={{ transformOrigin: '200px 200px', animation: `jarvis-spin-reverse ${isOverdrive ? '12s' : '20s'} linear infinite` }}>
                    <circle
                      cx="200"
                      cy="200"
                      r="132"
                      fill="none"
                      stroke={hudAccent}
                      strokeOpacity={isOverdrive ? '0.52' : '0.36'}
                      strokeWidth="1.4"
                      strokeDasharray="40 18 10 18"
                    />
                  </g>
                  {/* 3rd High-Precision Inner Gyro Ring */}
                  <g
                    style={{
                      transformOrigin: '200px 200px',
                      animation: `jarvis-spin-slow ${isThinking || isJarvisSpeaking ? '8s' : '15s'} linear infinite`,
                    }}
                  >
                    <circle
                      cx="200"
                      cy="200"
                      r="112"
                      fill="none"
                      stroke={hudAccent}
                      strokeOpacity="0.26"
                      strokeWidth="1"
                      strokeDasharray="24 16 4 16"
                    />
                    <circle cx="200" cy="88" r="2.2" fill={hudAccent} fillOpacity="0.85" />
                    <circle cx="200" cy="312" r="2.2" fill={hudAccent} fillOpacity="0.55" />
                  </g>
                </svg>

                {/* 20-Node Spring-Animated Radial Orbit */}
                <AnimatePresence>
                  {coreOrbitOpen && (
                    <motion.div
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.2 }}
                      className="pointer-events-none absolute inset-0 flex items-center justify-center z-30"
                    >
                      <svg viewBox="-280 -280 560 560" className="absolute h-[560px] w-[560px] overflow-visible">
                        {orbitActions.map((item, idx) => {
                          const angle = (idx / orbitActions.length) * Math.PI * 2 - Math.PI / 2;
                          const x1 = Math.cos(angle) * 124;
                          const y1 = Math.sin(angle) * 124;
                          const x2 = Math.cos(angle) * 188;
                          const y2 = Math.sin(angle) * 188;
                          const isHovered = hoveredOrbitId === item.id;
                          return (
                            <line
                              key={item.id}
                              x1={x1}
                              y1={y1}
                              x2={x2}
                              y2={y2}
                              stroke={hudAccent}
                              strokeOpacity={isHovered ? 0.78 : 0.22}
                              strokeWidth={isHovered ? 1.5 : 1}
                            />
                          );
                        })}
                      </svg>
                      {orbitActions.map((item, idx) => {
                        const Icon = item.icon;
                        const angle = (idx / orbitActions.length) * Math.PI * 2 - Math.PI / 2;
                        const orbitR = 204;
                        const x = Math.cos(angle) * orbitR;
                        const y = Math.sin(angle) * orbitR;
                        const isHovered = hoveredOrbitId === item.id;
                        return (
                          <motion.button
                            key={item.id}
                            type="button"
                            initial={{ x: 0, y: 0, scale: 0.3, opacity: 0 }}
                            animate={{ x, y, scale: 1, opacity: 1 }}
                            exit={{ x: 0, y: 0, scale: 0.3, opacity: 0 }}
                            transition={{ type: 'spring', stiffness: 320, damping: 22, delay: idx * 0.012 }}
                            onMouseEnter={() => {
                              setHoveredOrbitId(item.id);
                              soundFx.play('hud_click');
                            }}
                            onMouseLeave={() => setHoveredOrbitId(null)}
                            onClick={() => {
                              soundFx.play('target_lock');
                              setCoreOrbitOpen(false);
                              item.onClick();
                            }}
                            className="pointer-events-auto group absolute flex flex-col items-center cursor-pointer"
                          >
                            <span
                              style={{
                                borderColor: isHovered ? hudAccent : `${hudAccent}66`,
                                boxShadow: isHovered ? `0 0 20px ${hudAccentGlow}` : `0 0 10px ${hudAccentSoft}`,
                              }}
                              className="flex h-9 w-9 items-center justify-center rounded-full border bg-[#050d17]/95 text-slate-200 group-hover:scale-110 transition-all"
                            >
                              <Icon className="h-3.5 w-3.5" style={{ color: hudAccent }} strokeWidth={1.7} />
                            </span>
                            <span className="mt-0.5 font-mono text-[7.5px] tracking-[0.14em] text-slate-300 group-hover:text-white whitespace-nowrap">
                              {item.label}
                            </span>
                          </motion.button>
                        );
                      })}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>

            {/* Cohesive Floating Core Control Dock */}
            <div
              className={`pointer-events-auto absolute left-1/2 -translate-x-1/2 z-[45] transition-all duration-300 ${
                coreOrbitOpen ? 'top-[calc(36%+234px)]' : 'top-[calc(36%+176px)]'
              }`}
            >
              <div className="jarvis-hud-plate inline-flex items-center gap-0.5 rounded-2xl p-1">
                <button
                  type="button"
                  onClick={() => {
                    soundFx.play('target_lock');
                    onToggleVoiceOrMic();
                  }}
                  style={
                    liveState === 'connected' && !micMuted
                      ? {
                          backgroundColor: hudAccentSoft,
                          color: hudAccent,
                        }
                      : undefined
                  }
                  className="inline-flex h-8 items-center gap-2 rounded-xl px-3.5 text-xs font-medium text-[#EEF5FD] hover:bg-white/[0.06] transition-colors cursor-pointer whitespace-nowrap"
                >
                  {liveState === 'connected' && !micMuted ? (
                    <Mic className="h-3.5 w-3.5" style={{ color: hudAccent }} />
                  ) : (
                    <MicOff className="h-3.5 w-3.5 text-[#8AA2BD]" />
                  )}
                  <span>
                    {isJarvisSpeaking
                      ? 'Speaking'
                      : isThinking
                        ? 'Processing'
                        : liveState === 'connected' && !micMuted
                          ? 'Listening'
                          : 'Voice Standby'}
                  </span>
                </button>

                <span className="mx-0.5 h-4 w-px bg-white/[0.09]" aria-hidden="true" />

                <button
                  type="button"
                  onClick={() => {
                    soundFx.play('repulsor');
                    setCoreOrbitOpen((v) => !v);
                  }}
                  className={`inline-flex h-8 items-center rounded-xl px-3 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    coreOrbitOpen
                      ? 'bg-white/[0.09] text-white'
                      : 'text-[#A2B7CE] hover:bg-white/[0.06] hover:text-white'
                  }`}
                  title="Toggle 20-Node Radial Orbit"
                >
                  {coreOrbitOpen ? 'Close Orbit' : 'Orbit'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    soundFx.play('repulsor');
                    onOpenProtocols?.();
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-xl px-3 text-xs font-medium text-[#A2B7CE] hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                  title="Open Stark Protocol Matrix (Shift+P)"
                >
                  <Layers className="h-3.5 w-3.5" style={{ color: hudAccent }} />
                  <span>Protocols</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    soundFx.play('target_lock');
                    onRunDiagnosticScan?.();
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-xl px-3 text-xs font-medium text-[#A2B7CE] hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                  title="Run Live System Diagnostic Sweep (Shift+S)"
                >
                  <ShieldCheck className="h-3.5 w-3.5" style={{ color: hudAccent }} />
                  <span>Scan</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    soundFx.play(isOverdrive ? 'hud_click' : 'repulsor');
                    if (onCycleVisorIntensity) onCycleVisorIntensity();
                    else onToggleVisor?.();
                  }}
                  style={
                    isVisorActive
                      ? {
                          backgroundColor: isOverdrive ? `${hudAccent}2b` : hudAccentSoft,
                          color: hudAccent,
                          boxShadow: isOverdrive ? `0 0 16px -4px ${hudAccentGlow}` : undefined,
                        }
                      : undefined
                  }
                  className={`inline-flex h-8 items-center gap-1.5 rounded-xl px-3 text-xs font-medium transition-all cursor-pointer whitespace-nowrap ${
                    isVisorActive
                      ? ''
                      : 'text-[#A2B7CE] hover:bg-white/[0.06] hover:text-white'
                  }`}
                  title="Cycle Visor Mode: Standard → Overdrive → Off"
                >
                  {isOverdrive ? (
                    <Flame className="h-3.5 w-3.5" />
                  ) : isVisorActive ? (
                    <Eye className="h-3.5 w-3.5" />
                  ) : (
                    <EyeOff className="h-3.5 w-3.5" />
                  )}
                  <span>{isOverdrive ? 'Overdrive' : isVisorActive ? 'Visor' : 'Visor Off'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    soundFx.play('hud_click');
                    onOpenWidgetCreator?.();
                  }}
                  className="inline-flex h-8 items-center gap-1 rounded-xl px-3 text-xs font-medium text-[#A2B7CE] hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                  title="Create a custom persistent HUD widget"
                >
                  <Plus className="h-3.5 w-3.5" style={{ color: hudAccent }} />
                  <span>Widget</span>
                </button>

                <span className="mx-0.5 h-4 w-px bg-white/[0.09]" aria-hidden="true" />

                <button
                  type="button"
                  onClick={() => {
                    soundFx.play('repulsor');
                    onTogglePersona?.();
                  }}
                  style={{ color: hudAccent }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-xl px-3 font-mono text-[11px] font-medium tracking-wider hover:bg-white/[0.06] transition-colors cursor-pointer whitespace-nowrap"
                  title="Switch HUD Theme (J.A.R.V.I.S. / F.R.I.D.A.Y. / U.L.T.R.O.N. / E.D.I.T.H.)"
                >
                  <Zap className="h-3 w-3" />
                  <span>{theme.label}</span>
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* ========================================================================= */}
      {/* ONE UNIFIED CANVAS-LIKE CHAT WORKSPACE (ZERO BOXES, ZERO SPLIT BORDERS)    */}
      {/* ========================================================================= */}
      <div
        className="relative z-10 flex min-h-0 flex-1 flex-col items-center justify-between w-full pt-2 pb-2 transition-all duration-300"
      >
        {/* Empty Screen Flex Spacer to keep the bottom input bar grounded */}
        {!hasConversation && <div className="flex-1 w-full pointer-events-none" />}

          {/* Empty Screen: Left Signal Activity + Clock + Executive Sitrep (3D Helmet Perspective) */}
          <AnimatePresence>
            {!hasConversation && (
              <motion.div
                key="home-left-hud-wing"
                initial={{ opacity: 0, x: -32, scale: 0.94, rotateY: 14 }}
                animate={{
                  opacity: coreOrbitOpen ? 0.16 : 1,
                  x: 0,
                  scale: coreOrbitOpen ? 0.97 : 1,
                  rotateY: isOverdrive ? 9 : isVisorActive ? 5 : 0,
                }}
                exit={{ opacity: 0, x: -26, scale: 0.94, rotateY: 10 }}
                transition={HUD_SPRING_WING}
                style={{ transformPerspective: 1100, transformOrigin: 'left center' }}
                className="hidden lg:flex absolute left-6 xl:left-9 top-[43%] -translate-y-1/2 w-[232px] xl:w-[276px] flex-col gap-3.5 z-10"
              >
              {/* Live Signal Waveform Card */}
              <div className="jarvis-hud-plate rounded-2xl p-4">
                <div className="mb-2.5 flex items-center justify-between font-mono text-[10.5px] text-[#7F96B1] tabular-nums">
                  <span>
                    In{' '}
                    <span className="text-[#E6F0FA] font-medium">
                      {(0.4 + (wavePoints[wavePoints.length - 1] ?? 0.3) * 1.6).toFixed(1)} MB/s
                    </span>
                  </span>
                  <span>
                    Out{' '}
                    <span className="text-[#E6F0FA] font-medium">
                      {(0.2 + Math.max(getOutputLevel(), getInputLevel()) * 1.4).toFixed(1)} MB/s
                    </span>
                  </span>
                </div>
                <div className="relative h-20 w-full overflow-hidden rounded-xl border border-white/[0.06] bg-[#040811]">
                  <svg viewBox="0 0 240 84" className="h-full w-full">
                    <defs>
                      <linearGradient id="homeWaveFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={hudAccent} stopOpacity="0.28" />
                        <stop offset="100%" stopColor={hudAccent} stopOpacity="0.01" />
                      </linearGradient>
                    </defs>
                    {[20, 42, 64].map((y) => (
                      <line key={y} x1="0" y1={y} x2="240" y2={y} stroke="rgba(255,255,255,0.04)" strokeWidth="1" />
                    ))}
                    {(() => {
                      const pts = wavePoints
                        .map((v, i) => `${((i / (wavePoints.length - 1)) * 240).toFixed(1)},${(78 - v * 62).toFixed(1)}`)
                        .join(' ');
                      const lastY = 78 - (wavePoints[wavePoints.length - 1] ?? 0.35) * 62;
                      return (
                        <>
                          <polygon points={`0,84 ${pts} 240,84`} fill="url(#homeWaveFill)" />
                          <polyline points={pts} fill="none" stroke={hudAccent} strokeWidth="1.6" strokeLinejoin="round" />
                          <circle cx="240" cy={lastY} r="2.6" fill={hudAccent} />
                        </>
                      );
                    })()}
                  </svg>
                </div>
              </div>

              {/* Clean Digital Clock + Date */}
              <div className="px-1 py-0.5">
                <div className="flex items-baseline font-display tabular-nums tracking-tight text-[#F3F8FE]">
                  <span className="text-[46px] font-light leading-none">
                    {String(hudNow.getHours()).padStart(2, '0')}
                  </span>
                  <span className="mx-0.5 text-[42px] font-light leading-none opacity-75" style={{ color: hudAccent }}>
                    :
                  </span>
                  <span className="text-[46px] font-light leading-none">
                    {String(hudNow.getMinutes()).padStart(2, '0')}
                  </span>
                  <span style={{ color: hudAccent }} className="ml-2 font-mono text-xs font-medium opacity-85">
                    {String(hudNow.getSeconds()).padStart(2, '0')}
                  </span>
                </div>
                <div className="mt-1.5 text-xs font-medium text-[#7F96B1]">
                  {hudNow.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}
                </div>
              </div>

              {/* Executive Sitrep Action Card */}
              <button
                type="button"
                onClick={() =>
                  onSubmitTypedMessage(
                    'Jarvis, give me an ambient lab SITREP on my active projects, hardware blockers, and system readiness.'
                  )
                }
                className="jarvis-hud-plate group flex items-center justify-between rounded-2xl px-4 py-3 text-left transition-all cursor-pointer"
              >
                <div>
                  <div className="font-display text-xs font-semibold text-[#EEF5FD] group-hover:text-white">
                    Executive Sitrep
                  </div>
                  <div className="mt-0.5 font-mono text-[10.5px] text-[#7D94AF] tabular-nums">
                    {vaultItems.length} notes · {pendingTasks.length} directives
                  </div>
                </div>
                <div
                  className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.03] group-hover:bg-[var(--hud-accent)]/12 transition-colors"
                >
                  <Volume2 className="h-3.5 w-3.5 shrink-0" style={{ color: hudAccent }} />
                </div>
              </button>

              {/* Live Now Playing Card (shown whenever music/video is loaded) */}
              <AnimatePresence>
                {media.currentTrack && (
                  <motion.div
                    key="home-now-playing"
                    initial={{ opacity: 0, y: 14, scale: 0.93 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 10, scale: 0.94 }}
                    transition={HUD_SPRING_PANEL}
                    className="jarvis-hud-plate relative flex flex-col rounded-2xl p-4 origin-top"
                  >
                  <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/[0.07]">
                    <div className="flex items-center gap-2">
                      <JarvisMusicVisualizerPill isPlaying={media.isPlaying} variant="inline" />
                      <span className="text-[11px] font-medium" style={{ color: hudAccent }}>
                        {media.isPlaying ? 'Now Playing' : 'Paused'}
                      </span>
                    </div>
                    <span className="font-mono text-[10px] text-[#7A94B0]">
                      {media.currentTrack.isVideo ? 'Video' : 'Audio'}
                    </span>
                  </div>

                  <div className="mt-3 flex items-center gap-3">
                    {media.currentTrack.albumArt ? (
                      <img
                        src={media.currentTrack.albumArt}
                        alt={media.currentTrack.title}
                        className="h-11 w-11 rounded-xl object-cover border border-white/[0.1] shrink-0"
                      />
                    ) : (
                      <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--hud-accent)]/25 bg-[var(--hud-accent)]/10 text-[var(--hud-accent)] shrink-0">
                        <Music className="h-5 w-5" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-semibold text-[#EEF4FC]">
                        {media.currentTrack.title}
                      </div>
                      <div className="truncate text-[11px] text-[#7D94AF] mt-0.5">
                        {media.currentTrack.artist}
                      </div>
                    </div>
                  </div>

                  {/* Live Progress Bar */}
                  <div className="mt-3 space-y-1">
                    <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.08]">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          backgroundColor: hudAccent,
                          width: `${Math.min(
                            100,
                            Math.max(
                              0,
                              (media.positionMs / Math.max(1, media.currentTrack.durationMs)) * 100
                            )
                          )}%`,
                        }}
                      />
                    </div>
                    <div className="flex justify-between font-mono text-[9.5px] text-[#6E85A0] tabular-nums">
                      <span>{formatMmSs(media.positionMs)}</span>
                      <span>{formatMmSs(media.currentTrack.durationMs)}</span>
                    </div>
                  </div>

                  {/* Quick Playback Controls */}
                  <div className="mt-2.5 flex items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => void mediaControl.prevTrack()}
                      title="Previous Track"
                      className="rounded-lg border border-white/[0.08] bg-white/[0.03] p-1.5 text-[#9CB4CE] hover:border-white/[0.18] hover:text-white transition-colors cursor-pointer"
                    >
                      <SkipBack className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => mediaControl.togglePlay()}
                      title={media.isPlaying ? 'Pause' : 'Play'}
                      style={{ backgroundColor: hudAccent }}
                      className="rounded-xl p-2 text-[#04070D] hover:brightness-110 transition-all cursor-pointer"
                    >
                      {media.isPlaying ? (
                        <Pause className="h-3.5 w-3.5" />
                      ) : (
                        <Play className="h-3.5 w-3.5 fill-current" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void mediaControl.nextTrack()}
                      title="Next Track"
                      className="rounded-lg border border-white/[0.08] bg-white/[0.03] p-1.5 text-[#9CB4CE] hover:border-white/[0.18] hover:text-white transition-colors cursor-pointer"
                    >
                      <SkipForward className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
            )}
          </AnimatePresence>

          {/* Empty Screen: Right Holographic World Map Wing (3D Helmet Perspective) */}
          <AnimatePresence>
            {!hasConversation && (
              <motion.div
                key="home-right-hud-wing"
                initial={{ opacity: 0, x: 32, scale: 0.94, rotateY: -14 }}
                animate={{
                  opacity: coreOrbitOpen ? 0.16 : 1,
                  x: 0,
                  scale: coreOrbitOpen ? 0.97 : 1,
                  rotateY: isOverdrive ? -9 : isVisorActive ? -5 : 0,
                }}
                exit={{ opacity: 0, x: 26, scale: 0.94, rotateY: -10 }}
                transition={{ ...HUD_SPRING_WING, delay: 0.04 }}
                style={{ transformPerspective: 1100, transformOrigin: 'right center' }}
                className="hidden lg:flex absolute right-6 xl:right-9 top-[43%] -translate-y-1/2 w-[238px] xl:w-[288px] flex-col gap-3.5 z-10"
              >
                {/* Real D3 + TopoJSON Holographic World Map */}
                <HolographicWorldMap
                  persona={persona}
                  compact
                  onExpand={() => setMapExpanded(true)}
                />
              </motion.div>
            )}
          </AnimatePresence>

          {/* Full-Size Expanded Holographic World Map Modal */}
          <AnimatePresence>
            {mapExpanded && (
              <motion.div
                key="expanded-world-map-backdrop"
                {...hudBackdropMotion}
                onClick={() => setMapExpanded(false)}
                className="fixed inset-0 z-[95] flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
              >
                <motion.div
                  {...hudModalMotion}
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-4xl origin-center"
                >
                  <HolographicWorldMap
                    persona={persona}
                    onClose={() => setMapExpanded(false)}
                  />
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Top-Docked Orb when chat or canvas is active */}
          {hasConversation && (
            <div className="shrink-0 flex flex-col items-center pt-2 pb-1 z-20">
              {/* Invisible spacer so top-docked JarvisRing sits cleanly above chat + canvas */}
              <div
                className="h-14 w-14 flex items-center justify-center cursor-pointer"
                onClick={onRingClick}
              />
            </div>
          )}

          {/* Adaptive Chat + Multi-Drawing Spatial Canvas */}
          <div
            className={`min-h-0 flex-1 w-full flex ${
              hasConversation
                ? hasCanvasWidgets
                  ? 'flex-col md:flex-row'
                  : 'flex-col'
                : 'flex-col'
            }`}
          >
            {/* Chat Column: Full edge-to-edge when canvas is empty; adapts organically alongside unboxed drawings */}
            <div
              className={`flex flex-col min-h-0 transition-all duration-300 ${
                hasConversation
                  ? hasCanvasWidgets
                    ? 'order-2 md:order-1 flex-1 md:flex-none md:w-[37%] md:min-w-[300px] lg:min-w-[350px] md:max-w-[440px]'
                    : 'flex-1 w-full'
                  : 'w-full mt-auto'
              }`}
            >
              {hasConversation && (
                <div
                  ref={threadRef}
                  className={`chat-scroll-area relative flex-1 w-full overflow-y-auto pt-4 pb-6 ${
                    hasCanvasWidgets ? 'px-5 sm:px-6' : 'px-5 sm:px-8'
                  }`}
                >
                  <div className={`space-y-6 ${hasCanvasWidgets ? 'w-full' : 'mx-auto w-full max-w-[820px]'}`}>
                    {renderChatMessages()}
                  </div>
                </div>
              )}

              {/* Quick-Launch Starter Actions on Empty Home Stage */}
              {!hasConversation && (
                <div className="w-full flex flex-wrap items-center justify-center gap-2 px-6 pb-3">
                  {[
                    {
                      label: 'Deep Research',
                      icon: Sparkles,
                      prompt: 'Deep research the biggest AI and hardware breakthroughs right now',
                    },
                    {
                      label: 'Best Deal Finder',
                      icon: Tag,
                      prompt: 'Find the best current price on AirPods Pro 3',
                    },
                    {
                      label: 'Live News & Markets',
                      icon: TrendingUp,
                      prompt: 'Give me my live news briefing and check AAPL, NVDA, and BTC',
                    },
                    {
                      label: 'Compare Options',
                      icon: ArrowUpRight,
                      prompt: 'Compare MacBook Pro M4 vs ThinkPad X1 Carbon',
                    },
                    {
                      label: 'RC Filter Sim',
                      icon: Cpu,
                      prompt: 'Simulate an RC low-pass filter circuit with 1k ohm and 100nF',
                    },
                  ].map((chip, idx) => {
                    const ChipIcon = chip.icon;
                    return (
                      <button
                        key={chip.label}
                        type="button"
                        onClick={() => {
                          soundFx.play('hud_click');
                          onSubmitTypedMessage(chip.prompt);
                        }}
                        style={{ animationDelay: `${idx * 45}ms` }}
                        className="jarvis-chip-enter inline-flex items-center gap-2 rounded-xl border border-white/[0.08] bg-[#080F1C]/80 px-3.5 py-2 text-xs font-medium text-[#AEC3DA] hover:border-[var(--hud-accent)]/45 hover:bg-white/[0.05] hover:text-white active:scale-[0.98] transition-all duration-150 cursor-pointer backdrop-blur-xl whitespace-nowrap"
                      >
                        <ChipIcon className="h-3.5 w-3.5 text-[var(--hud-accent)] shrink-0" />
                        <span>{chip.label}</span>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => {
                      soundFx.play('target_lock');
                      setBarehandsActive(true);
                    }}
                    className="jarvis-chip-enter inline-flex items-center gap-2 rounded-xl border border-[var(--hud-accent)]/30 bg-[var(--hud-accent)]/10 px-3.5 py-2 text-xs font-medium text-[var(--hud-accent)] hover:border-[var(--hud-accent)]/60 hover:bg-[var(--hud-accent)]/18 hover:text-white active:scale-[0.98] transition-all duration-150 cursor-pointer backdrop-blur-xl whitespace-nowrap"
                  >
                    <Hand className="h-3.5 w-3.5 shrink-0" />
                    <span>Barehands AR</span>
                  </button>
                </div>
              )}

              {/* Bottom Floating Command Bar */}
              <div
                className={`relative z-20 w-full flex justify-center pt-1 pb-5 sm:pb-6 ${
                  hasCanvasWidgets ? 'px-4 sm:px-5' : 'px-6 sm:px-10 lg:px-16'
                }`}
              >
                <CommandBar
                  liveState={liveState}
                  isJarvisSpeaking={isJarvisSpeaking}
                  micMuted={micMuted}
                  isChatBusy={isChatBusy}
                  isThinking={isThinking}
                  personaLabel={theme.label}
                  onToggleVoiceOrMic={onToggleVoiceOrMic}
                  onInterrupt={onInterrupt}
                  onSubmit={onSubmitTypedMessage}
                  attachments={chatAttachments}
                  onRemoveAttachment={onRemoveChatAttachment}
                  onAddAttachments={onAddChatAttachments}
                />
              </div>
            </div>

            {/* Adaptive Multi-Drawing Canvas — opens side-by-side without blocking chat, sized per drawing */}
            {hasCanvasWidgets && (
              <div className="order-1 md:order-2 h-[48%] md:h-full md:flex-1 min-h-0 min-w-0">
                <AdaptiveDrawingCanvas
                  widgets={canvasWidgets}
                  onAction={onWidgetAction}
                  onDismissWidget={(id) => onDismissCanvasWidget?.(id)}
                  onClearAll={() => onClearCanvasWidgets?.()}
                />
              </div>
            )}
          </div>
      </div>

    </div>
  );
}
