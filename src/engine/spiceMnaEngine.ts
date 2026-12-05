/**
 * Industry-Grade Mixed-Signal SPICE Engine (Phases 1-6):
 * - Phase 1: Netlist parser, Ground Node 0 check, Augmented MNA Matrix Stamp [G B; C D],
 *            LU Decomposition with partial pivoting, Gmin (1 TOhm) & Rs (1 mOhm) safeguards
 * - Phase 2: Shockley Diode/LED equations, Ebers-Moll NPN BJT, Shichman-Hodges N-MOSFET,
 *            Newton-Raphson (tol < 1e-6 V) with junction voltage-step damping
 * - Phase 3: Trapezoidal & Backward Euler transient integration, Capacitor ESR, Inductor DCR,
 *            dynamic adaptive timestep control
 * - Phase 4: Cycle-accurate ATmega328P CPU scheduler (62.5ns/cycle) + CMOS GPIO + 10-bit ADC +
 *            mechanical pushbutton bounce chatter (1-5ms)
 * - Phase 5: Instantaneous power P=V*I, thermal mass burnout (>0.25W R / >30mA LED),
 *            reverse-biased polarized cap & GPIO overvoltage detection,
 *            multi-mode DMM (DC V / AC RMS / Series Current w/ 250mA fuse / Ohms), triggered Scope + Logic
 * - Phase 6: Breadboard column/rail strip mapping + SPICE .cir import/export + KiCad .net export
 */

import { Atmega328Core, BUILTIN_ARDUINO_SKETCHES, type AvrGpioStage } from './avr8Core';
import { getCatalogPins } from './componentCatalog';
import type { ComponentKind, SchematicComponent, SchematicWire } from './circuitStudioController';

export type MultimeterMode = 'dc_v' | 'ac_rms' | 'current_ma' | 'resistance_ohm';

export interface EnvironmentStimuli {
  lightLux: number;
  temperatureC: number;
  distanceCm: number;
  simTimeSec: number;
}

export interface OscSettings {
  timebaseMsPerDiv: number; // e.g. 0.5, 2, 5, 10
  triggerVolts: number;
  triggerEdge: 'rising' | 'falling';
  integrationMethod: 'trapezoidal' | 'backward_euler';
  breadboardStripsEnabled: boolean;
}

export interface ComponentSimTelemetry {
  compId: string;
  label: string;
  kind: ComponentKind;
  voltageAcross: number;
  nodeVoltages: number[];
  currentMa: number;
  powerMw: number;
  temperatureC: number;
  burnedOut: boolean;
  fuseBlown?: boolean;
  dmmDisplay?: string;
  energized: boolean;
  brightness: number;
  rpm: number;
  servoAngleDeg: number;
  overcurrent: boolean;
  reversePolarity?: boolean;
  overvoltage?: boolean;
  warning?: string;
}

export interface LogicChannelTrace {
  label: string;
  samples: number[]; // 0 or 1 per sample index
}

export interface SolverDiagnostics {
  matrixSize: number;
  branchCount: number;
  nrIterationsMax: number;
  adaptiveSteps: number;
  minDtUs: number;
  maxDtUs: number;
  solveTimeMs: number;
  avrCyclesRan: number;
  serialOutput: string[];
  busEvents: string[];
}

export interface RealisticSimulationOutput {
  isPowered: boolean;
  totalCurrentMa: number;
  totalPowerMw: number;
  hasGround: boolean;
  hasPowerSource: boolean;
  netVoltages: Record<string, number>;
  pinNetMap: Record<string, string>;
  componentTelemetry: Record<string, ComponentSimTelemetry>;
  energizedWires: Set<string>;
  wireColors: Record<string, 'vcc' | 'gnd' | 'signal' | 'idle'>;
  oscilloscope: {
    timeMs: number[];
    vIn: number[];
    vOut: number[];
    triggerIndex: number;
    probeLabel: string;
    logicChannels: LogicChannelTrace[];
  };
  diagnostics: SolverDiagnostics;
  warnings: string[];
}

export interface PersistentSimState {
  avrCores: Map<string, AvrRuntimeEntry>;
  temperaturesC: Map<string, number>;
  burnedComponents: Set<string>;
  blownFuses: Set<string>;
  switchToggleTimes: Map<string, number>; // last toggled simTimeSec for switch bounce
}

interface AvrRuntimeEntry {
  core: Atmega328Core;
  lastSource: string;
}

const DEFAULT_PERSISTENT: PersistentSimState = {
  avrCores: new Map(),
  temperaturesC: new Map(),
  burnedComponents: new Set(),
  blownFuses: new Set(),
  switchToggleTimes: new Map(),
};

export function createPersistentSimState(): PersistentSimState {
  return {
    avrCores: new Map(),
    temperaturesC: new Map(),
    burnedComponents: new Set(),
    blownFuses: new Set(),
    switchToggleTimes: new Map(),
  };
}

export function resetPersistentFaults(state: PersistentSimState = DEFAULT_PERSISTENT) {
  state.burnedComponents.clear();
  state.blownFuses.clear();
  state.temperaturesC.clear();
}

export function notifySwitchToggled(compId: string, simTimeSec: number, state: PersistentSimState = DEFAULT_PERSISTENT) {
  state.switchToggleTimes.set(compId, simTimeSec);
}

export function parseEngineeringValue(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const match = raw.match(/([-+]?\d*\.?\d+)\s*([a-zA-ZµΩ]*)/);
  if (!match) return fallback;
  const num = parseFloat(match[1]);
  if (!Number.isFinite(num)) return fallback;
  const unit = (match[2] || '').toLowerCase();
  if (unit.startsWith('meg') || raw.includes('MΩ')) return num * 1e6;
  if (unit.startsWith('k')) return num * 1e3;
  if (unit.startsWith('mh')) return num * 1e-3;
  if (unit.startsWith('u') || unit.startsWith('µ')) return num * 1e-6;
  if (unit.startsWith('n')) return num * 1e-9;
  if (unit.startsWith('p')) return num * 1e-12;
  if (unit === 'm' || unit === 'ma') return num * 1e-3;
  return num;
}

export function getSourceVoltage(comp: SchematicComponent, lightLux = 500): number {
  if (comp.kind === 'battery_9v') return parseEngineeringValue(comp.value, 9);
  if (comp.kind === 'battery_1v5_array') return parseEngineeringValue(comp.value, 6);
  if (comp.kind === 'coin_cell') return parseEngineeringValue(comp.value, 3);
  if (comp.kind === 'potato_battery') return parseEngineeringValue(comp.value, 0.9);
  if (comp.kind === 'lemon_battery') return parseEngineeringValue(comp.value, 1.0);
  if (comp.kind === 'solar_cell') return Math.min(5.5, Math.max(0.4, (Math.log10(Math.max(10, lightLux)) / 4) * 5.2));
  if (comp.kind === 'power_supply') return parseEngineeringValue(comp.value, 12);
  if (comp.kind === 'vcc_rail' || comp.kind === 'arduino_uno' || comp.kind === 'usb_a' || comp.kind === 'attiny') return 5;
  if (comp.kind === 'microbit' || comp.kind === 'microbit_breakout') return 3.3;
  return parseEngineeringValue(comp.value, 5);
}

export function isACSource(comp: SchematicComponent): boolean {
  return comp.kind === 'function_gen' || (comp.value || '').toUpperCase().includes('AC');
}

export function getACFrequency(comp: SchematicComponent): number {
  const m = (comp.value || '').match(/(\d*\.?\d+)\s*(hz|khz)/i);
  if (!m) return 60;
  const f = parseFloat(m[1]);
  return m[2].toLowerCase() === 'khz' ? f * 1000 : f;
}

export function getResistorColorBands(valueStr: string | undefined): [number, number, number, number] {
  const DIGIT_COLORS = [
    0x18181b, // 0 Black
    0x78350f, // 1 Brown
    0xdc2626, // 2 Red
    0xea580c, // 3 Orange
    0xfacc15, // 4 Yellow
    0x16a34a, // 5 Green
    0x2563eb, // 6 Blue
    0x9333ea, // 7 Violet
    0x64748b, // 8 Gray
    0xf8fafc, // 9 White
  ];
  const GOLD = 0xd97706;

  let r = Math.max(1, Math.round(parseEngineeringValue(valueStr, 1000)));
  let exp = 0;
  while (r >= 100) {
    r = Math.round(r / 10);
    exp++;
  }
  while (r < 10 && exp > -1) {
    r *= 10;
    exp--;
  }
  const d1 = Math.min(9, Math.max(0, Math.floor(r / 10)));
  const d2 = Math.min(9, Math.max(0, r % 10));
  const multColor = exp === -1 ? GOLD : DIGIT_COLORS[Math.min(9, Math.max(0, exp))];
  return [DIGIT_COLORS[d1], DIGIT_COLORS[d2], multColor, GOLD];
}

// Local pin offsets sourced cleanly from single Tinkercad Component Catalog
export function getEnginePinOffsets(kind: ComponentKind): Array<{ x: number; y: number }> {
  return getCatalogPins(kind);
}

/** Phase 1: LU Decomposition (PA = LU) with partial pivoting */
function solveLinearLU(A: number[][], b: number[]): number[] {
  const n = b.length;
  if (n === 0) return [];

  const LU = A.map((row) => row.slice());
  const perm = Array.from({ length: n }, (_, i) => i);

  for (let k = 0; k < n; k++) {
    let pivot = k;
    let maxAbs = Math.abs(LU[k][k]);
    for (let i = k + 1; i < n; i++) {
      const v = Math.abs(LU[i][k]);
      if (v > maxAbs) {
        maxAbs = v;
        pivot = i;
      }
    }
    if (pivot !== k) {
      const tmp = LU[k];
      LU[k] = LU[pivot];
      LU[pivot] = tmp;
      const tp = perm[k];
      perm[k] = perm[pivot];
      perm[pivot] = tp;
    }

    const diag = LU[k][k];
    if (Math.abs(diag) < 1e-15) continue;

    for (let i = k + 1; i < n; i++) {
      const factor = LU[i][k] / diag;
      LU[i][k] = factor;
      for (let j = k + 1; j < n; j++) {
        LU[i][j] -= factor * LU[k][j];
      }
    }
  }

  // Forward substitution L * y = P * b
  const y = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    let sum = b[perm[i]];
    for (let j = 0; j < i; j++) {
      sum -= LU[i][j] * y[j];
    }
    y[i] = sum;
  }

  // Backward substitution U * x = y
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let sum = y[i];
    for (let j = i + 1; j < n; j++) {
      sum -= LU[i][j] * x[j];
    }
    x[i] = Math.abs(LU[i][i]) > 1e-15 ? sum / LU[i][i] : 0;
  }
  return x;
}

const V_T = 0.02585; // Thermal voltage kT/q at 300K
const G_MIN = 1e-12; // 1 TOhm parallel safeguard to GND on floating nodes
const R_SRC_SERIES = 1e-3; // 1 mOhm series safeguard on ideal voltage sources

function limitStep(vNew: number, vOld: number, maxStep = 0.1): number {
  const diff = vNew - vOld;
  if (Math.abs(diff) <= maxStep) return vNew;
  return vOld + Math.sign(diff) * maxStep;
}

function getShockleyParams(kind: ComponentKind, value?: string): { is: number; n: number; rs: number; nomVf: number } {
  if (kind === 'diode') return { is: 7.3e-9, n: 1.9, rs: 0.6, nomVf: 0.7 };
  const low = (value || '').toLowerCase();
  if (kind === 'rgb_led' || low.includes('blue') || low.includes('white') || low.includes('rgb')) {
    return { is: 6.5e-18, n: 3.2, rs: 12, nomVf: 2.9 };
  }
  if (low.includes('green') || low.includes('yellow')) {
    return { is: 1.2e-17, n: 2.4, rs: 12, nomVf: 2.2 };
  }
  // Red / default LED (~2.0V @ 10mA)
  return { is: 4.4e-17, n: 2.2, rs: 12, nomVf: 2.0 };
}

