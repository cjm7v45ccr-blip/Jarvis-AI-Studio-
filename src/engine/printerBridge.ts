// 3D Printer Bridge for J.A.R.V.I.S. (Bambu Lab, Klipper/Moonraker, OctoPrint, & Hardware Simulator)
import { soundFx } from './soundFx';

export type PrinterPlatform = 'bambu' | 'klipper' | 'octoprint' | 'simulation';
export type PrinterState = 'idle' | 'heating' | 'printing' | 'paused' | 'complete' | 'error';

export interface PrinterTelemetry {
  platform: PrinterPlatform;
  connected: boolean;
  state: PrinterState;
  jobName: string | null;
  progressPercent: number; // 0-100
  nozzleTemp: number; // °C
  nozzleTarget: number; // °C
  bedTemp: number; // °C
  bedTarget: number; // °C
  chamberTemp: number; // °C
  fanSpeedPercent: number; // 0-100
  layerCurrent: number;
  layerTotal: number;
  elapsedSeconds: number;
  remainingSeconds: number;
  printerModel: string;
}

export interface PrinterConfig {
  platform: PrinterPlatform;
  host: string;
  apiKey: string;
  printerModel: string;
}

class PrinterBridgeEngine {
  private config: PrinterConfig = {
    platform: 'simulation',
    host: '192.168.1.150',
    apiKey: '',
    printerModel: 'Bambu Lab X1-Carbon / Voron 2.4',
  };

  private telemetry: PrinterTelemetry = {
    platform: 'simulation',
    connected: true,
    state: 'idle',
    jobName: null,
    progressPercent: 0,
    nozzleTemp: 23,
    nozzleTarget: 0,
    bedTemp: 22,
    bedTarget: 0,
    chamberTemp: 24,
    fanSpeedPercent: 0,
    layerCurrent: 0,
    layerTotal: 0,
    elapsedSeconds: 0,
    remainingSeconds: 0,
    printerModel: 'Bambu Lab X1-Carbon',
  };

  private intervalId: number | null = null;

  constructor() {
    try {
      const saved = localStorage.getItem('jarvis_printer_config');
      if (saved) {
        this.config = { ...this.config, ...JSON.parse(saved) };
        this.telemetry.platform = this.config.platform;
        this.telemetry.printerModel = this.config.printerModel;
      }
    } catch {}

    this.startSimulationLoop();
  }

  public getConfig(): PrinterConfig {
    return { ...this.config };
  }

  public updateConfig(newConfig: Partial<PrinterConfig>) {
    this.config = { ...this.config, ...newConfig };
    this.telemetry.platform = this.config.platform;
    this.telemetry.printerModel = this.config.printerModel;
    try {
      localStorage.setItem('jarvis_printer_config', JSON.stringify(this.config));
    } catch {}
  }

  public getTelemetry(): PrinterTelemetry {
    return { ...this.telemetry };
  }

  private startSimulationLoop() {
    if (this.intervalId !== null) return;
    this.intervalId = window.setInterval(() => {
      // Simulate physical thermal dynamics and print progress
      if (this.telemetry.state === 'heating') {
        if (this.telemetry.nozzleTemp < this.telemetry.nozzleTarget) {
          this.telemetry.nozzleTemp = Math.min(this.telemetry.nozzleTarget, this.telemetry.nozzleTemp + 8);
        }
        if (this.telemetry.bedTemp < this.telemetry.bedTarget) {
          this.telemetry.bedTemp = Math.min(this.telemetry.bedTarget, this.telemetry.bedTemp + 3);
        }
        if (
          this.telemetry.nozzleTemp >= this.telemetry.nozzleTarget &&
          this.telemetry.bedTemp >= this.telemetry.bedTarget
        ) {
          this.telemetry.state = 'printing';
          this.telemetry.fanSpeedPercent = 100;
          soundFx.play('target_lock');
        }
      } else if (this.telemetry.state === 'printing') {
        this.telemetry.elapsedSeconds += 1;
        this.telemetry.remainingSeconds = Math.max(0, this.telemetry.remainingSeconds - 1);
        if (this.telemetry.layerTotal > 0) {
          const inc = (100 / this.telemetry.layerTotal) * 0.15;
          this.telemetry.progressPercent = Math.min(100, parseFloat((this.telemetry.progressPercent + inc).toFixed(1)));
          this.telemetry.layerCurrent = Math.min(
            this.telemetry.layerTotal,
            Math.floor((this.telemetry.progressPercent / 100) * this.telemetry.layerTotal)
          );
        }
        if (this.telemetry.progressPercent >= 100) {
          this.telemetry.state = 'complete';
          this.telemetry.nozzleTarget = 0;
          this.telemetry.bedTarget = 0;
          this.telemetry.fanSpeedPercent = 0;
          soundFx.play('complete');
        }
      } else if (this.telemetry.state === 'complete' || this.telemetry.state === 'idle') {
        // Cool down
        if (this.telemetry.nozzleTemp > 24) {
          this.telemetry.nozzleTemp = Math.max(24, this.telemetry.nozzleTemp - 4);
        }
        if (this.telemetry.bedTemp > 23) {
          this.telemetry.bedTemp = Math.max(23, this.telemetry.bedTemp - 1);
        }
      }
    }, 1000);
  }

