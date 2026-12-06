import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { getHudTheme, type HudPersona } from '../engine/hudTheme';
import type { ActiveWorkspaceView, LiveConnectionState } from '../types/jarvis';

interface LiveVisorHudProps {
  enabled: boolean;
  persona: HudPersona;
  activeView: ActiveWorkspaceView;
  liveState: LiveConnectionState;
  isSpeaking: boolean;
  isThinking: boolean;
  activityStatus: string | null;
  getOutputLevel: () => number;
  getInputLevel: () => number;
}

const VIEW_LABELS: Record<ActiveWorkspaceView, string> = {
  home: 'CORE COMMAND',
  galaxy: 'KNOWLEDGE GALAXY',
  workshop: '3D WORKSHOP',
  code: 'CODE STUDIO',
  maps: 'OPENSTREETMAP NAV',
  hardware: 'HARDWARE & ROVER',
  vault: 'VAULT ARCHIVE',
  agent: 'MISSION TASKS',
  settings: 'SYSTEM CONFIG',
};

/**
 * 60fps Iron Man-style holographic helmet visor HUD layer.
 * - Compositor-only mouse-parallax optical arcs & elevation ticks
 * - Real-time audio-reactive waveform ribbon along bottom visor perimeter
 * - Persona-colored optical scanline sweep on workspace tab or AI persona change
 * - Zero pointer interference (pointer-events-none) and respects prefers-reduced-motion
 */
