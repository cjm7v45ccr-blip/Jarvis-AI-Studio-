import { useEffect, useRef } from 'react';
import * as THREE from 'three';

export interface SpatialHologramModelProps {
  kind: 'arc_reactor' | 'turbine' | 'rover' | 'geodesic';
  hologram?: boolean;
  explode: number; // 0..1
  rx: number;
  ry: number;
  size?: number;
  getLiveState?: () => { explode: number; rx: number; ry: number };
}

interface ExplodablePart {
  mesh: THREE.Object3D;
  basePos: THREE.Vector3;
  explodeVec: THREE.Vector3;
}

function makeHologramMaterial(color = 0x38d4e0, opacity = 0.78, wireframe = false) {
  return new THREE.MeshBasicMaterial({
    color,
    wireframe,
    transparent: true,
    opacity,
  });
}

function makeStudioMaterial(color = 0x38d4e0, metalness = 0.72, roughness = 0.25) {
  return new THREE.MeshStandardMaterial({
    color,
    metalness,
    roughness,
    emissive: new THREE.Color(color).multiplyScalar(0.18),
  });
}

function buildModelAssembly(
  kind: SpatialHologramModelProps['kind'],
  hologram: boolean
): { root: THREE.Group; parts: ExplodablePart[] } {
  const root = new THREE.Group();
  const parts: ExplodablePart[] = [];

  const addPart = (mesh: THREE.Object3D, explodeVec: [number, number, number]) => {
    const basePos = mesh.position.clone();
    parts.push({
      mesh,
      basePos,
      explodeVec: new THREE.Vector3(explodeVec[0], explodeVec[1], explodeVec[2]),
    });
    root.add(mesh);
  };

  if (kind === 'arc_reactor') {
    // Central Palladium Core
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.46, 2),
      hologram ? makeHologramMaterial(0x78ffe2, 0.9, true) : makeStudioMaterial(0x78ffe2, 0.4, 0.2)
    );
    addPart(core, [0, 0, 0]);

    // Inner Glowing Ring
    const innerRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.68, 0.09, 16, 48),
      hologram ? makeHologramMaterial(0x38d4e0, 0.85, false) : makeStudioMaterial(0x38d4e0)
    );
    innerRing.position.z = 0.1;
    addPart(innerRing, [0, 0, 0.95]);

    // Outer Housing Ring
    const outerRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.02, 0.12, 16, 48),
      hologram ? makeHologramMaterial(0x2899d5, 0.75, true) : makeStudioMaterial(0x1f364d, 0.85, 0.22)
    );
    outerRing.position.z = -0.1;
    addPart(outerRing, [0, 0, -0.95]);

    // 10 Copper/Holo Electromagnetic Coils
    for (let i = 0; i < 10; i++) {
      const ang = (i / 10) * Math.PI * 2;
      const coil = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 0.26, 0.22),
        hologram ? makeHologramMaterial(0x52f2ff, 0.85, false) : makeStudioMaterial(0xd97706, 0.8, 0.3)
      );
      coil.position.set(Math.cos(ang) * 0.98, Math.sin(ang) * 0.98, 0.05);
      coil.rotation.z = ang;
      addPart(coil, [Math.cos(ang) * 0.85, Math.sin(ang) * 0.85, 0.35]);
    }

    // Back Heat Sink Plate
    const backPlate = new THREE.Mesh(
      new THREE.CylinderGeometry(0.85, 0.95, 0.14, 24),
      hologram ? makeHologramMaterial(0x38d4e0, 0.4, true) : makeStudioMaterial(0x243b55, 0.8, 0.3)
    );
    backPlate.rotation.x = Math.PI / 2;
    backPlate.position.z = -0.28;
    addPart(backPlate, [0, 0, -1.45]);
  } else if (kind === 'turbine') {
    // Jet Engine / Turbine Assembly (along X axis)
    const intake = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.82, 0.5, 28, 1, true),
      hologram ? makeHologramMaterial(0x38d4e0, 0.7, true) : makeStudioMaterial(0x334e68, 0.85, 0.25)
    );
    intake.rotation.z = Math.PI / 2;
    intake.position.x = -0.95;
    addPart(intake, [-1.1, 0, 0]);

    // Fan Blades
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(0.05, 0.58, 0.16),
        hologram ? makeHologramMaterial(0x78ffe2, 0.85, false) : makeStudioMaterial(0x9fb3c8, 0.9, 0.2)
      );
      blade.position.set(-0.55, Math.cos(ang) * 0.35, Math.sin(ang) * 0.35);
      blade.rotation.x = ang;
      addPart(blade, [-0.55, Math.cos(ang) * 0.75, Math.sin(ang) * 0.75]);
    }

    // Compressor Core
    const comp = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 0.55, 0.85, 20),
      hologram ? makeHologramMaterial(0x38d4e0, 0.8, true) : makeStudioMaterial(0x486581, 0.85, 0.28)
    );
    comp.rotation.z = Math.PI / 2;
    comp.position.x = 0.05;
    addPart(comp, [0, 0.55, 0]);

    // Combustion Chamber Ring
    const comb = new THREE.Mesh(
      new THREE.TorusGeometry(0.55, 0.12, 14, 32),
      hologram ? makeHologramMaterial(0x38d4e0, 0.9, false) : makeStudioMaterial(0xf59e0b, 0.7, 0.3)
    );
    comb.rotation.y = Math.PI / 2;
    comb.position.x = 0.65;
    addPart(comb, [0.55, -0.5, 0]);

    // Exhaust Nozzle
    const nozzle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.68, 0.65, 24, 1, true),
      hologram ? makeHologramMaterial(0x78ffe2, 0.75, true) : makeStudioMaterial(0x243b53, 0.9, 0.2)
    );
    nozzle.rotation.z = Math.PI / 2;
    nozzle.position.x = 1.15;
    addPart(nozzle, [1.25, 0, 0]);
  } else if (kind === 'rover') {
    // Chassis
    const chassis = new THREE.Mesh(
      new THREE.BoxGeometry(1.3, 0.28, 0.9),
      hologram ? makeHologramMaterial(0x38d4e0, 0.85, true) : makeStudioMaterial(0x334e68, 0.8, 0.25)
    );
    addPart(chassis, [0, 0.4, 0]);

    // Mast & Stereo Camera Head
    const mast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.08, 0.75, 12),
      hologram ? makeHologramMaterial(0x78ffe2, 0.9, false) : makeStudioMaterial(0x9fb3c8)
    );
    mast.position.set(0.38, 0.5, 0);
    addPart(mast, [0.25, 0.95, 0]);

    const camHead = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.18, 0.42),
      hologram ? makeHologramMaterial(0x38d4e0, 0.9, false) : makeStudioMaterial(0x38d4e0)
    );
    camHead.position.set(0.42, 0.9, 0);
    addPart(camHead, [0.45, 1.35, 0]);

    // 4 Wheels
    const wheelCoords: Array<[number, number, number]> = [
      [-0.5, -0.32, 0.56],
      [0.5, -0.32, 0.56],
      [-0.5, -0.32, -0.56],
      [0.5, -0.32, -0.56],
    ];
    wheelCoords.forEach(([wx, wy, wz]) => {
      const wheel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24, 0.24, 0.18, 18),
        hologram ? makeHologramMaterial(0x78ffe2, 0.8, true) : makeStudioMaterial(0x1f2933, 0.5, 0.6)
      );
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(wx, wy, wz);
      addPart(wheel, [wx * 0.7, -0.65, wz * 1.1]);
    });
  } else {
    // Geodesic Neural Matrix
    const inner = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.55, 1),
      hologram ? makeHologramMaterial(0x78ffe2, 0.9, true) : makeStudioMaterial(0x38d4e0)
    );
    addPart(inner, [0, 0, 0]);

    const shell = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.95, 2),
      hologram ? makeHologramMaterial(0x38d4e0, 0.55, true) : makeStudioMaterial(0x2899d5, 0.7, 0.2)
    );
    addPart(shell, [0, 0.7, 0]);

    const ring1 = new THREE.Mesh(
      new THREE.TorusGeometry(1.18, 0.03, 12, 64),
      makeHologramMaterial(0x78ffe2, 0.85, false)
    );
    ring1.rotation.x = Math.PI / 3;
    addPart(ring1, [0.8, 0, 0.5]);

    const ring2 = new THREE.Mesh(
      new THREE.TorusGeometry(1.18, 0.03, 12, 64),
      makeHologramMaterial(0x38d4e0, 0.85, false)
    );
    ring2.rotation.y = Math.PI / 3;
    addPart(ring2, [-0.8, 0, -0.5]);
  }

  return { root, parts };
}

