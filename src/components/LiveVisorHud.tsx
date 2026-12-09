import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { getHudTheme, type HudPersona } from '../engine/hudTheme';
import type { ActiveWorkspaceView, LiveConnectionState } from '../types/jarvis';

export type VisorIntensity = 'off' | 'standard' | 'overdrive';

interface LiveVisorHudProps {
  enabled: boolean;
  intensity?: VisorIntensity;
  persona: HudPersona;
  activeView: ActiveWorkspaceView;
  liveState: LiveConnectionState;
  isSpeaking: boolean;
  isThinking: boolean;
  activityStatus: string | null;
  getOutputLevel: () => number;
  getInputLevel: () => number;
}

interface ClickRipple {
  x: number;
  y: number;
  born: number;
  duration: number;
}

interface HoloDust {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  size: number;
  phase: number;
}

const VIEW_LABELS: Record<ActiveWorkspaceView, string> = {
  home: 'Workspace',
  galaxy: 'Knowledge Galaxy',
  workshop: '3D Workshop',
  code: 'Code Studio',
  maps: 'Maps',
  hardware: 'Hardware',
  vault: 'Vault',
  agent: 'Tasks',
  settings: 'Settings',
};

const COMPASS_LABELS: Record<number, string> = {
  0: 'N',
  45: 'NE',
  90: 'E',
  135: 'SE',
  180: 'S',
  225: 'SW',
  270: 'W',
  315: 'NW',
};

/**
 * 60fps Mark VII / Mark LXXXV Holographic Helmet Visor HUD Engine.
 * - Real-time mouse-parallax curved helmet optics, illuminated corner frames & animated edge pulses
 * - Smooth spring-lag optical target-lock reticle on hover + expanding Stark click shockwaves
 * - Live scrolling 360° azimuth compass + vertical pitch-ladder elevation gauges
 * - Dual-layer additive audio-reactive plasma horizon equalizer
 * - Holographic peripheral depth-field particles (auto-quieted on Maps/Code for full clarity)
 * - Radial energy shockwave + laser scanline sweep on view/persona/protocol switch
 */
