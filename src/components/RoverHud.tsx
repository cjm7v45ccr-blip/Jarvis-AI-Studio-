import { useEffect, useState, useCallback, useRef } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Bot,
  Camera,
  Check,
  ChevronDown,
  Compass,
  Crosshair,
  Eye,
  EyeOff,
  FlipHorizontal2,
  Keyboard,
  Link2,
  Play,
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
  steeringTrim?: number;
  qualityPreset?: 'low' | 'med' | 'high';
  hudVisible: boolean;
  lastUpdatedAt: number;
  recentLog: RoverLogEntry[];
}

type DriveDir = 'forward' | 'backward' | 'left' | 'right';
type TurnDegrees = 45 | 90 | 180;

interface TurnSpec {
  direction: 'left' | 'right';
  degrees: TurnDegrees;
  key: string;
}

const TURN_CAL_STORAGE_KEY = 'jarvis_rover_ms_per_90';
const MIRROR_X_STORAGE_KEY = 'jarvis_rover_mirror_x';
const STEERING_TRIM_STORAGE_KEY = 'jarvis_rover_steering_trim';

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

function loadSavedMirrorX(): boolean {
  try {
    const raw = window.localStorage.getItem(MIRROR_X_STORAGE_KEY);
    if (raw === '0' || raw === 'false') return false;
    if (raw === '1' || raw === 'true') return true;
  } catch {
    // ignore storage errors
  }
  // Default to true to correct inverted horizontal sensor view on Elegoo V4
  return true;
}

function loadSavedSteeringTrim(): number {
  try {
    const raw = window.localStorage.getItem(STEERING_TRIM_STORAGE_KEY);
    if (raw !== null) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed >= -25 && parsed <= 25) {
        return Math.round(parsed);
      }
    }
  } catch {
    // ignore storage errors
  }
  return 0;
}

/**
 * Computes perspective-foreshortened holographic SVG paths overlaid on the camera
 * floor plane for 45°, 90°, and 180° turns so the pilot sees the exact intended arc
 * before executing the maneuver.
 */
function TurnPreviewPathOverlay({
  turn,
  isExecuting,
  isArmed,
  durationMs,
  distanceCm,
}: {
  turn: TurnSpec | null;
  isExecuting: boolean;
  isArmed: boolean;
  durationMs: number;
  distanceCm: number | null;
}) {
  const isDangerClose = distanceCm !== null && distanceCm <= 20;
  const isCautionClose = distanceCm !== null && distanceCm > 20 && distanceCm <= 45;
  const strokeColor = isDangerClose
    ? '#fb7185'
    : isCautionClose
      ? '#fbbf24'
      : 'var(--hud-accent)';

  if (!turn) {
    // Subtle idle ground-plane alignment rails when Preview Path is ON but no turn is hovered/armed
    return (
      <svg
        viewBox="0 0 800 480"
        preserveAspectRatio="xMidYMax slice"
        className="pointer-events-none absolute inset-0 h-full w-full"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M 305 468 L 352 308"
          stroke={strokeColor}
          strokeWidth="1.2"
          strokeDasharray="6 8"
          strokeOpacity="0.28"
        />
        <path
          d="M 495 468 L 448 308"
          stroke={strokeColor}
          strokeWidth="1.2"
          strokeDasharray="6 8"
          strokeOpacity="0.28"
        />
        <path
          d="M 332 375 Q 400 364 468 375"
          stroke={strokeColor}
          strokeWidth="1"
          strokeOpacity="0.22"
        />
        <path
          d="M 352 308 Q 400 299 448 308"
          stroke={strokeColor}
          strokeWidth="1"
          strokeOpacity="0.26"
        />
      </svg>
    );
  }

  const isLeft = turn.direction === 'left';
  const sign = isLeft ? -1 : 1;

  // Centerline & dual track perspective paths tailored per turn angle
  let centerPath = '';
  let innerTrackPath = '';
  let outerTrackPath = '';
  let ribbonFillPath = '';
  let arrowPoints = '';
  let badgeX = 400;
  let badgeY = 230;
  let subtitle = `${turn.degrees}° ${isLeft ? 'LEFT' : 'RIGHT'}`;

  if (turn.degrees === 45) {
    const endX = 400 + sign * 185;
    const endY = 235;
    const ctrlX = 400 + sign * 35;
    const ctrlY = 315;
    centerPath = `M 400 458 Q ${ctrlX} ${ctrlY} ${endX} ${endY}`;
    innerTrackPath = `M ${400 + sign * 62} 465 Q ${400 + sign * 86} 348 ${400 + sign * 228} 256`;
    outerTrackPath = `M ${400 - sign * 62} 465 Q ${400 - sign * 16} 290 ${400 + sign * 142} 214`;
    ribbonFillPath = `M ${400 - sign * 62} 465 Q ${400 - sign * 16} 290 ${400 + sign * 142} 214 L ${400 + sign * 228} 256 Q ${400 + sign * 86} 348 ${400 + sign * 62} 465 Z`;
    // Angled 45° chevron arrowhead pointing toward (endX, endY)
    arrowPoints = isLeft
      ? `${endX - 8},${endY - 6} ${endX + 14},${endY - 12} ${endX + 4},${endY + 12}`
      : `${endX + 8},${endY - 6} ${endX - 14},${endY - 12} ${endX - 4},${endY + 12}`;
    badgeX = endX;
    badgeY = endY - 26;
  } else if (turn.degrees === 90) {
    const endX = 400 + sign * 275;
    const endY = 305;
    const ctrlX = 400 + sign * 18;
    const ctrlY = 302;
    centerPath = `M 400 458 Q ${ctrlX} ${ctrlY} ${endX} ${endY}`;
    innerTrackPath = `M ${400 + sign * 64} 465 Q ${400 + sign * 76} 346 ${400 + sign * 275} 346`;
    outerTrackPath = `M ${400 - sign * 64} 465 Q ${400 - sign * 38} 260 ${400 + sign * 275} 264`;
    ribbonFillPath = `M ${400 - sign * 64} 465 Q ${400 - sign * 38} 260 ${400 + sign * 275} 264 L ${400 + sign * 275} 346 Q ${400 + sign * 76} 346 ${400 + sign * 64} 465 Z`;
    arrowPoints = isLeft
      ? `${endX - 14},${endY} ${endX + 8},${endY - 13} ${endX + 8},${endY + 13}`
      : `${endX + 14},${endY} ${endX - 8},${endY - 13} ${endX - 8},${endY + 13}`;
    badgeX = 400 + sign * 218;
    badgeY = 242;
  } else {
    // 180° full about-face U-turn / spin arc around rover pivot
    subtitle = '180° ABOUT-FACE';
    centerPath = 'M 400 448 C 400 320, 560 300, 550 370 C 542 428, 345 436, 286 382';
    innerTrackPath = 'M 442 454 C 446 355, 514 344, 506 372 C 498 398, 376 404, 336 378';
    outerTrackPath = 'M 356 454 C 350 282, 608 262, 594 374 C 580 462, 314 468, 248 394';
    ribbonFillPath =
      'M 356 454 C 350 282, 608 262, 594 374 C 580 462, 314 468, 248 394 L 336 378 C 376 404, 498 398, 506 372 C 514 344, 446 355, 442 454 Z';
    arrowPoints = '272,370 298,370 282,395';
    badgeX = 400;
    badgeY = 264;
  }

  return (
    <motion.svg
      key={`${turn.key}-${isExecuting ? 'exec' : 'prev'}`}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      viewBox="0 0 800 480"
      preserveAspectRatio="xMidYMax slice"
      className="pointer-events-none absolute inset-0 h-full w-full"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <filter id="roverPathGlow" x="-25%" y="-25%" width="150%" height="150%">
          <feGaussianBlur stdDeviation="4" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <linearGradient id="roverRibbonGrad" x1="400" y1="465" x2="400" y2="210" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
          <stop offset="65%" stopColor={strokeColor} stopOpacity="0.14" />
          <stop offset="100%" stopColor={strokeColor} stopOpacity="0.04" />
        </linearGradient>
      </defs>

      {/* Translucent holographic swept corridor */}
      <path d={ribbonFillPath} fill="url(#roverRibbonGrad)" />

      {/* Outer & inner wheel-track boundary rails */}
      <path
        d={outerTrackPath}
        stroke={strokeColor}
        strokeWidth="1.6"
        strokeOpacity="0.55"
        strokeDasharray="6 6"
      />
      <path
        d={innerTrackPath}
        stroke={strokeColor}
        strokeWidth="1.6"
        strokeOpacity="0.55"
        strokeDasharray="6 6"
      />

      {/* Primary illuminated Preview Path arc with animated directional flow */}
      <path
        d={centerPath}
        stroke={strokeColor}
        strokeWidth={isExecuting ? '4.5' : '3.5'}
        strokeLinecap="round"
        strokeDasharray="14 10"
        filter="url(#roverPathGlow)"
      >
        <animate
          attributeName="stroke-dashoffset"
          from="48"
          to="0"
          dur={isExecuting ? '0.45s' : '0.95s'}
          repeatCount="indefinite"
        />
      </path>

      {/* Origin anchor reticle at rover front bumper */}
      <circle cx="400" cy="456" r="6" fill={strokeColor} fillOpacity="0.9" filter="url(#roverPathGlow)" />
      <circle cx="400" cy="456" r="12" stroke={strokeColor} strokeWidth="1.4" strokeOpacity="0.5" />

      {/* Destination directional arrowhead */}
      <polygon points={arrowPoints} fill={strokeColor} filter="url(#roverPathGlow)" />

      {/* Holographic endpoint telemetry tag */}
      <g transform={`translate(${badgeX}, ${badgeY})`}>
        <rect
          x="-82"
          y="-22"
          width="164"
          height="40"
          rx="10"
          fill="rgba(4, 10, 22, 0.82)"
          stroke={strokeColor}
          strokeWidth="1.2"
          strokeOpacity="0.75"
        />
        <text
          x="0"
          y="-5"
          textAnchor="middle"
          fill="#F5FAFF"
          fontSize="12"
          fontWeight="700"
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          letterSpacing="0.06em"
        >
          {subtitle}
        </text>
        <text
          x="0"
          y="11"
          textAnchor="middle"
          fill="#A9C1DA"
          fontSize="9.5"
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        >
          {isExecuting
            ? 'EXECUTING MANEUVER'
            : isArmed
              ? `LOCKED · ${durationMs}ms · CLICK EXECUTE`
              : `PREVIEW · ${durationMs}ms`}
        </text>
      </g>
    </motion.svg>
  );
}

