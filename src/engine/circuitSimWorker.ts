/**
 * Background Web Worker running MNA SPICE solver, transient adaptive stepping,
 * ATmega328P CPU execution, and streaming scope/telemetry frames into SharedArrayBuffer ring buffers.
 */
import type { SchematicComponent, SchematicWire } from './circuitStudioController';
import {
  createPersistentSimState,
  notifySwitchToggled,
  resetPersistentFaults,
  runSpiceMnaSimulation,
  type EnvironmentStimuli,
  type MultimeterMode,
  type OscSettings,
} from './spiceMnaEngine';

// SharedArrayBuffer ring header layout (Int32Array[0..3] control, Float64Array[2..] oscilloscope/telemetry payload)
export const SAB_CTRL_SEQ = 0; // Incremented atomically per published frame
export const SAB_CTRL_SAMPLE_LEN = 1;
export const SAB_FLOAT_OFFSET = 4; // Reserve first 16 bytes for Int32 header -> start at float64 index 2 (4 floats metadata + scope)
export const SAB_META_ITOTAL = 2;
export const SAB_META_PTOTAL = 3;
export const SAB_SCOPE_MAX = 128;

export interface WorkerSolveRequest {
  type: 'solve';
  reqId: number;
  components: SchematicComponent[];
  wires: SchematicWire[];
  switchStates: Record<string, boolean>;
  potValues: Record<string, number>;
  isPowered: boolean;
  stimuli: EnvironmentStimuli;
  probeCompId: string | null;
  multimeterModes: Record<string, MultimeterMode>;
  arduinoSource: string;
  oscSettings: Partial<OscSettings>;
}

export type WorkerControlRequest =
  | { type: 'init_sab'; sab: SharedArrayBuffer }
  | { type: 'reset_faults' }
  | { type: 'switch_toggle'; compId: string; simTimeSec: number }
  | WorkerSolveRequest;

const persistentState = createPersistentSimState();
let ctrlView: Int32Array | null = null;
let floatView: Float64Array | null = null;

self.onmessage = (event: MessageEvent<WorkerControlRequest>) => {
  const msg = event.data;
  if (msg.type === 'init_sab') {
    ctrlView = new Int32Array(msg.sab);
    floatView = new Float64Array(msg.sab);
    return;
  }

  if (msg.type === 'reset_faults') {
    resetPersistentFaults(persistentState);
    return;
  }

  if (msg.type === 'switch_toggle') {
    notifySwitchToggled(msg.compId, msg.simTimeSec, persistentState);
    return;
  }

  if (msg.type === 'solve') {
    const output = runSpiceMnaSimulation({
      components: msg.components,
      wires: msg.wires,
      switchStates: msg.switchStates,
      potValues: msg.potValues,
      isPowered: msg.isPowered,
      stimuli: msg.stimuli,
      probeCompId: msg.probeCompId,
      multimeterModes: msg.multimeterModes,
      arduinoSource: msg.arduinoSource,
      oscSettings: msg.oscSettings,
      persistentState,
    });

    // Publish scope & aggregate metrics straight into zero-copy SharedArrayBuffer ring buffer if isolated
    if (ctrlView && floatView) {
      const len = Math.min(SAB_SCOPE_MAX, output.oscilloscope.vOut.length);
      floatView[SAB_META_ITOTAL] = output.totalCurrentMa;
      floatView[SAB_META_PTOTAL] = output.totalPowerMw;
      const baseVIn = 8;
      const baseVOut = 8 + SAB_SCOPE_MAX;
      for (let i = 0; i < len; i++) {
        floatView[baseVIn + i] = output.oscilloscope.vIn[i] ?? 0;
        floatView[baseVOut + i] = output.oscilloscope.vOut[i] ?? 0;
      }
      Atomics.store(ctrlView, SAB_CTRL_SAMPLE_LEN, len);
      Atomics.add(ctrlView, SAB_CTRL_SEQ, 1);
    }

    // Serialize Set<string> cleanly for postMessage transport
    (self as unknown as Worker).postMessage({
      type: 'solved',
      reqId: msg.reqId,
      energizedWireIds: Array.from(output.energizedWires),
      sabUsed: Boolean(ctrlView),
      result: {
        ...output,
        energizedWires: undefined,
      },
    });
  }
};