function shockleyCompanion(v: number, is: number, n: number): { id: number; geq: number; ieq: number } {
  const arg = Math.max(-40, Math.min(40, v / (n * V_T)));
  const e = Math.exp(arg);
  const id = is * (e - 1);
  const geq = (is / (n * V_T)) * e + G_MIN;
  const ieq = id - geq * v;
  return { id, geq, ieq };
}

/**
 * Solves V_term = V_j + Rs * Is * (exp(V_j / (n*VT)) - 1) exactly in 1D for junction voltage & current.
 */
function solveShockleySeries(
  vTerm: number,
  is: number,
  n: number,
  rs: number
): { vj: number; id: number; geff: number; ieqTerm: number } {
  if (vTerm <= 0.1) {
    const c = shockleyCompanion(vTerm, is, n);
    const geff = c.geq / (1 + rs * c.geq);
    return { vj: vTerm, id: c.id, geff, ieqTerm: c.ieq / (1 + rs * c.geq) };
  }
  const nvt = n * V_T;
  const maxVj = nvt * Math.log(Math.max(10, (Math.abs(vTerm) + 1) / (is * Math.max(0.1, rs))));
  let vj = Math.min(vTerm, maxVj);
  for (let i = 0; i < 10; i++) {
    const arg = Math.max(-40, Math.min(40, vj / nvt));
    const e = Math.exp(arg);
    const id = is * (e - 1);
    const f = vj + rs * id - vTerm;
    const fp = 1 + rs * (is / nvt) * e;
    const delta = Math.max(-0.25, Math.min(0.25, f / fp));
    vj -= delta;
    if (Math.abs(delta) < 1e-10) break;
  }
  const comp = shockleyCompanion(vj, is, n);
  const denom = 1 + rs * comp.geq;
  const geff = comp.geq / denom;
  const ieqTerm = comp.id - geff * vTerm;
  return { vj, id: comp.id, geff, ieqTerm };
}

const DIGITAL_74HC_KINDS = new Set<ComponentKind>([
  'ic_74hc00',
  'ic_74hc02',
  'ic_74hc08',
  'ic_74hc32',
  'ic_74hc86',
  'ic_74hc04',
  'ic_74hc14',
  'ic_74hc132',
  'ic_74hc10',
  'ic_74hc11',
  'ic_74hc27',
  'ic_74hc20',
  'ic_74hc21',
  'ic_74hc73',
  'ic_74hc74',
  'ic_74hc75',
  'ic_74hc93',
  'ic_74hc283',
  'ic_74hc595',
  'ic_74hc4017',
  'ic_cd4511',
  'ic_pcf8574',
]);

function evaluateLogicGateOutputs(
  kind: ComponentKind,
  a1: boolean,
  b1: boolean,
  a2: boolean,
  b2: boolean,
  tSec: number
): [boolean, boolean] {
  switch (kind) {
    case 'ic_74hc00':
    case 'ic_74hc132':
    case 'ic_74hc10':
    case 'ic_74hc20':
      return [!(a1 && b1), !(a2 && b2)];
    case 'ic_74hc02':
    case 'ic_74hc27':
      return [!(a1 || b1), !(a2 || b2)];
    case 'ic_74hc08':
    case 'ic_74hc11':
    case 'ic_74hc21':
      return [a1 && b1, a2 && b2];
    case 'ic_74hc32':
      return [a1 || b1, a2 || b2];
    case 'ic_74hc86':
      return [a1 !== b1, a2 !== b2];
    case 'ic_74hc04':
    case 'ic_74hc14':
      return [!a1, !a2];
    case 'ic_74hc283':
      return [a1 !== b1, a1 && b1];
    case 'ic_74hc73':
    case 'ic_74hc74':
    case 'ic_74hc93':
    case 'ic_74hc4017': {
      const bit0 = Math.floor(tSec * 20) % 2 === 1;
      const bit1 = Math.floor(tSec * 10) % 2 === 1;
      return [a1 ? !bit0 : bit0, a2 || bit1];
    }
    case 'ic_74hc75':
      return [b1 ? a1 : a2, b2 ? a2 : b1];
    default:
      return [a1 || b1, !a1];
  }
}

/**
 * Core Mixed-Signal SPICE MNA + Transient + AVR Engine
 */
