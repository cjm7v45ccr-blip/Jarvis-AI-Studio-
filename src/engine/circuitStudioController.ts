import { simulateCircuit, type CircuitSimulationInput, type CircuitSimulationResult } from './circuitSimulator';
import {
  getCatalogItem,
  getCatalogPinName,
  resolveComponentKindFuzzy,
  type ComponentKind,
} from './componentCatalog';
import {
  analyzeCircuitHealth,
  solveRealisticCircuit,
  type EnvironmentStimuli,
} from './realisticCircuitSolver';

export type { ComponentKind };

export interface SchematicComponent {
  id: string;
  kind: ComponentKind;
  label: string;
  value: string;
  x: number;
  y: number;
  rotation: 0 | 90 | 180 | 270;
}

export interface SchematicWire {
  id: string;
  fromCompId: string;
  fromPin: number;
  toCompId: string;
  toPin: number;
  color?: string;
}

export interface CircuitStudioState {
  title: string;
  components: SchematicComponent[];
  wires: SchematicWire[];
  simType: CircuitSimulationInput['circuitType'];
  simResult: CircuitSimulationResult;
}

export const PRESET_TEMPLATES: Array<{
  id: string;
  name: string;
  simType: CircuitSimulationInput['circuitType'];
  components: SchematicComponent[];
  wires: SchematicWire[];
}> = [
  {
    id: 'rc_filter',
    name: 'RC Low-Pass Filter',
    simType: 'rc_filter',
    components: [
      { id: 'v1', kind: 'voltage', label: 'V1', value: '5V AC', x: 140, y: 220, rotation: 0 },
      { id: 'r1', kind: 'resistor', label: 'R1', value: '1k', x: 280, y: 140, rotation: 0 },
      { id: 'c1', kind: 'capacitor', label: 'C1', value: '1uF', x: 400, y: 220, rotation: 90 },
      { id: 'g1', kind: 'ground', label: 'GND', value: '0V', x: 140, y: 320, rotation: 0 },
      { id: 'g2', kind: 'ground', label: 'GND', value: '0V', x: 400, y: 320, rotation: 0 },
    ],
    wires: [
      { id: 'w1', fromCompId: 'v1', fromPin: 0, toCompId: 'r1', toPin: 0 },
      { id: 'w2', fromCompId: 'r1', fromPin: 1, toCompId: 'c1', toPin: 0 },
      { id: 'w3', fromCompId: 'v1', fromPin: 1, toCompId: 'g1', toPin: 0 },
      { id: 'w4', fromCompId: 'c1', fromPin: 1, toCompId: 'g2', toPin: 0 },
    ],
  },
  {
    id: 'dc_divider',
    name: 'Voltage Divider',
    simType: 'dc_divider',
    components: [
      { id: 'v1', kind: 'voltage', label: 'V1', value: '12V DC', x: 160, y: 220, rotation: 0 },
      { id: 'r1', kind: 'resistor', label: 'R1', value: '1k', x: 340, y: 160, rotation: 90 },
      { id: 'r2', kind: 'resistor', label: 'R2', value: '2.2k', x: 340, y: 260, rotation: 90 },
      { id: 'g1', kind: 'ground', label: 'GND', value: '0V', x: 160, y: 320, rotation: 0 },
      { id: 'g2', kind: 'ground', label: 'GND', value: '0V', x: 340, y: 340, rotation: 0 },
    ],
    wires: [
      { id: 'w1', fromCompId: 'v1', fromPin: 0, toCompId: 'r1', toPin: 0 },
      { id: 'w2', fromCompId: 'r1', fromPin: 1, toCompId: 'r2', toPin: 0 },
      { id: 'w3', fromCompId: 'v1', fromPin: 1, toCompId: 'g1', toPin: 0 },
      { id: 'w4', fromCompId: 'r2', fromPin: 1, toCompId: 'g2', toPin: 0 },
    ],
  },
  {
    id: 'rlc_resonant',
    name: 'RLC Resonant Tank',
    simType: 'rlc_resonant',
    components: [
      { id: 'v1', kind: 'voltage', label: 'V1', value: '5V AC', x: 120, y: 220, rotation: 0 },
      { id: 'r1', kind: 'resistor', label: 'R1', value: '100', x: 240, y: 140, rotation: 0 },
      { id: 'l1', kind: 'inductor', label: 'L1', value: '10mH', x: 360, y: 140, rotation: 0 },
      { id: 'c1', kind: 'capacitor', label: 'C1', value: '1uF', x: 460, y: 220, rotation: 90 },
      { id: 'g1', kind: 'ground', label: 'GND', value: '0V', x: 120, y: 320, rotation: 0 },
      { id: 'g2', kind: 'ground', label: 'GND', value: '0V', x: 460, y: 320, rotation: 0 },
    ],
    wires: [
      { id: 'w1', fromCompId: 'v1', fromPin: 0, toCompId: 'r1', toPin: 0 },
      { id: 'w2', fromCompId: 'r1', fromPin: 1, toCompId: 'l1', toPin: 0 },
      { id: 'w3', fromCompId: 'l1', fromPin: 1, toCompId: 'c1', toPin: 0 },
      { id: 'w4', fromCompId: 'v1', fromPin: 1, toCompId: 'g1', toPin: 0 },
      { id: 'w5', fromCompId: 'c1', fromPin: 1, toCompId: 'g2', toPin: 0 },
    ],
  },
  {
    id: 'diode_rectifier',
    name: 'Diode Rectifier',
    simType: 'diode_rectifier',
    components: [
      { id: 'v1', kind: 'voltage', label: 'V1', value: '9V AC', x: 140, y: 220, rotation: 0 },
      { id: 'd1', kind: 'diode', label: 'D1', value: '1N4007', x: 280, y: 140, rotation: 0 },
      { id: 'r1', kind: 'resistor', label: 'R_load', value: '1k', x: 400, y: 220, rotation: 90 },
      { id: 'g1', kind: 'ground', label: 'GND', value: '0V', x: 140, y: 320, rotation: 0 },
      { id: 'g2', kind: 'ground', label: 'GND', value: '0V', x: 400, y: 320, rotation: 0 },
    ],
    wires: [
      { id: 'w1', fromCompId: 'v1', fromPin: 0, toCompId: 'd1', toPin: 0 },
      { id: 'w2', fromCompId: 'd1', fromPin: 1, toCompId: 'r1', toPin: 0 },
      { id: 'w3', fromCompId: 'v1', fromPin: 1, toCompId: 'g1', toPin: 0 },
      { id: 'w4', fromCompId: 'r1', fromPin: 1, toCompId: 'g2', toPin: 0 },
    ],
  },
  {
    id: 'opamp_amplifier',
    name: 'Inverting Op-Amp',
    simType: 'opamp_amplifier',
    components: [
      { id: 'v1', kind: 'voltage', label: 'V_in', value: '1V AC', x: 120, y: 220, rotation: 0 },
      { id: 'r1', kind: 'resistor', label: 'R_in', value: '1k', x: 240, y: 180, rotation: 0 },
      { id: 'u1', kind: 'opamp', label: 'U1', value: 'LM358', x: 380, y: 200, rotation: 0 },
      { id: 'r2', kind: 'resistor', label: 'R_f', value: '4.7k', x: 380, y: 100, rotation: 0 },
      { id: 'g1', kind: 'ground', label: 'GND', value: '0V', x: 120, y: 320, rotation: 0 },
    ],
    wires: [
      { id: 'w1', fromCompId: 'v1', fromPin: 0, toCompId: 'r1', toPin: 0 },
      { id: 'w2', fromCompId: 'r1', fromPin: 1, toCompId: 'u1', toPin: 0 },
      { id: 'w3', fromCompId: 'r1', fromPin: 1, toCompId: 'r2', toPin: 0 },
      { id: 'w4', fromCompId: 'r2', fromPin: 1, toCompId: 'u1', toPin: 2 },
      { id: 'w5', fromCompId: 'v1', fromPin: 1, toCompId: 'g1', toPin: 0 },
    ],
  },
  {
    id: 'arduino_led_blink',
    name: 'Arduino LED + Switch',
    simType: 'dc_divider',
    components: [
      { id: 'u1', kind: 'arduino_uno', label: 'UNO1', value: 'ATmega328P', x: 140, y: 200, rotation: 0 },
      { id: 'sw1', kind: 'pushbutton', label: 'SW1', value: 'Power Sw', x: 260, y: 120, rotation: 0 },
      { id: 'r1', kind: 'resistor', label: 'R1', value: '220', x: 380, y: 120, rotation: 0 },
      { id: 'd1', kind: 'led', label: 'LED1', value: 'Red 2V', x: 500, y: 180, rotation: 90 },
      { id: 'vm1', kind: 'voltmeter', label: 'VM1', value: 'DC V', x: 380, y: 260, rotation: 0 },
      { id: 'g1', kind: 'ground', label: 'GND', value: '0V', x: 500, y: 300, rotation: 0 },
    ],
    wires: [
      { id: 'w1', fromCompId: 'u1', fromPin: 0, toCompId: 'sw1', toPin: 0 },
      { id: 'w2', fromCompId: 'sw1', fromPin: 1, toCompId: 'r1', toPin: 0 },
      { id: 'w3', fromCompId: 'r1', fromPin: 1, toCompId: 'd1', toPin: 0 },
      { id: 'w4', fromCompId: 'd1', fromPin: 1, toCompId: 'g1', toPin: 0 },
      { id: 'w5', fromCompId: 'u1', fromPin: 1, toCompId: 'g1', toPin: 0 },
      { id: 'w6', fromCompId: 'd1', fromPin: 0, toCompId: 'vm1', toPin: 0 },
      { id: 'w7', fromCompId: 'vm1', fromPin: 1, toCompId: 'g1', toPin: 0 },
    ],
  },
  {
    id: 'bjt_motor_driver',
    name: '9V Motor BJT Driver',
    simType: 'dc_divider',
    components: [
      { id: 'bt1', kind: 'battery_9v', label: 'BAT1', value: '9V', x: 120, y: 220, rotation: 0 },
      { id: 'sw1', kind: 'slide_switch', label: 'SW1', value: 'SPDT', x: 220, y: 140, rotation: 0 },
      { id: 'r1', kind: 'resistor', label: 'R_base', value: '1k', x: 320, y: 200, rotation: 0 },
      { id: 'q1', kind: 'transistor', label: 'Q1', value: '2N2222', x: 440, y: 200, rotation: 0 },
      { id: 'm1', kind: 'dc_motor', label: 'M1', value: '9V Motor', x: 440, y: 100, rotation: 0 },
      { id: 'g1', kind: 'ground', label: 'GND', value: '0V', x: 120, y: 320, rotation: 0 },
    ],
    wires: [
      { id: 'w1', fromCompId: 'bt1', fromPin: 0, toCompId: 'sw1', toPin: 0 },
      { id: 'w2', fromCompId: 'sw1', fromPin: 1, toCompId: 'r1', toPin: 0 },
      { id: 'w3', fromCompId: 'r1', fromPin: 1, toCompId: 'q1', toPin: 0 },
      { id: 'w4', fromCompId: 'bt1', fromPin: 0, toCompId: 'm1', toPin: 0 },
      { id: 'w5', fromCompId: 'm1', fromPin: 1, toCompId: 'q1', toPin: 1 },
      { id: 'w6', fromCompId: 'q1', fromPin: 2, toCompId: 'g1', toPin: 0 },
      { id: 'w7', fromCompId: 'bt1', fromPin: 1, toCompId: 'g1', toPin: 0 },
    ],
  },
  {
    id: 'pot_dimmer_meter',
    name: 'Potentiometer Dimmer',
    simType: 'dc_divider',
    components: [
      { id: 'v1', kind: 'voltage', label: 'V1', value: '5V', x: 120, y: 220, rotation: 0 },
      { id: 'rv1', kind: 'potentiometer', label: 'POT1', value: '2k', x: 260, y: 180, rotation: 0 },
      { id: 'r1', kind: 'resistor', label: 'R1', value: '220', x: 380, y: 180, rotation: 0 },
      { id: 'd1', kind: 'led', label: 'LED1', value: 'Red 2V', x: 500, y: 220, rotation: 90 },
      { id: 'vm1', kind: 'voltmeter', label: 'VM1', value: 'V_out', x: 260, y: 300, rotation: 0 },
      { id: 'g1', kind: 'ground', label: 'GND', value: '0V', x: 500, y: 320, rotation: 0 },
    ],
    wires: [
      { id: 'w1', fromCompId: 'v1', fromPin: 0, toCompId: 'rv1', toPin: 0 },
      { id: 'w2', fromCompId: 'rv1', fromPin: 2, toCompId: 'g1', toPin: 0 },
      { id: 'w3', fromCompId: 'rv1', fromPin: 1, toCompId: 'r1', toPin: 0 },
      { id: 'w4', fromCompId: 'r1', fromPin: 1, toCompId: 'd1', toPin: 0 },
      { id: 'w5', fromCompId: 'd1', fromPin: 1, toCompId: 'g1', toPin: 0 },
      { id: 'w6', fromCompId: 'v1', fromPin: 1, toCompId: 'g1', toPin: 0 },
      { id: 'w7', fromCompId: 'rv1', fromPin: 1, toCompId: 'vm1', toPin: 0 },
      { id: 'w8', fromCompId: 'vm1', fromPin: 1, toCompId: 'g1', toPin: 0 },
    ],
  },
];

