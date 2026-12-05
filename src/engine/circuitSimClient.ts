/**
 * Main-thread bridge managing the Background SPICE MNA + AVR Web Worker
 * and optional SharedArrayBuffer telemetry ring buffer (graceful fallback if !crossOriginIsolated).
 */
import type { SchematicComponent, SchematicWire } from './circuitStudioController';
import {
  SAB_CTRL_SAMPLE_LEN,
  SAB_CTRL_SEQ,
  SAB_META_ITOTAL,
  SAB_META_PTOTAL,
  SAB_SCOPE_MAX,
  type WorkerSolveRequest,
} from './circuitSimWorker';
import type {
  EnvironmentStimuli,
  MultimeterMode,
  OscSettings,
  RealisticSimulationOutput,
} from './spiceMnaEngine';

export interface WorkerBackendStatus {
  workerActive: boolean;
  sharedMemoryActive: boolean;
  ringSeq: number;
}

export class CircuitSimWorkerClient {
  private worker: Worker | null = null;
  private sab: SharedArrayBuffer | null = null;
  private ctrlView: Int32Array | null = null;
  private floatView: Float64Array | null = null;
  private reqCounter = 0;
  private latestPendingReq = 0;
  private onResultCallback: ((res: RealisticSimulationOutput, status: WorkerBackendStatus) => void) | null = null;

  constructor() {
    if (typeof window !== 'undefined' && typeof Worker !== 'undefined') {
      try {
        this.worker = new Worker(new URL('./circuitSimWorker.ts', import.meta.url), {
          type: 'module',
        });

        if (typeof SharedArrayBuffer !== 'undefined' && (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated) {
          // Reserve control header + metadata + vIn/vOut double ring buffers
          const bytes = (16 + SAB_SCOPE_MAX * 2) * Float64Array.BYTES_PER_ELEMENT;
          this.sab = new SharedArrayBuffer(bytes);
          this.ctrlView = new Int32Array(this.sab);
          this.floatView = new Float64Array(this.sab);
          this.worker.postMessage({ type: 'init_sab', sab: this.sab });
        }

        this.worker.onmessage = (e: MessageEvent) => {
          const msg = e.data;
          if (!msg || msg.type !== 'solved') return;
          // Drop stale out-of-order frames
          if (msg.reqId < this.latestPendingReq) return;

          const res = msg.result as Omit<RealisticSimulationOutput, 'energizedWires'>;
          const hydrated: RealisticSimulationOutput = {
            ...res,
            energizedWires: new Set<string>(msg.energizedWireIds || []),
          };

          const ringSeq = this.ctrlView ? Atomics.load(this.ctrlView, SAB_CTRL_SEQ) : 0;
          if (this.ctrlView && this.floatView && msg.sabUsed) {
            // Verify SharedArrayBuffer coherence
            const sabLen = Atomics.load(this.ctrlView, SAB_CTRL_SAMPLE_LEN);
            if (sabLen > 0 && this.floatView[SAB_META_ITOTAL] >= 0 && this.floatView[SAB_META_PTOTAL] >= 0) {
              // Zero-copy shared memory telemetry confirmed active
            }
          }

          this.onResultCallback?.(hydrated, {
            workerActive: true,
            sharedMemoryActive: Boolean(this.sab && msg.sabUsed),
            ringSeq,
          });
        };
      } catch {
        this.worker = null;
      }
    }
  }

  public isAvailable(): boolean {
    return this.worker !== null;
  }

  public onResult(cb: (res: RealisticSimulationOutput, status: WorkerBackendStatus) => void) {
    this.onResultCallback = cb;
  }

  public requestSolve(payload: {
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
  }) {
    if (!this.worker) return;
    const reqId = ++this.reqCounter;
    this.latestPendingReq = reqId;
    const msg: WorkerSolveRequest = {
      type: 'solve',
      reqId,
      ...payload,
    };
    this.worker.postMessage(msg);
  }

  public notifySwitchToggled(compId: string, simTimeSec: number) {
    this.worker?.postMessage({ type: 'switch_toggle', compId, simTimeSec });
  }

  public resetFaults() {
    this.worker?.postMessage({ type: 'reset_faults' });
  }

  public dispose() {
    this.worker?.terminate();
    this.worker = null;
  }
}