export function LiveVisorHud({
  enabled,
  intensity = 'standard',
  persona,
  activeView,
  liveState,
  isSpeaking,
  isThinking,
  activityStatus,
  getOutputLevel,
  getInputLevel,
}: LiveVisorHudProps) {
  const isVisible = enabled && intensity !== 'off';
  const isOverdrive = intensity === 'overdrive';

  const theme = getHudTheme(persona);
  const accent = theme.accent;
  const glow = theme.glow;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cursorCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const parallaxRef = useRef<HTMLDivElement | null>(null);
  const pointerNormRef = useRef({ x: 0, y: 0 });
  const pointerSmoothRef = useRef({ x: 0, y: 0 });
  const cursorPxRef = useRef({ x: -999, y: -999, smoothX: -999, smoothY: -999, active: false, hoveringInteractive: false });
  const ripplesRef = useRef<ClickRipple[]>([]);

  const stateRef = useRef({
    accent,
    isSpeaking,
    isThinking,
    isLive: liveState === 'connected',
    isOverdrive,
    activeView,
    getOutputLevel,
    getInputLevel,
  });

  stateRef.current = {
    accent,
    isSpeaking,
    isThinking,
    isLive: liveState === 'connected',
    isOverdrive,
    activeView,
    getOutputLevel,
    getInputLevel,
  };

  // Trigger radial energy shockwave + scanline sweep on tab, persona, or intensity change
  const [sweepKey, setSweepKey] = useState(0);
  const prevSignatureRef = useRef(`${activeView}:${persona}:${intensity}`);
  useEffect(() => {
    const next = `${activeView}:${persona}:${intensity}`;
    if (next !== prevSignatureRef.current) {
      prevSignatureRef.current = next;
      setSweepKey((k) => k + 1);
    }
  }, [activeView, persona, intensity]);

  // Global mouse move + target-lock hover + click shockwave capture (zero React re-renders)
  useEffect(() => {
    if (!isVisible) return;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) return;

    const onMove = (e: MouseEvent) => {
      const vw = Math.max(1, window.innerWidth);
      const vh = Math.max(1, window.innerHeight);
      const nx = (e.clientX / vw - 0.5) * 2;
      const ny = (e.clientY / vh - 0.5) * 2;
      pointerNormRef.current.x = nx;
      pointerNormRef.current.y = ny;

      const cx = e.clientX;
      const cy = e.clientY;
      const inside = cx >= 0 && cx <= vw && cy >= 0 && cy <= vh;
      cursorPxRef.current.active = inside;
      if (inside) {
        cursorPxRef.current.x = cx;
        cursorPxRef.current.y = cy;
        if (cursorPxRef.current.smoothX < -500) {
          cursorPxRef.current.smoothX = cx;
          cursorPxRef.current.smoothY = cy;
        }
        const target = e.target as HTMLElement | null;
        cursorPxRef.current.hoveringInteractive = Boolean(
          target?.closest('button, a, [role="button"], input, textarea, select')
        );
      }
    };

    const onLeave = () => {
      cursorPxRef.current.active = false;
      cursorPxRef.current.hoveringInteractive = false;
    };

    const onDown = (e: MouseEvent) => {
      ripplesRef.current.push({
        x: e.clientX,
        y: e.clientY,
        born: performance.now(),
        duration: 540,
      });
      if (ripplesRef.current.length > 6) {
        ripplesRef.current.shift();
      }
    };

    window.addEventListener('mousemove', onMove, { passive: true });
    window.addEventListener('mousedown', onDown, { passive: true });
    document.addEventListener('mouseleave', onLeave);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mousedown', onDown);
      document.removeEventListener('mouseleave', onLeave);
    };
  }, [isVisible]);

  // 60fps Mark VII Canvas Telemetry, Reticle, Azimuth Compass, Visor Arcs & Audio Spectrum
  useEffect(() => {
    if (!isVisible) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const cursorCanvas = cursorCanvasRef.current;
    const cursorCtx = cursorCanvas?.getContext('2d', { alpha: true }) ?? null;

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let animId = 0;
    let width = 0;
    let height = 0;
    let vpWidth = window.innerWidth;
    let vpHeight = window.innerHeight;
    let dpr = 1;

    const particles: HoloDust[] = Array.from({ length: 34 }, () => ({
      x: Math.random(),
      y: Math.random(),
      z: 0.35 + Math.random() * 0.85,
      vx: (Math.random() - 0.5) * 0.012,
      vy: -0.005 - Math.random() * 0.012,
      size: 0.9 + Math.random() * 1.4,
      phase: Math.random() * Math.PI * 2,
    }));

    const resize = () => {
      const parent = canvas.parentElement;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (parent) {
        width = parent.clientWidth;
        height = parent.clientHeight;
        canvas.width = Math.max(1, Math.floor(width * dpr));
        canvas.height = Math.max(1, Math.floor(height * dpr));
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
      }
      if (cursorCanvas) {
        vpWidth = window.innerWidth;
        vpHeight = window.innerHeight;
        cursorCanvas.width = Math.max(1, Math.floor(vpWidth * dpr));
        cursorCanvas.height = Math.max(1, Math.floor(vpHeight * dpr));
        cursorCanvas.style.width = `${vpWidth}px`;
        cursorCanvas.style.height = `${vpHeight}px`;
      }
    };
    resize();

    const ro = new ResizeObserver(resize);
    if (canvas.parentElement) ro.observe(canvas.parentElement);
    window.addEventListener('resize', resize, { passive: true });

    const history = new Float32Array(84);
    let smoothLevel = 0;
    let lockExpand = 0;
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
      const st = stateRef.current;
      const boost = st.isOverdrive ? 1.45 : 1.0;
      const isQuietView = st.activeView === 'maps' || st.activeView === 'code';

      // Smooth helmet parallax transform
      if (!reducedMotion && parallaxRef.current) {
        const k = 1 - Math.exp(-dt * 7.5);
        pointerSmoothRef.current.x += (pointerNormRef.current.x - pointerSmoothRef.current.x) * k;
        pointerSmoothRef.current.y += (pointerNormRef.current.y - pointerSmoothRef.current.y) * k;
        const tx = (-pointerSmoothRef.current.x * (st.isOverdrive ? 18 : 13)).toFixed(2);
        const ty = (-pointerSmoothRef.current.y * (st.isOverdrive ? 13 : 9)).toFixed(2);
        parallaxRef.current.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
      }

      // Smooth cursor spring tracking
      const cur = cursorPxRef.current;
      if (cur.active) {
        const ck = 1 - Math.exp(-dt * 18);
        cur.smoothX += (cur.x - cur.smoothX) * ck;
        cur.smoothY += (cur.y - cur.smoothY) * ck;
      }
      const targetLockVal = cur.hoveringInteractive ? 1 : 0;
      lockExpand += (targetLockVal - lockExpand) * (1 - Math.exp(-dt * 14));

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const [r, g, b] = hexToRgb(st.accent);
      const rgba = (a: number) => `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, a)).toFixed(3)})`;
      const whiteRgba = (a: number) => `rgba(235, 248, 255, ${Math.max(0, Math.min(1, a)).toFixed(3)})`;

      // Real audio reactivity + synthetic cadence fallback while speaking/thinking
      const liveAudio = Math.max(st.getOutputLevel(), st.getInputLevel());
      const syntheticActive = st.isSpeaking
        ? 0.46 + 0.34 * Math.abs(Math.sin(t * 7.6) * Math.cos(t * 3.4))
        : st.isThinking
          ? 0.32 + 0.2 * Math.sin(t * 5.6)
          : st.isLive
            ? 0.14 + 0.08 * Math.sin(t * 2.8)
            : 0.06 + 0.03 * Math.sin(t * 1.6);
      const targetLevel = Math.max(liveAudio, syntheticActive);
      smoothLevel += (targetLevel - smoothLevel) * (1 - Math.exp(-dt * 13));

      for (let i = 0; i < history.length - 1; i++) {
        history[i] = history[i + 1];
      }
      history[history.length - 1] = smoothLevel;

      const centerX = width * 0.5;
      const centerY = height * 0.5;

      // 1. Peripheral Holographic Depth-Field Particles (Home & Galaxy & Workshop)
      if (!reducedMotion && !isQuietView && width >= 640) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const pxShift = -pointerSmoothRef.current.x * 26;
        const pyShift = -pointerSmoothRef.current.y * 18;

        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          p.x += p.vx * dt * (st.isThinking ? 2.4 : 1);
          p.y += p.vy * dt * (st.isThinking ? 2.2 : 1);
          if (p.y < -0.05) {
            p.y = 1.05;
            p.x = Math.random();
          }
          if (p.x < -0.05) p.x = 1.05;
          if (p.x > 1.05) p.x = -0.05;

          const sx = p.x * width + pxShift * p.z;
          const sy = p.y * height + pyShift * p.z;

          // Keep the center clear so chat & orb remain pristine
          const dx = (sx - centerX) / (width * 0.48);
          const dy = (sy - centerY) / (height * 0.48);
          const radial = Math.hypot(dx, dy);
          if (radial < 0.46) continue;

          const twinkle = 0.55 + 0.45 * Math.sin(t * 2.2 + p.phase);
          const alpha = Math.min(0.65, (radial - 0.42) * 0.48 * twinkle * boost * p.z);
          ctx.fillStyle = rgba(alpha);
          ctx.beginPath();
          ctx.arc(sx, sy, p.size * (st.isOverdrive ? 1.2 : 1), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // 2. Top Precision 360° Azimuth Compass Tape (Overdrive tactical mode only for a clean modern Standard view)
      const topY = 16;
      const rulerSpan = Math.min(540, width * 0.48);
      if (st.isOverdrive && rulerSpan > 200) {
        const leftX = centerX - rulerSpan * 0.5;
        const rightX = centerX + rulerSpan * 0.5;
        const headingDeg = ((180 + pointerSmoothRef.current.x * 65 + (st.isOverdrive ? t * 4 : 0)) % 360 + 360) % 360;
        const pxPerDeg = rulerSpan / 96; // 96° visible field of view

        // Base hairline with fade
        const lineGrad = ctx.createLinearGradient(leftX, topY, rightX, topY);
        lineGrad.addColorStop(0, rgba(0));
        lineGrad.addColorStop(0.15, rgba(0.28 * boost));
        lineGrad.addColorStop(0.5, rgba(0.42 * boost));
        lineGrad.addColorStop(0.85, rgba(0.28 * boost));
        lineGrad.addColorStop(1, rgba(0));
        ctx.strokeStyle = lineGrad;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(leftX, topY);
        ctx.lineTo(rightX, topY);
        ctx.stroke();

        // Degree ticks + cardinal headings
        ctx.font = '600 8.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        const startDeg = Math.floor((headingDeg - 48) / 3) * 3;
        const endDeg = Math.ceil((headingDeg + 48) / 3) * 3;
        for (let deg = startDeg; deg <= endDeg; deg += 3) {
          const offsetPx = (deg - headingDeg) * pxPerDeg;
          const x = centerX + offsetPx;
          if (x < leftX + 6 || x > rightX - 6) continue;
          const normDeg = ((deg % 360) + 360) % 360;
          const edgeFade = 1 - Math.pow(Math.abs(offsetPx) / (rulerSpan * 0.5), 1.8);
          const isCardinal = normDeg % 45 === 0;
          const isMajor = normDeg % 15 === 0;
          const tickH = isCardinal ? 9 : isMajor ? 6.5 : 3.5;

          ctx.strokeStyle = rgba((isCardinal ? 0.85 : isMajor ? 0.5 : 0.24) * edgeFade * boost);
          ctx.lineWidth = isCardinal ? 1.4 : 1;
          ctx.beginPath();
          ctx.moveTo(x, topY);
          ctx.lineTo(x, topY + tickH);
          ctx.stroke();

          if (isCardinal && COMPASS_LABELS[normDeg]) {
            ctx.fillStyle = rgba(0.75 * edgeFade * boost);
            ctx.fillText(COMPASS_LABELS[normDeg], x, topY + 11);
          } else if (isMajor && st.isOverdrive) {
            ctx.fillStyle = rgba(0.45 * edgeFade);
            ctx.fillText(String(normDeg).padStart(3, '0'), x, topY + 10);
          }
        }

        // Center heading diamond indicator
        ctx.fillStyle = rgba(0.9);
        ctx.beginPath();
        ctx.moveTo(centerX, topY - 4);
        ctx.lineTo(centerX - 3.5, topY - 9);
        ctx.lineTo(centerX + 3.5, topY - 9);
        ctx.closePath();
        ctx.fill();

        // Sweeping neural scanner beam along compass tape
        if (!reducedMotion) {
          const speed = st.isThinking ? 1.85 : st.isSpeaking ? 1.3 : st.isOverdrive ? 0.9 : 0.42;
          const phase = (t * speed) % 1;
          const beamX = leftX + phase * rulerSpan;
          const grad = ctx.createLinearGradient(beamX - 85, topY, beamX + 85, topY);
          grad.addColorStop(0, rgba(0));
          grad.addColorStop(0.5, whiteRgba(st.isThinking || st.isSpeaking ? 0.95 : 0.5 * boost));
          grad.addColorStop(1, rgba(0));
          ctx.strokeStyle = grad;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(Math.max(leftX, beamX - 85), topY);
          ctx.lineTo(Math.min(rightX, beamX + 85), topY);
          ctx.stroke();
        }
      }

      // 3. Curved Helmet Visor Side Arcs + Pitch Ladders (Overdrive mode only — keeps Standard mode 2026 spatial & clean)
      if (st.isOverdrive && width >= 900 && height >= 460) {
        const arcH = Math.min(460, height * 0.68);
        const arcTop = centerY - arcH * 0.5;
        const arcBottom = centerY + arcH * 0.5;
        const pitchShift = reducedMotion ? 0 : pointerSmoothRef.current.y * 22;
        const visorAlpha = (isQuietView ? 0.22 : 0.42) * boost;

        for (const side of [-1, 1] as const) {
          const baseX = side === -1 ? 26 : width - 26;
          const curveBulge = side === -1 ? 8 : width - 8;
          const inward = side === -1 ? 1 : -1;

          const arcGrad = ctx.createLinearGradient(0, arcTop, 0, arcBottom);
          arcGrad.addColorStop(0, rgba(0));
          arcGrad.addColorStop(0.2, rgba(visorAlpha * 0.65));
          arcGrad.addColorStop(0.5, rgba(visorAlpha));
          arcGrad.addColorStop(0.8, rgba(visorAlpha * 0.65));
          arcGrad.addColorStop(1, rgba(0));

          ctx.strokeStyle = arcGrad;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(baseX, arcTop);
          ctx.quadraticCurveTo(curveBulge, centerY, baseX, arcBottom);
          ctx.stroke();

          ctx.save();
          ctx.setLineDash([4, 10]);
          ctx.strokeStyle = rgba(visorAlpha * 0.45);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(baseX + inward * 8, arcTop + 36);
          ctx.quadraticCurveTo(curveBulge + inward * 8, centerY, baseX + inward * 8, arcBottom - 36);
          ctx.stroke();
          ctx.restore();

          if (!reducedMotion) {
            const pPhase = (t * (st.isThinking ? 0.72 : 0.34) + (side === 1 ? 0.5 : 0)) % 1;
            const u = pPhase;
            const px = (1 - u) * (1 - u) * baseX + 2 * (1 - u) * u * curveBulge + u * u * baseX;
            const py = (1 - u) * (1 - u) * arcTop + 2 * (1 - u) * u * centerY + u * u * arcBottom;
            const pAlpha = Math.sin(u * Math.PI) * 0.85;
            const pGlow = ctx.createRadialGradient(px, py, 0, px, py, 16);
            pGlow.addColorStop(0, whiteRgba(pAlpha));
            pGlow.addColorStop(0.4, rgba(pAlpha * 0.7));
            pGlow.addColorStop(1, rgba(0));
            ctx.fillStyle = pGlow;
            ctx.beginPath();
            ctx.arc(px, py, 16, 0, Math.PI * 2);
            ctx.fill();
          }

          const ladderSteps = 14;
          const ladderH = Math.min(280, height * 0.38);
          const ladderTop = centerY - ladderH * 0.5;
          for (let i = 0; i <= ladderSteps; i++) {
            const frac = i / ladderSteps;
            const y = ladderTop + frac * ladderH + pitchShift;
            if (y < ladderTop - 12 || y > ladderTop + ladderH + 12) continue;
            const centerProx = 1 - Math.abs(frac - 0.5) * 2;
            const isCenter = i === ladderSteps / 2;
            const isMajor = i % 2 === 0;
            const len = isCenter ? 14 : isMajor ? 9 : 4.5;
            const tickX = baseX - inward * 6;
            ctx.strokeStyle = rgba((isCenter ? 0.72 : isMajor ? 0.42 : 0.2) * (0.3 + centerProx * 0.7) * boost);
            ctx.lineWidth = isCenter ? 1.4 : 1;
            ctx.beginPath();
            ctx.moveTo(tickX, y);
            ctx.lineTo(tickX + inward * len, y);
            ctx.stroke();
          }
        }
      }

      // 4. Modern 2026 Spatial Optical Horizon Wavefield (Bottom Edge — smooth Gaussian silk ribbons, zero retro equalizer bars)
      if (!reducedMotion && !isQuietView && (st.isSpeaking || st.isThinking || st.isOverdrive || smoothLevel > 0.08)) {
        const span = Math.min(440, width * 0.4);
        const startX = centerX - span * 0.5;
        const baseY = height - 6;
        const samples = 72;
        const energy = Math.min(
          1,
          (st.isSpeaking ? 0.45 : st.isThinking ? 0.28 : 0.08) + smoothLevel * 0.85
        );

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';

        const strands = [
          { freq: 0.028, speed: 3.1, amp: 11 * energy, width: 1.5, alpha: 0.52 * boost, white: false },
          { freq: 0.044, speed: -2.2, amp: 6.5 * energy, width: 1.0, alpha: 0.36 * boost, white: true },
        ];

        for (const s of strands) {
          const grad = ctx.createLinearGradient(startX, baseY, startX + span, baseY);
          grad.addColorStop(0, 'rgba(255,255,255,0)');
          grad.addColorStop(0.22, s.white ? whiteRgba(s.alpha * 0.55) : rgba(s.alpha * 0.65));
          grad.addColorStop(0.5, s.white ? whiteRgba(s.alpha) : rgba(s.alpha));
          grad.addColorStop(0.78, s.white ? whiteRgba(s.alpha * 0.55) : rgba(s.alpha * 0.65));
          grad.addColorStop(1, 'rgba(255,255,255,0)');

          ctx.strokeStyle = grad;
          ctx.lineWidth = s.width;
          ctx.beginPath();
          for (let i = 0; i <= samples; i++) {
            const frac = i / samples;
            const x = startX + frac * span;
            const centered = (frac - 0.5) * 2;
            const env = Math.exp(-(centered * centered) * 3.8);
            const histIdx = Math.min(history.length - 1, Math.floor((1 - Math.abs(centered)) * (history.length - 1)));
            const ripple =
              Math.sin((x - centerX) * s.freq + t * s.speed) * 0.65 +
              Math.cos((x - centerX) * s.freq * 1.7 - t * s.speed * 0.7) * 0.35;
            const lift = (0.35 + history[histIdx] * 0.9) * s.amp * env;
            const y = baseY - Math.max(0, Math.abs(ripple) * lift);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
        ctx.restore();
      }

      // 5 & 6. Top-Most Viewport Cursor Optical Halo / Overdrive Targeting Reticle + Soft Click Ripples
      if (cursorCtx) {
        cursorCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        cursorCtx.clearRect(0, 0, vpWidth, vpHeight);

        if (!reducedMotion && cur.active) {
          const rx = cur.smoothX;
          const ry = cur.smoothY;
          const quietScale = isQuietView && lockExpand < 0.1 ? 0.55 : 1;

          cursorCtx.save();
          cursorCtx.translate(rx, ry);

          if (st.isOverdrive) {
            const baseR = 19 + lockExpand * 8;
            const rot = t * (lockExpand > 0.3 ? 1.9 : 0.55);
            const reticleAlpha = (0.28 + lockExpand * 0.5) * quietScale;
            cursorCtx.rotate(rot);
            cursorCtx.strokeStyle = rgba(reticleAlpha);
            cursorCtx.lineWidth = 1.15 + lockExpand * 0.45;
            for (let q = 0; q < 4; q++) {
              const a0 = q * (Math.PI / 2) + 0.28;
              const a1 = a0 + 0.65;
              cursorCtx.beginPath();
              cursorCtx.arc(0, 0, baseR, a0, a1);
              cursorCtx.stroke();
            }
            if (lockExpand > 0.08) {
              cursorCtx.rotate(-rot * 2);
              cursorCtx.strokeStyle = whiteRgba(lockExpand * 0.65);
              cursorCtx.lineWidth = 1;
              const tickInner = baseR + 2;
              const tickOuter = baseR + 6;
              for (let q = 0; q < 4; q++) {
                const a = q * (Math.PI / 2);
                cursorCtx.beginPath();
                cursorCtx.moveTo(Math.cos(a) * tickInner, Math.sin(a) * tickInner);
                cursorCtx.lineTo(Math.cos(a) * tickOuter, Math.sin(a) * tickOuter);
                cursorCtx.stroke();
              }
            }
          } else if (lockExpand > 0.05) {
            // Subtle modern spatial glass aura only on interactive hover in Standard mode
            const haloR = 12 + lockExpand * 7;
            cursorCtx.strokeStyle = whiteRgba(lockExpand * 0.22 * quietScale);
            cursorCtx.lineWidth = 1;
            cursorCtx.beginPath();
            cursorCtx.arc(0, 0, haloR, 0, Math.PI * 2);
            cursorCtx.stroke();
          }
          cursorCtx.restore();
        }

        // Expanding Soft Click Ripple (plus Overdrive lock ticks when Overdrive is active)
        if (!reducedMotion && ripplesRef.current.length > 0) {
          cursorCtx.save();
          cursorCtx.globalCompositeOperation = 'lighter';
          const remaining: ClickRipple[] = [];
          for (const rp of ripplesRef.current) {
            const progress = (now - rp.born) / rp.duration;
            if (progress >= 1) continue;
            remaining.push(rp);
            const ease = 1 - Math.pow(1 - progress, 3);
            const radius = 6 + ease * (st.isOverdrive ? 40 : 28);
            const alpha = (1 - progress) * (st.isOverdrive ? 0.68 : 0.34);

            cursorCtx.strokeStyle = st.isOverdrive ? rgba(alpha) : whiteRgba(alpha);
            cursorCtx.lineWidth = 1.15 * (1 - progress * 0.5);
            cursorCtx.beginPath();
            cursorCtx.arc(rp.x, rp.y, radius, 0, Math.PI * 2);
            cursorCtx.stroke();

            if (st.isOverdrive) {
              if (progress < 0.7) {
                const innerR = 4 + ease * 24;
                cursorCtx.strokeStyle = whiteRgba((0.7 - progress) * 0.75);
                cursorCtx.lineWidth = 1;
                cursorCtx.beginPath();
                cursorCtx.arc(rp.x, rp.y, innerR, 0, Math.PI * 2);
                cursorCtx.stroke();
              }
              const tIn = radius - 4;
              const tOut = radius + 5;
              cursorCtx.strokeStyle = rgba(alpha * 0.85);
              cursorCtx.lineWidth = 1.1;
              for (let q = 0; q < 4; q++) {
                const a = Math.PI / 4 + q * (Math.PI / 2);
                cursorCtx.beginPath();
                cursorCtx.moveTo(rp.x + Math.cos(a) * tIn, rp.y + Math.sin(a) * tIn);
                cursorCtx.lineTo(rp.x + Math.cos(a) * tOut, rp.y + Math.sin(a) * tOut);
                cursorCtx.stroke();
              }
            }
          }
          ripplesRef.current = remaining;
          cursorCtx.restore();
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
      window.removeEventListener('resize', resize);
    };
  }, [isVisible]);

  if (!isVisible) return null;

  return (
    <>
      {typeof document !== 'undefined' &&
        createPortal(
          <canvas
            ref={cursorCanvasRef}
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 z-[9999] select-none"
          />,
          document.body
        )}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[32] overflow-hidden select-none"
      >
      {/* Subtle Helmet Vignette Rim Glow in Overdrive */}
      {isOverdrive && (
        <div
          className="absolute inset-0 transition-opacity duration-500"
          style={{
            boxShadow: `inset 0 0 90px -24px ${glow}`,
          }}
        />
      )}

      {/* 60fps Dynamic Mark VII Telemetry, Reticle & Spectrum Canvas */}
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />

      {/* Minimalist Spatial Optical Corner Hairlines (Subtle 2026 Viewfinder Precision) */}
      <div
        ref={parallaxRef}
        className="absolute inset-0 will-change-transform"
      >
        <svg
          className={`absolute top-3 left-3 h-5 w-5 transition-opacity duration-300 ${
            isOverdrive ? 'opacity-45' : 'opacity-20'
          }`}
          viewBox="0 0 24 24"
          fill="none"
        >
          <path d="M1 11V2a1 1 0 0 1 1-1h9" stroke="#FFFFFF" strokeWidth="1" />
        </svg>
        <svg
          className={`absolute top-3 right-3 h-5 w-5 transition-opacity duration-300 ${
            isOverdrive ? 'opacity-45' : 'opacity-20'
          }`}
          viewBox="0 0 24 24"
          fill="none"
        >
          <path d="M23 11V2a1 1 0 0 0-1-1h-9" stroke="#FFFFFF" strokeWidth="1" />
        </svg>
        <svg
          className={`absolute bottom-3 left-3 h-5 w-5 transition-opacity duration-300 ${
            isOverdrive ? 'opacity-45' : 'opacity-20'
          }`}
          viewBox="0 0 24 24"
          fill="none"
        >
          <path d="M1 13v9a1 1 0 0 0 1 1h9" stroke="#FFFFFF" strokeWidth="1" />
        </svg>
        <svg
          className={`absolute bottom-3 right-3 h-5 w-5 transition-opacity duration-300 ${
            isOverdrive ? 'opacity-45' : 'opacity-20'
          }`}
          viewBox="0 0 24 24"
          fill="none"
        >
          <path d="M23 13v9a1 1 0 0 1-1 1h-9" stroke="#FFFFFF" strokeWidth="1" />
        </svg>
      </div>

      {/* Live Tool-Execution / Processing Telemetry Banner (only when actively executing) */}
      <AnimatePresence>
        {activityStatus && (
          <motion.div
            key={activityStatus}
            initial={{ opacity: 0, y: -10, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.96 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="absolute top-9 left-1/2 -translate-x-1/2 hidden sm:flex items-center gap-2.5 rounded-lg border border-white/[0.12] bg-[#050C18]/90 px-4 py-1.5 backdrop-blur-md"
            style={{
              borderColor: `${accent}55`,
              boxShadow: `0 0 28px ${glow}`,
            }}
          >
            <span
              className="h-2 w-2 rounded-full animate-ping absolute opacity-60"
              style={{ backgroundColor: accent }}
            />
            <span
              className="relative h-2 w-2 rounded-full"
              style={{ backgroundColor: accent }}
            />
            <span className="font-mono text-[11px] tracking-wide text-[#EDF5FE] whitespace-nowrap">
              {activityStatus}
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Sector Tag on non-Home/non-Maps workspaces */}
      {activeView !== 'home' && activeView !== 'maps' && (
        <div className="hidden md:flex absolute bottom-3.5 left-7 items-center gap-2 font-mono text-[10px] tracking-[0.18em] text-[#8DA6C2]/80">
          <span style={{ color: accent }}>{theme.label}</span>
          <span aria-hidden="true">/</span>
          <span>{VIEW_LABELS[activeView]}</span>
        </div>
      )}

      {/* Dual-Phase Holographic Reboot Shockwave + Optical Scanline on Tab/Persona/Protocol Change */}
      <AnimatePresence>
        {sweepKey > 0 && (
          <motion.div
            key={`sweep-${sweepKey}`}
            initial={{ opacity: 1 }}
            animate={{ opacity: 0 }}
            transition={{ duration: 0.62, ease: 'easeOut' }}
            className="absolute inset-0"
          >
            {/* Full-Width Crisp Laser Scanline */}
            <motion.div
              initial={{ y: '-8%', opacity: 0.9 }}
              animate={{ y: '108%', opacity: 0 }}
              transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
              className="absolute inset-x-0 top-0 h-24"
              style={{
                background: `linear-gradient(180deg, transparent 0%, ${accent}18 45%, ${accent}88 94%, #FFFFFFCC 98%, transparent 100%)`,
              }}
            />
            {/* Expanding Radial Shockwave Ring */}
            <motion.div
              initial={{ scale: 0.2, opacity: 0.72 }}
              animate={{ scale: 1.75, opacity: 0 }}
              transition={{ duration: 0.58, ease: [0.16, 1, 0.3, 1] }}
              className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 h-[420px] w-[420px] rounded-full border-2"
              style={{
                borderColor: accent,
                boxShadow: `0 0 42px ${glow}, inset 0 0 28px ${glow}`,
              }}
            />
          </motion.div>
        )}
      </AnimatePresence>
      </div>
    </>
  );
}