export const getComponentPinName = getCatalogPinName;

const STORAGE_KEY = 'jarvis_circuit_studio_v1';

class CircuitStudioController {
  private state: CircuitStudioState;
  private listeners = new Set<(state: CircuitStudioState) => void>();

  constructor() {
    let components = PRESET_TEMPLATES[0].components;
    let wires = PRESET_TEMPLATES[0].wires;
    let title = PRESET_TEMPLATES[0].name;
    let simType: CircuitSimulationInput['circuitType'] = 'rc_filter';

    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed.components)) components = parsed.components;
        if (Array.isArray(parsed.wires)) wires = parsed.wires;
        if (typeof parsed.title === 'string' && parsed.title.trim()) title = parsed.title;
        if (typeof parsed.simType === 'string') simType = parsed.simType;
      }
    } catch {}

    this.state = {
      title,
      components,
      wires,
      simType,
      simResult: simulateCircuit({ title, circuitType: simType }),
    };
  }

  private persistAndNotify() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          title: this.state.title,
          components: this.state.components,
          wires: this.state.wires,
          simType: this.state.simType,
        })
      );
    } catch {}
    const snap = this.getState();
    this.listeners.forEach((cb) => {
      try {
        cb(snap);
      } catch {}
    });
  }

  public getState(): CircuitStudioState {
    return {
      ...this.state,
      components: this.state.components.map((c) => ({ ...c })),
      wires: this.state.wires.map((w) => ({ ...w })),
    };
  }

  public subscribe(cb: (state: CircuitStudioState) => void): () => void {
    this.listeners.add(cb);
    cb(this.getState());
    return () => this.listeners.delete(cb);
  }

  public setTitle(title: string) {
    this.state.title = title;
    this.persistAndNotify();
  }

  public setComponentsAndWires(components: SchematicComponent[], wires: SchematicWire[]) {
    this.state.components = components;
    this.state.wires = wires;
    this.persistAndNotify();
  }

  /** Syncs UI manual edits (2D or 3D dragging/wiring) into controller & storage without echoing listeners. */
  public syncFromStage(patch: {
    title?: string;
    components: SchematicComponent[];
    wires: SchematicWire[];
    simType?: CircuitSimulationInput['circuitType'];
  }) {
    if (patch.title !== undefined) this.state.title = patch.title;
    this.state.components = patch.components.map((c) => ({ ...c }));
    this.state.wires = patch.wires.map((w) => ({ ...w }));
    if (patch.simType !== undefined) this.state.simType = patch.simType;
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          title: this.state.title,
          components: this.state.components,
          wires: this.state.wires,
          simType: this.state.simType,
        })
      );
    } catch {}
  }

  public updateComponent(
    ref: string,
    patch: {
      value?: string;
      label?: string;
      x?: number;
      y?: number;
      rotation?: 0 | 90 | 180 | 270;
    }
  ): { ok: boolean; summary: string } {
    const comp = this.resolveComponentRef(ref);
    if (!comp) {
      return { ok: false, summary: `Component "${ref}" not found on workbench.` };
    }
    const snap = (v: number) => Math.round(v / 20) * 20;
    this.state.components = this.state.components.map((c) =>
      c.id === comp.id
        ? {
            ...c,
            value: patch.value !== undefined ? patch.value : c.value,
            label: patch.label !== undefined ? patch.label : c.label,
            x: patch.x !== undefined ? snap(patch.x) : c.x,
            y: patch.y !== undefined ? snap(patch.y) : c.y,
            rotation: patch.rotation !== undefined ? patch.rotation : c.rotation,
          }
        : c
    );
    this.persistAndNotify();
    return {
      ok: true,
      summary: `Updated ${comp.label}${patch.value !== undefined ? ` to ${patch.value}` : ''}.`,
    };
  }

  public removeComponent(ref: string): { ok: boolean; summary: string } {
    const comp = this.resolveComponentRef(ref);
    if (!comp) {
      return { ok: false, summary: `Component "${ref}" not found on workbench.` };
    }
    this.state.components = this.state.components.filter((c) => c.id !== comp.id);
    this.state.wires = this.state.wires.filter(
      (w) => w.fromCompId !== comp.id && w.toCompId !== comp.id
    );
    this.persistAndNotify();
    return { ok: true, summary: `Removed ${comp.label} and its attached wires.` };
  }

  public disconnectWire(fromRef: string, toRef?: string): { ok: boolean; summary: string } {
    const cFrom = this.resolveComponentRef(fromRef);
    const cTo = toRef ? this.resolveComponentRef(toRef) : undefined;
    if (!cFrom) {
      return { ok: false, summary: `Component "${fromRef}" not found.` };
    }
    const before = this.state.wires.length;
    this.state.wires = this.state.wires.filter((w) => {
      if (cTo) {
        const matchPair =
          (w.fromCompId === cFrom.id && w.toCompId === cTo.id) ||
          (w.fromCompId === cTo.id && w.toCompId === cFrom.id);
        return !matchPair;
      }
      return w.fromCompId !== cFrom.id && w.toCompId !== cFrom.id;
    });
    const removed = before - this.state.wires.length;
    if (removed === 0) {
      return { ok: false, summary: 'No matching wires found to remove.' };
    }
    this.persistAndNotify();
    return { ok: true, summary: `Removed ${removed} wire(s).` };
  }

  public inspectLiveCircuit(
    switchStates: Record<string, boolean> = {},
    potValues: Record<string, number> = {},
    stimuli?: EnvironmentStimuli
  ) {
    const sim = solveRealisticCircuit(
      this.state.components,
      this.state.wires,
      switchStates,
      potValues,
      true,
      stimuli
    );
    const health = analyzeCircuitHealth(this.state.components, this.state.wires, sim);
    return {
      title: this.state.title,
      componentCount: this.state.components.length,
      wireCount: this.state.wires.length,
      components: this.state.components.map((c) => ({
        id: c.id,
        label: c.label,
        kind: c.kind,
        value: c.value,
        x: c.x,
        y: c.y,
        telemetry: sim.componentTelemetry[c.id],
      })),
      wires: this.state.wires.map((w) => {
        const c1 = this.state.components.find((c) => c.id === w.fromCompId);
        const c2 = this.state.components.find((c) => c.id === w.toCompId);
        return {
          id: w.id,
          from: c1 ? `${c1.label}.${getComponentPinName(c1.kind, w.fromPin)}` : w.fromCompId,
          to: c2 ? `${c2.label}.${getComponentPinName(c2.kind, w.toPin)}` : w.toCompId,
          role: sim.wireColors[w.id] || 'idle',
          color: w.color,
        };
      }),
      totalCurrentMa: sim.totalCurrentMa,
      totalPowerMw: sim.totalPowerMw,
      netVoltages: sim.netVoltages,
      health,
    };
  }

  public autoFixCircuit(
    switchStates: Record<string, boolean> = {},
    potValues: Record<string, number> = {},
    stimuli?: EnvironmentStimuli
  ): { ok: boolean; fixes: string[]; summary: string } {
    const fixes: string[] = [];
    let nextComps = this.state.components.map((c) => ({ ...c }));
    let nextWires = this.state.wires.map((w) => ({ ...w }));

    const simBefore = solveRealisticCircuit(nextComps, nextWires, switchStates, potValues, true, stimuli);

    // 1. Add missing Ground reference if power source negative pin is left floating
    const hasGnd = nextComps.some((c) => c.kind === 'ground');
    if (!hasGnd && nextComps.length > 0) {
      const powerComp = nextComps.find((c) =>
        ['voltage', 'battery_9v', 'coin_cell', 'arduino_uno'].includes(c.kind)
      );
      if (powerComp) {
        const gndComp: SchematicComponent = {
          id: `comp_gnd_${Date.now()}`,
          kind: 'ground',
          label: 'GND',
          value: '0V',
          x: Math.round((powerComp.x + 20) / 20) * 20,
          y: Math.round((powerComp.y + 100) / 20) * 20,
          rotation: 0,
        };
        nextComps.push(gndComp);
        nextWires.push({
          id: `wire_gnd_${Date.now()}`,
          fromCompId: powerComp.id,
          fromPin: 1,
          toCompId: gndComp.id,
          toPin: 0,
          color: '#1e293b',
        });
        fixes.push(`Added Ground reference wired to ${powerComp.label} negative/GND pin.`);
      }
    }

    // 2. Insert 220 ohm series current-limiting resistor for overcurrent LEDs
    for (const [compId, tel] of Object.entries(simBefore.componentTelemetry)) {
      if ((tel.kind === 'led' || tel.kind === 'rgb_led') && tel.overcurrent) {
        const anodeWireIdx = nextWires.findIndex(
          (w) =>
            (w.toCompId === compId && w.toPin === 0) ||
            (w.fromCompId === compId && w.fromPin === 0)
        );
        if (anodeWireIdx >= 0) {
          const orig = nextWires[anodeWireIdx];
          const ledComp = nextComps.find((c) => c.id === compId)!;
          const otherId = orig.fromCompId === compId ? orig.toCompId : orig.fromCompId;
          const otherPin = orig.fromCompId === compId ? orig.toPin : orig.fromPin;
          const resCount = nextComps.filter((c) => c.kind === 'resistor').length + 1;
          const rComp: SchematicComponent = {
            id: `comp_fixr_${Date.now()}_${resCount}`,
            kind: 'resistor',
            label: `R${resCount}`,
            value: '220',
            x: Math.round((ledComp.x - 100) / 20) * 20,
            y: Math.round((ledComp.y - 40) / 20) * 20,
            rotation: 0,
          };
          nextComps.push(rComp);
          nextWires.splice(anodeWireIdx, 1);
          nextWires.push(
            {
              id: `wire_fix1_${Date.now()}_${resCount}`,
              fromCompId: otherId,
              fromPin: otherPin,
              toCompId: rComp.id,
              toPin: 0,
              color: orig.color,
            },
            {
              id: `wire_fix2_${Date.now()}_${resCount}`,
              fromCompId: rComp.id,
              fromPin: 1,
              toCompId: ledComp.id,
              toPin: 0,
              color: orig.color,
            }
          );
          fixes.push(`Inserted 220 ohm limiting resistor (${rComp.label}) before ${ledComp.label} anode.`);
        }
      }
    }

    if (fixes.length === 0) {
      return {
        ok: true,
        fixes: [],
        summary: 'No automatic hardware fixes required; circuit passed basic protection checks.',
      };
    }

    this.state.components = nextComps;
    this.state.wires = nextWires;
    this.persistAndNotify();
    return {
      ok: true,
      fixes,
      summary: `Applied ${fixes.length} electrical fix(es): ${fixes.join(' ')}`,
    };
  }

  public loadTemplate(templateId: string): { ok: boolean; summary: string } {
    const clean = templateId.trim().toLowerCase();
    const tpl =
      PRESET_TEMPLATES.find(
        (p) => p.id.toLowerCase() === clean || p.name.toLowerCase().includes(clean)
      ) || PRESET_TEMPLATES[0];

    this.state.title = tpl.name;
    this.state.components = tpl.components.map((c) => ({ ...c }));
    this.state.wires = tpl.wires.map((w) => ({ ...w }));
    this.state.simType = tpl.simType;
    this.state.simResult = simulateCircuit({ title: tpl.name, circuitType: tpl.simType });
    this.persistAndNotify();
    return {
      ok: true,
      summary: `Loaded "${tpl.name}" template into the Circuit Studio (${tpl.components.length} components, ${tpl.wires.length} wires).`,
    };
  }

  public buildCustomSchematic(params: {
    title?: string;
    simType?: CircuitSimulationInput['circuitType'];
    components: Array<{
      id?: string;
      kind: ComponentKind;
      label: string;
      value?: string;
      x?: number;
      y?: number;
      rotation?: 0 | 90 | 180 | 270;
    }>;
    wires?: Array<{
      from: string; // component label or id
      fromPin?: number;
      to: string; // component label or id
      toPin?: number;
    }>;
  }): { ok: boolean; summary: string } {
    const builtComps: SchematicComponent[] = params.components.map((c, idx) => {
      const col = idx % 4;
      const row = Math.floor(idx / 4);
      const snap = (v: number) => Math.round(v / 20) * 20;
      const resolvedKind = resolveComponentKindFuzzy(String(c.kind)) || 'resistor';
      const catItem = getCatalogItem(resolvedKind);
      return {
        id: c.id || `comp_${Date.now()}_${idx}`,
        kind: resolvedKind,
        label: c.label || `${catItem?.prefix || resolvedKind.toUpperCase()}${idx + 1}`,
        value: c.value || catItem?.defaultValue || '',
        x: snap(c.x ?? 140 + col * 140),
        y: snap(c.y ?? 140 + row * 120),
        rotation: c.rotation ?? 0,
      };
    });

    const findComp = (ref: string) => {
      const low = ref.trim().toLowerCase();
      return builtComps.find(
        (c) => c.id.toLowerCase() === low || c.label.toLowerCase() === low
      );
    };

    const builtWires: SchematicWire[] = [];
    for (let i = 0; i < (params.wires?.length || 0); i++) {
      const w = params.wires![i];
      const cFrom = findComp(w.from);
      const cTo = findComp(w.to);
      if (cFrom && cTo) {
        builtWires.push({
          id: `wire_${Date.now()}_${i}`,
          fromCompId: cFrom.id,
          fromPin: w.fromPin ?? 0,
          toCompId: cTo.id,
          toPin: w.toPin ?? 0,
        });
      }
    }

    const title = params.title || 'Custom J.A.R.V.I.S. Schematic';
    const simType = params.simType || 'rc_filter';
    this.state.title = title;
    this.state.components = builtComps;
    this.state.wires = builtWires;
    this.state.simType = simType;
    this.state.simResult = simulateCircuit({ title, circuitType: simType });
    this.persistAndNotify();

    return {
      ok: true,
      summary: `Built schematic "${title}" in Circuit Studio with ${builtComps.length} components and ${builtWires.length} wires.`,
    };
  }

  public addComponent(params: {
    kind: ComponentKind | string;
    label?: string;
    value?: string;
    x?: number;
    y?: number;
    rotation?: 0 | 90 | 180 | 270;
  }): { ok: boolean; summary: string } {
    const snap = (v: number) => Math.round(v / 20) * 20;
    const resolvedKind = resolveComponentKindFuzzy(String(params.kind)) || 'resistor';
    const catItem = getCatalogItem(resolvedKind);
    const count = this.state.components.filter((c) => c.kind === resolvedKind).length + 1;
    const comp: SchematicComponent = {
      id: `comp_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      kind: resolvedKind,
      label: params.label || `${catItem?.prefix || resolvedKind.toUpperCase().slice(0, 3)}${count}`,
      value: params.value || catItem?.defaultValue || '',
      x: snap(params.x ?? 260 + (count % 3) * 100),
      y: snap(params.y ?? 200 + Math.floor(count / 3) * 100),
      rotation: params.rotation ?? 0,
    };
    this.state.components = [...this.state.components, comp];
    this.persistAndNotify();
    return {
      ok: true,
      summary: `Placed ${comp.kind} (${comp.label}${comp.value ? ` = ${comp.value}` : ''}) on the Circuit Studio canvas.`,
    };
  }

  private resolveComponentRef(ref: string): SchematicComponent | undefined {
    const low = ref.trim().toLowerCase();
    if (!low) return undefined;
    return (
      this.state.components.find(
        (c) => c.id.toLowerCase() === low || c.label.toLowerCase() === low
      ) ||
      this.state.components.find((c) => c.kind.toLowerCase().includes(low) || low.includes(c.kind.toLowerCase()))
    );
  }

  public connectWires(
    wireSpecs: Array<{ from: string; fromPin?: number; to: string; toPin?: number; color?: string }>
  ): { ok: boolean; summary: string; addedCount: number } {
    let addedCount = 0;
    const connectedPairs: string[] = [];
    const nextWires = [...this.state.wires];

    for (const spec of wireSpecs) {
      const cFrom = this.resolveComponentRef(spec.from);
      const cTo = this.resolveComponentRef(spec.to);
      if (!cFrom || !cTo) continue;

      const fromPin = spec.fromPin ?? 0;
      const toPin = spec.toPin ?? 0;
      const exists = nextWires.some(
        (w) =>
          (w.fromCompId === cFrom.id && w.fromPin === fromPin && w.toCompId === cTo.id && w.toPin === toPin) ||
          (w.fromCompId === cTo.id && w.fromPin === toPin && w.toCompId === cFrom.id && w.toPin === fromPin)
      );
      if (!exists) {
        nextWires.push({
          id: `wire_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          fromCompId: cFrom.id,
          fromPin,
          toCompId: cTo.id,
          toPin,
          ...(spec.color ? { color: spec.color } : {}),
        });
        addedCount++;
        connectedPairs.push(`${cFrom.label}[pin ${fromPin}] -> ${cTo.label}[pin ${toPin}]`);
      }
    }

    if (addedCount === 0) {
      return {
        ok: false,
        addedCount: 0,
        summary: 'Could not match those component labels or those pins are already connected.',
      };
    }

    this.state.wires = nextWires;
    this.persistAndNotify();
    return {
      ok: true,
      addedCount,
      summary: `Connected ${addedCount} wire(s) in Circuit Studio: ${connectedPairs.join(', ')}.`,
    };
  }

  public clear(): { ok: boolean; summary: string } {
    this.state.components = [];
    this.state.wires = [];
    this.persistAndNotify();
    return { ok: true, summary: 'Cleared the Circuit Studio canvas.' };
  }

  public runSimulation(typeOverride?: CircuitSimulationInput['circuitType']): CircuitSimulationResult {
    const t = typeOverride || this.state.simType || 'rc_filter';
    const r1Comp = this.state.components.find((c) => c.kind === 'resistor');
    const c1Comp = this.state.components.find((c) => c.kind === 'capacitor');
    const v1Comp = this.state.components.find((c) => c.kind === 'voltage');

    const parseNumeric = (val: string | undefined, fallback: number, mult = 1) => {
      if (!val) return fallback;
      const num = parseFloat(val);
      if (Number.isNaN(num)) return fallback;
      const lower = val.toLowerCase();
      if (lower.includes('k')) return num * 1000;
      if (lower.includes('m') && !lower.includes('mh')) return num * 1e6;
      if (lower.includes('u')) return num * 1e-6;
      if (lower.includes('n')) return num * 1e-9;
      if (lower.includes('p')) return num * 1e-12;
      if (lower.includes('mh')) return num * 1e-3;
      return num * mult;
    };

    const res = simulateCircuit({
      title: this.state.title,
      circuitType: t,
      r1: parseNumeric(r1Comp?.value, 1000),
      c1: parseNumeric(c1Comp?.value, 1e-6),
      v_in: parseNumeric(v1Comp?.value, 5),
    });
    this.state.simType = t;
    this.state.simResult = res;
    this.persistAndNotify();
    return res;
  }
}

export const circuitStudio = new CircuitStudioController();
