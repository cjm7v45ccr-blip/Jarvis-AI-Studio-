import { useEffect, useRef } from 'react';
import type { HudPersona } from '../engine/hudTheme';

interface StartupOrbCanvasProps {
  size?: number;
  persona?: HudPersona;
  wordmark?: string;
  accentHex?: string;
  secondaryHex?: string;
  progress?: number;
  isSpeaking?: boolean;
  audioNeedsGesture?: boolean;
  getAudioLevel?: () => number;
}

interface OpticalParticle {
  /** Target wordmark offset normalized to baseRadius */
  tx: number;
  ty: number;
  /** Left-to-right normalized sweep [0..1] */
  nx: number;
  /** Initial optical light-blade origin */
  originX: number;
  originY: number;
  /** Destination 3D point inside/on the modern liquid-glass orb */
  sx: number;
  sy: number;
  sz: number;
  seed: number;
  size: number;
  swirlDir: number;
  hueShift: number;
}

interface BokehMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  depth: number;
  phase: number;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = Number.parseInt(full, 16);
  if (!Number.isFinite(num)) return [56, 217, 245];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function easeOutCubic(t: number): number {
  const c = clamp01(t);
  return 1 - Math.pow(1 - c, 3);
}

function easeOutExpo(t: number): number {
  const c = clamp01(t);
  return c === 1 ? 1 : 1 - Math.pow(2, -10 * c);
}

function easeInOutQuart(t: number): number {
  const c = clamp01(t);
  return c < 0.5 ? 8 * c * c * c * c : 1 - Math.pow(-2 * c + 2, 4) / 2;
}

/**
 * Samples crisp upright wide-tracked 2026 geometric display typography into
 * ~1,200 fine optical light particles for Act II -> Act III spatial morph.
 */
