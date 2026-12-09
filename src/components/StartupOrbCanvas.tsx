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

interface WordmarkParticle {
  /** Normalized target position relative to baseRadius */
  tx: number;
  ty: number;
  /** Left-to-right normalized sweep coordinate [0..1] */
  nx: number;
  /** Starting swirl angle & radius multiplier along outer plasma halo */
  startAngle: number;
  startRadius: number;
  /** 3D unit vector on the inner synaptic sphere for Act II morph */
  sx: number;
  sy: number;
  sz: number;
  /** Organic per-particle variation */
  seed: number;
  size: number;
  streakFactor: number;
  swirlDir: number;
}

interface SynapsePulse {
  edgeIdx: number;
  t: number;
  speed: number;
}

const PLASMA_RIBBONS = [
  { radiusMult: 0.96, thickness: 0.145, seed: 0.7, speed: 0.92, alpha: 0.86, harmonics: [3, 5, 8], crisp: true },
  { radiusMult: 1.01, thickness: 0.185, seed: 2.1, speed: -0.78, alpha: 0.74, harmonics: [4, 7, 11], crisp: false },
  { radiusMult: 1.05, thickness: 0.165, seed: 3.9, speed: 0.64, alpha: 0.68, harmonics: [2, 6, 9], crisp: true },
  { radiusMult: 1.09, thickness: 0.21, seed: 5.4, speed: -0.52, alpha: 0.56, harmonics: [3, 6, 10], crisp: false },
  { radiusMult: 0.92, thickness: 0.12, seed: 6.8, speed: 1.12, alpha: 0.62, harmonics: [5, 8, 12], crisp: true },
  { radiusMult: 1.13, thickness: 0.175, seed: 8.2, speed: 0.44, alpha: 0.46, harmonics: [2, 5, 7], crisp: false },
  { radiusMult: 0.99, thickness: 0.085, seed: 9.7, speed: -1.28, alpha: 0.92, harmonics: [4, 6, 9], crisp: true },
];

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

function easeInOutCubic(t: number): number {
  const c = clamp01(t);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function createSynapticSphere(nodeCount: number) {
  const nodes: Array<[number, number, number]> = [];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < nodeCount; i++) {
    const y = 1 - (i / Math.max(1, nodeCount - 1)) * 2;
    const radius = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * i;
    nodes.push([Math.cos(theta) * radius, y, Math.sin(theta) * radius]);
  }

  const edges: Array<[number, number]> = [];
  const maxDistSq = 0.58 * 0.58;
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const dx = nodes[i][0] - nodes[j][0];
      const dy = nodes[i][1] - nodes[j][1];
      const dz = nodes[i][2] - nodes[j][2];
      if (dx * dx + dy * dy + dz * dz <= maxDistSq) {
        edges.push([i, j]);
      }
    }
  }
  return { nodes, edges };
}

/**
 * Samples the bold italicized assistant wordmark into ~950 holographic particles
 * so Act I can materialize it left-to-right inside the plasma halo and Act II
 * can shatter it in a 3D vortex directly into the synaptic neural sphere.
 */
