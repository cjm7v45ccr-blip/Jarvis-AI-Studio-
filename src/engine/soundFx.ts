// Sci-Fi Web Audio Synthesizer for J.A.R.V.I.S. (100% offline, zero external sound files)

export type SoundEffectType =
  | 'chirp'
  | 'repulsor'
  | 'target_lock'
  | 'alert'
  | 'complete'
  | 'hud_click'
  | 'timer_alarm'
  | 'gesture';

class SoundFxEngine {
  private ctx: AudioContext | null = null;
  private enabled: boolean = true;
  private volume: number = 0.5;

  constructor() {
    try {
      const savedEnabled = localStorage.getItem('jarvis_sfx_enabled');
      if (savedEnabled !== null) {
        this.enabled = savedEnabled === 'true';
      }
      const savedVol = localStorage.getItem('jarvis_sfx_volume');
      if (savedVol !== null) {
        this.volume = Math.max(0, Math.min(1, parseFloat(savedVol)));
      }
    } catch {
      // fallback
    }
  }

  private initCtx() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(val: boolean) {
    this.enabled = val;
    try {
      localStorage.setItem('jarvis_sfx_enabled', String(val));
    } catch {}
  }

  public getVolume(): number {
    return this.volume;
  }

  public setVolume(val: number) {
    this.volume = Math.max(0, Math.min(1, val));
    try {
      localStorage.setItem('jarvis_sfx_volume', String(this.volume));
    } catch {}
  }

  public play(effect: SoundEffectType) {
    if (!this.enabled) return;
    try {
      this.initCtx();
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      const master = this.ctx.createGain();
      master.gain.setValueAtTime(this.volume, now);
      master.connect(this.ctx.destination);

      switch (effect) {
        case 'chirp': {
          // Double harmonic high-tech blip (1200Hz -> 1800Hz)
          const osc1 = this.ctx.createOscillator();
          const gain1 = this.ctx.createGain();
          osc1.type = 'sine';
          osc1.frequency.setValueAtTime(1150, now);
          osc1.frequency.exponentialRampToValueAtTime(1750, now + 0.08);
          gain1.gain.setValueAtTime(0.35, now);
          gain1.gain.exponentialRampToValueAtTime(0.01, now + 0.08);
          osc1.connect(gain1);
          gain1.connect(master);
          osc1.start(now);
          osc1.stop(now + 0.08);

          const osc2 = this.ctx.createOscillator();
          const gain2 = this.ctx.createGain();
          osc2.type = 'triangle';
          osc2.frequency.setValueAtTime(1750, now + 0.09);
          osc2.frequency.exponentialRampToValueAtTime(2400, now + 0.17);
          gain2.gain.setValueAtTime(0.25, now + 0.09);
          gain2.gain.exponentialRampToValueAtTime(0.01, now + 0.17);
          osc2.connect(gain2);
          gain2.connect(master);
          osc2.start(now + 0.09);
          osc2.stop(now + 0.17);
          break;
        }

        case 'repulsor': {
          // Iron Man Repulsor Powerup (low sub-bass sweep into resonant high energy tone)
          const osc = this.ctx.createOscillator();
          const gain = this.ctx.createGain();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(120, now);
          osc.frequency.exponentialRampToValueAtTime(880, now + 0.28);
          osc.frequency.exponentialRampToValueAtTime(1320, now + 0.4);

          // Low pass filter sweeping up
          const filter = this.ctx.createBiquadFilter();
          filter.type = 'lowpass';
          filter.Q.value = 8;
          filter.frequency.setValueAtTime(300, now);
          filter.frequency.exponentialRampToValueAtTime(2800, now + 0.4);

          gain.gain.setValueAtTime(0.05, now);
          gain.gain.linearRampToValueAtTime(0.4, now + 0.25);
          gain.gain.exponentialRampToValueAtTime(0.01, now + 0.45);

          osc.connect(filter);
          filter.connect(gain);
          gain.connect(master);
          osc.start(now);
          osc.stop(now + 0.45);
          break;
        }

        case 'target_lock': {
          // Rapid tactical tick clicks (lock acquired)
          [0, 0.04, 0.08].forEach((delay, idx) => {
            if (!this.ctx) return;
            const t = now + delay;
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(800 + idx * 300, t);
            gain.gain.setValueAtTime(0.3, t);
            gain.gain.exponentialRampToValueAtTime(0.01, t + 0.03);
            osc.connect(gain);
            gain.connect(master);
            osc.start(t);
            osc.stop(t + 0.03);
          });
          break;
        }

        case 'alert': {
          // Tactical 2-tone alarm (880Hz -> 659Hz)
          const osc = this.ctx.createOscillator();
          const gain = this.ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(880, now);
          osc.frequency.setValueAtTime(659, now + 0.15);
          gain.gain.setValueAtTime(0.3, now);
          gain.gain.setValueAtTime(0.3, now + 0.15);
          gain.gain.exponentialRampToValueAtTime(0.01, now + 0.35);
          osc.connect(gain);
          gain.connect(master);
          osc.start(now);
          osc.stop(now + 0.35);
          break;
        }

        case 'complete': {
          // Tri-tone major triad completion fanfare (C5 523Hz -> E5 659Hz -> G5 784Hz)
          const freqs = [523.25, 659.25, 783.99, 1046.5];
          freqs.forEach((f, idx) => {
            if (!this.ctx) return;
            const t = now + idx * 0.07;
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(f, t);
            gain.gain.setValueAtTime(0.28, t);
            gain.gain.exponentialRampToValueAtTime(0.01, t + 0.22);
            osc.connect(gain);
            gain.connect(master);
            osc.start(t);
            osc.stop(t + 0.22);
          });
          break;
        }

        case 'hud_click': {
          // Subtle holographic click
          const osc = this.ctx.createOscillator();
          const gain = this.ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(1400, now);
          osc.frequency.exponentialRampToValueAtTime(400, now + 0.025);
          gain.gain.setValueAtTime(0.2, now);
          gain.gain.exponentialRampToValueAtTime(0.01, now + 0.025);
          osc.connect(gain);
          gain.connect(master);
          osc.start(now);
          osc.stop(now + 0.025);
          break;
        }

        case 'timer_alarm': {
          // 3-pulse urgent notification chime
          [0, 0.22, 0.44].forEach((delay) => {
            if (!this.ctx) return;
            const t = now + delay;
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = 'square';
            osc.frequency.setValueAtTime(987.77, t); // B5
            gain.gain.setValueAtTime(0.25, t);
            gain.gain.exponentialRampToValueAtTime(0.01, t + 0.16);
            osc.connect(gain);
            gain.connect(master);
            osc.start(t);
            osc.stop(t + 0.16);
          });
          break;
        }

        case 'gesture': {
          // Swift aerodynamic sweep for physical optical gestures
          const osc = this.ctx.createOscillator();
          const gain = this.ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(400, now);
          osc.frequency.exponentialRampToValueAtTime(950, now + 0.12);
          gain.gain.setValueAtTime(0.18, now);
          gain.gain.exponentialRampToValueAtTime(0.01, now + 0.12);
          osc.connect(gain);
          gain.connect(master);
          osc.start(now);
          osc.stop(now + 0.12);
          break;
        }
      }
    } catch {
      // AudioContext failed or blocked
    }
  }
}

export const soundFx = new SoundFxEngine();
