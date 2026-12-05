import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Download,
  FileCode,
  Flame,
  FolderPlus,
  MousePointer,
  Play,
  Redo2,
  RotateCw,
  Ruler,
  Search,
  Send,
  Sparkles,
  Sun,
  Terminal,
  Thermometer,
  Trash2,
  Undo2,
  Upload,
  Wrench,
  Zap,
} from 'lucide-react';
import { simulateCircuit, type CircuitSimulationInput, type CircuitSimulationResult } from '../engine/circuitSimulator';
import {
  analyzeCircuitHealth,
  generateKiCadNetlist,
  generateSpiceNetlist as buildRealSpiceNetlist,
  parseSpiceNetlist,
  resetPersistentFaults,
  solveRealisticCircuit,
  type EnvironmentStimuli,
  type MultimeterMode,
  type OscSettings,
  type RealisticSimulationOutput,
} from '../engine/realisticCircuitSolver';
import { CircuitSimWorkerClient, type WorkerBackendStatus } from '../engine/circuitSimClient';
import { BUILTIN_ARDUINO_SKETCHES, type BuiltinSketchId } from '../engine/avr8Core';
import { Circuit3DView, WIRE_PALETTE } from './Circuit3DView';
import {
  circuitStudio,
  getComponentPinName,
  PRESET_TEMPLATES as CONTROLLER_PRESETS,
  type SchematicComponent,
  type SchematicWire,
} from '../engine/circuitStudioController';
import {
  CATEGORY_LABELS,
  COMPONENT_CATALOG,
  getCatalogItem,
  getCatalogPins,
  type ComponentCategory,
  type ComponentKind,
} from '../engine/componentCatalog';
import type { VaultFolder } from '../types/jarvis';

export type { ComponentKind, ComponentCategory, SchematicComponent, SchematicWire };
type StudioSchematicComponent = SchematicComponent;
type StudioSchematicWire = SchematicWire;

interface CircuitStudioStageProps {
  onSaveToVault?: (folder: VaultFolder, title: string, content: string) => Promise<void>;
  onAskJarvis?: (prompt: string) => void;
}

const GRID = 20;
const STORAGE_KEY = 'jarvis_circuit_studio_v1';

function getWorldPinPos(comp: SchematicComponent, pinIdx: number): { x: number; y: number } {
  const pins = getCatalogPins(comp.kind);
  const p = pins[pinIdx] || pins[0];
  const rad = (comp.rotation * Math.PI) / 180;
  const rx = p.x * Math.cos(rad) - p.y * Math.sin(rad);
  const ry = p.x * Math.sin(rad) + p.y * Math.cos(rad);
  return { x: Math.round(comp.x + rx), y: Math.round(comp.y + ry) };
}

function renderComponentSymbol(kind: ComponentKind) {
  switch (kind) {
    case 'resistor':
    case 'flex_sensor':
      return (
        <g stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d="M -40 0 L -24 0 L -20 -9 L -12 9 L -4 -9 L 4 9 L 12 -9 L 20 9 L 24 0 L 40 0" />
          {kind === 'flex_sensor' && <path d="M -18 -15 Q 0 -22 18 -15" strokeWidth="1.4" />}
        </g>
      );
    case 'capacitor':
      return (
        <g stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <line x1="-40" y1="0" x2="-6" y2="0" />
          <line x1="-6" y1="-16" x2="-6" y2="16" />
          <line x1="6" y1="-16" x2="6" y2="16" />
          <line x1="6" y1="0" x2="40" y2="0" />
        </g>
      );
    case 'inductor':
      return (
        <path
          d="M -40 0 L -24 0 A 6 6 0 0 1 -12 0 A 6 6 0 0 1 0 0 A 6 6 0 0 1 12 0 A 6 6 0 0 1 24 0 L 40 0"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      );
    case 'voltage':
    case 'power_supply':
    case 'function_gen':
      return (
        <g stroke="currentColor" strokeWidth="2" fill="none">
          <line x1="0" y1="-40" x2="0" y2="-18" />
          <circle cx="0" cy="0" r="18" fill="#040b14" />
          <line x1="0" y1="18" x2="0" y2="40" />
          {kind === 'function_gen' ? (
            <path d="M -9 0 Q -4.5 -8 0 0 T 9 0" strokeWidth="1.8" />
          ) : (
            <>
              <line x1="-5" y1="-7" x2="5" y2="-7" />
              <line x1="0" y1="-12" x2="0" y2="-2" />
              <line x1="-5" y1="8" x2="5" y2="8" />
            </>
          )}
        </g>
      );
    case 'ground':
      return (
        <g stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <line x1="0" y1="-20" x2="0" y2="0" />
          <line x1="-14" y1="0" x2="14" y2="0" />
          <line x1="-9" y1="6" x2="9" y2="6" />
          <line x1="-4" y1="12" x2="4" y2="12" />
        </g>
      );
    case 'diode':
    case 'zener_diode':
    case 'photodiode':
      return (
        <g stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <line x1="-40" y1="0" x2="-10" y2="0" />
          <polygon points="-10,-12 -10,12 10,0" fill="#040b14" />
          <line x1="10" y1="-12" x2="10" y2="12" />
          {kind === 'zener_diode' && (
            <>
              <line x1="10" y1="-12" x2="5" y2="-16" />
              <line x1="10" y1="12" x2="15" y2="16" />
            </>
          )}
          {kind === 'photodiode' && (
            <>
              <line x1="-14" y1="-24" x2="-4" y2="-14" strokeWidth="1.5" />
              <line x1="-4" y1="-26" x2="6" y2="-16" strokeWidth="1.5" />
            </>
          )}
          <line x1="10" y1="0" x2="40" y2="0" />
        </g>
      );
    case 'transistor':
    case 'pnp_bjt':
    case 'tip120':
      return (
        <g stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none">
          <circle cx="4" cy="0" r="22" fill="#040b14" />
          <line x1="-40" y1="0" x2="-8" y2="0" />
          <line x1="-8" y1="-12" x2="-8" y2="12" strokeWidth="2.5" />
          <line x1="-8" y1="-6" x2="20" y2="-24" />
          <line x1="20" y1="-24" x2="20" y2="-40" />
          <line x1="-8" y1="6" x2="20" y2="24" />
          <line x1="20" y1="24" x2="20" y2="40" />
          <text x="12" y="4" textAnchor="middle" className="fill-[#7ceeff] font-mono text-[8px] stroke-none">
            {kind === 'pnp_bjt' ? 'PNP' : kind === 'tip120' ? 'DARL' : 'NPN'}
          </text>
        </g>
      );
    case 'opamp':
      return (
        <g stroke="currentColor" strokeWidth="2" strokeLinejoin="round" fill="none">
          <polygon points="-24,-26 -24,26 24,0" fill="#040b14" />
          <line x1="-40" y1="-15" x2="-24" y2="-15" />
          <line x1="-40" y1="15" x2="-24" y2="15" />
          <line x1="24" y1="0" x2="40" y2="0" />
          <line x1="-19" y1="-15" x2="-13" y2="-15" strokeWidth="1.5" />
          <line x1="-19" y1="15" x2="-13" y2="15" strokeWidth="1.5" />
          <line x1="-16" y1="12" x2="-16" y2="18" strokeWidth="1.5" />
        </g>
      );
    case 'potentiometer':
      return (
        <g stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d="M -40 0 L -24 0 L -20 -9 L -12 9 L -4 -9 L 4 9 L 12 -9 L 20 9 L 24 0 L 40 0" />
          <line x1="0" y1="30" x2="0" y2="12" />
          <polyline points="-4,17 0,11 4,17" />
        </g>
      );
    case 'polarized_cap':
      return (
        <g stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none">
          <line x1="-40" y1="0" x2="-6" y2="0" />
          <line x1="-6" y1="-16" x2="-6" y2="16" />
          <path d="M 8 -16 Q 3 0 8 16" />
          <line x1="6" y1="0" x2="40" y2="0" />
          <line x1="-16" y1="-12" x2="-10" y2="-12" strokeWidth="1.5" />
          <line x1="-13" y1="-15" x2="-13" y2="-9" strokeWidth="1.5" />
        </g>
      );
    case 'battery_9v':
    case 'battery_1v5_array':
    case 'coin_cell':
    case 'solar_cell':
    case 'potato_battery':
    case 'lemon_battery':
      return (
        <g stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none">
          <line x1="0" y1="-40" x2="0" y2="-8" />
          <line x1="-16" y1="-8" x2="16" y2="-8" />
          <line x1="-9" y1="-2" x2="9" y2="-2" strokeWidth="3" />
          <line x1="-16" y1="4" x2="16" y2="4" />
          <line x1="-9" y1="10" x2="9" y2="10" strokeWidth="3" />
          <line x1="0" y1="10" x2="0" y2="40" />
        </g>
      );
    case 'vcc_rail':
      return (
        <g stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none">
          <line x1="0" y1="20" x2="0" y2="-4" />
          <polyline points="-10,2 0,-10 10,2" />
        </g>
      );
    case 'led':
      return (
        <g stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <line x1="-40" y1="0" x2="-10" y2="0" />
          <polygon points="-10,-11 -10,11 10,0" fill="#040b14" />
          <line x1="10" y1="-11" x2="10" y2="11" />
          <line x1="10" y1="0" x2="40" y2="0" />
          <line x1="2" y1="-16" x2="10" y2="-24" strokeWidth="1.5" />
          <line x1="10" y1="-14" x2="18" y2="-22" strokeWidth="1.5" />
        </g>
      );
    case 'light_bulb':
      return (
        <g stroke="currentColor" strokeWidth="2" fill="none">
          <line x1="-40" y1="0" x2="-16" y2="0" />
          <circle cx="0" cy="0" r="16" fill="#040b14" />
          <line x1="-10" y1="-10" x2="10" y2="10" />
          <line x1="10" y1="-10" x2="-10" y2="10" />
          <line x1="16" y1="0" x2="40" y2="0" />
        </g>
      );
    case 'rgb_led':
      return (
        <g stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round">
          <circle cx="0" cy="-4" r="18" fill="#040b14" />
          <line x1="-30" y1="30" x2="-12" y2="10" />
          <line x1="-10" y1="30" x2="-4" y2="14" />
          <line x1="10" y1="30" x2="4" y2="14" />
          <line x1="30" y1="30" x2="12" y2="10" />
          <text x="0" y="0" textAnchor="middle" className="fill-[#7ceeff] font-mono text-[9px] stroke-none">
            RGB
          </text>
        </g>
      );
    case 'buzzer':
      return (
        <g stroke="currentColor" strokeWidth="2" fill="none">
          <line x1="-40" y1="0" x2="-18" y2="0" />
          <circle cx="0" cy="0" r="18" fill="#040b14" />
          <circle cx="0" cy="0" r="7" />
          <line x1="18" y1="0" x2="40" y2="0" />
        </g>
      );
    case 'dc_motor':
    case 'vibration_motor':
    case 'hobby_gearmotor':
    case 'voltmeter':
    case 'oscilloscope':
      return (
        <g stroke="currentColor" strokeWidth="2" fill="none">
          <line x1="-40" y1="0" x2="-18" y2="0" />
          <circle cx="0" cy="0" r="18" fill="#040b14" />
          <line x1="18" y1="0" x2="40" y2="0" />
          <text x="0" y="4" textAnchor="middle" className="fill-[#7ceeff] font-mono text-[10px] font-bold stroke-none">
            {kind === 'dc_motor'
              ? 'M'
              : kind === 'vibration_motor'
                ? 'VIB'
                : kind === 'hobby_gearmotor'
                  ? 'GM'
                  : kind === 'oscilloscope'
                    ? 'OSC'
                    : 'DMM'}
          </text>
        </g>
      );
    case 'servo':
    case 'temp_sensor':
    case 'lm7805':
    case 'ld1117v33':
    case 'ultrasonic_3':
    case 'ir_sensor':
    case 'pir_sensor':
    case 'soil_moisture':
    case 'neopixel': {
      const tagMap: Partial<Record<ComponentKind, string>> = {
        servo: 'SERVO',
        temp_sensor: 'TMP36',
        lm7805: '7805',
        ld1117v33: '1117',
        ultrasonic_3: 'PING',
        ir_sensor: 'IR RX',
        pir_sensor: 'PIR',
        soil_moisture: 'SOIL',
        neopixel: 'RING',
      };
      return (
        <g stroke="currentColor" strokeWidth="2" fill="none" strokeLinejoin="round">
          <rect x="-24" y="-16" width="48" height="32" rx="4" fill="#040b14" />
          <line x1="-40" y1="0" x2="-24" y2="0" />
          <line x1="0" y1="16" x2="0" y2="30" />
          <line x1="24" y1="0" x2="40" y2="0" />
          <text x="0" y="4" textAnchor="middle" className="fill-[#7ceeff] font-mono text-[9px] stroke-none">
            {tagMap[kind] || 'MOD'}
          </text>
        </g>
      );
    }
    case 'relay':
    case 'relay_dpdt':
    case 'ultrasonic':
    case 'lcd_16x2_i2c':
    case 'seven_seg_clock':
    case 'usb_a': {
      const modMap: Partial<Record<ComponentKind, string>> = {
        relay: 'RELAY',
        relay_dpdt: 'DPDT',
        ultrasonic: 'HC-SR04',
        lcd_16x2_i2c: 'I2C LCD',
        seven_seg_clock: 'CLK 7S',
        usb_a: 'USB-A',
      };
      return (
        <g stroke="currentColor" strokeWidth="2" fill="none" strokeLinejoin="round">
          <rect x="-34" y="-20" width="68" height="36" rx="5" fill="#040b14" />
          <line x1="-30" y1="16" x2="-30" y2="30" />
          <line x1="-10" y1="16" x2="-10" y2="30" />
          <line x1="10" y1="16" x2="10" y2="30" />
          <line x1="30" y1="16" x2="30" y2="30" />
          <text x="0" y="2" textAnchor="middle" className="fill-[#7ceeff] font-mono text-[9px] stroke-none">
            {modMap[kind] || 'MOD'}
          </text>
        </g>
      );
    }
    case 'pushbutton':
    case 'tilt_sensor':
      return (
        <g stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round">
          <line x1="-40" y1="0" x2="-14" y2="0" />
          <circle cx="-14" cy="0" r="2.5" fill="#040b14" />
          <line x1="-14" y1="-10" x2="14" y2="-10" />
          <line x1="0" y1="-10" x2="0" y2="-18" />
          <circle cx="14" cy="0" r="2.5" fill="#040b14" />
          <line x1="14" y1="0" x2="40" y2="0" />
        </g>
      );
    case 'slide_switch':
      return (
        <g stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round">
          <line x1="-40" y1="0" x2="-16" y2="0" />
          <line x1="40" y1="0" x2="16" y2="0" />
          <line x1="0" y1="30" x2="0" y2="10" />
          <line x1="0" y1="10" x2="-15" y2="0" />
          <circle cx="-16" cy="0" r="2.5" fill="#040b14" />
          <circle cx="16" cy="0" r="2.5" fill="#040b14" />
          <circle cx="0" cy="10" r="2.5" fill="#040b14" />
        </g>
      );
    case 'photoresistor':
    case 'ambient_light':
    case 'force_sensor':
      return (
        <g stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="0" cy="0" r="18" fill="#040b14" />
          <path d="M -40 0 L -14 0 L -10 -7 L -4 7 L 2 -7 L 8 7 L 14 0 L 40 0" />
          {kind !== 'force_sensor' && (
            <>
              <line x1="-16" y1="-24" x2="-8" y2="-16" strokeWidth="1.5" />
              <line x1="-8" y1="-26" x2="0" y2="-18" strokeWidth="1.5" />
            </>
          )}
        </g>
      );
    case 'mosfet':
    case 'pmos':
      return (
        <g stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none">
          <circle cx="4" cy="0" r="22" fill="#040b14" />
          <line x1="-40" y1="0" x2="-10" y2="0" />
          <line x1="-10" y1="-12" x2="-10" y2="12" />
          <line x1="-4" y1="-12" x2="-4" y2="-5" />
          <line x1="-4" y1="-3" x2="-4" y2="3" />
          <line x1="-4" y1="5" x2="-4" y2="12" />
          <line x1="-4" y1="-9" x2="20" y2="-9" />
          <line x1="20" y1="-9" x2="20" y2="-40" />
          <line x1="-4" y1="9" x2="20" y2="9" />
          <line x1="20" y1="9" x2="20" y2="40" />
          <text x="11" y="4" textAnchor="middle" className="fill-[#7ceeff] font-mono text-[8px] stroke-none">
            {kind === 'pmos' ? 'P-MOS' : 'N-MOS'}
          </text>
        </g>
      );
    case 'ic_4n35':
      return (
        <g stroke="currentColor" strokeWidth="2" fill="none" strokeLinejoin="round">
          <rect x="-26" y="-28" width="52" height="56" rx="5" fill="#040b14" />
          {[-20, 0, 20].map((py) => (
            <g key={py}>
              <line x1="-40" y1={py} x2="-26" y2={py} />
              <line x1="26" y1={py} x2="40" y2={py} />
            </g>
          ))}
          <text x="0" y="3" textAnchor="middle" className="fill-[#7ceeff] font-mono text-[9px] font-bold stroke-none">
            4N35
          </text>
        </g>
      );
    case 'gas_sensor':
      return (
        <g stroke="currentColor" strokeWidth="2" fill="none" strokeLinejoin="round">
          <rect x="-26" y="-26" width="52" height="52" rx="6" fill="#040b14" />
          <line x1="-40" y1="-20" x2="-26" y2="-20" />
          <line x1="-40" y1="0" x2="-26" y2="0" />
          <line x1="-40" y1="20" x2="-26" y2="20" />
          <line x1="26" y1="20" x2="40" y2="20" />
          <text x="0" y="3" textAnchor="middle" className="fill-[#7ceeff] font-mono text-[9px] font-bold stroke-none">
            MQ-2
          </text>
        </g>
      );
    default: {
      const pins = getCatalogPins(kind);
      const item = getCatalogItem(kind);
      const label = item?.dip?.code || item?.prefix || kind.toUpperCase().slice(0, 6);
      if (pins.length === 8) {
        return (
          <g stroke="currentColor" strokeWidth="2" fill="none" strokeLinejoin="round">
            <rect x="-26" y="-38" width="52" height="76" rx="5" fill="#040b14" />
            {[-30, -10, 10, 30].map((py) => (
              <g key={py}>
                <line x1="-40" y1={py} x2="-26" y2={py} />
                <line x1="26" y1={py} x2="40" y2={py} />
              </g>
            ))}
            <text x="0" y="3" textAnchor="middle" className="fill-[#7ceeff] font-mono text-[8.5px] font-bold stroke-none">
              {label.slice(0, 8)}
            </text>
          </g>
        );
      }
      return (
        <g stroke="currentColor" strokeWidth="2" fill="none" strokeLinejoin="round">
          <line x1="-40" y1="0" x2="-20" y2="0" />
          <rect x="-20" y="-14" width="40" height="28" rx="4" fill="#040b14" />
          <line x1="20" y1="0" x2="40" y2="0" />
          <text x="0" y="4" textAnchor="middle" className="fill-[#7ceeff] font-mono text-[8.5px] font-bold stroke-none">
            {label.slice(0, 6)}
          </text>
        </g>
      );
    }
  }
}