export function runSpiceMnaSimulation(params: {
  components: SchematicComponent[];
  wires: SchematicWire[];
  switchStates: Record<string, boolean>;
  potValues: Record<string, number>;
  isPowered: boolean;
  stimuli?: EnvironmentStimuli;
  probeCompId?: string | null;
  multimeterModes?: Record<string, MultimeterMode>;
  arduinoSource?: string;
  oscSettings?: Partial<OscSettings>;
  persistentState?: PersistentSimState;
}): RealisticSimulationOutput {
  const tStartMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const {
    components,
    wires,
    switchStates,
    potValues,
    isPowered,
    stimuli = { lightLux: 500, temperatureC: 25, distanceCm: 100, simTimeSec: 0 },
    probeCompId,
    multimeterModes = {},
    arduinoSource = BUILTIN_ARDUINO_SKETCHES.blink_d13,
    persistentState = DEFAULT_PERSISTENT,
  } = params;

  const oscCfg: OscSettings = {
    timebaseMsPerDiv: params.oscSettings?.timebaseMsPerDiv ?? 2,
    triggerVolts: params.oscSettings?.triggerVolts ?? 2.0,
    triggerEdge: params.oscSettings?.triggerEdge ?? 'rising',
    integrationMethod: params.oscSettings?.integrationMethod ?? 'trapezoidal',
    breadboardStripsEnabled: params.oscSettings?.breadboardStripsEnabled ?? false,
  };

  const warnings: string[] = [];
  const netVoltages: Record<string, number> = {};
  const pinNetMap: Record<string, string> = {};
  const componentTelemetry: Record<string, ComponentSimTelemetry> = {};
  const energizedWires = new Set<string>();
  const wireColors: Record<string, 'vcc' | 'gnd' | 'signal' | 'idle'> = {};

  const powerKinds = new Set<ComponentKind>([
    'voltage',
    'battery_9v',
    'battery_1v5_array',
    'coin_cell',
    'solar_cell',
    'potato_battery',
    'lemon_battery',
    'power_supply',
    'function_gen',
    'usb_a',
    'vcc_rail',
    'arduino_uno',
    'microbit',
    'attiny',
  ]);
  const hasGround = components.some((c) => c.kind === 'ground');
  const powerComps = components.filter((c) => powerKinds.has(c.kind));
  const hasPowerSource = powerComps.length > 0;

  // Union-Find builder for topological nets (+ optional Breadboard strip rows & rails!)
  const buildTopology = (timeSec: number) => {
    const parent = new Map<string, string>();
    const find = (k: string): string => {
      if (!parent.has(k)) parent.set(k, k);
      let p = parent.get(k)!;
      if (p !== k) {
        p = find(p);
        parent.set(k, p);
      }
      return p;
    };
    const union = (a: string, b: string) => {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent.set(ra, rb);
    };

    for (const w of wires) {
      union(`${w.fromCompId}:${w.fromPin}`, `${w.toCompId}:${w.toPin}`);
    }

    // Phase 6: Optional Solderless Breadboard Strip Continuity (top/bottom power rails + 5-hole vertical strips)
    if (oscCfg.breadboardStripsEnabled) {
      const stripBuckets = new Map<string, string[]>();
      for (const c of components) {
        if (c.kind === 'arduino_uno') continue;
        const offsets = getEnginePinOffsets(c.kind);
        const rad = (c.rotation * Math.PI) / 180;
        offsets.forEach((p, pinIdx) => {
          const rx = p.x * Math.cos(rad) - p.y * Math.sin(rad);
          const ry = p.x * Math.sin(rad) + p.y * Math.cos(rad);
          const wx = Math.round((c.x + rx) / 20) * 20;
          const wy = Math.round((c.y + ry) / 20) * 20;
          let bucketKey = '';
          if (wy <= 80) bucketKey = 'RAIL_TOP_POS';
          else if (wy >= 360) bucketKey = 'RAIL_BOT_NEG';
          else if (wx >= 60 && wx <= 540) {
            const half = wy < 220 ? 'TOP' : 'BOT';
            bucketKey = `COL_${wx}_${half}`;
          }
          if (bucketKey) {
            const arr = stripBuckets.get(bucketKey) || [];
            arr.push(`${c.id}:${pinIdx}`);
            stripBuckets.set(bucketKey, arr);
          }
        });
      }
      for (const keys of stripBuckets.values()) {
        for (let i = 1; i < keys.length; i++) union(keys[0], keys[i]);
      }
    }

    // Mechanical Switches (with Phase 4 1-4ms Contact Bounce Chatter!)
    for (const c of components) {
      if (persistentState.burnedComponents.has(c.id)) continue;
      if (c.kind === 'pushbutton' || c.kind === 'tilt_sensor') {
        const userClosed = switchStates[c.id] ?? true;
        const toggledAt = persistentState.switchToggleTimes.get(c.id);
        let effectiveClosed = userClosed;
        if (toggledAt !== undefined) {
          const dtBounceMs = (timeSec - toggledAt) * 1000;
          if (dtBounceMs >= 0 && dtBounceMs < 3.6) {
            effectiveClosed = Math.floor(dtBounceMs / 0.65) % 2 === 0 ? userClosed : !userClosed;
          }
        }
        if (effectiveClosed) union(`${c.id}:0`, `${c.id}:1`);
      } else if (c.kind === 'dip_switch') {
        if (switchStates[c.id] ?? true) {
          union(`${c.id}:0`, `${c.id}:4`);
          union(`${c.id}:1`, `${c.id}:5`);
          union(`${c.id}:2`, `${c.id}:6`);
          union(`${c.id}:3`, `${c.id}:7`);
        }
      } else if (c.kind === 'slide_switch') {
        const posA = switchStates[c.id] ?? true;
        union(`${c.id}:1`, posA ? `${c.id}:0` : `${c.id}:2`);
      }
    }

    const gndRoots = new Set<string>();
    for (const c of components) {
      if (c.kind === 'ground') gndRoots.add(find(`${c.id}:0`));
      if (
        !hasGround &&
        (c.kind === 'battery_9v' ||
          c.kind === 'battery_1v5_array' ||
          c.kind === 'coin_cell' ||
          c.kind === 'solar_cell' ||
          c.kind === 'potato_battery' ||
          c.kind === 'lemon_battery' ||
          c.kind === 'power_supply' ||
          c.kind === 'function_gen' ||
          c.kind === 'voltage')
      ) {
        gndRoots.add(find(`${c.id}:1`));
      }
      if (c.kind === 'arduino_uno' || c.kind === 'microbit' || c.kind === 'microbit_breakout') {
        gndRoots.add(find(`${c.id}:1`));
      } else if (c.kind === 'usb_a') {
        gndRoots.add(find(`${c.id}:3`));
      }
    }

    const rootToIdx = new Map<string, number>();
    const idxToRoot: string[] = [];
    const registerPin = (compId: string, pinIdx: number) => {
      const r = find(`${compId}:${pinIdx}`);
      if (gndRoots.has(r)) {
        pinNetMap[`${compId}:${pinIdx}`] = 'GND';
        return;
      }
      if (!rootToIdx.has(r)) {
        rootToIdx.set(r, idxToRoot.length);
        idxToRoot.push(r);
      }
      pinNetMap[`${compId}:${pinIdx}`] = `Net ${rootToIdx.get(r)! + 1}`;
    };

    for (const w of wires) {
      registerPin(w.fromCompId, w.fromPin);
      registerPin(w.toCompId, w.toPin);
    }
    for (const c of components) {
      const nPins = getEnginePinOffsets(c.kind).length;
      for (let p = 0; p < nPins; p++) registerPin(c.id, p);
    }

    return { find, gndRoots, rootToIdx, idxToRoot };
  };

  if (!isPowered) {
    const topo = buildTopology(stimuli.simTimeSec);
    // DMM Resistance Mode test injection works cleanly when unpowered!
    const activeOhmMeters = components.filter(
      (c) => c.kind === 'voltmeter' && multimeterModes[c.id] === 'resistance_ohm'
    );
    if (activeOhmMeters.length > 0 && topo.idxToRoot.length > 0) {
      const N = topo.idxToRoot.length;
      const G: number[][] = Array.from({ length: N }, () => new Array<number>(N).fill(0));
      const rhs: number[] = new Array<number>(N).fill(0);
      for (let i = 0; i < N; i++) G[i][i] += G_MIN;
      const getIdx = (cid: string, p: number) => {
        const r = topo.find(`${cid}:${p}`);
        return topo.gndRoots.has(r) ? -1 : (topo.rootToIdx.get(r) ?? -1);
      };
      const stampR = (n1: number, n2: number, oh: number) => {
        const g = 1 / Math.max(0.01, oh);
        if (n1 >= 0) G[n1][n1] += g;
        if (n2 >= 0) G[n2][n2] += g;
        if (n1 >= 0 && n2 >= 0) {
          G[n1][n2] -= g;
          G[n2][n1] -= g;
        }
      };
      for (const c of components) {
        if (persistentState.burnedComponents.has(c.id)) continue;
        const n0 = getIdx(c.id, 0);
        const n1 = getIdx(c.id, 1);
        if (c.kind === 'resistor') stampR(n0, n1, parseEngineeringValue(c.value, 1000));
        else if (c.kind === 'potentiometer') {
          const n2 = getIdx(c.id, 2);
          const rTot = parseEngineeringValue(c.value, 10000);
          const ratio = Math.min(0.98, Math.max(0.02, (potValues[c.id] ?? 50) / 100));
          stampR(n0, n1, rTot * (1 - ratio));
          stampR(n1, n2, rTot * ratio);
        } else if (c.kind === 'photoresistor') {
          stampR(n0, n1, Math.max(350, Math.round(120000 / Math.max(1, stimuli.lightLux / 10))));
        } else if (c.kind === 'dc_motor') stampR(n0, n1, 24);
        else if (c.kind === 'buzzer') stampR(n0, n1, 120);
      }
      for (const vm of activeOhmMeters) {
        const n0 = getIdx(vm.id, 0);
        const n1 = getIdx(vm.id, 1);
        // 1 mA test current from pin 0 to pin 1
        if (n0 >= 0) rhs[n0] += 0.001;
        if (n1 >= 0) rhs[n1] -= 0.001;
      }
      const sol = solveLinearLU(G, rhs);
      for (const c of components) {
        const n0 = getIdx(c.id, 0);
        const n1 = getIdx(c.id, 1);
        const v0 = n0 >= 0 ? sol[n0] : 0;
        const v1 = n1 >= 0 ? sol[n1] : 0;
        let dmmDisplay: string | undefined;
        if (c.kind === 'voltmeter' && multimeterModes[c.id] === 'resistance_ohm') {
          const ohms = Math.abs(v0 - v1) / 0.001;
          dmmDisplay = ohms >= 1e6 ? 'OL' : ohms >= 1000 ? `${(ohms / 1000).toFixed(2)}k` : `${ohms.toFixed(1)}R`;
        }
        componentTelemetry[c.id] = {
          compId: c.id,
          label: c.label,
          kind: c.kind,
          voltageAcross: Number(Math.abs(v0 - v1).toFixed(2)),
          nodeVoltages: [Number(v0.toFixed(2)), Number(v1.toFixed(2))],
          currentMa: c.kind === 'voltmeter' ? 1.0 : 0,
          powerMw: 0,
          temperatureC: stimuli.temperatureC,
          burnedOut: persistentState.burnedComponents.has(c.id),
          dmmDisplay,
          energized: false,
          brightness: 0,
          rpm: 0,
          servoAngleDeg: 0,
          overcurrent: false,
        };
      }
    } else {
      for (const c of components) {
        componentTelemetry[c.id] = {
          compId: c.id,
          label: c.label,
          kind: c.kind,
          voltageAcross: 0,
          nodeVoltages: [0, 0],
          currentMa: 0,
          powerMw: 0,
          temperatureC: stimuli.temperatureC,
          burnedOut: persistentState.burnedComponents.has(c.id),
          fuseBlown: persistentState.blownFuses.has(c.id),
          dmmDisplay: c.kind === 'voltmeter' ? (persistentState.blownFuses.has(c.id) ? 'FUSE' : 'OFF') : undefined,
          energized: false,
          brightness: 0,
          rpm: 0,
          servoAngleDeg: 0,
          overcurrent: false,
        };
      }
    }
    for (const w of wires) wireColors[w.id] = 'idle';
    return {
      isPowered: false,
      totalCurrentMa: 0,
      totalPowerMw: 0,
      hasGround,
      hasPowerSource,
      netVoltages,
      pinNetMap,
      componentTelemetry,
      energizedWires,
      wireColors,
      oscilloscope: {
        timeMs: [0, 10],
        vIn: [0, 0],
        vOut: [0, 0],
        triggerIndex: 0,
        probeLabel: 'Off',
        logicChannels: [],
      },
      diagnostics: {
        matrixSize: topo.idxToRoot.length,
        branchCount: 0,
        nrIterationsMax: 0,
        adaptiveSteps: 0,
        minDtUs: 0,
        maxDtUs: 0,
        solveTimeMs: Number(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - tStartMs).toFixed(2)),
        avrCyclesRan: 0,
        serialOutput: [],
        busEvents: [],
      },
      warnings,
    };
  }

  // Ensure ATmega328P CPU cores exist for any arduino_uno on workbench
  for (const c of components) {
    if (c.kind === 'arduino_uno') {
      const existing = persistentState.avrCores.get(c.id);
      if (!existing || existing.lastSource !== arduinoSource) {
        persistentState.avrCores.set(c.id, {
          core: new Atmega328Core(arduinoSource),
          lastSource: arduinoSource,
        });
      }
    }
  }

  // Reactive state (Trapezoidal/Backward-Euler history + nonlinear operating points)
  const capVoltage = new Map<string, number>();
  const capCurrent = new Map<string, number>();
  const indCurrent = new Map<string, number>();
  const indVoltage = new Map<string, number>();

  // Persistent Newton-Raphson junction estimates for voltage-step limiting
  const prevDiodeVd = new Map<string, number>();
  const prevZenerVd = new Map<string, number>();
  const prevBjtVbe = new Map<string, number>();
  const prevBjtVbc = new Map<string, number>();
  const prevMosVgs = new Map<string, number>();
  const prevMosVds = new Map<string, number>();
  const prevGateStates = new Map<string, [boolean, boolean]>();

  let nrIterationsMax = 0;
  let avrCyclesRan = 0;

  interface VoltageSourceStamp {
    compId: string;
    nPos: number;
    nNeg: number;
    voltage: number;
    rSeries: number;
  }

  const solveTransientStep = (tSec: number, dt: number, avrGpioMap: Map<string, AvrGpioStage[]>) => {
    const topo = buildTopology(tSec);
    const N = topo.idxToRoot.length;

    const getNode = (compId: string, pinIdx: number): number => {
      const r = topo.find(`${compId}:${pinIdx}`);
      if (topo.gndRoots.has(r)) return -1;
      return topo.rootToIdx.get(r) ?? -1;
    };

    const voltageSources: VoltageSourceStamp[] = [];
    for (const src of powerComps) {
      if (persistentState.burnedComponents.has(src.id)) continue;
      if (src.kind === 'arduino_uno' || src.kind === 'microbit' || src.kind === 'attiny') {
        voltageSources.push({
          compId: `${src.id}_5V`,
          nPos: getNode(src.id, src.kind === 'attiny' ? 7 : 0),
          nNeg: getNode(src.id, src.kind === 'attiny' ? 3 : 1),
          voltage: src.kind === 'microbit' ? 3.3 : 5.0,
          rSeries: R_SRC_SERIES,
        });
        continue;
      }
      const amp = getSourceVoltage(src, stimuli.lightLux);
      const vNow = isACSource(src) ? amp * Math.sin(2 * Math.PI * getACFrequency(src) * tSec) : amp;
      const internalR =
        src.kind === 'potato_battery'
          ? 450
          : src.kind === 'lemon_battery'
            ? 380
            : src.kind === 'solar_cell'
              ? 28
              : R_SRC_SERIES;
      voltageSources.push({
        compId: src.id,
        nPos: getNode(src.id, 0),
        nNeg: src.kind === 'vcc_rail' ? -1 : src.kind === 'usb_a' ? getNode(src.id, 3) : getNode(src.id, 1),
        voltage: vNow,
        rSeries: internalR,
      });
    }

    // Active Driven IC / Sensor / Ammeter Branches
    for (const c of components) {
      if (persistentState.burnedComponents.has(c.id)) continue;
      if (c.kind === 'timer_555') {
        const nVcc = getNode(c.id, 7);
        const nGnd = getNode(c.id, 0);
        if (nVcc !== -1 || topo.gndRoots.has(topo.find(`${c.id}:7`))) {
          const pulseHigh = Math.sin(2 * Math.PI * 120 * tSec) >= 0;
          voltageSources.push({
            compId: `${c.id}_OUT`,
            nPos: getNode(c.id, 2),
            nNeg: nGnd,
            voltage: pulseHigh ? 4.8 : 0.1,
            rSeries: 40, // NE555 sink/source stage
          });
        }
      } else if (c.kind === 'ic_556') {
        const nVcc = getNode(c.id, 7);
        const nGnd = getNode(c.id, 3);
        if (nVcc !== -1 || topo.gndRoots.has(topo.find(`${c.id}:7`))) {
          voltageSources.push({
            compId: `${c.id}_OUT1`,
            nPos: getNode(c.id, 2),
            nNeg: nGnd,
            voltage: Math.sin(2 * Math.PI * 120 * tSec) >= 0 ? 4.8 : 0.1,
            rSeries: 40,
          });
          voltageSources.push({
            compId: `${c.id}_OUT2`,
            nPos: getNode(c.id, 4),
            nNeg: nGnd,
            voltage: Math.sin(2 * Math.PI * 60 * tSec) >= 0 ? 4.8 : 0.1,
            rSeries: 40,
          });
        }
      } else if (c.kind === 'temp_sensor') {
        voltageSources.push({
          compId: `${c.id}_VOUT`,
          nPos: getNode(c.id, 1),
          nNeg: getNode(c.id, 2),
          voltage: Math.max(0.1, Math.min(3.3, 0.5 + 0.01 * stimuli.temperatureC)),
          rSeries: 150,
        });
      } else if (c.kind === 'voltmeter' && multimeterModes[c.id] === 'current_ma' && !persistentState.blownFuses.has(c.id)) {
        // Real series burden resistor (0.1 Ohm) 0V branch to measure exact series current!
        voltageSources.push({
          compId: `${c.id}_AMMETER`,
          nPos: getNode(c.id, 0),
          nNeg: getNode(c.id, 1),
          voltage: 0,
          rSeries: 0.1,
        });
      }
    }

    const M = voltageSources.length;
    const dim = N + M;
    let xVec = new Array<number>(dim).fill(0);

    // Phase 2: Newton-Raphson iteration loop (tol < 1e-6 V, never exits while step-limiting active)
    const MAX_NR = 48;
    for (let iter = 0; iter < MAX_NR; iter++) {
      const A: number[][] = Array.from({ length: dim }, () => new Array<number>(dim).fill(0));
      const z: number[] = new Array<number>(dim).fill(0);
      let stepLimitingActive = false;

      // Phase 1 Parasitic Safeguard: Gmin = 1e-12 S to GND on every unknown node
      for (let i = 0; i < N; i++) A[i][i] += G_MIN;

      const stampConductance = (n1: number, n2: number, g: number) => {
        if (n1 >= 0) A[n1][n1] += g;
        if (n2 >= 0) A[n2][n2] += g;
        if (n1 >= 0 && n2 >= 0) {
          A[n1][n2] -= g;
          A[n2][n1] -= g;
        }
      };

      const stampCurrentSource = (nFrom: number, nTo: number, amps: number) => {
        // Current leaves nFrom and enters nTo -> RHS i[nFrom] -= I, i[nTo] += I
        if (nFrom >= 0) z[nFrom] -= amps;
        if (nTo >= 0) z[nTo] += amps;
      };

      const getV = (nodeIdx: number) => (nodeIdx >= 0 ? xVec[nodeIdx] : 0);

      // Stamp Augmented Voltage Source Branches [B; C; D]
      voltageSources.forEach((vs, bIdx) => {
        const k = N + bIdx;
        if (vs.nPos >= 0) {
          A[vs.nPos][k] += 1;
          A[k][vs.nPos] += 1;
        }
        if (vs.nNeg >= 0) {
          A[vs.nNeg][k] -= 1;
          A[k][vs.nNeg] -= 1;
        }
        A[k][k] -= vs.rSeries;
        z[k] = vs.voltage;
      });

      // Stamp All Passive, Reactive, MCU CMOS, and Non-Linear Components
      for (const c of components) {
        if (persistentState.burnedComponents.has(c.id)) {
          // Burned out open-circuit safety leak
          stampConductance(getNode(c.id, 0), getNode(c.id, 1), G_MIN);
          continue;
        }

        const n0 = getNode(c.id, 0);
        const n1 = getNode(c.id, 1);

        if (c.kind === 'resistor') {
          const r = Math.max(0.05, parseEngineeringValue(c.value, 1000));
          stampConductance(n0, n1, 1 / r);
        } else if (c.kind === 'photoresistor') {
          const r = Math.max(300, Math.round(120000 / Math.max(1, stimuli.lightLux / 10)));
          stampConductance(n0, n1, 1 / r);
        } else if (c.kind === 'potentiometer') {
          const n2 = getNode(c.id, 2);
          const rTot = Math.max(50, parseEngineeringValue(c.value, 10000));
          const ratio = Math.min(0.98, Math.max(0.02, (potValues[c.id] ?? 50) / 100));
          stampConductance(n0, n1, 1 / (rTot * (1 - ratio)));
          stampConductance(n1, n2, 1 / (rTot * ratio));
        } else if (c.kind === 'capacitor' || c.kind === 'polarized_cap') {
          // Phase 3: Trapezoidal or Backward Euler companion + ESR (0.18 ohm / 1.1 ohm)
          const capF = Math.max(
            1e-12,
            parseEngineeringValue(c.value, c.kind === 'polarized_cap' ? 47e-6 : 1e-6)
          );
          const esr = c.kind === 'polarized_cap' ? 1.1 : 0.18;
          const vPrev = capVoltage.get(c.id) ?? 0;
          const iPrev = capCurrent.get(c.id) ?? 0;
          const gIdeal =
            oscCfg.integrationMethod === 'trapezoidal' ? (2 * capF) / dt : capF / dt;
          const iHist =
            oscCfg.integrationMethod === 'trapezoidal'
              ? gIdeal * vPrev + iPrev
              : gIdeal * vPrev;
          // Combine ESR in series via Norton reduction: G_eff = 1/(esr + 1/gIdeal), I_sc = (iHist / gIdeal) * G_eff
          const rTotal = esr + 1 / gIdeal;
          const gEff = 1 / rTotal;
          const iNorton = (iHist / gIdeal) * gEff;
          stampConductance(n0, n1, gEff);
          stampCurrentSource(n1, n0, iNorton);
        } else if (c.kind === 'inductor') {
          // Phase 3: Trapezoidal or Backward Euler companion + Winding DCR (2.2 ohm)
          const indH = Math.max(1e-6, parseEngineeringValue(c.value, 0.01));
          const dcr = 2.2;
          const iPrev = indCurrent.get(c.id) ?? 0;
          const vPrev = indVoltage.get(c.id) ?? 0;
          const rIdeal =
            oscCfg.integrationMethod === 'trapezoidal' ? (2 * indH) / dt : indH / dt;
          const rEff = rIdeal + dcr;
          const gEff = 1 / rEff;
          const iHist =
            oscCfg.integrationMethod === 'trapezoidal'
              ? iPrev + (dt / (2 * indH)) * vPrev
              : iPrev;
          stampConductance(n0, n1, gEff);
          // History current flows from n0 -> n1 scaled by ideal fraction
          stampCurrentSource(n0, n1, (iHist * rIdeal) / rEff);
        } else if (c.kind === 'diode' || c.kind === 'led' || c.kind === 'rgb_led') {
          // Phase 2: Shockley Diode Equation + Junction Voltage-Step Limiting
          const { is, n, rs, nomVf } = getShockleyParams(c.kind, c.value);
          const vTermRaw = getV(n0) - getV(n1);
          const vOld = prevDiodeVd.get(c.id) ?? 0;
          const stepCap = Math.abs(vTermRaw - nomVf) < 0.6 ? 0.1 : 0.45;
          const vTermDamped = vTermRaw > 0.35 ? limitStep(vTermRaw, vOld, stepCap) : vTermRaw;
          if (Math.abs(vTermDamped - vTermRaw) > 1e-6) stepLimitingActive = true;
          prevDiodeVd.set(c.id, vTermDamped);
          const sol = solveShockleySeries(vTermDamped, is, n, rs);
          stampConductance(n0, n1, sol.geff);
          stampCurrentSource(n0, n1, sol.ieqTerm);
        } else if (c.kind === 'zener_diode') {
          const vz = Math.max(1.8, parseEngineeringValue(c.value, 5.1));
          const vdRaw = getV(n0) - getV(n1);
          const vOld = prevZenerVd.get(c.id) ?? 0;
          if (vdRaw >= -0.05) {
            const vd = vdRaw > 0.35 ? limitStep(vdRaw, vOld, 0.15) : vdRaw;
            if (Math.abs(vd - vdRaw) > 1e-6) stepLimitingActive = true;
            prevZenerVd.set(c.id, vd);
            const sol = solveShockleySeries(vd, 7.3e-9, 1.9, 0.6);
            stampConductance(n0, n1, sol.geff);
            stampCurrentSource(n0, n1, sol.ieqTerm);
          } else {
            const vRevRaw = -vdRaw;
            const vRevOld = Math.max(0, -vOld);
            const vRev = vRevRaw > vz - 0.8 ? limitStep(vRevRaw, vRevOld, 0.25) : vRevRaw;
            if (Math.abs(vRev - vRevRaw) > 1e-6) stepLimitingActive = true;
            prevZenerVd.set(c.id, -vRev);
            const vOffset = vz - 0.92;
            const sol = solveShockleySeries(vRev - vOffset, 5e-11, 1.8, 1.8);
            stampConductance(n1, n0, sol.geff);
            stampCurrentSource(n1, n0, sol.ieqTerm - sol.geff * vOffset);
          }
        } else if (c.kind === 'photodiode') {
          const vTermRaw = getV(n0) - getV(n1);
          const sol = solveShockleySeries(vTermRaw, 7.3e-9, 1.8, 1.5);
          stampConductance(n0, n1, sol.geff);
          stampCurrentSource(n0, n1, sol.ieqTerm);
          // Reverse photocurrent proportional to light Lux (n1 -> n0 inside device, leaving n0)
          const iPhoto = Math.min(0.015, (Math.max(0, stimuli.lightLux) / 1000) * 0.0025);
          stampCurrentSource(n1, n0, -iPhoto);
        } else if (c.kind === 'ambient_light') {
          const rAls = Math.max(350, Math.round(90000 / Math.max(1, stimuli.lightLux / 12)));
          stampConductance(n0, n1, 1 / rAls);
        } else if (c.kind === 'flex_sensor') {
          const rFlex = Math.max(500, parseEngineeringValue(c.value, 25000));
          stampConductance(n0, n1, 1 / rFlex);
        } else if (c.kind === 'force_sensor') {
          const rFsr = Math.max(200, Math.min(100000, Math.round(250 * Math.max(1, stimuli.distanceCm))));
          stampConductance(n0, n1, 1 / rFsr);
        } else if (c.kind === 'transistor' || c.kind === 'tip120') {
          // Phase 2: Ebers-Moll NPN BJT / TIP120 Darlington (Pin 0=Base, Pin 1=Collector, Pin 2=Emitter)
          const isDarlington = c.kind === 'tip120';
          const nC = n1;
          const nE = getNode(c.id, 2);
          const vB = getV(n0);
          const vC = getV(nC);
          const vE = getV(nE);
          const vbeRaw = vB - vE;
          const vbcRaw = vB - vC;
          const vbe = limitStep(vbeRaw, prevBjtVbe.get(c.id) ?? (isDarlington ? 1.25 : 0.65), 0.1);
          const vbc = limitStep(vbcRaw, prevBjtVbc.get(c.id) ?? -2.0, 0.1);
          if (Math.abs(vbe - vbeRaw) > 1e-6 || Math.abs(vbc - vbcRaw) > 1e-6) stepLimitingActive = true;
          prevBjtVbe.set(c.id, vbe);
          prevBjtVbc.set(c.id, vbc);

          const isBjt = 1e-13;
          const betaF = isDarlington ? 1000 : 150;
          const betaR = 2.5;
          const nJ = isDarlington ? 2.05 : 1.05;
          const vScale = isDarlington ? 2.0 * V_T : V_T;
          const compBE = shockleyCompanion(vbe, isBjt / betaF, nJ);
          const compBC = shockleyCompanion(vbc, isBjt / betaR, nJ);

          stampConductance(n0, nE, compBE.geq);
          stampCurrentSource(n0, nE, compBE.ieq);
          stampConductance(n0, nC, compBC.geq);
          stampCurrentSource(n0, nC, compBC.ieq);

          const iF = isBjt * (Math.exp(Math.max(-35, Math.min(38, vbe / vScale))) - 1);
          const iR = isBjt * (Math.exp(Math.max(-35, Math.min(38, vbc / vScale))) - 1);
          const gmf = (isBjt / vScale) * Math.exp(Math.max(-35, Math.min(38, vbe / vScale)));
          const gmr = (isBjt / vScale) * Math.exp(Math.max(-35, Math.min(38, vbc / vScale)));
          const iTrans = iF - iR;
          const iTransEq = iTrans - gmf * vbe + gmr * vbc;

          if (nC >= 0 && n0 >= 0) A[nC][n0] += gmf - gmr;
          if (nC >= 0 && nE >= 0) A[nC][nE] -= gmf;
          if (nC >= 0 && nC >= 0) A[nC][nC] += gmr + 1e-5;
          if (nE >= 0 && n0 >= 0) A[nE][n0] -= gmf - gmr;
          if (nE >= 0 && nE >= 0) A[nE][nE] += gmf + 1e-5;
          if (nE >= 0 && nC >= 0) A[nE][nC] -= gmr;
          stampCurrentSource(nC, nE, iTransEq);
        } else if (c.kind === 'pnp_bjt') {
          // Ebers-Moll PNP BJT (Pin 0=Base, Pin 1=Collector, Pin 2=Emitter)
          const nC = n1;
          const nE = getNode(c.id, 2);
          const vB = getV(n0);
          const vC = getV(nC);
          const vE = getV(nE);
          const vebRaw = vE - vB;
          const vcbRaw = vC - vB;
          const veb = limitStep(vebRaw, prevBjtVbe.get(c.id) ?? 0.65, 0.1);
          const vcb = limitStep(vcbRaw, prevBjtVbc.get(c.id) ?? -2.0, 0.1);
          if (Math.abs(veb - vebRaw) > 1e-6 || Math.abs(vcb - vcbRaw) > 1e-6) stepLimitingActive = true;
          prevBjtVbe.set(c.id, veb);
          prevBjtVbc.set(c.id, vcb);

          const isBjt = 1e-13;
          const compEB = shockleyCompanion(veb, isBjt / 140, 1.05);
          const compCB = shockleyCompanion(vcb, isBjt / 2.5, 1.05);

          stampConductance(nE, n0, compEB.geq);
          stampCurrentSource(nE, n0, compEB.ieq);
          stampConductance(nC, n0, compCB.geq);
          stampCurrentSource(nC, n0, compCB.ieq);

          const iF = isBjt * (Math.exp(Math.max(-35, Math.min(38, veb / V_T))) - 1);
          const iR = isBjt * (Math.exp(Math.max(-35, Math.min(38, vcb / V_T))) - 1);
          const gmf = (isBjt / V_T) * Math.exp(Math.max(-35, Math.min(38, veb / V_T)));
          const gmr = (isBjt / V_T) * Math.exp(Math.max(-35, Math.min(38, vcb / V_T)));
          const iTransEq = iF - iR - gmf * veb + gmr * vcb;

          if (nE >= 0 && n0 >= 0) A[nE][n0] -= gmf - gmr;
          if (nE >= 0 && nE >= 0) A[nE][nE] += gmf + 1e-5;
          if (nE >= 0 && nC >= 0) A[nE][nC] -= gmr;
          if (nC >= 0 && n0 >= 0) A[nC][n0] += gmf - gmr;
          if (nC >= 0 && nE >= 0) A[nC][nE] -= gmf;
          if (nC >= 0 && nC >= 0) A[nC][nC] += gmr + 1e-5;
          stampCurrentSource(nE, nC, iTransEq);
        } else if (c.kind === 'mosfet') {
          // Phase 2: Shichman-Hodges N-MOSFET (Pin 0=Gate, Pin 1=Drain, Pin 2=Source)
          const nD = n1;
          const nS = getNode(c.id, 2);
          const vG = getV(n0);
          const vD = getV(nD);
          const vS = getV(nS);
          const vgsRaw = vG - vS;
          const vdsRaw = vD - vS;
          const vgs = limitStep(vgsRaw, prevMosVgs.get(c.id) ?? 0, 2.5);
          const vds = limitStep(vdsRaw, prevMosVds.get(c.id) ?? 0, 2.5);
          if (Math.abs(vgs - vgsRaw) > 1e-6 || Math.abs(vds - vdsRaw) > 1e-6) stepLimitingActive = true;
          prevMosVgs.set(c.id, vgs);
          prevMosVds.set(c.id, vds);

          const vth = 1.8;
          const kp = 0.08;
          const lambda = 0.02;
          stampConductance(n0, nS, 1e-9);

          let id = 0;
          let gm = 0;
          let gds = 1e-7;
          if (vgs > vth && vds >= 0) {
            const vov = vgs - vth;
            if (vds < vov) {
              id = kp * (vov * vds - 0.5 * vds * vds) * (1 + lambda * vds);
              gm = kp * vds * (1 + lambda * vds);
              gds = Math.max(1e-7, kp * (vov - vds) * (1 + lambda * vds));
            } else {
              id = 0.5 * kp * vov * vov * (1 + lambda * vds);
              gm = kp * vov * (1 + lambda * vds);
              gds = Math.max(1e-7, 0.5 * kp * vov * vov * lambda);
            }
          }
          const ieqMos = id - gm * vgs - gds * vds;
          stampConductance(nD, nS, gds);
          if (nD >= 0 && n0 >= 0) A[nD][n0] += gm;
          if (nD >= 0 && nS >= 0) A[nD][nS] -= gm;
          if (nS >= 0 && n0 >= 0) A[nS][n0] -= gm;
          if (nS >= 0 && nS >= 0) A[nS][nS] += gm;
          stampCurrentSource(nD, nS, ieqMos);
        } else if (c.kind === 'pmos') {
          // Shichman-Hodges P-MOSFET (Pin 0=Gate, Pin 1=Drain, Pin 2=Source)
          const nD = n1;
          const nS = getNode(c.id, 2);
          const vsgRaw = getV(nS) - getV(n0);
          const vsdRaw = getV(nS) - getV(nD);
          const vsg = limitStep(vsgRaw, prevMosVgs.get(c.id) ?? 0, 2.5);
          const vsd = limitStep(vsdRaw, prevMosVds.get(c.id) ?? 0, 2.5);
          if (Math.abs(vsg - vsgRaw) > 1e-6 || Math.abs(vsd - vsdRaw) > 1e-6) stepLimitingActive = true;
          prevMosVgs.set(c.id, vsg);
          prevMosVds.set(c.id, vsd);

          const vth = 1.8;
          const kp = 0.08;
          const lambda = 0.02;
          stampConductance(nS, n0, 1e-9);

          let id = 0;
          let gm = 0;
          let gds = 1e-7;
          if (vsg > vth && vsd >= 0) {
            const vov = vsg - vth;
            if (vsd < vov) {
              id = kp * (vov * vsd - 0.5 * vsd * vsd) * (1 + lambda * vsd);
              gm = kp * vsd * (1 + lambda * vsd);
              gds = Math.max(1e-7, kp * (vov - vsd) * (1 + lambda * vsd));
            } else {
              id = 0.5 * kp * vov * vov * (1 + lambda * vsd);
              gm = kp * vov * (1 + lambda * vsd);
              gds = Math.max(1e-7, 0.5 * kp * vov * vov * lambda);
            }
          }
          const ieqMos = id - gm * vsg - gds * vsd;
          stampConductance(nS, nD, gds);
          if (nS >= 0 && n0 >= 0) A[nS][n0] -= gm;
          if (nS >= 0 && nS >= 0) A[nS][nS] += gm;
          if (nD >= 0 && n0 >= 0) A[nD][n0] += gm;
          if (nD >= 0 && nS >= 0) A[nD][nS] -= gm;
          stampCurrentSource(nS, nD, ieqMos);
        } else if (c.kind === 'opamp') {
          // Linear differential gain stage with output saturation rails +-12V and Rout=50 Ohm
          const nPlus = getNode(c.id, 1);
          const nOut = getNode(c.id, 2);
          const vDiff = getV(nPlus) - getV(n0);
          const vTarget = Math.max(-12, Math.min(12, vDiff * 25));
          const rOut = 50;
          stampConductance(nOut, -1, 1 / rOut);
          stampCurrentSource(-1, nOut, vTarget / rOut);
        } else if (c.kind === 'lm7805' || c.kind === 'ld1117v33') {
          // Linear Voltage Regulators: Pin 0=VIN, Pin 1=GND, Pin 2=VOUT
          const nOut = getNode(c.id, 2);
          const vInDiff = Math.max(0, getV(n0) - getV(n1));
          const dropout = c.kind === 'lm7805' ? 1.5 : 0.9;
          const vNom = c.kind === 'lm7805' ? 5.0 : 3.3;
          const vReg = vInDiff < 0.8 ? 0 : Math.min(vNom, Math.max(0, vInDiff - dropout));
          stampConductance(n0, n1, 1 / 800);
          const gOut = 1 / 0.15;
          stampConductance(nOut, n1, gOut);
          if (vReg > 0.01) {
            stampCurrentSource(n1, nOut, vReg * gOut);
          }
        } else if (c.kind === 'ic_4n35') {
          // 4N35 Optocoupler: IR LED (0->1) galvanically driving Phototransistor C->E (4->3)
          const nE = getNode(c.id, 3);
          const nC = getNode(c.id, 4);
          const nB = getNode(c.id, 5);
          const vLedRaw = getV(n0) - getV(n1);
          const vLedOld = prevDiodeVd.get(c.id) ?? 0;
          const cap = Math.abs(vLedRaw - 1.2) < 0.6 ? 0.1 : 0.45;
          const vLed = vLedRaw > 0.35 ? limitStep(vLedRaw, vLedOld, cap) : vLedRaw;
          if (Math.abs(vLed - vLedRaw) > 1e-6) stepLimitingActive = true;
          prevDiodeVd.set(c.id, vLed);
          const irSol = solveShockleySeries(vLed, 2e-13, 1.6, 4);
          stampConductance(n0, n1, irSol.geff);
          stampCurrentSource(n0, n1, irSol.ieqTerm);
          const iLed = Math.max(0, irSol.id);
          const gCE = iLed > 1e-4 ? Math.min(0.6, iLed * 18) : 1e-7;
          stampConductance(nC, nE, gCE);
          stampConductance(nB, nE, 1e-6);
        } else if (c.kind === 'arduino_uno' || c.kind === 'microbit' || c.kind === 'attiny') {
          // Phase 4: CMOS GPIO Output Stage (35 Ohm push-pull Norton equivalent)
          const stages = avrGpioMap.get(c.id) || [];
          const gndPin = c.kind === 'attiny' ? 3 : 1;
          for (const st of stages) {
            const nPin = getNode(c.id, st.studioPin);
            const gOut = 1 / Math.max(10, st.outputResistanceOhms);
            stampConductance(nPin, getNode(c.id, gndPin), gOut);
            if (st.targetVoltage > 0.01) {
              stampCurrentSource(getNode(c.id, gndPin), nPin, st.targetVoltage * gOut);
            }
          }
        } else if (c.kind === 'ic_lm339' || c.kind === 'ic_lm393') {
          // Voltage Comparator: VCC=pin7, GND=pin3, Y1=pin2 vs A1(0)/B1(1), Y2=pin4 vs A2(6)/B2(5)
          const nGnd = getNode(c.id, 3);
          const nVcc = getNode(c.id, 7);
          const vSup = getV(nVcc) - getV(nGnd);
          stampConductance(nVcc, nGnd, 1 / 1200);
          if (vSup >= 2.0) {
            const gOut = 1 / 60;
            const y1On = getV(n0) > getV(getNode(c.id, 1));
            const y2On = getV(getNode(c.id, 6)) > getV(getNode(c.id, 5));
            const nY1 = getNode(c.id, 2);
            const nY2 = getNode(c.id, 4);
            stampConductance(nY1, nGnd, gOut);
            stampCurrentSource(nGnd, nY1, (y1On ? vSup - 0.2 : 0.05) * gOut);
            stampConductance(nY2, nGnd, gOut);
            stampCurrentSource(nGnd, nY2, (y2On ? vSup - 0.2 : 0.05) * gOut);
          }
        } else if (c.kind === 'l293d') {
          // Quad Half-H Motor Driver: inputs (0,1,5,6) -> outputs (2,4) powered by pin 7 (VCC) vs pin 3 (GND)
          const nGnd = getNode(c.id, 3);
          const nVcc = getNode(c.id, 7);
          const vSup = getV(nVcc) - getV(nGnd);
          stampConductance(nVcc, nGnd, 1 / 250);
          if (vSup >= 3.0) {
            const vMid = getV(nGnd) + vSup * 0.45;
            const gOut = 1 / 12;
            const y1V = getV(n0) > vMid ? vSup - 1.1 : 0.1;
            const y2V = getV(getNode(c.id, 1)) > vMid ? vSup - 1.1 : 0.1;
            const nY1 = getNode(c.id, 2);
            const nY2 = getNode(c.id, 4);
            stampConductance(nY1, nGnd, gOut);
            stampCurrentSource(nGnd, nY1, y1V * gOut);
            stampConductance(nY2, nGnd, gOut);
            stampCurrentSource(nGnd, nY2, y2V * gOut);
          }
        } else if (DIGITAL_74HC_KINDS.has(c.kind)) {
          // 74HCxx / CD4511 / PCF8574 CMOS Logic ICs: Pin 7=VCC, Pin 3=GND, A1(0),B1(1)->Y1(2), A2(6),B2(5)->Y2(4)
          const nGnd = getNode(c.id, 3);
          const nVcc = getNode(c.id, 7);
          const nY1 = getNode(c.id, 2);
          const nY2 = getNode(c.id, 4);
          const nB2 = getNode(c.id, 5);
          const nA2 = getNode(c.id, 6);
          stampConductance(nVcc, nGnd, 1 / 2500);
          [n0, n1, nB2, nA2].forEach((np) => stampConductance(np, nGnd, 1e-6));
          const vGnd = getV(nGnd);
          const vSup = getV(nVcc) - vGnd;
          if (vSup >= 2.0) {
            const vMid = vGnd + vSup * 0.5;
            const a1 = getV(n0) >= vMid;
            const b1 = getV(n1) >= vMid;
            const b2 = getV(nB2) >= vMid;
            const a2 = getV(nA2) >= vMid;
            const [y1, y2] = iter === 0 && prevGateStates.has(c.id)
              ? prevGateStates.get(c.id)!
              : evaluateLogicGateOutputs(c.kind, a1, b1, a2, b2, tSec);
            prevGateStates.set(c.id, [y1, y2]);
            const gOut = 1 / 45;
            stampConductance(nY1, nGnd, gOut);
            stampCurrentSource(nGnd, nY1, (y1 ? vSup - 0.05 : 0.05) * gOut);
            stampConductance(nY2, nGnd, gOut);
            stampCurrentSource(nGnd, nY2, (y2 ? vSup - 0.05 : 0.05) * gOut);
          }
        } else if (c.kind === 'pir_sensor' || c.kind === 'ir_sensor' || c.kind === 'ultrasonic_3' || c.kind === 'soil_moisture') {
          // 3-pin powered sensors: 0=VCC, 1=SIG, 2=GND
          const nGnd = getNode(c.id, 2);
          const vSup = getV(n0) - getV(nGnd);
          stampConductance(n0, nGnd, 1 / 450);
          if (vSup >= 2.5) {
            let vSig = 0.1;
            if (c.kind === 'pir_sensor') vSig = stimuli.distanceCm < 150 ? 3.3 : 0.05;
            else if (c.kind === 'ir_sensor') vSig = Math.sin(2 * Math.PI * 10 * tSec) >= 0 ? 0.2 : 3.3;
            else if (c.kind === 'ultrasonic_3') vSig = Math.min(4.8, Math.max(0.2, (stimuli.distanceCm / 300) * 4.5));
            else vSig = 2.6;
            const gSig = 1 / 120;
            stampConductance(n1, nGnd, gSig);
            stampCurrentSource(nGnd, n1, vSig * gSig);
          }
        } else if (c.kind === 'ultrasonic') {
          // HC-SR04 4-pin: 0=VCC, 1=Trig, 2=Echo, 3=GND
          const nEcho = getNode(c.id, 2);
          const nGnd = getNode(c.id, 3);
          const vSup = getV(n0) - getV(nGnd);
          stampConductance(n0, nGnd, 1 / 350);
          stampConductance(n1, nGnd, 1e-5);
          if (vSup >= 3.0) {
            const vEcho = Math.min(4.8, Math.max(0.2, (stimuli.distanceCm / 300) * 4.5));
            const gEcho = 1 / 120;
            stampConductance(nEcho, nGnd, gEcho);
            stampCurrentSource(nGnd, nEcho, vEcho * gEcho);
          }
        } else if (c.kind === 'gas_sensor') {
          // MQ-2: 0=VCC, 1=GND, 2=AOUT, 3=DOUT
          const nAout = getNode(c.id, 2);
          const nDout = getNode(c.id, 3);
          const vSup = getV(n0) - getV(n1);
          stampConductance(n0, n1, 1 / 33); // Internal SnO2 heater coil
          if (vSup >= 3.0) {
            const gOut = 1 / 220;
            stampConductance(nAout, n1, gOut);
            stampCurrentSource(n1, nAout, 1.45 * gOut);
            stampConductance(nDout, n1, gOut);
            stampCurrentSource(n1, nDout, 0.2 * gOut);
          }
        } else if (c.kind === 'dc_motor' || c.kind === 'dc_motor_encoder') {
          stampConductance(n0, n1, 1 / 24);
        } else if (c.kind === 'vibration_motor') {
          stampConductance(n0, n1, 1 / 14);
        } else if (c.kind === 'hobby_gearmotor') {
          stampConductance(n0, n1, 1 / 20);
        } else if (c.kind === 'light_bulb') {
          stampConductance(n0, n1, 1 / 18);
        } else if (c.kind === 'buzzer') {
          stampConductance(n0, n1, 1 / 120);
        } else if (c.kind === 'servo') {
          stampConductance(n0, getNode(c.id, 2), 1 / 100);
        } else if (c.kind === 'neopixel') {
          // 0=VCC, 1=SIG, 2=GND
          const nGnd = getNode(c.id, 2);
          stampConductance(n0, nGnd, 1 / 65);
          stampConductance(n1, nGnd, 1e-5);
        } else if (c.kind === 'seven_seg_clock' || c.kind === 'lcd_16x2_i2c') {
          // 0=GND, 1=VCC, 2=SDA, 3=SCL
          stampConductance(n1, n0, 1 / 80);
          stampConductance(getNode(c.id, 2), n0, 1e-4);
          stampConductance(getNode(c.id, 3), n0, 1e-4);
        } else if (c.kind === 'seven_seg' || c.kind === 'lcd_16x2') {
          stampConductance(getNode(c.id, 7), getNode(c.id, 3), 1 / 110);
        } else if (c.kind === 'relay' || c.kind === 'relay_dpdt') {
          stampConductance(n0, n1, 1 / 75);
          const coilActive = Math.abs(getV(n0) - getV(n1)) >= 3.2;
          stampConductance(getNode(c.id, 2), getNode(c.id, 3), coilActive ? 20 : G_MIN);
        } else if (c.kind === 'voltmeter') {
          const mode = multimeterModes[c.id] || 'dc_v';
          if (mode === 'resistance_ohm') {
            stampConductance(n0, n1, 1e-7);
            stampCurrentSource(n1, n0, 0.001);
          } else if (mode !== 'current_ma') {
            stampConductance(n0, n1, 1e-7); // 10 MOhm DMM Voltmeter input impedance
          }
        }
      }

      const nextX = solveLinearLU(A, z);
      let maxDelta = 0;
      for (let i = 0; i < N; i++) {
        const d = Math.abs(nextX[i] - xVec[i]);
        if (d > maxDelta) maxDelta = d;
      }
      xVec = nextX;
      if (iter + 1 > nrIterationsMax) nrIterationsMax = iter + 1;
      if (!stepLimitingActive && maxDelta < 1e-6) break;
    }

    // Update Capacitor/Inductor Trapezoidal/Backward Euler History Variables
    for (const c of components) {
      if (persistentState.burnedComponents.has(c.id)) continue;
      const v0 = getNode(c.id, 0) >= 0 ? xVec[getNode(c.id, 0)] : 0;
      const v1 = getNode(c.id, 1) >= 0 ? xVec[getNode(c.id, 1)] : 0;
      const vDrop = v0 - v1;
      if (c.kind === 'capacitor' || c.kind === 'polarized_cap') {
        const capF = Math.max(
          1e-12,
          parseEngineeringValue(c.value, c.kind === 'polarized_cap' ? 47e-6 : 1e-6)
        );
        const esr = c.kind === 'polarized_cap' ? 1.1 : 0.18;
        const vPrev = capVoltage.get(c.id) ?? 0;
        const iPrev = capCurrent.get(c.id) ?? 0;
        const gIdeal = oscCfg.integrationMethod === 'trapezoidal' ? (2 * capF) / dt : capF / dt;
        const iNew = (vDrop - vPrev) / (esr + 1 / gIdeal);
        const vcNew = vDrop - iNew * esr;
        capCurrent.set(c.id, oscCfg.integrationMethod === 'trapezoidal' ? 2 * iNew - iPrev : iNew);
        capVoltage.set(c.id, vcNew);
      } else if (c.kind === 'inductor') {
        const indH = Math.max(1e-6, parseEngineeringValue(c.value, 0.01));
        const dcr = 2.2;
        const iPrev = indCurrent.get(c.id) ?? 0;
        const iNew = (iPrev * (indH / dt) + vDrop) / (indH / dt + dcr);
        indCurrent.set(c.id, iNew);
        indVoltage.set(c.id, vDrop - iNew * dcr);
      }
    }

    const branchMap = new Map<string, number>();
    voltageSources.forEach((vs, bIdx) => branchMap.set(vs.compId, xVec[N + bIdx] ?? 0));

    return { topo, xVec, branchMap };
  };

  // Phase 3 & 4: Adaptive Transient Loop Coupled with 16 MHz ATmega328P CPU Master Clock Scheduler
  const totalWindowSec = Math.max(0.004, Math.min(0.12, (oscCfg.timebaseMsPerDiv * 5) / 1000));
  const targetMinDt = 0.00004; // 40 us floor under rapid slewing/switching
  const targetMaxDt = Math.max(0.00025, totalWindowSec / 40);

  const oscTimeMs: number[] = [];
  const oscVIn: number[] = [];
  const oscVOut: number[] = [];
  const logicTraces: Record<string, number[]> = { D2: [], D9_PWM: [], D13_LED: [] };

  const srcComp = powerComps[0];
  const probeComp =
    (probeCompId ? components.find((c) => c.id === probeCompId) : undefined) ||
    components.find((c) => c.kind === 'led' || c.kind === 'capacitor' || c.kind === 'voltmeter' || c.kind === 'dc_motor') ||
    components.find((c) => c.kind === 'resistor' && c.id !== srcComp?.id);

  let tRel = 0;
  let dt = targetMaxDt;
  let stepCount = 0;
  let minDtUsed = dt;
  let maxDtUsed = dt;
  let prevSampleV = 0;
  let prevLatestX: number[] = [];
  let latestStep!: ReturnType<typeof solveTransientStep>;

  // Run transient window with adaptive step control (up to 96 steps cleanly bounded)
  while (tRel < totalWindowSec && stepCount < 96) {
    const absTime = stimuli.simTimeSec + tRel;

    // 1. Synchronize ATmega328P CPU at 16 MHz for delta t, reading prior MNA node voltages
    const avrGpioMap = new Map<string, AvrGpioStage[]>();
    for (const c of components) {
      if (c.kind === 'arduino_uno') {
        const entry = persistentState.avrCores.get(c.id)!;
        if (latestStep) {
          const pinV: Record<number, number> = {};
          for (let p = 0; p < 8; p++) {
            const r = latestStep.topo.find(`${c.id}:${p}`);
            const idx = latestStep.topo.gndRoots.has(r) ? -1 : latestStep.topo.rootToIdx.get(r);
            pinV[p] = idx !== undefined && idx >= 0 ? latestStep.xVec[idx] ?? 0 : 0;
          }
          entry.core.sampleAnalogPins(pinV);
        }
        const beforeCyc = entry.core.cycles;
        entry.core.runForSeconds(dt);
        avrCyclesRan += entry.core.cycles - beforeCyc;
        avrGpioMap.set(c.id, entry.core.getGpioStages());
      }
    }

    // 2. Solve Nonlinear MNA System at current time step
    latestStep = solveTransientStep(absTime, dt, avrGpioMap);
    const getPinV = (cid: string, p: number) => {
      const r = latestStep.topo.find(`${cid}:${p}`);
      if (latestStep.topo.gndRoots.has(r)) return 0;
      const idx = latestStep.topo.rootToIdx.get(r);
      return idx !== undefined ? latestStep.xVec[idx] ?? 0 : 0;
    };

    const vInNow = srcComp ? getPinV(srcComp.id, 0) : 0;
    const vOutNow = probeComp ? getPinV(probeComp.id, 0) : 0;

    oscTimeMs.push(Number((tRel * 1000).toFixed(3)));
    oscVIn.push(Number(vInNow.toFixed(3)));
    oscVOut.push(Number(vOutNow.toFixed(3)));

    // Logic Analyzer capture for Arduino pins
    const unoComp = components.find((c) => c.kind === 'arduino_uno');
    if (unoComp) {
      logicTraces.D2.push(getPinV(unoComp.id, 4) >= 2.5 ? 1 : 0);
      logicTraces.D9_PWM.push(getPinV(unoComp.id, 6) >= 2.2 ? 1 : 0);
      logicTraces.D13_LED.push(getPinV(unoComp.id, 7) >= 2.5 ? 1 : 0);
    }

    // Dynamic Timestep Control: shrink dt on steep dv/dt edges or switch chatter; relax on steady state
    const dv = Math.abs(vOutNow - prevSampleV) + (prevLatestX.length === latestStep.xVec.length
      ? latestStep.xVec.reduce((m, val, i) => Math.max(m, Math.abs(val - prevLatestX[i])), 0)
      : 0);
    prevSampleV = vOutNow;
    prevLatestX = latestStep.xVec.slice();

    if (dv > 0.35) {
      dt = Math.max(targetMinDt, dt * 0.55);
    } else if (dv < 0.03) {
      dt = Math.min(targetMaxDt, dt * 1.25);
    }
    minDtUsed = Math.min(minDtUsed, dt);
    maxDtUsed = Math.max(maxDtUsed, dt);
    tRel += dt;
    stepCount++;
  }

  // Trigger threshold alignment index on oscilloscope
  let triggerIndex = 0;
  for (let i = 1; i < oscVOut.length; i++) {
    const crossUp =
      oscCfg.triggerEdge === 'rising' &&
      oscVOut[i - 1] < oscCfg.triggerVolts &&
      oscVOut[i] >= oscCfg.triggerVolts;
    const crossDown =
      oscCfg.triggerEdge === 'falling' &&
      oscVOut[i - 1] > oscCfg.triggerVolts &&
      oscVOut[i] <= oscCfg.triggerVolts;
    if (crossUp || crossDown) {
      triggerIndex = i;
      break;
    }
  }

  // Populate final Net Voltages
  for (let i = 0; i < latestStep.topo.idxToRoot.length; i++) {
    netVoltages[`Net ${i + 1}`] = Number((latestStep.xVec[i] ?? 0).toFixed(2));
  }
  if (latestStep.topo.gndRoots.size > 0) netVoltages['GND'] = 0;

  const getFinalV = (cid: string, p: number) => {
    const r = latestStep.topo.find(`${cid}:${p}`);
    if (latestStep.topo.gndRoots.has(r)) return 0;
    const idx = latestStep.topo.rootToIdx.get(r);
    return idx !== undefined ? latestStep.xVec[idx] ?? 0 : 0;
  };

  let totalCurrentMa = 0;
  let totalPowerMw = 0;
  const serialOutput: string[] = [];
  const busEvents: string[] = [];

  for (const c of components) {
    const nPins = getEnginePinOffsets(c.kind).length;
    const pinVoltages = Array.from({ length: nPins }, (_, p) => Number(getFinalV(c.id, p).toFixed(2)));
    const v0 = pinVoltages[0] ?? 0;
    const v1 = pinVoltages[1] ?? 0;
    const vDiff = Math.abs(v0 - v1);

    let currentMa = 0;
    let energized = false;
    let brightness = 0;
    let rpm = 0;
    let servoAngleDeg = 0;
    let overcurrent = false;
    let reversePolarity = false;
    let overvoltage = false;
    let fuseBlown = persistentState.blownFuses.has(c.id);
    let burnedOut = persistentState.burnedComponents.has(c.id);
    let dmmDisplay: string | undefined;
    let warning: string | undefined;

    if (burnedOut) {
      warning = `${c.label} burned out (open circuit). Reset faults to replace component.`;
    } else if (powerKinds.has(c.kind)) {
      energized = true;
      const bCurrentA = Math.abs(latestStep.branchMap.get(c.id) ?? latestStep.branchMap.get(`${c.id}_5V`) ?? 0);
      currentMa = bCurrentA * 1000;
      if (bCurrentA > 3.5) {
        overcurrent = true;
        warning = `Short circuit on ${c.label} (${bCurrentA.toFixed(1)} A branch current)!`;
      }
      if (c.kind === 'arduino_uno') {
        const core = persistentState.avrCores.get(c.id)?.core;
        if (core) {
          serialOutput.push(...core.serialLog.slice(-6));
          busEvents.push(...core.busLog.slice(-6));
        }
        const highPinV = pinVoltages.slice(2).find((pv) => pv > 5.5 || pv < -0.5);
        if (highPinV !== undefined) {
          overvoltage = true;
          warning = `${c.label} GPIO overvoltage (${highPinV.toFixed(1)}V outside 0-5V spec)!`;
        }
      }
    } else if (c.kind === 'pushbutton' || c.kind === 'slide_switch' || c.kind === 'tilt_sensor' || c.kind === 'dip_switch') {
      const closed = switchStates[c.id] ?? true;
      energized = closed && (Math.abs(v0) > 0.1 || Math.abs(v1) > 0.1);
    } else if (c.kind === 'led' || c.kind === 'rgb_led') {
      const { is, n, rs, nomVf } = getShockleyParams(c.kind, c.value);
      const vdRaw = getFinalV(c.id, 0) - getFinalV(c.id, 1);
      if (vdRaw > nomVf * 0.55) {
        const solved = solveShockleySeries(vdRaw, is, n, rs);
        currentMa = Math.max(0, solved.id * 1000);
        energized = currentMa > 0.25;
        brightness = Math.min(1, currentMa / 15);
        if (currentMa > 30) {
          overcurrent = true;
          warning = `${c.label} overcurrent (${currentMa.toFixed(0)} mA > 30 mA max). Add a series resistor.`;
        }
      }
    } else if (c.kind === 'diode' || c.kind === 'photodiode') {
      const { is, n, rs } = getShockleyParams('diode');
      const vd = getFinalV(c.id, 0) - getFinalV(c.id, 1);
      if (vd > 0.45) {
        currentMa = Math.max(0, solveShockleySeries(vd, is, n, rs).id * 1000);
        energized = currentMa > 0.1;
      } else if (c.kind === 'photodiode') {
        currentMa = Math.min(15, (Math.max(0, stimuli.lightLux) / 1000) * 2.5);
        energized = currentMa > 0.1;
      }
    } else if (c.kind === 'zener_diode') {
      const vz = Math.max(1.8, parseEngineeringValue(c.value, 5.1));
      const vd = getFinalV(c.id, 0) - getFinalV(c.id, 1);
      if (vd > 0.45) {
        currentMa = Math.max(0, solveShockleySeries(vd, 7.3e-9, 1.9, 0.6).id * 1000);
        energized = currentMa > 0.1;
      } else if (-vd >= vz - 0.5) {
        currentMa = Math.max(0, solveShockleySeries(-vd - (vz - 0.92), 5e-11, 1.8, 1.8).id * 1000);
        energized = currentMa > 0.1;
      }
    } else if (c.kind === 'lm7805' || c.kind === 'ld1117v33') {
      const vInDiff = Math.max(0, v0 - v1);
      const vOutDiff = Math.abs((pinVoltages[2] ?? 0) - v1);
      energized = vInDiff >= 2.0 && vOutDiff >= 1.5;
      currentMa = vInDiff / 0.8 + (energized ? 8 : 0);
      dmmDisplay = `${vOutDiff.toFixed(2)}V`;
    } else if (c.kind === 'ic_4n35') {
      const vLed = v0 - v1;
      const solved = solveShockleySeries(vLed, 2e-13, 1.6, 4);
      currentMa = Math.max(0, solved.id * 1000);
      energized = currentMa > 0.3;
    } else if (c.kind === 'polarized_cap') {
      if (v0 - v1 < -0.6) {
        reversePolarity = true;
        warning = `${c.label} REVERSE POLARITY (${(v0 - v1).toFixed(1)}V)! Swap anode/cathode.`;
      }
    } else if (c.kind === 'dc_motor' || c.kind === 'dc_motor_encoder') {
      if (vDiff >= 0.8) {
        energized = true;
        currentMa = (vDiff / 24) * 1000;
        rpm = Math.round(vDiff * 1200);
      }
    } else if (c.kind === 'vibration_motor') {
      if (vDiff >= 0.8) {
        energized = true;
        currentMa = (vDiff / 14) * 1000;
        rpm = Math.round(vDiff * 2400);
      }
    } else if (c.kind === 'hobby_gearmotor') {
      if (vDiff >= 0.8) {
        energized = true;
        currentMa = (vDiff / 20) * 1000;
        rpm = Math.round(vDiff * 360);
      }
    } else if (c.kind === 'light_bulb') {
      if (vDiff >= 0.4) {
        currentMa = (vDiff / 18) * 1000;
        energized = currentMa > 15;
        brightness = Math.min(1, vDiff / 9);
      }
    } else if (c.kind === 'servo') {
      const sigV = Math.max(Math.abs(v0), Math.abs(pinVoltages[2] ?? 0));
      if (sigV >= 1.5) {
        energized = true;
        currentMa = 45;
        servoAngleDeg = Math.round(((sigV % 5) / 5) * 180 - 90);
      }
    } else if (c.kind === 'buzzer') {
      if (vDiff >= 1.5) {
        energized = true;
        currentMa = (vDiff / 120) * 1000;
      }
    } else if (c.kind === 'resistor') {
      const r = Math.max(0.05, parseEngineeringValue(c.value, 1000));
      currentMa = (vDiff / r) * 1000;
      energized = currentMa > 0.05;
    } else if (c.kind === 'potentiometer') {
      const r = Math.max(50, parseEngineeringValue(c.value, 10000));
      currentMa = (Math.abs(v0 - (pinVoltages[2] ?? 0)) / r) * 1000;
      energized = currentMa > 0.05;
    } else if (c.kind === 'neopixel') {
      const vSup = Math.abs(v0 - (pinVoltages[2] ?? 0));
      if (vSup >= 2.8) {
        energized = true;
        brightness = Math.min(1, vSup / 5);
        currentMa = (vSup / 65) * 1000;
      }
    } else if (c.kind === 'seven_seg_clock' || c.kind === 'lcd_16x2_i2c') {
      const vSup = Math.abs((pinVoltages[1] ?? 0) - v0);
      if (vSup >= 2.8) {
        energized = true;
        brightness = 0.85;
        currentMa = (vSup / 80) * 1000;
      }
    } else if (c.kind === 'seven_seg' || c.kind === 'lcd_16x2') {
      const vSup = Math.abs((pinVoltages[7] ?? 0) - (pinVoltages[3] ?? 0));
      if (vSup >= 2.8) {
        energized = true;
        brightness = 0.85;
        currentMa = (vSup / 110) * 1000;
      }
    } else if (DIGITAL_74HC_KINDS.has(c.kind) || c.kind === 'ic_lm339' || c.kind === 'ic_lm393' || c.kind === 'l293d' || c.kind === 'ic_556') {
      const vSup = Math.abs((pinVoltages[7] ?? 0) - (pinVoltages[3] ?? 0));
      energized = vSup >= 2.0;
      currentMa = energized ? (c.kind === 'l293d' ? 28 : 4.2) : 0;
    } else if (c.kind === 'pir_sensor' || c.kind === 'ir_sensor' || c.kind === 'ultrasonic_3' || c.kind === 'soil_moisture') {
      const vSup = Math.abs(v0 - (pinVoltages[2] ?? 0));
      energized = vSup >= 2.5;
      currentMa = energized ? 8.5 : 0;
    } else if (c.kind === 'ultrasonic') {
      const vSup = Math.abs(v0 - (pinVoltages[3] ?? 0));
      energized = vSup >= 3.0;
      currentMa = energized ? 14 : 0;
    } else if (c.kind === 'gas_sensor') {
      const vSup = Math.abs(v0 - v1);
      energized = vSup >= 3.0;
      currentMa = energized ? (vSup / 33) * 1000 : 0;
    } else if (c.kind === 'voltmeter') {
      const mode = multimeterModes[c.id] || 'dc_v';
      if (mode === 'current_ma') {
        const iMeasA = Math.abs(latestStep.branchMap.get(`${c.id}_AMMETER`) ?? 0);
        currentMa = iMeasA * 1000;
        if (!fuseBlown && currentMa > 250) {
          fuseBlown = true;
          persistentState.blownFuses.add(c.id);
        }
        dmmDisplay = fuseBlown ? 'FUSE!' : `${currentMa.toFixed(1)}mA`;
        if (fuseBlown) {
          warning = `${c.label} 250mA FUSE BLOWN (wired across low-impedance source in mA mode).`;
        }
      } else if (mode === 'ac_rms') {
        const rms = Math.sqrt(
          oscVOut.reduce((acc, val) => acc + val * val, 0) / Math.max(1, oscVOut.length)
        );
        dmmDisplay = `${rms.toFixed(2)}V~`;
      } else {
        dmmDisplay = `${(v0 - v1).toFixed(2)}V`;
      }
      energized = vDiff > 0.01 || currentMa > 0.1;
    } else {
      energized = vDiff > 0.05 || Math.abs(v0) > 0.1;
    }

    const powerMw = vDiff * currentMa;

    // Phase 5: Thermal Mass Integration (P = V*I -> Temperature Rise -> Burnout)
    const prevTemp = persistentState.temperaturesC.get(c.id) ?? stimuli.temperatureC;
    const rTheta = c.kind === 'resistor' ? 240 : c.kind === 'led' ? 350 : 120; // degC/W
    const targetTemp = stimuli.temperatureC + (powerMw / 1000) * rTheta;
    const nextTemp = prevTemp + (targetTemp - prevTemp) * 0.28;
    persistentState.temperaturesC.set(c.id, nextTemp);

    if (c.kind === 'resistor' && powerMw > 250) {
      overcurrent = true;
      warning = `${c.label} power dissipation ${powerMw.toFixed(0)} mW > 250 mW quarter-watt rating!`;
      if (powerMw > 750 || nextTemp > 165) {
        burnedOut = true;
        persistentState.burnedComponents.add(c.id);
      }
    } else if ((c.kind === 'led' || c.kind === 'rgb_led') && currentMa > 65 && nextTemp > 140) {
      burnedOut = true;
      persistentState.burnedComponents.add(c.id);
    }

    if (warning && !warnings.includes(warning)) warnings.push(warning);
    if (!powerKinds.has(c.kind) && c.kind !== 'voltmeter') {
      totalCurrentMa += currentMa;
      totalPowerMw += powerMw;
    }

    componentTelemetry[c.id] = {
      compId: c.id,
      label: c.label,
      kind: c.kind,
      voltageAcross: Number(vDiff.toFixed(2)),
      nodeVoltages: pinVoltages,
      currentMa: Number(currentMa.toFixed(1)),
      powerMw: Number(powerMw.toFixed(1)),
      temperatureC: Number(nextTemp.toFixed(1)),
      burnedOut,
      fuseBlown,
      dmmDisplay,
      energized,
      brightness,
      rpm,
      servoAngleDeg,
      overcurrent,
      reversePolarity,
      overvoltage,
      warning,
    };
  }

  for (const w of wires) {
    const r = latestStep.topo.find(`${w.fromCompId}:${w.fromPin}`);
    if (latestStep.topo.gndRoots.has(r)) {
      wireColors[w.id] = 'gnd';
      continue;
    }
    const v = getFinalV(w.fromCompId, w.fromPin);
    if (Math.abs(v) > 0.15) {
      energizedWires.add(w.id);
      wireColors[w.id] = v >= 4.2 ? 'vcc' : 'signal';
    } else {
      wireColors[w.id] = 'idle';
    }
  }

  const logicChannels: LogicChannelTrace[] = components.some((c) => c.kind === 'arduino_uno')
    ? [
        { label: 'D13 (PB5)', samples: logicTraces.D13_LED },
        { label: 'D9 (PWM)', samples: logicTraces.D9_PWM },
        { label: 'D2 (INT0)', samples: logicTraces.D2 },
      ]
    : [];

  const solveElapsedMs =
    (typeof performance !== 'undefined' ? performance.now() : Date.now()) - tStartMs;

  return {
    isPowered: true,
    totalCurrentMa: Number(totalCurrentMa.toFixed(1)),
    totalPowerMw: Number(totalPowerMw.toFixed(1)),
    hasGround,
    hasPowerSource,
    netVoltages,
    pinNetMap,
    componentTelemetry,
    energizedWires,
    wireColors,
    oscilloscope: {
      timeMs: oscTimeMs,
      vIn: oscVIn,
      vOut: oscVOut,
      triggerIndex,
      probeLabel: probeComp ? `${probeComp.label} (${probeComp.kind})` : 'No Probe',
      logicChannels,
    },
    diagnostics: {
      matrixSize: latestStep.topo.idxToRoot.length,
      branchCount: Math.max(0, latestStep.xVec.length - latestStep.topo.idxToRoot.length),
      nrIterationsMax,
      adaptiveSteps: stepCount,
      minDtUs: Number((minDtUsed * 1e6).toFixed(1)),
      maxDtUs: Number((maxDtUsed * 1e6).toFixed(1)),
      solveTimeMs: Number(solveElapsedMs.toFixed(2)),
      avrCyclesRan,
      serialOutput,
      busEvents,
    },
    warnings,
  };
}

