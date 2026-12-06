import { useEffect, useState, useCallback, useRef } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Bot,
  Camera,
  ChevronDown,
  Eye,
  EyeOff,
  Keyboard,
  Link2,
  Power,
  RefreshCw,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Square,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { soundFx } from '../engine/soundFx';

interface RoverLogEntry {
  ts: number;
  action: string;
  summary: string;
  ok: boolean;
}

interface RoverTelemetry {
  url: string;
  connected: boolean;
  cameraReady: boolean;
  uartDetected: boolean;
  uartRx?: number;
  uartTx?: number;
  rssi?: number;
  ip?: string;
  mode?: string;
  autonomousMode?: 'idle' | 'follow_person' | 'explore' | 'sentry' | 'navigate_to';
  lastDistanceCm: number | null;
  lastServoAngle: number;
  servoCenterDeg?: number;
  turnMsPer90?: number;
  hudVisible: boolean;
  lastUpdatedAt: number;
  recentLog: RoverLogEntry[];
}

type DriveDir = 'forward' | 'backward' | 'left' | 'right';

interface ActiveTurnState {
  direction: 'left' | 'right';
  degrees: number;
  key: string;
}

const TURN_CAL_STORAGE_KEY = 'jarvis_rover_ms_per_90';

function loadSavedTurnMsPer90(): number {
  try {
    const raw = window.localStorage.getItem(TURN_CAL_STORAGE_KEY);
    if (raw) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed >= 180 && parsed <= 1200) {
        return Math.round(parsed);
      }
    }
  } catch {
    // ignore storage errors
  }
  return 430;
}

