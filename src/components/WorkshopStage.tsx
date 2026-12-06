import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Box,
  Camera,
  ChevronDown,
  ChevronUp,
  Cpu,
  Download,
  Hand,
  Layers,
  Mic,
  MicOff,
  Orbit,
  RefreshCw,
  Send,
  Sparkles,
  Sun,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react';
import type {
  WorkshopCameraPreset,
  WorkshopLightingPreset,
  WorkshopState,
} from '../types/jarvis';
import { buildWorkshopSandboxHtml } from '../workshop/sandboxHtml';
import { soundFx } from '../engine/soundFx';

export interface WorkshopStageHandle {
  clear: () => void;
  loadPart: (name: string, code: string) => void;
  sendStageCommand: (command: string, value?: string) => void;
}

interface WorkshopStageProps {
  workshop: WorkshopState;
  hasVisionFrame: boolean;
  micMuted?: boolean;
  speakerMuted?: boolean;
  onToggleMicMute?: () => void;
  onToggleSpeakerMute?: () => void;
  onPartLoaded: (name: string) => void;
  onPartError: (name: string, error: string, code: string) => void;
  onStlExported: (files: Array<{ filename: string; buffer: ArrayBuffer }>) => void;
  onStartBuild: (prompt: string, useVisionFrame: boolean) => void;
  onEditBuild: (instruction: string) => void;
  onStageCommand: (command: string, value?: string) => void;
}

const FABRICATION_BLUEPRINTS = [
  {
    code: 'MK-07',
    title: 'Arc Reactor Core',
    prompt: 'Build a detailed Mark VII Arc Reactor assembly with palladium ring, 10 copper induction coils, central emitter glass, and titanium housing',
  },
  {
    code: 'CAD-02',
    title: '3×3 Macropad Deck',
    prompt: 'Build a sleek 3x3 mechanical macropad with CNC aluminum case, keycaps, OLED screen, and dual rotary encoders',
  },
  {
    code: 'AERO-04',
    title: 'Carbon Quadcopter',
    prompt: 'Build a carbon-fiber FPV quadcopter frame with four brushless motors, propellers, flight controller stack, and front camera gimbal',
  },
  {
    code: 'MECH-09',
    title: '6-Axis Robot Arm',
    prompt: 'Build an articulated 6-axis industrial robotic arm with servo joints, base turntable, and precision parallel gripper',
  },
];