export function RoverHud() {
  const [telemetry, setTelemetry] = useState<RoverTelemetry | null>(null);
  const [minimized, setMinimized] = useState(false);
  const [speed, setSpeed] = useState(180);
  const [servoAngle, setServoAngle] = useState(60);
  const [turnMsPer90, setTurnMsPer90] = useState<number>(loadSavedTurnMsPer90);
  const [steeringTrim, setSteeringTrim] = useState<number>(loadSavedSteeringTrim);
  const [steeringSavedFlash, setSteeringSavedFlash] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [activeTurn, setActiveTurn] = useState<TurnSpec | null>(null);
  const [hoveredTurn, setHoveredTurn] = useState<TurnSpec | null>(null);
  const [armedTurn, setArmedTurn] = useState<TurnSpec | null>(null);
  const [previewPathEnabled, setPreviewPathEnabled] = useState(true);
  const [visionNote, setVisionNote] = useState<string | null>(null);
  const [useSnapshotFallback, setUseSnapshotFallback] = useState(false);
  const [snapshotTick, setSnapshotTick] = useState(0);
  const [streamNonce, setStreamNonce] = useState(0);
  const [flip180, setFlip180] = useState(false);
  const [mirrorX, setMirrorX] = useState<boolean>(loadSavedMirrorX);
  const [qualityPreset, setQualityPreset] = useState<'low' | 'med' | 'high'>('med');
  const [whiteLedOn, setWhiteLedOn] = useState(false);
  const [redLedOn, setRedLedOn] = useState(false);
  const [keysEnabled, setKeysEnabled] = useState(true);
  const [activeDir, setActiveDir] = useState<DriveDir | null>(null);
  const [tuneOpen, setTuneOpen] = useState(false);
  const [steeringCalOpen, setSteeringCalOpen] = useState(false);
  const [cleanView, setCleanView] = useState(false);
  const [customUrl, setCustomUrl] = useState('');

  const activeDirRef = useRef<DriveDir | null>(null);
  const speedRef = useRef(speed);
  const servoAngleRef = useRef(servoAngle);
  const steeringTrimRef = useRef(steeringTrim);
  const keepaliveRef = useRef<number | null>(null);
  const roverWsRef = useRef<WebSocket | null>(null);

  speedRef.current = speed;
  servoAngleRef.current = servoAngle;
  steeringTrimRef.current = steeringTrim;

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
        if (
          json.telemetry.qualityPreset === 'low' ||
          json.telemetry.qualityPreset === 'med' ||
          json.telemetry.qualityPreset === 'high'
        ) {
          setQualityPreset(json.telemetry.qualityPreset);
        }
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
      setArmedTurn(null);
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
          trim: steeringTrimRef.current,
        });
      };
      sendMove();
      keepaliveRef.current = window.setInterval(sendMove, 220);
    },
    [sendFastRc]
  );

  const executePrecisionTurn = useCallback(
    async (turn: TurnSpec) => {
      if (activeTurn) return;
      stopDrive();
      setArmedTurn(null);
      soundFx.play('target_lock');

      if (!telemetry?.connected) {
        setVisionNote(`Rover offline — connect to execute ${turn.degrees}° ${turn.direction} turn.`);
        return;
      }

      setActiveTurn(turn);
      try {
        await sendCommand(
          {
            action: 'turn',
            direction: turn.direction,
            degrees: turn.degrees,
            speed: Math.max(185, speedRef.current),
            ms_per_90: turnMsPer90,
            steering_trim: steeringTrimRef.current,
          },
          `turn_${turn.key}`
        );
      } finally {
        setActiveTurn(null);
      }
    },
    [activeTurn, stopDrive, telemetry?.connected, sendCommand, turnMsPer90]
  );

  const handleTurnButtonClick = useCallback(
    (direction: 'left' | 'right', degrees: TurnDegrees) => {
      const spec: TurnSpec = { direction, degrees, key: `${direction}-${degrees}` };
      if (previewPathEnabled) {
        // First click arms & displays the Preview Path arc; clicking the same button again executes immediately
        if (armedTurn?.key === spec.key) {
          void executePrecisionTurn(spec);
        } else {
          soundFx.play('hud_click');
          setArmedTurn(spec);
        }
      } else {
        void executePrecisionTurn(spec);
      }
    },
    [previewPathEnabled, armedTurn, executePrecisionTurn]
  );

  const updateTurnCalibration = useCallback((nextMs: number) => {
    const clamped = Math.max(180, Math.min(1200, Math.round(nextMs)));
    setTurnMsPer90(clamped);
    try {
      window.localStorage.setItem(TURN_CAL_STORAGE_KEY, String(clamped));
    } catch {
      // ignore
    }
  }, []);

  const updateSteeringTrim = useCallback((nextTrim: number) => {
    const clamped = Math.max(-25, Math.min(25, Math.round(nextTrim)));
    setSteeringTrim(clamped);
    try {
      window.localStorage.setItem(STEERING_TRIM_STORAGE_KEY, String(clamped));
    } catch {
      // ignore
    }
  }, []);

  const saveSteeringNeutral = useCallback(async () => {
    soundFx.play('complete');
    try {
      window.localStorage.setItem(STEERING_TRIM_STORAGE_KEY, String(steeringTrimRef.current));
    } catch {
      // ignore
    }
    await sendCommand({ action: 'set_steering_trim', trim: steeringTrimRef.current }, 'steering_trim');
    setSteeringSavedFlash(true);
    window.setTimeout(() => setSteeringSavedFlash(false), 1800);
  }, [sendCommand]);

  const runSteeringTest = useCallback(async () => {
    soundFx.play('target_lock');
    if (!telemetry?.connected) {
      setVisionNote('Rover offline — connect rover to run the straight alignment test pulse.');
      return;
    }
    await sendCommand({ action: 'test_steering', trim: steeringTrimRef.current, duration_ms: 650 }, 'test_steering');
  }, [telemetry?.connected, sendCommand]);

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

  // Escape & Enter keys for modal/armed turn flow
  useEffect(() => {
    if (!telemetry?.hudVisible || minimized) return;
    const onModalKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        stopDrive();
        if (armedTurn) {
          setArmedTurn(null);
        } else if (steeringCalOpen) {
          setSteeringCalOpen(false);
        } else if (tuneOpen) {
          setTuneOpen(false);
        } else {
          void toggleHud(false);
        }
      } else if (e.key === 'Enter' && armedTurn && !activeTurn) {
        const el = e.target;
        if (el instanceof HTMLElement && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) return;
        e.preventDefault();
        void executePrecisionTurn(armedTurn);
      }
    };
    window.addEventListener('keydown', onModalKey);
    return () => window.removeEventListener('keydown', onModalKey);
  }, [
    telemetry?.hudVisible,
    minimized,
    tuneOpen,
    steeringCalOpen,
    armedTurn,
    activeTurn,
    stopDrive,
    toggleHud,
    executePrecisionTurn,
  ]);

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
        setArmedTurn(null);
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

  const toggleMirrorX = () => {
    soundFx.play('hud_click');
    setMirrorX((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(MIRROR_X_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleQualityChange = async (q: 'low' | 'med' | 'high') => {
    if (busyAction === 'quality') return;
    soundFx.play('hud_click');
    const prev = qualityPreset;
    setQualityPreset(q);

    if (!telemetry.connected) {
      setVisionNote('Rover offline — connect rover to apply stream quality.');
      return;
    }

    const res = await sendCommand({ action: 'quality', preset: q }, 'quality');
    if (res && res.ok) {
      // Reconnect MJPEG stream & bump snapshot tick so the new sensor resolution renders immediately
      setStreamNonce((n) => n + 1);
      setSnapshotTick((t) => t + 1);
      if (res.data && res.data.framesizeOk === false) {
        setVisionNote('Quality updated (note: reflash rover firmware to unlock full 640×480 High VGA frames).');
      }
    } else {
      setQualityPreset(prev);
    }
  };

  const streamSrc = useSnapshotFallback
    ? `/api/rover/capture?q=${qualityPreset}&t=${snapshotTick}`
    : `/api/rover/stream?q=${qualityPreset}&n=${streamNonce}`;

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

  // Active turn displayed by the Preview Path overlay: Executing > Hovered > Armed
  const displayedPathTurn: TurnSpec | null = activeTurn
    ? activeTurn
    : previewPathEnabled
      ? hoveredTurn ?? armedTurn
      : null;

  const displayedTurnDurationMs = displayedPathTurn
    ? Math.round((displayedPathTurn.degrees / 90) * turnMsPer90)
    : 0;

  const holoBtnBase =
    'backdrop-blur-md border transition-all duration-150 cursor-pointer select-none active:scale-95';
  const holoGlass =
    'bg-[#050B16]/58 border-[var(--hud-accent)]/36 text-[#EAF3FF] hover:bg-[var(--hud-accent)]/22 hover:border-[var(--hud-accent)]/80 hover:text-white shadow-[0_4px_18px_rgba(0,0,0,0.45)]';
  const holoActive =
    'bg-[var(--hud-accent)]/34 border-[var(--hud-accent)] text-white shadow-[0_0_24px_var(--hud-accent-glow)]';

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
        className="fixed inset-0 z-[80] flex items-center justify-center bg-[#02050B]/78 backdrop-blur-md p-2 sm:p-5"
      >
        <motion.section
          role="dialog"
          aria-modal="true"
          aria-label="Rover Optical Cockpit"
          initial={{ opacity: 0, scale: 0.94, y: 14 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 10 }}
          transition={{ type: 'spring', stiffness: 360, damping: 30 }}
          className="jarvis-hud-plate relative w-full max-w-[1100px] h-[min(86vh,680px)] min-h-[440px] overflow-hidden rounded-2xl border border-[var(--hud-accent)]/40 bg-[#03060C] text-[#EEF4FC] shadow-[0_36px_110px_rgba(0,0,0,0.92),0_0_54px_var(--hud-accent-soft)]"
        >
          {/* ================================================================ */}
          {/* LAYER 1: FULL-BLEED LIVE CAMERA VIEWPORT                         */}
          {/* ================================================================ */}
          <div className="absolute inset-0 bg-[#03060C]">
            {telemetry.connected && telemetry.cameraReady ? (
              <img
                key={useSnapshotFallback ? 'snap' : `stream-${streamNonce}`}
                src={streamSrc}
                alt="Rover live optical feed"
                onError={() => {
                  if (!useSnapshotFallback) setUseSnapshotFallback(true);
                }}
                className={`h-full w-full object-cover transition-transform duration-300 ${
                  flip180 ? 'rotate-180' : ''
                } ${mirrorX ? '-scale-x-100' : ''}`}
              />
            ) : (
              <div className="relative flex h-full w-full flex-col items-center justify-center bg-[radial-gradient(ellipse_at_center,rgba(24,42,68,0.28)_0%,rgba(3,6,12,0.98)_74%)] pb-24">
                <div
                  className="pointer-events-none absolute inset-0 opacity-20"
                  style={{
                    backgroundImage:
                      'linear-gradient(to right, rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.06) 1px, transparent 1px)',
                    backgroundSize: '48px 48px',
                  }}
                />

                {/* Center standby connection card — offset upward so floor preview arc & bottom controls stay unobstructed */}
                <div className="relative z-10 flex max-w-sm flex-col items-center gap-2.5 rounded-2xl border border-[var(--hud-accent)]/28 bg-[#050A14]/78 px-5 py-4 text-center backdrop-blur-md">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--hud-accent)]/35 bg-[var(--hud-accent)]/12 text-[var(--hud-accent)]">
                    <Camera className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="font-display text-sm font-semibold text-[#F1F6FC]">
                      {telemetry.connected ? 'Initializing Optical Feed' : 'Optical Feed Standby'}
                    </div>
                    <p className="mt-0.5 text-[11.5px] text-[#8AA0B8]">
                      {telemetry.connected
                        ? 'Establishing live MJPEG stream from rover camera.'
                        : 'Hover or tap the turn buttons below to preview turn arcs, or connect your rover.'}
                    </p>
                  </div>

                  {!telemetry.connected && (
                    <div className="mt-0.5 flex w-full items-center gap-1.5">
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
                  )}
                </div>
              </div>
            )}
          </div>

          {/* ================================================================ */}
          {/* LAYER 2: HOLOGRAPHIC RETICLE & LIVE TURN PREVIEW PATH OVERLAY    */}
          {/* ================================================================ */}
          <div
            className={`pointer-events-none absolute inset-0 z-10 transition-opacity duration-300 ${
              cleanView ? 'opacity-25' : 'opacity-100'
            }`}
          >
            {/* Measured Top & Bottom Edge Scrims */}
            <div className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/82 via-black/38 to-transparent" />
            <div className="absolute inset-x-0 bottom-0 h-52 bg-gradient-to-t from-black/88 via-black/42 to-transparent" />

            {/* Calibrated Inner Optical Corner Brackets */}
            <span className="absolute top-3 left-3 h-5 w-5 border-t-2 border-l-2 border-[var(--hud-accent)]/65 rounded-tl-sm" />
            <span className="absolute top-3 right-3 h-5 w-5 border-t-2 border-r-2 border-[var(--hud-accent)]/65 rounded-tr-sm" />
            <span className="absolute bottom-3 left-3 h-5 w-5 border-b-2 border-l-2 border-[var(--hud-accent)]/65 rounded-bl-sm" />
            <span className="absolute bottom-3 right-3 h-5 w-5 border-b-2 border-r-2 border-[var(--hud-accent)]/65 rounded-br-sm" />

            {/* Projected Holographic Turn Path Arc directly over the camera view */}
            <AnimatePresence>
              {(previewPathEnabled || activeTurn) && (
                <TurnPreviewPathOverlay
                  turn={displayedPathTurn}
                  isExecuting={Boolean(activeTurn)}
                  isArmed={Boolean(armedTurn && !hoveredTurn && !activeTurn)}
                  durationMs={displayedTurnDurationMs}
                  distanceCm={dist}
                />
              )}
            </AnimatePresence>

            {/* Center Tactical Crosshair & Azimuth Horizon */}
            <svg
              viewBox="0 0 400 240"
              className="absolute inset-0 m-auto h-[54%] w-[54%] max-w-[440px] opacity-55"
              fill="none"
              aria-hidden="true"
            >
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
              <circle
                cx="200"
                cy="120"
                r="24"
                stroke={reticleStroke}
                strokeWidth="1"
                strokeDasharray="6 6"
                strokeOpacity="0.6"
              />
              <circle cx="200" cy="120" r="2" fill={reticleStroke} fillOpacity="0.85" />
              <line x1="164" y1="120" x2="188" y2="120" stroke={reticleStroke} strokeWidth="1" strokeOpacity="0.6" />
              <line x1="212" y1="120" x2="236" y2="120" stroke={reticleStroke} strokeWidth="1" strokeOpacity="0.6" />
              <line x1="200" y1="88" x2="200" y2="108" stroke={reticleStroke} strokeWidth="1" strokeOpacity="0.5" />
              <line x1="200" y1="132" x2="200" y2="152" stroke={reticleStroke} strokeWidth="1" strokeOpacity="0.5" />

              {/* Servo Pan Azimuth Scale */}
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
              <polygon
                points={`${200 - Math.max(-50, Math.min(50, panOffsetDeg * 0.75))},49 ${
                  196 - Math.max(-50, Math.min(50, panOffsetDeg * 0.75))
                },55 ${204 - Math.max(-50, Math.min(50, panOffsetDeg * 0.75))},55`}
                fill={reticleStroke}
                fillOpacity="0.9"
              />
            </svg>

            {/* Live Active Precision Turn Badge */}
            <AnimatePresence>
              {activeTurn && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.85 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  className="absolute left-1/2 top-20 -translate-x-1/2 flex items-center gap-2.5 rounded-xl border border-[var(--hud-accent)]/65 bg-[#040A16]/80 px-4 py-2 backdrop-blur-md shadow-[0_0_28px_var(--hud-accent-glow)]"
                >
                  {activeTurn.direction === 'left' ? (
                    <RotateCcw className="h-4 w-4 text-[var(--hud-accent)] animate-spin" style={{ animationDirection: 'reverse' }} />
                  ) : (
                    <RotateCw className="h-4 w-4 text-[var(--hud-accent)] animate-spin" />
                  )}
                  <span className="font-mono text-sm font-semibold tabular-nums text-white">
                    Turning {activeTurn.degrees}° {activeTurn.direction}
                  </span>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* ================================================================ */}
          {/* LAYER 3: TOP HOLOGRAPHIC HEADER OVERLAY (DIRECTLY ON CAMERA)     */}
          {/* ================================================================ */}
          <div className="absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-2 px-3.5 py-3 sm:px-5">
            {/* Left: Identity & Unboxed Live Telemetry */}
            <div className="flex min-w-0 items-center gap-2.5">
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
              className={`hidden md:flex flex-col items-center rounded-xl border border-white/[0.12] bg-[#040914]/58 px-3.5 py-1.5 backdrop-blur-md transition-opacity duration-300 ${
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
              <div className="mt-1 h-[3px] w-24 overflow-hidden rounded-full bg-white/15">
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

              {/* Preview Path Toggle */}
              <button
                type="button"
                title={
                  previewPathEnabled
                    ? 'Preview Path ON: hover or click a turn button to preview its arc before executing'
                    : 'Preview Path OFF: click to enable holographic turn arc preview'
                }
                onClick={() => {
                  soundFx.play('hud_click');
                  setPreviewPathEnabled((v) => {
                    if (v) setArmedTurn(null);
                    return !v;
                  });
                }}
                className={`${holoBtnBase} ${
                  previewPathEnabled ? holoActive : holoGlass
                } inline-flex h-8 items-center gap-1.5 rounded-xl px-2.5 text-[11px] font-medium whitespace-nowrap`}
              >
                <Compass className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Preview Path</span>
              </button>

              <button
                type="button"
                disabled={busyAction === 'capture'}
                title="AI Vision: Inspect what the rover sees"
                onClick={() => {
                  soundFx.play('target_lock');
                  void sendCommand({ action: 'capture' }, 'capture');
                }}
                className={`${holoBtnBase} ${holoGlass} inline-flex h-8 items-center gap-1.5 rounded-xl px-2.5 text-[11px] font-medium disabled:opacity-50 whitespace-nowrap`}
              >
                <Eye className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
                <span className="hidden md:inline">{busyAction === 'capture' ? 'Inspecting…' : 'Inspect'}</span>
              </button>

              <button
                type="button"
                title={mirrorX ? 'Horizontal mirror correction ON (click to flip left/right)' : 'Mirror camera horizontally'}
                onClick={toggleMirrorX}
                className={`${holoBtnBase} ${mirrorX ? holoActive : holoGlass} hidden sm:inline-flex h-8 items-center gap-1 rounded-xl px-2 font-mono text-[11px] whitespace-nowrap`}
              >
                <FlipHorizontal2 className="h-3.5 w-3.5" />
                <span>Flip H</span>
              </button>

              <button
                type="button"
                title="Rotate camera feed 180°"
                onClick={() => {
                  soundFx.play('hud_click');
                  setFlip180((v) => !v);
                }}
                className={`${holoBtnBase} ${flip180 ? holoActive : holoGlass} hidden sm:inline-flex h-8 items-center gap-1 rounded-xl px-2 font-mono text-[11px] whitespace-nowrap`}
              >
                <RotateCw className="h-3 w-3" />
                <span>180°</span>
              </button>

              <button
                type="button"
                title={keysEnabled ? 'Keyboard driving active (WASD / Arrows / Q-E-C / Space)' : 'Keyboard driving paused'}
                onClick={() => {
                  soundFx.play('hud_click');
                  setKeysEnabled((v) => !v);
                }}
                className={`${holoBtnBase} ${keysEnabled ? holoActive : holoGlass} hidden lg:inline-flex h-8 items-center gap-1 rounded-xl px-2 text-[11px] font-medium whitespace-nowrap`}
              >
                <Keyboard className="h-3.5 w-3.5" />
                <span>Keys</span>
              </button>

              <button
                type="button"
                title="Calibrate Steering: set neutral wheel alignment for straight tracking and symmetrical turns"
                onClick={() => {
                  soundFx.play('hud_click');
                  setTuneOpen(false);
                  setSteeringCalOpen((v) => !v);
                }}
                className={`${holoBtnBase} ${
                  steeringCalOpen || steeringTrim !== 0 ? holoActive : holoGlass
                } inline-flex h-8 items-center gap-1 rounded-xl px-2.5 text-[11px] font-medium whitespace-nowrap`}
              >
                <Crosshair className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
                <span className="hidden md:inline">Calibrate Steering</span>
                {steeringTrim !== 0 && (
                  <span className="font-mono text-[10px] tabular-nums opacity-90">
                    {steeringTrim < 0 ? `L${Math.abs(steeringTrim)}` : `R${steeringTrim}`}
                  </span>
                )}
              </button>

              <button
                type="button"
                title="Throttle, stream quality, and turn angle calibration"
                onClick={() => {
                  soundFx.play('hud_click');
                  setSteeringCalOpen(false);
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
                className={`${holoBtnBase} ${cleanView ? holoActive : holoGlass} hidden sm:flex h-8 w-8 items-center justify-center rounded-xl`}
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
                className="absolute left-1/2 top-16 z-30 flex w-[min(92%,560px)] -translate-x-1/2 items-start gap-2.5 rounded-xl border border-[var(--hud-accent)]/40 bg-[#040A16]/85 px-3.5 py-2.5 text-xs leading-relaxed text-[#E3EFFC] backdrop-blur-xl shadow-[0_12px_36px_rgba(0,0,0,0.65)]"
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
          {/* LAYER 5A: CALIBRATE STEERING (NEUTRAL WHEEL ALIGNMENT) DRAWER    */}
          {/* ================================================================ */}
          <AnimatePresence>
            {steeringCalOpen && (
              <motion.div
                initial={{ opacity: 0, y: -8, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.96 }}
                transition={{ duration: 0.16 }}
                className="absolute right-4 top-16 z-30 w-80 max-w-[calc(100%-2rem)] space-y-3.5 rounded-2xl border border-[var(--hud-accent)]/45 bg-[#040A16]/90 p-4 backdrop-blur-xl shadow-[0_20px_56px_rgba(0,0,0,0.82)]"
              >
                <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
                  <div className="flex items-center gap-2">
                    <Crosshair className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
                    <span className="font-display text-xs font-semibold text-white">
                      Calibrate Steering
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSteeringCalOpen(false)}
                    className="rounded-md p-0.5 text-[#8AA0B8] hover:bg-white/10 hover:text-white cursor-pointer"
                    aria-label="Close steering calibration"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Live Top-Down Rover Wheel Neutral Alignment Diagram */}
                <div className="relative flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-black/45 px-3 py-2.5">
                  <svg viewBox="0 0 120 76" className="h-16 w-24 shrink-0" fill="none" aria-hidden="true">
                    {/* Straight reference centerline */}
                    <line
                      x1="60"
                      y1="4"
                      x2="60"
                      y2="72"
                      stroke="rgba(255,255,255,0.18)"
                      strokeWidth="1"
                      strokeDasharray="3 3"
                    />
                    {/* Rover chassis body */}
                    <rect
                      x="38"
                      y="20"
                      width="44"
                      height="42"
                      rx="6"
                      fill="rgba(8,18,34,0.9)"
                      stroke="var(--hud-accent)"
                      strokeOpacity="0.5"
                      strokeWidth="1.2"
                    />
                    {/* Rear wheels (fixed) */}
                    <rect x="29" y="47" width="7" height="14" rx="2" fill="rgba(148,163,184,0.55)" />
                    <rect x="84" y="47" width="7" height="14" rx="2" fill="rgba(148,163,184,0.55)" />
                    {/* Front wheels pivoting subtly with steeringTrim */}
                    <g transform={`rotate(${steeringTrim * 0.9}, 32.5, 29)`}>
                      <rect x="29" y="22" width="7" height="14" rx="2" fill="var(--hud-accent)" />
                    </g>
                    <g transform={`rotate(${steeringTrim * 0.9}, 87.5, 29)`}>
                      <rect x="84" y="22" width="7" height="14" rx="2" fill="var(--hud-accent)" />
                    </g>
                    {/* Live heading compensation vector */}
                    <g transform={`rotate(${steeringTrim * 1.1}, 60, 40)`}>
                      <line x1="60" y1="36" x2="60" y2="8" stroke="var(--hud-accent)" strokeWidth="2" />
                      <polygon points="60,3 56,11 64,11" fill="var(--hud-accent)" />
                    </g>
                  </svg>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-[#8AA0B8]">
                      Neutral Alignment
                    </div>
                    <div className="font-mono text-base font-semibold tabular-nums text-white">
                      {steeringTrim === 0
                        ? '0° Neutral'
                        : steeringTrim < 0
                          ? `Left ${Math.abs(steeringTrim)}`
                          : `Right +${steeringTrim}`}
                    </div>
                    <div className="font-mono text-[10px] tabular-nums text-[#8AA0B8]">
                      L90: {Math.round(turnMsPer90 * (1 - steeringTrim * 0.012))}ms · R90:{' '}
                      {Math.round(turnMsPer90 * (1 + steeringTrim * 0.012))}ms
                    </div>
                  </div>
                </div>

                {/* Fine-Step Nudge & Scrubber */}
                <div className="space-y-2">
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        soundFx.play('hud_click');
                        updateSteeringTrim(steeringTrim - 1);
                      }}
                      className="rounded-xl border border-white/[0.12] bg-white/[0.04] py-1.5 font-mono text-[11px] font-medium text-[#DCE8F6] hover:border-[var(--hud-accent)]/60 hover:bg-[var(--hud-accent)]/16 cursor-pointer"
                    >
                      ◄ Left -1
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        soundFx.play('hud_click');
                        updateSteeringTrim(0);
                      }}
                      className="rounded-xl border border-white/[0.12] bg-white/[0.04] py-1.5 font-mono text-[11px] font-medium text-[#9BB0C6] hover:border-white/30 hover:text-white cursor-pointer"
                    >
                      Reset 0
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        soundFx.play('hud_click');
                        updateSteeringTrim(steeringTrim + 1);
                      }}
                      className="rounded-xl border border-white/[0.12] bg-white/[0.04] py-1.5 font-mono text-[11px] font-medium text-[#DCE8F6] hover:border-[var(--hud-accent)]/60 hover:bg-[var(--hud-accent)]/16 cursor-pointer"
                    >
                      Right +1 ►
                    </button>
                  </div>

                  <input
                    type="range"
                    min={-25}
                    max={25}
                    step={1}
                    value={steeringTrim}
                    onChange={(e) => updateSteeringTrim(Number(e.target.value))}
                    style={{
                      background: `linear-gradient(to right, rgba(255,255,255,0.14) 0%, var(--hud-accent) ${Math.round(
                        ((steeringTrim + 25) / 50) * 100
                      )}%, rgba(255,255,255,0.14) 100%)`,
                    }}
                    className="jarvis-slider"
                    aria-label="Steering neutral alignment trim"
                  />
                  <div className="flex items-center justify-between font-mono text-[9.5px] text-[#7D92A8]">
                    <span>Pulls Right → Trim Left</span>
                    <span>Pulls Left → Trim Right</span>
                  </div>
                </div>

                {/* Live Verification Pulses */}
                <div className="grid grid-cols-3 gap-1.5 pt-0.5">
                  <button
                    type="button"
                    disabled={busyAction !== null || activeTurn !== null}
                    onClick={() => void runSteeringTest()}
                    className="rounded-xl border border-white/[0.12] bg-white/[0.05] px-2 py-1.5 text-[11px] font-medium text-[#E5EFFA] hover:border-[var(--hud-accent)]/60 hover:bg-[var(--hud-accent)]/16 disabled:opacity-45 cursor-pointer"
                  >
                    {busyAction === 'test_steering' ? 'Testing…' : 'Test Straight'}
                  </button>
                  <button
                    type="button"
                    disabled={busyAction !== null || activeTurn !== null}
                    onClick={() => void executePrecisionTurn({ direction: 'left', degrees: 90, key: 'left-90' })}
                    className="rounded-xl border border-white/[0.12] bg-white/[0.05] px-2 py-1.5 font-mono text-[11px] font-medium text-[#E5EFFA] hover:border-[var(--hud-accent)]/60 hover:bg-[var(--hud-accent)]/16 disabled:opacity-45 cursor-pointer"
                  >
                    Test 90° L
                  </button>
                  <button
                    type="button"
                    disabled={busyAction !== null || activeTurn !== null}
                    onClick={() => void executePrecisionTurn({ direction: 'right', degrees: 90, key: 'right-90' })}
                    className="rounded-xl border border-white/[0.12] bg-white/[0.05] px-2 py-1.5 font-mono text-[11px] font-medium text-[#E5EFFA] hover:border-[var(--hud-accent)]/60 hover:bg-[var(--hud-accent)]/16 disabled:opacity-45 cursor-pointer"
                  >
                    Test 90° R
                  </button>
                </div>

                {/* Primary Save Neutral Alignment Action */}
                <button
                  type="button"
                  disabled={busyAction === 'steering_trim'}
                  onClick={() => void saveSteeringNeutral()}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--hud-accent)]/65 bg-[var(--hud-accent)]/24 px-3 py-2 text-xs font-semibold text-white hover:bg-[var(--hud-accent)]/35 disabled:opacity-50 transition-all cursor-pointer"
                >
                  {steeringSavedFlash ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-300" />
                      <span>Neutral Alignment Saved</span>
                    </>
                  ) : (
                    <>
                      <Crosshair className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
                      <span>Set Neutral Alignment</span>
                    </>
                  )}
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          {/* ================================================================ */}
          {/* LAYER 5B: COLLAPSIBLE HOLOGRAPHIC TUNING & CALIBRATION DRAWER    */}
          {/* ================================================================ */}
          <AnimatePresence>
            {tuneOpen && (
              <motion.div
                initial={{ opacity: 0, y: -8, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.96 }}
                transition={{ duration: 0.16 }}
                className="absolute right-4 top-16 z-30 w-72 space-y-4 rounded-2xl border border-[var(--hud-accent)]/40 bg-[#040A16]/88 p-4 backdrop-blur-xl shadow-[0_18px_48px_rgba(0,0,0,0.78)]"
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
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-[#C6D8EC]">Stream Quality</span>
                    <div className="flex items-center rounded-lg border border-white/[0.1] bg-black/50 p-0.5">
                      {(['low', 'med', 'high'] as const).map((q) => (
                        <button
                          key={q}
                          type="button"
                          disabled={busyAction === 'quality'}
                          onClick={() => void handleQualityChange(q)}
                          className={`rounded-md px-2 py-0.5 text-[10.5px] font-medium capitalize transition-colors cursor-pointer disabled:opacity-50 ${
                            qualityPreset === q
                              ? 'bg-[var(--hud-accent)]/28 text-white'
                              : 'text-[#8AA0B8] hover:text-white'
                          }`}
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center justify-between font-mono text-[10px] text-[#8AA0B8]">
                    <span>
                      {busyAction === 'quality'
                        ? 'Switching sensor mode…'
                        : qualityPreset === 'low'
                          ? '320×240 QVGA · Max FPS'
                          : qualityPreset === 'high'
                            ? '640×480 VGA · Sharp'
                            : '400×296 CIF · Balanced'}
                    </span>
                    <button
                      type="button"
                      onClick={toggleMirrorX}
                      className="text-[var(--hud-accent)] hover:underline cursor-pointer sm:hidden"
                    >
                      {mirrorX ? 'Flip H: On' : 'Flip H: Off'}
                    </button>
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
            className={`absolute inset-x-0 bottom-0 z-20 flex items-end justify-between gap-2 sm:gap-3 p-3 sm:p-5 transition-opacity duration-300 ${
              cleanView ? 'opacity-25 hover:opacity-100' : 'opacity-100'
            }`}
          >
            {/* BOTTOM-LEFT: HOLOGRAPHIC HOLD-TO-DRIVE D-PAD */}
            <div className="flex flex-col items-start gap-2 rounded-2xl border border-[var(--hud-accent)]/30 bg-[#040A16]/58 p-2.5 backdrop-blur-md shadow-[0_8px_28px_rgba(0,0,0,0.52)]">
              <div className="hidden sm:flex items-center gap-1.5 px-0.5 font-mono text-[10px] uppercase tracking-wider text-[#C6D8EC]">
                <span>Drive</span>
                <span className="text-white/25">·</span>
                <span className="text-[#8DA3BC]">{keysEnabled ? 'WASD' : 'Touch'}</span>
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
                  } flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-xl`}
                  title="Forward (W / Up)"
                  aria-label="Drive forward"
                >
                  <ArrowUp className="h-4 w-4 sm:h-5 sm:w-5" />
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
                  } flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-xl`}
                  title="Turn Left (A / Left)"
                  aria-label="Turn left"
                >
                  <ArrowLeft className="h-4 w-4 sm:h-5 sm:w-5" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    soundFx.play('alert');
                    setArmedTurn(null);
                    stopDrive();
                    void sendCommand({ action: 'stop' }, 'stop');
                  }}
                  className={`${holoBtnBase} flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-xl border-rose-500/55 bg-rose-500/24 text-rose-200 hover:bg-rose-500/38 hover:border-rose-400 shadow-[0_0_20px_rgba(244,63,94,0.28)]`}
                  title="Emergency Stop (Space)"
                  aria-label="Emergency stop"
                >
                  <Square className="h-3.5 w-3.5 sm:h-4 sm:w-4 fill-current" />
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
                  } flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-xl`}
                  title="Turn Right (D / Right)"
                  aria-label="Turn right"
                >
                  <ArrowRight className="h-4 w-4 sm:h-5 sm:w-5" />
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
                  } flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-xl`}
                  title="Reverse (S / Down)"
                  aria-label="Drive backward"
                >
                  <ArrowDown className="h-4 w-4 sm:h-5 sm:w-5" />
                </button>
                <div />
              </div>
            </div>

            {/* BOTTOM-CENTER: HOLOGRAPHIC CAMERA PAN BAR */}
            <div className="hidden lg:flex w-64 xl:w-72 flex-col gap-2 rounded-2xl border border-[var(--hud-accent)]/30 bg-[#040A16]/58 px-3.5 py-2.5 backdrop-blur-md shadow-[0_8px_28px_rgba(0,0,0,0.48)]">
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

                {/* Uno R3 Gyro-Port LEDs (A4 White / A5 Red) */}
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.06]">
                  <span className="text-xs text-[#C6D8EC]">Chassis LEDs</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const next = !whiteLedOn;
                        setWhiteLedOn(next);
                        void sendCommand({ action: 'leds', white: next, red: redLedOn }, 'leds');
                      }}
                      className={`rounded-md px-2 py-0.5 text-[10px] font-mono border cursor-pointer transition-colors ${
                        whiteLedOn
                          ? 'border-white/50 bg-white/15 text-white'
                          : 'border-white/[0.08] bg-white/[0.03] text-[#8DA3BC]'
                      }`}
                    >
                      A4 White
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const next = !redLedOn;
                        setRedLedOn(next);
                        void sendCommand({ action: 'leds', white: whiteLedOn, red: next }, 'leds');
                      }}
                      className={`rounded-md px-2 py-0.5 text-[10px] font-mono border cursor-pointer transition-colors ${
                        redLedOn
                          ? 'border-rose-400/50 bg-rose-500/20 text-rose-200'
                          : 'border-white/[0.08] bg-white/[0.03] text-[#8DA3BC]'
                      }`}
                    >
                      A5 Red
                    </button>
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
            <div className="flex flex-col items-stretch gap-2 rounded-2xl border border-[var(--hud-accent)]/38 bg-[#040A16]/62 p-2.5 backdrop-blur-md shadow-[0_8px_32px_rgba(0,0,0,0.58)] w-[184px] sm:w-[214px]">
              <div className="flex items-center justify-between gap-2 px-0.5 font-mono text-[10px] uppercase tracking-wider text-[#C6D8EC]">
                <span>Precision Turns</span>
                <button
                  type="button"
                  onClick={() => {
                    soundFx.play('hud_click');
                    setTuneOpen(false);
                    setSteeringCalOpen(true);
                  }}
                  title="Calibrate neutral wheel alignment"
                  className="text-[var(--hud-accent)] hover:underline cursor-pointer tabular-nums"
                >
                  {steeringTrim === 0
                    ? `${turnMsPer90}ms`
                    : `${steeringTrim < 0 ? `L${Math.abs(steeringTrim)}` : `R${steeringTrim}`} · ${turnMsPer90}ms`}
                </button>
              </div>

              {/* Armed Preview Confirm Bar */}
              <AnimatePresence>
                {armedTurn && previewPathEnabled && !activeTurn && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="flex items-center gap-1 overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => void executePrecisionTurn(armedTurn)}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--hud-accent)] bg-[var(--hud-accent)]/30 px-2.5 py-1.5 font-mono text-[11px] font-semibold text-white shadow-[0_0_18px_var(--hud-accent-glow)] hover:bg-[var(--hud-accent)]/45 transition-all cursor-pointer"
                    >
                      <Play className="h-3 w-3 fill-current" />
                      <span>
                        Run {armedTurn.degrees}° {armedTurn.degrees === 180 ? '' : armedTurn.direction === 'left' ? 'L' : 'R'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setArmedTurn(null)}
                      title="Cancel preview"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-black/50 text-[#9BB0C6] hover:text-white cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="grid grid-cols-2 gap-1.5">
                {/* 45° Left & Right */}
                <button
                  type="button"
                  disabled={activeTurn !== null}
                  onMouseEnter={() => setHoveredTurn({ direction: 'left', degrees: 45, key: 'left-45' })}
                  onMouseLeave={() => setHoveredTurn(null)}
                  onFocus={() => setHoveredTurn({ direction: 'left', degrees: 45, key: 'left-45' })}
                  onBlur={() => setHoveredTurn(null)}
                  onClick={() => handleTurnButtonClick('left', 45)}
                  title={`Precision 45° Left Turn (${ms45}ms)`}
                  className={`${holoBtnBase} ${
                    activeTurn?.key === 'left-45' || armedTurn?.key === 'left-45' ? holoActive : holoGlass
                  } flex h-9 sm:h-10 items-center justify-center gap-1 rounded-xl font-mono text-xs font-semibold tabular-nums disabled:opacity-55`}
                >
                  <RotateCcw className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
                  <span>45° L</span>
                </button>

                <button
                  type="button"
                  disabled={activeTurn !== null}
                  onMouseEnter={() => setHoveredTurn({ direction: 'right', degrees: 45, key: 'right-45' })}
                  onMouseLeave={() => setHoveredTurn(null)}
                  onFocus={() => setHoveredTurn({ direction: 'right', degrees: 45, key: 'right-45' })}
                  onBlur={() => setHoveredTurn(null)}
                  onClick={() => handleTurnButtonClick('right', 45)}
                  title={`Precision 45° Right Turn (${ms45}ms)`}
                  className={`${holoBtnBase} ${
                    activeTurn?.key === 'right-45' || armedTurn?.key === 'right-45' ? holoActive : holoGlass
                  } flex h-9 sm:h-10 items-center justify-center gap-1 rounded-xl font-mono text-xs font-semibold tabular-nums disabled:opacity-55`}
                >
                  <span>45° R</span>
                  <RotateCw className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
                </button>

                {/* 90° Left & Right */}
                <button
                  type="button"
                  disabled={activeTurn !== null}
                  onMouseEnter={() => setHoveredTurn({ direction: 'left', degrees: 90, key: 'left-90' })}
                  onMouseLeave={() => setHoveredTurn(null)}
                  onFocus={() => setHoveredTurn({ direction: 'left', degrees: 90, key: 'left-90' })}
                  onBlur={() => setHoveredTurn(null)}
                  onClick={() => handleTurnButtonClick('left', 90)}
                  title={`Precision 90° Left Turn (${ms90}ms)`}
                  className={`${holoBtnBase} ${
                    activeTurn?.key === 'left-90' || armedTurn?.key === 'left-90' ? holoActive : holoGlass
                  } flex h-9 sm:h-10 items-center justify-center gap-1 rounded-xl font-mono text-xs font-semibold tabular-nums disabled:opacity-55`}
                >
                  <RotateCcw className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
                  <span>90° L</span>
                </button>

                <button
                  type="button"
                  disabled={activeTurn !== null}
                  onMouseEnter={() => setHoveredTurn({ direction: 'right', degrees: 90, key: 'right-90' })}
                  onMouseLeave={() => setHoveredTurn(null)}
                  onFocus={() => setHoveredTurn({ direction: 'right', degrees: 90, key: 'right-90' })}
                  onBlur={() => setHoveredTurn(null)}
                  onClick={() => handleTurnButtonClick('right', 90)}
                  title={`Precision 90° Right Turn (${ms90}ms)`}
                  className={`${holoBtnBase} ${
                    activeTurn?.key === 'right-90' || armedTurn?.key === 'right-90' ? holoActive : holoGlass
                  } flex h-9 sm:h-10 items-center justify-center gap-1 rounded-xl font-mono text-xs font-semibold tabular-nums disabled:opacity-55`}
                >
                  <span>90° R</span>
                  <RotateCw className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
                </button>

                {/* 180° Full About-Face Turn */}
                <button
                  type="button"
                  disabled={activeTurn !== null}
                  onMouseEnter={() => setHoveredTurn({ direction: 'right', degrees: 180, key: 'right-180' })}
                  onMouseLeave={() => setHoveredTurn(null)}
                  onFocus={() => setHoveredTurn({ direction: 'right', degrees: 180, key: 'right-180' })}
                  onBlur={() => setHoveredTurn(null)}
                  onClick={() => handleTurnButtonClick('right', 180)}
                  title={`Precision 180° About-Face Turn (${ms180}ms)`}
                  className={`${holoBtnBase} ${
                    activeTurn?.key === 'right-180' || armedTurn?.key === 'right-180'
                      ? holoActive
                      : 'bg-[var(--hud-accent)]/20 border-[var(--hud-accent)]/55 text-white hover:bg-[var(--hud-accent)]/32 hover:border-[var(--hud-accent)] shadow-[0_4px_20px_rgba(0,0,0,0.5)]'
                  } col-span-2 flex h-9 sm:h-10 items-center justify-center gap-2 rounded-xl font-mono text-xs font-semibold tabular-nums disabled:opacity-55`}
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
