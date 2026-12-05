import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Cable, Maximize2, RotateCw, Trash2 } from 'lucide-react';
import {
  getComponentPinName,
  type ComponentKind,
  type SchematicComponent,
  type SchematicWire,
} from '../engine/circuitStudioController';
import { getCatalogItem, getCatalogPins } from '../engine/componentCatalog';
import { buildTinkercadMesh3D, type ModelAnimTarget } from './circuit3DModels';
import {
  type ComponentSimTelemetry,
  type RealisticSimulationOutput,
} from '../engine/realisticCircuitSolver';

export const WIRE_PALETTE = [
  { id: 'auto', label: 'Auto Net', hex: '#38d9f5' },
  { id: '#ef4444', label: 'Red (+VCC)', hex: '#ef4444' },
  { id: '#1e293b', label: 'Black (GND)', hex: '#334155' },
  { id: '#06b6d4', label: 'Cyan (Sig)', hex: '#06b6d4' },
  { id: '#eab308', label: 'Yellow', hex: '#eab308' },
  { id: '#22c55e', label: 'Green', hex: '#22c55e' },
  { id: '#a855f7', label: 'Purple', hex: '#a855f7' },
] as const;

interface Circuit3DViewProps {
  components: SchematicComponent[];
  wires: SchematicWire[];
  simOutput: RealisticSimulationOutput;
  switchStates: Record<string, boolean>;
  potValues: Record<string, number>;
  activeTool: 'select' | 'wire' | ComponentKind;
  pendingWireStart: { compId: string; pin: number } | null;
  selectedCompId: string | null;
  selectedWireId: string | null;
  activeWireColor: string;
  onSelectComponent: (id: string | null) => void;
  onSelectWire: (id: string | null) => void;
  onToggleSwitch: (compId: string) => void;
  onChangePotValue: (compId: string, value: number) => void;
  onRotateComponent: (compId: string) => void;
  onDeleteComponent: (compId: string) => void;
  onDeleteWire: (wireId: string) => void;
  onChangeWireColor: (wireId: string, color: string) => void;
  onActiveWireColorChange: (color: string) => void;
  onPinClick: (compId: string, pinIdx: number) => void;
  onPlaceComponentAt: (x: number, y: number) => void;
  onMoveComponent: (compId: string, x: number, y: number) => void;
  onDragStartSnapshot: () => void;
  onClearPendingWire: () => void;
}

const SCALE = 0.025;
const GRID = 20;
const BOARD_ORIGIN_X = 300;
const BOARD_ORIGIN_Y = 220;

function gridToWorld(gx: number, gy: number): { x: number; z: number } {
  return {
    x: (gx - BOARD_ORIGIN_X) * SCALE,
    z: (gy - BOARD_ORIGIN_Y) * SCALE,
  };
}

function worldToGrid(wx: number, wz: number): { x: number; y: number } {
  return {
    x: Math.round((wx / SCALE + BOARD_ORIGIN_X) / GRID) * GRID,
    y: Math.round((wz / SCALE + BOARD_ORIGIN_Y) / GRID) * GRID,
  };
}

function getWorldPin3D(comp: SchematicComponent, pinIdx: number): THREE.Vector3 {
  const pins = getCatalogPins(comp.kind);
  const p = pins[pinIdx] || pins[0];
  const rad = (comp.rotation * Math.PI) / 180;
  const rx = p.x * Math.cos(rad) - p.y * Math.sin(rad);
  const ry = p.x * Math.sin(rad) + p.y * Math.cos(rad);
  const pos = gridToWorld(comp.x + rx, comp.y + ry);
  return new THREE.Vector3(pos.x, 0.18, pos.z);
}

/** Procedural Tinkercad-style Solderless Breadboard Surface Texture */
function createBreadboardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 680;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#edf2f7';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, canvas.width - 8, canvas.height - 8);

  const drawRail = (y: number, color: string, sign: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(48, y, canvas.width - 96, 4);
    ctx.font = 'bold 18px monospace';
    ctx.fillText(sign, 22, y + 7);
    ctx.fillText(sign, canvas.width - 38, y + 7);
  };
  drawRail(44, '#ef4444', '+');
  drawRail(96, '#3b82f6', '-');
  drawRail(canvas.height - 96, '#ef4444', '+');
  drawRail(canvas.height - 44, '#3b82f6', '-');

  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(48, canvas.height / 2 - 22, canvas.width - 96, 44);

  const cols = 30;
  const startX = 64;
  const stepX = (canvas.width - 128) / (cols - 1);

  ctx.fillStyle = '#1e293b';
  for (let c = 0; c < cols; c++) {
    const x = startX + c * stepX;
    if (c % 6 !== 5) {
      [68, 120, canvas.height - 120, canvas.height - 68].forEach((ry) => {
        ctx.fillRect(x - 4, ry - 4, 8, 8);
      });
    }
    for (let r = 0; r < 5; r++) {
      ctx.fillRect(x - 4, 168 + r * 28 - 4, 8, 8);
      ctx.fillRect(x - 4, 400 + r * 28 - 4, 8, 8);
    }
    if (c === 0 || (c + 1) % 5 === 0) {
      ctx.fillStyle = '#64748b';
      ctx.font = 'bold 13px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(String(c + 1), x, 148);
      ctx.fillText(String(c + 1), x, 548);
      ctx.fillStyle = '#1e293b';
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 4;
  return tex;
}

function disposeGroup(group: THREE.Group) {
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = mesh.material;
    if (Array.isArray(mat)) {
      mat.forEach((m) => {
        if ((m as THREE.MeshBasicMaterial).map) (m as THREE.MeshBasicMaterial).map?.dispose();
        m.dispose();
      });
    } else if (mat) {
      if ((mat as THREE.MeshBasicMaterial).map) (mat as THREE.MeshBasicMaterial).map?.dispose();
      mat.dispose();
    }
  });
}