function sampleWordmarkParticles(
  text: string,
  sphereNodes: Array<[number, number, number]>
): WordmarkParticle[] {
  const off = document.createElement('canvas');
  const ow = 640;
  const oh = 180;
  off.width = ow;
  off.height = oh;
  const octx = off.getContext('2d');
  if (!octx) return [];

  const cleanText = (text || 'JARVIS').replace(/\./g, '').trim().toUpperCase();
  const fontSize = cleanText.length >= 6 ? 94 : 102;

  octx.clearRect(0, 0, ow, oh);
  octx.fillStyle = '#ffffff';
  octx.textAlign = 'center';
  octx.textBaseline = 'middle';
  octx.font = `italic 800 ${fontSize}px "Plus Jakarta Sans", "Outfit", "Manrope", system-ui, sans-serif`;

  // Render slightly tracked letters for iconic wide cinema silhouette
  const letterSpacing = 8;
  const chars = cleanText.split('');
  const charWidths = chars.map((ch) => octx.measureText(ch).width);
  const totalWidth =
    charWidths.reduce((sum, w) => sum + w, 0) + letterSpacing * Math.max(0, chars.length - 1);
  let cursorX = (ow - totalWidth) * 0.5;
  for (let i = 0; i < chars.length; i++) {
    octx.fillText(chars[i], cursorX + charWidths[i] * 0.5, oh * 0.52);
    cursorX += charWidths[i] + letterSpacing;
  }

  const img = octx.getImageData(0, 0, ow, oh).data;
  const rawPts: Array<{ x: number; y: number }> = [];
  let minX = ow;
  let maxX = 0;
  let minY = oh;
  let maxY = 0;

  const stride = 3;
  for (let y = 0; y < oh; y += stride) {
    for (let x = 0; x < ow; x += stride) {
      const alpha = img[(y * ow + x) * 4 + 3];
      if (alpha > 105) {
        rawPts.push({ x, y });
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (rawPts.length === 0) return [];

  // Downsample deterministically to ~1050 particles for silky 60fps
  const maxParticles = 1050;
  const keepStep = rawPts.length > maxParticles ? rawPts.length / maxParticles : 1;
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const midX = (minX + maxX) * 0.5;
  const midY = (minY + maxY) * 0.5;

  // Target width fills ~1.54 * baseRadius across the center of the fluid plasma ring
  const normScale = 1.54 / spanX;

  const particles: WordmarkParticle[] = [];
  for (let f = 0; f < rawPts.length; f += keepStep) {
    const pt = rawPts[Math.floor(f)];
    const idx = particles.length;
    const nx = (pt.x - minX) / spanX;
    const ny = (pt.y - minY) / spanY;
    const tx = (pt.x - midX) * normScale;
    const ty = (pt.y - midY) * normScale;

    // Deterministic pseudo-random per particle
    const hash = Math.sin(idx * 12.9898 + 78.233) * 43758.5453;
    const rand1 = hash - Math.floor(hash);
    const hash2 = Math.sin(idx * 93.989 + 17.13) * 24634.6345;
    const rand2 = hash2 - Math.floor(hash2);

    const node = sphereNodes[idx % sphereNodes.length];
    // Add slight shell scatter around Fibonacci sphere nodes
    const shellScale = 0.84 + rand2 * 0.24;

    particles.push({
      tx,
      ty,
      nx,
      startAngle: nx * Math.PI * 2 + (rand1 - 0.5) * 1.4,
      startRadius: 0.92 + rand2 * 0.26,
      sx: node[0] * shellScale,
      sy: node[1] * shellScale,
      sz: node[2] * shellScale,
      seed: rand1 * Math.PI * 2,
      size: 0.95 + rand2 * 1.35 + (ny > 0.3 && ny < 0.7 ? 0.25 : 0),
      streakFactor: 0.5 + rand1 * 1.1,
      swirlDir: idx % 2 === 0 ? 1 : -1,
    });
  }

  return particles;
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
      : Math.max(108, Math.min(Math.min(width, height) * 0.265, 232));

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
      cy = size ? height * 0.5 : height * (height < 640 ? 0.44 : 0.475);
      baseRadius = size
        ? size * 0.34
        : Math.max(108, Math.min(Math.min(width, height) * 0.265, 232));
    };
    resize();
    if (!size) window.addEventListener('resize', resize);

    const pointer = { targetX: 0, targetY: 0, x: 0, y: 0 };
    const onMove = (e: MouseEvent) => {
      pointer.targetX = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      pointer.targetY = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
    };
    window.addEventListener('mousemove', onMove);

    const sphere = createSynapticSphere(72);
    const projectedNodes: Array<{ x: number; y: number; z: number }> = new Array(sphere.nodes.length);

    let activeWordmarkKey = '';
    let wordmarkParticles: WordmarkParticle[] = [];
    const ensureWordmarkParticles = (wm: string) => {
      const clean = (wm || 'JARVIS').replace(/\./g, '').trim().toUpperCase();
      if (clean !== activeWordmarkKey) {
        activeWordmarkKey = clean;
        wordmarkParticles = sampleWordmarkParticles(clean, sphere.nodes);
      }
    };
    ensureWordmarkParticles(dynamicRef.current.wordmark);

    // Subtle ambient stardust orbiting the plasma halo
    const ambientDust = Array.from({ length: 56 }, (_, i) => ({
      angle: (i / 56) * Math.PI * 2 + Math.random() * 0.35,
      radiusMult: 0.78 + Math.random() * 0.62,
      speed: (0.09 + Math.random() * 0.22) * (i % 2 === 0 ? 1 : -1),
      size: 0.7 + Math.random() * 1.4,
      phase: Math.random() * Math.PI * 2,
    }));

    // Live firing neural pulses across the 3D synaptic sphere
    const synapsePulses: SynapsePulse[] = Array.from({ length: 14 }, (_, i) => ({
      edgeIdx: Math.floor((i * 17) % Math.max(1, sphere.edges.length)),
      t: Math.random(),
      speed: 0.55 + Math.random() * 0.9,
    }));

    // Expanding shockwaves on ignition, morph beat, and vocal peaks
    const shockwaves: Array<{ radius: number; alpha: number; speed: number; width: number }> = [
      { radius: 0.14, alpha: 0.85, speed: 1.55, width: 2.2 },
    ];
    let morphPulseFired = false;
    let crestPulseFired = false;
    let lastVocalPulseAt = 0;

    const mountTime = performance.now();
    let lastTime = mountTime;
    let waveTime = 0;
    let coreAngleY = 0.4;
    let coreAngleX = 0.28;
    let coreAngleZ = 0;
    let smoothedAudio = 0;
    let rafId = 0;

    const tintRGBA = (base: [number, number, number], hotMix: number, alpha: number) => {
      const r = Math.round(lerp(base[0], 255, hotMix));
      const g = Math.round(lerp(base[1], 255, hotMix));
      const b = Math.round(lerp(base[2], 255, hotMix));
      return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
    };

    const mixRgb = (
      a: [number, number, number],
      b: [number, number, number],
      t: number
    ): [number, number, number] => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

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
        audioNeedsGesture: needsTap,
        getAudioLevel: readLevel,
      } = dynamicRef.current;

      ensureWordmarkParticles(curWordmark);

      // Audio-reactive envelope (real Web Audio RMS + organic speech cadence fallback)
      const rawAudio = readLevel ? readLevel() : 0;
      const cadence = speaking
        ? 0.18 +
          0.26 * (0.5 + 0.5 * Math.sin(time * 5.2 + Math.sin(time * 2.1) * 1.7)) +
          0.2 * Math.abs(Math.sin(time * 11.3 + Math.cos(time * 3.4))) +
          0.08 * Math.abs(Math.sin(time * 21.1))
        : 0;
      const targetAudio = clamp01(Math.max(rawAudio * 1.55, cadence));
      const smoothRate = targetAudio > smoothedAudio ? 18 : 7.5;
      smoothedAudio = lerp(smoothedAudio, targetAudio, 1 - Math.exp(-dt * smoothRate));

      // Pointer parallax smoothing
      const ptrSmooth = 1 - Math.exp(-dt * 5.5);
      pointer.x = lerp(pointer.x, pointer.targetX, ptrSmooth);
      pointer.y = lerp(pointer.y, pointer.targetY, ptrSmooth);

      // Persona-specific physical motion twist
      const isUltron = curPersona === 'ultron';
      const isFriday = curPersona === 'friday';
      const isEdith = curPersona === 'edith';
      const flowSpeedMult = isFriday ? 1.24 : isUltron ? 0.88 : isEdith ? 1.08 : 1.0;

      // 3-Act Choreography Timings
      // Act 0 (0.00s - 0.55s): Singularity ignition & plasma ring expansion
      const ringScale = 0.24 + 0.76 * easeOutCubic(elapsed / 0.68);
      // Act I (0.20s - 1.38s): Left-to-right holographic laser sweep assembles particle wordmark
      const assembleSweep = (elapsed - 0.22) / 1.12; // sweeps -0.15 -> 1.15
      // Act II (2.05s - 2.95s): Second vortex wave shatters wordmark into 3D synaptic core
      const shatterSweep = (elapsed - 2.02) / 0.92;
      const sphereReveal = easeInOutCubic((elapsed - 2.12) / 0.78);
      // Act III (2.78s+ or speaking): Acoustic voice crest `(  )` unfolds around the neural core
      const crestTarget = speaking || needsTap ? 1 : easeOutCubic((elapsed - 2.75) / 0.58);
      const crestReveal = clamp01(crestTarget * easeOutCubic((elapsed - 2.45) / 0.55));

      if (!morphPulseFired && elapsed > 2.04) {
        morphPulseFired = true;
        shockwaves.push({ radius: 0.36, alpha: 0.52, speed: 1.35, width: 1.4 });
      }
      if (!crestPulseFired && elapsed > 2.82) {
        crestPulseFired = true;
        shockwaves.push({ radius: 0.44, alpha: 0.58, speed: 1.25, width: 1.6 });
      }
      if (smoothedAudio > 0.38 && now - lastVocalPulseAt > 360) {
        lastVocalPulseAt = now;
        shockwaves.push({
          radius: 0.52,
          alpha: 0.34 + smoothedAudio * 0.3,
          speed: 1.18,
          width: 1.3,
        });
      }

      const spinBoost = 1 + smoothedAudio * 1.45;
      waveTime += dt * (1.42 * flowSpeedMult + smoothedAudio * 1.55);
      coreAngleY += dt * 0.44 * spinBoost;
      coreAngleX += dt * 0.18 * spinBoost;
      coreAngleZ += dt * 0.08;

      // ── 1. CINEMATIC OBSIDIAN ATMOSPHERIC BACKDROP (Matches Short's moody studio glow) ──
      ctx.fillStyle = '#020509';
      ctx.fillRect(0, 0, width, height);

      const pxShift = pointer.x * 7;
      const pyShift = pointer.y * 7;
      const breath = 1 + Math.sin(time * 1.85) * 0.014 + smoothedAudio * 0.055;
      const dynamicR = baseRadius * ringScale * breath;
      const gx = cx + pxShift * 0.4;
      const gy = cy + pyShift * 0.4;

      const deepAccent = mixRgb(secondaryRgb, [3, 14, 20], 0.55);

      // Asymmetric corner volumetric mist (top-right & bottom-left atmospheric depth)
      const mist1 = ctx.createRadialGradient(
        cx + baseRadius * 0.95,
        cy - baseRadius * 0.95,
        0,
        cx + baseRadius * 0.95,
        cy - baseRadius * 0.95,
        baseRadius * 2.4
      );
      mist1.addColorStop(0, tintRGBA(deepAccent, 0, 0.22 + smoothedAudio * 0.08));
      mist1.addColorStop(1, 'rgba(2, 5, 9, 0)');
      ctx.fillStyle = mist1;
      ctx.fillRect(0, 0, width, height);

      const mist2 = ctx.createRadialGradient(
        cx - baseRadius * 0.85,
        cy + baseRadius * 1.05,
        0,
        cx - baseRadius * 0.85,
        cy + baseRadius * 1.05,
        baseRadius * 2.2
      );
      mist2.addColorStop(0, tintRGBA(deepAccent, 0, 0.18 + smoothedAudio * 0.06));
      mist2.addColorStop(1, 'rgba(2, 5, 9, 0)');
      ctx.fillStyle = mist2;
      ctx.fillRect(0, 0, width, height);

      // Central atmospheric plasma halo bloom
      const haloGrad = ctx.createRadialGradient(gx, gy, dynamicR * 0.48, gx, gy, dynamicR * 1.88);
      haloGrad.addColorStop(0, 'rgba(2, 5, 9, 0)');
      haloGrad.addColorStop(0.38, tintRGBA(accentRgb, 0.1, 0.2 + smoothedAudio * 0.16));
      haloGrad.addColorStop(0.58, tintRGBA(secondaryRgb, 0.02, 0.14 + smoothedAudio * 0.1));
      haloGrad.addColorStop(1, 'rgba(2, 5, 9, 0)');
      ctx.fillStyle = haloGrad;
      ctx.beginPath();
      ctx.arc(gx, gy, dynamicR * 1.88, 0, Math.PI * 2);
      ctx.fill();

      // ── 2. EXPANDING SHOCKWAVE RINGS ──
      for (let i = shockwaves.length - 1; i >= 0; i--) {
        const sw = shockwaves[i];
        sw.radius += dt * sw.speed;
        sw.alpha -= dt * 0.72;
        if (sw.alpha <= 0.01) {
          shockwaves.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.strokeStyle = tintRGBA(accentRgb, 0.5, sw.alpha);
        ctx.lineWidth = sw.width;
        ctx.beginPath();
        ctx.arc(gx, gy, dynamicR * sw.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // ── 3. SUBTLE AMBIENT HOLOGRAPHIC DUST ──
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < ambientDust.length; i++) {
        const d = ambientDust[i];
        d.angle += dt * d.speed * (1 + smoothedAudio * 0.9);
        const r = dynamicR * (d.radiusMult + Math.sin(time * 1.3 + d.phase) * 0.035);
        const dx = gx + Math.cos(d.angle) * r;
        const dy = gy + Math.sin(d.angle) * r;
        const alpha =
          (0.12 + 0.22 * (0.5 + 0.5 * Math.sin(time * 2.2 + d.phase)) + smoothedAudio * 0.16) *
          easeOutCubic(elapsed / 0.8);
        ctx.fillStyle = tintRGBA(accentRgb, 0.45, alpha);
        ctx.beginPath();
        ctx.arc(dx, dy, d.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // ── 4. SILKY FLUID PLASMA SMOKE-RIBBON RING (Iconic JARVIS Short Core Halo + Persona Twist) ──
      const samples = 160;
      const twoPi = Math.PI * 2;
      const energy = 0.25 + 0.18 * Math.sin(time * 2.0) + smoothedAudio * 0.95;

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let l = 0; l < PLASMA_RIBBONS.length; l++) {
        const layer = PLASMA_RIBBONS[l];
        const outerPts = new Array<{ x: number; y: number }>(samples);
        const innerPts = new Array<{ x: number; y: number }>(samples);
        const [h1, h2, h3] = layer.harmonics;
        const t = waveTime * layer.speed;
        const jitterMult = isUltron ? 1.32 : isFriday ? 1.12 : 1.0;
        const amp = (0.042 + smoothedAudio * 0.052) * jitterMult;
        const baseThick = dynamicR * layer.thickness * (1 + smoothedAudio * 0.34);

        for (let i = 0; i < samples; i++) {
          const angle = (i / samples) * twoPi;
          const w1 = Math.sin(angle * h1 + t * 1.15 + layer.seed);
          const w2 = Math.cos(angle * h2 - t * 1.75 + layer.seed * 1.6) * 0.56;
          const w3 = Math.sin(angle * h3 + t * 2.9 - layer.seed * 0.8) * 0.32;
          const pinch = 0.62 + 0.38 * Math.sin(angle * 3 - t * 0.85 + l * 1.3);
          const rOuter =
            dynamicR *
            layer.radiusMult *
            (1 + smoothedAudio * 0.045) *
            (1 + (w1 + w2 + w3) * amp);
          const rInner = rOuter - baseThick * pinch;
          const cosA = Math.cos(angle);
          const sinA = Math.sin(angle);
          outerPts[i] = { x: gx + cosA * rOuter, y: gy + sinA * rOuter };
          innerPts[i] = { x: gx + cosA * rInner, y: gy + sinA * rInner };
        }

        // Translucent silky plasma ribbon body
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
        ctx.fillStyle = tintRGBA(
          accentRgb,
          layer.crisp ? 0.22 : 0.06,
          (0.055 + energy * 0.045) * layer.alpha
        );
        ctx.fill('evenodd');

        // Soft volumetric plasma glow stroke along outer edge
        ctx.beginPath();
        for (let i = 0; i <= samples; i++) {
          const p = outerPts[i % samples];
          if (i === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.closePath();
        ctx.strokeStyle = tintRGBA(
          isEdith && l % 2 === 1 ? [110, 245, 215] : secondaryRgb,
          0.18,
          (0.18 + energy * 0.14) * layer.alpha
        );
        ctx.lineWidth = layer.crisp ? 4.2 + smoothedAudio * 2.8 : 7.5 + smoothedAudio * 3.5;
        ctx.stroke();

        // Razor-fine bright specular plasma filament
        if (layer.crisp) {
          ctx.strokeStyle = tintRGBA(accentRgb, 0.68, (0.52 + energy * 0.26) * layer.alpha);
          ctx.lineWidth = 1.15;
          ctx.stroke();

          // Inner delicate filament rim
          ctx.beginPath();
          for (let i = 0; i <= samples; i++) {
            const p = innerPts[i % samples];
            if (i === 0) ctx.moveTo(p.x, p.y);
            else ctx.lineTo(p.x, p.y);
          }
          ctx.closePath();
          ctx.strokeStyle = tintRGBA(accentRgb, 0.42, (0.22 + energy * 0.16) * layer.alpha);
          ctx.lineWidth = 0.85;
          ctx.stroke();
        }
      }
      ctx.restore();

      // ── 5. 3D SYNAPTIC CONSTELLATION SPHERE (Subtle Ghost in Act I -> Full Awakening in Act II/III) ──
      const sphereVisibility = 0.16 * easeOutCubic(elapsed / 0.85) + 0.84 * sphereReveal;
      const coreR = dynamicR * (0.35 + smoothedAudio * 0.032) * (0.86 + 0.14 * sphereReveal);
      const ccx = cx + pxShift * 0.85;
      const ccy = cy + pyShift * 0.85;

      const rotY = coreAngleY + pointer.x * 0.45;
      const rotX = coreAngleX - pointer.y * 0.45;
      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);
      const cosX = Math.cos(rotX);
      const sinX = Math.sin(rotX);
      const cosZ = Math.cos(coreAngleZ);
      const sinZ = Math.sin(coreAngleZ);
      const fov = 3.1;

      const project3D = (vx: number, vy: number, vz: number) => {
        const x1 = vx * cosY - vz * sinY;
        const z1 = vx * sinY + vz * cosY;
        const y2 = vy * cosX - z1 * sinX;
        const z2 = vy * sinX + z1 * cosX;
        const x3 = x1 * cosZ - y2 * sinZ;
        const y3 = x1 * sinZ + y2 * cosZ;
        const perspective = fov / (fov - z2);
        return {
          x: ccx + x3 * coreR * perspective,
          y: ccy + y3 * coreR * perspective,
          z: z2,
        };
      };

      for (let i = 0; i < sphere.nodes.length; i++) {
        const [vx, vy, vz] = sphere.nodes[i];
        projectedNodes[i] = project3D(vx, vy, vz);
      }

      if (sphereVisibility > 0.02) {
        ctx.save();
        // Translucent spherical glass body & atmospheric rim
        const coreGrad = ctx.createRadialGradient(ccx, ccy, coreR * 0.08, ccx, ccy, coreR * 1.14);
        coreGrad.addColorStop(0, tintRGBA(accentRgb, 0.35, 0.16 * sphereVisibility));
        coreGrad.addColorStop(0.62, tintRGBA(secondaryRgb, 0.06, 0.12 * sphereVisibility));
        coreGrad.addColorStop(0.9, tintRGBA(accentRgb, 0.45, 0.24 * sphereVisibility));
        coreGrad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = coreGrad;
        ctx.beginPath();
        ctx.arc(ccx, ccy, coreR * 1.14, 0, Math.PI * 2);
        ctx.fill();

        // Delicate synaptic constellation edges
        ctx.lineCap = 'round';
        for (let i = 0; i < sphere.edges.length; i++) {
          const [a, b] = sphere.edges[i];
          const pa = projectedNodes[a];
          const pb = projectedNodes[b];
          const depth = ((pa.z + pb.z) * 0.5 + 1) * 0.5;
          const alpha = (0.06 + depth * 0.26) * sphereVisibility * (1 + smoothedAudio * 0.45);
          ctx.strokeStyle = tintRGBA(accentRgb, depth * 0.35, alpha);
          ctx.lineWidth = 0.45 + depth * 0.55;
          ctx.beginPath();
          ctx.moveTo(pa.x, pa.y);
          ctx.lineTo(pb.x, pb.y);
          ctx.stroke();
        }

        // Glowing synaptic constellation nodes
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < projectedNodes.length; i++) {
          const p = projectedNodes[i];
          const depth = (p.z + 1) * 0.5;
          const twinkle = 0.65 + 0.35 * Math.sin(time * 3.1 + i * 1.7);
          const nAlpha = (0.14 + depth * 0.62) * sphereVisibility * twinkle;
          ctx.fillStyle = tintRGBA(accentRgb, 0.62, nAlpha);
          ctx.beginPath();
          ctx.arc(p.x, p.y, 0.8 + depth * 1.45, 0, Math.PI * 2);
          ctx.fill();
        }

        // Live firing neural impulse sparks traveling across sphere connections
        if (sphereReveal > 0.15) {
          for (let i = 0; i < synapsePulses.length; i++) {
            const sp = synapsePulses[i];
            sp.t += dt * sp.speed * (1 + smoothedAudio * 1.4);
            if (sp.t >= 1) {
              sp.t = 0;
              sp.edgeIdx = Math.floor(Math.random() * sphere.edges.length);
            }
            const [a, b] = sphere.edges[sp.edgeIdx];
            const pa = projectedNodes[a];
            const pb = projectedNodes[b];
            const sx = lerp(pa.x, pb.x, sp.t);
            const sy = lerp(pa.y, pb.y, sp.t);
            const depth = (lerp(pa.z, pb.z, sp.t) + 1) * 0.5;
            ctx.fillStyle = tintRGBA(accentRgb, 0.88, (0.28 + depth * 0.62) * sphereReveal);
            ctx.beginPath();
            ctx.arc(sx, sy, 1.3 + depth * 1.4, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // Crisp spherical silhouette rim + 2 delicate orbiting meridian hairlines
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = tintRGBA(accentRgb, 0.5, (0.28 + smoothedAudio * 0.25) * sphereVisibility);
        ctx.lineWidth = 1.15;
        ctx.beginPath();
        ctx.arc(ccx, ccy, coreR * 1.01, 0, Math.PI * 2);
        ctx.stroke();

        // Twin subtle orbital arcs around sphere (f3.jpg homage)
        ctx.save();
        ctx.translate(ccx, ccy);
        ctx.rotate(time * 0.35);
        ctx.strokeStyle = tintRGBA(accentRgb, 0.35, 0.22 * sphereVisibility);
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.arc(0, 0, coreR * 1.24, -0.5, 1.1);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, coreR * 1.38, Math.PI - 0.6, Math.PI + 0.9);
        ctx.stroke();
        ctx.restore();

        ctx.restore();
      }

      // ── 6. ACT I & ACT II: HOLOGRAPHIC PARTICLE-TO-WORDMARK MATERIALIZATION & VORTEX MORPH (f2.jpg + Twist!) ──
      if (elapsed > 0.15 && elapsed < 3.45 && wordmarkParticles.length > 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';

        // Ultron signature twist: brief sinister horizontal chromatic flicker during wordmark hold
        const ultronGlitch =
          isUltron && elapsed > 1.35 && elapsed < 1.98 && Math.sin(elapsed * 47) > 0.84
            ? (Math.sin(elapsed * 193) > 0 ? 1 : -1) * 6
            : 0;

        // Holographic vertical laser scan-beam sweeping left-to-right across the center ring
        if (assembleSweep > -0.1 && assembleSweep < 1.18) {
          const beamX = ccx + (assembleSweep - 0.5) * dynamicR * 1.62;
          const beamAlpha = Math.sin(clamp01(assembleSweep) * Math.PI) * 0.72;
          const beamGrad = ctx.createLinearGradient(beamX - 24, ccy, beamX + 24, ccy);
          beamGrad.addColorStop(0, 'rgba(0,0,0,0)');
          beamGrad.addColorStop(0.5, tintRGBA(accentRgb, 0.8, beamAlpha));
          beamGrad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = beamGrad;
          ctx.fillRect(beamX - 24, ccy - dynamicR * 0.36, 48, dynamicR * 0.72);
        }

        // Specular shimmer wave sweeping smoothly across the assembled wordmark
        const shimmerPos = (elapsed - 1.25) / 0.75;

        for (let i = 0; i < wordmarkParticles.length; i++) {
          const p = wordmarkParticles[i];

          // Per-particle Act I assembly progress (sweeps smoothly left-to-right)
          const pAssemble = easeOutCubic((assembleSweep - p.nx * 0.78) / 0.32);
          // Per-particle Act II vortex shatter progress (sweeps left-to-right into 3D neural core!)
          const pShatter = easeInOutCubic((shatterSweep - p.nx * 0.58) / 0.48);

          if (pAssemble <= 0.005 || pShatter >= 0.995) continue;

          const startX =
            ccx +
            Math.cos(p.startAngle + elapsed * 0.8 * p.swirlDir) * dynamicR * p.startRadius;
          const startY =
            ccy +
            Math.sin(p.startAngle + elapsed * 0.8 * p.swirlDir) * dynamicR * p.startRadius;

          const targetX = ccx + p.tx * dynamicR + ultronGlitch * (Math.sin(p.seed * 7) > 0 ? 1 : -0.4);
          const targetY = ccy + p.ty * dynamicR;

          let drawX: number;
          let drawY: number;
          let alpha: number;
          let hotMix = 0.45;
          let streakPx = 0;

          if (pShatter <= 0.001) {
            // ACT I: Swirling holographic dust snapping magnetically into slanted wordmark
            const arcOffset = (1 - pAssemble) * Math.sin(p.seed + elapsed * 4) * dynamicR * 0.08;
            drawX = lerp(startX, targetX, pAssemble) + arcOffset;
            drawY = lerp(startY, targetY, pAssemble);

            // Signature f2.jpg horizontal scan-dissolve streak right at the assembly wavefront
            const waveIntensity = Math.sin(pAssemble * Math.PI);
            streakPx = waveIntensity * (12 + p.streakFactor * 20);

            const shimmerHit = Math.exp(-Math.pow((p.nx - shimmerPos) * 7, 2));
            hotMix = 0.42 + waveIntensity * 0.45 + shimmerHit * 0.5;
            alpha = pAssemble * (0.72 + shimmerHit * 0.28);
          } else {
            // ACT II TWIST: Wordmark shatters into spiraling 3D vortex converging into the synaptic sphere!
            const spherePt = project3D(p.sx, p.sy, p.sz);
            const swirlArc = Math.sin(pShatter * Math.PI);
            const swirlTheta = p.seed + pShatter * Math.PI * 2.2 * p.swirlDir;
            const vortexRadius = swirlArc * dynamicR * (0.22 + p.streakFactor * 0.14);

            drawX = lerp(targetX, spherePt.x, pShatter) + Math.cos(swirlTheta) * vortexRadius;
            drawY = lerp(targetY, spherePt.y, pShatter) + Math.sin(swirlTheta) * vortexRadius * 0.72;
            streakPx = swirlArc * (8 + p.streakFactor * 14);
            hotMix = 0.55 + swirlArc * 0.4;
            alpha = (1 - pShatter) * 0.88;
          }

          // Subtle horizontal scanline texture across the assembled wordmark
          const scanlineMod =
            pShatter <= 0.001 && pAssemble > 0.85
              ? 0.78 + 0.22 * Math.sin(drawY * 0.85 + time * 14)
              : 1;

          ctx.fillStyle = tintRGBA(accentRgb, hotMix, alpha * scanlineMod);

          if (streakPx > 1.8) {
            // Glowing horizontal digital scan-streak (signature Iron Man hologram dissolve)
            ctx.fillRect(drawX - streakPx * 0.5, drawY - p.size * 0.45, streakPx, p.size * 0.92);
          } else {
            ctx.beginPath();
            ctx.arc(drawX, drawY, p.size, 0, Math.PI * 2);
            ctx.fill();
          }

          // Subtle crimson/cyan chromatic ghost for Ultron glitch twist
          if (ultronGlitch !== 0 && i % 4 === 0) {
            ctx.fillStyle = `rgba(255, 70, 50, ${(alpha * 0.55).toFixed(3)})`;
            ctx.fillRect(drawX - ultronGlitch * 1.4, drawY, p.size * 2.4, p.size * 0.8);
          }
        }
        ctx.restore();
      }

      // ── 7. ACT III: ICONIC RINGED VOICE CREST `(  🎙  )` + LIVE AUDIO-REACTIVE EQUALIZER (f1.jpg + Twist!) ──
      if (crestReveal > 0.02) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const crestR = dynamicR * (0.54 + smoothedAudio * 0.045) * (0.88 + 0.12 * crestReveal);

        // Clean outer voice reticle ring (matches f1.jpg precision halo)
        ctx.strokeStyle = tintRGBA(accentRgb, 0.55, (0.55 + smoothedAudio * 0.35) * crestReveal);
        ctx.lineWidth = 1.65;
        ctx.beginPath();
        ctx.arc(ccx, ccy, crestR, 0, Math.PI * 2);
        ctx.stroke();

        // Faint secondary inner contour ring
        ctx.strokeStyle = tintRGBA(accentRgb, 0.3, (0.24 + smoothedAudio * 0.22) * crestReveal);
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.arc(ccx, ccy, crestR * 0.91, 0, Math.PI * 2);
        ctx.stroke();

        // Iconic twin curved acoustic resonance brackets `(    )` reacting to live voice!
        const bracketR = crestR * (0.76 + smoothedAudio * 0.06);
        const arcSpread = 0.66 + smoothedAudio * 0.22;
        const bracketGlow = (0.52 + smoothedAudio * 0.48) * crestReveal;

        for (let layerIdx = 0; layerIdx < 2; layerIdx++) {
          const r = layerIdx === 0 ? bracketR : bracketR * (0.86 - smoothedAudio * 0.03);
          const lw = layerIdx === 0 ? 2.8 + smoothedAudio * 1.8 : 1.3;
          const a = layerIdx === 0 ? bracketGlow : bracketGlow * 0.52;
          ctx.strokeStyle = tintRGBA(accentRgb, layerIdx === 0 ? 0.72 : 0.45, a);
          ctx.lineWidth = lw;
          ctx.lineCap = 'round';

          // Right acoustic arc `)`
          ctx.beginPath();
          ctx.arc(ccx, ccy, r, -arcSpread, arcSpread);
          ctx.stroke();

          // Left acoustic arc `(`
          ctx.beginPath();
          ctx.arc(ccx, ccy, r, Math.PI - arcSpread, Math.PI + arcSpread);
          ctx.stroke();
        }

        // Center Acoustic Emblem: Minimalist Holographic Mic when awaiting tap, or Live Voice Waveform Bars when speaking!
        if (speaking && smoothedAudio > 0.05) {
          const barCount = 7;
          const barSpacing = crestR * 0.13;
          const barWidth = Math.max(2.2, crestR * 0.045);
          for (let b = 0; b < barCount; b++) {
            const centerDist = Math.abs(b - (barCount - 1) * 0.5) / ((barCount - 1) * 0.5);
            const env = 1 - centerDist * 0.55;
            const wave =
              0.32 +
              0.68 *
                Math.abs(
                  Math.sin(time * (7.5 + b * 1.3) + b * 0.9) * (0.35 + smoothedAudio * 0.95)
                );
            const barH = Math.max(6, crestR * 0.54 * env * wave);
            const bx = ccx + (b - (barCount - 1) * 0.5) * barSpacing;
            ctx.fillStyle = tintRGBA(accentRgb, 0.78, (0.65 + smoothedAudio * 0.35) * crestReveal);
            ctx.beginPath();
            ctx.roundRect(bx - barWidth * 0.5, ccy - barH * 0.5, barWidth, barH, barWidth * 0.5);
            ctx.fill();
          }
        } else if (needsTap) {
          // Sleek minimalist glowing microphone emblem (direct f1.jpg tribute, pulsing gently for tap-to-wake)
          const micPulse = 0.74 + 0.26 * Math.sin(time * 3.2);
          const s = crestR * 0.34;
          ctx.strokeStyle = tintRGBA(accentRgb, 0.72, micPulse * crestReveal);
          ctx.lineWidth = 2.1;
          ctx.lineCap = 'round';
          // Capsule
          ctx.beginPath();
          ctx.roundRect(ccx - s * 0.42, ccy - s * 0.95, s * 0.84, s * 1.28, s * 0.42);
          ctx.stroke();
          // Acoustic grille lines inside capsule
          ctx.lineWidth = 1.1;
          for (let g = -1; g <= 1; g++) {
            const gxLine = ccx + g * s * 0.18;
            ctx.beginPath();
            ctx.moveTo(gxLine, ccy - s * 0.65);
            ctx.lineTo(gxLine, ccy + s * 0.02);
            ctx.stroke();
          }
          // Cradle arc + stand
          ctx.lineWidth = 2.0;
          ctx.beginPath();
          ctx.arc(ccx, ccy - s * 0.04, s * 0.68, 0.15, Math.PI - 0.15);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(ccx, ccy + s * 0.64);
          ctx.lineTo(ccx, ccy + s * 0.98);
          ctx.moveTo(ccx - s * 0.44, ccy + s * 0.98);
          ctx.lineTo(ccx + s * 0.44, ccy + s * 0.98);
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
      aria-label="Holographic AI Core Intro"
      className={size ? 'block' : 'fixed inset-0 h-full w-full pointer-events-none'}
    />
  );
}