/** Phase 6: CAD Netlist Exports (SPICE .cir & KiCad S-Expression .net) and SPICE .cir Importer */
export function generateSpiceNetlist(
  title: string,
  components: SchematicComponent[],
  pinNetMap: Record<string, string>
): string {
  const safeNet = (cid: string, pin: number) =>
    (pinNetMap[`${cid}:${pin}`] || `N_${cid}_${pin}`).replace(/\s+/g, '_');

  const lines = [
    `* J.A.R.V.I.S. SPICE Netlist: ${title}`,
    `* Generated ${new Date().toISOString()}`,
    '.model D_1N4007 D(IS=2.5e-9 N=1.9 RS=0.6)',
    '.model LED_RED D(IS=1e-18 N=1.85 RS=12)',
    '.model Q_2N2222 NPN(IS=1e-13 BF=150 BR=2.5)',
    '',
  ];

  for (const c of components) {
    if (c.kind === 'ground') continue;
    if (c.kind === 'resistor' || c.kind === 'capacitor' || c.kind === 'polarized_cap' || c.kind === 'inductor') {
      lines.push(`${c.label} ${safeNet(c.id, 0)} ${safeNet(c.id, 1)} ${c.value || '1k'}`);
    } else if (c.kind === 'voltage' || c.kind === 'battery_9v' || c.kind === 'coin_cell') {
      lines.push(`${c.label} ${safeNet(c.id, 0)} ${safeNet(c.id, 1)} DC ${getSourceVoltage(c)}`);
    } else if (c.kind === 'led' || c.kind === 'diode') {
      lines.push(`${c.label} ${safeNet(c.id, 0)} ${safeNet(c.id, 1)} ${c.kind === 'led' ? 'LED_RED' : 'D_1N4007'}`);
    } else if (c.kind === 'transistor') {
      lines.push(`Q_${c.label} ${safeNet(c.id, 1)} ${safeNet(c.id, 0)} ${safeNet(c.id, 2)} Q_2N2222`);
    } else {
      lines.push(`* ${c.kind.toUpperCase()} ${c.label} (${safeNet(c.id, 0)}, ${safeNet(c.id, 1)}) ${c.value}`);
    }
  }
  lines.push('', '.tran 50u 20m', '.end');
  return lines.join('\n');
}

