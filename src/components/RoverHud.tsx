import React, { useEffect, useState, useCallback, useRef } from 'react';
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
  RefreshCw,
  Square,
  Wifi,
  WifiOff,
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

  // Compact launcher pill when minimized/collapsed
  if (!telemetry.hudVisible || minimized) {
    return (
      <button
        type="button"
        onClick={() => {
          setMinimized(false);
          if (!telemetry.hudVisible) toggleHud(true);
        }}
        className="fixed bottom-24 right-5 z-40 flex items-center gap-2 rounded-full border border-[#38d4e0]/45 bg-[#070E1A]/95 px-3.5 py-2 text-xs font-mono text-[#78ffe2] shadow-[0_0_24px_rgba(56,212,224,0.25)] backdrop-blur-xl hover:bg-[#0d1a2e] transition-all cursor-pointer"
      >
        <Bot className="h-4 w-4 text-[#38d4e0]" />
        <span>ROVER HUD</span>
        <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
      </button>
    );
  }

  const streamSrc = useSnapshotFallback
    ? `/api/rover/capture?t=${snapshotTick}`
    : `/api/rover/stream`;

  const dist = telemetry.lastDistanceCm;
  const distColor =
    dist === null
      ? 'text-slate-400 border-white/15 bg-black/70'
      : dist <= 20
      ? 'text-rose-300 border-rose-500/60 bg-rose-950/85'
      : dist <= 45
      ? 'text-amber-300 border-amber-400/50 bg-amber-950/85'
      : 'text-[#78ffe2] border-[#38d4e0]/40 bg-black/75';

  const distPct = dist === null ? 0 : Math.max(0, Math.min(100, Math.round((dist / 150) * 100)));

  return (
    <div className="fixed bottom-24 right-5 z-40 w-[352px] overflow-hidden rounded-2xl border border-[#38d4e0]/40 bg-[#060C16]/95 text-slate-100 shadow-[0_0_32px_rgba(56,212,224,0.22)] backdrop-blur-xl animate-in fade-in slide-in-from-right-4 duration-200">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/10 px-3 py-2.5">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-[#38d4e0]" />
          <span className="font-mono text-xs font-semibold tracking-wider text-[#78ffe2]">
            ROVER PILOT
          </span>
          <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10px] ${
            telemetry.connected
              ? 'bg-emerald-500/15 text-emerald-300'
              : 'bg-rose-500/15 text-rose-300'
          }`}>
            {telemetry.connected ? <Wifi className="h-2.5 w-2.5" /> : <WifiOff className="h-2.5 w-2.5" />}
            {telemetry.connected ? (telemetry.ip || 'ONLINE') : 'OFFLINE'}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            title="Toggle Keyboard Arrow Controls"
            onClick={() => setKeysEnabled((v) => !v)}
            className={`flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] border cursor-pointer ${
              keysEnabled
                ? 'border-[#38d4e0]/50 bg-[#38d4e0]/15 text-[#78ffe2]'
                : 'border-white/15 bg-white/5 text-slate-400'
            }`}
          >
            <Keyboard className="h-3 w-3" />
            {keysEnabled ? 'KEYS' : 'OFF'}
          </button>
          <button
            type="button"
            title="Disconnect Rover"
            onClick={() => sendCommand({ action: 'disconnect' }, 'disconnect')}
            className="rounded px-1.5 py-0.5 font-mono text-[10px] text-rose-300 hover:bg-rose-500/20 cursor-pointer"
          >
            Disc
          </button>
          <button
            type="button"
            title="Refresh status"
            onClick={() => fetchStatus(true)}
            className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Minimize"
            onClick={() => setMinimized(true)}
            className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Close HUD"
            onClick={() => toggleHud(false)}
            className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Live Camera Feed */}
      <div className="relative aspect-[4/3] w-full bg-black/90">
        {telemetry.connected && telemetry.cameraReady ? (
          <img
            src={streamSrc}
            alt="Rover Live Feed"
            onError={() => {
              if (!useSnapshotFallback) setUseSnapshotFallback(true);
            }}
            className={`h-full w-full object-cover transition-transform ${flip180 ? 'rotate-180' : ''}`}
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-slate-500">
            <Camera className="h-7 w-7 opacity-50" />
            <span className="font-mono text-[11px]">Camera initializing...</span>
          </div>
        )}

        {/* Top-left LIVE + Live Distance Readout */}
        <div className="pointer-events-none absolute top-2 left-2 flex items-center gap-1.5">
          <span className="flex items-center gap-1 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] text-rose-300 backdrop-blur-sm">
            <span className="h-1.5 w-1.5 rounded-full bg-rose-500 animate-pulse" />
            {useSnapshotFallback ? 'SNAP' : 'LIVE'}
          </span>
          <span className={`rounded border px-1.5 py-0.5 font-mono text-[11px] font-semibold backdrop-blur-sm ${distColor}`}>
            {dist !== null ? `${dist} cm` : '-- cm'}
          </span>
        </div>

        {/* Top-right 180 flip + UART Status */}
        <div className="absolute top-2 right-2 flex items-center gap-1">
          <button
            type="button"
            title="Flip camera 180°"
            onClick={() => setFlip180((v) => !v)}
            className={`rounded border px-1.5 py-0.5 font-mono text-[10px] cursor-pointer ${
              flip180
                ? 'border-[#38d4e0]/60 bg-[#38d4e0]/20 text-[#78ffe2]'
                : 'border-white/20 bg-black/70 text-slate-300 hover:text-white'
            }`}
          >
            180°
          </button>
          {telemetry.uartDetected ? (
            <span className="rounded bg-emerald-950/85 border border-emerald-400/40 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
              UNO LINKED
            </span>
          ) : (
            <button
              type="button"
              onClick={() => sendCommand({ action: 'scan_uart' }, 'scan_uart')}
              className="rounded bg-amber-950/90 border border-amber-400/50 px-1.5 py-0.5 font-mono text-[10px] text-amber-300 hover:bg-amber-900/90 cursor-pointer"
            >
              {busyAction === 'scan_uart' ? 'SCANNING...' : 'NO UNO · SCAN'}
            </button>
          )}
        </div>

        {/* Bottom proximity bar */}
        <div className="pointer-events-none absolute bottom-0 left-0 right-0 h-1 bg-black/60">
          <div
            className={`h-full transition-all duration-200 ${
              dist === null
                ? 'bg-slate-600'
                : dist <= 20
                ? 'bg-rose-500'
                : dist <= 45
                ? 'bg-amber-400'
                : 'bg-[#38d4e0]'
            }`}
            style={{ width: `${distPct}%` }}
          />
        </div>
      </div>

      {/* Pilot Controls */}
      <div className="space-y-2.5 p-3">
        <div className="flex items-center justify-between gap-3">
          {/* Interactive Hold-to-Drive Arrow Pad */}
          <div className="grid grid-cols-3 gap-1">
            <div />
            <button
              type="button"
              onMouseDown={() => startDrive('forward')}
              onMouseUp={stopDrive}
              onMouseLeave={() => activeDirRef.current === 'forward' && stopDrive()}
              onTouchStart={(e) => { e.preventDefault(); startDrive('forward'); }}
              onTouchEnd={stopDrive}
              className={`flex h-8 w-8 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                activeDir === 'forward'
                  ? 'border-[#78ffe2] bg-[#38d4e0]/35 shadow-[0_0_12px_rgba(120,255,226,0.45)]'
                  : 'border-white/15 bg-white/5 hover:bg-[#38d4e0]/20'
              }`}
              title="Forward (↑ / W)"
            >
              <ArrowUp className="h-4 w-4 text-[#78ffe2]" />
            </button>
            <div />
            <button
              type="button"
              onMouseDown={() => startDrive('left')}
              onMouseUp={stopDrive}
              onMouseLeave={() => activeDirRef.current === 'left' && stopDrive()}
              onTouchStart={(e) => { e.preventDefault(); startDrive('left'); }}
              onTouchEnd={stopDrive}
              className={`flex h-8 w-8 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                activeDir === 'left'
                  ? 'border-[#78ffe2] bg-[#38d4e0]/35 shadow-[0_0_12px_rgba(120,255,226,0.45)]'
                  : 'border-white/15 bg-white/5 hover:bg-[#38d4e0]/20'
              }`}
              title="Turn Left (← / A)"
            >
              <ArrowLeft className="h-4 w-4 text-[#78ffe2]" />
            </button>
            <button
              type="button"
              onClick={() => {
                stopDrive();
                void sendCommand({ action: 'stop' }, 'stop');
              }}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-rose-500/40 bg-rose-500/20 hover:bg-rose-500/35 cursor-pointer"
              title="Stop (Space)"
            >
              <Square className="h-3.5 w-3.5 text-rose-300 fill-rose-400" />
            </button>
            <button
              type="button"
              onMouseDown={() => startDrive('right')}
              onMouseUp={stopDrive}
              onMouseLeave={() => activeDirRef.current === 'right' && stopDrive()}
              onTouchStart={(e) => { e.preventDefault(); startDrive('right'); }}
              onTouchEnd={stopDrive}
              className={`flex h-8 w-8 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                activeDir === 'right'
                  ? 'border-[#78ffe2] bg-[#38d4e0]/35 shadow-[0_0_12px_rgba(120,255,226,0.45)]'
                  : 'border-white/15 bg-white/5 hover:bg-[#38d4e0]/20'
              }`}
              title="Turn Right (→ / D)"
            >
              <ArrowRight className="h-4 w-4 text-[#78ffe2]" />
            </button>
            <div />
            <button
              type="button"
              onMouseDown={() => startDrive('backward')}
              onMouseUp={stopDrive}
              onMouseLeave={() => activeDirRef.current === 'backward' && stopDrive()}
              onTouchStart={(e) => { e.preventDefault(); startDrive('backward'); }}
              onTouchEnd={stopDrive}
              className={`flex h-8 w-8 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                activeDir === 'backward'
                  ? 'border-[#78ffe2] bg-[#38d4e0]/35 shadow-[0_0_12px_rgba(120,255,226,0.45)]'
                  : 'border-white/15 bg-white/5 hover:bg-[#38d4e0]/20'
              }`}
              title="Reverse (↓ / S)"
            >
              <ArrowDown className="h-4 w-4 text-[#78ffe2]" />
            </button>
            <div />
          </div>

          {/* Right side: Live Telemetry + Jarvis Co-Pilot Vision */}
          <div className="flex flex-1 flex-col gap-1.5">
            <div className="rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 font-mono text-[10px] text-slate-300">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">DISTANCE</span>
                <span className="font-semibold text-[#78ffe2]">
                  {dist !== null ? `${dist} cm` : '-- cm'}
                </span>
              </div>
              <div className="mt-0.5 text-[9px] text-slate-400">
                {keysEnabled ? 'Arrows/WASD drive · Q/E pan · Space stop' : 'Keyboard driving paused'}
              </div>
            </div>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => sendCommand({ action: 'capture' }, 'capture')}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-[#38d4e0]/40 bg-[#38d4e0]/15 px-2.5 py-1.5 font-mono text-[11px] font-medium text-[#78ffe2] hover:bg-[#38d4e0]/25 disabled:opacity-50 cursor-pointer"
            >
              <Eye className="h-3.5 w-3.5" />
              {busyAction === 'capture' ? 'Asking Jarvis...' : 'Ask Jarvis What He Sees'}
            </button>
          </div>
        </div>

        {/* Sliders: Servo Pan & Speed */}
        <div className="space-y-1.5 border-t border-white/10 pt-2">
          <div className="flex items-center justify-between font-mono text-[10px] text-slate-400">
            <span>SERVO PAN: {servoAngle}° (CTR {telemetry.servoCenterDeg ?? 60}°)</span>
            <div className="flex gap-1">
              <button
                type="button"
                title="Save current angle as straight-ahead center"
                onClick={() => sendCommand({ action: 'set_servo_center', angle: servoAngle }, 'center')}
                className="rounded bg-[#38d4e0]/15 px-1.5 py-0.5 text-[9px] text-[#78ffe2] hover:bg-[#38d4e0]/25 cursor-pointer"
              >
                Set Ctr
              </button>
              {[
                { label: 'L', deg: Math.min(180, (telemetry.servoCenterDeg ?? 60) + 55) },
                { label: 'C', deg: telemetry.servoCenterDeg ?? 60 },
                { label: 'R', deg: Math.max(0, (telemetry.servoCenterDeg ?? 60) - 55) },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setServoAngle(preset.deg);
                    sendCommand({ action: 'servo', servo: 1, angle: preset.deg }, 'servo');
                  }}
                  className="rounded bg-white/5 px-1.5 py-0.5 text-[9px] text-slate-300 hover:bg-white/15 cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
          <input
            type="range"
            min={0}
            max={180}
            value={servoAngle}
            onChange={(e) => setServoAngle(Number(e.target.value))}
            onMouseUp={() => sendCommand({ action: 'servo', servo: 1, angle: servoAngle }, 'servo')}
            onTouchEnd={() => sendCommand({ action: 'servo', servo: 1, angle: servoAngle }, 'servo')}
            className="h-1.5 w-full accent-[#38d4e0] cursor-pointer"
          />

          <div className="flex items-center justify-between font-mono text-[10px] text-slate-400">
            <span>SPEED: {speed}/255</span>
            <div className="flex items-center gap-1">
              <span className="text-[9px] text-slate-500">CAM:</span>
              {(['low', 'med', 'high'] as const).map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => {
                    setQualityPreset(q);
                    void sendCommand({ action: 'quality', preset: q }, 'quality');
                  }}
                  className={`rounded px-1.5 py-0.5 text-[9px] uppercase cursor-pointer ${
                    qualityPreset === q
                      ? 'bg-[#38d4e0]/25 text-[#78ffe2] border border-[#38d4e0]/50'
                      : 'bg-white/5 text-slate-400 hover:bg-white/15'
                  }`}
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
          <input
            type="range"
            min={80}
            max={255}
            value={speed}
            onChange={(e) => setSpeed(Number(e.target.value))}
            className="h-1.5 w-full accent-emerald-400 cursor-pointer"
          />
        </div>

        {/* Jarvis Vision Note (only when asked or an action ran) */}
        {visionNote && (
          <div className="max-h-20 overflow-y-auto rounded-lg border border-white/10 bg-black/40 p-2 font-mono text-[10px] leading-relaxed text-slate-300">
            {visionNote}
          </div>
        )}
      </div>
    </div>
  );
}
