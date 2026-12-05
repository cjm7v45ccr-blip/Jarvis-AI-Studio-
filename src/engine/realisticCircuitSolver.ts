import type { SchematicComponent, SchematicWire } from './circuitStudioController';
import {
  createPersistentSimState,
  generateKiCadNetlist,
  generateSpiceNetlist,
  getACFrequency,
  getResistorColorBands,
  getSourceVoltage,
  isACSource,
  notifySwitchToggled,
  parseEngineeringValue,
  parseSpiceNetlist,
  resetPersistentFaults,
  runSpiceMnaSimulation,
  type ComponentSimTelemetry,
  type EnvironmentStimuli,
  type LogicChannelTrace,
  type MultimeterMode,
  type OscSettings,
  type PersistentSimState,
  type RealisticSimulationOutput,
  type SolverDiagnostics,
} from './spiceMnaEngine';

export {
  createPersistentSimState,
  generateKiCadNetlist,
  generateSpiceNetlist,
  getACFrequency,
  getResistorColorBands,
  getSourceVoltage,
  isACSource,
  notifySwitchToggled,
  parseEngineeringValue,
  parseSpiceNetlist,
  resetPersistentFaults,
  type ComponentSimTelemetry,
  type EnvironmentStimuli,
  type LogicChannelTrace,
  type MultimeterMode,
  type OscSettings,
  type PersistentSimState,
  type RealisticSimulationOutput,
  type SolverDiagnostics,
};

const SHARED_SYNC_STATE = createPersistentSimState();

export function solveRealisticCircuit(
  components: SchematicComponent[],
  wires: SchematicWire[],
  switchStates: Record<string, boolean>,
  potValues: Record<string, number>,
  isPowered: boolean,
  stimuli: EnvironmentStimuli = { lightLux: 500, temperatureC: 25, distanceCm: 100, simTimeSec: 0 },
  probeCompId?: string | null,
  multimeterModes: Record<string, MultimeterMode> = {},
  arduinoSource?: string,
  oscSettings?: Partial<OscSettings>,
  persistentState: PersistentSimState = SHARED_SYNC_STATE
): RealisticSimulationOutput {
  return runSpiceMnaSimulation({
    components,
    wires,
    switchStates,
    potValues,
    isPowered,
    stimuli,
    probeCompId,
    multimeterModes,
    arduinoSource,
    oscSettings,
    persistentState,
  });
}

export interface CircuitHealthReport {
  status: 'healthy' | 'warning' | 'fault';
  issues: string[];
  floatingLabels: string[];
}

export function analyzeCircuitHealth(
  components: SchematicComponent[],
  wires: SchematicWire[],
  simOutput: RealisticSimulationOutput
): CircuitHealthReport {
  const issues: string[] = [...simOutput.warnings];
  const floatingLabels: string[] = [];

  if (components.length > 0 && !simOutput.hasPowerSource) {
    issues.push('No power source detected (add V_DC/AC, 9V Battery, Coin Cell, +5V Rail, or Arduino Uno).');
  }
  if (components.length > 1 && !simOutput.hasGround) {
    issues.push('No Ground (GND) reference connected for return current.');
  }

  const connectedCompIds = new Set<string>();
  for (const w of wires) {
    connectedCompIds.add(w.fromCompId);
    connectedCompIds.add(w.toCompId);
  }
  for (const c of components) {
    if (!connectedCompIds.has(c.id)) {
      floatingLabels.push(c.label);
    }
  }
  if (floatingLabels.length > 0) {
    issues.push(`Unwired component(s): ${floatingLabels.join(', ')}.`);
  }

  const hasFault = Object.values(simOutput.componentTelemetry).some(
    (t) => t.overcurrent || t.burnedOut || t.fuseBlown || t.reversePolarity || t.overvoltage
  );
  const status: CircuitHealthReport['status'] =
    hasFault || (!simOutput.hasGround && components.length > 1)
      ? 'fault'
      : issues.length > 0
        ? 'warning'
        : 'healthy';

  return { status, issues, floatingLabels };
}
