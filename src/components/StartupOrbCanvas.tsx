import { useEffect, useRef } from 'react';

interface StartupOrbCanvasProps {
  accentHex?: string;
  secondaryHex?: string;
  isSpeaking?: boolean;
  getAudioLevel?: () => number;
  onTimelineTick?: (elapsedSec: number) => void;
}

interface ProjectedPoint {
  x: number;
  y: number;
  z: number;
}

interface TouchRipple {
  p: number;
}

const MEMBRANE_LAYERS = [
  { radiusMult: 1.03, thickness: 0.084, seed: 1.1, speedDir: 1.0, alpha: 0.82, harmonics: [3, 5, 7] },
  { radiusMult: 1.11, thickness: 0.092, seed: 2.7, speedDir: -0.85, alpha: 0.64, harmonics: [4, 6, 9] },
  { radiusMult: 1.18, thickness: 0.072, seed: 4.3, speedDir: 0.65, alpha: 0.50, harmonics: [2, 5, 8] },
] as const;

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return [46, 230, 255];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function mixRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number
): [number, number, number] {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function rgba(rgb: [number, number, number], alpha: number): string {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

function normalizeVec3(v: [number, number, number]): [number, number, number] {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

function createGeodesicSphere(subdivisions: number) {
  const phi = (1 + Math.sqrt(5)) / 2;
  const vertices: [number, number, number][] = (
    [
      [-1, phi, 0],
      [1, phi, 0],
      [-1, -phi, 0],
      [1, -phi, 0],
      [0, -1, phi],
      [0, 1, phi],
      [0, -1, -phi],
      [0, 1, -phi],
      [phi, 0, -1],
      [phi, 0, 1],
      [-phi, 0, -1],
      [-phi, 0, 1],
    ] as [number, number, number][]
  ).map(normalizeVec3);

  let faces: [number, number, number][] = [
    [0, 11, 5],
    [0, 5, 1],
    [0, 1, 7],
    [0, 7, 10],
    [0, 10, 11],
    [1, 5, 9],
    [5, 11, 4],
    [11, 10, 2],
    [10, 7, 6],
    [7, 1, 8],
    [3, 9, 4],
    [3, 4, 2],
    [3, 2, 6],
    [3, 6, 8],
    [3, 8, 9],
    [4, 9, 5],
    [2, 4, 11],
    [6, 2, 10],
    [8, 6, 7],
    [9, 8, 1],
  ];

  for (let s = 0; s < subdivisions; s++) {
    const midCache = new Map<string, number>();
    const nextFaces: [number, number, number][] = [];

    const getMid = (i1: number, i2: number): number => {
      const key = i1 < i2 ? `${i1}_${i2}` : `${i2}_${i1}`;
      const cached = midCache.get(key);
      if (cached !== undefined) return cached;
      const v1 = vertices[i1];
      const v2 = vertices[i2];
      const idx = vertices.length;
      vertices.push(
        normalizeVec3([
          (v1[0] + v2[0]) * 0.5,
          (v1[1] + v2[1]) * 0.5,
          (v1[2] + v2[2]) * 0.5,
        ])
      );
      midCache.set(key, idx);
      return idx;
    };

    for (let f = 0; f < faces.length; f++) {
      const [a, b, c] = faces[f];
      const ab = getMid(a, b);
      const bc = getMid(b, c);
      const ca = getMid(c, a);
      nextFaces.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    faces = nextFaces;
  }

  const edgeSet = new Set<string>();
  const edges: [number, number][] = [];
  const addEdge = (a: number, b: number) => {
    const key = a < b ? `${a}_${b}` : `${b}_${a}`;
    if (!edgeSet.has(key)) {
      edgeSet.add(key);
      edges.push([a, b]);
    }
  };
  for (let f = 0; f < faces.length; f++) {
    const [a, b, c] = faces[f];
    addEdge(a, b);
    addEdge(b, c);
    addEdge(c, a);
  }
  return { vertices, edges };
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function rangeProgress(t: number, start: number, end: number): number {
  return clamp01((t - start) / (end - start));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function easeOutExpo(t: number): number {
  return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t);
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function StartupOrbCanvas({
  accentHex = '#2ee6ff',
  secondaryHex = '#0ea5e9',
  isSpeaking = false,
  getAudioLevel,
  onTimelineTick,
}: StartupOrbCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const propsRef = useRef({
    accentHex,
    secondaryHex,
    isSpeaking,
    getAudioLevel,
    onTimelineTick,
  });
  propsRef.current = {
    accentHex,
    secondaryHex,
    isSpeaking,
    getAudioLevel,
    onTimelineTick,
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const geodesic = createGeodesicSphere(2);
    const projected: ProjectedPoint[] = new Array(geodesic.vertices.length);

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let cx = width * 0.5;
    let cy = height * 0.43;
    let baseRadius = 165;

    const resizeCanvas = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);

      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      cx = width * 0.5;
      cy = height * (height < 640 ? 0.39 : 0.43);
      const minDim = Math.min(width, height);
      baseRadius = Math.max(82, Math.min(minDim * 0.235, 185));
    };

    window.addEventListener('resize', resizeCanvas);
    resizeCanvas();

    const pointer = { tx: 0, ty: 0, x: 0, y: 0 };
    const handlePointer = (clientX: number, clientY: number) => {
      if (width <= 0 || height <= 0) return;
      pointer.tx = (clientX / width - 0.5) * 2;
      pointer.ty = (clientY / height - 0.5) * 2;
    };

    const onMouseMove = (e: MouseEvent) => handlePointer(e.clientX, e.clientY);
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches && e.touches[0]) {
        handlePointer(e.touches[0].clientX, e.touches[0].clientY);
      }
    };
    const onMouseLeave = () => {
      pointer.tx = 0;
      pointer.ty = 0;
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('mouseleave', onMouseLeave);

    const bootState = {
      startTime: performance.now(),
      elapsed: 0,
      pulseBoost: 0,
    };

    const phases = {
      coreX: 0.24,
      coreY: -1.6,
      coreZ: 0,
      hudOuter: -0.9,
      hudBlocks: 0.65,
      hudInner: -0.55,
      gimbalA: -0.8,
      gimbalB: 1.4,
      waveT: 0,
      wispT: 0,
    };

    const touchRipples: TouchRipple[] = [];

    const onCanvasClick = () => {
      if (bootState.elapsed >= 3.6) {
        bootState.pulseBoost = 0.55;
        touchRipples.push({ p: 0 });
      }
    };
    canvas.addEventListener('click', onCanvasClick);

    const getPalette = () => {
      const { accentHex: aHex, secondaryHex: sHex } = propsRef.current;
      // Preserve the exact cyan palette for default J.A.R.V.I.S.
      const isDefaultCyan =
        aHex.toLowerCase() === '#38d9f5' || aHex.toLowerCase() === '#2ee6ff';
      const core: [number, number, number] = isDefaultCyan
        ? [46, 230, 255]
        : hexToRgb(aHex);
      const sec: [number, number, number] = isDefaultCyan
        ? [18, 138, 158]
        : hexToRgb(sHex);
      const ice = mixRgb(core, [225, 254, 255], 0.55);
      const deep = mixRgb(sec, [6, 56, 72], 0.55);
      const mid = mixRgb(core, sec, 0.35);
      return { core, sec, ice, deep, mid };
    };

    const drawAmbientBloom = (
      centerX: number,
      centerY: number,
      radius: number,
      alphaMult: number,
      energy: number,
      pal: ReturnType<typeof getPalette>
    ) => {
      if (alphaMult <= 0.005) return;
      const glowR = radius * (1.92 + energy * 0.16);
      const grad = ctx.createRadialGradient(
        centerX,
        centerY,
        radius * 0.08,
        centerX,
        centerY,
        glowR
      );
      const a = alphaMult * (0.90 + energy * 0.24);

      grad.addColorStop(0.0, rgba(pal.mid, 0.26 * a));
      grad.addColorStop(0.35, rgba(pal.sec, 0.18 * a));
      grad.addColorStop(0.65, rgba(pal.deep, 0.09 * a));
      grad.addColorStop(1.0, 'rgba(2, 5, 8, 0)');

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(centerX, centerY, glowR, 0, Math.PI * 2);
      ctx.fill();
    };

    const drawSpatialGrid = (
      t: number,
      centerX: number,
      centerY: number,
      radius: number,
      pal: ReturnType<typeof getPalette>
    ) => {
      const appear = easeOutCubic(rangeProgress(t, 0.75, 2.20));
      const settle = lerp(1.0, 0.36, easeInOutCubic(rangeProgress(t, 2.80, 4.60)));
      const alpha = appear * settle * 0.14;
      if (alpha <= 0.002) return;

      ctx.save();
      ctx.strokeStyle = rgba(pal.core, alpha);
      ctx.lineWidth = 0.75;

      [1.48, 1.98, 2.58].forEach((mult, idx) => {
        const r = radius * mult * lerp(0.88, 1, appear);
        ctx.globalAlpha = 1 - idx * 0.28;
        ctx.beginPath();
        ctx.arc(centerX, centerY, r, 0, Math.PI * 2);
        ctx.stroke();
      });

      ctx.globalAlpha = 0.65;
      const innerStart = radius * 1.32;
      const outerEnd = radius * 2.75;
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        ctx.beginPath();
        ctx.moveTo(
          centerX + Math.cos(a) * innerStart,
          centerY + Math.sin(a) * innerStart
        );
        ctx.lineTo(
          centerX + Math.cos(a) * outerEnd,
          centerY + Math.sin(a) * outerEnd
        );
        ctx.stroke();
      }
      ctx.restore();
    };

    const drawVoidIgnition = (
      t: number,
      centerX: number,
      centerY: number,
      radius: number,
      pal: ReturnType<typeof getPalette>
    ) => {
      if (t > 1.85) return;

      const expand = easeOutExpo(rangeProgress(t, 0.05, 0.56));
      const collapse = easeInOutCubic(rangeProgress(t, 0.56, 1.08));
      const beamSpan = width * 0.46 * expand * (1 - collapse * 0.90);
      const beamAlpha = clamp01(expand * 1.35) * (1 - collapse);

      if (beamAlpha > 0.005 && beamSpan > 1) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';

        const grad = ctx.createLinearGradient(
          centerX - beamSpan,
          centerY,
          centerX + beamSpan,
          centerY
        );
        grad.addColorStop(0, rgba(pal.core, 0));
        grad.addColorStop(0.24, rgba(pal.core, 0.55 * beamAlpha));
        grad.addColorStop(0.5, rgba(pal.ice, 0.98 * beamAlpha));
        grad.addColorStop(0.76, rgba(pal.core, 0.55 * beamAlpha));
        grad.addColorStop(1, rgba(pal.core, 0));

        ctx.strokeStyle = grad;
        ctx.lineWidth = 7 * (1 - collapse * 0.45);
        ctx.beginPath();
        ctx.moveTo(centerX - beamSpan, centerY);
        ctx.lineTo(centerX + beamSpan, centerY);
        ctx.stroke();

        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(centerX - beamSpan, centerY);
        ctx.lineTo(centerX + beamSpan, centerY);
        ctx.stroke();

        const vSpan = radius * 0.85 * expand * (1 - collapse);
        const vGrad = ctx.createLinearGradient(
          centerX,
          centerY - vSpan,
          centerX,
          centerY + vSpan
        );
        vGrad.addColorStop(0, rgba(pal.core, 0));
        vGrad.addColorStop(0.5, rgba(pal.ice, 0.45 * beamAlpha));
        vGrad.addColorStop(1, rgba(pal.core, 0));
        ctx.strokeStyle = vGrad;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(centerX, centerY - vSpan);
        ctx.lineTo(centerX, centerY + vSpan);
        ctx.stroke();

        ctx.restore();
      }

      const flareIn = easeOutExpo(rangeProgress(t, 0.54, 0.72));
      const flareOut = easeOutCubic(rangeProgress(t, 0.72, 1.55));
      const flareAlpha = flareIn * (1 - flareOut);
      if (flareAlpha > 0.005) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const flareW = width * 0.42 * lerp(0.4, 1.0, flareIn);
        const flareH = radius * 0.14;
        const fg = ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, flareW);
        fg.addColorStop(0, rgba(pal.ice, 0.55 * flareAlpha));
        fg.addColorStop(0.25, rgba(pal.core, 0.24 * flareAlpha));
        fg.addColorStop(1, rgba(pal.core, 0));

        ctx.save();
        ctx.translate(centerX, centerY);
        ctx.scale(1, flareH / Math.max(1, flareW));
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.arc(0, 0, flareW, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        ctx.restore();
      }

      [
        { start: 0.58, end: 1.45, maxMult: 1.72, alpha: 0.38, lineW: 1.9 },
        { start: 0.74, end: 1.75, maxMult: 2.15, alpha: 0.20, lineW: 1.1 },
      ].forEach((sw) => {
        const p = easeOutCubic(rangeProgress(t, sw.start, sw.end));
        if (p > 0 && p < 1) {
          const r = lerp(radius * 0.12, radius * sw.maxMult, p);
          const a = Math.sin(p * Math.PI) * sw.alpha;
          ctx.strokeStyle = rgba(pal.ice, a);
          ctx.lineWidth = sw.lineW * (1 - p * 0.55);
          ctx.beginPath();
          ctx.arc(centerX, centerY, r, 0, Math.PI * 2);
          ctx.stroke();
        }
      });
    };

    const drawHudRings = (
      t: number,
      centerX: number,
      centerY: number,
      radius: number,
      energy: number,
      pal: ReturnType<typeof getPalette>
    ) => {
      const innerP = easeOutExpo(rangeProgress(t, 1.05, 1.85));
      const blocksP = easeOutExpo(rangeProgress(t, 1.25, 2.15));
      const outerP = easeOutExpo(rangeProgress(t, 1.50, 2.35));

      if (innerP <= 0.005) return;

      const sweepP = easeInOutCubic(rangeProgress(t, 1.60, 3.40));
      const sweepActive = t >= 1.60 && t <= 3.55;
      const sweepAlpha = sweepActive ? Math.sin(clamp01(sweepP) * Math.PI) : 0;
      const sweepAngle = -Math.PI * 0.5 + sweepP * Math.PI * 2;

      const innerRingR = radius * 0.54 * lerp(0.72, 1, innerP);
      const dashedRingR = radius * 0.625 * lerp(0.75, 1, innerP);
      const blockInnerR = radius * 0.70 * lerp(0.80, 1, blocksP);
      const blockOuterR = radius * 0.85 * lerp(0.80, 1, blocksP);
      const outerHairlineR = radius * 0.915 * lerp(0.84, 1, outerP);

      ctx.strokeStyle = rgba(pal.mid, 0.34 * innerP);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(centerX, centerY, innerRingR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.save();
      ctx.translate(centerX, centerY);
      ctx.rotate(phases.hudInner);

      ctx.strokeStyle = rgba(pal.core, 0.40 * innerP);
      ctx.lineWidth = 1.2;
      ctx.setLineDash([radius * 0.09, radius * 0.045, radius * 0.025, radius * 0.045]);
      ctx.beginPath();
      ctx.arc(0, 0, dashedRingR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = rgba(pal.ice, 0.28 * innerP);
      ctx.lineWidth = 1.9;
      for (let k = 0; k < 3; k++) {
        const start = k * ((Math.PI * 2) / 3) + 0.18;
        ctx.beginPath();
        ctx.arc(0, 0, dashedRingR - radius * 0.032, start, start + 0.62 * innerP);
        ctx.stroke();
      }
      ctx.restore();

      if (blocksP > 0.01) {
        ctx.save();
        ctx.translate(centerX, centerY);
        ctx.rotate(phases.hudBlocks);

        const totalSlots = 60;
        const slotsPerSeg = 20;
        const gapSlots = 2;
        const angleStep = (Math.PI * 2) / totalSlots;
        const blockArcW = angleStep * 0.68;

        for (let i = 0; i < totalSlots; i++) {
          const slotInSeg = i % slotsPerSeg;
          if (slotInSeg < gapSlots) continue;

          const theta = i * angleStep;

          let sweepBoost = 0;
          if (sweepAlpha > 0.01) {
            const worldTheta = (theta + phases.hudBlocks) % (Math.PI * 2);
            let diff = (sweepAngle - worldTheta) % (Math.PI * 2);
            if (diff < 0) diff += Math.PI * 2;
            if (diff < 1.35) {
              sweepBoost = Math.pow(1 - diff / 1.35, 2.0) * sweepAlpha;
            }
          }

          const idleWave = 0.15 + 0.10 * Math.sin(theta * 3 + t * 1.8);
          const rOut =
            blockOuterR + idleWave * energy * radius * 0.07 + sweepBoost * radius * 0.025;
          const alpha = (0.24 + sweepBoost * 0.45 + energy * 0.14) * blocksP;

          ctx.beginPath();
          ctx.arc(0, 0, rOut, theta - blockArcW * 0.5, theta + blockArcW * 0.5);
          ctx.arc(0, 0, blockInnerR, theta + blockArcW * 0.5, theta - blockArcW * 0.5, true);
          ctx.closePath();

          ctx.fillStyle = rgba(pal.mid, Math.min(0.85, alpha));
          ctx.fill();

          if (sweepBoost > 0.22) {
            ctx.strokeStyle = rgba(pal.ice, sweepBoost * 0.85);
            ctx.lineWidth = 1.1;
            ctx.beginPath();
            ctx.arc(0, 0, rOut, theta - blockArcW * 0.45, theta + blockArcW * 0.45);
            ctx.stroke();
          }
        }

        ctx.strokeStyle = rgba(pal.mid, 0.26 * blocksP);
        ctx.lineWidth = 1;
        for (let seg = 0; seg < 3; seg++) {
          const startA = (seg * slotsPerSeg + gapSlots - 0.35) * angleStep;
          const endA = ((seg + 1) * slotsPerSeg - 0.65) * angleStep;
          ctx.beginPath();
          ctx.arc(0, 0, blockInnerR - radius * 0.015, startA, endA);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(0, 0, blockOuterR + radius * 0.018, startA, endA);
          ctx.stroke();
        }
        ctx.restore();
      }

      if (sweepAlpha > 0.02 && outerP > 0.2) {
        ctx.save();
        ctx.translate(centerX, centerY);
        ctx.globalCompositeOperation = 'lighter';
        const steps = 16;
        const span = 1.15;
        for (let s = 0; s < steps; s++) {
          const t0 = s / steps;
          const t1 = (s + 1) / steps;
          const a0 = sweepAngle - span * (1 - t0);
          const a1 = sweepAngle - span * (1 - t1);
          ctx.strokeStyle = rgba(pal.ice, Math.pow(t1, 2.2) * 0.46 * sweepAlpha);
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.arc(0, 0, outerHairlineR, a0, a1);
          ctx.stroke();
        }
        ctx.restore();
      }

      if (outerP > 0.01) {
        ctx.save();
        ctx.translate(centerX, centerY);
        ctx.rotate(phases.hudOuter);

        ctx.strokeStyle = rgba(pal.core, (0.26 + energy * 0.12) * outerP);
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.arc(0, 0, outerHairlineR, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = rgba(pal.ice, 0.34 * outerP);
        ctx.lineWidth = 0.9;
        const tickCount = 36;
        for (let k = 0; k < tickCount; k++) {
          const a = (k / tickCount) * Math.PI * 2;
          const isMajor = k % 9 === 0;
          const len = (isMajor ? radius * 0.032 : radius * 0.014) * outerP;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * outerHairlineR, Math.sin(a) * outerHairlineR);
          ctx.lineTo(
            Math.cos(a) * (outerHairlineR + len),
            Math.sin(a) * (outerHairlineR + len)
          );
          ctx.stroke();
        }
        ctx.restore();
      }
    };

    const drawGimbalRings = (
      t: number,
      centerX: number,
      centerY: number,
      radius: number,
      pass: 'back' | 'front',
      pal: ReturnType<typeof getPalette>
    ) => {
      const gimbalP = easeOutExpo(rangeProgress(t, 1.15, 2.35));
      if (gimbalP <= 0.01) return;

      const gimbals = [
        {
          r: radius * 0.76,
          tiltX: 1.12 * gimbalP,
          tiltY: 0.42 + pointer.x * 0.25,
          spin: phases.gimbalA,
          alpha: 0.34 * gimbalP,
          dash: false,
        },
        {
          r: radius * 0.96,
          tiltX: -1.04 * gimbalP,
          tiltY: -0.55 - pointer.y * 0.25,
          spin: phases.gimbalB,
          alpha: 0.24 * gimbalP,
          dash: true,
        },
      ];

      const fov = 3.6;
      const segments = 72;

      ctx.save();
      ctx.lineCap = 'round';

      for (let g = 0; g < gimbals.length; g++) {
        const ring = gimbals[g];
        const cosTX = Math.cos(ring.tiltX);
        const sinTX = Math.sin(ring.tiltX);
        const cosTY = Math.cos(ring.tiltY);
        const sinTY = Math.sin(ring.tiltY);

        for (let i = 0; i < segments; i++) {
          if (ring.dash && i % 3 === 0) continue;

          const a0 = (i / segments) * Math.PI * 2 + ring.spin;
          const a1 = ((i + 1) / segments) * Math.PI * 2 + ring.spin;

          const projPt = (a: number) => {
            const x0 = Math.cos(a);
            const y0 = Math.sin(a);
            const y1 = y0 * cosTX;
            const z1 = y0 * sinTX;
            const x2 = x0 * cosTY - z1 * sinTY;
            const z2 = x0 * sinTY + z1 * cosTY;
            const p = fov / (fov - z2);
            return { x: centerX + x2 * ring.r * p, y: centerY + y1 * ring.r * p, z: z2 };
          };

          const p0 = projPt(a0);
          const p1 = projPt(a1);
          const avgZ = (p0.z + p1.z) * 0.5;

          if (pass === 'back' && avgZ >= 0) continue;
          if (pass === 'front' && avgZ < 0) continue;

          const depth = (avgZ + 1) * 0.5;
          const segAlpha = ring.alpha * (0.28 + depth * 0.92);
          ctx.strokeStyle = depth > 0.5 ? rgba(pal.ice, segAlpha) : rgba(pal.mid, segAlpha);
          ctx.lineWidth = 0.65 + depth * 0.75;

          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();
        }
      }
      ctx.restore();
    };

    const drawGeodesicCore = (
      t: number,
      centerX: number,
      centerY: number,
      targetCoreR: number,
      energy: number,
      pal: ReturnType<typeof getPalette>
    ) => {
      const coreScale = easeOutExpo(rangeProgress(t, 0.65, 1.65));
      if (coreScale <= 0.005) return;

      const coreR = targetCoreR * coreScale;
      const rotY = phases.coreY + pointer.x * 0.42;
      const rotX = phases.coreX - pointer.y * 0.42;
      const rotZ = phases.coreZ;

      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);
      const cosX = Math.cos(rotX);
      const sinX = Math.sin(rotX);
      const cosZ = Math.cos(rotZ);
      const sinZ = Math.sin(rotZ);
      const fov = 3.2;

      for (let i = 0; i < geodesic.vertices.length; i++) {
        const [vx, vy, vz] = geodesic.vertices[i];
        const x1 = vx * cosY - vz * sinY;
        const z1 = vx * sinY + vz * cosY;
        const y2 = vy * cosX - z1 * sinX;
        const z2 = vy * sinX + z1 * cosX;
        const x3 = x1 * cosZ - y2 * sinZ;
        const y3 = x1 * sinZ + y2 * cosZ;
        const perspective = fov / (fov - z2);
        projected[i] = {
          x: centerX + x3 * coreR * perspective,
          y: centerY + y3 * coreR * perspective,
          z: z2,
        };
      }

      const bright = (0.88 + energy * 0.28) * coreScale;
      const innerGrad = ctx.createRadialGradient(
        centerX,
        centerY,
        0,
        centerX,
        centerY,
        coreR * 1.12
      );
      innerGrad.addColorStop(0.0, rgba(pal.core, 0.28 * bright));
      innerGrad.addColorStop(0.55, rgba(pal.sec, 0.18 * bright));
      innerGrad.addColorStop(0.88, rgba(pal.core, 0.22 * bright));
      innerGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0)');

      ctx.fillStyle = innerGrad;
      ctx.beginPath();
      ctx.arc(centerX, centerY, coreR * 1.12, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.beginPath();
      ctx.arc(centerX, centerY, coreR * 0.99, 0, Math.PI * 2);
      ctx.clip();
      ctx.globalCompositeOperation = 'lighter';

      for (let w = 0; w < 3; w++) {
        const angle =
          phases.wispT * (0.52 + w * 0.20) * (w % 2 === 0 ? 1 : -1) + w * 2.1;
        const orbitR = coreR * (0.28 + 0.12 * Math.sin(phases.wispT * 0.65 + w));
        const wx = centerX + Math.cos(angle) * orbitR;
        const wy = centerY + Math.sin(angle * 0.85) * orbitR;
        const wR = coreR * (0.58 + 0.12 * Math.cos(phases.wispT * 0.55 + w));

        const wGrad = ctx.createRadialGradient(wx, wy, 0, wx, wy, wR);
        const wAlpha = (0.14 + energy * 0.10) * coreScale;
        wGrad.addColorStop(0.0, rgba(pal.ice, wAlpha));
        wGrad.addColorStop(0.5, rgba(pal.mid, wAlpha * 0.45));
        wGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0)');

        ctx.fillStyle = wGrad;
        ctx.beginPath();
        ctx.arc(wx, wy, wR, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      const assembleP = easeInOutCubic(rangeProgress(t, 0.72, 2.05));
      ctx.lineCap = 'round';
      for (let i = 0; i < geodesic.edges.length; i++) {
        const [a, b] = geodesic.edges[i];
        const pa = projected[a];
        const pb = projected[b];

        const edgeOrder =
          (geodesic.vertices[a][1] + geodesic.vertices[b][1]) * 0.25 + 0.5;
        const edgeReveal = clamp01((assembleP * 1.35 - edgeOrder * 0.85) / 0.35);
        if (edgeReveal <= 0.01) continue;

        const depth = ((pa.z + pb.z) * 0.5 + 1) * 0.5;
        const edgeAlpha =
          (0.11 + depth * 0.50) * Math.min(1.25, bright) * edgeReveal;

        ctx.strokeStyle =
          depth > 0.52 ? rgba(pal.ice, edgeAlpha) : rgba(pal.sec, edgeAlpha);
        ctx.lineWidth = 0.6 + depth * 0.7;

        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(lerp(pa.x, pb.x, edgeReveal), lerp(pa.y, pb.y, edgeReveal));
        ctx.stroke();
      }

      ctx.strokeStyle = rgba(pal.ice, 0.36 * bright);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(centerX, centerY, coreR * 1.015, 0, Math.PI * 2);
      ctx.stroke();
    };

    const drawOrganicMembranes = (
      t: number,
      centerX: number,
      centerY: number,
      radius: number,
      energy: number,
      pal: ReturnType<typeof getPalette>
    ) => {
      const samples = 136;
      const twoPi = Math.PI * 2;

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      for (let l = 0; l < MEMBRANE_LAYERS.length; l++) {
        const layer = MEMBRANE_LAYERS[l];
        const layerStart = 2.00 + l * 0.24;
        const bloomP = easeOutExpo(rangeProgress(t, layerStart, layerStart + 1.05));
        if (bloomP <= 0.005) continue;

        const [h1, h2, h3] = layer.harmonics;
        const waveT = phases.waveT * layer.speedDir;
        const amp = (0.040 + energy * 0.048) * bloomP;
        const scaleR =
          radius * layer.radiusMult * lerp(0.76, 1, bloomP) * (1 + energy * 0.06);
        const thickPx = radius * layer.thickness * bloomP;

        const outerPts = new Array<{ x: number; y: number }>(samples);
        const innerPts = new Array<{ x: number; y: number }>(samples);

        for (let i = 0; i < samples; i++) {
          const angle = (i / samples) * twoPi;
          const w1 = Math.sin(angle * h1 + waveT * 1.4 + layer.seed);
          const w2 = Math.cos(angle * h2 - waveT * 2.1 + layer.seed * 1.7) * 0.55;
          const w3 = Math.sin(angle * h3 + waveT * 2.8 - layer.seed) * 0.30;

          const rOuter = scaleR * (1 + (w1 + w2 + w3) * amp);
          const localThick =
            thickPx * (0.72 + 0.28 * Math.sin(angle * 3 - phases.waveT * 1.2 + l));
          const rInner = rOuter - localThick;

          const cosA = Math.cos(angle);
          const sinA = Math.sin(angle);
          outerPts[i] = { x: centerX + cosA * rOuter, y: centerY + sinA * rOuter };
          innerPts[i] = { x: centerX + cosA * rInner, y: centerY + sinA * rInner };
        }

        ctx.beginPath();
        for (let i = 0; i < samples; i++) {
          const p = outerPts[i];
          if (i === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.closePath();
        for (let i = samples - 1; i >= 0; i--) {
          const p = innerPts[i];
          if (i === samples - 1) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.closePath();
        ctx.fillStyle = rgba(pal.mid, (0.088 + energy * 0.045) * layer.alpha * bloomP);
        ctx.fill('evenodd');

        ctx.beginPath();
        for (let i = 0; i <= samples; i++) {
          const p = outerPts[i % samples];
          if (i === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.closePath();

        ctx.strokeStyle = rgba(pal.core, (0.22 + energy * 0.14) * layer.alpha * bloomP);
        ctx.lineWidth = 4.4;
        ctx.stroke();

        ctx.strokeStyle = rgba(pal.ice, (0.58 + energy * 0.22) * layer.alpha * bloomP);
        ctx.lineWidth = 1.2;
        ctx.stroke();

        ctx.beginPath();
        for (let i = 0; i <= samples; i++) {
          const p = innerPts[i % samples];
          if (i === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.closePath();
        ctx.strokeStyle = rgba(pal.mid, 0.22 * layer.alpha * bloomP);
        ctx.lineWidth = 0.85;
        ctx.stroke();
      }

      ctx.restore();
    };

    let lastFrame = performance.now();
    let rafId = 0;

    const animate = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrame) / 1000));
      lastFrame = now;

      const t = (now - bootState.startTime) / 1000;
      bootState.elapsed = t;

      const ptrEase = 1 - Math.exp(-dt * 5.5);
      pointer.x = lerp(pointer.x, pointer.tx, ptrEase);
      pointer.y = lerp(pointer.y, pointer.ty, ptrEase);

      bootState.pulseBoost = lerp(bootState.pulseBoost, 0, 1 - Math.exp(-dt * 3.2));

      const spinDecel = 1 + 2.8 * (1 - easeOutCubic(rangeProgress(t, 0.65, 2.8)));
      phases.coreY += dt * 0.22 * spinDecel;
      phases.coreX += dt * 0.08 * spinDecel;
      phases.coreZ += dt * 0.04;
      phases.hudOuter += dt * 0.09 * spinDecel;
      phases.hudBlocks -= dt * 0.065 * spinDecel;
      phases.hudInner += dt * 0.12 * spinDecel;
      phases.gimbalA += dt * 0.26 * spinDecel;
      phases.gimbalB -= dt * 0.19 * spinDecel;
      phases.waveT += dt * 0.82;
      phases.wispT += dt * 0.56;

      ctx.fillStyle = '#020508';
      ctx.fillRect(0, 0, width, height);

      const { isSpeaking: speaking, getAudioLevel: getLevel, onTimelineTick: tickCb } =
        propsRef.current;
      const audioBoost = speaking && getLevel ? clamp01(getLevel()) * 0.35 : 0;

      const lockSwell = Math.sin(rangeProgress(t, 3.55, 4.35) * Math.PI) * 0.42;
      const idleBreath = (0.5 + 0.5 * Math.sin(t * 1.2)) * 0.22;
      const energy = idleBreath + lockSwell + bootState.pulseBoost + audioBoost;

      const dynamicR = baseRadius * (1 + Math.sin(t * 1.15) * 0.016);
      const pxShift = pointer.x * 7;
      const pyShift = pointer.y * 7;

      const bloomAlpha = easeOutCubic(rangeProgress(t, 0.35, 1.8));
      const pal = getPalette();

      drawAmbientBloom(
        cx + pxShift * 0.35,
        cy + pyShift * 0.35,
        dynamicR,
        bloomAlpha,
        energy,
        pal
      );
      drawSpatialGrid(t, cx + pxShift * 0.2, cy + pyShift * 0.2, dynamicR, pal);
      drawVoidIgnition(t, cx, cy, dynamicR, pal);
      drawHudRings(t, cx + pxShift * 0.6, cy + pyShift * 0.6, dynamicR, energy, pal);
      drawGimbalRings(t, cx + pxShift * 0.85, cy + pyShift * 0.85, dynamicR, 'back', pal);
      drawGeodesicCore(t, cx + pxShift, cy + pyShift, dynamicR * 0.445, energy, pal);
      drawGimbalRings(t, cx + pxShift * 0.85, cy + pyShift * 0.85, dynamicR, 'front', pal);
      drawOrganicMembranes(t, cx + pxShift * 0.45, cy + pyShift * 0.45, dynamicR, energy, pal);

      for (let i = touchRipples.length - 1; i >= 0; i--) {
        const rp = touchRipples[i];
        rp.p += dt * 0.9;
        if (rp.p >= 1) {
          touchRipples.splice(i, 1);
          continue;
        }
        const r = lerp(dynamicR * 0.45, dynamicR * 1.85, easeOutCubic(rp.p));
        const a = Math.sin(rp.p * Math.PI) * 0.28;
        ctx.strokeStyle = rgba(pal.ice, a);
        ctx.lineWidth = 1.4 * (1 - rp.p * 0.5);
        ctx.beginPath();
        ctx.arc(cx + pxShift * 0.5, cy + pyShift * 0.5, r, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (tickCb) tickCb(t);
      rafId = requestAnimationFrame(animate);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resizeCanvas);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('mouseleave', onMouseLeave);
      canvas.removeEventListener('click', onCanvasClick);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-label="J.A.R.V.I.S. Cinematic Boot Sequence"
      className="fixed inset-0 z-[1] block h-full w-full cursor-pointer bg-[#020508] touch-none"
    />
  );
}