function sampleModernWordmark(text: string): OpticalParticle[] {
  const off = document.createElement('canvas');
  const ow = 920;
  const oh = 200;
  off.width = ow;
  off.height = oh;
  const octx = off.getContext('2d');
  if (!octx) return [];

  const cleanText = (text || 'JARVIS').replace(/\./g, '').trim().toUpperCase();
  const fontSize = cleanText.length >= 6 ? 78 : 84;

  octx.clearRect(0, 0, ow, oh);
  octx.fillStyle = '#ffffff';
  octx.textAlign = 'center';
  octx.textBaseline = 'middle';
  // Clean upright modern geometric display face (zero 2013 italic chrome)
  octx.font = `300 ${fontSize}px "Outfit", "Plus Jakarta Sans", -apple-system, sans-serif`;

  const tracking = 44;
  const chars = cleanText.split('');
  const widths = chars.map((ch) => octx.measureText(ch).width);
  const totalW = widths.reduce((a, b) => a + b, 0) + tracking * Math.max(0, chars.length - 1);
  let cursorX = (ow - totalW) * 0.5;

  for (let i = 0; i < chars.length; i++) {
    octx.fillText(chars[i], cursorX + widths[i] * 0.5, oh * 0.52);
    cursorX += widths[i] + tracking;
  }

  const img = octx.getImageData(0, 0, ow, oh).data;
  const rawPts: Array<{ x: number; y: number }> = [];
  let minX = ow;
  let maxX = 0;
  let minY = oh;
  let maxY = 0;

  const stride = 2;
  for (let y = 0; y < oh; y += stride) {
    for (let x = 0; x < ow; x += stride) {
      if (img[(y * ow + x) * 4 + 3] > 110) {
        rawPts.push({ x, y });
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (rawPts.length === 0) return [];

  const maxParticles = 1220;
  const step = rawPts.length > maxParticles ? rawPts.length / maxParticles : 1;
  const spanX = Math.max(1, maxX - minX);
  const midX = (minX + maxX) * 0.5;
  const midY = (minY + maxY) * 0.5;
  // Wide cinematic proportions (~2.25 * baseRadius across viewport center)
  const normScale = 2.25 / spanX;

  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const out: OpticalParticle[] = [];

  for (let f = 0; f < rawPts.length; f += step) {
    const pt = rawPts[Math.floor(f)];
    const idx = out.length;
    const nx = (pt.x - minX) / spanX;
    const tx = (pt.x - midX) * normScale;
    const ty = (pt.y - midY) * normScale;

    const h1 = Math.sin(idx * 12.9898 + 78.233) * 43758.5453;
    const r1 = h1 - Math.floor(h1);
    const h2 = Math.sin(idx * 93.989 + 17.13) * 24634.6345;
    const r2 = h2 - Math.floor(h2);

    // Fibonacci sphere point inside the modern liquid-glass orb
    const sy = 1 - (r1 * 2);
    const sr = Math.sqrt(Math.max(0, 1 - sy * sy));
    const st = goldenAngle * idx;
    const shell = 0.55 + r2 * 0.42;

    out.push({
      tx,
      ty,
      nx,
      // Emerge horizontally along the Act I anamorphic optical light-blade
      originX: (nx - 0.5) * 3.1 + (r1 - 0.5) * 0.35,
      originY: (r2 - 0.5) * 0.12,
      sx: Math.cos(st) * sr * shell,
      sy: sy * shell,
      sz: Math.sin(st) * sr * shell,
      seed: r1 * Math.PI * 2,
      size: 0.72 + r2 * 1.05,
      swirlDir: idx % 2 === 0 ? 1 : -1,
      hueShift: r2,
    });
  }

  return out;
}

export function StartupOrbCanvas({
  size,
  persona = 'jarvis',
  wordmark = 'JARVIS',
  accentHex = '#38d9f5',
  secondaryHex = '#0ea5e9',
  progress = 60,
  isSpeaking = false,
  audioNeedsGesture = false,
  getAudioLevel,
}: StartupOrbCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dynamicRef = useRef({
    persona,
    wordmark,
    accentRgb: hexToRgb(accentHex),
    secondaryRgb: hexToRgb(secondaryHex),
    progress,
    isSpeaking,
    audioNeedsGesture,
    getAudioLevel,
  });

  dynamicRef.current = {
    persona,
    wordmark,
    accentRgb: hexToRgb(accentHex),
    secondaryRgb: hexToRgb(secondaryHex),
    progress,
    isSpeaking,
    audioNeedsGesture,
    getAudioLevel,
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    let width = size ?? window.innerWidth;
    let height = size ?? window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let cx = width * 0.5;
    let cy = size ? height * 0.5 : height * 0.48;
    let baseRadius = size
      ? size * 0.34
      : Math.max(108, Math.min(Math.min(width, height) * 0.23, 206));

    const resize = () => {
      width = size ?? window.innerWidth;
      height = size ?? window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cx = width * 0.5;
      cy = size ? height * 0.5 : height * (height < 640 ? 0.45 : 0.48);
      baseRadius = size
        ? size * 0.34
        : Math.max(108, Math.min(Math.min(width, height) * 0.23, 206));
    };
    resize();
    if (!size) window.addEventListener('resize', resize);

    const pointer = { targetX: 0, targetY: 0, x: 0, y: 0 };
    const onMove = (e: MouseEvent) => {
      pointer.targetX = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      pointer.targetY = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
    };
    window.addEventListener('mousemove', onMove);

    let activeWordmarkKey = '';
    let particles: OpticalParticle[] = [];
    const ensureParticles = (wm: string) => {
      const clean = (wm || 'JARVIS').replace(/\./g, '').trim().toUpperCase();
      if (clean !== activeWordmarkKey) {
        activeWordmarkKey = clean;
        particles = sampleModernWordmark(clean);
      }
    };
    ensureParticles(dynamicRef.current.wordmark);

    // Subtle cinema depth-of-field optical bokeh motes
    const bokeh: BokehMote[] = Array.from({ length: 42 }, (_, i) => ({
      x: Math.random(),
      y: Math.random(),
      vx: (Math.random() - 0.5) * 0.012,
      vy: -0.006 - Math.random() * 0.012,
      radius: 1.2 + Math.random() * 2.8,
      depth: 0.35 + (i % 5) * 0.16,
      phase: Math.random() * Math.PI * 2,
    }));

    // Subtle silk caustics orbiting inside the liquid-glass sphere
    const caustics = Array.from({ length: 5 }, (_, i) => ({
      speed: (0.42 + i * 0.15) * (i % 2 === 0 ? 1 : -1),
      orbit: 0.22 + (i % 3) * 0.12,
      size: 0.58 + (i % 2) * 0.22,
      phase: i * 1.35,
    }));

    const mountTime = performance.now();
    let lastTime = mountTime;
    let smoothedAudio = 0;
    let spinAngle = 0;
    let rafId = 0;

    const tintRGBA = (base: [number, number, number], hotMix: number, alpha: number) => {
      const r = Math.round(lerp(base[0], 255, hotMix));
      const g = Math.round(lerp(base[1], 255, hotMix));
      const b = Math.round(lerp(base[2], 255, hotMix));
      return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
    };

    const animate = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const elapsed = (now - mountTime) * 0.001;
      const time = now * 0.001;

      const {
        persona: curPersona,
        wordmark: curWordmark,
        accentRgb,
        secondaryRgb,
        isSpeaking: speaking,
        getAudioLevel: readLevel,
      } = dynamicRef.current;

      ensureParticles(curWordmark);

      // Silky real-time audio envelope
      const rawAudio = readLevel ? readLevel() : 0;
      const cadence = speaking
        ? 0.2 +
          0.26 * (0.5 + 0.5 * Math.sin(time * 4.6 + Math.sin(time * 1.8) * 1.4)) +
          0.18 * Math.abs(Math.sin(time * 9.8 + Math.cos(time * 2.9)))
        : 0;
      const targetAudio = clamp01(Math.max(rawAudio * 1.5, cadence));
      smoothedAudio = lerp(
        smoothedAudio,
        targetAudio,
        1 - Math.exp(-dt * (targetAudio > smoothedAudio ? 16 : 6.5))
      );

      // Pointer parallax
      const pk = 1 - Math.exp(-dt * 4.5);
      pointer.x = lerp(pointer.x, pointer.targetX, pk);
      pointer.y = lerp(pointer.y, pointer.targetY, pk);
      const px = pointer.x * 10;
      const py = pointer.y * 8;

      spinAngle += dt * (0.36 + smoothedAudio * 0.85);

      const isUltron = curPersona === 'ultron';
      const isEdith = curPersona === 'edith';

      // ═══════════════════════════════════════════════════════════════════════
      // 4-ACT 2026 IMAX CINEMATIC TIMELINE (~5.8 SECONDS)
      // Act I   (0.00s - 1.50s): Anamorphic Optical Light-Blade Horizon Opening
      // Act II  (1.10s - 3.35s): Precision Geometric Optical Typography Sweep
      // Act III (3.25s - 4.75s): Zero-Gravity Refraction Collapse -> Liquid Glass Orb
      // Act IV  (4.45s+ / Voice): Spatial Harmonic Light-Ribbon Wavefield
      // ═══════════════════════════════════════════════════════════════════════
      const horizonOpen = easeOutExpo(elapsed / 1.35);
      const bladeFade = 1 - easeInOutQuart((elapsed - 1.35) / 1.15);
      const typoSweep = (elapsed - 0.95) / 1.45; // sweeping left-to-right
      const collapseSweep = (elapsed - 3.22) / 1.18;
      const orbReveal = easeInOutQuart((elapsed - 3.35) / 1.15);
      const waveReveal = easeOutCubic((elapsed - 4.35) / 0.85);

      // ── 1. VELVET OBSIDIAN DEPTH BACKDROP + VOLUMETRIC AURORA FIELD ──
      ctx.fillStyle = '#030407';
      ctx.fillRect(0, 0, width, height);

      // Subtle atmospheric spatial aurora (top & center depth, ultra-modern restraint)
      const auroraIntensity = (0.28 + 0.72 * horizonOpen) * (1 + smoothedAudio * 0.35);
      const topAurora = ctx.createRadialGradient(
        cx + px * 0.6,
        cy - baseRadius * 0.85 + py * 0.4,
        0,
        cx,
        cy - baseRadius * 0.4,
        Math.max(width, height) * 0.65
      );
      topAurora.addColorStop(0, tintRGBA(accentRgb, 0.08, 0.11 * auroraIntensity));
      topAurora.addColorStop(0.42, tintRGBA(secondaryRgb, 0, 0.055 * auroraIntensity));
      topAurora.addColorStop(1, 'rgba(3, 4, 7, 0)');
      ctx.fillStyle = topAurora;
      ctx.fillRect(0, 0, width, height);

      // Subtle warm/cool architectural depth vignette around the orb
      if (orbReveal > 0.02) {
        const orbHalo = ctx.createRadialGradient(
          cx + px * 0.5,
          cy + py * 0.5,
          baseRadius * 0.25,
          cx + px * 0.5,
          cy + py * 0.5,
          baseRadius * (2.25 + smoothedAudio * 0.35)
        );
        orbHalo.addColorStop(0, tintRGBA(accentRgb, 0.16, (0.22 + smoothedAudio * 0.14) * orbReveal));
        orbHalo.addColorStop(0.45, tintRGBA(secondaryRgb, 0.04, 0.095 * orbReveal));
        orbHalo.addColorStop(1, 'rgba(3, 4, 7, 0)');
        ctx.fillStyle = orbHalo;
        ctx.fillRect(0, 0, width, height);
      }

      // ── 2. ULTRA-SUBTLE ARCHITECTURAL DEPTH BOKEH ──
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < bokeh.length; i++) {
        const b = bokeh[i];
        b.x = (b.x + b.vx * dt + 1) % 1;
        b.y = (b.y + b.vy * dt + 1) % 1;
        const bx = b.x * width - px * b.depth * 1.4;
        const by = b.y * height - py * b.depth * 1.4;
        const pulse = 0.5 + 0.5 * Math.sin(time * 1.3 + b.phase);
        const alpha = (0.04 + 0.11 * pulse) * b.depth * horizonOpen;
        ctx.fillStyle = tintRGBA(accentRgb, 0.55, alpha);
        ctx.beginPath();
        ctx.arc(bx, by, b.radius * b.depth, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // ── 3. ACT I: ANAMORPHIC OPTICAL LIGHT-BLADE HORIZON FLARE (0.0s - 2.5s) ──
      if (bladeFade > 0.01) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const bladeHalfW = width * 0.46 * horizonOpen;
        const bladeAlpha = bladeFade * easeOutCubic(elapsed / 0.35);

        // Wide soft anamorphic bloom
        const flareGrad = ctx.createRadialGradient(
          cx,
          cy,
          1,
          cx,
          cy,
          Math.max(24, bladeHalfW)
        );
        flareGrad.addColorStop(0, tintRGBA(accentRgb, 0.85, 0.42 * bladeAlpha));
        flareGrad.addColorStop(0.28, tintRGBA(accentRgb, 0.35, 0.16 * bladeAlpha));
        flareGrad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(1, 0.065);
        ctx.fillStyle = flareGrad;
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(24, bladeHalfW), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Razor-thin specular horizontal light line
        const lineGrad = ctx.createLinearGradient(cx - bladeHalfW, cy, cx + bladeHalfW, cy);
        lineGrad.addColorStop(0, 'rgba(255,255,255,0)');
        lineGrad.addColorStop(0.25, tintRGBA(accentRgb, 0.4, 0.45 * bladeAlpha));
        lineGrad.addColorStop(0.5, `rgba(255,255,255,${(0.9 * bladeAlpha).toFixed(3)})`);
        lineGrad.addColorStop(0.75, tintRGBA(accentRgb, 0.4, 0.45 * bladeAlpha));
        lineGrad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.strokeStyle = lineGrad;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(cx - bladeHalfW, cy);
        ctx.lineTo(cx + bladeHalfW, cy);
        ctx.stroke();

        // Center optical flare diamond spark
        const sparkR = 3 + 22 * Math.sin(clamp01(elapsed / 0.85) * Math.PI);
        const sparkGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, sparkR);
        sparkGrad.addColorStop(0, `rgba(255,255,255,${(0.95 * bladeAlpha).toFixed(3)})`);
        sparkGrad.addColorStop(0.35, tintRGBA(accentRgb, 0.5, 0.45 * bladeAlpha));
        sparkGrad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = sparkGrad;
        ctx.beginPath();
        ctx.arc(cx, cy, sparkR, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // ── 4. ACT III & IV: 2026 VOLUMETRIC OBSIDIAN LIQUID-GLASS SPHERE ──
      const orbR = baseRadius * (0.68 + 0.32 * orbReveal) * (1 + Math.sin(time * 1.6) * 0.012 + smoothedAudio * 0.048);
      const ocx = cx + px * 0.8;
      const ocy = cy + py * 0.8;

      if (orbReveal > 0.01) {
        // 4a. Subtle Back-Half of 3D Tilted Spatial Glass Orbits
        const drawOrbitalRing = (
          tiltX: number,
          tiltZ: number,
          radiusMult: number,
          phase: number,
          frontHalf: boolean
        ) => {
          const rx = orbR * radiusMult;
          const ry = rx * tiltX;
          ctx.save();
          ctx.translate(ocx, ocy);
          ctx.rotate(tiltZ);
          ctx.beginPath();
          if (frontHalf) {
            ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI);
          } else {
            ctx.ellipse(0, 0, rx, ry, 0, Math.PI, Math.PI * 2);
          }
          ctx.strokeStyle = frontHalf
            ? tintRGBA(accentRgb, 0.52, (0.34 + smoothedAudio * 0.22) * orbReveal)
            : tintRGBA(accentRgb, 0.15, 0.11 * orbReveal);
          ctx.lineWidth = frontHalf ? 1.15 : 0.75;
          ctx.stroke();

          // Tiny orbiting optical light bead on the front arc
          if (frontHalf) {
            const a = (phase % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
            if (a <= Math.PI) {
              const bx = Math.cos(a) * rx;
              const by = Math.sin(a) * ry;
              ctx.globalCompositeOperation = 'lighter';
              const bg = ctx.createRadialGradient(bx, by, 0, bx, by, 7);
              bg.addColorStop(0, `rgba(255,255,255,${(0.95 * orbReveal).toFixed(3)})`);
              bg.addColorStop(0.45, tintRGBA(accentRgb, 0.5, 0.55 * orbReveal));
              bg.addColorStop(1, 'rgba(0,0,0,0)');
              ctx.fillStyle = bg;
              ctx.beginPath();
              ctx.arc(bx, by, 7, 0, Math.PI * 2);
              ctx.fill();
            }
          }
          ctx.restore();
        };

        drawOrbitalRing(0.32, -0.34 + Math.sin(time * 0.28) * 0.05, 1.38, spinAngle * 1.1, false);
        drawOrbitalRing(0.28, 0.44 - Math.cos(time * 0.24) * 0.05, 1.56, -spinAngle * 0.85 + 1.8, false);
        drawOrbitalRing(0.42, 0.08, 1.22, spinAngle * 1.45 + 3.1, false);

        // 4b. Dark Obsidian Translucent Glass Body
        ctx.save();
        const bodyGrad = ctx.createRadialGradient(
          ocx - orbR * 0.28,
          ocy - orbR * 0.3,
          orbR * 0.06,
          ocx,
          ocy,
          orbR
        );
        bodyGrad.addColorStop(0, tintRGBA(accentRgb, 0.12, 0.22 * orbReveal));
        bodyGrad.addColorStop(0.42, `rgba(8, 13, 22, ${(0.88 * orbReveal).toFixed(3)})`);
        bodyGrad.addColorStop(0.84, `rgba(4, 7, 13, ${(0.95 * orbReveal).toFixed(3)})`);
        bodyGrad.addColorStop(1, tintRGBA(accentRgb, 0.28, 0.34 * orbReveal));
        ctx.fillStyle = bodyGrad;
        ctx.beginPath();
        ctx.arc(ocx, ocy, orbR, 0, Math.PI * 2);
        ctx.fill();

        // 4c. Internal Flowing Silk-Aurora Caustics Clipped Inside Glass Sphere
        ctx.save();
        ctx.beginPath();
        ctx.arc(ocx, ocy, orbR * 0.985, 0, Math.PI * 2);
        ctx.clip();
        ctx.globalCompositeOperation = 'lighter';

        for (let i = 0; i < caustics.length; i++) {
          const c = caustics[i];
          const a = time * c.speed * (1 + smoothedAudio * 0.9) + c.phase;
          const dist = orbR * (c.orbit + 0.09 * Math.sin(time * 0.9 + c.phase));
          const kx = ocx + Math.cos(a) * dist;
          const ky = ocy + Math.sin(a * 0.82) * dist;
          const kr = orbR * (c.size + smoothedAudio * 0.16);
          const col = i % 2 === 0 ? accentRgb : secondaryRgb;
          const cg = ctx.createRadialGradient(kx, ky, 0, kx, ky, kr);
          const ca = (0.14 + smoothedAudio * 0.16) * orbReveal;
          cg.addColorStop(0, tintRGBA(col, 0.45, ca));
          cg.addColorStop(0.5, tintRGBA(col, 0.12, ca * 0.4));
          cg.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = cg;
          ctx.beginPath();
          ctx.arc(kx, ky, kr, 0, Math.PI * 2);
          ctx.fill();
        }

        // Internal luminous fluid energy filaments (silky sine curves inside the glass core)
        for (let s = 0; s < 3; s++) {
          ctx.beginPath();
          const steps = 64;
          for (let j = 0; j <= steps; j++) {
            const u = j / steps;
            const x = ocx + (u - 0.5) * orbR * 2.1;
            const env = Math.sin(u * Math.PI);
            const y =
              ocy +
              Math.sin(u * 5.2 + time * (1.8 + s * 0.55) + s * 1.9) *
                orbR *
                (0.14 + smoothedAudio * 0.22) *
                env +
              Math.cos(u * 3.1 - time * 1.2 + s) * orbR * 0.09 * env;
            if (j === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = tintRGBA(
            s === 1 ? secondaryRgb : accentRgb,
            0.55,
            (0.24 + smoothedAudio * 0.34) * orbReveal
          );
          ctx.lineWidth = s === 0 ? 1.8 : 1.1;
          ctx.stroke();
        }

        // Top-left realistic optical Fresnel glass specular crescent
        const specGrad = ctx.createRadialGradient(
          ocx - orbR * 0.36,
          ocy - orbR * 0.42,
          orbR * 0.04,
          ocx - orbR * 0.25,
          ocy - orbR * 0.3,
          orbR * 0.78
        );
        specGrad.addColorStop(0, `rgba(255, 255, 255, ${(0.24 * orbReveal).toFixed(3)})`);
        specGrad.addColorStop(0.45, tintRGBA(accentRgb, 0.65, 0.08 * orbReveal));
        specGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = specGrad;
        ctx.beginPath();
        ctx.arc(ocx, ocy, orbR, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // 4d. Crisp Razor Fresnel Rim (Top-left white glass edge + subtle bottom bounce)
        const rimGrad = ctx.createLinearGradient(
          ocx - orbR,
          ocy - orbR,
          ocx + orbR,
          ocy + orbR
        );
        rimGrad.addColorStop(0, `rgba(255, 255, 255, ${(0.55 * orbReveal).toFixed(3)})`);
        rimGrad.addColorStop(0.35, tintRGBA(accentRgb, 0.4, (0.42 + smoothedAudio * 0.3) * orbReveal));
        rimGrad.addColorStop(0.7, tintRGBA(secondaryRgb, 0.1, 0.18 * orbReveal));
        rimGrad.addColorStop(1, tintRGBA(accentRgb, 0.5, (0.38 + smoothedAudio * 0.2) * orbReveal));
        ctx.strokeStyle = rimGrad;
        ctx.lineWidth = 1.35;
        ctx.beginPath();
        ctx.arc(ocx, ocy, orbR, 0, Math.PI * 2);
        ctx.stroke();

        // Subtle chromatic glass dispersion rim for E.D.I.T.H. / Ultron signature twist
        if (isEdith || isUltron) {
          ctx.strokeStyle = isEdith
            ? `rgba(110, 245, 215, ${(0.22 * orbReveal).toFixed(3)})`
            : `rgba(255, 70, 50, ${(0.26 * orbReveal).toFixed(3)})`;
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.arc(ocx + 1.5, ocy, orbR * 1.012, 0, Math.PI * 2);
          ctx.stroke();
        }

        ctx.restore();

        // 4e. Front-Half of 3D Tilted Spatial Glass Orbits (True depth occlusion!)
        drawOrbitalRing(0.32, -0.34 + Math.sin(time * 0.28) * 0.05, 1.38, spinAngle * 1.1, true);
        drawOrbitalRing(0.28, 0.44 - Math.cos(time * 0.24) * 0.05, 1.56, -spinAngle * 0.85 + 1.8, true);
        drawOrbitalRing(0.42, 0.08, 1.22, spinAngle * 1.45 + 3.1, true);
      }

      // ── 5. ACT II & III: PRECISION GEOMETRIC OPTICAL TYPOGRAPHY -> ZERO-GRAVITY COLLAPSE ──
      if (elapsed > 0.85 && elapsed < 4.75 && particles.length > 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';

        const cosY = Math.cos(spinAngle * 0.9);
        const sinY = Math.sin(spinAngle * 0.9);

        // Soft glass prism light-sweep across the emerging wordmark
        if (typoSweep > -0.15 && typoSweep < 1.25) {
          const sweepX = cx + (typoSweep - 0.5) * baseRadius * 2.45;
          const sweepAlpha = Math.sin(clamp01(typoSweep) * Math.PI) * 0.42;
          const sg = ctx.createLinearGradient(sweepX - 54, cy, sweepX + 54, cy);
          sg.addColorStop(0, 'rgba(0,0,0,0)');
          sg.addColorStop(0.45, tintRGBA(accentRgb, 0.55, sweepAlpha));
          sg.addColorStop(0.55, `rgba(255,255,255,${(sweepAlpha * 1.1).toFixed(3)})`);
          sg.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = sg;
          ctx.fillRect(sweepX - 54, cy - baseRadius * 0.42, 108, baseRadius * 0.84);
        }

        // Specular polish wave gliding smoothly across held wordmark (2.15s -> 3.1s)
        const polishX = (elapsed - 2.1) / 0.95;

        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          const pIn = easeOutCubic((typoSweep - p.nx * 0.72) / 0.34);
          const pOut = easeInOutQuart((collapseSweep - p.nx * 0.46) / 0.58);

          if (pIn <= 0.004 || pOut >= 0.996) continue;

          const startX = cx + p.originX * baseRadius;
          const startY = cy + p.originY * baseRadius;
          const holdX = cx + p.tx * baseRadius + px * 0.35;
          const holdY = cy + p.ty * baseRadius + py * 0.35;

          let drawX: number;
          let drawY: number;
          let alpha: number;
          let hot = 0.6;
          let streak = 0;

          if (pOut <= 0.001) {
            // Act II: Smooth zero-gravity rise & crisp optical lock into modern wide-tracked wordmark
            const lift = (1 - pIn) * Math.sin(p.seed + elapsed * 2.4) * baseRadius * 0.055;
            drawX = lerp(startX, holdX, pIn);
            drawY = lerp(startY, holdY, pIn) + lift;
            const glint = Math.exp(-Math.pow((p.nx - polishX) * 6.5, 2));
            hot = 0.62 + (1 - pIn) * 0.32 + glint * 0.38;
            alpha = pIn * (0.78 + glint * 0.22);
            streak = Math.sin(pIn * Math.PI) * 7.5;
          } else {
            // Act III: Graceful spiraling refraction collapse straight into the 3D liquid-glass sphere
            const rx3 = p.sx * cosY - p.sz * sinY;
            const rz3 = p.sx * sinY + p.sz * cosY;
            const persp = 3.0 / (3.0 - rz3);
            const destX = ocx + rx3 * orbR * 0.85 * persp;
            const destY = ocy + p.sy * orbR * 0.85 * persp;

            const arc = Math.sin(pOut * Math.PI);
            const theta = p.seed + pOut * Math.PI * 1.85 * p.swirlDir;
            const spiralR = arc * baseRadius * (0.18 + p.hueShift * 0.14);

            drawX = lerp(holdX, destX, pOut) + Math.cos(theta) * spiralR;
            drawY = lerp(holdY, destY, pOut) + Math.sin(theta) * spiralR * 0.68;
            hot = 0.68 + arc * 0.3;
            alpha = (1 - pOut) * 0.9;
            streak = arc * 9.5;
          }

          ctx.fillStyle = tintRGBA(accentRgb, hot, alpha);
          if (streak > 1.6) {
            ctx.fillRect(drawX - streak * 0.5, drawY - p.size * 0.45, streak, p.size * 0.9);
          } else {
            ctx.beginPath();
            ctx.arc(drawX, drawY, p.size, 0, Math.PI * 2);
            ctx.fill();
          }

          // Subtle optical chromatic dispersion fringe at the prism wavefront (2026 glass lens aesthetic)
          if (pOut <= 0.001 && pIn > 0.2 && pIn < 0.85 && i % 5 === 0) {
            ctx.fillStyle = tintRGBA(secondaryRgb, 0.25, alpha * 0.38);
            ctx.fillRect(drawX + 2.5, drawY, p.size * 1.4, p.size * 0.75);
          }
        }

        ctx.restore();
      }

      // ── 6. ACT IV: MODERN SPATIAL HARMONIC LIGHT-RIBBON AUDIO WAVEFIELD (Zero 2013 Mic Clipart!) ──
      if (waveReveal > 0.01) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const ribbonHalfW = Math.min(width * 0.42, baseRadius * 2.55);
        const waveAmp = (6 + smoothedAudio * 44) * waveReveal;

        for (let r = 0; r < 3; r++) {
          ctx.beginPath();
          const pts = 120;
          const freq = 2.6 + r * 1.15;
          const phase = time * (2.4 + r * 0.8) * (r % 2 === 0 ? 1 : -1) + r * 1.4;

          for (let j = 0; j <= pts; j++) {
            const u = j / pts;
            const norm = u * 2 - 1; // [-1, 1]
            // Smooth Gaussian window so wave merges seamlessly into infinity on left & right
            const env = Math.exp(-norm * norm * 4.2);
            const x = ocx + norm * ribbonHalfW;
            const y =
              ocy +
              Math.sin(norm * Math.PI * freq + phase) * waveAmp * env * (1 - r * 0.2) +
              Math.cos(norm * Math.PI * (freq * 1.8) - phase * 0.7) * waveAmp * 0.32 * env;
            if (j === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }

          const lineGrad = ctx.createLinearGradient(ocx - ribbonHalfW, ocy, ocx + ribbonHalfW, ocy);
          const peakAlpha = (r === 0 ? 0.62 : 0.28) * (0.45 + smoothedAudio * 0.9) * waveReveal;
          lineGrad.addColorStop(0, 'rgba(0,0,0,0)');
          lineGrad.addColorStop(0.28, tintRGBA(secondaryRgb, 0.2, peakAlpha * 0.55));
          lineGrad.addColorStop(0.5, tintRGBA(accentRgb, r === 0 ? 0.75 : 0.4, peakAlpha));
          lineGrad.addColorStop(0.72, tintRGBA(secondaryRgb, 0.2, peakAlpha * 0.55));
          lineGrad.addColorStop(1, 'rgba(0,0,0,0)');

          ctx.strokeStyle = lineGrad;
          ctx.lineWidth = r === 0 ? 1.55 + smoothedAudio * 1.2 : 0.9;
          ctx.stroke();
        }
        ctx.restore();
      }

      rafId = requestAnimationFrame(animate);
    };

    rafId = requestAnimationFrame(animate);
    return () => {
      cancelAnimationFrame(rafId);
      if (!size) window.removeEventListener('resize', resize);
      window.removeEventListener('mousemove', onMove);
    };
  }, [size]);

  return (
    <canvas
      ref={canvasRef}
      aria-label="Modern Spatial AI Intro"
      className={size ? 'block' : 'fixed inset-0 h-full w-full pointer-events-none'}
    />
  );
}
