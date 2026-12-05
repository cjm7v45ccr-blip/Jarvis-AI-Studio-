import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  AudioLines,
  Box,
  Calendar,
  CheckSquare,
  Code2,
  Cpu,
  Disc3,
  Film,
  Folder,
  Globe,
  Hand,
  Home,
  LayoutGrid,
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  MoonStar,
  Music,
  Network,
  Newspaper,
  Printer,
  Send,
  Settings,
  Sparkles,
  Terminal,
  X,
  Zap,
} from 'lucide-react';
import type {
  AgentRunState,
  ChatMessage,
  LiveConnectionState,
} from '../types/jarvis';
import type { HudPersona } from './ArcReactorRadialMenu';
import { soundFx } from '../engine/soundFx';

interface TelemetryData {
  ok: boolean;
  hostname: string;
  platform: string;
  arch: string;
  cpuCores: number;
  cpuPercent: number;
  memTotalGb: number;
  memUsedGb: number;
  memPercent: number;
  diskFreeGb?: number;
  diskUsedPercent?: number;
  processCount?: number;
  uptimeSec: number;
}

interface TacticalHudStageProps {
  persona: HudPersona;
  liveState: LiveConnectionState;
  isJarvisSpeaking: boolean;
  isThinking: boolean;
  micMuted: boolean;
  liveInputTranscript: string;
  liveOutputTranscript: string;
  messages: ChatMessage[];
  agentRuns: AgentRunState[];
  getOutputLevel: () => number;
  getInputLevel: () => number;
  onToggleVoiceOrMic: () => void;
  onSubmitPrompt: (text: string) => void;
  onOpenRadialMenu: () => void;
  onOpenSettings: () => void;
  onExitHud: () => void;
  onLockHud: () => void;
  onNavigateView: (
    view: 'home' | 'galaxy' | 'workshop' | 'code' | 'hardware' | 'vault' | 'agent' | 'settings'
  ) => void;
  onToggleAmbient: () => void;
  onTogglePersona: () => void;
  onOpenPlaylistVault: () => void;
  onOpenBarehands: () => void;
}

function SegmentedBar({
  percent,
  accent,
  segments = 30,
}: {
  percent: number;
  accent: string;
  segments?: number;
}) {
  const filledCount = Math.round((Math.max(0, Math.min(100, percent)) / 100) * segments);
  return (
    <div className="flex items-center gap-[2.5px]">
      {Array.from({ length: segments }).map((_, idx) => {
        const active = idx < filledCount;
        return (
          <span
            key={idx}
            style={{
              backgroundColor: active ? accent : 'rgba(255,255,255,0.07)',
              boxShadow: active ? `0 0 6px ${accent}77` : undefined,
            }}
            className="h-[6px] flex-1 rounded-[1px] transition-all duration-300"
          />
        );
      })}
    </div>
  );
}

function formatUptimeShort(sec: number): string {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  if (d > 0) return `${d}d ${h}h`;
  const m = Math.floor((sec % 3600) / 60);
  return `${h}h ${m}m`;
}

