import { useEffect, useRef } from 'react';

interface StartupOrbCanvasProps {
  size?: number;
}

const MEMBRANE_LAYERS = [
  { radiusMult: 1.03, thickness: 0.088, seed: 1.1, speedDir: 1.0, alpha: 0.82, harmonics: [3, 5, 7] },
  { radiusMult: 1.11, thickness: 0.096, seed: 2.7, speedDir: -0.85, alpha: 0.66, harmonics: [4, 6, 9] },
  { radiusMult: 1.18, thickness: 0.076, seed: 4.3, speedDir: 0.65, alpha: 0.52, harmonics: [2, 5, 8] },
];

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

export function StartupOrbCanvas({ size }: StartupOrbCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    let width = size ?? window.innerWidth;
    let height = size ?? window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let cx = width * 0.5;
    let cy = size ? height * 0.5 : height * 0.44;
    let baseRadius = size
      ? size * 0.34
      : Math.max(90, Math.min(Math.min(width, height) * 0.25, 220));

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
      cy = size ? height * 0.5 : height * (height < 640 ? 0.4 : 0.44);
      baseRadius = size
        ? size * 0.34
        : Math.max(90, Math.min(Math.min(width, height) * 0.25, 220));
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

    const preset = {
      coreRotSpeedY: 0.72,
      coreRotSpeedX: 0.3,
      coreRotSpeedZ: 0.18,
      hudSpeedOuter: 0.48,
      hudSpeedBlocks: -0.36,
      hudSpeedInner: 0.68,
      breathAmp: 0.015,
      breathFreq: 2.1,
      waveAmp: 0.045,
      waveSpeed: 1.95,
      waveFreqBoost: 1.45,
      waveTightness: 0.96,
      glowIntensity: 1.08,
      coreBrightness: 1.1,
      icyTint: 0.55,
      wispSpeed: 1.55,
      wispIntensity: 1.02,
      sweepAlpha: 0.92,
      sweepSpeed: 2.2,
      eqStrength: 0.36,
    };

    const cyanRGBA = (rBase: number, gBase: number, bBase: number, alpha: number) => {
      const icy = preset.icyTint;
      const r = Math.round(lerp(rBase, Math.min(255, rBase + 68), icy));
      const g = Math.round(lerp(gBase, Math.min(255, gBase + 26), icy));
      const b = Math.round(lerp(bBase, 255, icy * 0.78));
      return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
    };

    let coreAngleX = 0.25;
    let coreAngleY = 0;
    let coreAngleZ = 0;
    let hudAngleOuter = 0;
    let hudAngleBlocks = 0;
    let hudAngleInner = 0;
    let sweepAngle = 0;
    let waveTime = 0;
    let wispTime = 0;
    let lastTime = performance.now();
    let rafId = 0;

    const animate = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const time = now * 0.001;

      const ptrSmooth = 1 - Math.exp(-dt * 6);
      pointer.x = lerp(pointer.x, pointer.targetX, ptrSmooth);
      pointer.y = lerp(pointer.y, pointer.targetY, ptrSmooth);

      const energyPulse = (0.5 + 0.5 * Math.sin(time * preset.breathFreq)) * 0.34;

      coreAngleY += dt * preset.coreRotSpeedY;
      coreAngleX += dt * preset.coreRotSpeedX;
      coreAngleZ += dt * preset.coreRotSpeedZ;
      hudAngleOuter += dt * preset.hudSpeedOuter;
      hudAngleBlocks += dt * preset.hudSpeedBlocks;
      hudAngleInner += dt * preset.hudSpeedInner;
      sweepAngle = (sweepAngle + dt * preset.sweepSpeed) % (Math.PI * 2);
      waveTime += dt * preset.waveSpeed;
      wispTime += dt * preset.wispSpeed;

      ctx.fillStyle = '#03060B';
      ctx.fillRect(0, 0, width, height);

      const breath = 1 + Math.sin(time * preset.breathFreq) * preset.breathAmp;
      const dynamicR = baseRadius * breath;
      const pxShift = pointer.x * 7;
      const pyShift = pointer.y * 7;

      // 1. Ambient Bloom
      const gx = cx + pxShift * 0.35;
      const gy = cy + pyShift * 0.35;
      const glowR = dynamicR * (1.88 + energyPulse * 0.16);
      const grad = ctx.createRadialGradient(gx, gy, dynamicR * 0.08, gx, gy, glowR);
      const intensity = preset.glowIntensity * (0.92 + energyPulse * 0.24);
      grad.addColorStop(0.0, cyanRGBA(22, 168, 188, 0.28 * intensity));
      grad.addColorStop(0.32, cyanRGBA(12, 112, 130, 0.2 * intensity));
      grad.addColorStop(0.62, cyanRGBA(6, 58, 72, 0.1 * intensity));
      grad.addColorStop(0.85, cyanRGBA(3, 28, 38, 0.035 * intensity));
      grad.addColorStop(1.0, 'rgba(3, 6, 11, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(gx, gy, glowR, 0, Math.PI * 2);
      ctx.fill();

      // 2. HUD Rings
      const hx = cx + pxShift * 0.65;
      const hy = cy + pyShift * 0.65;
      const innerRingR = dynamicR * 0.54;
      const dashedRingR = dynamicR * 0.625;
      const blockInnerR = dynamicR * 0.7;
      const blockOuterR = dynamicR * 0.85;
      const outerHairlineR = dynamicR * 0.915;

      ctx.strokeStyle = cyanRGBA(28, 182, 202, 0.36);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(hx, hy, innerRingR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.save();
      ctx.translate(hx, hy);
      ctx.rotate(hudAngleInner);
      ctx.strokeStyle = cyanRGBA(56, 218, 236, 0.42);
      ctx.lineWidth = 1.25;
      ctx.setLineDash([dynamicR * 0.09, dynamicR * 0.045, dynamicR * 0.025, dynamicR * 0.045]);
      ctx.beginPath();
      ctx.arc(0, 0, dashedRingR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = cyanRGBA(94, 242, 255, 0.28);
      ctx.lineWidth = 2.0;
      for (let k = 0; k < 3; k++) {
        const start = k * ((Math.PI * 2) / 3) + 0.18;
        ctx.beginPath();
        ctx.arc(0, 0, dashedRingR - dynamicR * 0.032, start, start + 0.62);
        ctx.stroke();
      }
      ctx.restore();

      ctx.save();
      ctx.translate(hx, hy);
      ctx.rotate(hudAngleBlocks);
      const totalSlots = 60;
      const slotsPerSeg = totalSlots / 3;
      const angleStep = (Math.PI * 2) / totalSlots;
      const blockArcWidth = angleStep * 0.68;
      for (let i = 0; i < totalSlots; i++) {
        if (i % slotsPerSeg < 2) continue;
        const theta = i * angleStep;
        const bandVal = 0.22 + 0.14 * Math.sin(theta * 3 + time * 2.8);
        const worldTheta = (theta + hudAngleBlocks) % (Math.PI * 2);
        let diff = (sweepAngle - worldTheta) % (Math.PI * 2);
        if (diff < 0) diff += Math.PI * 2;
        const sweepBoost = diff < 1.45 ? Math.pow(1 - diff / 1.45, 2.0) * preset.sweepAlpha : 0;
        const eqExtend = bandVal * preset.eqStrength * dynamicR * 0.095;
        const rIn = blockInnerR - eqExtend * 0.14;
        const rOut = blockOuterR + eqExtend + sweepBoost * dynamicR * 0.022;
        const blockAlpha = 0.24 + bandVal * preset.eqStrength * 0.36 + sweepBoost * 0.44;

        ctx.beginPath();
        ctx.arc(0, 0, rOut, theta - blockArcWidth * 0.5, theta + blockArcWidth * 0.5);
        ctx.arc(0, 0, rIn, theta + blockArcWidth * 0.5, theta - blockArcWidth * 0.5, true);
        ctx.closePath();
        ctx.fillStyle = cyanRGBA(24, 180, 208, Math.min(0.88, blockAlpha));
        ctx.fill();
      }
      ctx.restore();

      ctx.save();
      ctx.translate(hx, hy);
      ctx.globalCompositeOperation = 'lighter';
      for (let s = 0; s < 16; s++) {
        const t0 = s / 16;
        const t1 = (s + 1) / 16;
        const a0 = sweepAngle - 1.25 * (1 - t0);
        const a1 = sweepAngle - 1.25 * (1 - t1);
        ctx.strokeStyle = cyanRGBA(110, 248, 255, Math.pow(t1, 2.2) * 0.42 * preset.sweepAlpha);
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, outerHairlineR, a0, a1);
        ctx.stroke();
      }
      ctx.restore();

      ctx.save();
      ctx.translate(hx, hy);
      ctx.rotate(hudAngleOuter);
      ctx.strokeStyle = cyanRGBA(56, 220, 238, 0.28 + energyPulse * 0.14);
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.arc(0, 0, outerHairlineR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = cyanRGBA(94, 242, 255, 0.34);
      for (let t = 0; t < 36; t++) {
        const a = (t / 36) * Math.PI * 2;
        const len = t % 9 === 0 ? dynamicR * 0.032 : dynamicR * 0.014;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * outerHairlineR, Math.sin(a) * outerHairlineR);
        ctx.lineTo(Math.cos(a) * (outerHairlineR + len), Math.sin(a) * (outerHairlineR + len));
        ctx.stroke();
      }
      ctx.restore();

      // 3. Geodesic Core
      const coreR = dynamicR * 0.445;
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

      const bright = preset.coreBrightness * (0.94 + energyPulse * 0.3);
      const innerGrad = ctx.createRadialGradient(ccx, ccy, 0, ccx, ccy, coreR * 1.12);
      innerGrad.addColorStop(0.0, cyanRGBA(56, 224, 240, 0.28 * bright));
      innerGrad.addColorStop(0.55, cyanRGBA(16, 136, 154, 0.18 * bright));
      innerGrad.addColorStop(0.88, cyanRGBA(48, 222, 240, 0.22 * bright));
      innerGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = innerGrad;
      ctx.beginPath();
      ctx.arc(ccx, ccy, coreR * 1.12, 0, Math.PI * 2);
      ctx.fill();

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
        const wAlpha = (0.14 + energyPulse * 0.12) * preset.wispIntensity;
        wGrad.addColorStop(0.0, cyanRGBA(120, 248, 255, wAlpha));
        wGrad.addColorStop(0.5, cyanRGBA(24, 184, 206, wAlpha * 0.45));
        wGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = wGrad;
        ctx.beginPath();
        ctx.arc(wx, wy, wRadius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      ctx.lineCap = 'round';
      for (let i = 0; i < geodesic.edges.length; i++) {
        const [a, b] = geodesic.edges[i];
        const pa = projectedVerts[a];
        const pb = projectedVerts[b];
        const depth = ((pa.z + pb.z) * 0.5 + 1) * 0.5;
        const edgeAlpha = (0.11 + depth * 0.5) * Math.min(1.28, bright);
        ctx.strokeStyle = depth > 0.52
          ? cyanRGBA(78, 236, 250, edgeAlpha)
          : cyanRGBA(16, 130, 148, edgeAlpha);
        ctx.lineWidth = 0.6 + depth * 0.72;
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.stroke();
      }

      ctx.strokeStyle = cyanRGBA(92, 242, 254, 0.36 * bright);
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(ccx, ccy, coreR * 1.015, 0, Math.PI * 2);
      ctx.stroke();

      // 4. Organic Undulating Energy Membranes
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
        const thickPx = dynamicR * layer.thickness * (1 + energyPulse * 0.3);
        const [h1, h2, h3] = layer.harmonics;
        const t = waveTime * layer.speedDir;
        const amp = preset.waveAmp * (1 + energyPulse * 1.4);

        for (let i = 0; i < samples; i++) {
          const angle = (i / samples) * twoPi;
          const w1 = Math.sin(angle * h1 + t * 1.4 + layer.seed);
          const w2 = Math.cos(angle * h2 - t * 2.1 + layer.seed * 1.7) * 0.55;
          const w3 = Math.sin(angle * h3 + t * 2.8 * preset.waveFreqBoost - layer.seed) * 0.32;
          const rOuter = dynamicR * layer.radiusMult * preset.waveTightness * (1 + energyPulse * 0.092) * (1 + (w1 + w2 + w3) * amp);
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
        ctx.fillStyle = cyanRGBA(20, 182, 202, (0.095 + energyPulse * 0.055) * layer.alpha);
        ctx.fill('evenodd');

        ctx.beginPath();
        for (let i = 0; i <= samples; i++) {
          const p = outerPts[i % samples];
          if (i === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.closePath();
        ctx.strokeStyle = cyanRGBA(24, 194, 212, (0.24 + energyPulse * 0.16) * layer.alpha);
        ctx.lineWidth = 4.6 + energyPulse * 2.2;
        ctx.stroke();

        ctx.strokeStyle = cyanRGBA(128, 248, 255, (0.6 + energyPulse * 0.26) * layer.alpha);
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
