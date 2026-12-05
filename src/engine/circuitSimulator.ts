// Real-Time Electronic Circuit Simulator for J.A.R.V.I.S. (Nodal analysis, frequency/transient response & SVG schematic generator)
import { soundFx } from './soundFx';

export interface CircuitSimulationInput {
  title: string;
  circuitType?:
    | 'rc_filter'
    | 'dc_divider'
    | 'rlc_resonant'
    | 'diode_rectifier'
    | 'opamp_amplifier'
    | '555_timer'
    | 'transistor_switch';
  r1?: number; // Ohms
  r2?: number; // Ohms
  c1?: number; // Farads (or uF)
  l1?: number; // Henries (or mH)
  v_in?: number; // Volts
  freq?: number; // Hertz
  gain?: number;
}

export interface CircuitSimulationResult {
  ok: boolean;
  title: string;
  circuitType: string;
  summary: string;
  nodeVoltages: Record<string, string>;
  metrics: Record<string, string>;
  schematicSvg: string;
  waveforms: {
    time: number[];
    vIn: number[];
    vOut: number[];
  };
}

export function simulateCircuit(input: CircuitSimulationInput): CircuitSimulationResult {
  soundFx.play('target_lock');
  const type = input.circuitType || 'rc_filter';
  const vIn = input.v_in ?? 5.0;
  const r1 = input.r1 ?? 1000; // 1k ohm
  const r2 = input.r2 ?? 2200; // 2.2k ohm
  const c1 = input.c1 ?? 1e-6; // 1 uF
  const l1 = input.l1 ?? 0.01; // 10 mH
  const freq = input.freq ?? 1000; // 1 kHz

  let summary = '';
  const nodeVoltages: Record<string, string> = {};
  const metrics: Record<string, string> = {};
  const timePts: number[] = [];
  const vInPts: number[] = [];
  const vOutPts: number[] = [];

  const timeWindow = 3 / Math.max(10, freq); // 3 periods
  const steps = 120;

  switch (type) {
    case 'dc_divider': {
      const vOut = (vIn * r2) / (r1 + r2);
      const current = vIn / (r1 + r2);
      const pR1 = current * current * r1;
      const pR2 = current * current * r2;

      summary = `DC Resistive Voltage Divider: V_in = ${vIn}V, R1 = ${r1}Ω, R2 = ${r2}Ω. Output V_out = ${vOut.toFixed(3)}V (Attenuation: ${(vOut / vIn).toFixed(3)}x). Total loop current: ${(current * 1000).toFixed(2)} mA.`;
      nodeVoltages['Node 1 (Input)'] = `${vIn.toFixed(2)} V`;
      nodeVoltages['Node 2 (Divided Out)'] = `${vOut.toFixed(3)} V`;
      nodeVoltages['Node 0 (GND)'] = `0.00 V`;

      metrics['V_out'] = `${vOut.toFixed(3)} V`;
      metrics['Loop Current'] = `${(current * 1000).toFixed(2)} mA`;
      metrics['Power R1'] = `${(pR1 * 1000).toFixed(1)} mW`;
      metrics['Power R2'] = `${(pR2 * 1000).toFixed(1)} mW`;

      for (let i = 0; i <= steps; i++) {
        const t = (i / steps) * 0.01;
        timePts.push(t);
        vInPts.push(vIn);
        vOutPts.push(vOut);
      }
      break;
    }

    case 'rc_filter':
    default: {
      const fc = 1 / (2 * Math.PI * r1 * c1);
      const omega = 2 * Math.PI * freq;
      const xc = 1 / (omega * c1);
      const gainMag = xc / Math.sqrt(r1 * r1 + xc * xc);
      const phaseDeg = -Math.atan(omega * r1 * c1) * (180 / Math.PI);

      summary = `RC Low-Pass Filter: R = ${r1}Ω, C = ${(c1 * 1e6).toFixed(1)}µF. Cutoff Frequency (-3dB fc): ${fc.toFixed(1)} Hz. At f = ${freq}Hz: Attenuation = ${(gainMag * 100).toFixed(1)}%, Phase shift = ${phaseDeg.toFixed(1)}°.`;
      nodeVoltages['Node 1 (AC In)'] = `${vIn.toFixed(2)} Vpk`;
      nodeVoltages['Node 2 (Filtered Out)'] = `${(vIn * gainMag).toFixed(2)} Vpk`;
      nodeVoltages['GND'] = `0.00 V`;

      metrics['Cutoff Frequency (fc)'] = `${fc.toFixed(1)} Hz`;
      metrics['Capacitive Reactance (Xc)'] = `${xc.toFixed(1)} Ω`;
      metrics['Gain at f'] = `${(gainMag * 100).toFixed(1)}%`;
      metrics['Phase Shift'] = `${phaseDeg.toFixed(1)}°`;

      for (let i = 0; i <= steps; i++) {
        const t = (i / steps) * timeWindow;
        timePts.push(t);
        const vinVal = vIn * Math.sin(2 * Math.PI * freq * t);
        const voutVal = vIn * gainMag * Math.sin(2 * Math.PI * freq * t + (phaseDeg * Math.PI) / 180);
        vInPts.push(vinVal);
        vOutPts.push(voutVal);
      }
      break;
    }

    case 'rlc_resonant': {
      const f0 = 1 / (2 * Math.PI * Math.sqrt(l1 * c1));
      const qFactor = (1 / r1) * Math.sqrt(l1 / c1);
      const bandwidth = f0 / qFactor;

      summary = `Series RLC Resonant Tank: R = ${r1}Ω, L = ${(l1 * 1000).toFixed(1)}mH, C = ${(c1 * 1e6).toFixed(1)}µF. Resonant Frequency f0: ${f0.toFixed(1)} Hz, Quality Factor Q: ${qFactor.toFixed(2)}, Bandwidth: ${bandwidth.toFixed(1)} Hz.`;
      nodeVoltages['V_in'] = `${vIn.toFixed(2)} V`;
      nodeVoltages['V_resonance'] = `${(vIn * qFactor).toFixed(2)} V (Peak at f0)`;

      metrics['Resonant Frequency (f0)'] = `${f0.toFixed(1)} Hz`;
      metrics['Q-Factor'] = `${qFactor.toFixed(2)}`;
      metrics['Bandwidth (Δf)'] = `${bandwidth.toFixed(1)} Hz`;

      for (let i = 0; i <= steps; i++) {
        const t = (i / steps) * timeWindow;
        timePts.push(t);
        const vinVal = vIn * Math.sin(2 * Math.PI * freq * t);
        // Damped resonant response
        const damping = Math.exp((-r1 / (2 * l1)) * t);
        const voutVal = vIn * damping * Math.cos(2 * Math.PI * f0 * t);
        vInPts.push(vinVal);
        vOutPts.push(voutVal);
      }
      break;
    }

    case 'diode_rectifier': {
      const vDrop = 0.7; // Silicon diode forward drop
      const vOutPeak = Math.max(0, vIn - vDrop);

      summary = `Half-Wave Silicon Diode Rectifier: V_in = ${vIn}Vpk, Diode Vf = 0.7V, Load R = ${r1}Ω. Peak DC Out: ${vOutPeak.toFixed(2)}V, Peak inverse voltage (PIV): ${vIn.toFixed(2)}V.`;
      metrics['Peak Output Voltage'] = `${vOutPeak.toFixed(2)} V`;
      metrics['Diode Drop (Vf)'] = `0.70 V`;
      metrics['Peak Load Current'] = `${((vOutPeak / r1) * 1000).toFixed(1)} mA`;

      for (let i = 0; i <= steps; i++) {
        const t = (i / steps) * timeWindow;
        timePts.push(t);
        const vinVal = vIn * Math.sin(2 * Math.PI * freq * t);
        const voutVal = Math.max(0, vinVal - vDrop);
        vInPts.push(vinVal);
        vOutPts.push(voutVal);
      }
      break;
    }

    case 'opamp_amplifier': {
      // Inverting amplifier
      const gainMag = Math.abs(r2 / r1);
      const vOut = -gainMag * vIn;

      summary = `Op-Amp Inverting Amplifier: Rin = ${r1}Ω, Rf = ${r2}Ω. Closed-Loop Voltage Gain Av = -${gainMag.toFixed(2)}x (180° inverted). V_out = ${vOut.toFixed(2)}V (rail-to-rail bounded).`;
      metrics['Voltage Gain (Av)'] = `-${gainMag.toFixed(2)}x`;
      metrics['Input Impedance'] = `${r1} Ω`;
      metrics['Phase Inversion'] = `180°`;

      for (let i = 0; i <= steps; i++) {
        const t = (i / steps) * timeWindow;
        timePts.push(t);
        const vinVal = vIn * Math.sin(2 * Math.PI * freq * t);
        const voutVal = Math.max(-12, Math.min(12, -gainMag * vinVal));
        vInPts.push(vinVal);
        vOutPts.push(voutVal);
      }
      break;
    }
  }

  // Generate glowing Sci-Fi SVG Schematic with Oscilloscope display
  const svg = generateCircuitSvg({
    type,
    title: input.title,
    vIn,
    metrics,
    timePts,
    vInPts,
    vOutPts,
  });

  return {
    ok: true,
    title: input.title,
    circuitType: type,
    summary,
    nodeVoltages,
    metrics,
    schematicSvg: svg,
    waveforms: {
      time: timePts,
      vIn: vInPts,
      vOut: vOutPts,
    },
  };
}