function buildComponentMesh3D(
  comp: SchematicComponent,
  telemetry: ComponentSimTelemetry | undefined,
  isSelected: boolean,
  switchClosed: boolean,
  potPercent: number,
  isPowered: boolean,
  pendingPinIdx: number | null,
  oscVOut?: number[]
): {
  group: THREE.Group;
  pinMeshes: THREE.Mesh[];
  motorShaft?: THREE.Object3D;
  servoArm?: THREE.Object3D;
  animTargets: ModelAnimTarget[];
  rpm: number;
  servoAngleDeg: number;
} {
  const group = new THREE.Group();
  group.userData = { hitType: 'component', compId: comp.id, kind: comp.kind };

  const burnedOut = Boolean(telemetry?.burnedOut);
  const reversePolarity = Boolean(telemetry?.reversePolarity);
  const overvoltage = Boolean(telemetry?.overvoltage);

  const metalMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.88, roughness: 0.2 });

  const pinMeshes: THREE.Mesh[] = [];
  const pins = getCatalogPins(comp.kind);
  pins.forEach((p, pinIdx) => {
    const px = p.x * SCALE;
    const pz = p.y * SCALE;

    // Visible metallic terminal pin
    const pinMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.26, 10), metalMat);
    pinMesh.position.set(px, 0.13, pz);
    pinMesh.castShadow = true;
    group.add(pinMesh);

    // Solder pad collar base
    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(0.068, 0.068, 0.04, 14),
      new THREE.MeshStandardMaterial({
        color: pendingPinIdx === pinIdx ? 0xfde047 : 0xf59e0b,
        emissive: pendingPinIdx === pinIdx ? 0xfde047 : 0x000000,
        emissiveIntensity: pendingPinIdx === pinIdx ? 1.2 : 0,
        metalness: 0.75,
        roughness: 0.25,
      })
    );
    pad.position.set(px, 0.17, pz);
    group.add(pad);

    // Generous interactive pin hit sphere for easy 3D clicking
    const hitSphere = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 10, 10),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
    );
    hitSphere.position.set(px, 0.2, pz);
    hitSphere.userData = {
      hitType: 'pin',
      compId: comp.id,
      compLabel: comp.label,
      pinIdx,
      pinName: getComponentPinName(comp.kind, pinIdx),
      pinVoltage: telemetry?.nodeVoltages[pinIdx] ?? 0,
    };
    group.add(hitSphere);
    pinMeshes.push(hitSphere);
  });

  // Build detailed procedural Tinkercad 3D model and fit cleanly between terminal pins
  const built = buildTinkercadMesh3D({
    comp,
    item: getCatalogItem(comp.kind),
    telemetry,
    switchClosed,
    potPercent,
    isPowered,
    oscVOut,
  });

  built.modelGroup.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(built.modelGroup);
  if (!box.isEmpty()) {
    const size = new THREE.Vector3();
    box.getSize(size);
    const maxDim = Math.max(size.x, size.y, size.z, 0.01);
    const pinSpan = pins.reduce((m, pt) => Math.max(m, Math.abs(pt.x * SCALE), Math.abs(pt.y * SCALE)), 0.8);
    const maxAllowed =
      comp.kind === 'breadboard'
        ? 3.2
        : comp.kind === 'power_supply' || comp.kind === 'oscilloscope' || comp.kind === 'lcd_16x2'
          ? 2.25
          : Math.max(1.8, Math.min(2.4, pinSpan * 2.1));
    if (maxDim > maxAllowed) {
      built.modelGroup.scale.multiplyScalar(maxAllowed / maxDim);
    } else if (maxDim < 0.72) {
      built.modelGroup.scale.multiplyScalar(Math.min(1.65, 0.9 / maxDim));
    }
    built.modelGroup.updateMatrixWorld(true);
    const sBox = new THREE.Box3().setFromObject(built.modelGroup);
    const sCenter = new THREE.Vector3();
    sBox.getCenter(sCenter);
    built.modelGroup.position.x -= sCenter.x;
    built.modelGroup.position.z -= sCenter.z;
    built.modelGroup.position.y += 0.06 - sBox.min.y;
  }
  group.add(built.modelGroup);

  if (burnedOut || reversePolarity || overvoltage) {
    const faultRing = new THREE.Mesh(
      new THREE.RingGeometry(0.54, 0.68, 28),
      new THREE.MeshBasicMaterial({
        color: burnedOut ? 0xef4444 : 0xf59e0b,
        side: THREE.DoubleSide,
      })
    );
    faultRing.rotation.x = -Math.PI / 2;
    faultRing.position.y = 0.06;
    group.add(faultRing);
  }

  if (isSelected) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.72, 0.84, 32),
      new THREE.MeshBasicMaterial({ color: 0x38d9f5, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.05;
    group.add(ring);
  }

  return {
    group,
    pinMeshes,
    motorShaft: built.motorShaft,
    servoArm: built.servoArm,
    animTargets: built.animTargets,
    rpm: built.rpm,
    servoAngleDeg: built.servoAngleDeg,
  };
}

