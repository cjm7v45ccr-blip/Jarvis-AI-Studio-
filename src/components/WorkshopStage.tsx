import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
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

    // Attach stream to video element when active
    useEffect(() => {
      if (gestureActive && gestureVideoRef.current && gestureStreamRef.current) {
        gestureVideoRef.current.srcObject = gestureStreamRef.current;
        void gestureVideoRef.current.play().catch(() => {});
      }
    }, [gestureActive]);

    // Cleanup video tracks on unmount
    useEffect(() => {
      return () => {
        if (gestureStreamRef.current) {
          gestureStreamRef.current.getTracks().forEach((t) => t.stop());
          gestureStreamRef.current = null;
        }
      };
    }, []);

    // Natural Optical Gesture Engine with Directional Velocity & Live HUD Target Tracker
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

          // Sample motion pixels with threshold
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
              // Mirror X so it strictly matches the mirrored video preview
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

            // Record trajectory point
            const history = gestureHistoryRef.current;
            history.push({ x: cx, y: cy, spread: currentSpread, count: motionCount, t: now });

            // Prune history older than 300ms
            while (history.length > 0 && now - history[0].t > 300) {
              history.shift();
            }

            // Analyze velocity over the trajectory window
            if (history.length >= 3 && now - lastGestureTimeRef.current > 420) {
              const first = history[0];
              const last = history[history.length - 1];
              const dtSec = Math.max(0.04, (last.t - first.t) / 1000);

              const deltaX = last.x - first.x;
              const deltaY = last.y - first.y;
              const deltaSpread = last.spread - first.spread;

              const vx = deltaX / dtSec; // horizontal velocity (pixels / sec)
              const vy = deltaY / dtSec; // vertical velocity (pixels / sec)
              const vs = deltaSpread / dtSec; // expansion velocity

              // 1. Two-Hand Spread Outward -> Explode Assembly View
              if (deltaSpread > 25 && last.spread > 68 && vs > 110) {
                lastGestureTimeRef.current = now;
                gestureHistoryRef.current = [];
                onStageCommand('explode');
                triggerGestureToast('PULL APART: EXPLODED VIEW');
                setGestureStatus('PULL APART (EXPLODE)');
              }
              // 2. Two-Hand Pinch Inward -> Reassemble All Parts
              else if (deltaSpread < -25 && first.spread > 62 && vs < -110) {
                lastGestureTimeRef.current = now;
                gestureHistoryRef.current = [];
                onStageCommand('assemble');
                triggerGestureToast('PINCH: ASSEMBLE');
                setGestureStatus('PINCH (ASSEMBLE)');
              }
              // 3. Fast Horizontal Swipe Right -> Orbit / Turn Right
              else if (deltaX > 22 && vx > 120 && Math.abs(deltaX) > 1.25 * Math.abs(deltaY)) {
                lastGestureTimeRef.current = now;
                gestureHistoryRef.current = [];
                onStageCommand('orbit', 'right');
                triggerGestureToast('SWIPE RIGHT: ORBIT');
                setGestureStatus('SWIPE RIGHT');
              }
              // 4. Fast Horizontal Swipe Left -> Orbit / Turn Left
              else if (deltaX < -22 && vx < -120 && Math.abs(deltaX) > 1.25 * Math.abs(deltaY)) {
                lastGestureTimeRef.current = now;
                gestureHistoryRef.current = [];
                onStageCommand('orbit', 'left');
                triggerGestureToast('SWIPE LEFT: ORBIT');
                setGestureStatus('SWIPE LEFT');
              }
              // 5. Fast Vertical Swipe Up -> Zoom In
              else if (deltaY < -18 && vy < -100 && Math.abs(deltaY) > 1.25 * Math.abs(deltaX)) {
                lastGestureTimeRef.current = now;
                gestureHistoryRef.current = [];
                onStageCommand('camera', 'zoom_in');
                triggerGestureToast('SWIPE UP: ZOOM IN');
                setGestureStatus('SWIPE UP');
              }
              // 6. Fast Vertical Swipe Down -> Zoom Out
              else if (deltaY > 18 && vy > 100 && Math.abs(deltaY) > 1.25 * Math.abs(deltaX)) {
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
            // Prune if idle
            if (gestureHistoryRef.current.length > 0 && now - gestureHistoryRef.current[gestureHistoryRef.current.length - 1].t > 180) {
              gestureHistoryRef.current = [];
              setGestureStatus('SEARCHING FOR HAND...');
            }
          }
        }

        prevFrameData = new Uint8ClampedArray(data);

        // Render Sci-Fi Holographic HUD Over Video
        if (hudCtx && hudCanvas) {
          const hw = hudCanvas.width;
          const hh = hudCanvas.height;
          hudCtx.clearRect(0, 0, hw, hh);

          if (detectedCentroid) {
            // Hand position scaled to HUD dimensions
            const hx = (detectedCentroid.x / w) * hw;
            const hy = (detectedCentroid.y / h) * hh;
            const r = Math.min(32, Math.max(14, (detectedCentroid.spread / w) * hw * 0.45));

            // Glowing cyan reticle circle
            hudCtx.save();
            hudCtx.strokeStyle = '#38d4e0';
            hudCtx.lineWidth = 1.5;
            hudCtx.shadowColor = '#38d4e0';
            hudCtx.shadowBlur = 8;
            hudCtx.beginPath();
            hudCtx.arc(hx, hy, r, 0, Math.PI * 2);
            hudCtx.stroke();

            // Center target dot
            hudCtx.fillStyle = '#38d4e0';
            hudCtx.beginPath();
            hudCtx.arc(hx, hy, 2.5, 0, Math.PI * 2);
            hudCtx.fill();

            // Corner brackets
            const bLen = 6;
            hudCtx.lineWidth = 2;
            hudCtx.beginPath();
            // Top-left
            hudCtx.moveTo(hx - r - 4, hy - r + bLen);
            hudCtx.lineTo(hx - r - 4, hy - r - 4);
            hudCtx.lineTo(hx - r + bLen, hy - r - 4);
            // Top-right
            hudCtx.moveTo(hx + r + 4 - bLen, hy - r - 4);
            hudCtx.lineTo(hx + r + 4, hy - r - 4);
            hudCtx.lineTo(hx + r + 4, hy - r + bLen);
            // Bottom-left
            hudCtx.moveTo(hx - r - 4, hy + r - bLen);
            hudCtx.lineTo(hx - r - 4, hy + r + 4);
            hudCtx.lineTo(hx - r + bLen, hy + r + 4);
            // Bottom-right
            hudCtx.moveTo(hx + r + 4 - bLen, hy + r + 4);
            hudCtx.lineTo(hx + r + 4, hy + r + 4);
            hudCtx.lineTo(hx + r + 4, hy + r - bLen);
            hudCtx.stroke();

            // Draw motion trail vector if moving
            const hist = gestureHistoryRef.current;
            if (hist.length >= 2) {
              hudCtx.strokeStyle = 'rgba(56, 212, 224, 0.7)';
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
            // Idle holographic laser sweep line
            scanY = (scanY + 1.2) % hh;
            hudCtx.save();
            hudCtx.strokeStyle = 'rgba(56, 212, 224, 0.35)';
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

    const handleSubmit = (e: React.FormEvent) => {
      e.preventDefault();
      const text = promptInput.trim();
      if (!text) return;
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

        {/* Top-Left Title & Part Assembly Progress (Legible over dark & bright lighting presets) */}
        {(workshop.title || workshop.parts.length > 0) && (
          <div className="pointer-events-none absolute top-4 left-5 z-10 max-w-xs">
            <div className="jarvis-glass rounded-2xl px-4 py-3 space-y-2 shadow-xl">
              <div>
                <h2 className="font-display text-sm font-semibold tracking-tight text-[#F1F6FC]">
                  {workshop.title || '3D Workshop'}
                </h2>
                <p className="text-[11.5px] text-[#8FA4BC] tabular-nums">
                  {workshop.statusLine ||
                    `${workshop.parts.filter((p) => p.state === 'ready').length} of ${workshop.parts.length} parts assembled`}
                </p>
              </div>
              {workshop.parts.length > 0 && (
                <div className="space-y-1 border-t border-white/[0.08] pt-2 text-[11px] font-mono">
                  {workshop.parts.map((part) => (
                    <div key={part.name} className="flex items-center justify-between gap-3 text-[#D1E0EE]">
                      <span className="truncate">{part.name}</span>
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
                            ? `repair ${part.repairAttempts}/2`
                            : part.state}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Floating Spatial Gesture HUD */}
        {gestureActive && (
          <div className="absolute top-4 right-5 z-20 flex flex-col items-end gap-2 animate-in fade-in slide-in-from-top-3 duration-200">
            <div className="jarvis-glass relative overflow-hidden rounded-2xl border-[var(--hud-accent)]/35 p-2.5 shadow-2xl">
              <div className="flex items-center justify-between pb-1.5 px-1 border-b border-white/[0.08]">
                <div className="flex items-center gap-1.5 font-mono text-[10px] text-[var(--hud-accent)]">
                  <Sparkles className="h-3 w-3 animate-spin" />
                  <span>Gesture Tracker</span>
                </div>
                <button
                  type="button"
                  onClick={toggleGestureMode}
                  className="rounded-md p-0.5 text-slate-400 hover:bg-white/[0.06] hover:text-white cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>

              {/* Live Video Feed with Holographic HUD Elements */}
              <div className="relative mt-1.5 h-[100px] w-[140px] overflow-hidden rounded-lg bg-black border border-white/[0.1]">
                <video
                  ref={gestureVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className="h-full w-full object-cover -scale-x-100 opacity-80"
                />
                <canvas ref={gestureCanvasRef} width={160} height={120} className="hidden" />
                {/* Real-time Optical Tracking HUD canvas */}
                <canvas
                  ref={gestureHudCanvasRef}
                  width={140}
                  height={100}
                  className="pointer-events-none absolute inset-0 h-full w-full"
                />

                {/* Optical Target Overlay Corners */}
                <div className="pointer-events-none absolute inset-0">
                  <div className="absolute top-1 left-1 h-2 w-2 border-t-2 border-l-2 border-[var(--hud-accent)]" />
                  <div className="absolute top-1 right-1 h-2 w-2 border-t-2 border-r-2 border-[var(--hud-accent)]" />
                  <div className="absolute bottom-1 left-1 h-2 w-2 border-b-2 border-l-2 border-[var(--hud-accent)]" />
                  <div className="absolute bottom-1 right-1 h-2 w-2 border-b-2 border-r-2 border-[var(--hud-accent)]" />
                </div>
              </div>

              {/* Real-Time Detection Status Banner */}
              <div className="mt-1.5 flex items-center justify-between px-1.5 py-0.5 rounded-md bg-black/35 border border-white/[0.06] font-mono text-[9.5px]">
                <span className="text-slate-400">State</span>
                <span className="text-[var(--hud-accent)] font-semibold truncate max-w-[95px]">{gestureStatus}</span>
              </div>

              {/* Natural 6-DOF Gesture Cheat Sheet */}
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
          </div>
        )}

        {/* Central Holographic Gesture Notification Toast */}
        {lastGestureToast && (
          <div className="pointer-events-none absolute top-16 left-1/2 -translate-x-1/2 z-30 animate-in zoom-in-95 fade-in duration-150">
            <div className="jarvis-glass rounded-full border-[var(--hud-accent)]/50 px-5 py-2 font-mono text-xs font-semibold tracking-wide text-[var(--hud-accent)] shadow-[0_0_24px_var(--hud-accent-soft)]">
              {lastGestureToast.text}
            </div>
          </div>
        )}

        {/* Unified Collapsible Bottom Control Dock (Zero Viewport Occlusion) */}
        <div className="absolute bottom-5 left-1/2 z-20 flex w-[min(920px,94%)] -translate-x-1/2 flex-col items-center">
          <button
            type="button"
            onClick={() => setDockCollapsed((v) => !v)}
            className="jarvis-glass mb-2 inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-medium text-slate-300 transition-colors hover:border-[var(--hud-accent)]/45 hover:text-white whitespace-nowrap cursor-pointer"
          >
            {dockCollapsed ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            {dockCollapsed ? 'Show Controls' : 'Hide Controls'}
          </button>

          {!dockCollapsed && (
            <div className="jarvis-glass w-full rounded-2xl p-3.5 shadow-[0_24px_64px_rgba(0,0,0,0.75)]">
              {/* Row 1: Build / Edit prompt bar */}
              <form
                onSubmit={handleSubmit}
                className="flex flex-wrap items-center gap-2 rounded-xl border border-white/[0.1] bg-[#050A14]/90 px-3 py-1.5 focus-within:border-[var(--hud-accent)]/50 transition-colors"
              >
                <input
                  type="text"
                  value={promptInput}
                  onChange={(e) => setPromptInput(e.target.value)}
                  placeholder={
                    hasParts
                      ? 'Describe a new 3D build or start with "Add / Change / Make…" to edit in place'
                      : 'Build a 3D model (e.g., "BertoPad 3x3 mechanical macropad with dual rotary encoders")'
                  }
                  className="min-w-[200px] flex-1 bg-transparent px-1 py-1 text-xs text-slate-100 placeholder:text-[#6B8098] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={workshop.isBuilding || !promptInput.trim()}
                  title={workshop.isBuilding ? 'Building…' : 'Build'}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--hud-accent)]/18 text-[var(--hud-accent)] transition-colors hover:bg-[var(--hud-accent)] hover:text-[#041019] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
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
                    onClick={() => onStageCommand(workshop.isExploded ? 'assemble' : 'explode')}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-medium transition-colors whitespace-nowrap disabled:opacity-40 cursor-pointer ${
                      workshop.isExploded
                        ? 'border-[var(--hud-accent)]/45 bg-[var(--hud-accent)]/16 text-[#F1F6FC]'
                        : 'border-white/[0.08] bg-[#060C18]/90 text-slate-300 hover:border-white/[0.18] hover:text-white'
                    }`}
                  >
                    <Layers className="h-3.5 w-3.5" />
                    {workshop.isExploded ? 'Assemble' : 'Pull Apart'}
                  </button>

                  <button
                    type="button"
                    disabled={!hasParts}
                    onClick={() => onStageCommand('toggle_spin')}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-medium transition-colors whitespace-nowrap disabled:opacity-40 cursor-pointer ${
                      workshop.isSpinning
                        ? 'border-[var(--hud-accent)]/45 bg-[var(--hud-accent)]/16 text-[#F1F6FC]'
                        : 'border-white/[0.08] bg-[#060C18]/90 text-slate-300 hover:border-white/[0.18] hover:text-white'
                    }`}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    {workshop.isSpinning ? 'Stop Spin' : 'Spin'}
                  </button>

                  <button
                    type="button"
                    disabled={!hasParts}
                    onClick={() => onStageCommand('toggle-physics')}
                    title="Enable/disable gravity, collision detection, and interactive part dragging"
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-medium transition-colors whitespace-nowrap disabled:opacity-40 cursor-pointer ${
                      workshop.physicsEnabled
                        ? 'border-[var(--hud-accent)]/45 bg-[var(--hud-accent)]/16 text-[#F1F6FC]'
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
                      onClick={() => onStageCommand('camera', cp.value)}
                      className="rounded-lg border border-white/[0.08] bg-[#060C18]/90 px-2 py-1.5 text-slate-300 transition-colors hover:border-white/[0.18] hover:text-white disabled:opacity-40 whitespace-nowrap cursor-pointer"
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
                      onClick={() => onStageCommand('lighting', lp.value)}
                      className={`rounded-lg border px-2 py-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                        workshop.lighting === lp.value
                          ? 'border-[var(--hud-accent)]/45 bg-[var(--hud-accent)]/16 text-[#F1F6FC]'
                          : 'border-white/[0.08] bg-[#060C18]/90 text-[#8FA4BC] hover:text-white'
                      }`}
                    >
                      {lp.label}
                    </button>
                  ))}

                  <div className="mx-0.5 h-4 w-px bg-white/[0.08]" />

                  {/* Audio & Mic Mute Controls in Workshop Dock */}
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
                    onClick={() => onStageCommand('export_stl')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/12 px-2.5 py-1.5 font-medium text-emerald-300 transition-colors hover:bg-emerald-500/20 disabled:opacity-40 whitespace-nowrap cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export STL
                  </button>

                  <div className="mx-0.5 h-4 w-px bg-white/[0.08]" />

                  {/* Spatial Optical Gesture Control Button */}
                  <button
                    type="button"
                    onClick={toggleGestureMode}
                    title="Toggle spatial webcam hand gesture tracking"
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-medium transition-all whitespace-nowrap cursor-pointer ${
                      gestureActive
                        ? 'border-[var(--hud-accent)]/60 bg-[var(--hud-accent)]/18 text-[#F1F6FC] shadow-[0_0_12px_var(--hud-accent-soft)]'
                        : 'border-white/[0.08] bg-[#060C18]/90 text-slate-300 hover:border-white/[0.18] hover:text-white'
                    }`}
                  >
                    <Hand className="h-3.5 w-3.5" />
                    {gestureActive ? 'Gestures Active' : 'Gestures'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }
);