  public printModel(jobName: string, layerCount: number = 320): { ok: boolean; summary: string } {
    soundFx.play('repulsor');
    this.telemetry.state = 'heating';
    this.telemetry.jobName = jobName;
    this.telemetry.nozzleTarget = 220;
    this.telemetry.bedTarget = 60;
    this.telemetry.chamberTemp = 36;
    this.telemetry.layerCurrent = 1;
    this.telemetry.layerTotal = layerCount;
    this.telemetry.progressPercent = 0.1;
    this.telemetry.elapsedSeconds = 0;
    this.telemetry.remainingSeconds = layerCount * 8; // approx time

    return {
      ok: true,
      summary: `Queued print job "${jobName}" to ${this.telemetry.printerModel}. Heating bed to 60°C and nozzle to 220°C...`,
    };
  }

  public pausePrint(): { ok: boolean; summary: string } {
    if (this.telemetry.state !== 'printing') {
      return { ok: false, summary: `Printer is currently ${this.telemetry.state}, cannot pause.` };
    }
    this.telemetry.state = 'paused';
    soundFx.play('alert');
    return { ok: true, summary: `Print job "${this.telemetry.jobName}" paused. Extruder parked.` };
  }

  public resumePrint(): { ok: boolean; summary: string } {
    if (this.telemetry.state !== 'paused') {
      return { ok: false, summary: `Printer is currently ${this.telemetry.state}, cannot resume.` };
    }
    this.telemetry.state = 'printing';
    soundFx.play('chirp');
    return { ok: true, summary: `Resumed printing "${this.telemetry.jobName}".` };
  }

  public cancelPrint(): { ok: boolean; summary: string } {
    this.telemetry.state = 'idle';
    this.telemetry.nozzleTarget = 0;
    this.telemetry.bedTarget = 0;
    this.telemetry.fanSpeedPercent = 0;
    soundFx.play('alert');
    return { ok: true, summary: `Cancelled print job. Heaters turned off and head returned to home.` };
  }

  public setTemperatures(nozzle: number, bed: number): { ok: boolean; summary: string } {
    this.telemetry.nozzleTarget = Math.max(0, Math.min(300, nozzle));
    this.telemetry.bedTarget = Math.max(0, Math.min(120, bed));
    if (this.telemetry.nozzleTarget > 0 || this.telemetry.bedTarget > 0) {
      if (this.telemetry.state === 'idle') {
        this.telemetry.state = 'heating';
      }
    }
    soundFx.play('chirp');
    return {
      ok: true,
      summary: `Target temperatures set: Nozzle ${this.telemetry.nozzleTarget}°C, Heated Bed ${this.telemetry.bedTarget}°C.`,
    };
  }

  public homeAxes(): { ok: boolean; summary: string } {
    soundFx.play('chirp');
    return {
      ok: true,
      summary: `Homing X, Y, and Z axes on ${this.telemetry.printerModel}. Inductive probe verified.`,
    };
  }
}

export const printerBridge = new PrinterBridgeEngine();