export function Circuit3DView(props: Circuit3DViewProps) {
  const {
    components,
    wires,
    simOutput,
    switchStates,
    potValues,
    activeTool,
    pendingWireStart,
    selectedCompId,
    selectedWireId,
    activeWireColor,
    onSelectComponent,
    onSelectWire,
    onToggleSwitch,
    onChangePotValue,
    onRotateComponent,
    onDeleteComponent,
    onDeleteWire,
    onChangeWireColor,
    onActiveWireColorChange,
    onPinClick,
    onPlaceComponentAt,
    onMoveComponent,
    onDragStartSnapshot,
    onClearPendingWire,
  } = props;

  const mountRef = useRef<HTMLDivElement | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  const [hoverInfo, setHoverInfo] = useState<{
    x: number;
    y: number;
    title: string;
    detail: string;
  } | null>(null);

  const breadboardTex = useMemo(() => createBreadboardTexture(), []);

  const engineRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    controls: OrbitControls;
    circuitRoot: THREE.Group;
    previewRoot: THREE.Group;
    pinTargets: THREE.Mesh[];
    wireTargets: THREE.Mesh[];
    compGroups: THREE.Group[];
    motors: Array<{ shaft: THREE.Object3D; rpm: number }>;
    servos: Array<{ arm: THREE.Object3D; angleDeg: number }>;
    animTargets: ModelAnimTarget[];
    hoverRing: THREE.Mesh;
  } | null>(null);

  // Persistent 60fps Three.js Scene + OrbitControls + Interactive Pointer Engine
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || 720;
    const height = container.clientHeight || 480;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x03070e);

    const camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 100);
    camera.position.set(0, 7.8, 7.6);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI / 2.05;
    controls.minDistance = 2.6;
    controls.maxDistance = 22;

    // Bench Lighting
    scene.add(new THREE.AmbientLight(0xe2e8f0, 0.72));
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.35);
    keyLight.position.set(5, 11, 6);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38d9f5, 0.45);
    rimLight.position.set(-6, 5, -5);
    scene.add(rimLight);

    // Outer Lab Desk + Snap Grid + Fixed Solderless Breadboard
    const outerBench = new THREE.Mesh(
      new THREE.BoxGeometry(20, 0.18, 14),
      new THREE.MeshStandardMaterial({ color: 0x070d18, roughness: 0.85 })
    );
    outerBench.position.y = -0.21;
    outerBench.receiveShadow = true;
    scene.add(outerBench);

    const snapGrid = new THREE.GridHelper(20, 40, 0x164e63, 0x0f172a);
    snapGrid.position.y = -0.115;
    scene.add(snapGrid);

    const breadboardBody = new THREE.Mesh(
      new THREE.BoxGeometry(12.8, 0.22, 8.6),
      new THREE.MeshStandardMaterial({ map: breadboardTex, roughness: 0.58, metalness: 0.04 })
    );
    breadboardBody.position.y = -0.11;
    breadboardBody.receiveShadow = true;
    scene.add(breadboardBody);

    const circuitRoot = new THREE.Group();
    scene.add(circuitRoot);

    const previewRoot = new THREE.Group();
    scene.add(previewRoot);

    const hoverRing = new THREE.Mesh(
      new THREE.RingGeometry(0.11, 0.17, 24),
      new THREE.MeshBasicMaterial({ color: 0xfde047, side: THREE.DoubleSide })
    );
    hoverRing.rotation.x = -Math.PI / 2;
    hoverRing.visible = false;
    scene.add(hoverRing);

    engineRef.current = {
      scene,
      camera,
      renderer,
      controls,
      circuitRoot,
      previewRoot,
      pinTargets: [],
      wireTargets: [],
      compGroups: [],
      motors: [],
      servos: [],
      animTargets: [],
      hoverRing,
    };

    // Interactive Raycasting & Dragging State
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.16);
    const groundHit = new THREE.Vector3();

    let dragState: {
      compId: string;
      offsetX: number;
      offsetZ: number;
      startScreenX: number;
      startScreenY: number;
      moved: boolean;
      snapshotTaken: boolean;
      lastGridX: number;
      lastGridY: number;
      kind: ComponentKind;
    } | null = null;
    let bgDownPos: { x: number; y: number } | null = null;

    const updatePointerNdc = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      return rect;
    };

    const rebuildPreview = (
      endPos: THREE.Vector3 | null,
      snappedGrid: { x: number; y: number } | null
    ) => {
      disposeGroup(previewRoot);
      while (previewRoot.children.length > 0) {
        previewRoot.remove(previewRoot.children[0]);
      }

      const cur = propsRef.current;

      // 1. Live 3D Jumper Wire Rubber-Band Preview
      if (cur.pendingWireStart && endPos) {
        const startComp = cur.components.find((c) => c.id === cur.pendingWireStart!.compId);
        if (startComp) {
          const p1 = getWorldPin3D(startComp, cur.pendingWireStart.pin);
          const p2 = endPos.clone();
          const mid = p1.clone().add(p2).multiplyScalar(0.5);
          mid.y += Math.min(1.5, 0.36 + p1.distanceTo(p2) * 0.26);
          const curve = new THREE.CatmullRomCurve3([p1, mid, p2]);
          const geo = new THREE.TubeGeometry(curve, 20, 0.036, 8, false);
          const previewHex =
            cur.activeWireColor !== 'auto'
              ? new THREE.Color(cur.activeWireColor)
              : new THREE.Color(0xfde047);
          const mat = new THREE.MeshStandardMaterial({
            color: previewHex,
            emissive: previewHex,
            emissiveIntensity: 0.45,
            transparent: true,
            opacity: 0.9,
          });
          previewRoot.add(new THREE.Mesh(geo, mat));
        }
      }

      // 2. Live 3D Component Placement Ghost Footprint
      if (
        cur.activeTool !== 'select' &&
        cur.activeTool !== 'wire' &&
        snappedGrid
      ) {
        const wp = gridToWorld(snappedGrid.x, snappedGrid.y);
        const ghostRing = new THREE.Mesh(
          new THREE.RingGeometry(0.42, 0.56, 28),
          new THREE.MeshBasicMaterial({ color: 0x38d9f5, side: THREE.DoubleSide })
        );
        ghostRing.rotation.x = -Math.PI / 2;
        ghostRing.position.set(wp.x, 0.06, wp.z);
        previewRoot.add(ghostRing);

        const ghostPost = new THREE.Mesh(
          new THREE.CylinderGeometry(0.05, 0.05, 0.55, 12),
          new THREE.MeshBasicMaterial({ color: 0x38d9f5, transparent: true, opacity: 0.65 })
        );
        ghostPost.position.set(wp.x, 0.28, wp.z);
        previewRoot.add(ghostPost);
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 || !engineRef.current) return;
      updatePointerNdc(e);
      raycaster.setFromCamera(pointer, camera);
      const cur = propsRef.current;

      // Priority 1: Place active component directly on 3D workbench
      if (cur.activeTool !== 'select' && cur.activeTool !== 'wire') {
        if (raycaster.ray.intersectPlane(groundPlane, groundHit)) {
          const snapped = worldToGrid(groundHit.x, groundHit.z);
          cur.onPlaceComponentAt(snapped.x, snapped.y);
          rebuildPreview(null, null);
        }
        return;
      }

      // Priority 2: Click a 3D Terminal Pin to start/complete a jumper wire
      const pinHits = raycaster.intersectObjects(engineRef.current.pinTargets, false);
      if (pinHits.length > 0) {
        const data = pinHits[0].object.userData as { compId: string; pinIdx: number };
        cur.onPinClick(data.compId, data.pinIdx);
        rebuildPreview(null, null);
        return;
      }

      // If wiring and user clicks empty space, cancel pending wire
      if (cur.pendingWireStart) {
        cur.onClearPendingWire();
        rebuildPreview(null, null);
        return;
      }

      // Priority 3: Click a 3D Component to select & begin grid drag
      const compHits = raycaster.intersectObjects(engineRef.current.compGroups, true);
      if (compHits.length > 0) {
        let obj: THREE.Object3D | null = compHits[0].object;
        while (obj && obj.userData?.hitType !== 'component') {
          obj = obj.parent;
        }
        if (obj?.userData?.compId) {
          const cid = obj.userData.compId as string;
          const comp = cur.components.find((c) => c.id === cid);
          if (comp && raycaster.ray.intersectPlane(groundPlane, groundHit)) {
            controls.enabled = false;
            const wp = gridToWorld(comp.x, comp.y);
            dragState = {
              compId: cid,
              offsetX: wp.x - groundHit.x,
              offsetZ: wp.z - groundHit.z,
              startScreenX: e.clientX,
              startScreenY: e.clientY,
              moved: false,
              snapshotTaken: false,
              lastGridX: comp.x,
              lastGridY: comp.y,
              kind: obj.userData.kind as ComponentKind,
            };
            cur.onSelectComponent(cid);
          }
          return;
        }
      }

      // Priority 4: Click a 3D Jumper Wire to select / recolor / delete
      const wireHits = raycaster.intersectObjects(engineRef.current.wireTargets, false);
      if (wireHits.length > 0) {
        const wid = wireHits[0].object.userData.wireId as string;
        cur.onSelectWire(wid);
        return;
      }

      bgDownPos = { x: e.clientX, y: e.clientY };
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!engineRef.current) return;
      const rect = updatePointerNdc(e);
      raycaster.setFromCamera(pointer, camera);
      const cur = propsRef.current;

      // Active 3D component drag
      if (dragState) {
        const distPx = Math.hypot(e.clientX - dragState.startScreenX, e.clientY - dragState.startScreenY);
        if (distPx > 4) {
          dragState.moved = true;
          if (!dragState.snapshotTaken) {
            cur.onDragStartSnapshot();
            dragState.snapshotTaken = true;
          }
        }
        if (dragState.moved && raycaster.ray.intersectPlane(groundPlane, groundHit)) {
          const snapped = worldToGrid(
            groundHit.x + dragState.offsetX,
            groundHit.z + dragState.offsetZ
          );
          if (snapped.x !== dragState.lastGridX || snapped.y !== dragState.lastGridY) {
            dragState.lastGridX = snapped.x;
            dragState.lastGridY = snapped.y;
            cur.onMoveComponent(dragState.compId, snapped.x, snapped.y);
          }
        }
        setHoverInfo(null);
        return;
      }

      // Hover feedback + live wire/placement preview
      const pinHits = raycaster.intersectObjects(engineRef.current.pinTargets, false);
      if (pinHits.length > 0) {
        const hitObj = pinHits[0].object;
        const { compLabel, pinName, pinVoltage } = hitObj.userData as {
          compLabel: string;
          pinName: string;
          pinVoltage: number;
        };
        const wp = new THREE.Vector3();
        hitObj.getWorldPosition(wp);
        hoverRing.position.set(wp.x, 0.22, wp.z);
        hoverRing.visible = true;
        renderer.domElement.style.cursor = 'crosshair';
        setHoverInfo({
          x: Math.min(e.clientX - rect.left + 14, Math.max(120, rect.width - 195)),
          y: Math.max(12, e.clientY - rect.top - 44),
          title: `${compLabel} · ${pinName}`,
          detail: `${Number(pinVoltage).toFixed(2)} V · Click to wire`,
        });
        rebuildPreview(wp, null);
        return;
      }

      hoverRing.visible = false;

      if (raycaster.ray.intersectPlane(groundPlane, groundHit)) {
        const snapped = worldToGrid(groundHit.x, groundHit.z);
        rebuildPreview(groundHit.clone(), snapped);
      } else {
        rebuildPreview(null, null);
      }

      if (cur.activeTool !== 'select' && cur.activeTool !== 'wire') {
        renderer.domElement.style.cursor = 'copy';
        setHoverInfo({
          x: Math.min(e.clientX - rect.left + 14, Math.max(120, rect.width - 195)),
          y: Math.max(12, e.clientY - rect.top - 44),
          title: `Place ${cur.activeTool}`,
          detail: 'Click bench to drop component',
        });
        return;
      }

      const compHits = raycaster.intersectObjects(engineRef.current.compGroups, true);
      if (compHits.length > 0) {
        let obj: THREE.Object3D | null = compHits[0].object;
        while (obj && obj.userData?.hitType !== 'component') obj = obj.parent;
        const cid = obj?.userData?.compId as string | undefined;
        const comp = cur.components.find((c) => c.id === cid);
        const tel = cid ? cur.simOutput.componentTelemetry[cid] : undefined;
        if (comp) {
          renderer.domElement.style.cursor = 'grab';
          setHoverInfo({
            x: Math.min(e.clientX - rect.left + 14, Math.max(120, rect.width - 195)),
            y: Math.max(12, e.clientY - rect.top - 44),
            title: `${comp.label} (${comp.value || comp.kind})`,
            detail: tel ? `${tel.voltageAcross}V · ${tel.currentMa} mA · Drag to move` : 'Drag to move',
          });
          return;
        }
      }

      const wireHits = raycaster.intersectObjects(engineRef.current.wireTargets, false);
      if (wireHits.length > 0) {
        const { fromLabel, toLabel, voltage } = wireHits[0].object.userData as {
          fromLabel: string;
          toLabel: string;
          voltage: number;
        };
        renderer.domElement.style.cursor = 'pointer';
        setHoverInfo({
          x: Math.min(e.clientX - rect.left + 14, Math.max(120, rect.width - 195)),
          y: Math.max(12, e.clientY - rect.top - 44),
          title: `${fromLabel} -> ${toLabel}`,
          detail: `${Number(voltage).toFixed(2)} V · Click to recolor / delete`,
        });
        return;
      }

      renderer.domElement.style.cursor = cur.pendingWireStart ? 'crosshair' : 'default';
      setHoverInfo(null);
    };

    const onPointerUp = (e: PointerEvent) => {
      if (dragState) {
        const finished = dragState;
        dragState = null;
        controls.enabled = true;
        if (
          !finished.moved &&
          (finished.kind === 'pushbutton' ||
            finished.kind === 'slide_switch' ||
            finished.kind === 'dip_switch' ||
            finished.kind === 'tilt_sensor')
        ) {
          propsRef.current.onToggleSwitch(finished.compId);
        }
        return;
      }

      // Click on empty bench deselects if pointer didn't orbit
      if (bgDownPos) {
        const moveDist = Math.hypot(e.clientX - bgDownPos.x, e.clientY - bgDownPos.y);
        bgDownPos = null;
        if (moveDist < 4 && propsRef.current.activeTool === 'select') {
          propsRef.current.onSelectComponent(null);
          propsRef.current.onSelectWire(null);
        }
      }
    };

    const onPointerLeave = () => {
      hoverRing.visible = false;
      setHoverInfo(null);
      if (dragState) {
        dragState = null;
        controls.enabled = true;
      }
      rebuildPreview(null, null);
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);

    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      const w = container.clientWidth || 720;
      const h = container.clientHeight || 480;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    let rafId = 0;
    let frameCount = 0;
    const clock = new THREE.Clock();
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      frameCount++;
      const t = clock.getElapsedTime();
      const eng = engineRef.current;
      if (eng) {
        for (const m of eng.motors) {
          m.shaft.rotation.x = t * Math.max(4, m.rpm / 220);
        }
        for (const s of eng.servos) {
          s.arm.rotation.y = (s.angleDeg * Math.PI) / 180 + Math.sin(t * 2.2) * 0.45;
        }
        for (const target of eng.animTargets) {
          if (target.type === 'spinX') {
            target.obj.rotation.x = t * target.speed;
          } else if (target.type === 'spinZ') {
            target.obj.rotation.z = t * target.speed;
          } else if (target.type === 'oscillateY') {
            target.obj.rotation.y = Math.sin(t * target.speed) * target.amp;
          } else if (target.type === 'slideX') {
            target.obj.position.x = Math.sin(t * target.speed) * target.amp;
          } else if (target.type === 'pulseEmissive') {
            target.mat.emissiveIntensity = target.base + Math.sin(t * target.speed) * target.amp;
          } else if (target.type === 'rainbowEmissive') {
            const hue = (t * target.speed) % 1;
            target.mat.emissive.setHSL(hue, 1, 0.5);
            target.mat.color.setHSL(hue, 0.9, 0.6);
          } else if (target.type === 'rainbowOffset') {
            const hue = (t * target.speed + target.offset) % 1;
            target.mat.emissive.setHSL(hue, 1, 0.5);
            target.mat.color.setHSL(hue, 0.9, 0.6);
          } else if (target.type === 'vibrate') {
            const ud = target.obj.userData as { __baseX?: number };
            if (ud.__baseX === undefined) ud.__baseX = target.obj.position.x;
            target.obj.position.x = ud.__baseX + Math.sin(t * target.speed) * target.amp;
          } else if (target.type === 'oscWave' && frameCount % 3 === 0) {
            target.drawFn(t * 3.2);
          }
        }
      }
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      disposeGroup(circuitRoot);
      disposeGroup(previewRoot);
      controls.dispose();
      renderer.dispose();
      engineRef.current = null;
    };
  }, [breadboardTex]);

  // Synchronize 3D Parts & Jumper Wires WITHOUT resetting camera or WebGL context!
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;

    disposeGroup(eng.circuitRoot);
    while (eng.circuitRoot.children.length > 0) {
      eng.circuitRoot.remove(eng.circuitRoot.children[0]);
    }
    eng.pinTargets = [];
    eng.wireTargets = [];
    eng.compGroups = [];
    eng.motors = [];
    eng.servos = [];
    eng.animTargets = [];

    // 1. Build Components
    for (const comp of components) {
      const tel = simOutput.componentTelemetry[comp.id];
      const isSelected = comp.id === selectedCompId;
      const switchClosed = switchStates[comp.id] ?? true;
      const potPct = potValues[comp.id] ?? 50;
      const pendingPinIdx =
        pendingWireStart?.compId === comp.id ? pendingWireStart.pin : null;

      const built = buildComponentMesh3D(
        comp,
        tel,
        isSelected,
        switchClosed,
        potPct,
        simOutput.isPowered,
        pendingPinIdx,
        simOutput.oscilloscope.vOut
      );
      const pos = gridToWorld(comp.x, comp.y);
      built.group.position.set(pos.x, 0, pos.z);
      built.group.rotation.y = (-comp.rotation * Math.PI) / 180;
      eng.circuitRoot.add(built.group);

      eng.compGroups.push(built.group);
      eng.pinTargets.push(...built.pinMeshes);
      if (built.animTargets.length > 0) {
        eng.animTargets.push(...built.animTargets);
      }
      if (tel?.energized && built.motorShaft) {
        eng.motors.push({ shaft: built.motorShaft, rpm: tel.rpm || 3000 });
      }
      if (tel?.energized && built.servoArm) {
        eng.servos.push({ arm: built.servoArm, angleDeg: tel.servoAngleDeg });
      }
    }

    // 2. Build Color-Coded Jumper Wires with Strain Relief Boots
    const collarMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5 });
    const wireHexMap: Record<'vcc' | 'gnd' | 'signal' | 'idle', number> = {
      vcc: 0xef4444,
      gnd: 0x1e293b,
      signal: 0x06b6d4,
      idle: 0x64748b,
    };

    for (const w of wires) {
      const c1 = components.find((c) => c.id === w.fromCompId);
      const c2 = components.find((c) => c.id === w.toCompId);
      if (!c1 || !c2) continue;

      const p1 = getWorldPin3D(c1, w.fromPin);
      const p2 = getWorldPin3D(c2, w.toPin);
      const mid = p1.clone().add(p2).multiplyScalar(0.5);
      mid.y += Math.min(1.45, 0.36 + p1.distanceTo(p2) * 0.24);

      const curve = new THREE.CatmullRomCurve3([p1, mid, p2]);
      const isWireSelected = w.id === selectedWireId;
      const tubeGeo = new THREE.TubeGeometry(curve, 22, isWireSelected ? 0.048 : 0.036, 8, false);

      const role = simOutput.wireColors[w.id] || 'idle';
      const isWireLive = simOutput.energizedWires.has(w.id);
      const resolvedHex =
        w.color && w.color !== 'auto' ? new THREE.Color(w.color).getHex() : wireHexMap[role];

      const wireMat = new THREE.MeshStandardMaterial({
        color: resolvedHex,
        emissive: isWireSelected ? 0x38d9f5 : isWireLive && role !== 'gnd' ? resolvedHex : 0x000000,
        emissiveIntensity: isWireSelected ? 0.75 : isWireLive && role !== 'gnd' ? 0.32 : 0,
        roughness: 0.32,
      });

      const wireMesh = new THREE.Mesh(tubeGeo, wireMat);
      wireMesh.castShadow = true;
      const pinVoltage = simOutput.componentTelemetry[c1.id]?.nodeVoltages?.[w.fromPin] ?? 0;
      wireMesh.userData = {
        hitType: 'wire',
        wireId: w.id,
        fromLabel: `${c1.label}.${getComponentPinName(c1.kind, w.fromPin)}`,
        toLabel: `${c2.label}.${getComponentPinName(c2.kind, w.toPin)}`,
        voltage: pinVoltage,
      };
      eng.circuitRoot.add(wireMesh);
      eng.wireTargets.push(wireMesh);

      [p1, p2].forEach((pt) => {
        const boot = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.14, 10), collarMat);
        boot.position.set(pt.x, 0.14, pt.z);
        eng.circuitRoot.add(boot);
      });
    }
  }, [components, wires, simOutput, selectedCompId, selectedWireId, switchStates, potValues, pendingWireStart]);

  const selectedComp = components.find((c) => c.id === selectedCompId) || null;
  const selectedWire = wires.find((w) => w.id === selectedWireId) || null;
  const selectedTel = selectedComp ? simOutput.componentTelemetry[selectedComp.id] : undefined;

  const handleResetCamera = () => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.camera.position.set(0, 7.8, 7.6);
    eng.controls.target.set(0, 0, 0);
    eng.controls.update();
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#03070e]">
      <div ref={mountRef} className="h-full w-full" />

      {/* Top-Left Live Electrical Telemetry HUD */}
      <div className="pointer-events-none absolute top-3 left-3 flex flex-col gap-1.5">
        <div className="pointer-events-auto inline-flex items-center gap-3 rounded-lg border border-white/[0.1] bg-[#040810]/90 px-3 py-1.5 font-mono text-[10.5px] text-[#d6e6f5] backdrop-blur-md">
          <span>
            I_total: <strong className="text-[#38d9f5]">{simOutput.totalCurrentMa} mA</strong>
          </span>
          <span>
            P_total: <strong className="text-[#38d9f5]">{simOutput.totalPowerMw} mW</strong>
          </span>
          <button
            type="button"
            onClick={handleResetCamera}
            title="Reset 3D Camera"
            className="ml-1 inline-flex items-center gap-1 rounded border border-white/[0.08] px-1.5 py-0.5 text-[10px] text-[#8eb4cc] hover:border-[#38d9f5]/40 hover:text-white cursor-pointer"
          >
            <Maximize2 className="h-3 w-3" />
            <span>Reset View</span>
          </button>
        </div>

        {simOutput.warnings.length > 0 && (
          <div className="max-w-xs rounded-lg border border-amber-500/45 bg-amber-950/90 px-3 py-1.5 font-mono text-[10.5px] text-amber-200 backdrop-blur-md shadow-[0_0_20px_rgba(245,158,11,0.2)]">
            {simOutput.warnings[0]}
          </div>
        )}
      </div>

      {/* Top-Right Tinkercad Jumper Color Bar & Selected Part/Wire Actions */}
      <div className="absolute top-3 right-3 flex flex-col items-end gap-2">
        <div className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#040810]/90 px-2.5 py-1.5 backdrop-blur-md">
          <Cable className="h-3.5 w-3.5 text-[#38d9f5]" />
          <span className="font-mono text-[10px] text-[#7aa2b8] mr-1">Wire</span>
          {WIRE_PALETTE.map((swatch) => {
            const active = selectedWire
              ? (selectedWire.color || 'auto') === swatch.id
              : activeWireColor === swatch.id;
            return (
              <button
                key={swatch.id}
                type="button"
                title={swatch.label}
                onClick={() => {
                  onActiveWireColorChange(swatch.id);
                  if (selectedWire) {
                    onChangeWireColor(selectedWire.id, swatch.id);
                  }
                }}
                className={`h-4 w-4 rounded-full border transition-transform cursor-pointer ${
                  active ? 'scale-115 border-white ring-2 ring-[#38d9f5]/60' : 'border-white/25 hover:scale-110'
                }`}
                style={{
                  background:
                    swatch.id === 'auto'
                      ? 'conic-gradient(#ef4444 0deg 120deg, #06b6d4 120deg 240deg, #64748b 240deg 360deg)'
                      : swatch.hex,
                }}
              />
            );
          })}

          {selectedWire && (
            <button
              type="button"
              onClick={() => onDeleteWire(selectedWire.id)}
              title="Delete Selected Wire"
              className="ml-1 inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-950/60 px-1.5 py-0.5 font-mono text-[10px] text-rose-200 hover:bg-rose-500/30 cursor-pointer"
            >
              <Trash2 className="h-3 w-3" />
              <span>Delete</span>
            </button>
          )}
        </div>

        {/* Floating Quick Part Inspector in 3D View */}
        {selectedComp && (
          <div className="w-60 rounded-xl border border-[#38d9f5]/35 bg-[#040a14]/92 p-2.5 backdrop-blur-md shadow-xl space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="font-mono text-[11px] font-semibold text-white truncate">
                  {selectedComp.label} · {selectedComp.value || selectedComp.kind}
                </div>
                {selectedTel && (
                  <div className="font-mono text-[10px] text-[#38d9f5]">
                    {selectedTel.voltageAcross}V · {selectedTel.currentMa} mA · {selectedTel.powerMw} mW
                  </div>
                )}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => onRotateComponent(selectedComp.id)}
                  title="Rotate 90 deg (R)"
                  className="rounded-md border border-white/[0.08] p-1 text-[#9bb3c7] hover:border-[#38d9f5]/45 hover:text-white cursor-pointer"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteComponent(selectedComp.id)}
                  title="Delete Component (Del)"
                  className="rounded-md border border-white/[0.08] p-1 text-[#9bb3c7] hover:border-rose-500/45 hover:text-rose-300 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {selectedComp.kind === 'potentiometer' && (
              <div>
                <div className="flex items-center justify-between font-mono text-[10px] text-[#8eb4cc] mb-1">
                  <span>3D Wiper Dial</span>
                  <span>{potValues[selectedComp.id] ?? 50}%</span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={100}
                  value={potValues[selectedComp.id] ?? 50}
                  onChange={(e) => onChangePotValue(selectedComp.id, Number(e.target.value))}
                  className="w-full accent-[#38d9f5] cursor-pointer"
                />
              </div>
            )}

            {(selectedComp.kind === 'pushbutton' ||
              selectedComp.kind === 'slide_switch' ||
              selectedComp.kind === 'dip_switch' ||
              selectedComp.kind === 'tilt_sensor') && (
              <button
                type="button"
                onClick={() => onToggleSwitch(selectedComp.id)}
                className="w-full rounded-md border border-[#38d9f5]/35 bg-[#38d9f5]/15 py-1 font-mono text-[10.5px] text-[#7ceeff] hover:bg-[#38d9f5]/25 cursor-pointer"
              >
                {(switchStates[selectedComp.id] ?? true) ? 'Switch: Closed' : 'Switch: Open'}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Projected Hover HUD Tooltip for 3D Pins, Components & Wires */}
      {hoverInfo && (
        <div
          className="pointer-events-none absolute z-20 rounded-lg border border-[#38d9f5]/45 bg-[#040a14]/95 px-2.5 py-1.5 backdrop-blur-md shadow-lg"
          style={{
            left: hoverInfo.x,
            top: hoverInfo.y,
          }}
        >
          <div className="font-mono text-[10.5px] font-semibold text-[#e6f4ff]">{hoverInfo.title}</div>
          <div className="font-mono text-[9.5px] text-[#38d9f5]">{hoverInfo.detail}</div>
        </div>
      )}

      {/* Bottom Mode Guidance */}
      <div className="pointer-events-none absolute bottom-3 left-3 rounded-lg border border-white/[0.08] bg-[#040810]/90 px-3 py-1.5 font-mono text-[10.5px] text-[#8eb4cc] backdrop-blur-md">
        {activeTool !== 'select' && activeTool !== 'wire'
          ? `Click breadboard to drop ${activeTool} · Esc Cancel`
          : pendingWireStart
            ? 'Click any glowing 3D pin to complete jumper wire · Esc Cancel'
            : 'Drag 3D parts to move · Click any pin to wire · Orbit on empty desk'}
      </div>
    </div>
  );
}