export function LiveVisorHud({
  enabled,
  persona,
  activeView,
  liveState,
  isSpeaking,
  isThinking,
  activityStatus,
  getOutputLevel,
  getInputLevel,
}: LiveVisorHudProps) {
  const theme = getHudTheme(persona);
  const accent = theme.accent;
  const glow = theme.glow;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const parallaxRef = useRef<HTMLDivElement | null>(null);
  const pointerTargetRef = useRef({ x: 0, y: 0 });
  const pointerSmoothRef = useRef({ x: 0, y: 0 });
  const stateRef = useRef({
    accent,
    isSpeaking,
    isThinking,
    isLive: liveState === 'connected',
    getOutputLevel,
    getInputLevel,
  });

  stateRef.current = {
    accent,
    isSpeaking,
    isThinking,
    isLive: liveState === 'connected',
    getOutputLevel,
    getInputLevel,
  };

  // Trigger a crisp optical sweep whenever activeView or persona changes
  const [sweepKey, setSweepKey] = useState(0);
  const prevViewPersonaRef = useRef(`${activeView}:${persona}`);
  useEffect(() => {
    const next = `${activeView}:${persona}`;
    if (next !== prevViewPersonaRef.current) {
      prevViewPersonaRef.current = next;
      setSweepKey((k) => k + 1);
    }
  }, [activeView, persona]);

  // Pointer parallax tracking (compositor transform only — zero React re-renders on mousemove)
  useEffect(() => {
    if (!enabled) return;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) return;

    const onMove = (e: MouseEvent) => {
      const nx = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      const ny = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
      pointerTargetRef.current.x = nx;
      pointerTargetRef.current.y = ny;
    };
    window.addEventListener('mousemove', onMove, { passive: true });
    return () => window.removeEventListener('mousemove', onMove);
  }, [enabled]);

  // 60fps Canvas Audio-Reactive Visor Telemetry Ribbon + Optical Shockwaves + Parallax Loop
  useEffect(() => {
    if (!enabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let animId = 0;
    let width = 0;
    let height = 0;
    let dpr = 1;

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      width = parent.clientWidth;
      height = parent.clientHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    };
    resize();

    const ro = new ResizeObserver(resize);
    if (canvas.parentElement) ro.observe(canvas.parentElement);

    const history = new Float32Array(72);
    let smoothLevel = 0;
    let lastTime = performance.now();

    const hexToRgb = (hex: string): [number, number, number] => {
      const clean = hex.replace('#', '');
      if (clean.length !== 6) return [56, 217, 245];
      return [
        parseInt(clean.slice(0, 2), 16) || 56,
        parseInt(clean.slice(2, 4), 16) || 217,
        parseInt(clean.slice(4, 6), 16) || 245,
      ];
    };

    const draw = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const t = now * 0.001;

      // Smooth helmet parallax transform on SVG optics layer
      if (!reducedMotion && parallaxRef.current) {
        const k = 1 - Math.exp(-dt * 6.5);
        pointerSmoothRef.current.x += (pointerTargetRef.current.x - pointerSmoothRef.current.x) * k;
        pointerSmoothRef.current.y += (pointerTargetRef.current.y - pointerSmoothRef.current.y) * k;
        const tx = (-pointerSmoothRef.current.x * 11).toFixed(2);
        const ty = (-pointerSmoothRef.current.y * 8).toFixed(2);
        parallaxRef.current.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const st = stateRef.current;
      const [r, g, b] = hexToRgb(st.accent);
      const rgba = (a: number) => `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, a)).toFixed(3)})`;

      const liveAudio = Math.max(st.getOutputLevel(), st.getInputLevel());
      const syntheticActive = st.isSpeaking
        ? 0.42 + 0.32 * Math.abs(Math.sin(t * 7.2) * Math.cos(t * 3.1))
        : st.isThinking
          ? 0.28 + 0.16 * Math.sin(t * 5.0)
          : st.isLive
            ? 0.12 + 0.06 * Math.sin(t * 2.4)
            : 0.04;
      const targetLevel = Math.max(liveAudio, syntheticActive);
      smoothLevel += (targetLevel - smoothLevel) * (1 - Math.exp(-dt * 12));

      // Shift waveform history smoothly
      for (let i = 0; i < history.length - 1; i++) {
        history[i] = history[i + 1];
      }
      history[history.length - 1] = smoothLevel;

      // 1. Top Precision Horizon Ruler + Thinking/Speaking Sweeping Beam
      const topY = 12;
      const centerX = width * 0.5;
      const rulerSpan = Math.min(460, width * 0.44);

      if (rulerSpan > 160) {
        const leftX = centerX - rulerSpan * 0.5;
        const rightX = centerX + rulerSpan * 0.5;
        const tickCount = 28;
        const drift = reducedMotion ? 0 : pointerSmoothRef.current.x * 14;

        ctx.strokeStyle = rgba(0.16);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(leftX, topY);
        ctx.lineTo(rightX, topY);
        ctx.stroke();

        for (let i = 0; i <= tickCount; i++) {
          const frac = i / tickCount;
          const x = leftX + frac * rulerSpan + drift * 0.35;
          if (x < leftX || x > rightX) continue;
          const isMajor = i % 7 === 0;
          const distFromCenter = Math.abs(frac - 0.5) * 2;
          const alpha = (isMajor ? 0.42 : 0.18) * (1 - distFromCenter * 0.55);
          ctx.strokeStyle = rgba(alpha);
          ctx.beginPath();
          ctx.moveTo(x, topY);
          ctx.lineTo(x, topY + (isMajor ? 7 : 3.5));
          ctx.stroke();
        }

        // Animated sweep pulse along top ruler when speaking or thinking
        if (!reducedMotion && (st.isThinking || st.isSpeaking || st.isLive)) {
          const speed = st.isThinking ? 1.55 : st.isSpeaking ? 1.15 : 0.45;
          const phase = (t * speed) % 1;
          const beamX = leftX + phase * rulerSpan;
          const grad = ctx.createLinearGradient(beamX - 65, topY, beamX + 65, topY);
          grad.addColorStop(0, rgba(0));
          grad.addColorStop(0.5, rgba(st.isThinking ? 0.85 : 0.55));
          grad.addColorStop(1, rgba(0));
          ctx.strokeStyle = grad;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(Math.max(leftX, beamX - 65), topY);
          ctx.lineTo(Math.min(rightX, beamX + 65), topY);
          ctx.stroke();
        }
      }

      // 2. Side Vertical Elevation Pitch Ladders (Iron Man Helmet Optics)
      if (width >= 960 && height >= 480) {
        const ladderHeight = Math.min(240, height * 0.32);
        const ladderTop = height * 0.5 - ladderHeight * 0.5;
        const pitchOffset = reducedMotion ? 0 : pointerSmoothRef.current.y * 16;
        const steps = 12;

        for (const side of [-1, 1] as const) {
          const edgeX = side === -1 ? 14 : width - 14;
          const inward = side === -1 ? 1 : -1;
          for (let i = 0; i <= steps; i++) {
            const frac = i / steps;
            const y = ladderTop + frac * ladderHeight + pitchOffset;
            if (y < ladderTop - 8 || y > ladderTop + ladderHeight + 8) continue;
            const centerProximity = 1 - Math.abs(frac - 0.5) * 2;
            const isMajor = i % 3 === 0;
            const tickLen = isMajor ? 10 : 5;
            ctx.strokeStyle = rgba((isMajor ? 0.32 : 0.14) * (0.35 + centerProximity * 0.65));
            ctx.lineWidth = isMajor ? 1.2 : 1;
            ctx.beginPath();
            ctx.moveTo(edgeX, y);
            ctx.lineTo(edgeX + inward * tickLen, y);
            ctx.stroke();
          }
        }
      }

      // 3. Subtle Audio-Reactive Horizon Equalizer along the bottom visor edge
      if (!reducedMotion && (smoothLevel > 0.055 || st.isSpeaking || st.isThinking || st.isLive)) {
        const barCount = 36;
        const span = Math.min(340, width * 0.32);
        const startX = centerX - span * 0.5;
        const baseY = height - 6;
        const step = span / barCount;

        for (let i = 0; i < barCount; i++) {
          const mirrorIdx = Math.abs(i - (barCount - 1) / 2) / ((barCount - 1) / 2);
          const envelope = Math.pow(1 - mirrorIdx, 1.4);
          const histIdx = Math.min(history.length - 1, Math.floor((1 - mirrorIdx) * (history.length - 1)));
          const wave = 0.55 + 0.45 * Math.sin(t * 8.5 + i * 0.6);
          const h = Math.max(1.5, history[histIdx] * 18 * envelope * wave);
          const x = startX + i * step;
          ctx.fillStyle = rgba(0.22 + smoothLevel * 0.55 * envelope);
          ctx.fillRect(x, baseY - h, Math.max(1.5, step * 0.45), h);
        }
      }

      if (!reducedMotion) {
        animId = requestAnimationFrame(draw);
      }
    };

    animId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(animId);
      ro.disconnect();
    };
  }, [enabled]);

  if (!enabled) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-[32] overflow-hidden select-none"
    >
      {/* 60fps Dynamic Telemetry Canvas */}
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />

      {/* Parallax Helmet Corner Brackets & Subtle Curved Visor Arcs */}
      <div
        ref={parallaxRef}
        className="absolute inset-0 will-change-transform"
      >
        {/* Top-Left & Top-Right Visor L-Brackets */}
        <svg
          className="absolute top-3 left-3 h-7 w-7 opacity-40"
          viewBox="0 0 28 28"
          fill="none"
        >
          <path d="M1 12V2a1 1 0 0 1 1-1h10" stroke={accent} strokeWidth="1.4" />
          <path d="M5 1h4" stroke={accent} strokeOpacity="0.45" strokeWidth="1" />
        </svg>
        <svg
          className="absolute top-3 right-3 h-7 w-7 opacity-40"
          viewBox="0 0 28 28"
          fill="none"
        >
          <path d="M27 12V2a1 1 0 0 0-1-1H16" stroke={accent} strokeWidth="1.4" />
          <path d="M19 1h4" stroke={accent} strokeOpacity="0.45" strokeWidth="1" />
        </svg>

        {/* Bottom-Left & Bottom-Right Visor L-Brackets */}
        <svg
          className="absolute bottom-3 left-3 h-7 w-7 opacity-35"
          viewBox="0 0 28 28"
          fill="none"
        >
          <path d="M1 16v10a1 1 0 0 0 1 1h10" stroke={accent} strokeWidth="1.4" />
        </svg>
        <svg
          className="absolute bottom-3 right-3 h-7 w-7 opacity-35"
          viewBox="0 0 28 28"
          fill="none"
        >
          <path d="M27 16v10a1 1 0 0 1-1 1H16" stroke={accent} strokeWidth="1.4" />
        </svg>

        {/* Subtle Peripheral Helmet Visor Arcs (Left & Right Curves) */}
        <svg
          className="hidden xl:block absolute left-0 top-1/2 -translate-y-1/2 h-[64%] w-12 opacity-20"
          viewBox="0 0 48 400"
          preserveAspectRatio="none"
          fill="none"
        >
          <path
            d="M28 16 Q6 200 28 384"
            stroke={accent}
            strokeWidth="1"
            strokeDasharray="6 10"
          />
        </svg>
        <svg
          className="hidden xl:block absolute right-0 top-1/2 -translate-y-1/2 h-[64%] w-12 opacity-20"
          viewBox="0 0 48 400"
          preserveAspectRatio="none"
          fill="none"
        >
          <path
            d="M20 16 Q42 200 20 384"
            stroke={accent}
            strokeWidth="1"
            strokeDasharray="6 10"
          />
        </svg>
      </div>

      {/* Live Tool-Execution / Processing Telemetry Banner (only when actively running a tool) */}
      <AnimatePresence>
        {activityStatus && (
          <motion.div
            key={activityStatus}
            initial={{ opacity: 0, y: -8, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.97 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="absolute top-5 left-1/2 -translate-x-1/2 hidden sm:flex items-center gap-2.5 rounded-lg border border-white/[0.1] bg-[#050C18]/85 px-3.5 py-1.5 backdrop-blur-md"
            style={{ boxShadow: `0 0 24px ${glow}` }}
          >
            <span
              className="h-1.5 w-1.5 rounded-full animate-pulse"
              style={{ backgroundColor: accent }}
            />
            <span className="font-mono text-[11px] tracking-wide text-[#E7F1FC] whitespace-nowrap">
              {activityStatus}
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Quiet Bottom-Left Sector Tag on non-Home/non-Maps workspaces */}
      {activeView !== 'home' && activeView !== 'maps' && (
        <div className="hidden md:flex absolute bottom-3.5 left-6 items-center gap-2 font-mono text-[10px] tracking-[0.16em] text-[#7D95B0]/70">
          <span style={{ color: accent }}>{theme.label}</span>
          <span aria-hidden="true">/</span>
          <span>{VIEW_LABELS[activeView]}</span>
        </div>
      )}

      {/* Cinematic Optical Scanline Sweep on Tab or Persona Switch */}
      <AnimatePresence>
        {sweepKey > 0 && (
          <motion.div
            key={sweepKey}
            initial={{ y: '-6%', opacity: 0.65 }}
            animate={{ y: '108%', opacity: 0 }}
            transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
            className="absolute inset-x-0 top-0 h-16"
            style={{
              background: `linear-gradient(180deg, transparent 0%, ${accent}18 55%, ${accent}66 96%, transparent 100%)`,
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