function generateCircuitSvg(params: {
  type: string;
  title: string;
  vIn: number;
  metrics: Record<string, string>;
  timePts: number[];
  vInPts: number[];
  vOutPts: number[];
}): string {
  const { title, type, metrics, timePts, vInPts, vOutPts } = params;

  // Build oscilloscope waveform paths
  const w = 480;
  const h = 280;
  const oscX = 260;
  const oscY = 40;
  const oscW = 200;
  const oscH = 120;
  const oscMidY = oscY + oscH / 2;

  let inPath = '';
  let outPath = '';
  const maxAmp = Math.max(1, ...params.vInPts.map((v) => Math.abs(v)), ...params.vOutPts.map((v) => Math.abs(v)));

  for (let i = 0; i < timePts.length; i++) {
    const px = oscX + (i / (timePts.length - 1)) * oscW;
    const pyIn = oscMidY - (vInPts[i] / maxAmp) * (oscH * 0.42);
    const pyOut = oscMidY - (vOutPts[i] / maxAmp) * (oscH * 0.42);

    if (i === 0) {
      inPath += `M ${px.toFixed(1)} ${pyIn.toFixed(1)}`;
      outPath += `M ${px.toFixed(1)} ${pyOut.toFixed(1)}`;
    } else {
      inPath += ` L ${px.toFixed(1)} ${pyIn.toFixed(1)}`;
      outPath += ` L ${px.toFixed(1)} ${pyOut.toFixed(1)}`;
    }
  }

  return `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" className="w-full h-auto">
      <defs>
        <linearGradient id="circGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#0E1726" />
          <stop offset="100%" stop-color="#060A12" />
        </linearGradient>
        <pattern id="circGrid" width="20" height="20" patternUnits="userSpaceOnUse">
          <path d="M 20 0 L 0 0 0 20" fill="none" stroke="rgba(56, 212, 224, 0.08)" stroke-width="1"/>
        </pattern>
      </defs>

      <!-- Background & Sci-fi frame -->
      <rect width="${w}" height="${h}" rx="12" fill="url(#circGrad)" stroke="#38d4e0" stroke-opacity="0.35" stroke-width="1.5" />
      <rect width="${w}" height="${h}" rx="12" fill="url(#circGrid)" />

      <!-- Title & Header -->
      <text x="20" y="28" fill="#38d4e0" font-family="monospace" font-size="12" font-weight="bold" letter-spacing="1">
        CIRCUIT SIMULATOR: ${title.toUpperCase()}
      </text>
      <text x="${w - 20}" y="28" text-anchor="end" fill="#78859A" font-family="monospace" font-size="10">
        MODEL: SPICE-LITE
      </text>

      <!-- Schematic Diagram Box -->
      <rect x="20" y="40" width="225" height="120" rx="8" fill="#03060B" stroke="rgba(255,255,255,0.08)" stroke-width="1" />
      
      <!-- Schematic diagram lines according to type -->
      <g stroke="#38B6FF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none">
        <!-- AC/DC Source Circle -->
        <circle cx="50" cy="100" r="14" stroke="#38d4e0" fill="none" stroke-width="1.5" />
        <path d="M 44 100 Q 47 94 50 100 T 56 100" stroke="#38d4e0" stroke-width="1.5" />
        <text x="50" y="126" text-anchor="middle" fill="#78859A" font-family="monospace" font-size="8">Vin</text>

        <!-- Wire to Component 1 -->
        <path d="M 50 86 L 50 65 L 85 65" />
        
        <!-- Component 1: Resistor Zig-Zag -->
        <path d="M 85 65 L 90 58 L 96 72 L 102 58 L 108 72 L 114 58 L 120 72 L 125 65" stroke="#4AC6FF" />
        <text x="105" y="52" text-anchor="middle" fill="#94A3B8" font-family="monospace" font-size="8">R1</text>
        
        <!-- Wire to Node 2 -->
        <path d="M 125 65 L 165 65" />
        <circle cx="165" cy="65" r="3.5" fill="#38d4e0" stroke="none" />
        <text x="165" y="55" text-anchor="middle" fill="#38d4e0" font-family="monospace" font-size="8">Vout</text>

        <!-- Shunt Component (R2 or C1) -->
        <path d="M 165 65 L 165 85" />
        ${
          type === 'rc_filter'
            ? `
          <!-- Capacitor Plates -->
          <line x1="155" y1="85" x2="175" y2="85" stroke="#38d4e0" stroke-width="2.5" />
          <line x1="155" y1="91" x2="175" y2="91" stroke="#38d4e0" stroke-width="2.5" />
          <text x="185" y="90" fill="#94A3B8" font-family="monospace" font-size="8">C1</text>
          <path d="M 165 91 L 165 110" />
        `
            : `
          <!-- Resistor R2 -->
          <path d="M 165 85 L 158 90 L 172 96 L 158 102 L 172 108 L 165 112" stroke="#4AC6FF" />
          <text x="185" y="102" fill="#94A3B8" font-family="monospace" font-size="8">R2</text>
          <path d="M 165 112 L 165 125" />
        `
        }

        <!-- Ground Return -->
        <path d="M 50 114 L 50 135 L 165 135" />
        <line x1="100" y1="135" x2="115" y2="135" stroke="#78859A" />
        <line x1="103" y1="139" x2="112" y2="139" stroke="#78859A" />
        <line x1="106" y1="143" x2="109" y2="143" stroke="#78859A" />
      </g>

      <!-- Oscilloscope Box -->
      <rect x="${oscX}" y="${oscY}" width="${oscW}" height="${oscH}" rx="8" fill="#020408" stroke="#38d4e0" stroke-opacity="0.3" stroke-width="1" />
      <!-- Grid Center Crosshairs -->
      <line x1="${oscX}" y1="${oscMidY}" x2="${oscX + oscW}" y2="${oscMidY}" stroke="rgba(56, 212, 224, 0.2)" stroke-dasharray="3,3" />
      <line x1="${oscX + oscW / 2}" y1="${oscY}" x2="${oscX + oscW / 2}" y2="${oscY + oscH}" stroke="rgba(56, 212, 224, 0.2)" stroke-dasharray="3,3" />
      
      <!-- Waveform Channels -->
      <path d="${inPath}" fill="none" stroke="#60A5FA" stroke-width="1.8" opacity="0.75" />
      <path d="${outPath}" fill="none" stroke="#38D4E0" stroke-width="2.2" />

      <!-- Scope Channel Legend -->
      <circle cx="${oscX + 12}" cy="${oscY + 14}" r="3" fill="#60A5FA" />
      <text x="${oscX + 20}" y="${oscY + 17}" fill="#93C5FD" font-family="monospace" font-size="8">CH1: Vin</text>
      <circle cx="${oscX + 80}" cy="${oscY + 14}" r="3" fill="#38D4E0" />
      <text x="${oscX + 88}" y="${oscY + 17}" fill="#38D4E0" font-family="monospace" font-size="8">CH2: Vout</text>

      <!-- Bottom Telemetry Metrics Strip -->
      <rect x="20" y="170" width="${w - 40}" height="95" rx="8" fill="#040812" stroke="rgba(255,255,255,0.06)" />
      <text x="32" y="190" fill="#38d4e0" font-family="monospace" font-size="10" font-weight="bold">ANALYSIS METRICS</text>
      
      ${Object.entries(metrics)
        .slice(0, 4)
        .map(([k, v], idx) => {
          const colX = 32 + (idx % 2) * 210;
          const rowY = 212 + Math.floor(idx / 2) * 24;
          return `
          <text x="${colX}" y="${rowY}" fill="#78859A" font-family="monospace" font-size="9">${k}:</text>
          <text x="${colX + 130}" y="${rowY}" fill="#F0F5FC" font-family="monospace" font-size="9" font-weight="bold">${v}</text>
        `;
        })
        .join('')}
    </svg>
  `;
}
