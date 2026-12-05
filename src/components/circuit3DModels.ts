/**
 * Complete 94-Model Procedural 3D Tinkercad Hardware Builder Library (+ schematic GND / +5V rails)
 * Adapted cleanly for TypeScript + Three.js r187 with live MNA/AVR telemetry reactivity.
 */
import * as THREE from 'three';
import type { ComponentCatalogItem } from '../engine/componentCatalog';
import type { SchematicComponent } from '../engine/circuitStudioController';
import {
  getResistorColorBands,
  type ComponentSimTelemetry,
} from '../engine/realisticCircuitSolver';

export type ModelAnimTarget =
  | { type: 'spinX'; obj: THREE.Object3D; speed: number }
  | { type: 'spinZ'; obj: THREE.Object3D; speed: number }
  | { type: 'oscillateY'; obj: THREE.Object3D; amp: number; speed: number }
  | { type: 'slideX'; obj: THREE.Object3D; amp: number; speed: number }
  | { type: 'pulseEmissive'; mat: THREE.MeshStandardMaterial; base: number; amp: number; speed: number }
  | { type: 'rainbowEmissive'; mat: THREE.MeshStandardMaterial; speed: number }
  | { type: 'rainbowOffset'; mat: THREE.MeshStandardMaterial; offset: number; speed: number }
  | { type: 'vibrate'; obj: THREE.Object3D; amp: number; speed: number }
  | { type: 'oscWave'; drawFn: (phase: number) => void };

function createSharedMaterials() {
  return {
    silver: new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.38, roughness: 0.26 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.42, roughness: 0.18 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.42, roughness: 0.25 }),
    copper: new THREE.MeshStandardMaterial({ color: 0xea8c4c, metalness: 0.4, roughness: 0.28 }),
    brass: new THREE.MeshStandardMaterial({ color: 0xd9b650, metalness: 0.38, roughness: 0.28 }),
    darkMetal: new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.35, roughness: 0.38 }),
    icBlack: new THREE.MeshStandardMaterial({ color: 0x262b36, roughness: 0.42, metalness: 0.08 }),
    plasticBlack: new THREE.MeshStandardMaterial({ color: 0x20242c, roughness: 0.55, metalness: 0.05 }),
    plasticGray: new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.5, metalness: 0.08 }),
    plasticWhite: new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.4, metalness: 0.02 }),
    pcbBlue: new THREE.MeshStandardMaterial({ color: 0x0f5c9e, roughness: 0.38, metalness: 0.12 }),
    pcbTeal: new THREE.MeshStandardMaterial({ color: 0x00878f, roughness: 0.35, metalness: 0.12 }),
    pcbGreen: new THREE.MeshStandardMaterial({ color: 0x16794a, roughness: 0.38, metalness: 0.12 }),
    pcbRed: new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.38, metalness: 0.12 }),
    pcbBlack: new THREE.MeshStandardMaterial({ color: 0x171923, roughness: 0.4, metalness: 0.12 }),
    red: new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.38 }),
    blue: new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.38 }),
    yellow: new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.38 }),
    orange: new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.42 }),
    green: new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.42 }),
    tan: new THREE.MeshStandardMaterial({ color: 0xd9b382, roughness: 0.48 }),
    wireRed: new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.5 }),
    wireBlack: new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.5 }),
    wireYellow: new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.5 }),
    wireOrange: new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.5 }),
    wireBrown: new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.5 }),
    wireBlue: new THREE.MeshStandardMaterial({ color: 0x3b82f6, roughness: 0.5 }),
  };
}

