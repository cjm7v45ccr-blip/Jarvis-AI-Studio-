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
  Keyboard,
  Power,
  RefreshCw,
  RotateCw,
  Square,
  X,
} from 'lucide-react';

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
  hudVisible: boolean;
  lastUpdatedAt: number;
  recentLog: RoverLogEntry[];
}

type DriveDir = 'forward' | 'backward' | 'left' | 'right';

export function RoverHud() {
  const [telemetry, setTelemetry] = useState<RoverTelemetry | null>(null);
  const [minimized, setMinimized] = useState(false);
  const [speed, setSpeed] = useState(175);
  const [servoAngle, setServoAngle] = useState(60);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [visionNote, setVisionNote] = useState<string | null>(null);
  const [useSnapshotFallback, setUseSnapshotFallback] = useState(false);
  const [snapshotTick, setSnapshotTick] = useState(0);
  const [flip180, setFlip180] = useState(false);
  const [qualityPreset, setQualityPreset] = useState<'low' | 'med' | 'high'>('med');
  const [keysEnabled, setKeysEnabled] = useState(true);
  const [activeDir, setActiveDir] = useState<DriveDir | null>(null);

  const activeDirRef = useRef<DriveDir | null>(null);
  const speedRef = useRef(speed);
  const servoAngleRef = useRef(servoAngle);
  const keepaliveRef = useRef<number | null>(null);
  const roverWsRef = useRef<WebSocket | null>(null);

  speedRef.current = speed;
  servoAngleRef.current = servoAngle;

  // Persistent WebSocket to /ws/rover for zero-delay keyboard RC controls
  useEffect(() => {
    if (!telemetry?.connected || !telemetry?.hudVisible) {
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
  }, [telemetry?.connected, telemetry?.hudVisible]);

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

  // Poll status every 900ms when HUD is visible for live distance without competing with video stream
  useEffect(() => {
    fetchStatus(false);
    const interval = window.setInterval(
      () => fetchStatus(Boolean(telemetry?.connected && telemetry?.hudVisible && !minimized)),
      telemetry?.connected && telemetry?.hudVisible && !minimized ? 900 : 4000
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
      if (payload.action === 'capture' || payload.action === 'scan_surroundings') {
        setVisionNote(json.summary || null);
      }
    } catch (err) {
      if (label !== 'rc') setVisionNote(`Command error: ${String(err)}`);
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

  const toggleHud = async (visible: boolean) => {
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
  };

  // Hide completely whenever the rover is disconnected AND the HUD is not explicitly opened
  if (!telemetry || (!telemetry.connected && !telemetry.hudVisible)) {
    return null;
  }

  // Compact obsidian dock when minimized/collapsed
  if (!telemetry.hudVisible || minimized) {
    return (
      <button
        type="button"
        onClick={() => {
          setMinimized(false);
          if (!telemetry.hudVisible) void toggleHud(true);
        }}
        className="jarvis-glass fixed bottom-24 right-5 z-40 flex items-center gap-2.5 rounded-xl border-white/[0.12] px-3.5 py-2 text-xs font-medium text-[#EEF4FC] hover:border-[var(--hud-accent)]/45 transition-all cursor-pointer"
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
  const distTone =
    dist === null
      ? 'text-[#7F93AA]'
      : dist <= 20
        ? 'text-rose-300'
        : dist <= 45
          ? 'text-amber-300'
          : 'text-[#EEF4FC]';

  const distBarColor =
    dist === null
      ? 'bg-white/15'
      : dist <= 20
        ? 'bg-rose-500'
        : dist <= 45
          ? 'bg-amber-400'
          : 'bg-[var(--hud-accent)]';

  const distPct = dist === null ? 0 : Math.max(0, Math.min(100, Math.round((dist / 150) * 100)));
  const servoPct = Math.round((servoAngle / 180) * 100);
  const speedPct = Math.round(((speed - 80) / (255 - 80)) * 100);
  const centerDeg = telemetry.servoCenterDeg ?? 60;

  return (
    <aside
      aria-label="Rover Pilot Telemetry Console"
      className="jarvis-glass fixed bottom-24 right-5 z-40 w-[388px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border-white/[0.11] text-[#EEF4FC] shadow-[0_28px_72px_rgba(0,0,0,0.82)]"
    >
      {/* Top Bar — Single Line, Zero Wrapping, Zero Pill Clutter */}
      <div className="flex items-center justify-between gap-3 border-b border-white/[0.07] bg-[#060B14]/90 px-4 py-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--hud-accent)]/30 bg-[var(--hud-accent)]/12 text-[var(--hud-accent)]">
            <Bot className="h-3.5 w-3.5" />
          </div>
          <div className="flex items-baseline gap-2 min-w-0">
            <span className="font-display text-sm font-semibold tracking-tight text-[#F1F6FC] whitespace-nowrap shrink-0">
              Rover Pilot
            </span>
            <span className="text-white/20 shrink-0" aria-hidden="true">·</span>
            <span
              className={`font-mono text-[11px] tabular-nums truncate ${
                telemetry.connected ? 'text-emerald-300' : 'text-rose-300/90'
              }`}
            >
              {telemetry.connected ? (telemetry.ip || 'Online') : 'Offline'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            title={keysEnabled ? 'Keyboard driving active (click to pause)' : 'Keyboard driving paused (click to enable)'}
            onClick={() => setKeysEnabled((v) => !v)}
            className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
              keysEnabled
                ? 'border-[var(--hud-accent)]/40 bg-[var(--hud-accent)]/14 text-[#F1F6FC]'
                : 'border-white/[0.08] bg-white/[0.03] text-[#7D92A8] hover:text-slate-200'
            }`}
          >
            <Keyboard className="h-3 w-3" style={keysEnabled ? { color: 'var(--hud-accent)' } : undefined} />
            <span>Keys</span>
          </button>
          <button
            type="button"
            title="Refresh telemetry"
            onClick={() => void fetchStatus(true)}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[#859BB2] hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
          {telemetry.connected && (
            <button
              type="button"
              title="Disconnect rover"
              onClick={() => void sendCommand({ action: 'disconnect' }, 'disconnect')}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-[#859BB2] hover:bg-rose-500/15 hover:text-rose-300 transition-colors cursor-pointer"
            >
              <Power className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            title="Minimize HUD"
            onClick={() => setMinimized(true)}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[#859BB2] hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Close HUD"
            onClick={() => void toggleHud(false)}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[#859BB2] hover:bg-rose-500/15 hover:text-rose-300 transition-colors cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Optical Viewport */}
      <div className="relative aspect-[16/10] w-full bg-[#03050A] overflow-hidden border-b border-white/[0.07]">
        {telemetry.connected && telemetry.cameraReady ? (
          <img
            src={streamSrc}
            alt="Rover live optical feed"
            onError={() => {
              if (!useSnapshotFallback) setUseSnapshotFallback(true);
            }}
            className={`h-full w-full object-cover transition-transform duration-200 ${flip180 ? 'rotate-180' : ''}`}
          />
        ) : (
          <div className="relative flex h-full w-full flex-col items-center justify-center gap-2 bg-[radial-gradient(ellipse_at_center,rgba(255,255,255,0.035)_0%,rgba(3,5,10,0.96)_72%)]">
            {/* Subtle calibrated corner viewfinder brackets */}
            <span className="pointer-events-none absolute top-4 left-4 h-3 w-3 border-t border-l border-white/[0.16]" />
            <span className="pointer-events-none absolute top-4 right-4 h-3 w-3 border-t border-r border-white/[0.16]" />
            <span className="pointer-events-none absolute bottom-4 left-4 h-3 w-3 border-b border-l border-white/[0.16]" />
            <span className="pointer-events-none absolute bottom-4 right-4 h-3 w-3 border-b border-r border-white/[0.16]" />
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.03] text-[#6F859E]">
              <Camera className="h-4 w-4" />
            </div>
            <div className="text-center">
              <div className="text-xs font-medium text-[#9BB0C8]">
                {telemetry.connected ? 'Initializing optical feed…' : 'Rover feed offline'}
              </div>
              <div className="mt-0.5 font-mono text-[10.5px] text-[#5F758E]">
                {telemetry.connected ? 'Waiting for MJPEG camera stream' : 'Connect rover to begin live telemetry'}
              </div>
            </div>
          </div>
        )}

        {/* Measured Top Contrast Scrim with Clean Unboxed Telemetry & Action */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-gradient-to-b from-black/80 via-black/40 to-transparent" />
        <div className="absolute inset-x-0 top-0 flex items-center justify-between gap-2 px-3.5 py-2.5">
          <div className="pointer-events-none flex items-center gap-2 font-mono text-[10.5px] tabular-nums text-[#DCE8F6]">
            {telemetry.connected && telemetry.cameraReady ? (
              <span className="inline-flex items-center gap-1.5 text-rose-300">
                <span className="h-1.5 w-1.5 rounded-full bg-rose-500 animate-pulse" />
                {useSnapshotFallback ? 'Snap' : 'Live'}
              </span>
            ) : (
              <span className="text-[#7D92A8]">Standby</span>
            )}
            <span className="text-white/25" aria-hidden="true">·</span>
            <span className={telemetry.uartDetected ? 'text-emerald-300' : 'text-amber-300/90'}>
              {telemetry.uartDetected ? 'UNO Linked' : 'No UNO'}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {!telemetry.uartDetected && (
              <button
                type="button"
                onClick={() => void sendCommand({ action: 'scan_uart' }, 'scan_uart')}
                className="rounded-lg border border-amber-400/35 bg-black/65 px-2 py-1 font-mono text-[10px] font-medium text-amber-200 backdrop-blur-md hover:border-amber-400/60 hover:bg-amber-500/15 transition-colors whitespace-nowrap cursor-pointer"
              >
                {busyAction === 'scan_uart' ? 'Scanning…' : 'Scan UNO'}
              </button>
            )}
            <button
              type="button"
              title="Rotate camera feed 180°"
              onClick={() => setFlip180((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-[10px] backdrop-blur-md transition-colors whitespace-nowrap cursor-pointer ${
                flip180
                  ? 'border-[var(--hud-accent)]/55 bg-[var(--hud-accent)]/20 text-[#F1F6FC]'
                  : 'border-white/[0.14] bg-black/60 text-[#C0D2E6] hover:border-white/[0.28] hover:text-white'
              }`}
            >
              <RotateCw className="h-2.5 w-2.5" />
              <span>180°</span>
            </button>
          </div>
        </div>

        {/* Bottom Proximity Range Bar */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-white/[0.06]">
          <div
            className={`h-full transition-all duration-200 ${distBarColor}`}
            style={{ width: `${distPct}%` }}
          />
        </div>
      </div>

      {/* Pilot Console Body */}
      <div className="p-4 space-y-4">
        {/* Drive Pad + Distance Telemetry & AI Vision Row */}
        <div className="flex items-center gap-4">
          {/* Sculpted Hold-to-Drive Pad */}
          <div className="grid grid-cols-3 gap-1.5 shrink-0">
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
              className={`flex h-9 w-9 items-center justify-center rounded-xl border transition-all cursor-pointer ${
                activeDir === 'forward'
                  ? 'border-[var(--hud-accent)] bg-[var(--hud-accent)]/22 text-white shadow-[0_0_14px_var(--hud-accent-glow)]'
                  : 'border-white/[0.09] bg-[#0B1220] text-[#C8D9EC] hover:border-[var(--hud-accent)]/45 hover:bg-white/[0.06] hover:text-white'
              }`}
              title="Forward (Up / W)"
              aria-label="Drive forward"
            >
              <ArrowUp className="h-4 w-4" />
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
              className={`flex h-9 w-9 items-center justify-center rounded-xl border transition-all cursor-pointer ${
                activeDir === 'left'
                  ? 'border-[var(--hud-accent)] bg-[var(--hud-accent)]/22 text-white shadow-[0_0_14px_var(--hud-accent-glow)]'
                  : 'border-white/[0.09] bg-[#0B1220] text-[#C8D9EC] hover:border-[var(--hud-accent)]/45 hover:bg-white/[0.06] hover:text-white'
              }`}
              title="Turn Left (Left / A)"
              aria-label="Turn left"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                stopDrive();
                void sendCommand({ action: 'stop' }, 'stop');
              }}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-rose-500/40 bg-rose-500/14 text-rose-300 hover:bg-rose-500/24 hover:border-rose-400/60 transition-all cursor-pointer"
              title="Emergency Stop (Space)"
              aria-label="Emergency stop"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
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
              className={`flex h-9 w-9 items-center justify-center rounded-xl border transition-all cursor-pointer ${
                activeDir === 'right'
                  ? 'border-[var(--hud-accent)] bg-[var(--hud-accent)]/22 text-white shadow-[0_0_14px_var(--hud-accent-glow)]'
                  : 'border-white/[0.09] bg-[#0B1220] text-[#C8D9EC] hover:border-[var(--hud-accent)]/45 hover:bg-white/[0.06] hover:text-white'
              }`}
              title="Turn Right (Right / D)"
              aria-label="Turn right"
            >
              <ArrowRight className="h-4 w-4" />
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
              className={`flex h-9 w-9 items-center justify-center rounded-xl border transition-all cursor-pointer ${
                activeDir === 'backward'
                  ? 'border-[var(--hud-accent)] bg-[var(--hud-accent)]/22 text-white shadow-[0_0_14px_var(--hud-accent-glow)]'
                  : 'border-white/[0.09] bg-[#0B1220] text-[#C8D9EC] hover:border-[var(--hud-accent)]/45 hover:bg-white/[0.06] hover:text-white'
              }`}
              title="Reverse (Down / S)"
              aria-label="Drive backward"
            >
              <ArrowDown className="h-4 w-4" />
            </button>
            <div />
          </div>

          {/* Right Column: Precision Ultrasonic Readout + Vision Inspect */}
          <div className="flex min-w-0 flex-1 flex-col justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-[#7D92A8]">
                <span>Obstacle Range</span>
                <span className="font-mono text-[10px] text-[#5F758E]">
                  {keysEnabled ? 'WASD · Q/E · Space' : 'Keys paused'}
                </span>
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className={`font-mono text-2xl font-semibold tabular-nums leading-none ${distTone}`}>
                  {dist !== null ? dist : '--'}
                </span>
                <span className="font-mono text-xs text-[#6E849F]">cm</span>
              </div>
            </div>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void sendCommand({ action: 'capture' }, 'capture')}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--hud-accent)]/40 bg-[var(--hud-accent)]/14 px-3 py-2 text-xs font-medium text-[#F1F6FC] hover:bg-[var(--hud-accent)]/24 disabled:opacity-45 transition-all whitespace-nowrap cursor-pointer"
            >
              <Eye className="h-3.5 w-3.5 text-[var(--hud-accent)] shrink-0" />
              <span>{busyAction === 'capture' ? 'Inspecting…' : 'Inspect Camera View'}</span>
            </button>
          </div>
        </div>

        {/* Hairline Divider */}
        <div className="h-px bg-white/[0.07]" />

        {/* Calibrated Actuator Controls: Servo Pan & Drive Speed */}
        <div className="space-y-3.5">
          {/* Servo Pan */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-baseline gap-2 min-w-0">
                <span className="text-xs font-medium text-[#C8D9EC]">Servo Pan</span>
                <span className="font-mono text-xs tabular-nums text-[var(--hud-accent)]">
                  {servoAngle}°
                </span>
                <span className="font-mono text-[10.5px] tabular-nums text-[#667C94]">
                  center {centerDeg}°
                </span>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  title="Save current angle as straight-ahead center"
                  onClick={() => void sendCommand({ action: 'set_servo_center', angle: servoAngle }, 'center')}
                  className="rounded-md px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--hud-accent)] hover:bg-[var(--hud-accent)]/14 transition-colors whitespace-nowrap cursor-pointer"
                >
                  Set Center
                </button>
                <div className="flex items-center rounded-lg border border-white/[0.08] bg-[#060B14] p-0.5">
                  {[
                    { label: 'L', deg: Math.min(180, centerDeg + 55) },
                    { label: 'C', deg: centerDeg },
                    { label: 'R', deg: Math.max(0, centerDeg - 55) },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        setServoAngle(preset.deg);
                        void sendCommand({ action: 'servo', servo: 1, angle: preset.deg }, 'servo');
                      }}
                      className={`rounded-md px-2 py-0.5 font-mono text-[10px] transition-colors cursor-pointer ${
                        Math.abs(servoAngle - preset.deg) <= 3
                          ? 'bg-[var(--hud-accent)]/20 text-[#F1F6FC]'
                          : 'text-[#7D92A8] hover:text-white'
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
                background: `linear-gradient(to right, var(--hud-accent) 0%, var(--hud-accent) ${servoPct}%, rgba(255,255,255,0.1) ${servoPct}%, rgba(255,255,255,0.1) 100%)`,
              }}
              className="jarvis-slider"
              aria-label="Servo pan angle"
            />
          </div>

          {/* Motor Speed & Camera Quality */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-baseline gap-2 min-w-0">
                <span className="text-xs font-medium text-[#C8D9EC]">Throttle</span>
                <span className="font-mono text-xs tabular-nums text-[#F1F6FC]">
                  {speed}
                  <span className="text-[#667C94]">/255</span>
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className="text-[10.5px] text-[#667C94]">Stream</span>
                <div className="flex items-center rounded-lg border border-white/[0.08] bg-[#060B14] p-0.5">
                  {(['low', 'med', 'high'] as const).map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => {
                        setQualityPreset(q);
                        void sendCommand({ action: 'quality', preset: q }, 'quality');
                      }}
                      className={`rounded-md px-2 py-0.5 text-[10px] font-medium capitalize transition-colors cursor-pointer ${
                        qualityPreset === q
                          ? 'bg-[var(--hud-accent)]/20 text-[#F1F6FC]'
                          : 'text-[#7D92A8] hover:text-white'
                      }`}
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <input
              type="range"
              min={80}
              max={255}
              value={speed}
              onChange={(e) => setSpeed(Number(e.target.value))}
              style={{
                background: `linear-gradient(to right, var(--hud-accent) 0%, var(--hud-accent) ${speedPct}%, rgba(255,255,255,0.1) ${speedPct}%, rgba(255,255,255,0.1) 100%)`,
              }}
              className="jarvis-slider"
              aria-label="Rover throttle speed"
            />
          </div>
        </div>

        {/* AI Vision Analysis Readout */}
        {visionNote && (
          <div className="max-h-24 overflow-y-auto rounded-xl border border-white/[0.07] bg-[#050A14]/90 px-3 py-2 text-[11.5px] leading-relaxed text-[#C8D9EC]">
            {visionNote}
          </div>
        )}
      </div>
    </aside>
  );
}
