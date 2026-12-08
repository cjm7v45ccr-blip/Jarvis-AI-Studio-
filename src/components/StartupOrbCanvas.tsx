import { useEffect, useRef } from 'react';

interface StartupOrbCanvasProps {
  size?: number;
  accentHex?: string;
  secondaryHex?: string;
  progress?: number;
  isSpeaking?: boolean;
  getAudioLevel?: () => number;
}

const MEMBRANE_LAYERS = [
  { radiusMult: 1.03, thickness: 0.088, seed: 1.1, speedDir: 1.0, alpha: 0.85, harmonics: [3, 5, 7] },
  { radiusMult: 1.11, thickness: 0.096, seed: 2.7, speedDir: -0.85, alpha: 0.68, harmonics: [4, 6, 9] },
  { radiusMult: 1.19, thickness: 0.074, seed: 4.3, speedDir: 0.65, alpha: 0.54, harmonics: [2, 5, 8] },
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

function normalizeVec3(v: [number, number, number]): [number, number, number] {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

function createGeodesicSphere(subdivisions: number) {
  const phi = (1 + Math.sqrt(5)) / 2;
  const vertices: Array<[number, number, number]> = (
    [
      [-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0],
      [0, -1, phi], [0, 1, phi], [0, -1, -phi], [0, 1, -phi],
      [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1],
    ] as Array<[number, number, number]>
  ).map(normalizeVec3);

  let faces: Array<[number, number, number]> = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];

  for (let s = 0; s < subdivisions; s++) {
    const midCache = new Map<string, number>();
    const nextFaces: Array<[number, number, number]> = [];
    const getMidpoint = (i1: number, i2: number) => {
      const key = i1 < i2 ? `${i1}_${i2}` : `${i2}_${i1}`;
      const hit = midCache.get(key);
      if (hit !== undefined) return hit;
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
    };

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
  const edges: Array<[number, number]> = [];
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

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function StartupOrbCanvas({
  size,
  accentHex = '#38d9f5',
  secondaryHex = '#0ea5e9',
  progress = 60,
  isSpeaking = false,
  getAudioLevel,
}: StartupOrbCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dynamicRef = useRef({
    accentRgb: hexToRgb(accentHex),
    secondaryRgb: hexToRgb(secondaryHex),
    progress,
    isSpeaking,
    getAudioLevel,
  });

  dynamicRef.current = {
    accentRgb: hexToRgb(accentHex),
    secondaryRgb: hexToRgb(secondaryHex),
    progress,
    isSpeaking,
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
    let cy = size ? height * 0.5 : height * 0.45;
    let baseRadius = size
      ? size * 0.34
      : Math.max(96, Math.min(Math.min(width, height) * 0.25, 224));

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
      cy = size ? height * 0.5 : height * (height < 640 ? 0.41 : 0.45);
      baseRadius = size
        ? size * 0.34
        : Math.max(96, Math.min(Math.min(width, height) * 0.25, 224));
    };
    resize();
    if (!size) window.addEventListener('resize', resize);

    const pointer = { targetX: 0, targetY: 0, x: 0, y: 0 };
    const onMove = (e: MouseEvent) => {
      pointer.targetX = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      pointer.targetY = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
    };
    window.addEventListener('mousemove', onMove);

    const geodesic = createGeodesicSphere(2);
    const projectedVerts: Array<{ x: number; y: number; z: number }> = new Array(geodesic.vertices.length);

    // Subtle orbiting micro-particles around the reactor
    const particles = Array.from({ length: 48 }, (_, i) => ({
      angle: (i / 48) * Math.PI * 2 + Math.random() * 0.4,
      radiusFactor: 0.96 + Math.random() * 0.58,
      speed: (0.14 + Math.random() * 0.28) * (i % 2 === 0 ? 1 : -1),
      size: 0.9 + Math.random() * 1.5,
      phase: Math.random() * Math.PI * 2,
    }));

    // Expanding shockwave pulses on ignition milestones & strong vocal peaks
    const pulses: Array<{ radius: number; alpha: number; speed: number }> = [
      { radius: 0.42, alpha: 0.72, speed: 1.25 },
    ];
    let lastMilestone = 0;
    let lastVocalPulseAt = 0;

    let coreAngleX = 0.25;
    let coreAngleY = 0;
    let coreAngleZ = 0;
    let hudAngleOuter = 0;
    let hudAngleBlocks = 0;
    let hudAngleInner = 0;
    let hudAngleGyro = 0;
    let sweepAngle = 0;
    let waveTime = 0;
    let wispTime = 0;
    let smoothedAudio = 0;
    let ignitionScale = 0.62;
    let lastTime = performance.now();
    let rafId = 0;

    const tintRGBA = (
      base: [number, number, number],
      hotMix: number,
      alpha: number
    ) => {
      const r = Math.round(lerp(base[0], 255, hotMix));
      const g = Math.round(lerp(base[1], 255, hotMix));
      const b = Math.round(lerp(base[2], 255, hotMix));
      return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
    };

    const mixRgb = (
      a: [number, number, number],
      b: [number, number, number],
      t: number
    ): [number, number, number] => [
      lerp(a[0], b[0], t),
      lerp(a[1], b[1], t),
      lerp(a[2], b[2], t),
    ];

    const animate = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const time = now * 0.001;

      const { accentRgb, secondaryRgb, progress: curProgress, isSpeaking: speaking, getAudioLevel: readLevel } =
        dynamicRef.current;

      const rawAudio = readLevel ? readLevel() : 0;
      const syllableBurst =
        0.5 + 0.5 * Math.sin(time * 4.3 + Math.sin(time * 1.9) * 1.8);
      const fallbackCadence = speaking
        ? (0.2 + 0.28 * syllableBurst) +
          0.22 * Math.abs(Math.sin(time * 10.4 + Math.cos(time * 3.1))) +
          0.1 * Math.abs(Math.sin(time * 19.7))
        : 0;
      const targetAudio = Math.min(1, Math.max(rawAudio * 1.45, fallbackCadence));
      const audioSmooth = targetAudio > smoothedAudio ? 1 - Math.exp(-dt * 18) : 1 - Math.exp(-dt * 7);
      smoothedAudio = lerp(smoothedAudio, targetAudio, audioSmooth);

      // Smooth spring-like ignition scale-in on mount
      ignitionScale = lerp(ignitionScale, 1, 1 - Math.exp(-dt * 4.2));

      // Trigger shockwave pulses on boot milestones (35%, 70%, 100%)
      const milestone = curProgress >= 98 ? 3 : curProgress >= 68 ? 2 : curProgress >= 34 ? 1 : 0;
      if (milestone > lastMilestone) {
        lastMilestone = milestone;
        pulses.push({ radius: 0.48, alpha: 0.65, speed: 1.45 });
      }
      if (smoothedAudio > 0.42 && now - lastVocalPulseAt > 420) {
        lastVocalPulseAt = now;
        pulses.push({ radius: 0.56, alpha: 0.36 + smoothedAudio * 0.26, speed: 1.15 });
      }

      const ptrSmooth = 1 - Math.exp(-dt * 6);
      pointer.x = lerp(pointer.x, pointer.targetX, ptrSmooth);
      pointer.y = lerp(pointer.y, pointer.targetY, ptrSmooth);

      const spinBoost = 1 + smoothedAudio * 1.35 + (curProgress < 95 ? 0.35 : 0);
      const energyPulse =
        (0.5 + 0.5 * Math.sin(time * 2.2)) * 0.28 + smoothedAudio * 0.85;

      coreAngleY += dt * 0.72 * spinBoost;
      coreAngleX += dt * 0.3 * spinBoost;
      coreAngleZ += dt * 0.18 * spinBoost;
      hudAngleOuter += dt * 0.42 * (1 + smoothedAudio * 0.6);
      hudAngleBlocks += dt * -0.34 * (1 + smoothedAudio * 0.8);
      hudAngleInner += dt * 0.66 * (1 + smoothedAudio * 0.7);
      hudAngleGyro += dt * -0.22;
      sweepAngle = (sweepAngle + dt * (2.3 + smoothedAudio * 1.4)) % (Math.PI * 2);
      waveTime += dt * (1.95 + smoothedAudio * 1.6);
      wispTime += dt * (1.55 + smoothedAudio * 1.2);

      // Deep obsidian backdrop
      ctx.fillStyle = '#03060B';
      ctx.fillRect(0, 0, width, height);

      const breath = 1 + Math.sin(time * 2.1) * 0.015 + smoothedAudio * 0.055;
      const dynamicR = baseRadius * ignitionScale * breath;
      const pxShift = pointer.x * 8;
      const pyShift = pointer.y * 8;

      const deepRgb = mixRgb(secondaryRgb, [4, 12, 22], 0.45);

      // 1. Ambient Reactor Bloom
      const gx = cx + pxShift * 0.35;
      const gy = cy + pyShift * 0.35;
      const glowR = dynamicR * (2.05 + energyPulse * 0.28);
      const grad = ctx.createRadialGradient(gx, gy, dynamicR * 0.06, gx, gy, glowR);
      const intensity = 1.05 + energyPulse * 0.45;
      grad.addColorStop(0.0, tintRGBA(accentRgb, 0.2, 0.3 * intensity));
      grad.addColorStop(0.32, tintRGBA(secondaryRgb, 0.05, 0.19 * intensity));
      grad.addColorStop(0.64, tintRGBA(deepRgb, 0, 0.095 * intensity));
      grad.addColorStop(1.0, 'rgba(3, 6, 11, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(gx, gy, glowR, 0, Math.PI * 2);
      ctx.fill();

      // 1b. Expanding Ignition / Vocal Shockwave Pulses
      for (let i = pulses.length - 1; i >= 0; i--) {
        const p = pulses[i];
        p.radius += dt * p.speed;
        p.alpha -= dt * 0.65;
        if (p.alpha <= 0.01) {
          pulses.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.strokeStyle = tintRGBA(accentRgb, 0.45, p.alpha);
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(gx, gy, dynamicR * p.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 1c. Orbiting Holographic Micro-Particles
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < particles.length; i++) {
        const pt = particles[i];
        pt.angle += dt * pt.speed * (1 + smoothedAudio * 1.1);
        const r = dynamicR * (pt.radiusFactor + Math.sin(time * 1.4 + pt.phase) * 0.04 + smoothedAudio * 0.07);
        const px = gx + Math.cos(pt.angle) * r;
        const py = gy + Math.sin(pt.angle) * r;
        const pAlpha = 0.18 + 0.34 * (0.5 + 0.5 * Math.sin(time * 2.5 + pt.phase)) + smoothedAudio * 0.25;
        ctx.fillStyle = tintRGBA(accentRgb, 0.5, Math.min(0.85, pAlpha));
        ctx.beginPath();
        ctx.arc(px, py, pt.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // 2. Concentric Stark HUD Calibration Rings
      const hx = cx + pxShift * 0.65;
      const hy = cy + pyShift * 0.65;
      const innerRingR = dynamicR * 0.54;
      const dashedRingR = dynamicR * 0.63;
      const blockInnerR = dynamicR * 0.71;
      const blockOuterR = dynamicR * 0.85;
      const outerHairlineR = dynamicR * 0.925;
      const gyroR = dynamicR * 1.29;

      // Outer faint gyroscopic bracket arcs
      ctx.save();
      ctx.translate(hx, hy);
      ctx.rotate(hudAngleGyro);
      ctx.strokeStyle = tintRGBA(accentRgb, 0.25, 0.24 + smoothedAudio * 0.22);
      ctx.lineWidth = 1.1;
      for (let k = 0; k < 4; k++) {
        const a = k * (Math.PI * 0.5) + 0.22;
        ctx.beginPath();
        ctx.arc(0, 0, gyroR, a, a + 0.42);
        ctx.stroke();
      }
      ctx.restore();

      // Inner precision ring
      ctx.strokeStyle = tintRGBA(accentRgb, 0.18, 0.42 + smoothedAudio * 0.24);
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(hx, hy, innerRingR, 0, Math.PI * 2);
      ctx.stroke();

      // Dashed rotating reticle ring + 3 inner heavy arcs
      ctx.save();
      ctx.translate(hx, hy);
      ctx.rotate(hudAngleInner);
      ctx.strokeStyle = tintRGBA(accentRgb, 0.28, 0.46);
      ctx.lineWidth = 1.25;
      ctx.setLineDash([dynamicR * 0.09, dynamicR * 0.045, dynamicR * 0.025, dynamicR * 0.045]);
      ctx.beginPath();
      ctx.arc(0, 0, dashedRingR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = tintRGBA(accentRgb, 0.55, 0.34 + smoothedAudio * 0.28);
      ctx.lineWidth = 2.1;
      for (let k = 0; k < 3; k++) {
        const start = k * ((Math.PI * 2) / 3) + 0.18;
        ctx.beginPath();
        ctx.arc(0, 0, dashedRingR - dynamicR * 0.032, start, start + 0.62);
        ctx.stroke();
      }
      ctx.restore();

      // 60-Segment Audio-Reactive Radial Equalizer Ring
      ctx.save();
      ctx.translate(hx, hy);
      ctx.rotate(hudAngleBlocks);
      const totalSlots = 60;
      const slotsPerSeg = totalSlots / 3;
      const angleStep = (Math.PI * 2) / totalSlots;
      const blockArcWidth = angleStep * 0.68;
      const eqStrength = 0.36 + smoothedAudio * 1.25;
      for (let i = 0; i < totalSlots; i++) {
        if (i % slotsPerSeg < 2) continue;
        const theta = i * angleStep;
        const harmonic =
          0.22 +
          0.14 * Math.sin(theta * 3 + time * 2.8) +
          smoothedAudio * (0.45 + 0.38 * Math.sin(theta * 7 - time * 11.2));
        const worldTheta = (theta + hudAngleBlocks) % (Math.PI * 2);
        let diff = (sweepAngle - worldTheta) % (Math.PI * 2);
        if (diff < 0) diff += Math.PI * 2;
        const sweepBoost = diff < 1.45 ? Math.pow(1 - diff / 1.45, 2.0) * 0.92 : 0;
        const eqExtend = harmonic * eqStrength * dynamicR * 0.105;
        const rIn = blockInnerR - eqExtend * 0.14;
        const rOut = blockOuterR + eqExtend + sweepBoost * dynamicR * 0.024;
        const blockAlpha = 0.24 + harmonic * 0.34 + sweepBoost * 0.44 + smoothedAudio * 0.24;

        ctx.beginPath();
        ctx.arc(0, 0, rOut, theta - blockArcWidth * 0.5, theta + blockArcWidth * 0.5);
        ctx.arc(0, 0, rIn, theta + blockArcWidth * 0.5, theta - blockArcWidth * 0.5, true);
        ctx.closePath();
        ctx.fillStyle = tintRGBA(accentRgb, sweepBoost * 0.45 + smoothedAudio * 0.2, Math.min(0.92, blockAlpha));
        ctx.fill();
      }
      ctx.restore();

      // Radar Sweep Arc
      ctx.save();
      ctx.translate(hx, hy);
      ctx.globalCompositeOperation = 'lighter';
      for (let s = 0; s < 16; s++) {
        const t0 = s / 16;
        const t1 = (s + 1) / 16;
        const a0 = sweepAngle - 1.25 * (1 - t0);
        const a1 = sweepAngle - 1.25 * (1 - t1);
        ctx.strokeStyle = tintRGBA(accentRgb, 0.55, Math.pow(t1, 2.2) * (0.44 + smoothedAudio * 0.24));
        ctx.lineWidth = 2.3;
        ctx.beginPath();
        ctx.arc(0, 0, outerHairlineR, a0, a1);
        ctx.stroke();
      }
      ctx.restore();

      // Outer Azimuth Compass Ticks
      ctx.save();
      ctx.translate(hx, hy);
      ctx.rotate(hudAngleOuter);
      ctx.strokeStyle = tintRGBA(accentRgb, 0.22, 0.3 + energyPulse * 0.14);
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.arc(0, 0, outerHairlineR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = tintRGBA(accentRgb, 0.45, 0.38);
      for (let t = 0; t < 36; t++) {
        const a = (t / 36) * Math.PI * 2;
        const len = t % 9 === 0 ? dynamicR * 0.036 : dynamicR * 0.015;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * outerHairlineR, Math.sin(a) * outerHairlineR);
        ctx.lineTo(Math.cos(a) * (outerHairlineR + len), Math.sin(a) * (outerHairlineR + len));
        ctx.stroke();
      }
      ctx.restore();

      // 3. 3D Geodesic Neural Core
      const coreR = dynamicR * (0.445 + smoothedAudio * 0.03);
      const ccx = cx + pxShift;
      const ccy = cy + pyShift;
      const rotY = coreAngleY + pointer.x * 0.42;
      const rotX = coreAngleX - pointer.y * 0.42;
      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);
      const cosX = Math.cos(rotX);
      const sinX = Math.sin(rotX);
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
          x: ccx + x3 * coreR * perspective,
          y: ccy + y3 * coreR * perspective,
          z: z2,
        };
      }

      const bright = 1.08 * (0.94 + energyPulse * 0.4);
      const innerGrad = ctx.createRadialGradient(ccx, ccy, 0, ccx, ccy, coreR * 1.16);
      innerGrad.addColorStop(0.0, tintRGBA(accentRgb, 0.42, 0.3 * bright));
      innerGrad.addColorStop(0.55, tintRGBA(secondaryRgb, 0.12, 0.19 * bright));
      innerGrad.addColorStop(0.88, tintRGBA(accentRgb, 0.3, 0.24 * bright));
      innerGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = innerGrad;
      ctx.beginPath();
      ctx.arc(ccx, ccy, coreR * 1.16, 0, Math.PI * 2);
      ctx.fill();

      // Orbiting Plasma Wisps inside Core
      ctx.save();
      ctx.beginPath();
      ctx.arc(ccx, ccy, coreR * 0.99, 0, Math.PI * 2);
      ctx.clip();
      ctx.globalCompositeOperation = 'lighter';
      for (let w = 0; w < 3; w++) {
        const angle = wispTime * (0.52 + w * 0.2) * (w % 2 === 0 ? 1 : -1) + w * 2.1;
        const orbitR = coreR * (0.28 + 0.12 * Math.sin(wispTime * 0.65 + w));
        const wx = ccx + Math.cos(angle) * orbitR;
        const wy = ccy + Math.sin(angle * 0.85) * orbitR;
        const wRadius = coreR * (0.58 + 0.12 * Math.cos(wispTime * 0.55 + w));
        const wGrad = ctx.createRadialGradient(wx, wy, 0, wx, wy, wRadius);
        const wAlpha = (0.15 + energyPulse * 0.16);
        wGrad.addColorStop(0.0, tintRGBA(accentRgb, 0.62, wAlpha));
        wGrad.addColorStop(0.5, tintRGBA(secondaryRgb, 0.18, wAlpha * 0.48));
        wGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = wGrad;
        ctx.beginPath();
        ctx.arc(wx, wy, wRadius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Geodesic Wireframe Edges
      ctx.lineCap = 'round';
      for (let i = 0; i < geodesic.edges.length; i++) {
        const [a, b] = geodesic.edges[i];
        const pa = projectedVerts[a];
        const pb = projectedVerts[b];
        const depth = ((pa.z + pb.z) * 0.5 + 1) * 0.5;
        const edgeAlpha = (0.12 + depth * 0.52) * Math.min(1.38, bright);
        ctx.strokeStyle =
          depth > 0.52
            ? tintRGBA(accentRgb, 0.35 + smoothedAudio * 0.2, edgeAlpha)
            : tintRGBA(secondaryRgb, 0.05, edgeAlpha);
        ctx.lineWidth = 0.6 + depth * 0.78;
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.stroke();
      }

      ctx.strokeStyle = tintRGBA(accentRgb, 0.48, 0.38 * bright);
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(ccx, ccy, coreR * 1.015, 0, Math.PI * 2);
      ctx.stroke();

      // 4. Organic Voice-Reactive Undulating Energy Membranes
      const mx = cx + pxShift * 0.45;
      const my = cy + pyShift * 0.45;
      const samples = 144;
      const twoPi = Math.PI * 2;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let l = 0; l < MEMBRANE_LAYERS.length; l++) {
        const layer = MEMBRANE_LAYERS[l];
        const outerPts = new Array<{ x: number; y: number }>(samples);
        const innerPts = new Array<{ x: number; y: number }>(samples);
        const thickPx = dynamicR * layer.thickness * (1 + energyPulse * 0.36);
        const [h1, h2, h3] = layer.harmonics;
        const t = waveTime * layer.speedDir;
        const amp = 0.045 * (1 + energyPulse * 1.9);

        for (let i = 0; i < samples; i++) {
          const angle = (i / samples) * twoPi;
          const w1 = Math.sin(angle * h1 + t * 1.4 + layer.seed);
          const w2 = Math.cos(angle * h2 - t * 2.1 + layer.seed * 1.7) * 0.55;
          const w3 = Math.sin(angle * h3 + t * 3.8 - layer.seed) * 0.34;
          const rOuter =
            dynamicR *
            layer.radiusMult *
            0.96 *
            (1 + energyPulse * 0.095) *
            (1 + (w1 + w2 + w3) * amp);
          const localThick = thickPx * (0.72 + 0.28 * Math.sin(angle * 3 - waveTime * 1.2 + l));
          const rInner = rOuter - localThick;
          const cosA = Math.cos(angle);
          const sinA = Math.sin(angle);
          outerPts[i] = { x: mx + cosA * rOuter, y: my + sinA * rOuter };
          innerPts[i] = { x: mx + cosA * rInner, y: my + sinA * rInner };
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
        ctx.fillStyle = tintRGBA(accentRgb, 0.14, (0.09 + energyPulse * 0.065) * layer.alpha);
        ctx.fill('evenodd');

        ctx.beginPath();
        for (let i = 0; i <= samples; i++) {
          const p = outerPts[i % samples];
          if (i === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.closePath();
        ctx.strokeStyle = tintRGBA(secondaryRgb, 0.22, (0.24 + energyPulse * 0.18) * layer.alpha);
        ctx.lineWidth = 4.4 + energyPulse * 2.4;
        ctx.stroke();

        ctx.strokeStyle = tintRGBA(accentRgb, 0.6, (0.62 + energyPulse * 0.28) * layer.alpha);
        ctx.lineWidth = 1.25;
        ctx.stroke();
      }
      ctx.restore();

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
      aria-label="Holographic AI Core"
      className={size ? 'block' : 'fixed inset-0 h-full w-full pointer-events-none'}
    />
  );
}