function makeCanvasTex(
  w: number,
  h: number,
  drawFn: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  drawFn(ctx, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 4;
  return tex;
}

function makeLabelMat(
  text: string,
  bg = '#1a1d24',
  fg = '#cbd5e1',
  w = 256,
  h = 128,
  subtext?: string,
  sym?: string
): THREE.MeshStandardMaterial {
  const tex = makeCanvasTex(w, h, (ctx, cw, ch) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, cw, ch);
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (sym) {
      ctx.font = `bold ${Math.round(ch * 0.25)}px monospace`;
      ctx.fillText(text, cw * 0.36, ch * 0.36);
      if (subtext) {
        ctx.font = `600 ${Math.round(ch * 0.16)}px sans-serif`;
        ctx.fillStyle = '#94a3b8';
        ctx.fillText(subtext, cw * 0.36, ch * 0.68);
      }
      ctx.strokeStyle = '#38bdf8';
      ctx.fillStyle = '#38bdf8';
      ctx.lineWidth = Math.max(2, ch * 0.03);
      const gx = cw * 0.76;
      const gy = ch * 0.5;
      const r = ch * 0.22;
      ctx.beginPath();
      if (sym === 'and' || sym === 'nand') {
        ctx.moveTo(gx - r, gy - r);
        ctx.lineTo(gx, gy - r);
        ctx.arc(gx, gy, r, -Math.PI / 2, Math.PI / 2);
        ctx.lineTo(gx - r, gy + r);
        ctx.closePath();
        ctx.stroke();
        if (sym === 'nand') {
          ctx.beginPath();
          ctx.arc(gx + r + 6, gy, 5, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else if (sym === 'or' || sym === 'nor' || sym === 'xor') {
        ctx.moveTo(gx - r, gy - r);
        ctx.quadraticCurveTo(gx + r * 0.3, gy - r, gx + r, gy);
        ctx.quadraticCurveTo(gx + r * 0.3, gy + r, gx - r, gy + r);
        ctx.quadraticCurveTo(gx - r * 0.4, gy, gx - r, gy - r);
        ctx.stroke();
        if (sym === 'xor') {
          ctx.beginPath();
          ctx.moveTo(gx - r - 7, gy - r);
          ctx.quadraticCurveTo(gx - r * 0.4 - 7, gy, gx - r - 7, gy + r);
          ctx.stroke();
        }
        if (sym === 'nor') {
          ctx.beginPath();
          ctx.arc(gx + r + 6, gy, 5, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else if (sym === 'not' || sym === 'schmitt') {
        ctx.moveTo(gx - r, gy - r);
        ctx.lineTo(gx + r * 0.7, gy);
        ctx.lineTo(gx - r, gy + r);
        ctx.closePath();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(gx + r * 0.7 + 6, gy, 5, 0, Math.PI * 2);
        ctx.stroke();
        if (sym === 'schmitt') {
          ctx.beginPath();
          ctx.moveTo(gx - r * 0.6, gy + 5);
          ctx.lineTo(gx - r * 0.1, gy + 5);
          ctx.lineTo(gx - r * 0.1, gy - 5);
          ctx.moveTo(gx - r * 0.4, gy + 5);
          ctx.lineTo(gx - r * 0.4, gy - 5);
          ctx.lineTo(gx + r * 0.1, gy - 5);
          ctx.stroke();
        }
      } else if (sym === 'opamp') {
        ctx.moveTo(gx - r, gy - r);
        ctx.lineTo(gx + r, gy);
        ctx.lineTo(gx - r, gy + r);
        ctx.closePath();
        ctx.stroke();
        ctx.font = 'bold 14px monospace';
        ctx.fillText('+', gx - r * 0.6, gy - r * 0.35);
        ctx.fillText('-', gx - r * 0.6, gy + r * 0.45);
      } else {
        ctx.strokeRect(gx - r, gy - r, r * 2, r * 2);
        ctx.font = `bold ${Math.round(ch * 0.16)}px monospace`;
        const tag =
          sym === 'ff'
            ? 'D Q'
            : sym === 'cnt'
              ? '0..F'
              : sym === 'add'
                ? 'A+B'
                : sym === 'seg'
                  ? '8'
                  : sym === 'i2c'
                    ? 'I2C'
                    : 'REG';
        ctx.fillText(tag, gx, gy);
      }
    } else {
      ctx.font = `bold ${Math.round(ch * (subtext ? 0.32 : 0.42))}px monospace`;
      ctx.fillText(text, cw / 2, subtext ? ch * 0.38 : ch * 0.5);
      if (subtext) {
        ctx.font = `600 ${Math.round(ch * 0.2)}px sans-serif`;
        ctx.fillStyle = '#94a3b8';
        ctx.fillText(subtext, cw / 2, ch * 0.72);
      }
    }
  });
  return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, metalness: 0.08 });
}

function addMesh(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material | THREE.Material[],
  x = 0,
  y = 0,
  z = 0,
  rx = 0,
  ry = 0,
  rz = 0
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

export function buildTinkercadMesh3D(opts: {
  comp: SchematicComponent;
  item?: ComponentCatalogItem;
  telemetry?: ComponentSimTelemetry;
  switchClosed: boolean;
  potPercent: number;
  isPowered: boolean;
  oscVOut?: number[];
}): {
  modelGroup: THREE.Group;
  animTargets: ModelAnimTarget[];
  motorShaft?: THREE.Object3D;
  servoArm?: THREE.Object3D;
  rpm: number;
  servoAngleDeg: number;
} {
  const { comp, item, telemetry, switchClosed, potPercent, isPowered, oscVOut } = opts;
  const MAT = createSharedMaterials();
  const g = new THREE.Group();
  const animTargets: ModelAnimTarget[] = [];
  let motorShaft: THREE.Object3D | undefined;
  let servoArm: THREE.Object3D | undefined;

  const isEnergized = Boolean(telemetry?.energized);
  const brightness = telemetry?.brightness ?? 0;
  const overcurrent = Boolean(telemetry?.overcurrent);
  const burnedOut = Boolean(telemetry?.burnedOut);
  const rpm = telemetry?.rpm ?? 0;
  const servoAngleDeg = telemetry?.servoAngleDeg ?? 0;
  const modelId = item?.modelId || comp.kind;

  const buildDIP = (
    pins: number,
    code: string,
    sub: string,
    sym?: string,
    bodyMat?: THREE.Material
  ) => {
    const perSide = pins / 2;
    const pitch = 0.24;
    const len = Math.max(0.75, perSide * pitch + 0.18);
    const width = pins >= 24 ? 0.85 : 0.68;
    const height = 0.28;
    const baseMat = bodyMat || MAT.icBlack;
    const topMat = makeLabelMat(
      code,
      bodyMat ? '#f1f5f9' : '#1a1d24',
      bodyMat ? '#1e293b' : '#e2e8f0',
      320,
      128,
      sub,
      sym
    );
    const mats = [baseMat, baseMat, topMat, baseMat, baseMat, baseMat];
    addMesh(g, new THREE.BoxGeometry(len, height, width), mats, 0, 0.38, 0);
    addMesh(g, new THREE.CylinderGeometry(0.08, 0.08, height + 0.01, 16), MAT.darkMetal, -len / 2 + 0.02, 0.38, 0);
    addMesh(g, new THREE.CylinderGeometry(0.035, 0.035, 0.01, 12), MAT.silver, -len / 2 + 0.14, 0.525, width / 2 - 0.12);

    const startX = -((perSide - 1) * pitch) / 2;
    for (let i = 0; i < perSide; i++) {
      const px = startX + i * pitch;
      [-1, 1].forEach((side) => {
        const z = side * (width / 2 + 0.05);
        addMesh(g, new THREE.BoxGeometry(0.08, 0.04, 0.12), MAT.silver, px, 0.34, side * (width / 2 + 0.02));
        addMesh(g, new THREE.BoxGeometry(0.09, 0.14, 0.035), MAT.silver, px, 0.27, z);
        addMesh(g, new THREE.BoxGeometry(0.045, 0.22, 0.03), MAT.silver, px, 0.11, z);
      });
    }
  };

  const buildTO92 = (label: string, sub: string) => {
    const cyl = new THREE.CylinderGeometry(0.28, 0.28, 0.52, 20, 1, false, Math.PI / 2, Math.PI);
    addMesh(g, cyl, MAT.icBlack, 0, 0.85, 0);
    const frontMat = makeLabelMat(label, '#262b36', '#f8fafc', 200, 200, sub);
    const mats = [MAT.icBlack, MAT.icBlack, MAT.icBlack, MAT.icBlack, frontMat, MAT.icBlack];
    addMesh(g, new THREE.BoxGeometry(0.56, 0.52, 0.12), mats, 0, 0.85, 0.06);
    [-0.17, 0, 0.17].forEach((lx, idx) => {
      addMesh(g, new THREE.CylinderGeometry(0.025, 0.025, 0.62, 10), MAT.silver, lx, 0.31, idx === 1 ? -0.04 : 0.02);
    });
  };

  const buildTO220 = (label: string, sub: string) => {
    addMesh(g, new THREE.BoxGeometry(0.95, 0.72, 0.09), MAT.silver, 0, 1.48, -0.14);
    addMesh(g, new THREE.CylinderGeometry(0.16, 0.16, 0.11, 20), MAT.darkMetal, 0, 1.56, -0.14, Math.PI / 2, 0, 0);
    const frontMat = makeLabelMat(label, '#1a1d24', '#f1f5f9', 220, 160, sub);
    const mats = [MAT.icBlack, MAT.icBlack, MAT.icBlack, MAT.icBlack, frontMat, MAT.icBlack];
    addMesh(g, new THREE.BoxGeometry(0.98, 0.78, 0.38), mats, 0, 0.96, 0);
    [-0.28, 0, 0.28].forEach((lx) => {
      addMesh(g, new THREE.BoxGeometry(0.11, 0.2, 0.05), MAT.silver, lx, 0.48, 0.04);
      addMesh(g, new THREE.BoxGeometry(0.06, 0.46, 0.045), MAT.silver, lx, 0.23, 0.04);
    });
  };

  const addAxialLeads = (halfBodyLen: number, yCenter: number, leadDrop: number) => {
    const ext = 0.45;
    [-1, 1].forEach((dir) => {
      addMesh(g, new THREE.CylinderGeometry(0.032, 0.032, ext, 10), MAT.silver, dir * (halfBodyLen + ext / 2), yCenter, 0, 0, 0, Math.PI / 2);
      addMesh(g, new THREE.SphereGeometry(0.036, 8, 8), MAT.silver, dir * (halfBodyLen + ext), yCenter, 0);
      addMesh(g, new THREE.CylinderGeometry(0.032, 0.032, leadDrop, 10), MAT.silver, dir * (halfBodyLen + ext), yCenter - leadDrop / 2, 0);
    });
  };

  // All 22 74HCxx Logic ICs & analog DIP ICs defined cleanly via catalog metadata
  if (item?.dip) {
    buildDIP(item.dip.pins, item.dip.code, item.dip.sub, item.dip.sym, comp.kind === 'ic_4n35' ? MAT.plasticWhite : undefined);
    return { modelGroup: g, animTargets, rpm, servoAngleDeg };
  }

  switch (modelId) {
    // ===================== SENSORS =====================
    case 'tmp36':
      buildTO92('TMP36', 'TEMP');
      break;

    case 'ultrasonic-3':
    case 'ultrasonic-4': {
      const is4 = modelId === 'ultrasonic-4';
      addMesh(g, new THREE.BoxGeometry(2.6, 1.15, 0.1), MAT.pcbBlue, 0, 0.85, 0);
      [-0.72, 0.72].forEach((tx) => {
        addMesh(g, new THREE.CylinderGeometry(0.42, 0.42, 0.55, 24), MAT.chrome, tx, 0.85, 0.32, Math.PI / 2, 0, 0);
        addMesh(g, new THREE.CylinderGeometry(0.36, 0.36, 0.57, 24), MAT.darkMetal, tx, 0.85, 0.33, Math.PI / 2, 0, 0);
        addMesh(g, new THREE.TorusGeometry(0.35, 0.03, 8, 24), MAT.silver, tx, 0.85, 0.61);
        addMesh(g, new THREE.CylinderGeometry(0.12, 0.12, 0.04, 16), MAT.silver, tx, 0.85, 0.6, Math.PI / 2, 0, 0);
      });
      addMesh(g, new THREE.BoxGeometry(0.38, 0.14, 0.16), MAT.chrome, 0, 1.24, 0.12);
      addMesh(g, new THREE.BoxGeometry(0.55, 0.25, 0.08), MAT.icBlack, -0.45, 0.85, -0.08);
      addMesh(g, new THREE.BoxGeometry(0.55, 0.25, 0.08), MAT.icBlack, 0.45, 0.85, -0.08);
      const nPins = is4 ? 4 : 3;
      const startX = -((nPins - 1) * 0.22) / 2;
      addMesh(g, new THREE.BoxGeometry(nPins * 0.24, 0.16, 0.16), MAT.plasticBlack, 0, 0.26, 0);
      for (let i = 0; i < nPins; i++) {
        addMesh(g, new THREE.BoxGeometry(0.045, 0.38, 0.045), MAT.gold, startX + i * 0.22, 0.12, 0);
      }
      break;
    }

    case 'photoresistor': {
      const ldrTex = makeCanvasTex(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#e7d7c1';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#b45309';
        ctx.lineWidth = 14;
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (let y = 42; y <= 214; y += 34) {
          ctx.moveTo(42, y);
          ctx.lineTo(214, y);
          if (y + 34 <= 214) {
            const side = ((y - 42) / 34) % 2 === 0 ? 214 : 42;
            ctx.lineTo(side, y + 34);
          }
        }
        ctx.stroke();
      });
      const topMat = new THREE.MeshStandardMaterial({ map: ldrTex, roughness: 0.35 });
      addMesh(g, new THREE.CylinderGeometry(0.42, 0.42, 0.16, 24), [MAT.tan, topMat, MAT.tan], 0, 0.95, 0);
      [-0.16, 0.16].forEach((lx) => {
        addMesh(g, new THREE.CylinderGeometry(0.028, 0.028, 0.88, 10), MAT.silver, lx, 0.44, 0);
      });
      break;
    }

    case 'photodiode': {
      const clearMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, transparent: true, opacity: 0.55, roughness: 0.1, metalness: 0.1 });
      addMesh(g, new THREE.CylinderGeometry(0.32, 0.32, 0.45, 24), clearMat, 0, 0.95, 0);
      addMesh(g, new THREE.SphereGeometry(0.32, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2), clearMat, 0, 1.175, 0);
      addMesh(g, new THREE.CylinderGeometry(0.36, 0.36, 0.08, 24), clearMat, 0, 0.72, 0);
      addMesh(g, new THREE.BoxGeometry(0.2, 0.06, 0.2), MAT.pcbBlue, 0, 0.98, 0);
      addMesh(g, new THREE.CylinderGeometry(0.028, 0.028, 0.72, 10), MAT.silver, -0.12, 0.36, 0);
      addMesh(g, new THREE.CylinderGeometry(0.028, 0.028, 0.62, 10), MAT.silver, 0.12, 0.41, 0);
      break;
    }

    case 'ambient-light': {
      const ambMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, transparent: true, opacity: 0.65, roughness: 0.15 });
      addMesh(g, new THREE.BoxGeometry(0.45, 0.48, 0.24), ambMat, 0, 0.92, 0);
      addMesh(g, new THREE.BoxGeometry(0.24, 0.18, 0.06), MAT.darkMetal, 0, 0.96, 0.04);
      [-0.12, 0.12].forEach((lx) => addMesh(g, new THREE.CylinderGeometry(0.025, 0.025, 0.7, 10), MAT.silver, lx, 0.35, 0));
      break;
    }

    case 'flex-sensor': {
      const flexTex = makeCanvasTex(512, 128, (ctx, w, h) => {
        ctx.fillStyle = '#eab308';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#334155';
        for (let x = 24; x < w - 30; x += 26) {
          ctx.fillRect(x, 22, 16, h - 44);
        }
      });
      const fMat = new THREE.MeshStandardMaterial({ map: flexTex, roughness: 0.45 });
      for (let i = 0; i < 10; i++) {
        const t = i / 9;
        const x = -1.6 + t * 3.2;
        const y = 0.35 + Math.sin(t * Math.PI) * 0.28;
        const rz = Math.cos(t * Math.PI) * 0.22;
        addMesh(g, new THREE.BoxGeometry(0.36, 0.035, 0.36), fMat, x, y, 0, 0, 0, rz);
      }
      addMesh(g, new THREE.BoxGeometry(0.24, 0.08, 0.38), MAT.silver, -1.78, 0.34, 0);
      [-0.09, 0.09].forEach((lz) => addMesh(g, new THREE.BoxGeometry(0.42, 0.03, 0.045), MAT.silver, -2.05, 0.34, lz));
      break;
    }

    case 'force-sensor': {
      const fsrTex = makeCanvasTex(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 8;
        for (let i = 36; i < 220; i += 24) {
          ctx.beginPath();
          ctx.moveTo(45, i);
          ctx.lineTo(195, i);
          ctx.stroke();
        }
      });
      const padMat = new THREE.MeshStandardMaterial({ map: fsrTex, roughness: 0.35 });
      addMesh(g, new THREE.CylinderGeometry(0.68, 0.68, 0.05, 32), [MAT.plasticGray, padMat, MAT.plasticGray], 0.85, 0.15, 0);
      addMesh(g, new THREE.TorusGeometry(0.68, 0.03, 8, 32), MAT.silver, 0.85, 0.16, 0, Math.PI / 2, 0, 0);
      addMesh(g, new THREE.BoxGeometry(1.75, 0.035, 0.28), MAT.plasticGray, -0.55, 0.15, 0);
      [-0.07, 0.07].forEach((lz) => {
        addMesh(g, new THREE.BoxGeometry(1.7, 0.04, 0.04), MAT.silver, -0.55, 0.155, lz);
        addMesh(g, new THREE.BoxGeometry(0.35, 0.03, 0.045), MAT.silver, -1.58, 0.15, lz);
      });
      break;
    }

    case 'ir-sensor': {
      addMesh(g, new THREE.BoxGeometry(0.56, 0.65, 0.32), MAT.icBlack, 0, 0.88, 0);
      addMesh(g, new THREE.SphereGeometry(0.24, 20, 16), MAT.icBlack, 0, 0.88, 0.16);
      [-0.18, 0, 0.18].forEach((lx) => addMesh(g, new THREE.CylinderGeometry(0.025, 0.025, 0.58, 10), MAT.silver, lx, 0.29, 0));
      break;
    }

    case 'ir-remote': {
      addMesh(g, new THREE.BoxGeometry(1.25, 0.22, 2.55), MAT.plasticBlack, 0, 0.22, 0);
      addMesh(g, new THREE.SphereGeometry(0.09, 14, 14), MAT.darkMetal, 0, 0.24, -1.28);
      const btnColors = [
        MAT.red, MAT.blue, MAT.blue,
        MAT.blue, MAT.blue, MAT.blue,
        MAT.blue, MAT.blue, MAT.blue,
        MAT.orange, MAT.plasticGray, MAT.orange,
        MAT.plasticGray, MAT.plasticGray, MAT.plasticGray,
        MAT.plasticGray, MAT.plasticGray, MAT.plasticGray,
        MAT.plasticGray, MAT.plasticGray, MAT.plasticGray,
      ];
      for (let r = 0; r < 7; r++) {
        for (let c = 0; c < 3; c++) {
          const x = (c - 1) * 0.34;
          const z = -0.92 + r * 0.31;
          addMesh(g, new THREE.CylinderGeometry(0.11, 0.12, 0.08, 16), btnColors[r * 3 + c], x, 0.35, z);
        }
      }
      break;
    }

    case 'pir-sensor': {
      addMesh(g, new THREE.BoxGeometry(1.65, 0.1, 1.35), MAT.pcbGreen, 0, 0.36, 0);
      const domeMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35, flatShading: true });
      addMesh(g, new THREE.IcosahedronGeometry(0.62, 1), domeMat, 0, 0.58, 0);
      addMesh(g, new THREE.BoxGeometry(1.18, 0.2, 1.18), MAT.plasticWhite, 0, 0.5, 0);
      [-0.2, 0, 0.2].forEach((lx) => addMesh(g, new THREE.BoxGeometry(0.05, 0.34, 0.05), MAT.gold, lx, 0.17, 0.45));
      [-0.35, 0.35].forEach((tx) => addMesh(g, new THREE.BoxGeometry(0.24, 0.16, 0.24), MAT.orange, tx, 0.24, -0.35));
      break;
    }

    case 'soil-moisture': {
      addMesh(g, new THREE.BoxGeometry(1.05, 0.65, 0.08), MAT.pcbRed, 0, 1.65, 0);
      [-0.28, 0.28].forEach((px) => {
        addMesh(g, new THREE.BoxGeometry(0.32, 1.45, 0.08), MAT.pcbRed, px, 0.72, 0);
        addMesh(g, new THREE.BoxGeometry(0.22, 1.25, 0.095), MAT.gold, px, 0.68, 0);
        addMesh(g, new THREE.ConeGeometry(0.16, 0.24, 4), MAT.gold, px, -0.05, 0, Math.PI, Math.PI / 4, 0);
      });
      addMesh(g, new THREE.BoxGeometry(0.52, 0.18, 0.18), MAT.plasticBlack, 0, 2.02, 0);
      [-0.16, 0, 0.16].forEach((px) => addMesh(g, new THREE.BoxGeometry(0.04, 0.28, 0.04), MAT.gold, px, 2.15, 0));
      break;
    }

    case 'tilt-sensor': {
      addMesh(g, new THREE.CylinderGeometry(0.22, 0.22, 0.95, 24), MAT.gold, 0, 0.95, 0);
      addMesh(g, new THREE.CylinderGeometry(0.23, 0.23, 0.14, 24), MAT.plasticBlack, 0, 0.52, 0);
      [-0.08, 0.08].forEach((lx) => addMesh(g, new THREE.CylinderGeometry(0.025, 0.025, 0.5, 10), MAT.silver, lx, 0.25, 0));
      break;
    }

    case 'gas-sensor': {
      addMesh(g, new THREE.CylinderGeometry(0.62, 0.64, 0.28, 28), MAT.plasticBlack, 0, 0.48, 0);
      addMesh(g, new THREE.CylinderGeometry(0.48, 0.52, 0.68, 20), MAT.darkMetal, 0, 0.94, 0);
      const meshMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.85, roughness: 0.3, wireframe: true });
      addMesh(g, new THREE.CylinderGeometry(0.51, 0.55, 0.72, 16, 6), meshMat, 0, 0.95, 0);
      addMesh(g, new THREE.TorusGeometry(0.52, 0.04, 10, 28), MAT.chrome, 0, 1.29, 0, Math.PI / 2, 0, 0);
      addMesh(g, new THREE.TorusGeometry(0.55, 0.045, 10, 28), MAT.chrome, 0, 0.63, 0, Math.PI / 2, 0, 0);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        addMesh(g, new THREE.CylinderGeometry(0.032, 0.032, 0.36, 10), MAT.silver, Math.cos(a) * 0.38, 0.18, Math.sin(a) * 0.38);
      }
      break;
    }

    // ===================== PASSIVE & CONTROLS =====================
    case 'resistor': {
      const bodyMat = burnedOut
        ? new THREE.MeshStandardMaterial({ color: 0x27272a, roughness: 0.92 })
        : MAT.tan;
      addMesh(g, new THREE.CylinderGeometry(0.18, 0.18, 0.88, 20), bodyMat, 0, 0.55, 0, 0, 0, Math.PI / 2);
      [-0.44, 0.44].forEach((ex) => addMesh(g, new THREE.SphereGeometry(0.22, 18, 16), bodyMat, ex, 0.55, 0));
      const bands = getResistorColorBands(comp.value);
      const xs = [-0.32, -0.1, 0.12, 0.34];
      bands.forEach((col, i) => {
        const bMat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.35 });
        addMesh(g, new THREE.CylinderGeometry(0.192, 0.192, 0.085, 20), bMat, xs[i], 0.55, 0, 0, 0, Math.PI / 2);
      });
      addAxialLeads(0.58, 0.55, 0.52);
      break;
    }

    case 'ceramic-cap': {
      const capMat = makeLabelMat(comp.value || '104', '#ea580c', '#1c1917', 128, 128);
      addMesh(g, new THREE.CylinderGeometry(0.42, 0.42, 0.16, 24), [MAT.orange, capMat, capMat], 0, 0.96, 0, Math.PI / 2, 0, 0);
      [-0.16, 0.16].forEach((lx) => addMesh(g, new THREE.CylinderGeometry(0.028, 0.028, 0.65, 10), MAT.silver, lx, 0.32, 0));
      break;
    }

    case 'polarized-cap': {
      const elecTex = makeCanvasTex(256, 128, (ctx, w, h) => {
        ctx.fillStyle = '#1e3a8a';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(w * 0.72, 0, w * 0.16, h);
        ctx.fillStyle = '#1e3a8a';
        ctx.font = 'bold 28px monospace';
        ctx.textAlign = 'center';
        for (let y = 26; y < h; y += 34) ctx.fillText('-', w * 0.8, y);
        ctx.fillStyle = '#bfdbfe';
        ctx.font = 'bold 22px monospace';
        ctx.fillText(comp.value || '47uF', w * 0.36, h * 0.55);
      });
      const bodyMat = new THREE.MeshStandardMaterial({ map: elecTex, roughness: 0.32, metalness: 0.15 });
      addMesh(g, new THREE.CylinderGeometry(0.38, 0.38, 0.96, 28), [bodyMat, MAT.chrome, MAT.plasticBlack], 0, 1.02, 0);
      addMesh(g, new THREE.CylinderGeometry(0.028, 0.028, 0.56, 10), MAT.silver, -0.14, 0.28, 0);
      addMesh(g, new THREE.CylinderGeometry(0.028, 0.028, 0.46, 10), MAT.silver, 0.14, 0.33, 0);
      break;
    }

    case 'diode': {
      addMesh(g, new THREE.CylinderGeometry(0.18, 0.18, 0.95, 20), MAT.icBlack, 0, 0.55, 0, 0, 0, Math.PI / 2);
      addMesh(g, new THREE.CylinderGeometry(0.186, 0.186, 0.16, 20), MAT.chrome, 0.3, 0.55, 0, 0, 0, Math.PI / 2);
      addAxialLeads(0.47, 0.55, 0.52);
      break;
    }

    case 'zener-diode': {
      const glassMat = new THREE.MeshStandardMaterial({ color: 0xea580c, transparent: true, opacity: 0.78, roughness: 0.12, metalness: 0.08 });
      addMesh(g, new THREE.CylinderGeometry(0.15, 0.15, 0.85, 20), glassMat, 0, 0.55, 0, 0, 0, Math.PI / 2);
      addMesh(g, new THREE.CylinderGeometry(0.08, 0.08, 0.55, 12), MAT.copper, 0, 0.55, 0, 0, 0, Math.PI / 2);
      addMesh(g, new THREE.CylinderGeometry(0.156, 0.156, 0.14, 20), MAT.icBlack, 0.28, 0.55, 0, 0, 0, Math.PI / 2);
      addAxialLeads(0.42, 0.55, 0.52);
      break;
    }

    case 'inductor': {
      addMesh(g, new THREE.CylinderGeometry(0.22, 0.22, 1.05, 18), MAT.darkMetal, 0, 0.65, 0, 0, 0, Math.PI / 2);
      for (let i = -4; i <= 4; i++) {
        addMesh(g, new THREE.TorusGeometry(0.28, 0.055, 10, 20), MAT.copper, i * 0.11, 0.65, 0, 0, Math.PI / 2, 0);
      }
      addAxialLeads(0.52, 0.65, 0.62);
      break;
    }

    case 'pushbutton': {
      addMesh(g, new THREE.BoxGeometry(0.85, 0.34, 0.85), MAT.plasticBlack, 0, 0.35, 0);
      addMesh(g, new THREE.BoxGeometry(0.82, 0.06, 0.82), MAT.silver, 0, 0.54, 0);
      const capMat = new THREE.MeshStandardMaterial({ color: switchClosed ? 0x22d3ee : 0x20242c, roughness: 0.45 });
      addMesh(g, new THREE.CylinderGeometry(0.24, 0.26, 0.26, 24), capMat, 0, switchClosed ? 0.61 : 0.68, 0);
      [-0.3, 0.3].forEach((rx) =>
        [-0.3, 0.3].forEach((rz) => addMesh(g, new THREE.CylinderGeometry(0.05, 0.05, 0.04, 10), MAT.plasticBlack, rx, 0.58, rz))
      );
      [-0.36, 0.36].forEach((lx) =>
        [-0.3, 0.3].forEach((lz) => addMesh(g, new THREE.BoxGeometry(0.06, 0.26, 0.06), MAT.silver, lx, 0.13, lz))
      );
      break;
    }

    case 'potentiometer': {
      addMesh(g, new THREE.CylinderGeometry(0.62, 0.62, 0.42, 28), MAT.pcbBlue, 0, 0.55, 0);
      addMesh(g, new THREE.CylinderGeometry(0.24, 0.24, 0.24, 20), MAT.silver, 0, 0.86, 0);
      const knobGroup = new THREE.Group();
      knobGroup.position.set(0, 1.24, 0);
      knobGroup.rotation.y = -((potPercent - 50) / 50) * 2.2;
      addMesh(knobGroup, new THREE.CylinderGeometry(0.32, 0.36, 0.55, 24), MAT.plasticBlack, 0, 0, 0);
      addMesh(knobGroup, new THREE.BoxGeometry(0.06, 0.04, 0.28), MAT.plasticWhite, 0, 0.28, -0.06);
      g.add(knobGroup);
      [-0.25, 0, 0.25].forEach((lx) => addMesh(g, new THREE.BoxGeometry(0.07, 0.36, 0.04), MAT.silver, lx, 0.18, 0.56));
      break;
    }

    case 'slideswitch': {
      addMesh(g, new THREE.BoxGeometry(1.15, 0.42, 0.48), MAT.silver, 0, 0.52, 0);
      addMesh(g, new THREE.BoxGeometry(1.06, 0.08, 0.4), MAT.plasticBlack, 0, 0.32, 0);
      addMesh(
        g,
        new THREE.BoxGeometry(0.28, 0.36, 0.26),
        new THREE.MeshStandardMaterial({ color: switchClosed ? 0x22d3ee : 0x20242c }),
        switchClosed ? -0.22 : 0.22,
        0.88,
        0
      );
      [-0.32, 0, 0.32].forEach((lx) => addMesh(g, new THREE.BoxGeometry(0.06, 0.32, 0.04), MAT.silver, lx, 0.16, 0));
      break;
    }

    case 'dip-switch': {
      const count = 4;
      const w = count * 0.3 + 0.24;
      addMesh(g, new THREE.BoxGeometry(w, 0.44, 0.72), MAT.red, 0, 0.46, 0);
      const startX = -((count - 1) * 0.3) / 2;
      for (let i = 0; i < count; i++) {
        const x = startX + i * 0.3;
        addMesh(g, new THREE.BoxGeometry(0.18, 0.06, 0.42), MAT.plasticBlack, x, 0.67, 0);
        addMesh(g, new THREE.BoxGeometry(0.14, 0.16, 0.18), MAT.plasticWhite, x, 0.75, i % 2 === 0 ? -0.09 : 0.09);
        [-0.3, 0.3].forEach((pz) => addMesh(g, new THREE.BoxGeometry(0.05, 0.28, 0.04), MAT.silver, x, 0.14, pz));
      }
      break;
    }

    case 'keypad-4x4': {
      const kpTex = makeCanvasTex(512, 512, (ctx, w, h) => {
        ctx.fillStyle = '#18181b';
        ctx.fillRect(0, 0, w, h);
        const keys = [
          ['1', '2', '3', 'A'],
          ['4', '5', '6', 'B'],
          ['7', '8', '9', 'C'],
          ['*', '0', '#', 'D'],
        ];
        const pad = 26;
        const gap = 16;
        const cell = (w - pad * 2 - gap * 3) / 4;
        for (let r = 0; r < 4; r++) {
          for (let c = 0; c < 4; c++) {
            const x = pad + c * (cell + gap);
            const y = pad + r * (cell + gap);
            ctx.fillStyle = c === 3 ? '#dc2626' : r === 3 && c !== 1 ? '#dc2626' : '#2563eb';
            ctx.fillRect(x, y, cell, cell);
            ctx.strokeStyle = '#e2e8f0';
            ctx.lineWidth = 4;
            ctx.strokeRect(x, y, cell, cell);
            ctx.fillStyle = '#ffffff';
            ctx.font = 'bold 48px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(keys[r][c], x + cell / 2, y + cell / 2);
          }
        }
      });
      const topMat = new THREE.MeshStandardMaterial({ map: kpTex, roughness: 0.4 });
      addMesh(g, new THREE.BoxGeometry(2.2, 0.1, 2.2), [MAT.plasticBlack, MAT.plasticBlack, topMat, MAT.plasticBlack, MAT.plasticBlack, MAT.plasticBlack], 0, 0.15, -0.15);
      addMesh(g, new THREE.BoxGeometry(0.68, 0.025, 0.9), MAT.plasticGray, 0, 0.12, 1.38);
      addMesh(g, new THREE.BoxGeometry(0.76, 0.12, 0.18), MAT.plasticBlack, 0, 0.14, 1.85);
      break;
    }

    // ===================== LEDS, LIGHTING & DISPLAYS =====================
    case 'led': {
      const low = (comp.value || '').toLowerCase();
      const ledHex = burnedOut
        ? 0x18181b
        : overcurrent
          ? 0xf97316
          : low.includes('green')
            ? 0x22c55e
            : low.includes('blue')
              ? 0x3b82f6
              : low.includes('yellow')
                ? 0xeab308
                : 0xef4444;
      const ledMat = new THREE.MeshStandardMaterial({
        color: ledHex,
        emissive: burnedOut ? 0x000000 : isEnergized ? ledHex : 0x000000,
        emissiveIntensity: burnedOut ? 0 : overcurrent ? 4.5 : isEnergized ? Math.max(0.55, brightness * 2.8) : 0,
        transparent: !burnedOut,
        opacity: burnedOut ? 0.95 : 0.85,
        roughness: burnedOut ? 0.85 : 0.12,
      });
      addMesh(g, new THREE.CylinderGeometry(0.32, 0.32, 0.48, 24), ledMat, 0, 1.04, 0);
      addMesh(g, new THREE.SphereGeometry(0.32, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2), ledMat, 0, 1.28, 0);
      addMesh(g, new THREE.CylinderGeometry(0.37, 0.37, 0.1, 24), ledMat, 0, 0.78, 0);
      addMesh(g, new THREE.CylinderGeometry(0.028, 0.028, 0.78, 10), MAT.silver, 0.12, 0.39, 0);
      addMesh(g, new THREE.CylinderGeometry(0.028, 0.028, 0.64, 10), MAT.silver, -0.12, 0.46, 0);
      if (isEnergized && !burnedOut) {
        const glow = new THREE.PointLight(ledHex, Math.max(0.6, brightness * 2.4), 3.6);
        glow.position.y = 1.45;
        g.add(glow);
      }
      break;
    }

    case 'led-rgb': {
      const rgbMat = new THREE.MeshStandardMaterial({
        color: burnedOut ? 0x18181b : 0xf8fafc,
        emissive: burnedOut ? 0x000000 : isEnergized ? 0x38bdf8 : 0x000000,
        emissiveIntensity: isEnergized && !burnedOut ? 1.2 : 0,
        transparent: !burnedOut,
        opacity: burnedOut ? 0.95 : 0.78,
        roughness: 0.18,
      });
      addMesh(g, new THREE.CylinderGeometry(0.34, 0.34, 0.5, 24), rgbMat, 0, 1.05, 0);
      addMesh(g, new THREE.SphereGeometry(0.34, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2), rgbMat, 0, 1.3, 0);
      addMesh(g, new THREE.CylinderGeometry(0.39, 0.39, 0.1, 24), rgbMat, 0, 0.78, 0);
      if (isEnergized && !burnedOut) animTargets.push({ type: 'rainbowEmissive', mat: rgbMat, speed: 1.2 });
      [-0.21, -0.07, 0.07, 0.21].forEach((lx, idx) => {
        const h = idx === 1 ? 0.78 : 0.64;
        addMesh(g, new THREE.CylinderGeometry(0.024, 0.024, h, 10), MAT.silver, lx, 0.78 - h / 2, 0);
      });
      break;
    }

    case 'light-bulb': {
      const glassMat = new THREE.MeshStandardMaterial({ color: 0xfef9c3, transparent: true, opacity: 0.38, roughness: 0.08, metalness: 0.05 });
      addMesh(g, new THREE.SphereGeometry(0.62, 28, 20), glassMat, 0, 1.28, 0);
      const filMat = new THREE.MeshStandardMaterial({
        color: 0xfef08a,
        emissive: isEnergized ? 0xf59e0b : 0x000000,
        emissiveIntensity: isEnergized ? 1.8 : 0,
      });
      addMesh(g, new THREE.TorusGeometry(0.18, 0.025, 8, 20, Math.PI), filMat, 0, 1.22, 0);
      addMesh(g, new THREE.CylinderGeometry(0.02, 0.02, 0.45, 8), MAT.silver, -0.18, 1.0, 0);
      addMesh(g, new THREE.CylinderGeometry(0.02, 0.02, 0.45, 8), MAT.silver, 0.18, 1.0, 0);
      if (isEnergized) animTargets.push({ type: 'pulseEmissive', mat: filMat, base: 1.3, amp: 0.5, speed: 2.2 });
      addMesh(g, new THREE.CylinderGeometry(0.32, 0.3, 0.52, 24), MAT.brass, 0, 0.48, 0);
      for (let i = 0; i < 3; i++) addMesh(g, new THREE.TorusGeometry(0.32, 0.025, 8, 24), MAT.gold, 0, 0.34 + i * 0.12, 0, Math.PI / 2, 0, 0);
      addMesh(g, new THREE.CylinderGeometry(0.18, 0.1, 0.14, 16), MAT.plasticBlack, 0, 0.16, 0);
      addMesh(g, new THREE.SphereGeometry(0.09, 12, 12), MAT.silver, 0, 0.08, 0);
      break;
    }

    case 'neopixel': {
      addMesh(g, new THREE.CylinderGeometry(1.15, 1.15, 0.1, 36), MAT.pcbBlack, 0, 0.15, 0);
      addMesh(g, new THREE.CylinderGeometry(0.68, 0.68, 0.12, 36), MAT.darkMetal, 0, 0.15, 0);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const r = 0.92;
        const x = Math.cos(a) * r;
        const z = Math.sin(a) * r;
        addMesh(g, new THREE.BoxGeometry(0.24, 0.08, 0.24), MAT.plasticWhite, x, 0.23, z, 0, -a, 0);
        const col = new THREE.Color().setHSL(i / 12, 0.95, 0.55);
        const lMat = new THREE.MeshStandardMaterial({
          color: isEnergized ? col : 0x334155,
          emissive: isEnergized ? col : new THREE.Color(0x000000),
          emissiveIntensity: isEnergized ? 1.1 : 0,
        });
        addMesh(g, new THREE.CylinderGeometry(0.085, 0.085, 0.03, 14), lMat, x, 0.275, z);
        if (isEnergized) animTargets.push({ type: 'rainbowOffset', mat: lMat, offset: i / 12, speed: 0.45 });
      }
      break;
    }

    case 'seven-seg': {
      const segTex = makeCanvasTex(256, 360, (ctx, w, h) => {
        ctx.fillStyle = '#1f2937';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = isEnergized ? '#ef4444' : '#451a1a';
        const bar = (x: number, y: number, bw: number, bh: number) => ctx.fillRect(x, y, bw, bh);
        bar(64, 38, 128, 22);
        bar(192, 62, 22, 104);
        bar(192, 192, 22, 104);
        bar(64, 298, 128, 22);
        bar(42, 192, 22, 104);
        bar(42, 62, 22, 104);
        bar(64, 168, 128, 22);
        ctx.beginPath();
        ctx.arc(230, 310, 14, 0, Math.PI * 2);
        ctx.fill();
      });
      const topMat = new THREE.MeshStandardMaterial({ map: segTex, roughness: 0.35 });
      addMesh(g, new THREE.BoxGeometry(1.15, 0.36, 1.65), [MAT.plasticGray, MAT.plasticGray, topMat, MAT.plasticGray, MAT.plasticGray, MAT.plasticGray], 0, 0.44, 0);
      for (let i = 0; i < 5; i++) {
        const x = -0.4 + i * 0.2;
        addMesh(g, new THREE.CylinderGeometry(0.025, 0.025, 0.28, 8), MAT.silver, x, 0.14, -0.62);
        addMesh(g, new THREE.CylinderGeometry(0.025, 0.025, 0.28, 8), MAT.silver, x, 0.14, 0.62);
      }
      break;
    }

    case 'seven-seg-clock': {
      const clkTex = makeCanvasTex(512, 192, (ctx, w, h) => {
        ctx.fillStyle = '#111827';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = isEnergized ? '#ef4444' : '#451a1a';
        ctx.font = 'bold 124px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('12:34', w / 2, h / 2 + 4);
      });
      const topMat = new THREE.MeshStandardMaterial({ map: clkTex, roughness: 0.3 });
      addMesh(g, new THREE.BoxGeometry(2.65, 0.28, 1.05), [MAT.plasticBlack, MAT.plasticBlack, topMat, MAT.plasticBlack, MAT.plasticBlack, MAT.plasticBlack], 0, 0.32, 0);
      addMesh(g, new THREE.BoxGeometry(2.85, 0.08, 1.2), MAT.pcbBlue, 0, 0.16, 0);
      [-0.3, -0.1, 0.1, 0.3].forEach((pz) => addMesh(g, new THREE.BoxGeometry(0.28, 0.05, 0.05), MAT.gold, -1.52, 0.18, pz));
      break;
    }

    case 'lcd-16x2':
    case 'lcd-16x2-i2c': {
      const isI2C = modelId === 'lcd-16x2-i2c';
      const lcdTex = makeCanvasTex(512, 192, (ctx, w, h) => {
        ctx.fillStyle = isPowered && isEnergized ? (isI2C ? '#1d4ed8' : '#65a30d') : '#1e293b';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = isPowered && isEnergized ? (isI2C ? '#eff6ff' : '#14532d') : '#475569';
        ctx.font = 'bold 34px monospace';
        ctx.fillText('JARVIS 16x2', 26, 74);
        ctx.fillText(`V: ${(telemetry?.voltageAcross ?? 0).toFixed(2)}V`, 26, 140);
      });
      addMesh(g, new THREE.BoxGeometry(3.2, 0.1, 1.45), MAT.pcbGreen, 0, 0.28, 0);
      addMesh(g, new THREE.BoxGeometry(2.85, 0.32, 1.02), MAT.plasticBlack, 0, 0.48, 0.05);
      const screenMat = new THREE.MeshStandardMaterial({
        map: lcdTex,
        emissive: isPowered && isEnergized ? (isI2C ? 0x1e40af : 0x3f6212) : 0x000000,
        emissiveIntensity: 0.35,
        roughness: 0.2,
      });
      addMesh(g, new THREE.PlaneGeometry(2.62, 0.8), screenMat, 0, 0.645, 0.05, -Math.PI / 2, 0, 0);
      for (let i = 0; i < 16; i++) {
        addMesh(g, new THREE.CylinderGeometry(0.035, 0.035, 0.12, 10), MAT.gold, -1.35 + i * 0.14, 0.28, -0.58);
      }
      if (isI2C) {
        addMesh(g, new THREE.BoxGeometry(1.4, 0.12, 0.72), MAT.pcbBlack, -0.5, 0.14, 0);
        [-0.21, -0.07, 0.07, 0.21].forEach((pz) => addMesh(g, new THREE.BoxGeometry(0.32, 0.045, 0.045), MAT.gold, -1.32, 0.14, pz));
      }
      break;
    }

    // ===================== MOTORS & ACTUATORS =====================
    case 'vibration-motor': {
      addMesh(g, new THREE.CylinderGeometry(0.62, 0.62, 0.22, 32), MAT.chrome, 0, 0.22, 0);
      addMesh(g, new THREE.BoxGeometry(0.25, 0.12, 0.22), MAT.plasticBlack, 0.62, 0.2, 0);
      addMesh(g, new THREE.CylinderGeometry(0.035, 0.035, 1.1, 10), MAT.wireRed, 1.15, 0.2, -0.06, 0, 0, Math.PI / 2);
      addMesh(g, new THREE.CylinderGeometry(0.035, 0.035, 1.1, 10), MAT.wireBlue, 1.15, 0.2, 0.06, 0, 0, Math.PI / 2);
      if (isEnergized) animTargets.push({ type: 'vibrate', obj: g, amp: 0.025, speed: 45 });
      break;
    }

    case 'dc-motor': {
      addMesh(g, new THREE.CylinderGeometry(0.55, 0.55, 1.35, 28), MAT.silver, 0, 0.65, 0, 0, 0, Math.PI / 2);
      addMesh(g, new THREE.CylinderGeometry(0.54, 0.54, 0.22, 28), MAT.plasticBlack, -0.75, 0.65, 0, 0, 0, Math.PI / 2);
      const shaftGroup = new THREE.Group();
      shaftGroup.position.set(0.68, 0.65, 0);
      addMesh(shaftGroup, new THREE.CylinderGeometry(0.09, 0.09, 0.65, 16), MAT.chrome, 0.32, 0, 0, 0, 0, Math.PI / 2);
      addMesh(shaftGroup, new THREE.BoxGeometry(0.08, 0.34, 0.08), MAT.plasticWhite, 0.55, 0, 0);
      g.add(shaftGroup);
      motorShaft = shaftGroup;
      [-0.22, 0.22].forEach((tz) => addMesh(g, new THREE.BoxGeometry(0.24, 0.04, 0.1), MAT.copper, -0.94, 0.65, tz));
      break;
    }

    case 'dc-motor-encoder': {
      addMesh(g, new THREE.CylinderGeometry(0.5, 0.5, 1.3, 28), MAT.silver, 0.1, 0.65, 0, 0, 0, Math.PI / 2);
      addMesh(g, new THREE.CylinderGeometry(0.52, 0.52, 0.12, 24), MAT.pcbBlack, -0.66, 0.65, 0, 0, 0, Math.PI / 2);
      const encDisc = addMesh(g, new THREE.CylinderGeometry(0.28, 0.28, 0.16, 16), MAT.darkMetal, -0.78, 0.65, 0, 0, 0, Math.PI / 2);
      const shaftGroup = new THREE.Group();
      shaftGroup.position.set(0.75, 0.65, 0);
      addMesh(shaftGroup, new THREE.CylinderGeometry(0.1, 0.1, 0.55, 16), MAT.chrome, 0.28, 0, 0, 0, 0, Math.PI / 2);
      addMesh(shaftGroup, new THREE.BoxGeometry(0.08, 0.36, 0.08), MAT.yellow, 0.48, 0, 0);
      g.add(shaftGroup);
      motorShaft = shaftGroup;
      if (isEnergized) animTargets.push({ type: 'spinX', obj: encDisc, speed: 4.5 });
      addMesh(g, new THREE.BoxGeometry(0.18, 0.32, 0.64), MAT.plasticWhite, -0.68, 0.22, 0);
      break;
    }

    case 'micro-servo': {
      const servoBlue = new THREE.MeshStandardMaterial({ color: 0x2563eb, transparent: true, opacity: 0.85, roughness: 0.28 });
      addMesh(g, new THREE.BoxGeometry(1.15, 1.15, 0.6), servoBlue, 0, 0.65, 0);
      addMesh(g, new THREE.BoxGeometry(1.65, 0.12, 0.6), servoBlue, 0, 0.92, 0);
      addMesh(g, new THREE.CylinderGeometry(0.28, 0.28, 0.24, 24), servoBlue, 0.25, 1.32, 0);
      const hornGroup = new THREE.Group();
      hornGroup.position.set(0.25, 1.48, 0);
      addMesh(hornGroup, new THREE.CylinderGeometry(0.16, 0.16, 0.1, 18), MAT.plasticWhite, 0, 0, 0);
      addMesh(hornGroup, new THREE.BoxGeometry(0.82, 0.08, 0.18), MAT.plasticWhite, 0.34, 0, 0);
      g.add(hornGroup);
      servoArm = hornGroup;
      [MAT.wireBrown, MAT.wireRed, MAT.wireOrange].forEach((wm, idx) => {
        addMesh(g, new THREE.CylinderGeometry(0.03, 0.03, 0.85, 8), wm, -0.95, 0.28, (idx - 1) * 0.07, 0, 0, Math.PI / 2);
      });
      break;
    }

    case 'hobby-gearmotor': {
      addMesh(g, new THREE.BoxGeometry(1.45, 0.85, 0.72), MAT.yellow, -0.15, 0.55, 0);
      addMesh(g, new THREE.CylinderGeometry(0.36, 0.36, 0.85, 24), MAT.silver, 0.95, 0.55, 0, 0, 0, Math.PI / 2);
      const shaft = addMesh(g, new THREE.CylinderGeometry(0.12, 0.12, 1.35, 16), MAT.plasticWhite, -0.48, 0.55, 0, Math.PI / 2, 0, 0);
      addMesh(shaft, new THREE.BoxGeometry(0.06, 1.36, 0.28), MAT.plasticWhite, 0, 0, 0);
      if (isEnergized) animTargets.push({ type: 'spinZ', obj: shaft, speed: 3.5 });
      break;
    }

    case 'piezo': {
      addMesh(g, new THREE.CylinderGeometry(0.68, 0.68, 0.38, 32), MAT.plasticBlack, 0, 0.46, 0);
      addMesh(g, new THREE.CylinderGeometry(0.18, 0.18, 0.04, 20), MAT.gold, 0, 0.64, 0);
      addMesh(g, new THREE.TorusGeometry(0.64, 0.025, 8, 32), MAT.plasticGray, 0, 0.65, 0, Math.PI / 2, 0, 0);
      if (isEnergized) {
        addMesh(g, new THREE.RingGeometry(0.7, 0.82, 28), new THREE.MeshBasicMaterial({ color: 0x38d9f5, side: THREE.DoubleSide }), 0, 0.67, 0, -Math.PI / 2, 0, 0);
      }
      [-0.25, 0.25].forEach((lx) => addMesh(g, new THREE.CylinderGeometry(0.03, 0.03, 0.28, 10), MAT.silver, lx, 0.14, 0));
      break;
    }

    // ===================== POWER =====================
    case 'battery-9v': {
      const b9Tex = makeCanvasTex(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#18181b';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#d97706';
        ctx.fillRect(0, 0, w, h * 0.32);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 64px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('9V', w / 2, h * 0.62);
        ctx.font = '600 24px sans-serif';
        ctx.fillStyle = '#94a3b8';
        ctx.fillText('ALKALINE', w / 2, h * 0.8);
      });
      const sideMat = new THREE.MeshStandardMaterial({ map: b9Tex, roughness: 0.35, metalness: 0.3 });
      addMesh(g, new THREE.BoxGeometry(1.1, 1.85, 0.68), [sideMat, sideMat, MAT.plasticBlack, MAT.plasticBlack, sideMat, sideMat], 0, 0.98, 0);
      addMesh(g, new THREE.CylinderGeometry(0.13, 0.13, 0.22, 18), MAT.chrome, -0.26, 2.0, 0);
      addMesh(g, new THREE.CylinderGeometry(0.18, 0.18, 0.22, 6), MAT.chrome, 0.26, 2.0, 0);
      break;
    }

    case 'battery-1v5-array': {
      addMesh(g, new THREE.BoxGeometry(2.15, 0.52, 1.85), MAT.plasticBlack, 0, 0.32, 0);
      for (let i = 0; i < 4; i++) {
        const x = -0.72 + i * 0.48;
        addMesh(g, new THREE.CylinderGeometry(0.21, 0.21, 1.55, 20), MAT.plasticBlack, x, 0.44, 0, Math.PI / 2, 0, 0);
        addMesh(g, new THREE.CylinderGeometry(0.212, 0.212, 0.45, 20), MAT.copper, x, 0.44, -0.55, Math.PI / 2, 0, 0);
        addMesh(g, new THREE.CylinderGeometry(0.08, 0.08, 0.08, 14), MAT.chrome, x, 0.44, -0.8, Math.PI / 2, 0, 0);
      }
      addMesh(g, new THREE.CylinderGeometry(0.035, 0.035, 0.8, 10), MAT.wireRed, 1.4, 0.25, -0.35, 0, 0, Math.PI / 2);
      addMesh(g, new THREE.CylinderGeometry(0.035, 0.035, 0.8, 10), MAT.wireBlack, 1.4, 0.25, 0.35, 0, 0, Math.PI / 2);
      break;
    }

    case 'coin-cell': {
      const coinTex = makeCanvasTex(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#334155';
        ctx.textAlign = 'center';
        ctx.font = 'bold 46px sans-serif';
        ctx.fillText('+', w / 2, 74);
        ctx.font = 'bold 34px monospace';
        ctx.fillText('CR2032', w / 2, 142);
        ctx.font = '600 28px sans-serif';
        ctx.fillText('3V LITHIUM', w / 2, 194);
      });
      const topMat = new THREE.MeshStandardMaterial({ map: coinTex, metalness: 0.78, roughness: 0.25 });
      addMesh(g, new THREE.CylinderGeometry(0.82, 0.78, 0.24, 36), [MAT.chrome, topMat, MAT.silver], 0, 0.2, 0);
      break;
    }

    case 'solar-cell': {
      const solTex = makeCanvasTex(512, 320, (ctx, w, h) => {
        ctx.fillStyle = '#0f295c';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
        ctx.lineWidth = 2;
        for (let y = 16; y < h; y += 18) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(w, y);
          ctx.stroke();
        }
        ctx.fillStyle = '#cbd5e1';
        [w * 0.25, w * 0.5, w * 0.75].forEach((bx) => ctx.fillRect(bx - 4, 0, 8, h));
      });
      const topMat = new THREE.MeshStandardMaterial({ map: solTex, roughness: 0.16, metalness: 0.35 });
      addMesh(g, new THREE.BoxGeometry(2.6, 0.12, 1.75), MAT.plasticBlack, 0, 0.22, 0);
      addMesh(g, new THREE.PlaneGeometry(2.42, 1.56), topMat, 0, 0.285, 0, -Math.PI / 2, 0, 0);
      break;
    }

    case 'potato-battery': {
      const potMat = new THREE.MeshStandardMaterial({ color: 0xa16207, roughness: 0.88, metalness: 0.02 });
      const body = addMesh(g, new THREE.SphereGeometry(0.85, 24, 18), potMat, 0, 0.65, 0);
      body.scale.set(1.35, 0.78, 0.92);
      addMesh(g, new THREE.BoxGeometry(0.18, 0.72, 0.05), MAT.copper, -0.45, 1.32, 0, 0, 0, 0.15);
      addMesh(g, new THREE.CylinderGeometry(0.055, 0.045, 0.75, 14), MAT.silver, 0.45, 1.32, 0, 0, 0, -0.15);
      addMesh(g, new THREE.CylinderGeometry(0.12, 0.12, 0.04, 14), MAT.silver, 0.51, 1.68, 0, 0, 0, -0.15);
      break;
    }

    case 'lemon-battery': {
      const lemMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.58, metalness: 0.02 });
      const body = addMesh(g, new THREE.SphereGeometry(0.8, 24, 18), lemMat, 0, 0.65, 0);
      body.scale.set(1.38, 0.85, 0.85);
      addMesh(g, new THREE.ConeGeometry(0.24, 0.26, 16), lemMat, -1.12, 0.65, 0, 0, 0, Math.PI / 2);
      addMesh(g, new THREE.ConeGeometry(0.24, 0.26, 16), lemMat, 1.12, 0.65, 0, 0, 0, -Math.PI / 2);
      addMesh(g, new THREE.BoxGeometry(0.18, 0.72, 0.05), MAT.copper, -0.42, 1.34, 0, 0, 0, 0.14);
      addMesh(g, new THREE.CylinderGeometry(0.055, 0.045, 0.75, 14), MAT.silver, 0.42, 1.34, 0, 0, 0, -0.14);
      break;
    }

    case 'power-supply': {
      const psuTex = makeCanvasTex(512, 256, (ctx, w, h) => {
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#090d16';
        ctx.fillRect(30, 28, 210, 88);
        ctx.fillRect(272, 28, 210, 88);
        ctx.fillStyle = '#ef4444';
        ctx.font = 'bold 46px monospace';
        ctx.fillText(comp.value || '5.00V', 48, 92);
        ctx.fillStyle = '#22c55e';
        ctx.fillText(`${((telemetry?.currentMa ?? 0) / 1000).toFixed(2)}A`, 290, 92);
        ctx.fillStyle = '#94a3b8';
        ctx.font = '600 20px sans-serif';
        ctx.fillText('VOLTAGE', 88, 144);
        ctx.fillText('CURRENT', 332, 144);
      });
      const frontMat = new THREE.MeshStandardMaterial({ map: psuTex, roughness: 0.35 });
      addMesh(g, new THREE.BoxGeometry(2.5, 1.45, 1.4), [MAT.plasticGray, MAT.plasticGray, MAT.plasticGray, MAT.plasticGray, frontMat, MAT.plasticGray], 0, 0.78, 0);
      [-0.62, 0.62].forEach((kx) => addMesh(g, new THREE.CylinderGeometry(0.18, 0.2, 0.18, 20), MAT.plasticBlack, kx, 0.56, 0.78, Math.PI / 2, 0, 0));
      addMesh(g, new THREE.CylinderGeometry(0.1, 0.1, 0.22, 16), MAT.red, -0.25, 0.28, 0.78, Math.PI / 2, 0, 0);
      addMesh(g, new THREE.CylinderGeometry(0.1, 0.1, 0.22, 16), MAT.plasticBlack, 0.25, 0.28, 0.78, Math.PI / 2, 0, 0);
      break;
    }

    case 'lm7805':
      buildTO220('LM7805', '5V REG');
      break;
    case 'ld1117v33':
      buildTO220('LD1117V33', '3.3V LDO');
      break;

    case 'vcc-rail': {
      addMesh(
        g,
        new THREE.CylinderGeometry(0.22, 0.26, 0.45, 18),
        new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: isPowered ? 0.55 : 0 }),
        0,
        0.3,
        0
      );
      break;
    }

    case 'ground': {
      addMesh(g, new THREE.CylinderGeometry(0.18, 0.24, 0.36, 16), MAT.plasticBlack, 0, 0.26, 0);
      break;
    }

    // ===================== PROTOTYPING & TEST TOOLS =====================
    case 'breadboard': {
      const bbTex = makeCanvasTex(640, 320, (ctx, w, h) => {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(20, 22);
        ctx.lineTo(w - 20, 22);
        ctx.moveTo(20, h - 46);
        ctx.lineTo(w - 20, h - 46);
        ctx.stroke();
        ctx.strokeStyle = '#3b82f6';
        ctx.beginPath();
        ctx.moveTo(20, 46);
        ctx.lineTo(w - 20, 46);
        ctx.moveTo(20, h - 22);
        ctx.lineTo(w - 20, h - 22);
        ctx.stroke();
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(0, h / 2 - 10, w, 20);
        ctx.fillStyle = '#1e293b';
        for (let col = 0; col < 30; col++) {
          const x = 28 + col * 20;
          for (let row = 0; row < 5; row++) {
            ctx.fillRect(x, 68 + row * 15, 7, 7);
            ctx.fillRect(x, h / 2 + 20 + row * 15, 7, 7);
          }
        }
      });
      const topMat = new THREE.MeshStandardMaterial({ map: bbTex, roughness: 0.4 });
      addMesh(g, new THREE.BoxGeometry(3.5, 0.24, 1.75), [MAT.plasticWhite, MAT.plasticWhite, topMat, MAT.plasticWhite, MAT.plasticWhite, MAT.plasticWhite], 0, 0.16, 0);
      break;
    }

    case 'multimeter': {
      const dmmText = telemetry?.dmmDisplay || `${(telemetry?.voltageAcross ?? 0).toFixed(2)}V`;
      const isFuse = Boolean(telemetry?.fuseBlown);
      const dmmTex = makeCanvasTex(256, 384, (ctx, w, h) => {
        ctx.fillStyle = '#eab308';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(22, 24, w - 44, 108);
        ctx.fillStyle = isFuse ? '#fca5a5' : isPowered ? '#cbd5e1' : '#94a3b8';
        ctx.fillRect(32, 34, w - 64, 88);
        ctx.fillStyle = '#0f172a';
        ctx.font = 'bold 44px monospace';
        ctx.textAlign = 'right';
        ctx.fillText(dmmText, w - 42, 95);
        ctx.fillStyle = '#1e293b';
        ctx.font = 'bold 20px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(isFuse ? 'FUSE BLOWN' : 'V   A   OHM', w / 2, 168);
      });
      const frontMat = new THREE.MeshStandardMaterial({ map: dmmTex, roughness: 0.42 });
      addMesh(g, new THREE.BoxGeometry(1.45, 2.25, 0.55), [MAT.yellow, MAT.yellow, MAT.yellow, MAT.yellow, frontMat, MAT.yellow], 0, 1.18, 0);
      addMesh(g, new THREE.CylinderGeometry(0.32, 0.35, 0.18, 24), MAT.plasticBlack, 0, 0.96, 0.32, Math.PI / 2, 0, 0);
      addMesh(g, new THREE.BoxGeometry(0.1, 0.55, 0.12), MAT.plasticGray, 0, 0.96, 0.4, 0, 0, 0.4);
      addMesh(g, new THREE.CylinderGeometry(0.1, 0.1, 0.1, 16), MAT.red, -0.35, 0.36, 0.28, Math.PI / 2, 0, 0);
      addMesh(g, new THREE.CylinderGeometry(0.1, 0.1, 0.1, 16), MAT.plasticBlack, 0.35, 0.36, 0.28, Math.PI / 2, 0, 0);
      break;
    }

    case 'function-gen': {
      const fgTex = makeCanvasTex(512, 256, (ctx, w, h) => {
        ctx.fillStyle = '#1f2937';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#064e3b';
        ctx.fillRect(28, 28, 300, 128);
        ctx.strokeStyle = '#34d399';
        ctx.lineWidth = 5;
        ctx.beginPath();
        for (let x = 0; x <= 260; x += 4) {
          const y = 92 + Math.sin(x * 0.08) * 34;
          if (x === 0) ctx.moveTo(48 + x, y);
          else ctx.lineTo(48 + x, y);
        }
        ctx.stroke();
        ctx.fillStyle = '#a7f3d0';
        ctx.font = 'bold 22px monospace';
        ctx.fillText(comp.value || '5V AC 60Hz', 42, 56);
      });
      const frontMat = new THREE.MeshStandardMaterial({ map: fgTex, roughness: 0.35 });
      addMesh(g, new THREE.BoxGeometry(2.6, 1.35, 1.3), [MAT.plasticGray, MAT.plasticGray, MAT.plasticGray, MAT.plasticGray, frontMat, MAT.plasticGray], 0, 0.72, 0);
      addMesh(g, new THREE.CylinderGeometry(0.22, 0.24, 0.18, 20), MAT.plasticBlack, 0.82, 0.85, 0.72, Math.PI / 2, 0, 0);
      addMesh(g, new THREE.CylinderGeometry(0.11, 0.11, 0.2, 16), MAT.chrome, 0.82, 0.35, 0.72, Math.PI / 2, 0, 0);
      break;
    }

    case 'oscilloscope': {
      const oscCanvas = document.createElement('canvas');
      oscCanvas.width = 512;
      oscCanvas.height = 280;
      const oscCtx = oscCanvas.getContext('2d')!;
      const oscTex = new THREE.CanvasTexture(oscCanvas);
      const drawOsc = (phase: number) => {
        oscCtx.fillStyle = '#0f172a';
        oscCtx.fillRect(0, 0, 512, 280);
        oscCtx.fillStyle = '#022c22';
        oscCtx.fillRect(24, 24, 330, 232);
        oscCtx.strokeStyle = 'rgba(52, 211, 153, 0.22)';
        oscCtx.lineWidth = 1;
        for (let x = 24; x <= 354; x += 33) {
          oscCtx.beginPath();
          oscCtx.moveTo(x, 24);
          oscCtx.lineTo(x, 256);
          oscCtx.stroke();
        }
        for (let y = 24; y <= 256; y += 29) {
          oscCtx.beginPath();
          oscCtx.moveTo(24, y);
          oscCtx.lineTo(354, y);
          oscCtx.stroke();
        }
        oscCtx.strokeStyle = '#34d399';
        oscCtx.lineWidth = 4;
        oscCtx.beginPath();
        const trace = oscVOut && oscVOut.length > 2 ? oscVOut : null;
        if (trace) {
          const maxA = Math.max(1, ...trace.map(Math.abs));
          for (let i = 0; i < trace.length; i++) {
            const x = 26 + (i / (trace.length - 1)) * 324;
            const y = 140 - (trace[i] / maxA) * 85;
            if (i === 0) oscCtx.moveTo(x, y);
            else oscCtx.lineTo(x, y);
          }
        } else {
          for (let x = 0; x <= 326; x += 4) {
            const y = 140 + Math.sin(x * 0.055 + phase) * 68;
            if (x === 0) oscCtx.moveTo(26 + x, y);
            else oscCtx.lineTo(26 + x, y);
          }
        }
        oscCtx.stroke();
        oscTex.needsUpdate = true;
      };
      drawOsc(0);
      const frontMat = new THREE.MeshStandardMaterial({ map: oscTex, roughness: 0.3 });
      addMesh(g, new THREE.BoxGeometry(2.85, 1.65, 1.35), [MAT.plasticGray, MAT.plasticGray, MAT.plasticGray, MAT.plasticGray, frontMat, MAT.plasticGray], 0, 0.88, 0);
      [1.25, 0.85, 0.45].forEach((ky) => addMesh(g, new THREE.CylinderGeometry(0.14, 0.15, 0.16, 18), MAT.plasticBlack, 1.02, ky, 0.74, Math.PI / 2, 0, 0));
      if (!oscVOut || oscVOut.length < 3) animTargets.push({ type: 'oscWave', drawFn: drawOsc });
      break;
    }

    case 'header-8pin': {
      addMesh(g, new THREE.BoxGeometry(2.05, 0.22, 0.24), MAT.plasticBlack, 0, 0.45, 0);
      for (let i = 0; i < 8; i++) {
        addMesh(g, new THREE.BoxGeometry(0.06, 0.82, 0.06), MAT.gold, -0.875 + i * 0.25, 0.46, 0);
      }
      break;
    }

    case 'usb-a': {
      addMesh(g, new THREE.BoxGeometry(1.15, 0.38, 0.88), MAT.chrome, 0.45, 0.35, 0);
      addMesh(g, new THREE.BoxGeometry(1.05, 0.12, 0.76), MAT.plasticWhite, 0.48, 0.44, 0);
      [-0.24, -0.08, 0.08, 0.24].forEach((cz) => addMesh(g, new THREE.BoxGeometry(0.75, 0.03, 0.09), MAT.gold, 0.56, 0.37, cz));
      addMesh(g, new THREE.BoxGeometry(0.95, 0.5, 1.02), MAT.plasticBlack, -0.58, 0.35, 0);
      [-0.27, -0.09, 0.09, 0.27].forEach((cz) => addMesh(g, new THREE.BoxGeometry(0.35, 0.05, 0.05), MAT.gold, -1.2, 0.35, cz));
      break;
    }

    // ===================== BOARDS & MICROCONTROLLERS =====================
    case 'microbit': {
      addMesh(g, new THREE.BoxGeometry(2.25, 0.1, 1.85), MAT.pcbBlack, 0, 0.25, 0);
      addMesh(g, new THREE.BoxGeometry(2.15, 0.11, 0.34), MAT.gold, 0, 0.25, 0.75);
      [-0.82, -0.41, 0, 0.41, 0.82].forEach((rx) => addMesh(g, new THREE.CylinderGeometry(0.11, 0.11, 0.13, 16), MAT.pcbBlack, rx, 0.25, 0.75));
      const ledDotMat = new THREE.MeshStandardMaterial({
        color: 0xef4444,
        emissive: isPowered ? 0xef4444 : 0x000000,
        emissiveIntensity: isPowered ? 0.9 : 0,
      });
      const heart = [
        [0, 1, 0, 1, 0],
        [1, 1, 1, 1, 1],
        [1, 1, 1, 1, 1],
        [0, 1, 1, 1, 0],
        [0, 0, 1, 0, 0],
      ];
      for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 5; c++) {
          const on = heart[r][c] === 1;
          addMesh(g, new THREE.BoxGeometry(0.09, 0.05, 0.12), on ? ledDotMat : MAT.plasticGray, (c - 2) * 0.19, 0.32, (r - 2) * 0.19 - 0.12);
        }
      }
      if (isPowered) animTargets.push({ type: 'pulseEmissive', mat: ledDotMat, base: 0.75, amp: 0.55, speed: 3.2 });
      [-0.82, 0.82].forEach((bx) => {
        addMesh(g, new THREE.BoxGeometry(0.24, 0.1, 0.24), MAT.plasticGray, bx, 0.34, -0.1);
        addMesh(g, new THREE.CylinderGeometry(0.08, 0.08, 0.12, 14), MAT.plasticBlack, bx, 0.38, -0.1);
      });
      addMesh(g, new THREE.BoxGeometry(0.36, 0.14, 0.24), MAT.chrome, 0, 0.34, -0.88);
      break;
    }

    case 'microbit-breakout': {
      addMesh(g, new THREE.BoxGeometry(2.5, 0.1, 1.05), MAT.pcbGreen, 0, 0.35, -0.2);
      addMesh(g, new THREE.BoxGeometry(2.25, 0.34, 0.32), MAT.plasticBlack, 0, 0.54, -0.35);
      for (let i = 0; i < 10; i++) {
        const x = -0.95 + i * 0.21;
        addMesh(g, new THREE.BoxGeometry(0.045, 0.34, 0.045), MAT.gold, x, 0.16, 0.18);
        addMesh(g, new THREE.BoxGeometry(0.045, 0.34, 0.045), MAT.gold, x, 0.16, -0.04);
      }
      break;
    }

    case 'arduino': {
      addMesh(g, new THREE.BoxGeometry(3.2, 0.1, 2.35), MAT.pcbTeal, 0, 0.22, 0);
      addMesh(g, new THREE.BoxGeometry(0.75, 0.52, 0.58), MAT.chrome, -1.35, 0.52, -0.58);
      addMesh(g, new THREE.BoxGeometry(0.68, 0.48, 0.44), MAT.plasticBlack, -1.35, 0.5, 0.68);
      addMesh(g, new THREE.BoxGeometry(1.55, 0.18, 0.38), MAT.icBlack, 0.42, 0.35, 0.42);
      addMesh(g, new THREE.BoxGeometry(1.95, 0.36, 0.16), MAT.plasticBlack, 0.25, 0.44, -1.04);
      addMesh(g, new THREE.BoxGeometry(1.75, 0.36, 0.16), MAT.plasticBlack, 0.38, 0.44, 1.04);
      addMesh(g, new THREE.BoxGeometry(0.24, 0.14, 0.24), MAT.silver, -1.25, 0.33, -1.0);
      addMesh(g, new THREE.CylinderGeometry(0.07, 0.07, 0.12, 12), MAT.red, -1.25, 0.41, -1.0);
      addMesh(g, new THREE.BoxGeometry(0.32, 0.12, 0.14), MAT.chrome, -0.48, 0.32, 0.15);
      const pwrLed = new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: isPowered ? 0x22c55e : 0x000000, emissiveIntensity: isPowered ? 1.5 : 0 });
      const d13On = isPowered && (telemetry?.nodeVoltages?.[7] ?? 0) > 2.2;
      const l13Led = new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: d13On ? 0xf59e0b : 0x000000, emissiveIntensity: d13On ? 2.5 : 0 });
      addMesh(g, new THREE.BoxGeometry(0.1, 0.06, 0.06), pwrLed, 0.95, 0.3, -0.55);
      addMesh(g, new THREE.BoxGeometry(0.1, 0.06, 0.06), l13Led, -0.25, 0.3, -0.62);
      break;
    }

    // ===================== SEMICONDUCTORS =====================
    case 'npn-bjt':
      buildTO92('NPN', '2N2222');
      break;
    case 'pnp-bjt':
      buildTO92('PNP', '2N2907');
      break;
    case 'nmos':
      buildTO220('nMOS', 'MOSFET');
      break;
    case 'pmos':
      buildTO220('pMOS', 'MOSFET');
      break;
    case 'tip120':
      buildTO220('TIP120', 'DARLINGTON');
      break;

    case 'relay-spdt':
    case 'relay-dpdt': {
      const isDP = modelId === 'relay-dpdt';
      const rColor = isDP ? '#eab308' : '#2563eb';
      const rMat = isDP ? MAT.yellow : MAT.blue;
      const topMat = makeLabelMat(isDP ? 'DPDT 5V' : 'SPDT 5V', rColor, isDP ? '#1e293b' : '#ffffff', 256, 160, isDP ? '8-PIN RELAY' : '5-PIN RELAY');
      const w = isDP ? 1.55 : 1.15;
      addMesh(g, new THREE.BoxGeometry(w, 0.95, 0.85), [rMat, rMat, topMat, rMat, rMat, rMat], 0, 0.72, 0);
      const pinCoords = isDP
        ? [[-0.55, -0.25], [-0.55, 0.25], [-0.15, -0.25], [-0.15, 0.25], [0.2, -0.25], [0.2, 0.25], [0.55, -0.25], [0.55, 0.25]]
        : [[-0.38, -0.22], [-0.38, 0.22], [-0.38, 0], [0.38, -0.22], [0.38, 0.22]];
      pinCoords.forEach(([px, pz]) => addMesh(g, new THREE.CylinderGeometry(0.032, 0.032, 0.28, 10), MAT.silver, px, 0.14, pz));
      break;
    }

    default:
      addMesh(g, new THREE.BoxGeometry(0.8, 0.4, 0.8), MAT.pcbBlue, 0, 0.3, 0);
      break;
  }

  return { modelGroup: g, animTargets, motorShaft, servoArm, rpm, servoAngleDeg };
}