export function generateKiCadNetlist(
  title: string,
  components: SchematicComponent[],
  wires: SchematicWire[],
  pinNetMap: Record<string, string>
): string {
  const nets = new Map<string, Array<{ ref: string; pin: number }>>();
  const addPin = (netName: string, ref: string, pin: number) => {
    const arr = nets.get(netName) || [];
    if (!arr.some((n) => n.ref === ref && n.pin === pin)) arr.push({ ref, pin });
    nets.set(netName, arr);
  };

  for (const c of components) {
    const count = getEnginePinOffsets(c.kind).length;
    for (let p = 0; p < count; p++) {
      const net = pinNetMap[`${c.id}:${p}`] || `Unconnected-${c.label}-${p + 1}`;
      addPin(net, c.label, p + 1);
    }
  }

  const compXml = components
    .filter((c) => c.kind !== 'ground')
    .map(
      (c) =>
        `    (comp (ref "${c.label}") (value "${c.value || c.kind}") (footprint "JarvisLib:${c.kind}"))`
    )
    .join('\n');

  let code = 1;
  const netXml = Array.from(nets.entries())
    .map(([netName, nodes]) => {
      const nodesStr = nodes.map((n) => `(node (ref "${n.ref}") (pin "${n.pin}"))`).join(' ');
      return `    (net (code "${code++}") (name "${netName}") ${nodesStr})`;
    })
    .join('\n');

  return [
    '(export (version "D")',
    `  (design (source "${title}") (date "${new Date().toISOString()}") (tool "J.A.R.V.I.S. Circuit Studio"))`,
    '  (components',
    compXml,
    '  )',
    `  (nets ; ${wires.length} schematic wires mapped`,
    netXml,
    '  )',
    ')',
  ].join('\n');
}