export function RoverHud() {
  const [telemetry, setTelemetry] = useState<RoverTelemetry | null>(null);
  const [minimized, setMinimized] = useState(false);
  const [speed, setSpeed] = useState(180);
  const [servoAngle, setServoAngle] = useState(60);
  const [turnMsPer90, setTurnMsPer90] = useState<number>(loadSavedTurnMsPer90);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [activeTurn, setActiveTurn] = useState<ActiveTurnState | null>(null);
  const [visionNote, setVisionNote] = useState<string | null>(null);
  const [useSnapshotFallback, setUseSnapshotFallback] = useState(false);
  const [snapshotTick, setSnapshotTick] = useState(0);
  const [flip180, setFlip180] = useState(false);
  const [qualityPreset, setQualityPreset] = useState<'low' | 'med' | 'high'>('med');
  const [keysEnabled, setKeysEnabled] = useState(true);
  const [activeDir, setActiveDir] = useState<DriveDir | null>(null);
  const [tuneOpen, setTuneOpen] = useState(false);
  const [cleanView, setCleanView] = useState(false);
  const [customUrl, setCustomUrl] = useState('');

  const activeDirRef = useRef<DriveDir | null>(null);
  const speedRef = useRef(speed);
  const servoAngleRef = useRef(servoAngle);
  const keepaliveRef = useRef<number | null>(null);
  const roverWsRef = useRef<WebSocket | null>(null);

  speedRef.current = speed;
  servoAngleRef.current = servoAngle;

  // Persistent WebSocket to /ws/rover for zero-delay keyboard & touch RC driving
  useEffect(() => {
    if (!telemetry?.connected || !telemetry?.hudVisible || minimized) {
      if (roverWsRef.current) {
        roverWsRef.current.close();
        roverWsRef.current = null;
      }
      return;
    }

    let cancelled = false;
    let reconnectTimer: number | null = null;

    const connectWs = () => {
      if (cancelled) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws/rover`);
      roverWsRef.current = ws;
      ws.onclose = () => {
        if (roverWsRef.current === ws) roverWsRef.current = null;
        if (!cancelled) {
          reconnectTimer = window.setTimeout(connectWs, 1000);
        }
      };
    };

    connectWs();
    return () => {
      cancelled = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (roverWsRef.current) {
        roverWsRef.current.close();
        roverWsRef.current = null;
      }
    };
  }, [telemetry?.connected, telemetry?.hudVisible, minimized]);

  const fetchStatus = useCallback(async (refresh = false) => {
    try {
      const resp = await fetch(`/api/rover/status${refresh ? '?refresh=1' : ''}`);
      if (!resp.ok) return;
      const json = await resp.json();
      if (json.telemetry) {
        setTelemetry(json.telemetry);
      }
    } catch {
      // Ignore transient poll errors
    }
  }, []);

  // Listen for instant HUD open triggers from HardwareStage or elsewhere
  useEffect(() => {
    const onOpenRequest = () => {
      setMinimized(false);
      void fetchStatus(false);
    };
    window.addEventListener('jarvis-rover-hud-open', onOpenRequest);
    return () => window.removeEventListener('jarvis-rover-hud-open', onOpenRequest);
  }, [fetchStatus]);

  // Poll status every 900ms when HUD is visible & connected
  useEffect(() => {
    fetchStatus(false);
    const interval = window.setInterval(
      () => fetchStatus(Boolean(telemetry?.connected && telemetry?.hudVisible && !minimized)),
      telemetry?.connected && telemetry?.hudVisible && !minimized ? 900 : 3500
    );
    return () => window.clearInterval(interval);
  }, [fetchStatus, telemetry?.connected, telemetry?.hudVisible, minimized]);

  // Snapshot polling fallback if MJPEG stream on :81 is unavailable
  useEffect(() => {
    if (!telemetry?.hudVisible || minimized || !useSnapshotFallback) return;
    const timer = window.setInterval(() => {
      setSnapshotTick((t) => t + 1);
    }, 650);
    return () => window.clearInterval(timer);
  }, [telemetry?.hudVisible, minimized, useSnapshotFallback]);

  const sendCommand = useCallback(async (payload: Record<string, unknown>, label?: string) => {
    if (label && label !== 'rc') setBusyAction(label);
    try {
      const resp = await fetch('/api/rover/command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await resp.json();
      if (json.telemetry) setTelemetry(json.telemetry);
      if (
        payload.action === 'capture' ||
        payload.action === 'scan_surroundings' ||
        (!json.ok && label !== 'rc')
      ) {
        setVisionNote(json.summary || null);
      }
      return json;
    } catch (err) {
      if (label !== 'rc') setVisionNote(`Command error: ${String(err)}`);
      return null;
    } finally {
      if (label && label !== 'rc') setBusyAction(null);
    }
  }, []);

  const sendFastRc = useCallback(
    (payload: Record<string, unknown>) => {
      const ws = roverWsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(payload));
        return;
      }
      void sendCommand(payload, 'rc');
    },
    [sendCommand]
  );

  const stopDrive = useCallback(() => {
    if (keepaliveRef.current !== null) {
      window.clearInterval(keepaliveRef.current);
      keepaliveRef.current = null;
    }
    if (activeDirRef.current !== null) {
      activeDirRef.current = null;
      setActiveDir(null);
      sendFastRc({ action: 'stop' });
    }
  }, [sendFastRc]);

  const startDrive = useCallback(
    (dir: DriveDir) => {
      if (activeDirRef.current === dir) return;
      soundFx.play('hud_click');
      if (keepaliveRef.current !== null) {
        window.clearInterval(keepaliveRef.current);
        keepaliveRef.current = null;
      }
      activeDirRef.current = dir;
      setActiveDir(dir);

      const sendMove = () => {
        sendFastRc({
          action: 'move',
          direction: dir,
          speed: speedRef.current,
          duration_ms: 480,
        });
      };
      sendMove();
      keepaliveRef.current = window.setInterval(sendMove, 220);
    },
    [sendFastRc]
  );

  const executePrecisionTurn = useCallback(
    async (direction: 'left' | 'right', degrees: 45 | 90 | 180) => {
      if (activeTurn) return;
      stopDrive();
      soundFx.play('target_lock');

      if (!telemetry?.connected) {
        setVisionNote(`Rover offline — connect to execute ${degrees}° ${direction} turn.`);
        return;
      }

      const key = `${direction}-${degrees}`;
      setActiveTurn({ direction, degrees, key });
      try {
        await sendCommand(
          {
            action: 'turn',
            direction,
            degrees,
            speed: Math.max(185, speedRef.current),
            ms_per_90: turnMsPer90,
          },
          `turn_${key}`
        );
      } finally {
        setActiveTurn(null);
      }
    },
    [activeTurn, stopDrive, telemetry?.connected, sendCommand, turnMsPer90]
  );

  const updateTurnCalibration = useCallback(
    (nextMs: number) => {
      const clamped = Math.max(180, Math.min(1200, Math.round(nextMs)));
      setTurnMsPer90(clamped);
      try {
        window.localStorage.setItem(TURN_CAL_STORAGE_KEY, String(clamped));
      } catch {
        // ignore
      }
    },
    []
  );

  const toggleHud = useCallback(async (visible: boolean) => {
    try {
      const resp = await fetch('/api/rover/hud', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ visible }),
      });
      const json = await resp.json();
      if (json.telemetry) setTelemetry(json.telemetry);
    } catch {
      // ignore
    }
  }, []);

  // Escape key closes the centered modal cleanly
  useEffect(() => {
    if (!telemetry?.hudVisible || minimized) return;
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        stopDrive();
        if (tuneOpen) {
          setTuneOpen(false);
        } else {
          void toggleHud(false);
        }
      }
    };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [telemetry?.hudVisible, minimized, tuneOpen, stopDrive, toggleHud]);

  // Keyboard Arrow Keys + WASD RC Control
  useEffect(() => {
    if (!telemetry?.connected || !telemetry?.hudVisible || minimized || !keysEnabled) {
      stopDrive();
      return;
    }

    const isTypingTarget = (el: EventTarget | null) => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    };

    const mapKeyToDir = (key: string): DriveDir | null => {
      switch (key) {
        case 'ArrowUp':
        case 'w':
        case 'W':
          return 'forward';
        case 'ArrowDown':
        case 's':
        case 'S':
          return 'backward';
        case 'ArrowLeft':
        case 'a':
        case 'A':
          return 'left';
        case 'ArrowRight':
        case 'd':
        case 'D':
          return 'right';
        default:
          return null;
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;

      const dir = mapKeyToDir(e.key);
      if (dir) {
        e.preventDefault();
        if (!e.repeat) startDrive(dir);
        return;
      }

      if (e.key === ' ') {
        e.preventDefault();
        soundFx.play('alert');
        stopDrive();
        sendFastRc({ action: 'stop' });
        return;
      }

      if (e.key === 'q' || e.key === 'Q') {
        e.preventDefault();
        const next = Math.min(180, servoAngleRef.current + 15);
        setServoAngle(next);
        sendFastRc({ action: 'servo', servo: 1, angle: next });
      } else if (e.key === 'e' || e.key === 'E') {
        e.preventDefault();
        const next = Math.max(0, servoAngleRef.current - 15);
        setServoAngle(next);
        sendFastRc({ action: 'servo', servo: 1, angle: next });
      } else if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        const ctr = telemetry?.servoCenterDeg ?? 60;
        setServoAngle(ctr);
        sendFastRc({ action: 'servo', servo: 1, angle: ctr });
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const dir = mapKeyToDir(e.key);
      if (dir && activeDirRef.current === dir) {
        e.preventDefault();
        stopDrive();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', stopDrive);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', stopDrive);
      stopDrive();
    };
  }, [
    telemetry?.connected,
    telemetry?.hudVisible,
    telemetry?.servoCenterDeg,
    minimized,
    keysEnabled,
    startDrive,
    stopDrive,
    sendFastRc,
  ]);

  // Hide completely whenever the rover is disconnected AND the HUD is not explicitly opened
  if (!telemetry || (!telemetry.connected && !telemetry.hudVisible)) {
    return null;
  }

  // Compact bottom-right dock pill when minimized
  if (!telemetry.hudVisible || minimized) {
    return (
      <button
        type="button"
        onClick={() => {
          soundFx.play('hud_click');
          setMinimized(false);
          if (!telemetry.hudVisible) void toggleHud(true);
        }}
        className="jarvis-glass fixed bottom-24 right-5 z-40 flex items-center gap-2.5 rounded-xl border border-[var(--hud-accent)]/35 px-3.5 py-2 text-xs font-medium text-[#EEF4FC] shadow-[0_12px_36px_rgba(0,0,0,0.65)] hover:border-[var(--hud-accent)]/70 transition-all cursor-pointer"
      >
        <Bot className="h-4 w-4 text-[var(--hud-accent)]" />
        <span className="whitespace-nowrap">Rover Pilot</span>
        <span className="text-white/20">·</span>
        <span className={`font-mono text-[10.5px] ${telemetry.connected ? 'text-emerald-300' : 'text-[#8FA4BC]'}`}>
          {telemetry.connected ? 'Online' : 'Standby'}
        </span>
      </button>
    );
  }

  const streamSrc = useSnapshotFallback
    ? `/api/rover/capture?t=${snapshotTick}`
    : `/api/rover/stream`;

  const dist = telemetry.lastDistanceCm;
  const isDangerClose = dist !== null && dist <= 20;
  const isCautionClose = dist !== null && dist > 20 && dist <= 45;

  const distTone =
    dist === null
      ? 'text-[#A6B9CE]'
      : isDangerClose
        ? 'text-rose-300'
        : isCautionClose
          ? 'text-amber-300'
          : 'text-[#F3F8FF]';

  const distBarColor =
    dist === null
      ? 'bg-white/20'
      : isDangerClose
        ? 'bg-rose-500'
        : isCautionClose
          ? 'bg-amber-400'
          : 'bg-[var(--hud-accent)]';

  const reticleStroke = isDangerClose
    ? 'rgba(244, 63, 94, 0.72)'
    : isCautionClose
      ? 'rgba(251, 191, 36, 0.7)'
      : 'var(--hud-accent)';

  const distPct = dist === null ? 0 : Math.max(0, Math.min(100, Math.round((dist / 150) * 100)));
  const servoPct = Math.round((servoAngle / 180) * 100);
  const speedPct = Math.round(((speed - 80) / (255 - 80)) * 100);
  const turnCalPct = Math.round(((turnMsPer90 - 180) / (1200 - 180)) * 100);
  const centerDeg = telemetry.servoCenterDeg ?? 60;
  const panOffsetDeg = servoAngle - centerDeg;

  const ms45 = Math.round(turnMsPer90 * 0.5);
  const ms90 = turnMsPer90;
  const ms180 = Math.round(turnMsPer90 * 2);

  // Holographic button styling for overlaid camera controls
  const holoBtnBase =
    'backdrop-blur-md border transition-all duration-150 cursor-pointer select-none active:scale-95';
  const holoGlass =
    'bg-[#050B16]/52 border-[var(--hud-accent)]/32 text-[#EAF3FF] hover:bg-[var(--hud-accent)]/20 hover:border-[var(--hud-accent)]/75 hover:text-white shadow-[0_4px_18px_rgba(0,0,0,0.45)]';
  const holoActive =
    'bg-[var(--hud-accent)]/32 border-[var(--hud-accent)] text-white shadow-[0_0_24px_var(--hud-accent-glow)]';

  return (
    <AnimatePresence>
      <motion.div
        key="rover-hud-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            soundFx.play('hud_click');
            setMinimized(true);
          }
        }}
        className="fixed inset-0 z-[80] flex items-center justify-center bg-[#02050B]/78 backdrop-blur-md p-3 sm:p-6"
      >
        <motion.section
          role="dialog"
          aria-modal="true"
          aria-label="Rover Optical Cockpit"
          initial={{ opacity: 0, scale: 0.94, y: 14 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 10 }}
          transition={{ type: 'spring', stiffness: 360, damping: 30 }}
          className="jarvis-hud-plate relative w-full max-w-[1080px] h-[min(84vh,660px)] min-h-[440px] overflow-hidden rounded-2xl border border-[var(--hud-accent)]/38 bg-[#03060C] text-[#EEF4FC] shadow-[0_36px_110px_rgba(0,0,0,0.92),0_0_54px_var(--hud-accent-soft)]"
        >
          {/* ================================================================ */}
          {/* LAYER 1: FULL-BLEED LIVE CAMERA VIEWPORT                         */}
          {/* ================================================================ */}
          <div className="absolute inset-0 bg-[#03060C]">
            {telemetry.connected && telemetry.cameraReady ? (
              <img
                src={streamSrc}
                alt="Rover live optical feed"
                onError={() => {
                  if (!useSnapshotFallback) setUseSnapshotFallback(true);
                }}
                className={`h-full w-full object-cover transition-transform duration-300 ${
                  flip180 ? 'rotate-180' : ''
                }`}
              />
            ) : (
              <div className="relative flex h-full w-full flex-col items-center justify-center bg-[radial-gradient(ellipse_at_center,rgba(24,42,68,0.28)_0%,rgba(3,6,12,0.98)_74%)]">
                {/* Subtle technical optical grid */}
                <div
                  className="pointer-events-none absolute inset-0 opacity-20"
                  style={{
                    backgroundImage:
                      'linear-gradient(to right, rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.06) 1px, transparent 1px)',
                    backgroundSize: '48px 48px',
                  }}
                />

                {/* Center standby connection card */}
                <div className="relative z-10 flex max-w-sm flex-col items-center gap-3 rounded-2xl border border-[var(--hud-accent)]/25 bg-[#050A14]/75 px-6 py-5 text-center backdrop-blur-md">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--hud-accent)]/35 bg-[var(--hud-accent)]/12 text-[var(--hud-accent)]">
                    <Camera className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="font-display text-sm font-semibold text-[#F1F6FC]">
                      {telemetry.connected ? 'Initializing Optical Feed' : 'Optical Feed Standby'}
                    </div>
                    <p className="mt-1 text-xs text-[#8AA0B8]">
                      {telemetry.connected
                        ? 'Establishing live MJPEG stream from rover camera.'
                        : 'Connect to your Elegoo Rover V4 to activate the live camera cockpit.'}
                    </p>
                  </div>

                  {!telemetry.connected && (
                    <div className="mt-1 flex w-full flex-col gap-2">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={customUrl}
                          onChange={(e) => setCustomUrl(e.target.value)}
                          placeholder={telemetry.url || 'http://jarvis-rover.local'}
                          className="min-w-0 flex-1 rounded-xl border border-white/[0.12] bg-black/50 px-3 py-1.5 font-mono text-[11px] text-[#E6F0FA] placeholder:text-[#5F758E] outline-none focus:border-[var(--hud-accent)]/60"
                        />
                        <button
                          type="button"
                          disabled={busyAction === 'connect'}
                          onClick={() => {
                            soundFx.play('hud_click');
                            const payload: Record<string, unknown> = { action: 'connect' };
                            if (customUrl.trim()) payload.url = customUrl.trim();
                            void sendCommand(payload, 'connect');
                          }}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[var(--hud-accent)]/55 bg-[var(--hud-accent)]/20 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[var(--hud-accent)]/32 disabled:opacity-50 transition-colors cursor-pointer"
                        >
                          <Link2 className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
                          <span>{busyAction === 'connect' ? 'Linking…' : 'Connect'}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* ================================================================ */}
          {/* LAYER 2: HOLOGRAPHIC OPTICAL RETICLE & VIEWFINDER GRAPHICS       */}
          {/* ================================================================ */}
          <div
            className={`pointer-events-none absolute inset-0 transition-opacity duration-300 ${
              cleanView ? 'opacity-25' : 'opacity-100'
            }`}
          >
            {/* Measured Top & Bottom Edge Scrims for Guaranteed Legibility */}
            <div className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/82 via-black/38 to-transparent" />
            <div className="absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-black/85 via-black/40 to-transparent" />

            {/* Calibrated Inner Optical Corner Brackets */}
            <span className="absolute top-3 left-3 h-5 w-5 border-t-2 border-l-2 border-[var(--hud-accent)]/65 rounded-tl-sm" />
            <span className="absolute top-3 right-3 h-5 w-5 border-t-2 border-r-2 border-[var(--hud-accent)]/65 rounded-tr-sm" />
            <span className="absolute bottom-3 left-3 h-5 w-5 border-b-2 border-l-2 border-[var(--hud-accent)]/65 rounded-bl-sm" />
            <span className="absolute bottom-3 right-3 h-5 w-5 border-b-2 border-r-2 border-[var(--hud-accent)]/65 rounded-br-sm" />

            {/* Center Tactical Crosshair & Azimuth Horizon */}
            <svg
              viewBox="0 0 400 240"
              className="absolute inset-0 m-auto h-[58%] w-[58%] max-w-[460px] opacity-65"
              fill="none"
              aria-hidden="true"
            >
              {/* Outer subtle targeting brackets */}
              <path
                d="M 118 76 L 106 76 L 106 164 L 118 164"
                stroke={reticleStroke}
                strokeWidth="1.2"
                strokeOpacity="0.55"
              />
              <path
                d="M 282 76 L 294 76 L 294 164 L 282 164"
                stroke={reticleStroke}
                strokeWidth="1.2"
                strokeOpacity="0.55"
              />
              {/* Center ring & precision ticks */}
              <circle
                cx="200"
                cy="120"
                r="26"
                stroke={reticleStroke}
                strokeWidth="1"
                strokeDasharray="6 6"
                strokeOpacity="0.65"
              />
              <circle cx="200" cy="120" r="2.2" fill={reticleStroke} fillOpacity="0.85" />
              <line x1="160" y1="120" x2="188" y2="120" stroke={reticleStroke} strokeWidth="1" strokeOpacity="0.65" />
              <line x1="212" y1="120" x2="240" y2="120" stroke={reticleStroke} strokeWidth="1" strokeOpacity="0.65" />
              <line x1="200" y1="84" x2="200" y2="108" stroke={reticleStroke} strokeWidth="1" strokeOpacity="0.55" />
              <line x1="200" y1="132" x2="200" y2="156" stroke={reticleStroke} strokeWidth="1" strokeOpacity="0.55" />

              {/* Servo Pan Azimuth Scale at Top of Reticle */}
              <line x1="145" y1="42" x2="255" y2="42" stroke={reticleStroke} strokeWidth="0.9" strokeOpacity="0.4" />
              {[-50, -25, 0, 25, 50].map((tick) => (
                <line
                  key={tick}
                  x1={200 + tick}
                  y1="38"
                  x2={200 + tick}
                  y2={tick === 0 ? '48' : '45'}
                  stroke={reticleStroke}
                  strokeWidth={tick === 0 ? '1.3' : '0.9'}
                  strokeOpacity="0.55"
                />
              ))}
              {/* Live Servo Pan Marker */}
              <polygon
                points={`${200 - Math.max(-50, Math.min(50, panOffsetDeg * 0.75))},49 ${
                  196 - Math.max(-50, Math.min(50, panOffsetDeg * 0.75))
                },55 ${204 - Math.max(-50, Math.min(50, panOffsetDeg * 0.75))},55`}
                fill={reticleStroke}
                fillOpacity="0.9"
              />
            </svg>

            {/* Live Active Precision Turn Overlay Feedback */}
            <AnimatePresence>
              {activeTurn && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.85 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-1 rounded-2xl border border-[var(--hud-accent)]/60 bg-[#040A16]/72 px-5 py-3 backdrop-blur-md shadow-[0_0_32px_var(--hud-accent-glow)]"
                >
                  <div className="flex items-center gap-2 text-[var(--hud-accent)]">
                    {activeTurn.direction === 'left' ? (
                      <RotateCcw className="h-5 w-5 animate-spin" style={{ animationDirection: 'reverse' }} />
                    ) : (
                      <RotateCw className="h-5 w-5 animate-spin" />
                    )}
                    <span className="font-mono text-lg font-semibold tabular-nums text-white">
                      {activeTurn.degrees}°
                    </span>
                  </div>
                  <span className="font-mono text-[10px] uppercase tracking-widest text-[#B8CDE4]">
                    Turning {activeTurn.direction}
                  </span>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* ================================================================ */}
          {/* LAYER 3: TOP HOLOGRAPHIC HEADER OVERLAY (DIRECTLY ON CAMERA)     */}
          {/* ================================================================ */}
          <div className="absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
            {/* Left: Identity & Unboxed Live Telemetry */}
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--hud-accent)]/45 bg-[#050B16]/65 text-[var(--hud-accent)] backdrop-blur-md">
                <Bot className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-display text-sm font-semibold tracking-tight text-white whitespace-nowrap">
                    Rover Pilot
                  </span>
                  <span className="text-white/25" aria-hidden="true">·</span>
                  {telemetry.connected && telemetry.cameraReady ? (
                    <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium text-rose-300">
                      <span className="h-1.5 w-1.5 rounded-full bg-rose-500 animate-pulse" />
                      {useSnapshotFallback ? 'Snap' : 'Live'}
                    </span>
                  ) : (
                    <span className="font-mono text-[11px] text-[#9BB0C6]">
                      {telemetry.connected ? 'No Cam' : 'Standby'}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 font-mono text-[10.5px] tabular-nums text-[#B4C8DE]">
                  <span className="truncate">{telemetry.connected ? (telemetry.ip || 'Online') : 'Offline'}</span>
                  <span className="text-white/25" aria-hidden="true">·</span>
                  <span className={telemetry.uartDetected ? 'text-emerald-300' : 'text-amber-300'}>
                    {telemetry.uartDetected ? 'UNO Linked' : 'No UNO'}
                  </span>
                </div>
              </div>
            </div>

            {/* Center: Ultrasonic Obstacle Range Telemetry */}
            <div
              className={`hidden md:flex flex-col items-center rounded-xl border border-white/[0.12] bg-[#040914]/55 px-4 py-1.5 backdrop-blur-md transition-opacity duration-300 ${
                cleanView ? 'opacity-30' : 'opacity-100'
              }`}
            >
              <div className="flex items-baseline gap-1.5">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#92A9C2]">Range</span>
                <span className={`font-mono text-base font-semibold tabular-nums leading-none ${distTone}`}>
                  {dist !== null ? dist : '--'}
                </span>
                <span className="font-mono text-[10.5px] text-[#8DA3BC]">cm</span>
              </div>
              <div className="mt-1 h-[3px] w-28 overflow-hidden rounded-full bg-white/15">
                <div
                  className={`h-full transition-all duration-200 ${distBarColor}`}
                  style={{ width: `${distPct}%` }}
                />
              </div>
            </div>

            {/* Right: Holographic Camera & Utility Actions */}
            <div className="flex shrink-0 items-center gap-1.5">
              {telemetry.connected && !telemetry.uartDetected && (
                <button
                  type="button"
                  onClick={() => {
                    soundFx.play('hud_click');
                    void sendCommand({ action: 'scan_uart' }, 'scan_uart');
                  }}
                  className={`${holoBtnBase} rounded-xl border-amber-400/50 bg-amber-500/18 px-2.5 py-1.5 font-mono text-[11px] font-medium text-amber-100 hover:bg-amber-500/30 whitespace-nowrap`}
                >
                  {busyAction === 'scan_uart' ? 'Scanning…' : 'Scan UNO'}
                </button>
              )}

              <button
                type="button"
                disabled={busyAction === 'capture'}
                title="AI Vision: Inspect what the rover sees"
                onClick={() => {
                  soundFx.play('target_lock');
                  void sendCommand({ action: 'capture' }, 'capture');
                }}
                className={`${holoBtnBase} ${holoGlass} inline-flex h-8 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium disabled:opacity-50 whitespace-nowrap`}
              >
                <Eye className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
                <span className="hidden sm:inline">{busyAction === 'capture' ? 'Inspecting…' : 'Inspect'}</span>
              </button>

              <button
                type="button"
                title="Rotate camera feed 180°"
                onClick={() => {
                  soundFx.play('hud_click');
                  setFlip180((v) => !v);
                }}
                className={`${holoBtnBase} ${flip180 ? holoActive : holoGlass} inline-flex h-8 items-center gap-1 rounded-xl px-2 font-mono text-[11px] whitespace-nowrap`}
              >
                <RotateCw className="h-3 w-3" />
                <span className="hidden sm:inline">180°</span>
              </button>

              <button
                type="button"
                title={keysEnabled ? 'Keyboard driving active (WASD / Arrows / Q-E-C / Space)' : 'Keyboard driving paused'}
                onClick={() => {
                  soundFx.play('hud_click');
                  setKeysEnabled((v) => !v);
                }}
                className={`${holoBtnBase} ${keysEnabled ? holoActive : holoGlass} hidden sm:inline-flex h-8 items-center gap-1 rounded-xl px-2 text-[11px] font-medium whitespace-nowrap`}
              >
                <Keyboard className="h-3.5 w-3.5" />
                <span>Keys</span>
              </button>

              <button
                type="button"
                title="Throttle, stream quality, and turn angle calibration"
                onClick={() => {
                  soundFx.play('hud_click');
                  setTuneOpen((v) => !v);
                }}
                className={`${holoBtnBase} ${tuneOpen ? holoActive : holoGlass} inline-flex h-8 items-center gap-1 rounded-xl px-2.5 text-[11px] font-medium whitespace-nowrap`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
                <span className="hidden sm:inline">Tune</span>
              </button>

              <button
                type="button"
                title={cleanView ? 'Show full HUD overlays' : 'Dim HUD overlays for clear camera view'}
                onClick={() => {
                  soundFx.play('hud_click');
                  setCleanView((v) => !v);
                }}
                className={`${holoBtnBase} ${cleanView ? holoActive : holoGlass} flex h-8 w-8 items-center justify-center rounded-xl`}
                aria-label="Toggle HUD overlay opacity"
              >
                <EyeOff className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                title="Refresh rover status"
                onClick={() => {
                  soundFx.play('hud_click');
                  void fetchStatus(true);
                }}
                className={`${holoBtnBase} ${holoGlass} flex h-8 w-8 items-center justify-center rounded-xl`}
                aria-label="Refresh rover status"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>

              {telemetry.connected && (
                <button
                  type="button"
                  title="Disconnect rover"
                  onClick={() => {
                    soundFx.play('alert');
                    void sendCommand({ action: 'disconnect' }, 'disconnect');
                  }}
                  className={`${holoBtnBase} flex h-8 w-8 items-center justify-center rounded-xl border-rose-500/35 bg-[#050B16]/55 text-rose-300 hover:bg-rose-500/25 hover:border-rose-400/70`}
                  aria-label="Disconnect rover"
                >
                  <Power className="h-3.5 w-3.5" />
                </button>
              )}

              <button
                type="button"
                title="Minimize to dock"
                onClick={() => {
                  soundFx.play('hud_click');
                  setMinimized(true);
                }}
                className={`${holoBtnBase} ${holoGlass} flex h-8 w-8 items-center justify-center rounded-xl`}
                aria-label="Minimize Rover HUD"
              >
                <ChevronDown className="h-4 w-4" />
              </button>

              <button
                type="button"
                title="Close Rover HUD (Esc)"
                onClick={() => {
                  soundFx.play('hud_click');
                  stopDrive();
                  void toggleHud(false);
                }}
                className={`${holoBtnBase} flex h-8 w-8 items-center justify-center rounded-xl border-white/15 bg-[#050B16]/55 text-[#C6D8EC] hover:border-rose-400/60 hover:bg-rose-500/20 hover:text-rose-200`}
                aria-label="Close Rover HUD"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* ================================================================ */}
          {/* LAYER 4: FLOATING AI VISION / STATUS BANNER (TOP-CENTER)         */}
          {/* ================================================================ */}
          <AnimatePresence>
            {visionNote && (
              <motion.div
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                className="absolute left-1/2 top-16 z-30 flex w-[min(92%,560px)] -translate-x-1/2 items-start gap-2.5 rounded-xl border border-[var(--hud-accent)]/40 bg-[#040A16]/82 px-3.5 py-2.5 text-xs leading-relaxed text-[#E3EFFC] backdrop-blur-xl shadow-[0_12px_36px_rgba(0,0,0,0.65)]"
              >
                <Eye className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--hud-accent)]" />
                <p className="min-w-0 flex-1 max-h-24 overflow-y-auto">{visionNote}</p>
                <button
                  type="button"
                  onClick={() => setVisionNote(null)}
                  className="shrink-0 rounded-md p-0.5 text-[#8AA0B8] hover:bg-white/10 hover:text-white cursor-pointer"
                  aria-label="Dismiss note"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          {/* ================================================================ */}
          {/* LAYER 5: COLLAPSIBLE HOLOGRAPHIC TUNING & CALIBRATION DRAWER     */}
          {/* ================================================================ */}
          <AnimatePresence>
            {tuneOpen && (
              <motion.div
                initial={{ opacity: 0, y: -8, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.96 }}
                transition={{ duration: 0.16 }}
                className="absolute right-4 top-16 z-30 w-72 space-y-4 rounded-2xl border border-[var(--hud-accent)]/40 bg-[#040A16]/86 p-4 backdrop-blur-xl shadow-[0_18px_48px_rgba(0,0,0,0.78)]"
              >
                <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
                  <span className="font-display text-xs font-semibold text-white">
                    Pilot Tuning & Calibration
                  </span>
                  <button
                    type="button"
                    onClick={() => setTuneOpen(false)}
                    className="rounded-md p-0.5 text-[#8AA0B8] hover:bg-white/10 hover:text-white cursor-pointer"
                    aria-label="Close tuning panel"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Drive Throttle */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#C6D8EC]">Throttle</span>
                    <span className="font-mono text-[11px] tabular-nums text-white">
                      {speed}
                      <span className="text-[#788EA6]">/255</span>
                    </span>
                  </div>
                  <input
                    type="range"
                    min={80}
                    max={255}
                    value={speed}
                    onChange={(e) => setSpeed(Number(e.target.value))}
                    style={{
                      background: `linear-gradient(to right, var(--hud-accent) 0%, var(--hud-accent) ${speedPct}%, rgba(255,255,255,0.14) ${speedPct}%, rgba(255,255,255,0.14) 100%)`,
                    }}
                    className="jarvis-slider"
                    aria-label="Rover throttle speed"
                  />
                </div>

                {/* Precision Turn Timing Calibration */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#C6D8EC]">90° Turn Timing</span>
                    <span className="font-mono text-[11px] tabular-nums text-[var(--hud-accent)]">
                      {turnMsPer90} ms
                    </span>
                  </div>
                  <input
                    type="range"
                    min={180}
                    max={1200}
                    step={10}
                    value={turnMsPer90}
                    onChange={(e) => updateTurnCalibration(Number(e.target.value))}
                    onMouseUp={() =>
                      void sendCommand({ action: 'set_turn_calibration', ms_per_90: turnMsPer90 }, 'rc')
                    }
                    onTouchEnd={() =>
                      void sendCommand({ action: 'set_turn_calibration', ms_per_90: turnMsPer90 }, 'rc')
                    }
                    style={{
                      background: `linear-gradient(to right, var(--hud-accent) 0%, var(--hud-accent) ${turnCalPct}%, rgba(255,255,255,0.14) ${turnCalPct}%, rgba(255,255,255,0.14) 100%)`,
                    }}
                    className="jarvis-slider"
                    aria-label="90 degree turn duration calibration"
                  />
                  <div className="flex items-center justify-between font-mono text-[10px] tabular-nums text-[#8AA0B8]">
                    <span>45°: {ms45}ms</span>
                    <span>90°: {ms90}ms</span>
                    <span>180°: {ms180}ms</span>
                  </div>
                </div>

                {/* Camera Stream Quality */}
                <div className="flex items-center justify-between pt-1">
                  <span className="text-xs text-[#C6D8EC]">Stream Quality</span>
                  <div className="flex items-center rounded-lg border border-white/[0.1] bg-black/50 p-0.5">
                    {(['low', 'med', 'high'] as const).map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => {
                          soundFx.play('hud_click');
                          setQualityPreset(q);
                          void sendCommand({ action: 'quality', preset: q }, 'quality');
                        }}
                        className={`rounded-md px-2 py-0.5 text-[10.5px] font-medium capitalize transition-colors cursor-pointer ${
                          qualityPreset === q
                            ? 'bg-[var(--hud-accent)]/25 text-white'
                            : 'text-[#8AA0B8] hover:text-white'
                        }`}
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Compact Servo Pan for Narrow Viewports */}
                <div className="space-y-1.5 border-t border-white/[0.08] pt-3 lg:hidden">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#C6D8EC]">Camera Pan</span>
                    <span className="font-mono text-[11px] tabular-nums text-[var(--hud-accent)]">
                      {servoAngle}°
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={180}
                    value={servoAngle}
                    onChange={(e) => setServoAngle(Number(e.target.value))}
                    onMouseUp={() => void sendCommand({ action: 'servo', servo: 1, angle: servoAngle }, 'servo')}
                    onTouchEnd={() => void sendCommand({ action: 'servo', servo: 1, angle: servoAngle }, 'servo')}
                    style={{
                      background: `linear-gradient(to right, var(--hud-accent) 0%, var(--hud-accent) ${servoPct}%, rgba(255,255,255,0.14) ${servoPct}%, rgba(255,255,255,0.14) 100%)`,
                    }}
                    className="jarvis-slider"
                    aria-label="Servo pan angle mobile"
                  />
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* ================================================================ */}
          {/* LAYER 6: BOTTOM HOLOGRAPHIC CONTROLS OVERLAID DIRECTLY ON CAMERA */}
          {/* ================================================================ */}
          <div
            className={`absolute inset-x-0 bottom-0 z-20 flex items-end justify-between gap-3 p-4 sm:p-5 transition-opacity duration-300 ${
              cleanView ? 'opacity-25 hover:opacity-100' : 'opacity-100'
            }`}
          >
            {/* BOTTOM-LEFT: HOLOGRAPHIC HOLD-TO-DRIVE D-PAD */}
            <div className="flex flex-col items-start gap-2">
              <div className="hidden sm:flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[#B6CAE0]">
                <span>Drive</span>
                <span className="text-white/25">·</span>
                <span className="text-[#8DA3BC]">{keysEnabled ? 'WASD / Arrows' : 'Touch'}</span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <div />
                <button
                  type="button"
                  onMouseDown={() => startDrive('forward')}
                  onMouseUp={stopDrive}
                  onMouseLeave={() => activeDirRef.current === 'forward' && stopDrive()}
                  onTouchStart={(e) => {
                    e.preventDefault();
                    startDrive('forward');
                  }}
                  onTouchEnd={stopDrive}
                  className={`${holoBtnBase} ${
                    activeDir === 'forward' ? holoActive : holoGlass
                  } flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-xl`}
                  title="Forward (W / Up)"
                  aria-label="Drive forward"
                >
                  <ArrowUp className="h-5 w-5" />
                </button>
                <div />

                <button
                  type="button"
                  onMouseDown={() => startDrive('left')}
                  onMouseUp={stopDrive}
                  onMouseLeave={() => activeDirRef.current === 'left' && stopDrive()}
                  onTouchStart={(e) => {
                    e.preventDefault();
                    startDrive('left');
                  }}
                  onTouchEnd={stopDrive}
                  className={`${holoBtnBase} ${
                    activeDir === 'left' ? holoActive : holoGlass
                  } flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-xl`}
                  title="Turn Left (A / Left)"
                  aria-label="Turn left"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    soundFx.play('alert');
                    stopDrive();
                    void sendCommand({ action: 'stop' }, 'stop');
                  }}
                  className={`${holoBtnBase} flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-xl border-rose-500/55 bg-rose-500/22 text-rose-200 hover:bg-rose-500/35 hover:border-rose-400 shadow-[0_0_20px_rgba(244,63,94,0.28)]`}
                  title="Emergency Stop (Space)"
                  aria-label="Emergency stop"
                >
                  <Square className="h-4 w-4 fill-current" />
                </button>

                <button
                  type="button"
                  onMouseDown={() => startDrive('right')}
                  onMouseUp={stopDrive}
                  onMouseLeave={() => activeDirRef.current === 'right' && stopDrive()}
                  onTouchStart={(e) => {
                    e.preventDefault();
                    startDrive('right');
                  }}
                  onTouchEnd={stopDrive}
                  className={`${holoBtnBase} ${
                    activeDir === 'right' ? holoActive : holoGlass
                  } flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-xl`}
                  title="Turn Right (D / Right)"
                  aria-label="Turn right"
                >
                  <ArrowRight className="h-5 w-5" />
                </button>

                <div />
                <button
                  type="button"
                  onMouseDown={() => startDrive('backward')}
                  onMouseUp={stopDrive}
                  onMouseLeave={() => activeDirRef.current === 'backward' && stopDrive()}
                  onTouchStart={(e) => {
                    e.preventDefault();
                    startDrive('backward');
                  }}
                  onTouchEnd={stopDrive}
                  className={`${holoBtnBase} ${
                    activeDir === 'backward' ? holoActive : holoGlass
                  } flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-xl`}
                  title="Reverse (S / Down)"
                  aria-label="Drive backward"
                >
                  <ArrowDown className="h-5 w-5" />
                </button>
                <div />
              </div>
            </div>

            {/* BOTTOM-CENTER: HOLOGRAPHIC CAMERA PAN BAR */}
            <div className="hidden lg:flex w-72 flex-col gap-2 rounded-2xl border border-[var(--hud-accent)]/28 bg-[#040914]/52 px-3.5 py-2.5 backdrop-blur-md shadow-[0_8px_28px_rgba(0,0,0,0.48)]">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-baseline gap-1.5">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[#A9BED6]">
                    Cam Pan
                  </span>
                  <span className="font-mono text-xs font-semibold tabular-nums text-[var(--hud-accent)]">
                    {servoAngle}°
                  </span>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    title="Save current angle as straight-ahead center"
                    onClick={() => {
                      soundFx.play('hud_click');
                      void sendCommand({ action: 'set_servo_center', angle: servoAngle }, 'center');
                    }}
                    className="rounded-md px-1.5 py-0.5 text-[10px] font-medium text-[var(--hud-accent)] hover:bg-[var(--hud-accent)]/18 transition-colors cursor-pointer"
                  >
                    Set Center
                  </button>
                  <div className="flex items-center rounded-lg border border-white/[0.1] bg-black/45 p-0.5">
                    {[
                      { label: 'L', deg: Math.min(180, centerDeg + 55) },
                      { label: 'C', deg: centerDeg },
                      { label: 'R', deg: Math.max(0, centerDeg - 55) },
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          soundFx.play('hud_click');
                          setServoAngle(preset.deg);
                          void sendCommand({ action: 'servo', servo: 1, angle: preset.deg }, 'servo');
                        }}
                        className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] transition-colors cursor-pointer ${
                          Math.abs(servoAngle - preset.deg) <= 3
                            ? 'bg-[var(--hud-accent)]/28 text-white'
                            : 'text-[#9BB0C6] hover:text-white'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <input
                type="range"
                min={0}
                max={180}
                value={servoAngle}
                onChange={(e) => setServoAngle(Number(e.target.value))}
                onMouseUp={() => void sendCommand({ action: 'servo', servo: 1, angle: servoAngle }, 'servo')}
                onTouchEnd={() => void sendCommand({ action: 'servo', servo: 1, angle: servoAngle }, 'servo')}
                style={{
                  background: `linear-gradient(to right, var(--hud-accent) 0%, var(--hud-accent) ${servoPct}%, rgba(255,255,255,0.16) ${servoPct}%, rgba(255,255,255,0.16) 100%)`,
                }}
                className="jarvis-slider"
                aria-label="Servo pan angle"
              />
            </div>

            {/* BOTTOM-RIGHT: HOLOGRAPHIC PRECISION TURN DECK (45° / 90° / 180°) */}
            <div className="flex flex-col items-end gap-2">
              <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-[#B6CAE0]">
                <span>Precision Turn</span>
                <span className="text-white/25">·</span>
                <button
                  type="button"
                  onClick={() => {
                    soundFx.play('hud_click');
                    setTuneOpen(true);
                  }}
                  title="Calibrate turn timing for your floor surface"
                  className="text-[var(--hud-accent)] hover:underline cursor-pointer tabular-nums"
                >
                  {turnMsPer90}ms/90°
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1.5 w-[176px] sm:w-[196px]">
                {/* 45° Left & Right */}
                <button
                  type="button"
                  disabled={activeTurn !== null}
                  onClick={() => void executePrecisionTurn('left', 45)}
                  title={`Precision 45° Left Turn (${ms45}ms)`}
                  className={`${holoBtnBase} ${
                    activeTurn?.key === 'left-45' ? holoActive : holoGlass
                  } flex h-10 items-center justify-center gap-1.5 rounded-xl font-mono text-xs font-semibold tabular-nums disabled:opacity-55`}
                >
                  <RotateCcw className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
                  <span>45°</span>
                </button>

                <button
                  type="button"
                  disabled={activeTurn !== null}
                  onClick={() => void executePrecisionTurn('right', 45)}
                  title={`Precision 45° Right Turn (${ms45}ms)`}
                  className={`${holoBtnBase} ${
                    activeTurn?.key === 'right-45' ? holoActive : holoGlass
                  } flex h-10 items-center justify-center gap-1.5 rounded-xl font-mono text-xs font-semibold tabular-nums disabled:opacity-55`}
                >
                  <span>45°</span>
                  <RotateCw className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
                </button>

                {/* 90° Left & Right */}
                <button
                  type="button"
                  disabled={activeTurn !== null}
                  onClick={() => void executePrecisionTurn('left', 90)}
                  title={`Precision 90° Left Turn (${ms90}ms)`}
                  className={`${holoBtnBase} ${
                    activeTurn?.key === 'left-90' ? holoActive : holoGlass
                  } flex h-10 items-center justify-center gap-1.5 rounded-xl font-mono text-xs font-semibold tabular-nums disabled:opacity-55`}
                >
                  <RotateCcw className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
                  <span>90°</span>
                </button>

                <button
                  type="button"
                  disabled={activeTurn !== null}
                  onClick={() => void executePrecisionTurn('right', 90)}
                  title={`Precision 90° Right Turn (${ms90}ms)`}
                  className={`${holoBtnBase} ${
                    activeTurn?.key === 'right-90' ? holoActive : holoGlass
                  } flex h-10 items-center justify-center gap-1.5 rounded-xl font-mono text-xs font-semibold tabular-nums disabled:opacity-55`}
                >
                  <span>90°</span>
                  <RotateCw className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
                </button>

                {/* 180° Full About-Face Turn */}
                <button
                  type="button"
                  disabled={activeTurn !== null}
                  onClick={() => void executePrecisionTurn('right', 180)}
                  title={`Precision 180° Spin Turn (${ms180}ms)`}
                  className={`${holoBtnBase} ${
                    activeTurn?.key === 'right-180'
                      ? holoActive
                      : 'bg-[var(--hud-accent)]/18 border-[var(--hud-accent)]/50 text-white hover:bg-[var(--hud-accent)]/30 hover:border-[var(--hud-accent)] shadow-[0_4px_20px_rgba(0,0,0,0.5)]'
                  } col-span-2 flex h-10 items-center justify-center gap-2 rounded-xl font-mono text-xs font-semibold tabular-nums disabled:opacity-55`}
                >
                  <RotateCw className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
                  <span>180° Turn</span>
                </button>
              </div>
            </div>
          </div>
        </motion.section>
      </motion.div>
    </AnimatePresence>
  );
}