export function CircuitStudioStage({ onSaveToVault, onAskJarvis }: CircuitStudioStageProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const skipNextControllerSyncRef = useRef(false);

  const [components, setComponents] = useState<SchematicComponent[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed.components)) return parsed.components;
      }
    } catch {}
    return CONTROLLER_PRESETS[0].components as SchematicComponent[];
  });

  const [wires, setWires] = useState<SchematicWire[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed.wires)) return parsed.wires;
      }
    } catch {}
    return CONTROLLER_PRESETS[0].wires as SchematicWire[];
  });

  const [schematicTitle, setSchematicTitle] = useState('RC Low-Pass Filter');
  const [viewMode, setViewMode] = useState<'schematic' | '3d' | 'split'>('split');
  const [isPowered, setIsPowered] = useState(true);
  const [activeTool, setActiveTool] = useState<'select' | 'wire' | ComponentKind>('select');
  const [compSearch, setCompSearch] = useState('');
  const [compCategory, setCompCategory] = useState<ComponentCategory>('all');
  const [selectedCompId, setSelectedCompId] = useState<string | null>(null);
  const [selectedWireId, setSelectedWireId] = useState<string | null>(null);
  const [activeWireColor, setActiveWireColor] = useState<string>('auto');
  const [jarvisPrompt, setJarvisPrompt] = useState('');
  const [pendingWireStart, setPendingWireStart] = useState<{ compId: string; pin: number } | null>(null);
  const [hoverPos, setHoverPos] = useState<{ x: number; y: number } | null>(null);
  const [hoveredPin, setHoveredPin] = useState<{
    compId: string;
    pin: number;
    name: string;
    voltage: number;
    x: number;
    y: number;
  } | null>(null);
  const draggingRef = useRef<{ compId: string; offsetX: number; offsetY: number } | null>(null);
  const justDraggedRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const workerClientRef = useRef<CircuitSimWorkerClient | null>(null);
  const [simType, setSimType] = useState<CircuitSimulationInput['circuitType']>('rc_filter');
  const [switchStates, setSwitchStates] = useState<Record<string, boolean>>({});
  const [potValues, setPotValues] = useState<Record<string, number>>({});
  const [multimeterModes, setMultimeterModes] = useState<Record<string, MultimeterMode>>({});
  const [arduinoSource, setArduinoSource] = useState<string>(BUILTIN_ARDUINO_SKETCHES.blink_d13);
  const [showFirmwareModal, setShowFirmwareModal] = useState(false);
  const [oscSettings, setOscSettings] = useState<OscSettings>({
    timebaseMsPerDiv: 2,
    triggerVolts: 2.0,
    triggerEdge: 'rising',
    integrationMethod: 'trapezoidal',
    breadboardStripsEnabled: false,
  });
  const [workerStatus, setWorkerStatus] = useState<WorkerBackendStatus>({
    workerActive: false,
    sharedMemoryActive: false,
    ringSeq: 0,
  });
  const [stimuli, setStimuli] = useState<EnvironmentStimuli>({
    lightLux: 500,
    temperatureC: 25,
    distanceCm: 100,
    simTimeSec: 0,
  });
  const [probeCompId, setProbeCompId] = useState<string | null>(null);
  const [undoStack, setUndoStack] = useState<Array<{ components: SchematicComponent[]; wires: SchematicWire[] }>>([]);
  const [redoStack, setRedoStack] = useState<Array<{ components: SchematicComponent[]; wires: SchematicWire[] }>>([]);
  const [simResult, setSimResult] = useState<CircuitSimulationResult>(() =>
    simulateCircuit({ title: 'RC Low-Pass Filter', circuitType: 'rc_filter' })
  );
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const pushSnapshot = useCallback((snapComps: SchematicComponent[], snapWires: SchematicWire[]) => {
    setUndoStack((prev) => [
      ...prev.slice(-24),
      {
        components: snapComps.map((c) => ({ ...c })),
        wires: snapWires.map((w) => ({ ...w })),
      },
    ]);
    setRedoStack([]);
  }, []);

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setRedoStack((r) => [
        ...r.slice(-24),
        {
          components: components.map((c) => ({ ...c })),
          wires: wires.map((w) => ({ ...w })),
        },
      ]);
      setComponents(last.components);
      setWires(last.wires);
      setSelectedCompId(null);
      setPendingWireStart(null);
      return prev.slice(0, -1);
    });
  }, [components, wires]);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const next = prev[prev.length - 1];
      setUndoStack((u) => [
        ...u.slice(-24),
        {
          components: components.map((c) => ({ ...c })),
          wires: wires.map((w) => ({ ...w })),
        },
      ]);
      setComponents(next.components);
      setWires(next.wires);
      setSelectedCompId(null);
      setPendingWireStart(null);
      return prev.slice(0, -1);
    });
  }, [components, wires]);

  const hasDynamicElements = useMemo(
    () =>
      components.some(
        (c) =>
          c.kind === 'arduino_uno' ||
          c.kind === 'microbit' ||
          c.kind === 'attiny' ||
          c.kind === 'timer_555' ||
          c.kind === 'ic_556' ||
          c.kind === 'ir_sensor' ||
          c.kind === 'function_gen' ||
          c.kind === 'capacitor' ||
          c.kind === 'polarized_cap' ||
          c.kind === 'inductor' ||
          (c.value || '').toUpperCase().includes('AC')
      ),
    [components]
  );

  // Real-time simulation clock for blinking Arduino Uno, NE555 astable pulses, and AC phase
  useEffect(() => {
    if (!isPowered || !hasDynamicElements) return;
    const id = window.setInterval(() => {
      setStimuli((prev) => ({ ...prev, simTimeSec: prev.simTimeSec + 0.12 }));
    }, 120);
    return () => window.clearInterval(id);
  }, [isPowered, hasDynamicElements]);

  // Keyboard shortcuts: Esc cancels tool/wire, R rotates, Delete/Backspace deletes, Cmd/Ctrl+Z undoes
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
      if (e.key === 'Escape') {
        setPendingWireStart(null);
        setActiveTool('select');
        return;
      }
      if (isInput) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if ((e.key === 'r' || e.key === 'R') && selectedCompId) {
        e.preventDefault();
        pushSnapshot(components, wires);
        setComponents((prev) =>
          prev.map((c) =>
            c.id === selectedCompId
              ? { ...c, rotation: ((c.rotation + 90) % 360) as 0 | 90 | 180 | 270 }
              : c
          )
        );
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && (selectedCompId || selectedWireId)) {
        e.preventDefault();
        pushSnapshot(components, wires);
        if (selectedCompId) {
          setComponents((prev) => prev.filter((c) => c.id !== selectedCompId));
          setWires((prev) =>
            prev.filter((w) => w.fromCompId !== selectedCompId && w.toCompId !== selectedCompId)
          );
          setSelectedCompId(null);
        } else if (selectedWireId) {
          setWires((prev) => prev.filter((w) => w.id !== selectedWireId));
          setSelectedWireId(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [components, wires, selectedCompId, selectedWireId, handleUndo, handleRedo, pushSnapshot]);

  const [realisticSim, setRealisticSim] = useState<RealisticSimulationOutput>(() =>
    solveRealisticCircuit(
      components,
      wires,
      switchStates,
      potValues,
      isPowered,
      stimuli,
      probeCompId,
      multimeterModes,
      arduinoSource,
      oscSettings
    )
  );

  // Initialize Background Web Worker + SharedArrayBuffer Ring Buffer once
  useEffect(() => {
    const client = new CircuitSimWorkerClient();
    workerClientRef.current = client;
    if (client.isAvailable()) {
      client.onResult((res, status) => {
        setRealisticSim(res);
        setWorkerStatus(status);
      });
    }
    return () => {
      client.dispose();
      workerClientRef.current = null;
    };
  }, []);

  // Offload MNA + Transient + 16MHz AVR execution to Web Worker (fallback synchronous if unsupported)
  useEffect(() => {
    const client = workerClientRef.current;
    if (client && client.isAvailable()) {
      client.requestSolve({
        components: components as StudioSchematicComponent[],
        wires: wires as StudioSchematicWire[],
        switchStates,
        potValues,
        isPowered,
        stimuli,
        probeCompId,
        multimeterModes,
        arduinoSource,
        oscSettings,
      });
    } else {
      setRealisticSim(
        solveRealisticCircuit(
          components,
          wires,
          switchStates,
          potValues,
          isPowered,
          stimuli,
          probeCompId,
          multimeterModes,
          arduinoSource,
          oscSettings
        )
      );
    }
  }, [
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
  ]);

  const healthReport = useMemo(
    () => analyzeCircuitHealth(components, wires, realisticSim),
    [components, wires, realisticSim]
  );

  // Sync with circuitStudioController so J.A.R.V.I.S. AI tool calls update the live canvas
  useEffect(() => {
    const unsub = circuitStudio.subscribe((st) => {
      skipNextControllerSyncRef.current = true;
      setComponents(st.components as SchematicComponent[]);
      setWires(st.wires as SchematicWire[]);
      setSchematicTitle(st.title);
      setSimType(st.simType);
      setSimResult(st.simResult);
    });
    return unsub;
  }, []);

  // Persist user edits back to localStorage AND live controller so J.A.R.V.I.S. sees user builds in real time
  useEffect(() => {
    if (skipNextControllerSyncRef.current) {
      skipNextControllerSyncRef.current = false;
      return;
    }
    circuitStudio.syncFromStage({
      title: schematicTitle,
      components: components as StudioSchematicComponent[],
      wires: wires as StudioSchematicWire[],
      simType,
    });
  }, [schematicTitle, components, wires, simType]);

  const selectedComp = useMemo(
    () => components.find((c) => c.id === selectedCompId) || null,
    [components, selectedCompId]
  );

  const selectedWire = useMemo(
    () => wires.find((w) => w.id === selectedWireId) || null,
    [wires, selectedWireId]
  );

  const runLiveSimulation = (typeOverride?: CircuitSimulationInput['circuitType']) => {
    const t = typeOverride || simType || 'rc_filter';
    const r1Comp = components.find((c) => c.kind === 'resistor');
    const c1Comp = components.find((c) => c.kind === 'capacitor');
    const v1Comp = components.find((c) => c.kind === 'voltage');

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
      title: schematicTitle,
      circuitType: t,
      r1: parseNumeric(r1Comp?.value, 1000),
      c1: parseNumeric(c1Comp?.value, 1e-6),
      v_in: parseNumeric(v1Comp?.value, 5),
    });
    setSimResult(res);
  };

  const loadTemplate = (tplId: string) => {
    const tpl = CONTROLLER_PRESETS.find((p) => p.id === tplId);
    if (!tpl) return;
    pushSnapshot(components, wires);
    setComponents(tpl.components.map((c) => ({ ...c })) as SchematicComponent[]);
    setWires(tpl.wires.map((w) => ({ ...w })) as SchematicWire[]);
    setSchematicTitle(tpl.name);
    setSimType(tpl.simType);
    setSelectedCompId(null);
    setProbeCompId(null);
    setPendingWireStart(null);
    setSimResult(simulateCircuit({ title: tpl.name, circuitType: tpl.simType }));
  };

  const placeComponentAt = useCallback(
    (rawX: number, rawY: number, toolKind?: ComponentKind) => {
      const targetKind =
        toolKind ?? (activeTool !== 'select' && activeTool !== 'wire' ? activeTool : null);
      if (!targetKind) return;
      const catalogEntry = getCatalogItem(targetKind);
      if (!catalogEntry) return;
      const snappedX = Math.round(rawX / GRID) * GRID;
      const snappedY = Math.round(rawY / GRID) * GRID;
      const existingCount = components.filter((c) => c.kind === targetKind).length + 1;
      const newComp: SchematicComponent = {
        id: `comp_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        kind: targetKind,
        label: catalogEntry.kind === 'ground' ? 'GND' : `${catalogEntry.prefix}${existingCount}`,
        value: catalogEntry.defaultValue,
        x: snappedX,
        y: snappedY,
        rotation: 0,
      };
      pushSnapshot(components, wires);
      setComponents((prev) => [...prev, newComp]);
      setSelectedCompId(newComp.id);
      setSelectedWireId(null);
      setActiveTool('select');
    },
    [activeTool, components, wires, pushSnapshot]
  );

  const completePinWire = useCallback(
    (compId: string, pinIdx: number) => {
      if (!pendingWireStart) {
        setActiveTool('wire');
        setPendingWireStart({ compId, pin: pinIdx });
        return;
      }
      if (pendingWireStart.compId === compId && pendingWireStart.pin === pinIdx) {
        setPendingWireStart(null);
        return;
      }
      const newWire: SchematicWire = {
        id: `wire_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        fromCompId: pendingWireStart.compId,
        fromPin: pendingWireStart.pin,
        toCompId: compId,
        toPin: pinIdx,
        ...(activeWireColor !== 'auto' ? { color: activeWireColor } : {}),
      };
      pushSnapshot(components, wires);
      setWires((prev) => [...prev, newWire]);
      setSelectedWireId(newWire.id);
      setSelectedCompId(null);
      setPendingWireStart(null);
    },
    [pendingWireStart, activeWireColor, components, wires, pushSnapshot]
  );

  const handleCanvasClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (activeTool === 'select' || activeTool === 'wire') {
      if (e.target === svgRef.current) {
        setSelectedCompId(null);
        setSelectedWireId(null);
        setPendingWireStart(null);
      }
      return;
    }

    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    placeComponentAt(e.clientX - rect.left, e.clientY - rect.top);
  };

  const handlePinClick = (compId: string, pinIdx: number, e: React.MouseEvent) => {
    e.stopPropagation();
    completePinWire(compId, pinIdx);
  };

  const handleAutoFix = () => {
    pushSnapshot(components, wires);
    circuitStudio.syncFromStage({
      title: schematicTitle,
      components: components as StudioSchematicComponent[],
      wires: wires as StudioSchematicWire[],
      simType,
    });
    const res = circuitStudio.autoFixCircuit(switchStates, potValues, stimuli);
    setStatusBanner(res.summary);
    setTimeout(() => setStatusBanner(null), 3500);
  };

  const handleAskJarvisSubmit = () => {
    const clean = jarvisPrompt.trim();
    if (!clean || !onAskJarvis) return;
    circuitStudio.syncFromStage({
      title: schematicTitle,
      components: components as StudioSchematicComponent[],
      wires: wires as StudioSchematicWire[],
      simType,
    });
    setJarvisPrompt('');
    setStatusBanner('J.A.R.V.I.S. is inspecting your circuit & executing...');
    setTimeout(() => setStatusBanner(null), 3500);
    onAskJarvis(clean);
  };

  const generateSpiceNetlist = (): string =>
    buildRealSpiceNetlist(
      schematicTitle,
      components as StudioSchematicComponent[],
      realisticSim.pinNetMap
    );

  const handleExportSvg = () => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const svgStr = serializer.serializeToString(svgRef.current);
    const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${schematicTitle.toLowerCase().replace(/\s+/g, '_')}_schematic.svg`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusBanner('Exported schematic SVG.');
    setTimeout(() => setStatusBanner(null), 2500);
  };

  const handleExportSpice = () => {
    const netlist = generateSpiceNetlist();
    const blob = new Blob([netlist], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${schematicTitle.toLowerCase().replace(/\s+/g, '_')}.cir`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusBanner('Exported SPICE netlist (.cir).');
    setTimeout(() => setStatusBanner(null), 2500);
  };

  const handleExportKiCad = () => {
    const kicadNet = generateKiCadNetlist(
      schematicTitle,
      components as StudioSchematicComponent[],
      wires as StudioSchematicWire[],
      realisticSim.pinNetMap
    );
    const blob = new Blob([kicadNet], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${schematicTitle.toLowerCase().replace(/\s+/g, '_')}_kicad.net`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusBanner('Exported KiCad Eeschema netlist (.net).');
    setTimeout(() => setStatusBanner(null), 2500);
  };

  const handleImportSpiceFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const content = await file.text();
    const parsed = parseSpiceNetlist(content);
    if (parsed.components.length === 0) {
      setStatusBanner('Could not parse SPICE cards in selected file.');
      setTimeout(() => setStatusBanner(null), 3000);
      return;
    }
    pushSnapshot(components, wires);
    setSchematicTitle(parsed.title);
    setComponents(parsed.components as SchematicComponent[]);
    setWires(parsed.wires as SchematicWire[]);
    setSelectedCompId(null);
    setSelectedWireId(null);
    setStatusBanner(
      `Imported SPICE netlist "${parsed.title}" (${parsed.components.length} components, ${parsed.wires.length} wires).`
    );
    setTimeout(() => setStatusBanner(null), 3500);
    e.target.value = '';
  };

  const handleResetBurnouts = () => {
    workerClientRef.current?.resetFaults();
    resetPersistentFaults();
    setStimuli((s) => ({ ...s, simTimeSec: s.simTimeSec + 0.001 }));
    setStatusBanner('Replaced blown fuses and reset thermally burned-out parts.');
    setTimeout(() => setStatusBanner(null), 2500);
  };

  const handleSaveToVaultClick = async () => {
    if (!onSaveToVault) return;
    const content = [
      `# Schematic: ${schematicTitle}`,
      `Components: ${components.length} | Nets/Wires: ${wires.length}`,
      '',
      `## Simulation Summary`,
      simResult.summary,
      '',
      `## SPICE Netlist`,
      '```spice',
      generateSpiceNetlist(),
      '```',
    ].join('\n');
    await onSaveToVault('projects', `${schematicTitle} Schematic`, content);
    setStatusBanner('Saved schematic & SPICE netlist to Neural Vault (projects/).');
    setTimeout(() => setStatusBanner(null), 3000);
  };

  // Oscilloscope SVG path helper from live transient MNA solver
  const waveformPaths = useMemo(() => {
    const w = 280;
    const h = 110;
    const { vIn, vOut } = realisticSim.oscilloscope;
    if (!vIn.length) return { inPath: '', outPath: '', maxAmp: 5 };
    const maxAmp = Math.max(1, ...vIn.map(Math.abs), ...vOut.map(Math.abs));
    const toPath = (arr: number[]) =>
      arr
        .map((val, i) => {
          const x = (i / Math.max(1, arr.length - 1)) * w;
          const y = h / 2 - (val / maxAmp) * (h * 0.4);
          return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
        })
        .join(' ');
    return { inPath: toPath(vIn), outPath: toPath(vOut), maxAmp };
  }, [realisticSim]);

  return (
    <div className="flex h-full w-full overflow-hidden bg-[#03060B] text-[#ECF2FA]">
      {/* Left Component & Tool Rail */}
      <aside className="flex w-60 shrink-0 flex-col border-r border-white/[0.07] bg-[#040810] p-3.5 gap-4 overflow-y-auto">
        <div className="flex items-center gap-2">
          <Cpu className="h-4 w-4 text-[#38d9f5]" />
          <h2 className="font-display text-sm font-semibold tracking-wide text-[#f0f6fc]">
            Circuit Studio
          </h2>
        </div>

        {/* Mode Tools */}
        <div className="space-y-1.5">
          <div className="font-mono text-[10px] uppercase tracking-wider text-[#5d7c8f]">
            Tools
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                setActiveTool('select');
                setPendingWireStart(null);
              }}
              className={`flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition-all cursor-pointer ${
                activeTool === 'select'
                  ? 'border-[#38d9f5]/50 bg-[#38d9f5]/15 text-[#7ceeff]'
                  : 'border-white/[0.07] bg-[#060d18] text-[#8fa7bd] hover:text-white'
              }`}
            >
              <MousePointer className="h-3.5 w-3.5" />
              <span>Select</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTool('wire')}
              className={`flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition-all cursor-pointer ${
                activeTool === 'wire'
                  ? 'border-[#38d9f5]/50 bg-[#38d9f5]/15 text-[#7ceeff]'
                  : 'border-white/[0.07] bg-[#060d18] text-[#8fa7bd] hover:text-white'
              }`}
            >
              <Zap className="h-3.5 w-3.5" />
              <span>Wire</span>
            </button>
          </div>
        </div>

        {/* Placeable Components (Complete Tinkercad 94+ Library) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] uppercase tracking-wider text-[#5d7c8f]">
              Components ({COMPONENT_CATALOG.length})
            </span>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3 w-3 -translate-y-1/2 text-[#5d7c8f]" />
            <input
              type="text"
              value={compSearch}
              onChange={(e) => setCompSearch(e.target.value)}
              placeholder="Search 94 Tinkercad parts..."
              className="w-full rounded-lg border border-white/[0.07] bg-[#060d18] py-1.5 pr-2.5 pl-7 text-[11px] text-white placeholder:text-[#556d82] focus:border-[#38d9f5]/50 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap gap-1">
            {CATEGORY_LABELS.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCompCategory(cat.id)}
                className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
                  compCategory === cat.id
                    ? 'bg-[#38d9f5]/20 text-[#7ceeff] border border-[#38d9f5]/35'
                    : 'text-[#6e879d] hover:text-white border border-transparent'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-1 max-h-72 overflow-y-auto pr-0.5">
            {COMPONENT_CATALOG.filter((item) => {
              if (compCategory !== 'all' && item.category !== compCategory) return false;
              const q = compSearch.trim().toLowerCase();
              if (!q) return true;
              return (
                item.name.toLowerCase().includes(q) ||
                item.prefix.toLowerCase().includes(q) ||
                item.defaultValue.toLowerCase().includes(q) ||
                item.pkg.toLowerCase().includes(q) ||
                item.modelId.toLowerCase().includes(q)
              );
            }).map((item) => {
              const active = activeTool === item.kind;
              return (
                <button
                  key={item.kind}
                  type="button"
                  title={`${item.pkg} — ${item.desc}`}
                  onClick={() => setActiveTool(item.kind)}
                  className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition-all cursor-pointer ${
                    active
                      ? 'border-[#38d9f5]/50 bg-[#38d9f5]/15 text-white'
                      : 'border-white/[0.05] bg-[#060d18]/70 text-[#9bb3c7] hover:border-white/[0.14] hover:text-white'
                  }`}
                >
                  <span className="font-medium truncate">{item.name}</span>
                  <span className="font-mono text-[9.5px] text-[#38d9f5] shrink-0">{item.prefix}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Circuit Templates */}
        <div className="space-y-1.5">
          <div className="font-mono text-[10px] uppercase tracking-wider text-[#5d7c8f]">
            Templates
          </div>
          <div className="space-y-1">
            {CONTROLLER_PRESETS.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => loadTemplate(tpl.id)}
                className="w-full rounded-lg border border-white/[0.05] bg-[#060d18]/60 px-2.5 py-1.5 text-left text-[11.5px] text-[#9bb3c7] hover:border-[#38d9f5]/35 hover:bg-[#38d9f5]/10 hover:text-white transition-all cursor-pointer"
              >
                {tpl.name}
              </button>
            ))}
          </div>
        </div>
      </aside>

      {/* Center Schematic Canvas */}
      <main className="flex flex-1 flex-col overflow-hidden bg-[#03060B]">
        {/* Top Action Bar */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] bg-[#050912]/90 px-5 py-3">
          <div className="flex items-center gap-3 min-w-0">
            <input
              type="text"
              value={schematicTitle}
              onChange={(e) => setSchematicTitle(e.target.value)}
              className="rounded-lg border border-white/[0.08] bg-[#060d18] px-3 py-1 text-xs font-semibold text-white focus:border-[#38d9f5]/50 focus:outline-none"
              aria-label="Schematic title"
            />
            <span className="font-mono text-[11px] text-[#607b92]">
              {components.length} parts · {wires.length} wires
            </span>

            {/* Live Electrical Rule Check (ERC) Badge & Auto-Fix */}
            <div className="inline-flex items-center gap-1.5">
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] ${
                  healthReport.status === 'healthy'
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                    : healthReport.status === 'warning'
                      ? 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                      : 'border-rose-500/45 bg-rose-500/15 text-rose-200'
                }`}
                title={healthReport.issues.join(' | ') || 'All electrical checks passed'}
              >
                {healthReport.status === 'healthy' ? (
                  <CheckCircle2 className="h-3 w-3" />
                ) : (
                  <AlertTriangle className="h-3 w-3" />
                )}
                <span>
                  {healthReport.issues.length === 0
                    ? 'ERC Healthy'
                    : `${healthReport.issues.length} Issue${healthReport.issues.length > 1 ? 's' : ''}`}
                </span>
              </span>
              {healthReport.issues.length > 0 && (
                <button
                  type="button"
                  onClick={handleAutoFix}
                  title="Auto-fix missing ground or LED limiting resistor"
                  className="inline-flex items-center gap-1 rounded-full border border-[#38d9f5]/40 bg-[#38d9f5]/15 px-2 py-0.5 font-mono text-[10px] text-[#7ceeff] hover:bg-[#38d9f5]/25 cursor-pointer"
                >
                  <Wrench className="h-3 w-3" />
                  <span>Auto-Fix</span>
                </button>
              )}
              {Object.values(realisticSim.componentTelemetry).some((t) => t.burnedOut || t.fuseBlown) && (
                <button
                  type="button"
                  onClick={handleResetBurnouts}
                  title="Replace burned components and blown multimeter fuses"
                  className="inline-flex items-center gap-1 rounded-full border border-rose-500/45 bg-rose-500/15 px-2 py-0.5 font-mono text-[10px] text-rose-200 hover:bg-rose-500/25 cursor-pointer"
                >
                  <Flame className="h-3 w-3" />
                  <span>Replace Blown</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Breadboard Strips Toggle */}
            <button
              type="button"
              onClick={() =>
                setOscSettings((s) => ({
                  ...s,
                  breadboardStripsEnabled: !s.breadboardStripsEnabled,
                }))
              }
              title="Map aligned breadboard columns & rails into electrical nets"
              className={`rounded-lg border px-2 py-1 font-mono text-[10.5px] transition-colors cursor-pointer ${
                oscSettings.breadboardStripsEnabled
                  ? 'border-[#38d9f5]/50 bg-[#38d9f5]/15 text-[#7ceeff]'
                  : 'border-white/[0.08] bg-[#060d18] text-[#7aa2b8] hover:text-white'
              }`}
            >
              {oscSettings.breadboardStripsEnabled ? 'BB Strips: ON' : 'BB Strips: OFF'}
            </button>

            <button
              type="button"
              onClick={() => setShowFirmwareModal((v) => !v)}
              title="Open 16MHz ATmega328P Firmware Editor & Serial Monitor"
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs transition-colors cursor-pointer ${
                showFirmwareModal
                  ? 'border-[#38d9f5]/50 bg-[#38d9f5]/20 text-[#7ceeff]'
                  : 'border-white/[0.08] bg-white/[0.03] text-slate-200 hover:border-[#38d9f5]/35'
              }`}
            >
              <Terminal className="h-3.5 w-3.5 text-[#38d9f5]" />
              <span>MCU Code</span>
            </button>
            {/* 2D Schematic / 3D Circuit / Split View Switcher */}
            <div className="inline-flex items-center rounded-lg border border-white/[0.08] bg-[#060d18] p-0.5 text-[11px]">
              {(
                [
                  { id: 'schematic', label: 'Schematic' },
                  { id: 'split', label: 'Split' },
                  { id: '3d', label: '3D Circuit' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setViewMode(m.id)}
                  className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                    viewMode === m.id
                      ? 'bg-[#38d9f5]/20 text-[#7ceeff]'
                      : 'text-[#6e879d] hover:text-slate-200'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="inline-flex items-center rounded-lg border border-white/[0.08] bg-[#060d18] p-0.5">
              <button
                type="button"
                onClick={handleUndo}
                disabled={undoStack.length === 0}
                title="Undo (Cmd/Ctrl+Z)"
                className="rounded-md p-1.5 text-[#8ea5b9] hover:text-white disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                title="Redo (Cmd/Ctrl+Shift+Z)"
                className="rounded-md p-1.5 text-[#8ea5b9] hover:text-white disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setIsPowered((p) => !p);
                runLiveSimulation();
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                isPowered
                  ? 'bg-[#38d9f5] text-[#03121a] hover:bg-[#5ce3fa] shadow-[0_0_14px_rgba(56,217,245,0.3)]'
                  : 'border border-white/[0.1] bg-[#060d18] text-slate-300 hover:text-white'
              }`}
            >
              <Play className="h-3.5 w-3.5" />
              <span>{isPowered ? 'Sim Active' : 'Power On'}</span>
            </button>
            <button
              type="button"
              onClick={handleExportSvg}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-xs text-slate-200 hover:border-[#38d9f5]/35 hover:text-white cursor-pointer"
              title="Download Schematic SVG"
            >
              <Download className="h-3.5 w-3.5 text-[#38d9f5]" />
              <span>SVG</span>
            </button>
            <button
              type="button"
              onClick={handleExportSpice}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-xs text-slate-200 hover:border-[#38d9f5]/35 hover:text-white cursor-pointer"
              title="Export SPICE Netlist (.cir)"
            >
              <FileCode className="h-3.5 w-3.5 text-[#38d9f5]" />
              <span>SPICE</span>
            </button>
            <button
              type="button"
              onClick={handleExportKiCad}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-xs text-slate-200 hover:border-[#38d9f5]/35 hover:text-white cursor-pointer"
              title="Export KiCad Eeschema Netlist (.net)"
            >
              <FileCode className="h-3.5 w-3.5 text-emerald-400" />
              <span>KiCad</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-xs text-slate-200 hover:border-[#38d9f5]/35 hover:text-white cursor-pointer"
              title="Import SPICE Netlist (.cir)"
            >
              <Upload className="h-3.5 w-3.5 text-[#38d9f5]" />
              <span>Import .cir</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".cir,.spice,.net,.txt"
              onChange={(e) => void handleImportSpiceFile(e)}
              className="hidden"
            />
            {onSaveToVault && (
              <button
                type="button"
                onClick={() => void handleSaveToVaultClick()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#38d9f5]/30 bg-[#38d9f5]/12 px-2.5 py-1.5 text-xs font-medium text-[#7ceeff] hover:bg-[#38d9f5]/22 cursor-pointer"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                <span>Save to Vault</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                pushSnapshot(components, wires);
                setComponents([]);
                setWires([]);
                setSelectedCompId(null);
                setPendingWireStart(null);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] px-2.5 py-1.5 text-xs text-[#8ea5b9] hover:border-rose-500/35 hover:text-rose-300 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear</span>
            </button>
          </div>
        </header>

        {statusBanner && (
          <div className="border-b border-[#38d9f5]/25 bg-[#38d9f5]/10 px-5 py-1.5 text-xs text-[#baf8ff]">
            {statusBanner}
          </div>
        )}

        {/* Interactive 2D Schematic + 3D Circuit Viewport */}
        <div className="relative flex flex-1 overflow-hidden">
          {viewMode !== '3d' && (
            <div className={`relative h-full overflow-hidden ${viewMode === 'split' ? 'w-1/2 border-r border-white/[0.08]' : 'w-full'}`}>
              <svg
                ref={svgRef}
                onClick={(e) => {
                  if (justDraggedRef.current) {
                    justDraggedRef.current = false;
                    return;
                  }
                  handleCanvasClick(e);
                }}
                onMouseMove={(e) => {
                  if (!svgRef.current) return;
                  const rect = svgRef.current.getBoundingClientRect();
                  if (pendingWireStart) {
                    setHoverPos({
                      x: Math.round((e.clientX - rect.left) / GRID) * GRID,
                      y: Math.round((e.clientY - rect.top) / GRID) * GRID,
                    });
                  } else if (hoverPos) {
                    setHoverPos(null);
                  }
                  if (!draggingRef.current) return;
                  const nx = Math.round((e.clientX - rect.left - draggingRef.current.offsetX) / GRID) * GRID;
                  const ny = Math.round((e.clientY - rect.top - draggingRef.current.offsetY) / GRID) * GRID;
                  const targetId = draggingRef.current.compId;
                  justDraggedRef.current = true;
                  setComponents((prev) =>
                    prev.map((c) => (c.id === targetId ? { ...c, x: nx, y: ny } : c))
                  );
                }}
                onMouseUp={() => {
                  draggingRef.current = null;
                }}
                onMouseLeave={() => {
                  draggingRef.current = null;
                  setHoverPos(null);
                  setHoveredPin(null);
                }}
                className="h-full w-full cursor-crosshair select-none"
                style={{
                  backgroundColor: '#03070e',
                  backgroundImage:
                    'radial-gradient(rgba(56, 217, 245, 0.16) 1px, transparent 1px)',
                  backgroundSize: `${GRID}px ${GRID}px`,
                }}
              >
            {/* Orthogonal Schematic Wires */}
            {wires.map((w) => {
              const c1 = components.find((c) => c.id === w.fromCompId);
              const c2 = components.find((c) => c.id === w.toCompId);
              if (!c1 || !c2) return null;
              const p1 = getWorldPinPos(c1, w.fromPin);
              const p2 = getWorldPinPos(c2, w.toPin);
              const midX = Math.round((p1.x + p2.x) / 2 / GRID) * GRID;
              const pathD = `M ${p1.x} ${p1.y} L ${midX} ${p1.y} L ${midX} ${p2.y} L ${p2.x} ${p2.y}`;
              const role = realisticSim.wireColors[w.id] || 'idle';
              const isWireSel = w.id === selectedWireId;
              const wireStroke =
                w.color && w.color !== 'auto'
                  ? w.color
                  : role === 'vcc'
                    ? '#ef4444'
                    : role === 'gnd'
                      ? '#64748b'
                      : role === 'signal'
                        ? '#22d3ee'
                        : 'rgba(56, 217, 245, 0.45)';
              const pinV = realisticSim.componentTelemetry[c1.id]?.nodeVoltages[w.fromPin] ?? 0;
              return (
                <g
                  key={w.id}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (activeTool === 'select') {
                      setSelectedWireId(w.id);
                      setSelectedCompId(null);
                    }
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    pushSnapshot(components, wires);
                    setWires((prev) => prev.filter((item) => item.id !== w.id));
                    if (selectedWireId === w.id) setSelectedWireId(null);
                  }}
                  className="cursor-pointer group"
                >
                  <title>{`${c1.label}.${getComponentPinName(c1.kind, w.fromPin)} -> ${c2.label}.${getComponentPinName(c2.kind, w.toPin)} (${pinV.toFixed(2)}V · Double-click to remove)`}</title>
                  <path d={pathD} fill="none" stroke="transparent" strokeWidth="12" />
                  <path
                    d={pathD}
                    fill="none"
                    stroke={isWireSel ? '#ffffff' : wireStroke}
                    strokeWidth={isWireSel ? '3' : role === 'idle' ? '1.75' : '2.25'}
                    strokeLinejoin="round"
                    className="group-hover:stroke-rose-400 transition-colors"
                  />
                  <circle cx={p1.x} cy={p1.y} r="3" fill={wireStroke} />
                  <circle cx={p2.x} cy={p2.y} r="3" fill={wireStroke} />
                </g>
              );
            })}

            {/* Live Rubber-Band Wire Preview */}
            {pendingWireStart && hoverPos && (() => {
              const startComp = components.find((c) => c.id === pendingWireStart.compId);
              if (!startComp) return null;
              const p1 = getWorldPinPos(startComp, pendingWireStart.pin);
              const midX = Math.round((p1.x + hoverPos.x) / 2 / GRID) * GRID;
              const previewD = `M ${p1.x} ${p1.y} L ${midX} ${p1.y} L ${midX} ${hoverPos.y} L ${hoverPos.x} ${hoverPos.y}`;
              return (
                <path
                  d={previewD}
                  fill="none"
                  stroke="#fde047"
                  strokeWidth="2"
                  strokeDasharray="5 4"
                  className="pointer-events-none"
                />
              );
            })()}

            {/* Schematic Components (Draggable on Grid) */}
            {components.map((comp) => {
              const isSelected = comp.id === selectedCompId;
              const pins = getCatalogPins(comp.kind);
              const telem = realisticSim.componentTelemetry[comp.id];
              return (
                <g
                  key={comp.id}
                  transform={`translate(${comp.x}, ${comp.y})`}
                  onMouseDown={(e) => {
                    if (activeTool !== 'select' || !svgRef.current) return;
                    e.stopPropagation();
                    pushSnapshot(components, wires);
                    const rect = svgRef.current.getBoundingClientRect();
                    draggingRef.current = {
                      compId: comp.id,
                      offsetX: e.clientX - rect.left - comp.x,
                      offsetY: e.clientY - rect.top - comp.y,
                    };
                    justDraggedRef.current = false;
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedCompId(comp.id);
                  }}
                  className={activeTool === 'select' ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'}
                >
                  {comp.kind === 'led' && telem?.energized && !telem.overcurrent && (
                    <circle
                      cx="0"
                      cy="0"
                      r="22"
                      fill={`rgba(56, 217, 245, ${0.12 + telem.brightness * 0.25})`}
                      className="pointer-events-none"
                    />
                  )}
                  {telem?.overcurrent && (
                    <circle
                      cx="0"
                      cy="0"
                      r="26"
                      fill="rgba(239, 68, 68, 0.14)"
                      stroke="#ef4444"
                      strokeWidth="1.5"
                      strokeDasharray="3 2"
                      className="pointer-events-none"
                    />
                  )}
                  <g
                    transform={`rotate(${comp.rotation})`}
                    className={isSelected ? 'text-[#7ceeff]' : 'text-[#38d9f5]'}
                  >
                    {isSelected && (
                      <rect
                        x="-46"
                        y="-34"
                        width="92"
                        height="68"
                        rx="8"
                        fill="rgba(56, 217, 245, 0.08)"
                        stroke="rgba(56, 217, 245, 0.45)"
                        strokeDasharray="4 3"
                      />
                    )}
                    {renderComponentSymbol(comp.kind)}
                  </g>

                  {/* Component Label & Value */}
                  <text
                    x="0"
                    y="-28"
                    textAnchor="middle"
                    className="fill-[#e6f4ff] font-mono text-[11px] font-semibold pointer-events-none"
                  >
                    {comp.label}
                  </text>
                  <text
                    x="0"
                    y="38"
                    textAnchor="middle"
                    className="fill-[#7aa2b8] font-mono text-[10px] pointer-events-none"
                  >
                    {comp.value}
                  </text>

                  {/* Interactive Terminal Pins */}
                  {pins.map((_, pIdx) => {
                    const worldPin = getWorldPinPos(comp, pIdx);
                    const relX = worldPin.x - comp.x;
                    const relY = worldPin.y - comp.y;
                    const isPending =
                      pendingWireStart?.compId === comp.id && pendingWireStart?.pin === pIdx;
                    const pinName = getComponentPinName(comp.kind, pIdx);
                    const pinV = telem?.nodeVoltages[pIdx] ?? 0;
                    return (
                      <circle
                        key={pIdx}
                        cx={relX}
                        cy={relY}
                        r={isPending ? 6 : 4.5}
                        fill={isPending ? '#fde047' : '#061320'}
                        stroke={isPending ? '#fde047' : '#38d9f5'}
                        strokeWidth="1.75"
                        onMouseEnter={() =>
                          setHoveredPin({
                            compId: comp.id,
                            pin: pIdx,
                            name: pinName,
                            voltage: pinV,
                            x: worldPin.x,
                            y: worldPin.y,
                          })
                        }
                        onMouseLeave={() => setHoveredPin(null)}
                        onClick={(e) => handlePinClick(comp.id, pIdx, e)}
                        className="hover:fill-[#38d9f5] transition-colors cursor-crosshair"
                      >
                        <title>{`${comp.label} ${pinName} (${pinV.toFixed(2)} V)`}</title>
                      </circle>
                    );
                  })}
                </g>
              );
            })}

            {/* Pin Hover HUD Tooltip */}
            {hoveredPin && (
              <g
                transform={`translate(${hoveredPin.x + 12}, ${Math.max(24, hoveredPin.y - 22)})`}
                className="pointer-events-none"
              >
                <rect
                  x="0"
                  y="0"
                  width="124"
                  height="22"
                  rx="5"
                  fill="rgba(4, 10, 20, 0.94)"
                  stroke="rgba(56, 217, 245, 0.45)"
                />
                <text x="8" y="14.5" className="fill-[#baf8ff] font-mono text-[10px]">
                  {`${hoveredPin.name}: ${hoveredPin.voltage.toFixed(2)}V`}
                </text>
              </g>
            )}
          </svg>

          {/* Subtle Mode Hint Overlay */}
          <div className="pointer-events-none absolute bottom-3 left-3 rounded-lg border border-white/[0.07] bg-[#040810]/85 px-3 py-1.5 font-mono text-[10.5px] text-[#7aa2b8] backdrop-blur-md">
            {activeTool === 'select'
              ? 'Drag components to move · R Rotate · Del Remove · Click pin to wire'
              : activeTool === 'wire'
                ? pendingWireStart
                  ? 'Click destination terminal pin to complete wire · Esc Cancel'
                  : 'Click any terminal pin to start wiring · Esc Cancel'
                : `Click grid to place ${activeTool} · Esc Cancel`}
          </div>
            </div>
          )}

          {viewMode !== 'schematic' && (
            <div className={viewMode === 'split' ? 'w-1/2 h-full' : 'w-full h-full'}>
              <Circuit3DView
                components={components}
                wires={wires}
                simOutput={realisticSim}
                switchStates={switchStates}
                potValues={potValues}
                activeTool={activeTool}
                pendingWireStart={pendingWireStart}
                selectedCompId={selectedCompId}
                selectedWireId={selectedWireId}
                activeWireColor={activeWireColor}
                onSelectComponent={(id) => {
                  setSelectedCompId(id);
                  if (id) setSelectedWireId(null);
                }}
                onSelectWire={(wid) => {
                  setSelectedWireId(wid);
                  if (wid) setSelectedCompId(null);
                }}
                onToggleSwitch={(cid) => {
                  workerClientRef.current?.notifySwitchToggled(cid, stimuli.simTimeSec);
                  setSwitchStates((prev) => ({ ...prev, [cid]: !(prev[cid] ?? true) }));
                }}
                onChangePotValue={(cid, val) =>
                  setPotValues((prev) => ({ ...prev, [cid]: val }))
                }
                onRotateComponent={(cid) => {
                  pushSnapshot(components, wires);
                  setComponents((prev) =>
                    prev.map((c) =>
                      c.id === cid
                        ? { ...c, rotation: ((c.rotation + 90) % 360) as 0 | 90 | 180 | 270 }
                        : c
                    )
                  );
                }}
                onDeleteComponent={(cid) => {
                  pushSnapshot(components, wires);
                  setComponents((prev) => prev.filter((c) => c.id !== cid));
                  setWires((prev) =>
                    prev.filter((w) => w.fromCompId !== cid && w.toCompId !== cid)
                  );
                  if (selectedCompId === cid) setSelectedCompId(null);
                }}
                onDeleteWire={(wid) => {
                  pushSnapshot(components, wires);
                  setWires((prev) => prev.filter((w) => w.id !== wid));
                  if (selectedWireId === wid) setSelectedWireId(null);
                }}
                onChangeWireColor={(wid, color) => {
                  pushSnapshot(components, wires);
                  setWires((prev) =>
                    prev.map((w) =>
                      w.id === wid ? { ...w, color: color === 'auto' ? undefined : color } : w
                    )
                  );
                }}
                onActiveWireColorChange={(c) => setActiveWireColor(c)}
                onPinClick={(cid, pIdx) => completePinWire(cid, pIdx)}
                onPlaceComponentAt={(gx, gy) => placeComponentAt(gx, gy)}
                onMoveComponent={(cid, gx, gy) =>
                  setComponents((prev) =>
                    prev.map((c) => (c.id === cid ? { ...c, x: gx, y: gy } : c))
                  )
                }
                onDragStartSnapshot={() => pushSnapshot(components, wires)}
                onClearPendingWire={() => setPendingWireStart(null)}
              />
            </div>
          )}
        </div>

        {/* J.A.R.V.I.S. Co-Pilot Studio Dock (Ask J.A.R.V.I.S. while building in 2D/3D) */}
        {onAskJarvis && (
          <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.07] bg-[#040913]/95 px-4 py-2.5">
            <div className="inline-flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-wider text-[#38d9f5] shrink-0">
              <Sparkles className="h-3.5 w-3.5" />
              <span>J.A.R.V.I.S. Co-Pilot</span>
            </div>

            <div className="flex flex-1 items-center gap-2 min-w-[220px]">
              <input
                type="text"
                value={jarvisPrompt}
                onChange={(e) => setJarvisPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAskJarvisSubmit();
                  }
                }}
                placeholder='Ask J.A.R.V.I.S. (e.g. "wire LED + 220 resistor to UNO D13", "check faults")...'
                className="flex-1 rounded-lg border border-white/[0.09] bg-[#060d18] px-3 py-1.5 text-xs text-white placeholder-[#567189] focus:border-[#38d9f5]/50 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleAskJarvisSubmit}
                disabled={!jarvisPrompt.trim()}
                className="inline-flex items-center gap-1 rounded-lg bg-[#38d9f5] px-3 py-1.5 text-xs font-semibold text-[#03121a] hover:bg-[#5ce3fa] disabled:opacity-35 cursor-pointer"
              >
                <Send className="h-3 w-3" />
                <span>Execute</span>
              </button>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {[
                {
                  label: 'Inspect & Diagnose',
                  prompt:
                    'Inspect my current Circuit Studio workbench, report node voltages, and fix or explain any warnings.',
                },
                {
                  label: '+ Protect LEDs',
                  prompt: 'Auto-fix any overcurrent or missing ground issues on my current circuit.',
                },
                {
                  label: '+ Arduino Blink',
                  prompt: 'Wire an LED with a 220 ohm resistor and GND on the breadboard.',
                },
              ].map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => {
                    circuitStudio.syncFromStage({
                      title: schematicTitle,
                      components: components as StudioSchematicComponent[],
                      wires: wires as StudioSchematicWire[],
                      simType,
                    });
                    setStatusBanner(`Asked J.A.R.V.I.S.: "${chip.label}"...`);
                    setTimeout(() => setStatusBanner(null), 3000);
                    onAskJarvis(chip.prompt);
                  }}
                  className="rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-1 font-mono text-[10px] text-[#9bb3c7] hover:border-[#38d9f5]/45 hover:text-white cursor-pointer"
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </main>

      {/* Right Inspector & Oscilloscope Telemetry Rail */}
      <aside className="flex w-80 shrink-0 flex-col border-l border-white/[0.07] bg-[#040810] p-4 gap-4 overflow-y-auto">
        {/* Selected Component Properties */}
        {selectedComp ? (
          <div className="rounded-xl border border-[#38d9f5]/30 bg-[#060f1c] p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[11px] uppercase tracking-wider text-[#7ceeff]">
                Component Properties
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    setComponents((prev) =>
                      prev.map((c) =>
                        c.id === selectedComp.id
                          ? { ...c, rotation: ((c.rotation + 90) % 360) as 0 | 90 | 180 | 270 }
                          : c
                      )
                    )
                  }
                  className="rounded-md p-1 text-[#7aa2b8] hover:bg-white/[0.08] hover:text-white cursor-pointer"
                  title="Rotate 90 degrees"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setComponents((prev) => prev.filter((c) => c.id !== selectedComp.id));
                    setWires((prev) =>
                      prev.filter(
                        (w) => w.fromCompId !== selectedComp.id && w.toCompId !== selectedComp.id
                      )
                    );
                    setSelectedCompId(null);
                  }}
                  className="rounded-md p-1 text-[#7aa2b8] hover:bg-rose-500/15 hover:text-rose-300 cursor-pointer"
                  title="Delete component"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-mono text-[10px] text-[#5d7c8f] mb-1">Label</label>
                <input
                  type="text"
                  value={selectedComp.label}
                  onChange={(e) =>
                    setComponents((prev) =>
                      prev.map((c) => (c.id === selectedComp.id ? { ...c, label: e.target.value } : c))
                    )
                  }
                  className="w-full rounded-lg border border-white/[0.08] bg-black/40 px-2.5 py-1.5 text-xs font-mono text-white focus:border-[#38d9f5]/50 focus:outline-none"
                />
              </div>
              <div>
                <label className="block font-mono text-[10px] text-[#5d7c8f] mb-1">Value</label>
                <input
                  type="text"
                  value={selectedComp.value}
                  onChange={(e) =>
                    setComponents((prev) =>
                      prev.map((c) => (c.id === selectedComp.id ? { ...c, value: e.target.value } : c))
                    )
                  }
                  className="w-full rounded-lg border border-white/[0.08] bg-black/40 px-2.5 py-1.5 text-xs font-mono text-white focus:border-[#38d9f5]/50 focus:outline-none"
                />
              </div>
            </div>

            {/* Interactive Controls for Switches, Potentiometers & Virtual Multimeter */}
            {(selectedComp.kind === 'pushbutton' ||
              selectedComp.kind === 'slide_switch' ||
              selectedComp.kind === 'dip_switch' ||
              selectedComp.kind === 'tilt_sensor') && (
              <button
                type="button"
                onClick={() => {
                  workerClientRef.current?.notifySwitchToggled(selectedComp.id, stimuli.simTimeSec);
                  setSwitchStates((prev) => ({
                    ...prev,
                    [selectedComp.id]: !(prev[selectedComp.id] ?? true),
                  }));
                }}
                className="w-full rounded-lg border border-[#38d9f5]/35 bg-[#38d9f5]/15 py-1.5 text-xs font-medium text-[#7ceeff] hover:bg-[#38d9f5]/25 cursor-pointer"
              >
                State: {(switchStates[selectedComp.id] ?? true) ? 'Closed (Conducting)' : 'Open (Blocked)'}
              </button>
            )}

            {selectedComp.kind === 'voltmeter' && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between font-mono text-[10px] text-[#7aa2b8]">
                  <span>DMM Dial Mode</span>
                  <span className="text-[#38d9f5]">
                    {realisticSim.componentTelemetry[selectedComp.id]?.dmmDisplay || '0.00V'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1 font-mono text-[10px]">
                  {(
                    [
                      { id: 'dc_v', label: 'DC Volts' },
                      { id: 'ac_rms', label: 'AC RMS' },
                      { id: 'current_ma', label: 'Current mA' },
                      { id: 'resistance_ohm', label: 'Ohms (Off)' },
                    ] as const
                  ).map((mode) => {
                    const active = (multimeterModes[selectedComp.id] || 'dc_v') === mode.id;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() =>
                          setMultimeterModes((prev) => ({ ...prev, [selectedComp.id]: mode.id }))
                        }
                        className={`rounded border px-1.5 py-1 cursor-pointer ${
                          active
                            ? 'border-[#38d9f5]/60 bg-[#38d9f5]/20 text-white'
                            : 'border-white/[0.08] bg-black/30 text-[#7aa2b8]'
                        }`}
                      >
                        {mode.label}
                      </button>
                    );
                  })}
                </div>
                {realisticSim.componentTelemetry[selectedComp.id]?.fuseBlown && (
                  <button
                    type="button"
                    onClick={handleResetBurnouts}
                    className="w-full rounded border border-rose-500/45 bg-rose-950/60 py-1 font-mono text-[10px] text-rose-200 hover:bg-rose-500/25 cursor-pointer"
                  >
                    250mA Fuse Blown · Click to Replace
                  </button>
                )}
              </div>
            )}

            {selectedComp.kind === 'potentiometer' && (
              <div>
                <div className="flex items-center justify-between font-mono text-[10px] text-[#7aa2b8] mb-1">
                  <span>Wiper Position</span>
                  <span>{potValues[selectedComp.id] ?? 50}%</span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={100}
                  value={potValues[selectedComp.id] ?? 50}
                  onChange={(e) =>
                    setPotValues((prev) => ({ ...prev, [selectedComp.id]: Number(e.target.value) }))
                  }
                  className="w-full accent-[#38d9f5] cursor-pointer"
                />
              </div>
            )}

            {/* Real-Time Component Physics Readout */}
            {realisticSim.componentTelemetry[selectedComp.id] && (
              <div className="grid grid-cols-4 gap-1 pt-2 border-t border-white/[0.06] font-mono text-[10px]">
                <div className="rounded bg-black/40 px-1.5 py-1">
                  <div className="text-[8.5px] text-[#5d7c8f]">VOLT</div>
                  <div className="text-[#e6f4ff]">
                    {realisticSim.componentTelemetry[selectedComp.id].voltageAcross}V
                  </div>
                </div>
                <div className="rounded bg-black/40 px-1.5 py-1">
                  <div className="text-[8.5px] text-[#5d7c8f]">CURR</div>
                  <div className="text-[#38d9f5]">
                    {realisticSim.componentTelemetry[selectedComp.id].currentMa}mA
                  </div>
                </div>
                <div className="rounded bg-black/40 px-1.5 py-1">
                  <div className="text-[8.5px] text-[#5d7c8f]">PWR</div>
                  <div className="text-[#e6f4ff]">
                    {realisticSim.componentTelemetry[selectedComp.id].powerMw}mW
                  </div>
                </div>
                <div className="rounded bg-black/40 px-1.5 py-1">
                  <div className="text-[8.5px] text-[#5d7c8f]">TEMP</div>
                  <div
                    className={
                      realisticSim.componentTelemetry[selectedComp.id].burnedOut
                        ? 'text-rose-400 font-bold'
                        : 'text-[#e6f4ff]'
                    }
                  >
                    {realisticSim.componentTelemetry[selectedComp.id].temperatureC}C
                  </div>
                </div>
              </div>
            )}

            {realisticSim.componentTelemetry[selectedComp.id]?.warning && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-950/60 px-2.5 py-1.5 text-[11px] text-amber-200">
                {realisticSim.componentTelemetry[selectedComp.id].warning}
              </div>
            )}
          </div>
        ) : selectedWire ? (
          (() => {
            const c1 = components.find((c) => c.id === selectedWire.fromCompId);
            const c2 = components.find((c) => c.id === selectedWire.toCompId);
            const pinV = realisticSim.componentTelemetry[selectedWire.fromCompId]?.nodeVoltages?.[selectedWire.fromPin] ?? 0;
            return (
              <div className="rounded-xl border border-[#38d9f5]/30 bg-[#060f1c] p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] uppercase tracking-wider text-[#7ceeff]">
                    Jumper Wire
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      pushSnapshot(components, wires);
                      setWires((prev) => prev.filter((w) => w.id !== selectedWire.id));
                      setSelectedWireId(null);
                    }}
                    className="rounded-md p-1 text-[#7aa2b8] hover:bg-rose-500/15 hover:text-rose-300 cursor-pointer"
                    title="Delete Wire (Del)"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="font-mono text-[11px] text-[#e6f4ff]">
                  {c1 ? `${c1.label}.${getComponentPinName(c1.kind, selectedWire.fromPin)}` : '?'} {'->'}{' '}
                  {c2 ? `${c2.label}.${getComponentPinName(c2.kind, selectedWire.toPin)}` : '?'}
                </div>
                <div className="font-mono text-[10.5px] text-[#38d9f5]">
                  Live Potential: {pinV.toFixed(2)} V
                </div>
                <div>
                  <div className="font-mono text-[10px] text-[#5d7c8f] mb-1.5">Wire Color</div>
                  <div className="flex items-center gap-2">
                    {WIRE_PALETTE.map((sw) => {
                      const active = (selectedWire.color || 'auto') === sw.id;
                      return (
                        <button
                          key={sw.id}
                          type="button"
                          title={sw.label}
                          onClick={() => {
                            pushSnapshot(components, wires);
                            setWires((prev) =>
                              prev.map((w) =>
                                w.id === selectedWire.id
                                  ? { ...w, color: sw.id === 'auto' ? undefined : sw.id }
                                  : w
                              )
                            );
                          }}
                          className={`h-5 w-5 rounded-full border cursor-pointer ${
                            active ? 'border-white ring-2 ring-[#38d9f5]/60' : 'border-white/25'
                          }`}
                          style={{
                            background:
                              sw.id === 'auto'
                                ? 'conic-gradient(#ef4444 0deg 120deg, #06b6d4 120deg 240deg, #64748b 240deg 360deg)'
                                : sw.hex,
                          }}
                        />
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })()
        ) : (
          <div className="rounded-xl border border-white/[0.06] bg-[#060d18]/70 p-3 text-xs text-[#6c869c]">
            Select or drag components & wires in 2D or 3D, click any pin to wire, or ask J.A.R.V.I.S. Co-Pilot below.
          </div>
        )}

        {/* Live Transient MNA Oscilloscope & Logic Analyzer */}
        <div className="rounded-xl border border-white/[0.07] bg-[#060d18]/90 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-[#7ceeff]">
              <Activity className="h-3.5 w-3.5" />
              <span>Scope & Logic</span>
            </span>
            <select
              value={probeCompId ?? ''}
              onChange={(e) => setProbeCompId(e.target.value || null)}
              aria-label="Oscilloscope Probe Target"
              className="rounded border border-white/[0.08] bg-black/50 px-1.5 py-0.5 font-mono text-[10px] text-[#9bb3c7] focus:border-[#38d9f5]/50 focus:outline-none max-w-[130px]"
            >
              <option value="">Auto Probe</option>
              {components
                .filter((c) => c.kind !== 'ground')
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label} ({c.kind})
                  </option>
                ))}
            </select>
          </div>

          {/* Timebase + Solver Integration Mode + Trigger */}
          <div className="flex items-center justify-between gap-1.5 font-mono text-[9.5px] text-[#7aa2b8]">
            <select
              value={oscSettings.timebaseMsPerDiv}
              onChange={(e) =>
                setOscSettings((s) => ({ ...s, timebaseMsPerDiv: Number(e.target.value) }))
              }
              className="rounded border border-white/[0.08] bg-black/50 px-1.5 py-0.5 text-[#9bb3c7]"
            >
              <option value={0.5}>0.5 ms/div</option>
              <option value={2}>2 ms/div</option>
              <option value={5}>5 ms/div</option>
              <option value={10}>10 ms/div</option>
            </select>
            <button
              type="button"
              onClick={() =>
                setOscSettings((s) => ({
                  ...s,
                  integrationMethod: s.integrationMethod === 'trapezoidal' ? 'backward_euler' : 'trapezoidal',
                }))
              }
              className="rounded border border-white/[0.08] bg-black/40 px-1.5 py-0.5 text-[#38d9f5] hover:border-[#38d9f5]/40 cursor-pointer"
              title="Toggle Numerical Integration Scheme"
            >
              {oscSettings.integrationMethod === 'trapezoidal' ? 'Trap Rule' : 'Back Euler'}
            </button>
          </div>

          <svg viewBox="0 0 280 110" className="w-full rounded-lg border border-white/[0.06] bg-[#03070e]">
            {[27.5, 55, 82.5].map((yPos) => (
              <line
                key={yPos}
                x1="0"
                y1={yPos}
                x2="280"
                y2={yPos}
                stroke={yPos === 55 ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.04)'}
                strokeDasharray="3 3"
              />
            ))}
            {[70, 140, 210].map((xPos) => (
              <line
                key={xPos}
                x1={xPos}
                y1="0"
                x2={xPos}
                y2="110"
                stroke="rgba(255,255,255,0.04)"
                strokeDasharray="3 3"
              />
            ))}
            {/* Trigger voltage threshold indicator */}
            <line
              x1="0"
              y1={55 - (oscSettings.triggerVolts / Math.max(1, waveformPaths.maxAmp)) * 44}
              x2="280"
              y2={55 - (oscSettings.triggerVolts / Math.max(1, waveformPaths.maxAmp)) * 44}
              stroke="rgba(250, 204, 21, 0.35)"
              strokeDasharray="2 4"
            />
            <path
              d={waveformPaths.inPath}
              fill="none"
              stroke="rgba(148, 163, 184, 0.5)"
              strokeWidth="1.35"
              strokeDasharray="4 2"
            />
            <path d={waveformPaths.outPath} fill="none" stroke="#38d9f5" strokeWidth="2" />
          </svg>

          {/* Digital Logic Analyzer Traces (when ATmega328P MCU present) */}
          {realisticSim.oscilloscope.logicChannels.length > 0 && (
            <div className="space-y-1 pt-1 border-t border-white/[0.06]">
              <div className="font-mono text-[9.5px] uppercase text-[#5d7c8f]">Logic Analyzer (CMOS)</div>
              {realisticSim.oscilloscope.logicChannels.map((ch) => (
                <div key={ch.label} className="flex items-center gap-2 font-mono text-[9.5px]">
                  <span className="w-16 truncate text-[#8eb4cc]">{ch.label}</span>
                  <div className="flex flex-1 h-2.5 overflow-hidden rounded bg-black/50">
                    {ch.samples.slice(0, 32).map((bit, i) => (
                      <div
                        key={i}
                        className="flex-1"
                        style={{
                          backgroundColor: bit ? '#22d3ee' : '#0f172a',
                          opacity: bit ? 0.85 : 0.4,
                        }}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between font-mono text-[10px] text-[#7aa2b8]">
            <span className="truncate">{realisticSim.oscilloscope.probeLabel}</span>
            <span className="text-[#38d9f5] shrink-0">Scale +/-{waveformPaths.maxAmp.toFixed(1)}V</span>
          </div>
          <p className="text-[11px] leading-relaxed text-[#a8c0d4]">{simResult.summary}</p>
        </div>

        {/* Environment Stimuli for Sensors */}
        <div className="rounded-xl border border-white/[0.07] bg-[#060d18]/90 p-3.5 space-y-2.5">
          <div className="font-mono text-[10.5px] uppercase tracking-wider text-[#5d7c8f]">
            Environment Stimuli
          </div>
          <div className="space-y-2 text-[11px]">
            <div>
              <div className="flex items-center justify-between text-[#8fa7bd] mb-0.5">
                <span className="inline-flex items-center gap-1">
                  <Sun className="h-3 w-3 text-amber-300" />
                  <span>Ambient Light</span>
                </span>
                <span className="font-mono text-[#e6f4ff]">{stimuli.lightLux} lux</span>
              </div>
              <input
                type="range"
                min={10}
                max={10000}
                step={50}
                value={stimuli.lightLux}
                onChange={(e) => setStimuli((s) => ({ ...s, lightLux: Number(e.target.value) }))}
                className="w-full accent-[#38d9f5] cursor-pointer"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-[#8fa7bd] mb-0.5">
                <span className="inline-flex items-center gap-1">
                  <Thermometer className="h-3 w-3 text-rose-300" />
                  <span>Temperature</span>
                </span>
                <span className="font-mono text-[#e6f4ff]">{stimuli.temperatureC} C</span>
              </div>
              <input
                type="range"
                min={-10}
                max={85}
                value={stimuli.temperatureC}
                onChange={(e) => setStimuli((s) => ({ ...s, temperatureC: Number(e.target.value) }))}
                className="w-full accent-[#38d9f5] cursor-pointer"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-[#8fa7bd] mb-0.5">
                <span className="inline-flex items-center gap-1">
                  <Ruler className="h-3 w-3 text-cyan-300" />
                  <span>Ultrasonic Target</span>
                </span>
                <span className="font-mono text-[#e6f4ff]">{stimuli.distanceCm} cm</span>
              </div>
              <input
                type="range"
                min={2}
                max={400}
                value={stimuli.distanceCm}
                onChange={(e) => setStimuli((s) => ({ ...s, distanceCm: Number(e.target.value) }))}
                className="w-full accent-[#38d9f5] cursor-pointer"
              />
            </div>
          </div>
        </div>

        {/* Live Solver Telemetry & Warnings */}
        <div className="rounded-xl border border-white/[0.07] bg-[#060d18]/90 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10.5px] uppercase tracking-wider text-[#5d7c8f]">
              Live Solver Nets
            </span>
            <span className="font-mono text-[10px] text-[#38d9f5]">
              {realisticSim.totalCurrentMa} mA · {realisticSim.totalPowerMw} mW
            </span>
          </div>

          {realisticSim.warnings.length > 0 && (
            <div className="space-y-1">
              {realisticSim.warnings.slice(0, 3).map((warn, idx) => (
                <div
                  key={idx}
                  className="rounded-md border border-amber-500/35 bg-amber-950/50 px-2 py-1 text-[10.5px] text-amber-200"
                >
                  {warn}
                </div>
              ))}
            </div>
          )}

          <div className="space-y-1 text-xs">
            {Object.entries(realisticSim.netVoltages)
              .slice(0, 6)
              .map(([netName, volts]) => (
                <div key={netName} className="flex items-center justify-between border-b border-white/[0.04] pb-1">
                  <span className="font-mono text-[11px] text-[#7aa2b8] truncate">{netName}</span>
                  <span className="font-mono text-[#e6f4ff]">{volts.toFixed(2)} V</span>
                </div>
              ))}
            {Object.entries(simResult.metrics).map(([k, v]) => (
              <div key={k} className="flex items-center justify-between border-b border-white/[0.04] pb-1">
                <span className="text-[#7aa2b8]">{k}</span>
                <span className="font-mono text-[#e6f4ff]">{v}</span>
              </div>
            ))}
          </div>
        </div>

        {/* MNA Engine & Worker Thread Diagnostics */}
        <div className="rounded-xl border border-white/[0.07] bg-[#060d18]/90 p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10.5px] uppercase tracking-wider text-[#5d7c8f]">
              Solver & Thread Engine
            </span>
            <span className="font-mono text-[9.5px] text-emerald-300">
              {workerStatus.workerActive
                ? workerStatus.sharedMemoryActive
                  ? `Worker · SAB #${workerStatus.ringSeq}`
                  : 'Web Worker'
                : 'Sync Core'}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px]">
            <div className="rounded bg-black/40 px-2 py-1 text-[#9bb3c7]">
              MNA: <span className="text-white">{realisticSim.diagnostics.matrixSize}+{realisticSim.diagnostics.branchCount}</span>
            </div>
            <div className="rounded bg-black/40 px-2 py-1 text-[#9bb3c7]">
              NR Iters: <span className="text-white">{realisticSim.diagnostics.nrIterationsMax}</span>
            </div>
            <div className="rounded bg-black/40 px-2 py-1 text-[#9bb3c7]">
              dt: <span className="text-white">{realisticSim.diagnostics.minDtUs}-{realisticSim.diagnostics.maxDtUs}us</span>
            </div>
            <div className="rounded bg-black/40 px-2 py-1 text-[#9bb3c7]">
              CPU: <span className="text-[#38d9f5]">{realisticSim.diagnostics.solveTimeMs} ms</span>
            </div>
          </div>
        </div>
      </aside>

      {/* Arduino ATmega328P Firmware Editor & Serial Monitor Overlay */}
      {showFirmwareModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-[#38d9f5]/35 bg-[#050b14]/98 p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Terminal className="h-4 w-4 text-[#38d9f5]" />
                <h3 className="font-display text-sm font-semibold text-white">
                  ATmega328P 16 MHz Firmware & UART Serial Monitor
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowFirmwareModal(false)}
                className="rounded-lg border border-white/[0.1] px-2.5 py-1 text-xs text-[#9bb3c7] hover:text-white cursor-pointer"
              >
                Close
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[10.5px] text-[#7aa2b8]">Firmware Preset:</span>
              {(Object.keys(BUILTIN_ARDUINO_SKETCHES) as BuiltinSketchId[]).map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setArduinoSource(BUILTIN_ARDUINO_SKETCHES[id])}
                  className="rounded-md border border-white/[0.08] bg-[#081220] px-2.5 py-1 font-mono text-[10.5px] text-[#38d9f5] hover:border-[#38d9f5]/45 cursor-pointer"
                >
                  {id}
                </button>
              ))}
            </div>

            <textarea
              value={arduinoSource}
              onChange={(e) => setArduinoSource(e.target.value)}
              rows={9}
              spellCheck={false}
              placeholder="Paste Arduino C++ source or Intel .HEX (:10000000...)"
              className="w-full rounded-xl border border-white/[0.1] bg-[#03070e] p-3 font-mono text-xs text-[#e6f4ff] focus:border-[#38d9f5]/50 focus:outline-none"
            />

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-white/[0.08] bg-[#03070e] p-3 space-y-1">
                <div className="font-mono text-[10px] uppercase text-[#5d7c8f]">
                  UART TX Serial Log ({realisticSim.diagnostics.avrCyclesRan.toLocaleString()} cyc)
                </div>
                <div className="max-h-24 overflow-y-auto font-mono text-[10.5px] text-emerald-300 space-y-0.5">
                  {realisticSim.diagnostics.serialOutput.length > 0
                    ? realisticSim.diagnostics.serialOutput.map((line, i) => <div key={i}>{line}</div>)
                    : 'No UART TX activity yet (add Arduino Uno to circuit)'}
                </div>
              </div>
              <div className="rounded-xl border border-white/[0.08] bg-[#03070e] p-3 space-y-1">
                <div className="font-mono text-[10px] uppercase text-[#5d7c8f]">SPI / I2C / Timer Bus</div>
                <div className="max-h-24 overflow-y-auto font-mono text-[10.5px] text-cyan-300 space-y-0.5">
                  {realisticSim.diagnostics.busEvents.length > 0
                    ? realisticSim.diagnostics.busEvents.map((ev, i) => <div key={i}>{ev}</div>)
                    : '16 MHz CMOS I/O & Timer1 PWM synchronized with MNA'}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