export const WorkshopStage = forwardRef<WorkshopStageHandle, WorkshopStageProps>(
  function WorkshopStage(
    {
      workshop,
      hasVisionFrame,
      micMuted,
      speakerMuted,
      onToggleMicMute,
      onToggleSpeakerMute,
      onPartLoaded,
      onPartError,
      onStlExported,
      onStartBuild,
      onEditBuild,
      onStageCommand,
    },
    ref
  ) {
    const iframeRef = useRef<HTMLIFrameElement | null>(null);
    const sandboxReadyRef = useRef(false);
    const pendingMessagesRef = useRef<Array<Record<string, unknown>>>([]);

    const [promptInput, setPromptInput] = useState('');
    const [dockCollapsed, setDockCollapsed] = useState(false);

    const callbacksRef = useRef({ onPartLoaded, onPartError, onStlExported });
    callbacksRef.current = { onPartLoaded, onPartError, onStlExported };

    const srcDoc = useMemo(() => buildWorkshopSandboxHtml(window.location.origin), []);

    const postToSandbox = (payload: Record<string, unknown>) => {
      const win = iframeRef.current?.contentWindow;
      if (!win || !sandboxReadyRef.current) {
        pendingMessagesRef.current.push(payload);
        return;
      }
      win.postMessage(payload, '*');
    };

    useImperativeHandle(ref, () => ({
      clear() {
        postToSandbox({ type: 'clear' });
      },
      loadPart(name: string, code: string) {
        postToSandbox({ type: 'load_part', name, code });
      },
      sendStageCommand(command: string, value?: string) {
        postToSandbox({ type: 'stage_command', command, value });
      },
    }));

    useEffect(() => {
      const handleMessage = (ev: MessageEvent) => {
        if (ev.source !== iframeRef.current?.contentWindow) return;
        const msg = ev.data;
        if (!msg || typeof msg !== 'object') return;

        if (msg.type === 'sandbox_ready') {
          sandboxReadyRef.current = true;
          const queued = pendingMessagesRef.current.splice(0);
          for (const item of queued) {
            iframeRef.current?.contentWindow?.postMessage(item, '*');
          }
        } else if (msg.type === 'part_loaded' && typeof msg.name === 'string') {
          callbacksRef.current.onPartLoaded(msg.name);
        } else if (msg.type === 'part_error' && typeof msg.name === 'string') {
          callbacksRef.current.onPartError(
            msg.name,
            String(msg.error || 'Unknown part error'),
            String(msg.code || '')
          );
        } else if (msg.type === 'stl_exported' && Array.isArray(msg.files)) {
          callbacksRef.current.onStlExported(msg.files);
        }
      };

      window.addEventListener('message', handleMessage);
      return () => window.removeEventListener('message', handleMessage);
    }, []);

    // Spatial Optical Gesture Tracking Mode
    const [gestureActive, setGestureActive] = useState(false);
    const [lastGestureToast, setLastGestureToast] = useState<{ text: string; id: number } | null>(null);
    const gestureVideoRef = useRef<HTMLVideoElement | null>(null);
    const gestureCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const gestureHudCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const gestureStreamRef = useRef<MediaStream | null>(null);
    const lastGestureTimeRef = useRef(0);
    const gestureHistoryRef = useRef<Array<{ x: number; y: number; spread: number; count: number; t: number }>>([]);
    const [gestureStatus, setGestureStatus] = useState<string>('STANDBY');

    const triggerGestureToast = (text: string) => {
      soundFx.play('gesture');
      const id = Date.now();
      setLastGestureToast({ text, id });
      setTimeout(() => {
        setLastGestureToast((curr) => (curr?.id === id ? null : curr));
      }, 1800);
    };

    const toggleGestureMode = async () => {
      if (gestureActive) {
        setGestureActive(false);
        setGestureStatus('STANDBY');
        if (gestureStreamRef.current) {
          gestureStreamRef.current.getTracks().forEach((t) => t.stop());
          gestureStreamRef.current = null;
        }
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: 320, height: 240, frameRate: 30 },
          audio: false,
        });
        gestureStreamRef.current = stream;
        setGestureActive(true);
        if (gestureVideoRef.current) {
          gestureVideoRef.current.srcObject = stream;
          void gestureVideoRef.current.play().catch(() => {});
        }
        triggerGestureToast('Optical Gesture HUD Initialized');
      } catch (err) {
        console.warn('Webcam access error for gesture tracking:', err);
      }
    };

    useEffect(() => {
      if (gestureActive && gestureVideoRef.current && gestureStreamRef.current) {
        gestureVideoRef.current.srcObject = gestureStreamRef.current;
        void gestureVideoRef.current.play().catch(() => {});
      }
    }, [gestureActive]);

    useEffect(() => {
      return () => {
        if (gestureStreamRef.current) {
          gestureStreamRef.current.getTracks().forEach((t) => t.stop());
          gestureStreamRef.current = null;
        }
      };
    }, []);

    useEffect(() => {
      if (!gestureActive) return;
      let animId = 0;
      let prevFrameData: Uint8ClampedArray | null = null;
      let scanY = 0;

      const checkFrame = () => {
        const video = gestureVideoRef.current;
        const canvas = gestureCanvasRef.current;
        const hudCanvas = gestureHudCanvasRef.current;
        if (!video || !canvas || video.readyState < 2) {
          animId = requestAnimationFrame(checkFrame);
          return;
        }

        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        const hudCtx = hudCanvas?.getContext('2d');
        if (!ctx) return;

        const w = 160;
        const h = 120;
        ctx.drawImage(video, 0, 0, w, h);
        const img = ctx.getImageData(0, 0, w, h);
        const data = img.data;

        let detectedCentroid: { x: number; y: number; spread: number } | null = null;
        const now = Date.now();

        if (prevFrameData) {
          let motionCount = 0;
          let sumX = 0;
          let sumY = 0;
          let minX = w;
          let maxX = 0;

          for (let i = 0; i < data.length; i += 16) {
            const diff =
              Math.abs(data[i] - prevFrameData[i]) +
              Math.abs(data[i + 1] - prevFrameData[i + 1]) +
              Math.abs(data[i + 2] - prevFrameData[i + 2]);
            if (diff > 52) {
              motionCount++;
              const pxIdx = i / 4;
              const rawX = pxIdx % w;
              const y = Math.floor(pxIdx / w);
              const x = w - 1 - rawX;
              sumX += x;
              sumY += y;
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
            }
          }

          if (motionCount > 40) {
            const cx = sumX / motionCount;
            const cy = sumY / motionCount;
            const currentSpread = maxX - minX;
            detectedCentroid = { x: cx, y: cy, spread: currentSpread };

            const history = gestureHistoryRef.current;
            history.push({ x: cx, y: cy, spread: currentSpread, count: motionCount, t: now });
            while (history.length > 0 && now - history[0].t > 300) {
              history.shift();
            }

            if (history.length >= 3 && now - lastGestureTimeRef.current > 420) {
              const first = history[0];
              const last = history[history.length - 1];
              const dtSec = Math.max(0.04, (last.t - first.t) / 1000);

              const deltaX = last.x - first.x;
              const deltaY = last.y - first.y;
              const deltaSpread = last.spread - first.spread;

              const vx = deltaX / dtSec;
              const vy = deltaY / dtSec;
              const vs = deltaSpread / dtSec;

              if (deltaSpread > 25 && last.spread > 68 && vs > 110) {
                lastGestureTimeRef.current = now;
                gestureHistoryRef.current = [];
                onStageCommand('explode');
                triggerGestureToast('PULL APART: EXPLODED VIEW');
                setGestureStatus('PULL APART (EXPLODE)');
              } else if (deltaSpread < -25 && first.spread > 62 && vs < -110) {
                lastGestureTimeRef.current = now;
                gestureHistoryRef.current = [];
                onStageCommand('assemble');
                triggerGestureToast('PINCH: ASSEMBLE');
                setGestureStatus('PINCH (ASSEMBLE)');
              } else if (deltaX > 22 && vx > 120 && Math.abs(deltaX) > 1.25 * Math.abs(deltaY)) {
                lastGestureTimeRef.current = now;
                gestureHistoryRef.current = [];
                onStageCommand('orbit', 'right');
                triggerGestureToast('SWIPE RIGHT: ORBIT');
                setGestureStatus('SWIPE RIGHT');
              } else if (deltaX < -22 && vx < -120 && Math.abs(deltaX) > 1.25 * Math.abs(deltaY)) {
                lastGestureTimeRef.current = now;
                gestureHistoryRef.current = [];
                onStageCommand('orbit', 'left');
                triggerGestureToast('SWIPE LEFT: ORBIT');
                setGestureStatus('SWIPE LEFT');
              } else if (deltaY < -18 && vy < -100 && Math.abs(deltaY) > 1.25 * Math.abs(deltaX)) {
                lastGestureTimeRef.current = now;
                gestureHistoryRef.current = [];
                onStageCommand('camera', 'zoom_in');
                triggerGestureToast('SWIPE UP: ZOOM IN');
                setGestureStatus('SWIPE UP');
              } else if (deltaY > 18 && vy > 100 && Math.abs(deltaY) > 1.25 * Math.abs(deltaX)) {
                lastGestureTimeRef.current = now;
                gestureHistoryRef.current = [];
                onStageCommand('camera', 'zoom_out');
                triggerGestureToast('SWIPE DOWN: ZOOM OUT');
                setGestureStatus('SWIPE DOWN');
              } else {
                setGestureStatus('TRACKING HAND');
              }
            }
          } else {
            if (gestureHistoryRef.current.length > 0 && now - gestureHistoryRef.current[gestureHistoryRef.current.length - 1].t > 180) {
              gestureHistoryRef.current = [];
              setGestureStatus('SEARCHING FOR HAND...');
            }
          }
        }

        prevFrameData = new Uint8ClampedArray(data);

        if (hudCtx && hudCanvas) {
          const hw = hudCanvas.width;
          const hh = hudCanvas.height;
          hudCtx.clearRect(0, 0, hw, hh);
          const accentColor =
            getComputedStyle(document.documentElement).getPropertyValue('--hud-accent').trim() || '#38d9f5';

          if (detectedCentroid) {
            const hx = (detectedCentroid.x / w) * hw;
            const hy = (detectedCentroid.y / h) * hh;
            const r = Math.min(32, Math.max(14, (detectedCentroid.spread / w) * hw * 0.45));

            hudCtx.save();
            hudCtx.strokeStyle = accentColor;
            hudCtx.lineWidth = 1.5;
            hudCtx.shadowColor = accentColor;
            hudCtx.shadowBlur = 8;
            hudCtx.beginPath();
            hudCtx.arc(hx, hy, r, 0, Math.PI * 2);
            hudCtx.stroke();

            hudCtx.fillStyle = accentColor;
            hudCtx.beginPath();
            hudCtx.arc(hx, hy, 2.5, 0, Math.PI * 2);
            hudCtx.fill();

            const bLen = 6;
            hudCtx.lineWidth = 2;
            hudCtx.beginPath();
            hudCtx.moveTo(hx - r - 4, hy - r + bLen);
            hudCtx.lineTo(hx - r - 4, hy - r - 4);
            hudCtx.lineTo(hx - r + bLen, hy - r - 4);
            hudCtx.moveTo(hx + r + 4 - bLen, hy - r - 4);
            hudCtx.lineTo(hx + r + 4, hy - r - 4);
            hudCtx.lineTo(hx + r + 4, hy - r + bLen);
            hudCtx.moveTo(hx - r - 4, hy + r - bLen);
            hudCtx.lineTo(hx - r - 4, hy + r + 4);
            hudCtx.lineTo(hx - r + bLen, hy + r + 4);
            hudCtx.moveTo(hx + r + 4 - bLen, hy + r + 4);
            hudCtx.lineTo(hx + r + 4, hy + r + 4);
            hudCtx.lineTo(hx + r + 4, hy + r - bLen);
            hudCtx.stroke();

            const hist = gestureHistoryRef.current;
            if (hist.length >= 2) {
              hudCtx.strokeStyle = accentColor;
              hudCtx.globalAlpha = 0.7;
              hudCtx.lineWidth = 2;
              hudCtx.beginPath();
              for (let k = 0; k < hist.length; k++) {
                const px = (hist[k].x / w) * hw;
                const py = (hist[k].y / h) * hh;
                if (k === 0) hudCtx.moveTo(px, py);
                else hudCtx.lineTo(px, py);
              }
              hudCtx.stroke();
            }
            hudCtx.restore();
          } else {
            scanY = (scanY + 1.2) % hh;
            hudCtx.save();
            hudCtx.strokeStyle = accentColor;
            hudCtx.globalAlpha = 0.4;
            hudCtx.lineWidth = 1;
            hudCtx.beginPath();
            hudCtx.moveTo(0, scanY);
            hudCtx.lineTo(hw, scanY);
            hudCtx.stroke();
            hudCtx.restore();
          }
        }

        animId = requestAnimationFrame(checkFrame);
      };

      animId = requestAnimationFrame(checkFrame);
      return () => {
        cancelAnimationFrame(animId);
      };
    }, [gestureActive, onStageCommand]);

    const hasParts = workshop.parts.length > 0;
    const readyCount = workshop.parts.filter((p) => p.state === 'ready').length;
    const assemblyPct = hasParts ? Math.round((readyCount / workshop.parts.length) * 100) : 0;

    const handleSubmit = (e: React.FormEvent) => {
      e.preventDefault();
      const text = promptInput.trim();
      if (!text) return;
      soundFx.play('target_lock');
      setPromptInput('');
      if (hasParts && /^(add|change|make|replace|remove|modify|color|resize|swap|edit)\b/i.test(text)) {
        onEditBuild(text);
      } else {
        onStartBuild(text, false);
      }
    };

    const cameraPresets: Array<{ label: string; value: WorkshopCameraPreset }> = [
      { label: 'Iso', value: 'iso' },
      { label: 'Top', value: 'top' },
      { label: 'Front', value: 'front' },
      { label: 'Side', value: 'side' },
      { label: 'Zoom +', value: 'zoom_in' },
      { label: 'Zoom −', value: 'zoom_out' },
    ];

    const lightingPresets: Array<{ label: string; value: WorkshopLightingPreset }> = [
      { label: 'Studio', value: 'studio' },
      { label: 'Day', value: 'day' },
      { label: 'Sunset', value: 'sunset' },
      { label: 'Night', value: 'night' },
    ];

    return (
      <div className="relative h-full w-full overflow-hidden bg-[#04070D]">
        {/* Sandboxed Three.js iframe: allow-scripts ONLY, strict CSP connect-src 'none' */}
        <iframe
          ref={iframeRef}
          title="J.A.R.V.I.S. 3D Workshop Sandbox"
          sandbox="allow-scripts"
          srcDoc={srcDoc}
          className="h-full w-full border-0"
        />

        {/* Subtle Perimeter Optical CAD Framing */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[5]"
          style={{
            boxShadow: 'inset 0 0 110px -36px rgba(0, 0, 0, 0.85)',
          }}
        />

        {/* Active Fabrication Laser Scan Progress Bar */}
        <AnimatePresence>
          {workshop.isBuilding && (
            <motion.div
              initial={{ opacity: 0, y: -12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 z-20"
            >
              <div className="jarvis-hud-plate flex items-center gap-3 rounded-xl px-4 py-2">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[var(--hud-accent)] opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-[var(--hud-accent)]" />
                </span>
                <span className="font-mono text-[11px] tracking-[0.12em] uppercase text-[#EDF5FE]">
                  {workshop.statusLine || 'Fabricating 3D Assembly…'}
                </span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Cinematic Empty-Bay Holographic Blueprint Launcher */}
        <AnimatePresence>
          {!hasParts && !workshop.isBuilding && (
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
              className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center px-6 pb-36"
            >
              {/* Holographic Rotating CAD Core Reticle */}
              <div className="relative flex h-36 w-36 items-center justify-center mb-5">
                <svg viewBox="0 0 160 160" className="absolute inset-0 h-full w-full">
                  <g style={{ transformOrigin: '80px 80px', animation: 'jarvis-spin-slow 24s linear infinite' }}>
                    <circle
                      cx="80"
                      cy="80"
                      r="68"
                      fill="none"
                      stroke="var(--hud-accent)"
                      strokeOpacity="0.4"
                      strokeWidth="1.4"
                      strokeDasharray="24 12 6 12"
                    />
                  </g>
                  <g style={{ transformOrigin: '80px 80px', animation: 'jarvis-spin-reverse 15s linear infinite' }}>
                    <circle
                      cx="80"
                      cy="80"
                      r="52"
                      fill="none"
                      stroke="var(--hud-accent)"
                      strokeOpacity="0.28"
                      strokeWidth="1"
                      strokeDasharray="16 10"
                    />
                  </g>
                </svg>
                <div
                  className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--hud-accent)]/40 bg-[#050C18]/85 text-[var(--hud-accent)] backdrop-blur-md"
                  style={{ boxShadow: '0 0 36px -6px var(--hud-accent-glow)' }}
                >
                  <Box className="h-6 w-6" />
                </div>
              </div>

              <div className="text-center max-w-xl">
                <div className="font-mono text-[10.5px] tracking-[0.22em] uppercase text-[var(--hud-accent)]">
                  Holographic Fabrication Bay
                </div>
                <h2 className="mt-1.5 font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#F3F8FE]">
                  3D CAD & Procedural Assembly
                </h2>
                <p className="mt-1.5 text-xs sm:text-[13px] text-[#8EA6C1]">
                  Describe any mechanism below, pull apart parts with optical hand gestures, or initialize a blueprint.
                </p>
              </div>

              {/* 4 One-Click Fabrication Blueprints */}
              <div className="pointer-events-auto mt-6 grid w-full max-w-2xl grid-cols-1 sm:grid-cols-2 gap-2.5">
                {FABRICATION_BLUEPRINTS.map((bp, idx) => (
                  <motion.button
                    key={bp.code}
                    type="button"
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.08 + idx * 0.05, duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
                    onMouseEnter={() => soundFx.play('hud_click')}
                    onClick={() => {
                      soundFx.play('target_lock');
                      onStartBuild(bp.prompt, false);
                    }}
                    className="jarvis-hud-plate group flex items-center justify-between gap-3 rounded-xl px-4 py-3 text-left cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-[9.5px] tracking-[0.16em] text-[var(--hud-accent)]">
                        {bp.code}
                      </div>
                      <div className="mt-0.5 font-display text-xs font-semibold text-[#EEF5FD] group-hover:text-white truncate">
                        {bp.title}
                      </div>
                    </div>
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-[var(--hud-accent)] group-hover:bg-[var(--hud-accent)]/15 transition-colors">
                      <Cpu className="h-3.5 w-3.5" />
                    </span>
                  </motion.button>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Top-Left Illuminated Assembly Manifest Plate */}
        <AnimatePresence>
          {(workshop.title || workshop.parts.length > 0) && (
            <motion.div
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -16 }}
              transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
              className="pointer-events-none absolute top-4 left-5 z-10 w-[272px]"
            >
              <div className="jarvis-hud-plate rounded-2xl px-4 py-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-mono text-[9.5px] tracking-[0.18em] uppercase text-[var(--hud-accent)]">
                      CAD Assembly Manifest
                    </div>
                    <h2 className="mt-0.5 truncate font-display text-sm font-semibold tracking-tight text-[#F1F6FC]">
                      {workshop.title || '3D Workshop'}
                    </h2>
                  </div>
                  <span className="font-mono text-xs font-semibold tabular-nums text-[var(--hud-accent)]">
                    {assemblyPct}%
                  </span>
                </div>

                {/* Live Assembly Progress Rail */}
                <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.08]">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${assemblyPct}%` }}
                    transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
                    className="h-full rounded-full bg-[var(--hud-accent)]"
                    style={{ boxShadow: '0 0 12px var(--hud-accent-glow)' }}
                  />
                </div>

                <p className="text-[11px] text-[#8FA4BC] tabular-nums">
                  {workshop.statusLine || `${readyCount} of ${workshop.parts.length} parts assembled`}
                </p>

                {workshop.parts.length > 0 && (
                  <div className="max-h-48 overflow-y-auto space-y-1 border-t border-white/[0.08] pt-2 text-[11px] font-mono">
                    {workshop.parts.map((part) => (
                      <div key={part.name} className="flex items-center justify-between gap-3 text-[#D1E0EE]">
                        <span className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                              part.state === 'ready'
                                ? 'bg-emerald-400'
                                : part.state === 'error'
                                  ? 'bg-rose-400'
                                  : 'bg-[var(--hud-accent)] animate-pulse'
                            }`}
                          />
                          <span className="truncate">{part.name}</span>
                        </span>
                        <span
                          className={
                            part.state === 'ready'
                              ? 'text-emerald-400'
                              : part.state === 'error'
                                ? 'text-rose-400'
                                : 'text-[var(--hud-accent)]'
                          }
                        >
                          {part.state === 'ready'
                            ? 'ready'
                            : part.state === 'repairing'
                              ? `fix ${part.repairAttempts}/2`
                              : part.state}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Floating Spatial Gesture HUD */}
        <AnimatePresence>
          {gestureActive && (
            <motion.div
              initial={{ opacity: 0, x: 20, scale: 0.96 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 20, scale: 0.96 }}
              transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
              className="absolute top-4 right-5 z-20 flex flex-col items-end gap-2"
            >
              <div className="jarvis-hud-plate relative overflow-hidden rounded-2xl p-2.5">
                <div className="flex items-center justify-between pb-1.5 px-1 border-b border-white/[0.08]">
                  <div className="flex items-center gap-1.5 font-mono text-[10px] tracking-wider uppercase text-[var(--hud-accent)]">
                    <Sparkles className="h-3 w-3 animate-spin" />
                    <span>Optical Track</span>
                  </div>
                  <button
                    type="button"
                    onClick={toggleGestureMode}
                    className="rounded-md p-0.5 text-slate-400 hover:bg-white/[0.06] hover:text-white cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>

                <div className="relative mt-1.5 h-[100px] w-[148px] overflow-hidden rounded-lg bg-black border border-white/[0.1]">
                  <video
                    ref={gestureVideoRef}
                    autoPlay
                    playsInline
                    muted
                    className="h-full w-full object-cover -scale-x-100 opacity-80"
                  />
                  <canvas ref={gestureCanvasRef} width={160} height={120} className="hidden" />
                  <canvas
                    ref={gestureHudCanvasRef}
                    width={148}
                    height={100}
                    className="pointer-events-none absolute inset-0 h-full w-full"
                  />
                  <div className="pointer-events-none absolute inset-0">
                    <div className="absolute top-1 left-1 h-2.5 w-2.5 border-t-2 border-l-2 border-[var(--hud-accent)]" />
                    <div className="absolute top-1 right-1 h-2.5 w-2.5 border-t-2 border-r-2 border-[var(--hud-accent)]" />
                    <div className="absolute bottom-1 left-1 h-2.5 w-2.5 border-b-2 border-l-2 border-[var(--hud-accent)]" />
                    <div className="absolute bottom-1 right-1 h-2.5 w-2.5 border-b-2 border-r-2 border-[var(--hud-accent)]" />
                  </div>
                </div>

                <div className="mt-1.5 flex items-center justify-between px-1.5 py-0.5 rounded-md bg-black/45 border border-white/[0.06] font-mono text-[9.5px]">
                  <span className="text-slate-400">Vector</span>
                  <span className="text-[var(--hud-accent)] font-semibold truncate max-w-[95px]">{gestureStatus}</span>
                </div>

                <div className="mt-1.5 flex flex-col gap-0.5 font-mono text-[9.5px] text-[#7F93AA]">
                  <div className="flex justify-between">
                    <span>Swipe ↔</span> <span className="text-[var(--hud-accent)]">Orbit</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Swipe ↕</span> <span className="text-[var(--hud-accent)]">Zoom</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Spread ↔</span> <span className="text-[var(--hud-accent)]">Explode</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Pinch ⇥⇤</span> <span className="text-[var(--hud-accent)]">Assemble</span>
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Central Holographic Gesture Notification Toast */}
        <AnimatePresence>
          {lastGestureToast && (
            <motion.div
              key={lastGestureToast.id}
              initial={{ opacity: 0, scale: 0.9, y: -8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: -6 }}
              className="pointer-events-none absolute top-16 left-1/2 -translate-x-1/2 z-30"
            >
              <div
                className="jarvis-hud-plate rounded-xl px-5 py-2 font-mono text-xs font-semibold tracking-wider text-[var(--hud-accent)]"
                style={{ boxShadow: '0 0 28px var(--hud-accent-soft)' }}
              >
                {lastGestureToast.text}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Unified Collapsible Bottom Fabrication Console */}
        <div className="absolute bottom-5 left-1/2 z-20 flex w-[min(940px,94%)] -translate-x-1/2 flex-col items-center">
          <button
            type="button"
            onClick={() => {
              soundFx.play('hud_click');
              setDockCollapsed((v) => !v);
            }}
            className="jarvis-hud-plate mb-2 inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1 text-xs font-medium text-slate-300 transition-colors hover:text-white whitespace-nowrap cursor-pointer"
          >
            {dockCollapsed ? <ChevronUp className="h-3.5 w-3.5 text-[var(--hud-accent)]" /> : <ChevronDown className="h-3.5 w-3.5 text-[var(--hud-accent)]" />}
            {dockCollapsed ? 'Show Fabrication Deck' : 'Hide Controls'}
          </button>

          <AnimatePresence>
            {!dockCollapsed && (
              <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 14 }}
                transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                className="jarvis-hud-plate w-full rounded-2xl p-3.5"
              >
                {/* Row 1: Build / Edit prompt bar */}
                <form
                  onSubmit={handleSubmit}
                  className="flex flex-wrap items-center gap-2 rounded-xl border border-white/[0.1] bg-[#040914]/90 px-3 py-1.5 focus-within:border-[var(--hud-accent)]/55 transition-colors"
                >
                  <input
                    type="text"
                    value={promptInput}
                    onChange={(e) => setPromptInput(e.target.value)}
                    placeholder={
                      hasParts
                        ? 'Describe a new 3D build or start with "Add / Change / Make…" to edit in place'
                        : 'Build a 3D model (e.g., "Mark VII Arc Reactor with copper coils")'
                    }
                    className="min-w-[200px] flex-1 bg-transparent px-1 py-1 text-xs text-slate-100 placeholder:text-[#6B8098] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={workshop.isBuilding || !promptInput.trim()}
                    title={workshop.isBuilding ? 'Building…' : 'Fabricate 3D Model'}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--hud-accent)]/20 text-[var(--hud-accent)] transition-all hover:bg-[var(--hud-accent)] hover:text-[#041019] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                  >
                    <Send className="h-3.5 w-3.5" />
                  </button>
                  {hasParts && promptInput.trim() && (
                    <button
                      type="button"
                      disabled={workshop.isBuilding}
                      onClick={() => {
                        const txt = promptInput.trim();
                        setPromptInput('');
                        onEditBuild(txt);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.05] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-[var(--hud-accent)]/40 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Wrench className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
                      Edit In Place
                    </button>
                  )}
                  {hasVisionFrame && (
                    <button
                      type="button"
                      disabled={workshop.isBuilding}
                      onClick={() =>
                        onStartBuild(
                          promptInput.trim() || 'Reconstruct the object or plan shown on screen in 3D',
                          true
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--hud-accent)]/40 bg-[var(--hud-accent)]/14 px-3 py-1.5 text-xs font-medium text-[#EEF4FC] transition-colors hover:bg-[var(--hud-accent)]/24 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Camera className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
                      From Sight
                    </button>
                  )}
                </form>

                {/* Row 2: Instant Zero-LLM Stage Controls */}
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] pt-2.5 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={!hasParts}
                      onClick={() => {
                        soundFx.play('repulsor');
                        onStageCommand(workshop.isExploded ? 'assemble' : 'explode');
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-medium transition-all whitespace-nowrap disabled:opacity-40 cursor-pointer ${
                        workshop.isExploded
                          ? 'border-[var(--hud-accent)]/55 bg-[var(--hud-accent)]/18 text-[#F1F6FC]'
                          : 'border-white/[0.08] bg-[#060C18]/90 text-slate-300 hover:border-white/[0.18] hover:text-white'
                      }`}
                    >
                      <Layers className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
                      {workshop.isExploded ? 'Assemble' : 'Pull Apart'}
                    </button>

                    <button
                      type="button"
                      disabled={!hasParts}
                      onClick={() => {
                        soundFx.play('hud_click');
                        onStageCommand('toggle_spin');
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-medium transition-all whitespace-nowrap disabled:opacity-40 cursor-pointer ${
                        workshop.isSpinning
                          ? 'border-[var(--hud-accent)]/55 bg-[var(--hud-accent)]/18 text-[#F1F6FC]'
                          : 'border-white/[0.08] bg-[#060C18]/90 text-slate-300 hover:border-white/[0.18] hover:text-white'
                      }`}
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${workshop.isSpinning ? 'animate-spin text-[var(--hud-accent)]' : ''}`} />
                      {workshop.isSpinning ? 'Stop Spin' : 'Spin'}
                    </button>

                    <button
                      type="button"
                      disabled={!hasParts}
                      onClick={() => {
                        soundFx.play('hud_click');
                        onStageCommand('toggle-physics');
                      }}
                      title="Enable/disable gravity, collision detection, and interactive part dragging"
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-medium transition-all whitespace-nowrap disabled:opacity-40 cursor-pointer ${
                        workshop.physicsEnabled
                          ? 'border-[var(--hud-accent)]/55 bg-[var(--hud-accent)]/18 text-[#F1F6FC]'
                          : 'border-white/[0.08] bg-[#060C18]/90 text-slate-300 hover:border-white/[0.18] hover:text-white'
                      }`}
                    >
                      <Orbit className="h-3.5 w-3.5" />
                      {workshop.physicsEnabled ? 'Physics On' : 'Physics'}
                    </button>

                    <div className="mx-0.5 h-4 w-px bg-white/[0.08]" />

                    {cameraPresets.map((cp) => (
                      <button
                        key={cp.value}
                        type="button"
                        disabled={!hasParts}
                        onClick={() => {
                          soundFx.play('hud_click');
                          onStageCommand('camera', cp.value);
                        }}
                        className="rounded-lg border border-white/[0.08] bg-[#060C18]/90 px-2 py-1.5 font-mono text-[11px] text-slate-300 transition-colors hover:border-[var(--hud-accent)]/40 hover:text-white disabled:opacity-40 whitespace-nowrap cursor-pointer"
                      >
                        {cp.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <Sun className="h-3.5 w-3.5 text-[#7D92A8]" />
                    {lightingPresets.map((lp) => (
                      <button
                        key={lp.value}
                        type="button"
                        onClick={() => {
                          soundFx.play('hud_click');
                          onStageCommand('lighting', lp.value);
                        }}
                        className={`rounded-lg border px-2 py-1.5 font-mono text-[11px] transition-colors whitespace-nowrap cursor-pointer ${
                          workshop.lighting === lp.value
                            ? 'border-[var(--hud-accent)]/50 bg-[var(--hud-accent)]/18 text-[#F1F6FC]'
                            : 'border-white/[0.08] bg-[#060C18]/90 text-[#8FA4BC] hover:text-white'
                        }`}
                      >
                        {lp.label}
                      </button>
                    ))}

                    <div className="mx-0.5 h-4 w-px bg-white/[0.08]" />

                    {onToggleMicMute && (
                      <button
                        type="button"
                        onClick={onToggleMicMute}
                        title={micMuted ? 'Unmute microphone' : 'Mute microphone'}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-medium transition-colors whitespace-nowrap cursor-pointer ${
                          micMuted
                            ? 'border-amber-500/45 bg-amber-500/15 text-amber-300'
                            : 'border-white/[0.08] bg-[#060C18]/90 text-slate-300 hover:border-white/[0.18] hover:text-white'
                        }`}
                      >
                        {micMuted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                        {micMuted ? 'Mic Muted' : 'Mic On'}
                      </button>
                    )}

                    {onToggleSpeakerMute && (
                      <button
                        type="button"
                        onClick={onToggleSpeakerMute}
                        title={speakerMuted ? 'Unmute audio output' : 'Mute audio output'}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-medium transition-colors whitespace-nowrap cursor-pointer ${
                          speakerMuted
                            ? 'border-amber-500/45 bg-amber-500/15 text-amber-300'
                            : 'border-white/[0.08] bg-[#060C18]/90 text-slate-300 hover:border-white/[0.18] hover:text-white'
                        }`}
                      >
                        {speakerMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                        {speakerMuted ? 'Muted' : 'Audio On'}
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={!hasParts}
                      onClick={() => {
                        soundFx.play('target_lock');
                        onStageCommand('export_stl');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/12 px-2.5 py-1.5 font-medium text-emerald-300 transition-colors hover:bg-emerald-500/20 disabled:opacity-40 whitespace-nowrap cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Export STL
                    </button>

                    <div className="mx-0.5 h-4 w-px bg-white/[0.08]" />

                    <button
                      type="button"
                      onClick={toggleGestureMode}
                      title="Toggle spatial webcam hand gesture tracking"
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-medium transition-all whitespace-nowrap cursor-pointer ${
                        gestureActive
                          ? 'border-[var(--hud-accent)]/60 bg-[var(--hud-accent)]/20 text-[#F1F6FC] shadow-[0_0_16px_var(--hud-accent-soft)]'
                          : 'border-white/[0.08] bg-[#060C18]/90 text-slate-300 hover:border-[var(--hud-accent)]/40 hover:text-white'
                      }`}
                    >
                      <Hand className="h-3.5 w-3.5" />
                      {gestureActive ? 'Gestures Active' : 'Gestures'}
                    </button>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    );
  }
);