export function parseSpiceNetlist(text: string): {
  title: string;
  components: SchematicComponent[];
  wires: SchematicWire[];
} {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let title = 'Imported SPICE Netlist';
  if (lines[0]?.startsWith('*')) {
    title = lines[0].replace(/^\*+\s*/, '').slice(0, 48) || title;
  }

  const components: SchematicComponent[] = [];
  const netEndpoints = new Map<string, Array<{ compId: string; pin: number }>>();
  let idx = 0;

  for (const raw of lines) {
    if (raw.startsWith('*') || raw.startsWith('.')) continue;
    const tok = raw.split(/\s+/);
    if (tok.length < 3) continue;
    const label = tok[0];
    const ch = label[0].toUpperCase();
    let kind: ComponentKind = 'resistor';
    if (ch === 'V') kind = 'voltage';
    else if (ch === 'C') kind = 'capacitor';
    else if (ch === 'L') kind = 'inductor';
    else if (ch === 'D') kind = tok.slice(3).join(' ').toUpperCase().includes('LED') ? 'led' : 'diode';
    else if (ch === 'Q') kind = 'transistor';

    const nA = tok[1];
    const nB = tok[2];
    const val = tok.slice(3).join(' ') || '1k';
    const col = idx % 4;
    const row = Math.floor(idx / 4);
    const id = `imp_${idx}_${Date.now().toString(36).slice(-3)}`;

    components.push({
      id,
      kind,
      label,
      value: val,
      x: 120 + col * 120,
      y: 120 + row * 120,
      rotation: 0,
    });

    const addEp = (net: string, pin: number) => {
      const list = netEndpoints.get(net) || [];
      list.push({ compId: id, pin });
      netEndpoints.set(net, list);
    };
    addEp(nA, 0);
    addEp(nB, 1);
    if (ch === 'Q' && tok[3]) addEp(tok[3], 2);
    idx++;
  }

  // Add explicit Ground component for node '0' or 'GND'
  const gndKey = netEndpoints.has('0') ? '0' : netEndpoints.has('GND') ? 'GND' : null;
  if (gndKey) {
    const gid = `imp_gnd_${Date.now().toString(36).slice(-3)}`;
    components.push({ id: gid, kind: 'ground', label: 'GND', value: '0V', x: 120, y: 340, rotation: 0 });
    const list = netEndpoints.get(gndKey) || [];
    list.push({ compId: gid, pin: 0 });
    netEndpoints.set(gndKey, list);
  }

  const wires: SchematicWire[] = [];
  let wIdx = 0;
  for (const endpoints of netEndpoints.values()) {
    for (let i = 1; i < endpoints.length; i++) {
      wires.push({
        id: `imp_w_${wIdx++}`,
        fromCompId: endpoints[0].compId,
        fromPin: endpoints[0].pin,
        toCompId: endpoints[i].compId,
        toPin: endpoints[i].pin,
      });
    }
  }

  return { title, components, wires };
}