export function TacticalHudStage({
  persona,
  liveState,
  isJarvisSpeaking,
  isThinking,
  micMuted,
  liveInputTranscript,
  liveOutputTranscript,
  messages,
  agentRuns,
  getOutputLevel,
  getInputLevel,
  onToggleVoiceOrMic,
  onSubmitPrompt,
  onOpenRadialMenu,
  onOpenSettings,
  onExitHud,
  onLockHud,
  onNavigateView,
  onToggleAmbient,
  onTogglePersona,
  onOpenPlaylistVault,
  onOpenBarehands,
}: TacticalHudStageProps) {
  const [now, setNow] = useState(() => new Date());
  const [telemetry, setTelemetry] = useState<TelemetryData | null>(null);
  const [wavePoints, setWavePoints] = useState<number[]>(() =>
    Array.from({ length: 36 }, (_, i) => 0.32 + Math.sin(i * 0.45) * 0.16)
  );
  const [audioPulse, setAudioPulse] = useState(0);
  const [traceOpen, setTraceOpen] = useState(false);
  const [traceFilter, setTraceFilter] = useState<'all' | 'said' | 'tools' | 'agent'>('all');
  const [traceQuery, setTraceQuery] = useState('');
  const [promptInput, setPromptInput] = useState('');
  const [coreOrbitOpen, setCoreOrbitOpen] = useState(false);
  const [hoveredOrbitId, setHoveredOrbitId] = useState<string | null>(null);
  const traceEndRef = useRef<HTMLDivElement | null>(null);

  const isFriday = persona === 'friday';
  const accent = isFriday ? '#f59e0b' : '#38d9f5';
  const accentSoft = isFriday ? 'rgba(245, 158, 11, 0.16)' : 'rgba(56, 217, 245, 0.16)';
  const accentGlow = isFriday ? 'rgba(251, 191, 36, 0.55)' : 'rgba(56, 217, 245, 0.55)';

  // Live clock
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Poll OS telemetry
  useEffect(() => {
    let active = true;
    const poll = async () => {
      try {
        const res = await fetch('/api/system/telemetry');
        if (!res.ok) return;
        const json = (await res.json()) as TelemetryData;
        if (active && json.ok) setTelemetry(json);
      } catch {
        // ignore
      }
    };
    void poll();
    const id = window.setInterval(() => void poll(), 2000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, []);

  // Live audio + telemetry waveform animation
  useEffect(() => {
    let raf = 0;
    let lastWavePush = 0;
    const tick = (t: number) => {
      const lvl = Math.max(getOutputLevel(), getInputLevel());
      setAudioPulse(lvl);
      if (t - lastWavePush > 130) {
        lastWavePush = t;
        const cpuFactor = (telemetry?.cpuPercent ?? 24) / 100;
        const nextVal = Math.max(
          0.12,
          Math.min(0.92, 0.25 + cpuFactor * 0.28 + lvl * 0.55 + (Math.random() - 0.5) * 0.26)
        );
        setWavePoints((prev) => [...prev.slice(1), nextVal]);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [getInputLevel, getOutputLevel, telemetry?.cpuPercent]);

  const hoursStr = String(now.getHours()).padStart(2, '0');
  const minsStr = String(now.getMinutes()).padStart(2, '0');
  const secStr = String(now.getSeconds()).padStart(2, '0');
  const dateFull = now
    .toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })
    .toUpperCase();
  const topTimestamp = `${now
    .toLocaleDateString([], { weekday: 'short', month: 'short', day: '2-digit' })
    .toUpperCase()}   ${hoursStr}:${minsStr}:${secStr}`;

  const statusLabel = isJarvisSpeaking
    ? 'SPEAKING'
    : isThinking
      ? 'PROCESSING'
      : liveState === 'connected' && !micMuted
        ? 'LISTENING'
        : liveState === 'connecting'
          ? 'CONNECTING'
          : 'STANDBY';

  const statusSub =
    statusLabel === 'LISTENING'
      ? 'LISTENING · TAP TO END'
      : statusLabel === 'SPEAKING'
        ? 'VOICE OUTPUT ACTIVE · TAP TO INTERRUPT'
        : statusLabel === 'CONNECTING'
          ? 'INITIALIZING VOICE PIPELINE...'
          : 'VOICE STANDBY · TAP TO ACTIVATE';

  const inRate = (0.4 + (wavePoints[wavePoints.length - 1] ?? 0.3) * 1.6).toFixed(1);
  const outRate = (0.2 + audioPulse * 1.4).toFixed(1);

  const traceEntries = useMemo(() => {
    const entries: Array<{
      id: string;
      time: string;
      tag: string;
      kind: 'said' | 'tools' | 'agent';
      text: string;
    }> = [];
    for (const m of messages.slice(-24)) {
      const ts = new Date(m.timestamp).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      });
      entries.push({
        id: m.id,
        time: ts,
        tag: m.role === 'user' ? 'USER' : isFriday ? 'F.R.I.D.A.Y' : 'J.A.R.V.I.S',
        kind: 'said',
        text: m.text,
      });
      if (m.toolReceipts) {
        for (const r of m.toolReceipts) {
          entries.push({
            id: `${m.id}_${r.tool}`,
            time: ts,
            tag: 'TOOL',
            kind: 'tools',
            text: `${r.tool}: ${r.summary}`,
          });
        }
      }
    }
    for (const run of agentRuns.slice(-8)) {
      entries.push({
        id: run.id,
        time: '--:--:--',
        tag: 'AGENT',
        kind: 'agent',
        text: `[${run.status.toUpperCase()}] ${run.goal}`,
      });
    }
    return entries.filter((e) => {
      if (traceFilter !== 'all' && e.kind !== traceFilter) return false;
      if (traceQuery.trim()) {
        const q = traceQuery.toLowerCase();
        return e.text.toLowerCase().includes(q) || e.tag.toLowerCase().includes(q);
      }
      return true;
    });
  }, [agentRuns, isFriday, messages, traceFilter, traceQuery]);

  useEffect(() => {
    if (traceOpen) {
      traceEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [traceEntries.length, traceOpen]);

  const orbitActions = useMemo(
    () => [
      { id: 'message', label: 'MESSAGE', icon: MessageSquare, onClick: () => onExitHud() },
      { id: 'memory', label: 'MEMORY', icon: Network, onClick: () => onNavigateView('galaxy') },
      { id: 'projects', label: 'PROJECTS', icon: Folder, onClick: () => onNavigateView('vault') },
      { id: 'news', label: 'NEWS', icon: Newspaper, onClick: () => onSubmitPrompt('Give me the latest news briefing') },
      { id: 'map', label: 'MAP', icon: Globe, onClick: () => onSubmitPrompt('Show my current weather and local briefing') },
      { id: 'calendar', label: 'CALENDAR', icon: Calendar, onClick: () => onSubmitPrompt('Check my daily schedule and briefing') },
      { id: 'smarthome', label: 'SMART HOME', icon: Home, onClick: () => onNavigateView('hardware') },
      { id: 'printers', label: 'PRINTERS', icon: Printer, onClick: () => onNavigateView('settings') },
      { id: 'music', label: 'MUSIC', icon: Music, onClick: () => onOpenPlaylistVault() },
      { id: 'fabrication', label: 'FABRICATION', icon: Box, onClick: () => onNavigateView('workshop') },
      { id: 'code', label: 'CODE LAB', icon: Code2, onClick: () => onNavigateView('code') },
      { id: 'audiolab', label: 'AUDIO LAB', icon: AudioLines, onClick: () => onToggleVoiceOrMic() },
      { id: 'automations', label: 'AUTOMATIONS', icon: CheckSquare, onClick: () => onNavigateView('agent') },
      { id: 'youtube', label: 'YOUTUBE', icon: Film, onClick: () => onSubmitPrompt('Search YouTube for trending tech videos') },
      { id: 'devices', label: 'DEVICES', icon: Cpu, onClick: () => onNavigateView('hardware') },
      { id: 'skills', label: 'PERSONA', icon: Zap, onClick: () => onTogglePersona() },
      { id: 'barehands', label: 'BAREHANDS', icon: Hand, onClick: () => onOpenBarehands() },
      { id: 'radial', label: 'FULL MENU', icon: Sparkles, onClick: () => onOpenRadialMenu() },
      { id: 'lock', label: 'LOCK', icon: Lock, onClick: () => onLockHud() },
      { id: 'ambient', label: 'AMBIENT', icon: MoonStar, onClick: () => onToggleAmbient() },
    ],
    [
      onExitHud,
      onLockHud,
      onNavigateView,
      onOpenBarehands,
      onOpenPlaylistVault,
      onOpenRadialMenu,
      onSubmitPrompt,
      onToggleAmbient,
      onTogglePersona,
      onToggleVoiceOrMic,
    ]
  );

  // 60 degree ruler ticks around the outer Arc Reactor ring
  const rulerTicks = useMemo(() => {
    return Array.from({ length: 60 }).map((_, i) => {
      const deg = i * 6;
      const rad = (deg * Math.PI) / 180;
      const isMajor = i % 5 === 0;
      const r1 = isMajor ? 174 : 178;
      const r2 = 184;
      return {
        x1: 200 + Math.cos(rad) * r1,
        y1: 200 + Math.sin(rad) * r1,
        x2: 200 + Math.cos(rad) * r2,
        y2: 200 + Math.sin(rad) * r2,
        isMajor,
      };
    });
  }, []);

  const wavePolyline = wavePoints
    .map((v, i) => {
      const x = (i / (wavePoints.length - 1)) * 240;
      const y = 78 - v * 62;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const wavePolygon = `0,84 ${wavePolyline} 240,84`;
  const lastWaveY = 78 - (wavePoints[wavePoints.length - 1] ?? 0.35) * 62;

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#02050a] text-[#ECF2FA] select-none">
      {/* Deep Radial Atmosphere + Subtle Micro Dot Matrix */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(circle at 50% 48%, ${accentSoft} 0%, rgba(4, 14, 28, 0.55) 36%, #02050a 78%)`,
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.09]"
        style={{
          backgroundImage: `radial-gradient(${accent} 1px, transparent 1px)`,
          backgroundSize: '32px 32px',
        }}
      />

      {/* Outer Chamfered Tactical HUD Frame with Corner Diagonal Hash Marks */}
      <div className="pointer-events-none absolute inset-2 sm:inset-3.5">
        <svg viewBox="0 0 1200 720" preserveAspectRatio="none" className="h-full w-full">
          <polyline
            points="24,8 178,8 196,24 1004,24 1022,8 1176,8 1192,24 1192,696 1176,712 1022,712 1004,696 196,696 178,712 24,712 8,696 8,24 24,8"
            fill="none"
            stroke={accent}
            strokeOpacity="0.48"
            strokeWidth="1.35"
          />
          <polyline
            points="32,16 172,16 190,32 1010,32 1028,16 1168,16"
            fill="none"
            stroke={accent}
            strokeOpacity="0.16"
            strokeWidth="1"
          />
          {/* Bottom Corner Diagonal Hash Marks */}
          {[0, 1, 2, 3, 4].map((i) => (
            <g key={i} stroke={accent} strokeOpacity="0.45" strokeWidth="1.2">
              <line x1={38 + i * 7} y1="704" x2={44 + i * 7} y2="710" />
              <line x1={1162 - i * 7} y1="704" x2={1156 - i * 7} y2="710" />
            </g>
          ))}
        </svg>
      </div>

      {/* Top HUD Bar */}
      <div className="relative z-20 flex items-center justify-between px-8 pt-4 sm:px-10">
        <div className="flex items-center gap-3">
          <span
            style={{ color: accent, textShadow: `0 0 12px ${accentGlow}` }}
            className="font-mono text-xs font-semibold tracking-[0.3em]"
          >
            {isFriday ? 'F.R.I.D.A.Y' : 'J.A.R.V.I.S'}
          </span>
          <button
            type="button"
            onClick={onExitHud}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.1] bg-white/[0.03] px-2.5 py-0.5 font-mono text-[10px] text-slate-300 hover:border-white/25 hover:text-white transition-colors cursor-pointer"
            title="Switch to full Workspace & Chat view"
          >
            <LayoutGrid className="h-3 w-3" style={{ color: accent }} />
            <span>Workspace</span>
          </button>
        </div>

        {/* Center Status Pill */}
        <div
          style={{ borderColor: `${accent}33` }}
          className="hidden md:flex items-center gap-2 rounded-full border bg-[#06101c]/90 px-4 py-1 font-mono text-[10px] tracking-[0.2em] text-slate-300 shadow-[0_0_20px_rgba(0,0,0,0.5)]"
        >
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{
              backgroundColor: liveState === 'connected' ? '#34d399' : accent,
              boxShadow: `0 0 8px ${accent}`,
            }}
          />
          <span>NEURAL CORE ONLINE · BYOK READY</span>
        </div>

        {/* Top Right Controls & Timestamp */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              soundFx.play('hud_click');
              setTraceOpen((v) => !v);
            }}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider transition-colors cursor-pointer ${
              traceOpen
                ? 'border-[#38d9f5]/50 bg-[#38d9f5]/15 text-white'
                : 'border-white/[0.08] bg-white/[0.03] text-slate-300 hover:border-white/25'
            }`}
          >
            <Terminal className="h-3 w-3" style={{ color: accent }} />
            <span>Trace</span>
          </button>
          <button
            type="button"
            onClick={onLockHud}
            className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-1 font-mono text-[10px] text-slate-300 hover:border-rose-400/40 hover:text-rose-200 transition-colors cursor-pointer"
            title="Lock HUD (Alt+L)"
          >
            <Lock className="h-3 w-3" />
          </button>
          <span className="hidden sm:inline font-mono text-[11px] tracking-wider text-slate-400">
            {topTimestamp}
          </span>
        </div>
      </div>

      {/* Main 3-Column Tactical Layout */}
      <div className="relative z-10 grid h-[calc(100%-116px)] grid-cols-1 lg:grid-cols-[276px_1fr_306px] items-center gap-4 px-7 sm:px-10 py-3">
        {/* LEFT COLUMN: Waveform Graph + Digital Clock */}
        <motion.div
          initial={{ opacity: 0, x: -18 }}
          animate={{ opacity: coreOrbitOpen ? 0.22 : 1, x: 0 }}
          transition={{ duration: 0.35 }}
          className="hidden lg:flex flex-col justify-between h-full py-6"
        >
          {/* Top-Left Waveform Card */}
          <div
            style={{ borderColor: `${accent}30` }}
            className="rounded-xl border bg-[#050d17]/80 p-3.5 backdrop-blur-md shadow-[0_12px_36px_rgba(0,0,0,0.5)]"
          >
            <div className="mb-2 flex items-center justify-between font-mono text-[10px] tracking-wider text-slate-400">
              <span>IN: <span className="text-slate-200">{inRate} MB/s</span></span>
              <span>OUT: <span className="text-slate-200">{outRate} MB/s</span></span>
            </div>
            <div className="relative h-20 w-full overflow-hidden rounded border border-white/[0.05] bg-[#020710]">
              <svg viewBox="0 0 240 84" className="h-full w-full">
                <defs>
                  <linearGradient id="hudWaveFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={accent} stopOpacity="0.28" />
                    <stop offset="100%" stopColor={accent} stopOpacity="0.01" />
                  </linearGradient>
                </defs>
                {[20, 42, 64].map((y) => (
                  <line key={y} x1="0" y1={y} x2="240" y2={y} stroke="rgba(255,255,255,0.04)" strokeWidth="1" />
                ))}
                {[48, 96, 144, 192].map((x) => (
                  <line key={x} x1={x} y1="0" x2={x} y2="84" stroke="rgba(255,255,255,0.04)" strokeWidth="1" />
                ))}
                <polygon points={wavePolygon} fill="url(#hudWaveFill)" />
                <polyline
                  points={wavePolyline}
                  fill="none"
                  stroke={accent}
                  strokeWidth="1.6"
                  strokeLinejoin="round"
                />
                <circle cx="240" cy={lastWaveY} r="2.8" fill={accent} />
              </svg>
            </div>
          </div>

          {/* Middle-Left Large Clock */}
          <div className="my-auto pl-2">
            <div className="flex items-start font-mono tracking-tight text-white">
              <span className="text-6xl font-light leading-none">{hoursStr}</span>
              <span className="mx-0.5 text-6xl font-light leading-none animate-pulse" style={{ color: accent }}>:</span>
              <span className="text-6xl font-light leading-none">{minsStr}</span>
              <span
                style={{ color: accent }}
                className="ml-1.5 mt-1 text-base font-medium"
              >
                {secStr}
              </span>
            </div>
            <div className="mt-2.5 font-mono text-[11px] tracking-[0.22em] text-slate-400">
              {dateFull}
            </div>
          </div>

          <div className="h-8" />
        </motion.div>

        {/* CENTER COLUMN: Giant Concentric J.A.R.V.I.S. / F.R.I.D.A.Y. Core */}
        <motion.div
          initial={{ opacity: 0, scale: 0.92 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.4 }}
          className="relative flex flex-col items-center justify-center"
        >
          <div
            className="relative flex h-[320px] w-[320px] sm:h-[380px] sm:w-[380px] items-center justify-center"
            style={{
              transform: `scale(${1 + audioPulse * 0.04})`,
              transition: 'transform 0.1s ease-out',
            }}
          >
            {/* Rotating Conic Radar Sweep */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-6 rounded-full opacity-25"
              style={{
                background: `conic-gradient(from 0deg, transparent 0deg, ${accent} 32deg, transparent 74deg)`,
                animation: 'jarvis-spin-slow 9s linear infinite',
                maskImage: 'radial-gradient(circle, transparent 42%, black 66%, transparent 72%)',
                WebkitMaskImage: 'radial-gradient(circle, transparent 42%, black 66%, transparent 72%)',
              }}
            />

            {/* Concentric Rotating Tactical Rings + 60-tick Ruler */}
            <svg viewBox="0 0 400 400" className="pointer-events-none absolute inset-0 h-full w-full">
              <defs>
                <radialGradient id="hudCoreHalo" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor={accent} stopOpacity="0.24" />
                  <stop offset="65%" stopColor={accent} stopOpacity="0.04" />
                  <stop offset="100%" stopColor={accent} stopOpacity="0" />
                </radialGradient>
                <filter id="hudCyanGlow" x="-20%" y="-20%" width="140%" height="140%">
                  <feGaussianBlur stdDeviation="2.5" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>
              <circle cx="200" cy="200" r="192" fill="url(#hudCoreHalo)" />

              {/* 60-Tick Outer Ruler */}
              <g style={{ transformOrigin: '200px 200px', animation: 'jarvis-spin-slow 60s linear infinite' }}>
                {rulerTicks.map((t, idx) => (
                  <line
                    key={idx}
                    x1={t.x1}
                    y1={t.y1}
                    x2={t.x2}
                    y2={t.y2}
                    stroke={accent}
                    strokeOpacity={t.isMajor ? 0.55 : 0.2}
                    strokeWidth={t.isMajor ? 1.5 : 1}
                  />
                ))}
              </g>

              {/* Outer Segmented Arc Ring */}
              <g style={{ transformOrigin: '200px 200px', animation: 'jarvis-spin-slow 32s linear infinite' }}>
                <circle
                  cx="200"
                  cy="200"
                  r="164"
                  fill="none"
                  stroke={accent}
                  strokeOpacity="0.58"
                  strokeWidth="2.5"
                  strokeDasharray="72 22 18 22"
                  filter="url(#hudCyanGlow)"
                />
              </g>

              {/* Middle Counter-Rotating Ring */}
              <g style={{ transformOrigin: '200px 200px', animation: 'jarvis-spin-reverse 20s linear infinite' }}>
                <circle
                  cx="200"
                  cy="200"
                  r="138"
                  fill="none"
                  stroke={accent}
                  strokeOpacity="0.4"
                  strokeWidth="1.6"
                  strokeDasharray="44 18 10 18"
                />
                <circle
                  cx="200"
                  cy="200"
                  r="120"
                  fill="none"
                  stroke={accent}
                  strokeOpacity="0.22"
                  strokeWidth="1"
                  strokeDasharray="3 6"
                />
              </g>

              {/* Inner Bright Core Ring */}
              <circle
                cx="200"
                cy="200"
                r="98"
                fill="none"
                stroke={accent}
                strokeOpacity={statusLabel === 'LISTENING' || statusLabel === 'SPEAKING' ? 0.92 : 0.52}
                strokeWidth="2.2"
                filter="url(#hudCyanGlow)"
              />
            </svg>

            {/* Center Brand Wordmark (Click to toggle 20-node radial orbit) */}
            <button
              type="button"
              onClick={() => {
                soundFx.play('repulsor');
                setCoreOrbitOpen((v) => !v);
              }}
              title="Click core to toggle Radial Orbit Menu"
              className="relative z-20 flex flex-col items-center text-center px-4 py-6 rounded-full cursor-pointer group"
            >
              <div
                style={{ textShadow: `0 0 22px ${accentGlow}` }}
                className="font-display text-3xl sm:text-4xl font-extrabold italic tracking-[0.14em] text-white group-hover:scale-105 transition-transform"
              >
                {isFriday ? 'F.R.I.D.A.Y.' : 'J.A.R.V.I.S.'}
              </div>
              <div className="mt-1 font-mono text-[8px] sm:text-[9px] font-semibold tracking-[0.26em] text-slate-300/90 uppercase">
                {isFriday
                  ? 'FEMALE REPLACEMENT INTELLIGENT DIGITAL ASSISTANT YOUTH'
                  : 'JUST A RATHER VERY INTELLIGENT SYSTEM'}
              </div>
              <div
                className="mt-2 h-px w-24 opacity-40 group-hover:opacity-90 transition-opacity"
                style={{ background: `linear-gradient(90deg, transparent, ${accent}, transparent)` }}
              />
              <div
                className="mt-1 font-mono text-[8px] tracking-[0.22em] uppercase opacity-0 group-hover:opacity-90 transition-opacity"
                style={{ color: accent }}
              >
                {coreOrbitOpen ? 'Close Orbit' : 'Tap Core for Orbit'}
              </div>
            </button>

            {/* 20-Node Spring-Animated Radial Orbit Menu */}
            <AnimatePresence>
              {coreOrbitOpen && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.2 }}
                  className="pointer-events-none absolute inset-0 flex items-center justify-center z-30"
                >
                  {/* Radial Spoke Lines */}
                  <svg viewBox="-320 -320 640 640" className="absolute h-[640px] w-[640px] overflow-visible">
                    {orbitActions.map((item, idx) => {
                      const angle = (idx / orbitActions.length) * Math.PI * 2 - Math.PI / 2;
                      const x1 = Math.cos(angle) * 140;
                      const y1 = Math.sin(angle) * 140;
                      const x2 = Math.cos(angle) * 246;
                      const y2 = Math.sin(angle) * 246;
                      const isHovered = hoveredOrbitId === item.id;
                      return (
                        <line
                          key={item.id}
                          x1={x1}
                          y1={y1}
                          x2={x2}
                          y2={y2}
                          stroke={accent}
                          strokeOpacity={isHovered ? 0.78 : 0.22}
                          strokeWidth={isHovered ? 1.5 : 1}
                        />
                      );
                    })}
                  </svg>

                  {orbitActions.map((item, idx) => {
                    const Icon = item.icon;
                    const angle = (idx / orbitActions.length) * Math.PI * 2 - Math.PI / 2;
                    const orbitR = 262;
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
                        transition={{
                          type: 'spring',
                          stiffness: 320,
                          damping: 22,
                          delay: idx * 0.014,
                        }}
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
                            borderColor: isHovered ? accent : `${accent}66`,
                            boxShadow: isHovered
                              ? `0 0 22px ${accentGlow}`
                              : `0 0 12px ${accentSoft}`,
                          }}
                          className="flex h-10 w-10 items-center justify-center rounded-full border bg-[#050d17]/95 text-slate-200 group-hover:scale-115 group-hover:bg-[#0b1f34] transition-all"
                        >
                          <Icon className="h-4 w-4" style={{ color: accent }} strokeWidth={1.7} />
                        </span>
                        <span className="mt-1 font-mono text-[8px] tracking-[0.14em] text-slate-300 group-hover:text-white whitespace-nowrap">
                          {item.label}
                        </span>
                      </motion.button>
                    );
                  })}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Chamfered Interactive Status Badge below the ring */}
          <button
            type="button"
            onClick={() => {
              soundFx.play('target_lock');
              onToggleVoiceOrMic();
            }}
            style={{
              borderColor: `${accent}88`,
              boxShadow: `0 0 24px ${accentSoft}`,
              clipPath: 'polygon(10px 0, calc(100% - 10px) 0, 100% 10px, 100% calc(100% - 10px), calc(100% - 10px) 100%, 10px 100%, 0 calc(100% - 10px), 0 10px)',
            }}
            className="mt-1 inline-flex items-center gap-2 border bg-[#061220]/90 px-7 py-2 font-mono text-xs font-semibold tracking-[0.28em] text-white hover:bg-[#0b1f36] transition-all cursor-pointer"
          >
            {statusLabel === 'LISTENING' ? (
              <Mic className="h-3.5 w-3.5 animate-pulse" style={{ color: accent }} />
            ) : (
              <MicOff className="h-3.5 w-3.5" style={{ color: accent }} />
            )}
            <span>{statusLabel}</span>
          </button>

          <div className="mt-2 font-mono text-[10px] tracking-[0.22em] text-slate-400">
            {statusSub}
          </div>

          {(liveInputTranscript || liveOutputTranscript) && (
            <div className="mt-2 max-w-md truncate rounded-full border border-white/[0.08] bg-[#060f1a]/80 px-4 py-1 font-mono text-[11px] text-slate-200">
              {liveOutputTranscript || liveInputTranscript}
            </div>
          )}
        </motion.div>

        {/* RIGHT COLUMN: SYSTEM STATUS + WORLD MAP */}
        <motion.div
          initial={{ opacity: 0, x: 18 }}
          animate={{ opacity: coreOrbitOpen ? 0.22 : 1, x: 0 }}
          transition={{ duration: 0.35 }}
          className="hidden lg:flex flex-col justify-center gap-4 h-full py-4"
        >
          {/* SYSTEM STATUS Plate */}
          <div
            style={{ borderColor: `${accent}30` }}
            className="rounded-xl border bg-[#050d17]/82 p-4 backdrop-blur-md shadow-[0_12px_36px_rgba(0,0,0,0.5)]"
          >
            <div className="mb-3 flex items-center gap-2 font-mono text-[11px] font-semibold tracking-[0.2em] text-slate-200">
              <span className="h-1.5 w-1.5 rotate-45" style={{ backgroundColor: accent }} />
              <span>SYSTEM STATUS</span>
            </div>

            <div className="space-y-3 font-mono text-[11px]">
              <div>
                <div className="mb-1 flex justify-between text-slate-400">
                  <span>CPU load · {telemetry?.cpuCores ?? '--'} cores</span>
                  <span className="text-slate-200">{telemetry?.cpuPercent ?? 0}%</span>
                </div>
                <SegmentedBar percent={telemetry?.cpuPercent ?? 0} accent={accent} />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-slate-400">
                  <span>
                    Memory · {telemetry?.memUsedGb ?? '--'} / {telemetry?.memTotalGb ?? '--'} GB
                  </span>
                  <span className="text-slate-200">{telemetry?.memPercent ?? 0}%</span>
                </div>
                <SegmentedBar percent={telemetry?.memPercent ?? 0} accent={accent} />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-slate-400">
                  <span>Disk · {telemetry?.diskFreeGb ?? '--'} GB free</span>
                  <span className="text-slate-200">{telemetry?.diskUsedPercent ?? 0}%</span>
                </div>
                <SegmentedBar percent={telemetry?.diskUsedPercent ?? 0} accent={accent} />
              </div>
            </div>

            <div className="mt-3.5 flex items-center justify-between border-t border-white/[0.06] pt-2.5 font-mono">
              <div>
                <div className="text-[10px] text-slate-500">Uptime</div>
                <div className="text-sm text-slate-200">
                  {telemetry ? formatUptimeShort(telemetry.uptimeSec) : '--'}
                </div>
              </div>
              <div className="text-right">
                <div className="text-[10px] text-slate-500">Processes</div>
                <div className="text-sm text-slate-200">{telemetry?.processCount ?? '--'}</div>
              </div>
            </div>
          </div>

          {/* Holographic World Map Plate */}
          <div
            style={{ borderColor: `${accent}2b` }}
            className="relative overflow-hidden rounded-xl border bg-[#050d17]/82 p-3 backdrop-blur-md shadow-[0_12px_36px_rgba(0,0,0,0.5)]"
          >
            <svg viewBox="0 0 320 140" className="h-32 w-full opacity-90">
              {[28, 56, 84, 112].map((y) => (
                <line key={y} x1="0" y1={y} x2="320" y2={y} stroke={accent} strokeOpacity="0.08" strokeWidth="1" />
              ))}
              {[64, 128, 192, 256].map((x) => (
                <line key={x} x1={x} y1="0" x2={x} y2="140" stroke={accent} strokeOpacity="0.08" strokeWidth="1" />
              ))}
              {/* Detailed Stylized Continents */}
              <g fill={accent} fillOpacity="0.34" stroke={accent} strokeOpacity="0.6" strokeWidth="0.7">
                <path d="M18,22 L52,16 L88,20 L100,32 L86,48 L70,56 L58,64 L44,58 L32,44 L20,34 Z" />
                <path d="M64,68 L84,72 L96,86 L90,104 L78,126 L68,112 L64,88 Z" />
                <path d="M138,22 L174,18 L186,28 L178,42 L156,48 L140,38 Z" />
                <path d="M140,52 L176,50 L194,68 L184,96 L168,116 L154,102 L144,76 Z" />
                <path d="M184,20 L248,18 L282,34 L274,58 L252,72 L222,74 L198,58 L186,40 Z" />
                <path d="M242,88 L274,86 L284,102 L272,114 L246,110 L238,98 Z" />
              </g>
              {/* Active Beacon */}
              <circle cx="56" cy="42" r="3" fill={accent} />
              <circle cx="56" cy="42" r="9" fill="none" stroke={accent} strokeOpacity="0.55" strokeWidth="1">
                <animate attributeName="r" values="4;15;4" dur="2.6s" repeatCount="indefinite" />
                <animate attributeName="opacity" values="0.85;0;0.85" dur="2.6s" repeatCount="indefinite" />
              </circle>
            </svg>
            <div className="mt-1 flex items-center justify-between rounded border border-white/[0.07] bg-[#040912]/90 px-2.5 py-1.5 font-mono text-[10px]">
              <span className="text-slate-300">HOST: {telemetry?.hostname ?? 'LOCAL'}</span>
              <span style={{ color: accent }}>{telemetry?.arch?.toUpperCase() ?? 'SYS'}</span>
            </div>
          </div>
        </motion.div>
      </div>

      {/* JARVIS TRACE Floating Panel (Top-Right) */}
      {traceOpen && (
        <div
          style={{ borderColor: `${accent}44` }}
          className="fixed right-6 top-14 z-40 flex h-[390px] w-[340px] flex-col rounded-xl border bg-[#060f1a]/92 backdrop-blur-xl shadow-2xl"
        >
          <div className="flex items-center justify-between border-b border-white/[0.08] px-3.5 py-2.5">
            <div className="flex items-center gap-2 font-mono text-[11px] font-semibold tracking-[0.18em] text-slate-200">
              <span className="h-1.5 w-1.5 rotate-45" style={{ backgroundColor: accent }} />
              <span>JARVIS TRACE</span>
            </div>
            <button
              type="button"
              onClick={() => setTraceOpen(false)}
              className="text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1.5 border-b border-white/[0.06] px-3 py-2">
            {(['all', 'said', 'tools', 'agent'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setTraceFilter(tab)}
                className={`rounded px-2 py-0.5 font-mono text-[10px] capitalize cursor-pointer ${
                  traceFilter === tab
                    ? 'bg-[#38d9f5]/20 text-white border border-[#38d9f5]/40'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab}
              </button>
            ))}
            <input
              value={traceQuery}
              onChange={(e) => setTraceQuery(e.target.value)}
              placeholder="Search..."
              className="ml-auto w-24 rounded border border-white/[0.08] bg-[#040912] px-2 py-0.5 font-mono text-[10px] text-slate-200 outline-none focus:border-[#38d9f5]/50"
            />
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-2 font-mono text-[10px] leading-relaxed">
            {traceEntries.length === 0 ? (
              <div className="py-10 text-center text-slate-500">No trace events yet.</div>
            ) : (
              traceEntries.map((entry) => (
                <div key={entry.id} className="flex gap-2 text-slate-300">
                  <span className="shrink-0 text-slate-500">{entry.time}</span>
                  <span className="shrink-0 font-semibold" style={{ color: accent }}>
                    {entry.tag}
                  </span>
                  <span className="break-words text-slate-200">{entry.text}</span>
                </div>
              ))
            )}
            <div ref={traceEndRef} />
          </div>
        </div>
      )}

      {/* Bottom Bar: Hex Settings/Radial Trigger + Quick Command Input */}
      <div className="relative z-20 flex items-center justify-between px-6 pb-4 sm:px-10">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenSettings}
            title="System Settings"
            style={{ borderColor: `${accent}44` }}
            className="flex h-9 w-9 items-center justify-center rounded-lg border bg-[#07111e]/90 text-slate-300 hover:text-white transition-colors cursor-pointer"
          >
            <Settings className="h-4 w-4" style={{ color: accent }} />
          </button>
          <button
            type="button"
            onClick={onOpenRadialMenu}
            title="Arc Reactor Radial Menu (Alt+R)"
            style={{ borderColor: `${accent}44` }}
            className="flex h-9 items-center gap-1.5 rounded-lg border bg-[#07111e]/90 px-3 font-mono text-[11px] text-slate-200 hover:text-white transition-colors cursor-pointer"
          >
            <Disc3 className="h-3.5 w-3.5 animate-[jarvis-spin-slow_10s_linear_infinite]" style={{ color: accent }} />
            <span className="hidden sm:inline">Arc Menu</span>
          </button>
        </div>

        {/* Sleek Inline HUD Command Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const q = promptInput.trim();
            if (!q) return;
            setPromptInput('');
            onSubmitPrompt(q);
          }}
          style={{ borderColor: `${accent}35` }}
          className="flex w-full max-w-md items-center gap-2 rounded-full border bg-[#060f1c]/90 px-4 py-1.5 backdrop-blur-md mx-3"
        >
          <Activity className="h-3.5 w-3.5 shrink-0" style={{ color: accent }} />
          <input
            value={promptInput}
            onChange={(e) => setPromptInput(e.target.value)}
            placeholder={`Command ${isFriday ? 'F.R.I.D.A.Y.' : 'J.A.R.V.I.S.'}...`}
            className="w-full bg-transparent font-mono text-xs text-white placeholder-slate-500 outline-none"
          />
          <button
            type="submit"
            className="rounded-full p-1 text-slate-400 hover:text-white transition-colors cursor-pointer"
            title="Send command"
          >
            <Send className="h-3.5 w-3.5" style={{ color: accent }} />
          </button>
        </form>

        <div className="hidden sm:block font-mono text-[10px] tracking-widest text-slate-500">
          PORT 3000 · HUD ACTIVE
        </div>
      </div>
    </div>
  );
}