export function SpatialHologramModel({
  kind,
  hologram = true,
  explode,
  rx,
  ry,
  size = 250,
  getLiveState,
}: SpatialHologramModelProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef({ explode, rx, ry, getLiveState });
  stateRef.current = { explode, rx, ry, getLiveState };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
    camera.position.set(0, 0.25, 4.2);

    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(size, size);
    host.innerHTML = '';
    host.appendChild(renderer.domElement);

    const ambient = new THREE.AmbientLight(0xffffff, 0.75);
    scene.add(ambient);
    const key = new THREE.DirectionalLight(0x78ffe2, 1.4);
    key.position.set(3, 4, 5);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x38d4e0, 0.9);
    rim.position.set(-4, -2, -3);
    scene.add(rim);

    const { root, parts } = buildModelAssembly(kind, hologram);
    scene.add(root);

    let rafId = 0;
    const tick = () => {
      const live = stateRef.current.getLiveState?.();
      const ex = live ? live.explode : stateRef.current.explode;
      const targetRx = live ? live.rx : stateRef.current.rx;
      const targetRy = live ? live.ry : stateRef.current.ry;
      root.rotation.x += (targetRx - root.rotation.x) * 0.22;
      root.rotation.y += (targetRy - root.rotation.y) * 0.22;

      for (const p of parts) {
        p.mesh.position.lerpVectors(
          p.basePos,
          p.basePos.clone().add(p.explodeVec),
          ex
        );
      }

      renderer.render(scene, camera);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      renderer.dispose();
      host.innerHTML = '';
    };
  }, [kind, hologram, size]);

  return (
    <div
      ref={hostRef}
      style={{ width: size, height: size }}
      className="pointer-events-none select-none flex items-center justify-center"
    />
  );
}
