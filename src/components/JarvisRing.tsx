import { useEffect, useRef } from 'react';
import type { LiveConnectionState } from '../types/jarvis';
import type { HudPersona } from '../engine/hudTheme';

interface JarvisRingProps {
  size?: 'sm' | 'lg';
  liveState?: LiveConnectionState;
  isSpeaking?: boolean;
  isThinking?: boolean;
  persona?: HudPersona;
  getOutputLevel?: () => number;
  getInputLevel?: () => number;
  onClick?: () => void;
  title?: string;
}

// =========================================================================
// 3D GEODESIC ICOSAHEDRON SPHERE (SUBDIVISION LEVEL 2, ~162 VERTICES)
// =========================================================================
function normalizeVec3(v: [number, number, number]): [number, number, number] {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

function createGeodesicSphere(subdivisions: number) {
  const phi = (1 + Math.sqrt(5)) / 2;
  const initialVerts: [number, number, number][] = [
    [-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0],
    [0, -1, phi], [0, 1, phi], [0, -1, -phi], [0, 1, -phi],
    [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1],
  ];
  const vertices = initialVerts.map(normalizeVec3);

  let faces: [number, number, number][] = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];

  for (let s = 0; s < subdivisions; s++) {
    const midCache = new Map<string, number>();
    const nextFaces: [number, number, number][] = [];

    function getMidpoint(i1: number, i2: number): number {
      const key = i1 < i2 ? `${i1}_${i2}` : `${i2}_${i1}`;
      const cached = midCache.get(key);
      if (cached !== undefined) return cached;
      const v1 = vertices[i1];
      const v2 = vertices[i2];
      const mid = normalizeVec3([
        (v1[0] + v2[0]) * 0.5,
        (v1[1] + v2[1]) * 0.5,
        (v1[2] + v2[2]) * 0.5,
      ]);
      const idx = vertices.length;
      vertices.push(mid);
      midCache.set(key, idx);
      return idx;
    }

    for (let f = 0; f < faces.length; f++) {
      const [a, b, c] = faces[f];
      const ab = getMidpoint(a, b);
      const bc = getMidpoint(b, c);
      const ca = getMidpoint(c, a);
      nextFaces.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    faces = nextFaces;
  }

  const edgeSet = new Set<string>();
  const edges: [number, number][] = [];

  function addEdge(a: number, b: number) {
    const key = a < b ? `${a}_${b}` : `${b}_${a}`;
    if (!edgeSet.has(key)) {
      edgeSet.add(key);
      edges.push([a, b]);
    }
  }

  for (let f = 0; f < faces.length; f++) {
    const [a, b, c] = faces[f];
    addEdge(a, b);
    addEdge(b, c);
    addEdge(c, a);
  }

  return { vertices, edges };
}

const geodesic = createGeodesicSphere(2);

const MEMBRANE_LAYERS = [
  { radiusMult: 1.03, thickness: 0.088, seed: 1.1, speedDir: 1.0, alpha: 0.82, harmonics: [3, 5, 7] },
  { radiusMult: 1.11, thickness: 0.096, seed: 2.7, speedDir: -0.85, alpha: 0.66, harmonics: [4, 6, 9] },
  { radiusMult: 1.18, thickness: 0.076, seed: 4.3, speedDir: 0.65, alpha: 0.52, harmonics: [2, 5, 8] },
];

const STATE_PRESETS = {
  idle: {
    coreRotSpeedY: 0.20,
    coreRotSpeedX: 0.08,
    coreRotSpeedZ: 0.04,
    hudSpeedOuter: 0.08,
    hudSpeedBlocks: -0.055,
    hudSpeedInner: 0.11,
    breathAmp: 0.018,
    breathFreq: 1.15,
    waveAmp: 0.042,
    waveSpeed: 0.78,
    waveFreqBoost: 1.0,
    waveTightness: 1.0,
    glowIntensity: 0.84,
    coreBrightness: 0.85,
    icyTint: 0.0,
    wispSpeed: 0.50,
    wispIntensity: 0.62,
    sweepAlpha: 0.0,
    sweepSpeed: 1.4,
    inwardRippleAlpha: 0.0,
    eqStrength: 0.12,
    speechDrive: 0.0,
    listenWaveDrive: 0.0,
  },
  listening: {
    coreRotSpeedY: 0.28,
    coreRotSpeedX: 0.10,
    coreRotSpeedZ: 0.05,
    hudSpeedOuter: 0.15,
    hudSpeedBlocks: -0.10,
    hudSpeedInner: 0.20,
    breathAmp: 0.015,
    breathFreq: 1.65,
    waveAmp: 0.048,
    waveSpeed: 1.22,
    waveFreqBoost: 1.18,
    waveTightness: 0.96,
    glowIntensity: 0.95,
    coreBrightness: 0.94,
    icyTint: 0.14,
    wispSpeed: 0.82,
    wispIntensity: 0.78,
    sweepAlpha: 0.35,
    sweepSpeed: 1.5,
    inwardRippleAlpha: 1.0,
    eqStrength: 0.52,
    speechDrive: 0.0,
    listenWaveDrive: 1.0,
  },
  thinking: {
    coreRotSpeedY: 0.84,
    coreRotSpeedX: 0.36,
    coreRotSpeedZ: 0.22,
    hudSpeedOuter: 0.62,
    hudSpeedBlocks: -0.48,
    hudSpeedInner: 0.82,
    breathAmp: 0.012,
    breathFreq: 2.3,
    waveAmp: 0.038,
    waveSpeed: 2.35,
    waveFreqBoost: 1.65,
    waveTightness: 0.935,
    glowIntensity: 1.12,
    coreBrightness: 1.15,
    icyTint: 0.72,
    wispSpeed: 1.95,
    wispIntensity: 1.12,
    sweepAlpha: 1.0,
    sweepSpeed: 2.35,
    inwardRippleAlpha: 0.0,
    eqStrength: 0.24,
    speechDrive: 0.0,
    listenWaveDrive: 0.0,
  },
  speaking: {
    coreRotSpeedY: 0.42,
    coreRotSpeedX: 0.15,
    coreRotSpeedZ: 0.08,
    hudSpeedOuter: 0.22,
    hudSpeedBlocks: -0.18,
    hudSpeedInner: 0.28,
    breathAmp: 0.022,
    breathFreq: 1.95,
    waveAmp: 0.072,
    waveSpeed: 1.78,
    waveFreqBoost: 1.22,
    waveTightness: 1.045,
    glowIntensity: 1.14,
    coreBrightness: 1.08,
    icyTint: 0.24,
    wispSpeed: 1.22,
    wispIntensity: 0.98,
    sweepAlpha: 0.0,
    sweepSpeed: 1.4,
    inwardRippleAlpha: 0.0,
    eqStrength: 1.0,
    speechDrive: 1.0,
    listenWaveDrive: 0.0,
  },
};

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

export function JarvisRing({
  size = 'lg',
  liveState = 'disconnected',
  isSpeaking = false,
  isThinking = false,
  persona = 'jarvis',
  getOutputLevel,
  getInputLevel,
  onClick,
  title,
}: JarvisRingProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    let animId = 0;
    const isSm = size === 'sm';
    const dim = isSm ? 54 : 280;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = dim * dpr;
    canvas.height = dim * dpr;
    canvas.style.width = `${dim}px`;
    canvas.style.height = `${dim}px`;

    const cx = dim * 0.5;
    const cy = dim * 0.5;
    const baseRadius = isSm ? dim * 0.40 : dim * 0.32;

    const projectedVerts = new Array(geodesic.vertices.length);
    const inwardRipples = [0, 0.333, 0.666];

    let coreAngleX = 0.25;
    let coreAngleY = 0;
    let coreAngleZ = 0;
    let hudAngleOuter = 0;
    let hudAngleBlocks = 0;
    let hudAngleInner = 0;
    let sweepAngle = 0;
    let waveTime = 0;
    let wispTime = 0;

    const current = { ...STATE_PRESETS.idle };
    const speechSim = {
      envelope: 0,
      bands: new Float32Array(32),
      listenBands: new Float32Array(32),
    };

    function cyanRGBA(rBase: number, gBase: number, bBase: number, alpha: number) {
      const icy = current.icyTint;
      let r = Math.round(lerp(rBase, Math.min(255, rBase + 68), icy));
      let g = Math.round(lerp(gBase, Math.min(255, gBase + 26), icy));
      let b = Math.round(lerp(bBase, 255, icy * 0.78));
      if (persona === 'friday') {
        const nr = Math.min(255, Math.round(b * 1.04));
        const ng = Math.round(r * 0.62);
        const nb = Math.round(g * 0.34);
        r = nr;
        g = ng;
        b = nb;
      } else if (persona === 'ultron') {
        const nr = Math.min(255, Math.round(b * 1.04));
        const ng = Math.round(g * 0.72);
        const nb = Math.round(r * 0.25);
        r = nr;
        g = ng;
        b = nb;
      } else if (persona === 'edith') {
        const nr = Math.round(r * 0.36);
        const ng = Math.min(255, Math.round(b * 0.96));
        const nb = Math.round(g * 0.68);
        r = nr;
        g = ng;
        b = nb;
      }
      const clampedAlpha = Math.max(0, Math.min(1, alpha));
      return `rgba(${r}, ${g}, ${b}, ${clampedAlpha.toFixed(3)})`;
    }

    function computeMembraneRadius(angle: number, layer: typeof MEMBRANE_LAYERS[0], baseR: number, energyPulse: number, time: number) {
      const [h1, h2, h3] = layer.harmonics;
      const t = waveTime * layer.speedDir;
      const freqScale = current.waveFreqBoost;
      const amp = current.waveAmp * (1 + energyPulse * 1.4);

      const w1 = Math.sin(angle * h1 + t * 1.4 + layer.seed);
      const w2 = Math.cos(angle * h2 - t * 2.1 + layer.seed * 1.7) * 0.55;
      const w3 = Math.sin(angle * h3 + t * 2.8 * freqScale - layer.seed) * 0.32;

      const fluidMod = current.listenWaveDrive * 0.22 * Math.sin(angle * 7 + time * 6.0 + layer.seed) * 0.014;
      const expansion = 1 + energyPulse * 0.092;
      return baseR * layer.radiusMult * current.waveTightness * expansion * (1 + (w1 + w2 + w3) * amp + fluidMod);
    }

    let lastTime = performance.now();

    const render = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const time = now * 0.001;

      // Determine state key
      let activeState: keyof typeof STATE_PRESETS = 'idle';
      if (isThinking) activeState = 'thinking';
      else if (isSpeaking) activeState = 'speaking';
      else if (liveState === 'connected') activeState = 'listening';

      const target = STATE_PRESETS[activeState];
      const smoothFactor = 1 - Math.exp(-dt * 4.2);

      for (const key in target) {
        const k = key as keyof typeof target;
        if (typeof target[k] === 'number') {
          current[k] = lerp(current[k], target[k], smoothFactor);
        }
      }

      // Simulated voice / audio cadence
      const phrase = 0.5 + 0.5 * Math.sin(time * 0.95 + Math.sin(time * 0.42) * 1.4);
      const syllable = 0.5 + 0.5 * Math.sin(time * 5.2 + Math.cos(time * 2.1) * 1.2);
      const inflection = 0.5 + 0.5 * Math.sin(time * 2.75);
      const targetEnv = Math.pow(phrase, 0.7) * (0.28 + 0.72 * syllable * (0.65 + 0.35 * inflection));
      const smooth = 1 - Math.exp(-dt * 8.5);
      speechSim.envelope = lerp(speechSim.envelope, targetEnv, smooth);

      for (let i = 0; i < 32; i++) {
        const theta = (i / 32) * Math.PI * 2;
        const waveA = 0.5 + 0.5 * Math.sin(theta * 3 + time * 4.4);
        const waveB = 0.5 + 0.5 * Math.cos(theta * 5 - time * 3.1);
        speechSim.bands[i] = lerp(speechSim.bands[i], speechSim.envelope * (0.32 + 0.68 * (waveA * 0.6 + waveB * 0.4)), smooth);
        speechSim.listenBands[i] = lerp(speechSim.listenBands[i], 0.25 + 0.28 * (0.5 + 0.5 * Math.sin(theta * 2 - time * 2.6)) * (0.6 + 0.4 * Math.sin(time * 1.5 + theta)), smooth);
      }

      let energyPulse = 0;
      const micLvl = getInputLevel ? getInputLevel() : 0;
      const outLvl = getOutputLevel ? getOutputLevel() : 0;
      if (outLvl > 0.05 || isSpeaking) {
        energyPulse = Math.max(outLvl, speechSim.envelope * current.speechDrive);
      } else if (micLvl > 0.05) {
        energyPulse = micLvl;
      } else if (current.speechDrive > 0.02) {
        energyPulse = speechSim.envelope * current.speechDrive;
      } else {
        energyPulse = (0.5 + 0.5 * Math.sin(time * current.breathFreq)) * 0.24;
      }

      coreAngleY += dt * current.coreRotSpeedY;
      coreAngleX += dt * current.coreRotSpeedX;
      coreAngleZ += dt * current.coreRotSpeedZ;
      hudAngleOuter += dt * current.hudSpeedOuter;
      hudAngleBlocks += dt * current.hudSpeedBlocks;
      hudAngleInner += dt * current.hudSpeedInner;
      sweepAngle = (sweepAngle + dt * current.sweepSpeed) % (Math.PI * 2);
      waveTime += dt * current.waveSpeed;
      wispTime += dt * current.wispSpeed;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, dim, dim);

      const breath = 1 + Math.sin(time * current.breathFreq) * current.breathAmp;
      const dynamicR = baseRadius * breath;

      // 1. Ambient Radial Deep-Teal Bloom
      const glowR = dynamicR * (1.88 + energyPulse * 0.16);
      const grad = ctx.createRadialGradient(cx, cy, dynamicR * 0.08, cx, cy, glowR);
      const intensity = current.glowIntensity * (0.92 + energyPulse * 0.24);
      grad.addColorStop(0.0, cyanRGBA(22, 168, 188, 0.28 * intensity));
      grad.addColorStop(0.32, cyanRGBA(12, 112, 130, 0.20 * intensity));
      grad.addColorStop(0.62, cyanRGBA(6, 58, 72, 0.10 * intensity));
      grad.addColorStop(0.85, cyanRGBA(3, 28, 38, 0.035 * intensity));
      grad.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, glowR, 0, Math.PI * 2);
      ctx.fill();

      // 2. Listening Inward Concentric Ripples
      if (current.inwardRippleAlpha > 0.01) {
        for (let i = 0; i < inwardRipples.length; i++) {
          inwardRipples[i] += dt * (0.38 + energyPulse * 0.42);
          if (inwardRipples[i] >= 1) inwardRipples[i] -= 1;
          const p = inwardRipples[i];
          const r = lerp(dynamicR * 1.46, dynamicR * 0.56, p);
          const fade = Math.sin(p * Math.PI);
          const alpha = fade * 0.30 * current.inwardRippleAlpha * (0.85 + energyPulse * 0.65);
          ctx.strokeStyle = cyanRGBA(94, 242, 255, alpha);
          ctx.lineWidth = isSm ? 0.7 : 1.15 + (1 - p) * 0.9;
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // 3. Concentric Counter-Rotating Holographic HUD Rings & 3-Section Equalizer Dial
      const innerRingR = dynamicR * 0.54;
      const dashedRingR = dynamicR * 0.625;
      const blockInnerR = dynamicR * 0.70;
      const blockOuterR = dynamicR * 0.85;
      const outerHairlineR = dynamicR * 0.915;

      ctx.strokeStyle = cyanRGBA(28, 182, 202, 0.36);
      ctx.lineWidth = isSm ? 0.6 : 1;
      ctx.beginPath();
      ctx.arc(cx, cy, innerRingR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(hudAngleInner);
      ctx.strokeStyle = cyanRGBA(56, 218, 236, 0.42);
      ctx.lineWidth = isSm ? 0.7 : 1.25;
      ctx.setLineDash([dynamicR * 0.09, dynamicR * 0.045, dynamicR * 0.025, dynamicR * 0.045]);
      ctx.beginPath();
      ctx.arc(0, 0, dashedRingR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = cyanRGBA(94, 242, 255, 0.28);
      ctx.lineWidth = isSm ? 1.0 : 2.0;
      for (let k = 0; k < 3; k++) {
        const start = k * ((Math.PI * 2) / 3) + 0.18;
        ctx.beginPath();
        ctx.arc(0, 0, dashedRingR - dynamicR * 0.032, start, start + 0.62);
        ctx.stroke();
      }
      ctx.restore();

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(hudAngleBlocks);
      const totalSlots = 60;
      const segmentCount = 3;
      const slotsPerSeg = totalSlots / segmentCount;
      const gapSlots = 2;
      const angleStep = (Math.PI * 2) / totalSlots;
      const blockArcWidth = angleStep * 0.68;

      for (let i = 0; i < totalSlots; i++) {
        const slotInSeg = i % slotsPerSeg;
        if (slotInSeg < gapSlots) continue;
        const theta = i * angleStep;
        const bandIdx = Math.floor((i / totalSlots) * 32) % 32;

        let bandVal = 0.16 + 0.10 * Math.sin(theta * 3 + time * 1.8);
        if (current.speechDrive > 0.02 || current.listenWaveDrive > 0.02) {
          bandVal = speechSim.bands[bandIdx] * current.speechDrive + speechSim.listenBands[bandIdx] * current.listenWaveDrive + bandVal * Math.max(0, 1 - current.speechDrive - current.listenWaveDrive);
        }

        let sweepBoost = 0;
        if (current.sweepAlpha > 0.01) {
          const worldTheta = (theta + hudAngleBlocks) % (Math.PI * 2);
          let diff = (sweepAngle - worldTheta) % (Math.PI * 2);
          if (diff < 0) diff += Math.PI * 2;
          const tailLen = 1.45;
          if (diff < tailLen) sweepBoost = Math.pow(1 - diff / tailLen, 2.0) * current.sweepAlpha;
        }

        const eqExtend = bandVal * current.eqStrength * dynamicR * 0.095;
        const rIn = blockInnerR - eqExtend * 0.14;
        const rOut = blockOuterR + eqExtend + sweepBoost * dynamicR * 0.022;
        const blockAlpha = 0.24 + bandVal * current.eqStrength * 0.36 + sweepBoost * 0.44;

        ctx.beginPath();
        ctx.arc(0, 0, rOut, theta - blockArcWidth * 0.5, theta + blockArcWidth * 0.5);
        ctx.arc(0, 0, rIn, theta + blockArcWidth * 0.5, theta - blockArcWidth * 0.5, true);
        ctx.closePath();
        ctx.fillStyle = cyanRGBA(24, 180, 208, Math.min(0.88, blockAlpha));
        ctx.fill();

        const capStrength = Math.max(sweepBoost, bandVal * current.eqStrength * 0.85);
        if (capStrength > 0.22) {
          ctx.strokeStyle = cyanRGBA(126, 248, 255, Math.min(0.92, capStrength * 0.85));
          ctx.lineWidth = isSm ? 0.6 : 1.1;
          ctx.beginPath();
          ctx.arc(0, 0, rOut, theta - blockArcWidth * 0.46, theta + blockArcWidth * 0.46);
          ctx.stroke();
        }
      }

      ctx.strokeStyle = cyanRGBA(34, 196, 216, 0.28);
      ctx.lineWidth = isSm ? 0.6 : 1;
      for (let seg = 0; seg < segmentCount; seg++) {
        const startA = (seg * slotsPerSeg + gapSlots - 0.35) * angleStep;
        const endA = ((seg + 1) * slotsPerSeg - 0.65) * angleStep;
        ctx.beginPath();
        ctx.arc(0, 0, blockInnerR - dynamicR * 0.015, startA, endA);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, blockOuterR + dynamicR * 0.018, startA, endA);
        ctx.stroke();
      }
      ctx.restore();

      if (current.sweepAlpha > 0.02) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.globalCompositeOperation = 'lighter';
        const steps = 16;
        const arcSpan = 1.25;
        for (let s = 0; s < steps; s++) {
          const t0 = s / steps;
          const t1 = (s + 1) / steps;
          const a0 = sweepAngle - arcSpan * (1 - t0);
          const a1 = sweepAngle - arcSpan * (1 - t1);
          ctx.strokeStyle = cyanRGBA(110, 248, 255, Math.pow(t1, 2.2) * 0.42 * current.sweepAlpha);
          ctx.lineWidth = isSm ? 1.2 : 2.2;
          ctx.beginPath();
          ctx.arc(0, 0, outerHairlineR, a0, a1);
          ctx.stroke();
        }
        ctx.restore();
      }

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(hudAngleOuter);
      ctx.strokeStyle = cyanRGBA(56, 220, 238, 0.28 + energyPulse * 0.14);
      ctx.lineWidth = isSm ? 0.5 : 0.9;
      ctx.beginPath();
      ctx.arc(0, 0, outerHairlineR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = cyanRGBA(94, 242, 255, 0.34);
      ctx.lineWidth = isSm ? 0.5 : 0.9;
      const tickCount = 36;
      for (let t = 0; t < tickCount; t++) {
        const a = (t / tickCount) * Math.PI * 2;
        const isMajor = t % 9 === 0;
        const len = isMajor ? dynamicR * 0.032 : dynamicR * 0.014;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * outerHairlineR, Math.sin(a) * outerHairlineR);
        ctx.lineTo(Math.cos(a) * (outerHairlineR + len), Math.sin(a) * (outerHairlineR + len));
        ctx.stroke();
      }
      ctx.restore();

      // 4. 3D Projected Subdivided Geodesic Wireframe Sphere + Volumetric Mist Wisps
      const coreRadius = dynamicR * 0.445;
      const cosY = Math.cos(coreAngleY);
      const sinY = Math.sin(coreAngleY);
      const cosX = Math.cos(coreAngleX);
      const sinX = Math.sin(coreAngleX);
      const cosZ = Math.cos(coreAngleZ);
      const sinZ = Math.sin(coreAngleZ);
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
        projectedVerts[i] = {
          x: cx + x3 * coreRadius * perspective,
          y: cy + y3 * coreRadius * perspective,
          z: z2,
        };
      }

      const bright = current.coreBrightness * (0.94 + energyPulse * 0.30);
      const coreBreathe = 0.94 + 0.06 * Math.sin(time * current.breathFreq);
      const innerGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreRadius * 1.12);
      innerGrad.addColorStop(0.0, cyanRGBA(56, 224, 240, 0.28 * bright * coreBreathe));
      innerGrad.addColorStop(0.55, cyanRGBA(16, 136, 154, 0.18 * bright));
      innerGrad.addColorStop(0.88, cyanRGBA(48, 222, 240, 0.22 * bright));
      innerGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = innerGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, coreRadius * 1.12, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, coreRadius * 0.99, 0, Math.PI * 2);
      ctx.clip();
      ctx.globalCompositeOperation = 'lighter';
      for (let w = 0; w < 3; w++) {
        const angle = wispTime * (0.52 + w * 0.20) * (w % 2 === 0 ? 1 : -1) + w * 2.1;
        const orbitR = coreRadius * (0.28 + 0.12 * Math.sin(wispTime * 0.65 + w));
        const wx = cx + Math.cos(angle) * orbitR;
        const wy = cy + Math.sin(angle * 0.85) * orbitR;
        const wRadius = coreRadius * (0.58 + 0.12 * Math.cos(wispTime * 0.55 + w));
        const wGrad = ctx.createRadialGradient(wx, wy, 0, wx, wy, wRadius);
        const wAlpha = (0.14 + energyPulse * 0.12) * current.wispIntensity;
        wGrad.addColorStop(0.0, cyanRGBA(120, 248, 255, wAlpha));
        wGrad.addColorStop(0.5, cyanRGBA(24, 184, 206, wAlpha * 0.45));
        wGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = wGrad;
        ctx.beginPath();
        ctx.arc(wx, wy, wRadius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Depth-shaded glowing wireframe edges ONLY (zero vertex dots, zero sparks)
      ctx.lineCap = 'round';
      for (let i = 0; i < geodesic.edges.length; i++) {
        const [a, b] = geodesic.edges[i];
        const pa = projectedVerts[a];
        const pb = projectedVerts[b];
        const avgZ = (pa.z + pb.z) * 0.5;
        const depth = (avgZ + 1) * 0.5;
        const edgeAlpha = (0.11 + depth * 0.50) * Math.min(1.28, bright);
        ctx.strokeStyle = depth > 0.52
          ? cyanRGBA(78, 236, 250, edgeAlpha)
          : cyanRGBA(16, 130, 148, edgeAlpha);
        ctx.lineWidth = isSm ? 0.45 : 0.6 + depth * 0.72;
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.stroke();
      }

      ctx.strokeStyle = cyanRGBA(92, 242, 254, 0.36 * bright);
      ctx.lineWidth = isSm ? 0.75 : 1.25;
      ctx.beginPath();
      ctx.arc(cx, cy, coreRadius * 1.015, 0, Math.PI * 2);
      ctx.stroke();

      // 5. 3 Overlapping Organic Undulating Energy Membranes
      const samples = 144;
      const twoPi = Math.PI * 2;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      for (let l = 0; l < MEMBRANE_LAYERS.length; l++) {
        const layer = MEMBRANE_LAYERS[l];
        const outerPts = new Array(samples);
        const innerPts = new Array(samples);
        const midPtsA = new Array(samples);
        const midPtsB = new Array(samples);
        const thickPx = dynamicR * layer.thickness * (1 + energyPulse * 0.30);

        for (let i = 0; i < samples; i++) {
          const angle = (i / samples) * twoPi;
          const rOuter = computeMembraneRadius(angle, layer, dynamicR, energyPulse, time);
          const localThick = thickPx * (0.72 + 0.28 * Math.sin(angle * 3 - waveTime * 1.2 + l));
          const rInner = rOuter - localThick;
          const rMidA = rOuter - localThick * 0.34;
          const rMidB = rOuter - localThick * 0.68;

          const cosA = Math.cos(angle);
          const sinA = Math.sin(angle);
          outerPts[i] = { x: cx + cosA * rOuter, y: cy + sinA * rOuter };
          innerPts[i] = { x: cx + cosA * rInner, y: cy + sinA * rInner };
          midPtsA[i] = { x: cx + cosA * rMidA, y: cy + sinA * rMidA };
          midPtsB[i] = { x: cx + cosA * rMidB, y: cy + sinA * rMidB };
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

        const fillAlpha = (0.095 + energyPulse * 0.055) * layer.alpha;
        ctx.fillStyle = cyanRGBA(20, 182, 202, fillAlpha);
        ctx.fill('evenodd');

        ctx.beginPath();
        for (let i = 0; i <= samples; i++) {
          const p = outerPts[i % samples];
          if (i === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.closePath();

        ctx.strokeStyle = cyanRGBA(24, 194, 212, (0.24 + energyPulse * 0.16) * layer.alpha);
        ctx.lineWidth = isSm ? 2.0 : 4.6 + energyPulse * 2.2;
        ctx.stroke();

        ctx.strokeStyle = cyanRGBA(128, 248, 255, (0.60 + energyPulse * 0.26) * layer.alpha);
        ctx.lineWidth = isSm ? 0.75 : 1.25;
        ctx.stroke();

        ctx.beginPath();
        for (let i = 0; i <= samples; i++) {
          const p = midPtsA[i % samples];
          if (i === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.closePath();
        ctx.strokeStyle = cyanRGBA(68, 224, 240, (0.20 + energyPulse * 0.12) * layer.alpha);
        ctx.lineWidth = isSm ? 0.5 : 0.9;
        ctx.stroke();

        ctx.beginPath();
        for (let i = 0; i <= samples; i++) {
          const p = midPtsB[i % samples];
          if (i === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.closePath();
        ctx.strokeStyle = cyanRGBA(40, 198, 216, (0.14 + energyPulse * 0.08) * layer.alpha);
        ctx.lineWidth = isSm ? 0.4 : 0.75;
        ctx.stroke();

        ctx.beginPath();
        for (let i = 0; i <= samples; i++) {
          const p = innerPts[i % samples];
          if (i === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.closePath();
        ctx.strokeStyle = cyanRGBA(34, 198, 214, 0.24 * layer.alpha);
        ctx.lineWidth = isSm ? 0.5 : 0.85;
        ctx.stroke();
      }
      ctx.restore();

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(animId);
    };
  }, [size, isThinking, isSpeaking, liveState, persona]);

  return (
    <button
      type="button"
      onClick={onClick}
      title={title || 'J.A.R.V.I.S. Neural Core'}
      className={`group relative flex items-center justify-center rounded-full bg-transparent p-0 border-0 outline-none cursor-pointer ${
        size === 'sm' ? 'h-14 w-14' : 'h-72 w-72'
      }`}
    >
      <canvas ref={canvasRef} className="rounded-full bg-transparent pointer-events-none" />
    </button>
  );
}

/**
 * Shared canvas renderer for the miniature J.A.R.V.I.S. geodesic + plasma orb
 * so the flying writing/drawing companion matches the top-docked JarvisRing identically.
 */
export function drawJarvisCoreOrb(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  dynamicR: number,
  timeSec: number,
  alpha = 1
) {
  if (alpha <= 0.01) return;

  const cyan = (r: number, g: number, b: number, a: number) =>
    `rgba(${r}, ${g}, ${b}, ${a * alpha})`;

  const energyPulse = 0.25 + 0.15 * Math.sin(timeSec * 2.2);
  const coreRadius = dynamicR * 0.445;

  const angleY = timeSec * 0.45;
  const angleX = 0.25 + timeSec * 0.18;
  const angleZ = timeSec * 0.11;

  const cosY = Math.cos(angleY);
  const sinY = Math.sin(angleY);
  const cosX = Math.cos(angleX);
  const sinX = Math.sin(angleX);
  const cosZ = Math.cos(angleZ);
  const sinZ = Math.sin(angleZ);
  const fov = 3.2;

  ctx.save();

  // 1. Subtle outer cyan halo
  const halo = ctx.createRadialGradient(cx, cy, coreRadius * 0.2, cx, cy, dynamicR * 1.45);
  halo.addColorStop(0, cyan(72, 232, 248, 0.22));
  halo.addColorStop(0.55, cyan(32, 184, 208, 0.08));
  halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, dynamicR * 1.45, 0, Math.PI * 2);
  ctx.fill();

  // 2. Outer hairline ring
  ctx.strokeStyle = cyan(56, 220, 238, 0.34 + energyPulse * 0.12);
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.arc(cx, cy, dynamicR * 1.15, 0, Math.PI * 2);
  ctx.stroke();

  // 3. 3D Geodesic Wireframe Icosahedron Core
  const projectedVerts = new Array(geodesic.vertices.length);
  for (let i = 0; i < geodesic.vertices.length; i++) {
    const [vx, vy, vz] = geodesic.vertices[i];
    const x1 = vx * cosY - vz * sinY;
    const z1 = vx * sinY + vz * cosY;
    const y2 = vy * cosX - z1 * sinX;
    const z2 = vy * sinX + z1 * cosX;
    const x3 = x1 * cosZ - y2 * sinZ;
    const y3 = x1 * sinZ + y2 * cosZ;
    const perspective = fov / (fov - z2);
    projectedVerts[i] = {
      x: cx + x3 * coreRadius * perspective,
      y: cy + y3 * coreRadius * perspective,
      z: z2,
    };
  }

  // Inner volumetric core mist
  const innerGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreRadius * 1.12);
  innerGrad.addColorStop(0, cyan(56, 224, 240, 0.32));
  innerGrad.addColorStop(0.6, cyan(16, 136, 154, 0.18));
  innerGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = innerGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, coreRadius * 1.12, 0, Math.PI * 2);
  ctx.fill();

  // Geodesic wireframe edges
  ctx.lineCap = 'round';
  for (let i = 0; i < geodesic.edges.length; i++) {
    const [a, b] = geodesic.edges[i];
    const pa = projectedVerts[a];
    const pb = projectedVerts[b];
    const depth = ((pa.z + pb.z) * 0.5 + 1) * 0.5;
    const edgeAlpha = 0.14 + depth * 0.55;
    ctx.strokeStyle = depth > 0.52 ? cyan(88, 240, 255, edgeAlpha) : cyan(18, 136, 154, edgeAlpha);
    ctx.lineWidth = 0.55;
    ctx.beginPath();
    ctx.moveTo(pa.x, pa.y);
    ctx.lineTo(pb.x, pb.y);
    ctx.stroke();
  }

  ctx.strokeStyle = cyan(92, 242, 254, 0.38);
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.arc(cx, cy, coreRadius * 1.015, 0, Math.PI * 2);
  ctx.stroke();

  // 4. 3 Overlapping Organic Undulating Energy Membranes
  const samples = 72;
  const twoPi = Math.PI * 2;
  const waveTime = timeSec * 1.45;
  ctx.globalCompositeOperation = 'lighter';

  for (let l = 0; l < MEMBRANE_LAYERS.length; l++) {
    const layer = MEMBRANE_LAYERS[l];
    const outerPts = new Array(samples);
    const innerPts = new Array(samples);
    const thickPx = dynamicR * layer.thickness * (1 + energyPulse * 0.25);

    for (let i = 0; i < samples; i++) {
      const angle = (i / samples) * twoPi;
      let wave = 0;
      for (let h = 0; h < layer.harmonics.length; h++) {
        const freq = layer.harmonics[h];
        const phase = waveTime * layer.speedDir * (1.0 + h * 0.35) + layer.seed * (h + 1);
        wave += Math.sin(angle * freq + phase) / (1 + h * 0.6);
      }
      const rOuter = dynamicR * layer.radiusMult + dynamicR * 0.048 * wave;
      const localThick = thickPx * (0.72 + 0.28 * Math.sin(angle * 3 - waveTime * 1.2 + l));
      const rInner = rOuter - localThick;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      outerPts[i] = { x: cx + cosA * rOuter, y: cy + sinA * rOuter };
      innerPts[i] = { x: cx + cosA * rInner, y: cy + sinA * rInner };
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
    ctx.fillStyle = cyan(20, 182, 202, 0.1 * layer.alpha);
    ctx.fill('evenodd');

    ctx.beginPath();
    for (let i = 0; i <= samples; i++) {
      const p = outerPts[i % samples];
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.closePath();
    ctx.strokeStyle = cyan(128, 248, 255, (0.62 + energyPulse * 0.24) * layer.alpha);
    ctx.lineWidth = 0.85;
    ctx.stroke();
  }

  ctx.restore();
}
