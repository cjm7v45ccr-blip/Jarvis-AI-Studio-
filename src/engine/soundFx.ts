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

class JarvisCinematicAudio {
  public volume: number;
  public reverbMix: number;
  private ctx: AudioContext | null = null;
  private dryBus: GainNode | null = null;
  private wetSend: GainNode | null = null;
  private convolver: ConvolverNode | null = null;
  private masterGain: GainNode | null = null;
  private shaper: WaveShaperNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private whiteNoise: AudioBuffer | null = null;
  private pinkNoise: AudioBuffer | null = null;
  private _shiftPanDir = 1;

  constructor(options: { volume?: number; reverbMix?: number } = {}) {
    this.volume = options.volume !== undefined ? options.volume : 0.85;
    this.reverbMix = options.reverbMix !== undefined ? options.reverbMix : 0.48;
  }

  public init(): boolean {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return false;

      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;

      this.shaper = this.ctx.createWaveShaper();
      this.shaper.curve = this._createTanhCurve(1.45);
      this.shaper.oversample = '2x';

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -12;
      this.compressor.knee.value = 16;
      this.compressor.ratio.value = 3.5;
      this.compressor.attack.value = 0.002;
      this.compressor.release.value = 0.12;

      this.dryBus = this.ctx.createGain();
      this.dryBus.gain.value = 1.0;

      this.wetSend = this.ctx.createGain();
      this.wetSend.gain.value = this.reverbMix * 0.85;

      this.convolver = this.ctx.createConvolver();
      this.convolver.buffer = this._createGlassLabIR(0.72);

      this.dryBus.connect(this.masterGain);
      this.wetSend.connect(this.convolver);
      this.convolver.connect(this.masterGain);

      this.masterGain.connect(this.shaper);
      this.shaper.connect(this.compressor);
      this.compressor.connect(this.ctx.destination);

      this.whiteNoise = this._createWhiteNoise(1.2);
      this.pinkNoise = this._createPinkNoise(1.2);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return true;
  }

  public setVolume(norm: number) {
    this.volume = Math.max(0, Math.min(1, norm));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.015);
    }
  }

  public setReverb(norm: number) {
    this.reverbMix = Math.max(0, Math.min(1, norm));
    if (this.wetSend && this.ctx) {
      this.wetSend.gain.setTargetAtTime(this.reverbMix * 0.85, this.ctx.currentTime, 0.02);
    }
  }

  private _createTanhCurve(drive: number) {
    const samples = 2048;
    const curve = new Float32Array(samples);
    const norm = Math.tanh(drive);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = Math.tanh(x * drive) / norm;
    }
    return curve;
  }

  private _createWhiteNoise(seconds: number) {
    const ctx = this.ctx!;
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * seconds);
    const buf = ctx.createBuffer(1, len, sr);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      ch[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  private _createPinkNoise(seconds: number) {
    const ctx = this.ctx!;
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * seconds);
    const buf = ctx.createBuffer(1, len, sr);
    const ch = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.96900 * b2 + w * 0.1538520;
      b3 = 0.86650 * b3 + w * 0.3104856;
      b4 = 0.55000 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.0168980;
      ch[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    }
    return buf;
  }

  private _createGlassLabIR(durationSec: number) {
    const ctx = this.ctx!;
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * durationSec);
    const ir = ctx.createBuffer(2, len, sr);

    const earlyTapsL = [
      [0.008, 0.42], [0.015, -0.32], [0.023, 0.28], [0.034, -0.22],
    ];
    const earlyTapsR = [
      [0.011, -0.40], [0.019, 0.31], [0.028, -0.26], [0.039, 0.20],
    ];

    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);
      const taps = ch === 0 ? earlyTapsL : earlyTapsR;

      for (let t = 0; t < taps.length; t++) {
        const idx = Math.floor(taps[t][0] * sr);
        if (idx < len) data[idx] += taps[t][1];
      }

      let lp = 0;
      const tailStart = Math.floor(0.018 * sr);
      for (let i = tailStart; i < len; i++) {
        const progress = (i - tailStart) / (len - tailStart);
        const env = Math.pow(1 - progress, 3.2) * 0.42;
        const raw = Math.random() * 2 - 1;
        const damp = 0.55 + progress * 0.40;
        lp = lp * damp + raw * (1 - damp);
        data[i] += lp * env;
      }
    }
    return ir;
  }

  private _microJitter(amount = 0.015) {
    return 1 + (Math.random() * 2 - 1) * amount;
  }

  private _route(node: AudioNode, wetLevel = 0.35, pan = 0) {
    const ctx = this.ctx!;
    let out: AudioNode = node;
    if (pan !== 0 && ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      node.connect(panner);
      out = panner;
    }
    out.connect(this.dryBus!);
    if (wetLevel > 0) {
      const send = ctx.createGain();
      send.gain.value = wetLevel;
      out.connect(send);
      send.connect(this.wetSend!);
    }
  }

  private _fmGlassPing(
    startTime: number,
    carrierFreq: number,
    modFreq: number,
    modDepth: number,
    dur: number,
    peakGain: number,
    wet = 0.65,
    pan = 0
  ) {
    const ctx = this.ctx!;
    const car = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const modGain = ctx.createGain();
    const env = ctx.createGain();

    car.type = 'sine';
    car.frequency.setValueAtTime(carrierFreq, startTime);

    mod.type = 'sine';
    mod.frequency.setValueAtTime(modFreq, startTime);

    modGain.gain.setValueAtTime(modDepth, startTime);
    modGain.gain.exponentialRampToValueAtTime(0.5, startTime + Math.min(0.06, dur * 0.45));

    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peakGain, startTime + 0.0025);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);

    mod.connect(modGain);
    modGain.connect(car.frequency);
    car.connect(env);
    this._route(env, wet, pan);

    car.start(startTime);
    mod.start(startTime);
    car.stop(startTime + dur + 0.02);
    mod.stop(startTime + dur + 0.02);
  }

  public navClick() {
    if (!this.init()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const j = this._microJitter(0.015);

    const snap = ctx.createBufferSource();
    snap.buffer = this.pinkNoise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(3200 * j, now);
    bp.Q.value = 3.2;

    const snapEnv = ctx.createGain();
    snapEnv.gain.setValueAtTime(0.0001, now);
    snapEnv.gain.linearRampToValueAtTime(0.36, now + 0.0012);
    snapEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.006);

    snap.connect(bp);
    bp.connect(snapEnv);
    this._route(snapEnv, 0.22);
    snap.start(now, Math.random() * 0.4, 0.012);

    const imp = ctx.createOscillator();
    imp.type = 'triangle';
    imp.frequency.setValueAtTime(2600 * j, now);
    imp.frequency.exponentialRampToValueAtTime(620 * j, now + 0.008);

    const impEnv = ctx.createGain();
    impEnv.gain.setValueAtTime(0.0001, now);
    impEnv.gain.linearRampToValueAtTime(0.22, now + 0.001);
    impEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.010);

    imp.connect(impEnv);
    this._route(impEnv, 0.15);
    imp.start(now);
    imp.stop(now + 0.014);

    this._fmGlassPing(now, 1180 * j, 2360 * j, 420, 0.095, 0.11, 0.6);

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(115 * j, now);
    sub.frequency.exponentialRampToValueAtTime(52, now + 0.085);

    const subEnv = ctx.createGain();
    subEnv.gain.setValueAtTime(0.0001, now);
    subEnv.gain.linearRampToValueAtTime(0.42, now + 0.003);
    subEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.105);

    sub.connect(subEnv);
    this._route(subEnv, 0.08);
    sub.start(now);
    sub.stop(now + 0.12);
  }

  public navShift() {
    if (!this.init()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const j = this._microJitter(0.015);
    const dir = this._shiftPanDir;
    this._shiftPanDir *= -1;

    const air = ctx.createBufferSource();
    air.buffer = this.pinkNoise;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(900 * j, now);
    bp.frequency.exponentialRampToValueAtTime(2800 * j, now + 0.065);
    bp.Q.value = 2.6;

    const airEnv = ctx.createGain();
    airEnv.gain.setValueAtTime(0.0001, now);
    airEnv.gain.linearRampToValueAtTime(0.24, now + 0.022);
    airEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.072);

    air.connect(bp);
    bp.connect(airEnv);

    if (ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(-0.38 * dir, now);
      panner.pan.linearRampToValueAtTime(0.38 * dir, now + 0.065);
      airEnv.connect(panner);
      this._route(panner, 0.52);
    } else {
      this._route(airEnv, 0.52);
    }
    air.start(now, Math.random() * 0.4, 0.09);

    const tLock = now + 0.058;
    const tick = ctx.createOscillator();
    tick.type = 'triangle';
    tick.frequency.setValueAtTime(2200 * j, tLock);
    tick.frequency.exponentialRampToValueAtTime(780 * j, tLock + 0.012);

    const tickEnv = ctx.createGain();
    tickEnv.gain.setValueAtTime(0.0001, tLock);
    tickEnv.gain.linearRampToValueAtTime(0.24, tLock + 0.0015);
    tickEnv.gain.exponentialRampToValueAtTime(0.0001, tLock + 0.018);

    tick.connect(tickEnv);
    this._route(tickEnv, 0.35, 0.25 * dir);
    tick.start(tLock);
    tick.stop(tLock + 0.024);

    this._fmGlassPing(tLock, 1480 * j, 2960 * j, 240, 0.07, 0.075, 0.55, 0.25 * dir);
  }

  public hoverTick() {
    if (!this.init()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const j = this._microJitter(0.015);

    const grain = ctx.createBufferSource();
    grain.buffer = this.whiteNoise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(4200 * j, now);
    bp.Q.value = 6.0;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.095, now + 0.0012);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.006);

    grain.connect(bp);
    bp.connect(env);
    this._route(env, 0.18);
    grain.start(now, Math.random() * 0.5, 0.012);

    const tap = ctx.createOscillator();
    tap.type = 'sine';
    tap.frequency.setValueAtTime(1800 * j, now);
    tap.frequency.exponentialRampToValueAtTime(1250 * j, now + 0.005);

    const tapEnv = ctx.createGain();
    tapEnv.gain.setValueAtTime(0.0001, now);
    tapEnv.gain.linearRampToValueAtTime(0.055, now + 0.001);
    tapEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.007);

    tap.connect(tapEnv);
    this._route(tapEnv, 0.14);
    tap.start(now);
    tap.stop(now + 0.01);
  }

  public backReturn() {
    if (!this.init()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const j = this._microJitter(0.012);

    const air = ctx.createBufferSource();
    air.buffer = this.pinkNoise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1800, now);
    bp.frequency.exponentialRampToValueAtTime(420, now + 0.095);
    bp.Q.value = 1.8;

    const airEnv = ctx.createGain();
    airEnv.gain.setValueAtTime(0.0001, now);
    airEnv.gain.linearRampToValueAtTime(0.16, now + 0.012);
    airEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.105);

    air.connect(bp);
    bp.connect(airEnv);
    this._route(airEnv, 0.42);
    air.start(now, Math.random() * 0.4, 0.12);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1800, now);
    this._route(lp, 0.55);

    [
      { freq: 740 * j, t: now, dur: 0.085, g: 0.12 },
      { freq: 493.88 * j, t: now + 0.048, dur: 0.15, g: 0.13 },
    ].forEach((n) => {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(n.freq, n.t);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, n.t);
      env.gain.linearRampToValueAtTime(n.g, n.t + 0.003);
      env.gain.exponentialRampToValueAtTime(0.0001, n.t + n.dur);

      osc.connect(env);
      env.connect(lp);
      osc.start(n.t);
      osc.stop(n.t + n.dur + 0.02);
    });

    const rel = ctx.createOscillator();
    rel.type = 'sine';
    rel.frequency.setValueAtTime(110, now + 0.01);
    rel.frequency.exponentialRampToValueAtTime(48, now + 0.08);
    const relEnv = ctx.createGain();
    relEnv.gain.setValueAtTime(0.0001, now + 0.01);
    relEnv.gain.linearRampToValueAtTime(0.24, now + 0.013);
    relEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);
    rel.connect(relEnv);
    this._route(relEnv, 0.1);
    rel.start(now + 0.01);
    rel.stop(now + 0.11);
  }

  public holoOpen() {
    if (!this.init()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;

    [
      { startF: 300, endF: 3400, pan: -0.28, q: 2.2 },
      { startF: 360, endF: 3900, pan: 0.28, q: 2.6 },
    ].forEach((band) => {
      const src = ctx.createBufferSource();
      src.buffer = this.pinkNoise;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(band.startF, now);
      bp.frequency.exponentialRampToValueAtTime(band.endF, now + 0.40);
      bp.Q.value = band.q;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.19, now + 0.16);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.44);

      src.connect(bp);
      bp.connect(env);
      this._route(env, 0.72, band.pan);
      src.start(now, Math.random() * 0.3, 0.48);
    });

    const partials = [
      { t: 0.035, f: 587.33, pan: -0.30, g: 0.075 },
      { t: 0.095, f: 880.00, pan: 0.25, g: 0.080 },
      { t: 0.165, f: 1174.66, pan: -0.18, g: 0.070 },
      { t: 0.240, f: 1760.00, pan: 0.15, g: 0.065 },
    ];
    partials.forEach((p) => {
      this._fmGlassPing(now + p.t, p.f, p.f * 2.0, 260, 0.38, p.g, 0.85, p.pan);
    });

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(58, now);
    sub.frequency.exponentialRampToValueAtTime(65, now + 0.24);

    const subEnv = ctx.createGain();
    subEnv.gain.setValueAtTime(0.0001, now);
    subEnv.gain.linearRampToValueAtTime(0.28, now + 0.14);
    subEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.46);

    sub.connect(subEnv);
    this._route(subEnv, 0.35);
    sub.start(now);
    sub.stop(now + 0.48);
  }

  public holoClose() {
    if (!this.init()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;

    const air = ctx.createBufferSource();
    air.buffer = this.pinkNoise;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2800, now);
    bp.frequency.exponentialRampToValueAtTime(180, now + 0.21);
    bp.Q.value = 2.4;

    const airEnv = ctx.createGain();
    airEnv.gain.setValueAtTime(0.0001, now);
    airEnv.gain.linearRampToValueAtTime(0.26, now + 0.018);
    airEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

    air.connect(bp);
    bp.connect(airEnv);
    this._route(airEnv, 0.50);
    air.start(now, Math.random() * 0.3, 0.26);

    const tLatch = now + 0.155;
    const latch = ctx.createOscillator();
    latch.type = 'sine';
    latch.frequency.setValueAtTime(145, tLatch);
    latch.frequency.exponentialRampToValueAtTime(46, tLatch + 0.075);

    const latchEnv = ctx.createGain();
    latchEnv.gain.setValueAtTime(0.0001, tLatch);
    latchEnv.gain.linearRampToValueAtTime(0.42, tLatch + 0.002);
    latchEnv.gain.exponentialRampToValueAtTime(0.0001, tLatch + 0.095);

    latch.connect(latchEnv);
    this._route(latchEnv, 0.18);
    latch.start(tLatch);
    latch.stop(tLatch + 0.11);

    const click = ctx.createBufferSource();
    click.buffer = this.whiteNoise;
    const cBp = ctx.createBiquadFilter();
    cBp.type = 'bandpass';
    cBp.frequency.value = 2600;
    cBp.Q.value = 3.5;

    const cEnv = ctx.createGain();
    cEnv.gain.setValueAtTime(0.0001, tLatch);
    cEnv.gain.linearRampToValueAtTime(0.24, tLatch + 0.0012);
    cEnv.gain.exponentialRampToValueAtTime(0.0001, tLatch + 0.008);

    click.connect(cBp);
    cBp.connect(cEnv);
    this._route(cEnv, 0.24);
    click.start(tLatch, Math.random() * 0.4, 0.015);
  }

  public opticLock() {
    if (!this.init()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;

    const freqs = [2900, 3450, 4100];
    const pans = [-0.24, 0.24, 0];

    freqs.forEach((f, i) => {
      const t = now + i * 0.028;

      const src = ctx.createBufferSource();
      src.buffer = this.whiteNoise;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(f, t);
      bp.Q.value = 5.5;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(0.24 + i * 0.03, t + 0.001);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.009);

      src.connect(bp);
      bp.connect(env);
      this._route(env, 0.25, pans[i]);
      src.start(t, Math.random() * 0.4, 0.015);
    });

    const tLock = now + 0.084;
    this._fmGlassPing(tLock, 1318.51, 2637.02, 320, 0.22, 0.11, 0.72, -0.15);
    this._fmGlassPing(tLock + 0.006, 1975.53, 3951.07, 180, 0.26, 0.075, 0.80, 0.15);

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(125, tLock);
    sub.frequency.exponentialRampToValueAtTime(58, tLock + 0.065);
    const subEnv = ctx.createGain();
    subEnv.gain.setValueAtTime(0.0001, tLock);
    subEnv.gain.linearRampToValueAtTime(0.26, tLock + 0.002);
    subEnv.gain.exponentialRampToValueAtTime(0.0001, tLock + 0.08);
    sub.connect(subEnv);
    this._route(subEnv, 0.12);
    sub.start(tLock);
    sub.stop(tLock + 0.095);
  }

  public wakeListen() {
    if (!this.init()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;

    const air = ctx.createBufferSource();
    air.buffer = this.pinkNoise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(480, now);
    bp.frequency.exponentialRampToValueAtTime(2200, now + 0.26);
    bp.Q.value = 1.6;

    const airEnv = ctx.createGain();
    airEnv.gain.setValueAtTime(0.0001, now);
    airEnv.gain.linearRampToValueAtTime(0.16, now + 0.12);
    airEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);

    air.connect(bp);
    bp.connect(airEnv);
    this._route(airEnv, 0.78);
    air.start(now, Math.random() * 0.3, 0.38);

    const chord = [
      { f: 587.33, t: 0.02, pan: -0.25, g: 0.095 },
      { f: 880.00, t: 0.065, pan: 0.0, g: 0.090 },
      { f: 1318.51, t: 0.115, pan: 0.25, g: 0.075 },
    ];
    chord.forEach((n) => {
      this._fmGlassPing(now + n.t, n.f, n.f * 1.5, 190, 0.52, n.g, 0.90, n.pan);
    });

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(73.42, now);
    const subEnv = ctx.createGain();
    subEnv.gain.setValueAtTime(0.0001, now);
    subEnv.gain.linearRampToValueAtTime(0.30, now + 0.09);
    subEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.56);

    sub.connect(subEnv);
    this._route(subEnv, 0.28);
    sub.start(now);
    sub.stop(now + 0.60);
  }

  public thinking() {
    if (!this.init()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const dur = 0.85;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(340, now);
    lp.frequency.exponentialRampToValueAtTime(1150, now + 0.36);
    lp.frequency.exponentialRampToValueAtTime(280, now + dur);
    lp.Q.value = 3.6;

    const pulseEnv = ctx.createGain();
    pulseEnv.gain.setValueAtTime(0.0001, now);
    pulseEnv.gain.linearRampToValueAtTime(0.24, now + 0.26);
    pulseEnv.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    lp.connect(pulseEnv);
    this._route(pulseEnv, 0.82);

    [220.0, 221.4].forEach((freq) => {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      osc.connect(lp);
      osc.start(now);
      osc.stop(now + dur + 0.04);
    });

    const air = ctx.createBufferSource();
    air.buffer = this.pinkNoise;
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(2400, now);
    hp.Q.value = 3.0;

    const airEnv = ctx.createGain();
    airEnv.gain.setValueAtTime(0.0001, now);
    airEnv.gain.linearRampToValueAtTime(0.055, now + 0.32);
    airEnv.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    air.connect(hp);
    hp.connect(airEnv);
    this._route(airEnv, 0.85);
    air.start(now, Math.random() * 0.2, dur + 0.05);
  }

  public confirm() {
    if (!this.init()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;

    [0, 0.028].forEach((offset, idx) => {
      const t = now + offset;
      const src = ctx.createBufferSource();
      src.buffer = this.pinkNoise;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = idx === 0 ? 2800 : 3800;
      bp.Q.value = 3.5;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(idx === 0 ? 0.24 : 0.34, t + 0.0012);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.010);

      src.connect(bp);
      bp.connect(env);
      this._route(env, 0.26);
      src.start(t, Math.random() * 0.4, 0.016);
    });

    const tHit = now + 0.024;
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(130, tHit);
    sub.frequency.exponentialRampToValueAtTime(44, tHit + 0.16);

    const subEnv = ctx.createGain();
    subEnv.gain.setValueAtTime(0.0001, tHit);
    subEnv.gain.linearRampToValueAtTime(0.56, tHit + 0.003);
    subEnv.gain.exponentialRampToValueAtTime(0.0001, tHit + 0.22);

    sub.connect(subEnv);
    this._route(subEnv, 0.18);
    sub.start(tHit);
    sub.stop(tHit + 0.24);

    const maj9 = [
      { f: 523.25, t: 0.026, pan: -0.32, g: 0.095 },
      { f: 783.99, t: 0.044, pan: 0.22, g: 0.085 },
      { f: 987.77, t: 0.068, pan: -0.15, g: 0.070 },
      { f: 1174.66, t: 0.090, pan: 0.30, g: 0.068 },
    ];
    maj9.forEach((n) => {
      this._fmGlassPing(now + n.t, n.f, n.f * 2.0, 220, 0.48, n.g, 0.92, n.pan);
    });
  }

  public denied() {
    if (!this.init()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;

    const hits = [
      { t: now, f: 185, g: 0.34 },
      { t: now + 0.095, f: 140, g: 0.38 },
    ];

    hits.forEach((h) => {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(640, h.t);
      lp.frequency.exponentialRampToValueAtTime(220, h.t + 0.12);
      this._route(lp, 0.28);

      const modes: Array<{ freq: number; type: OscillatorType; gain: number }> = [
        { freq: h.f, type: 'triangle', gain: h.g },
        { freq: h.f * 2.14, type: 'sine', gain: h.g * 0.28 },
      ];
      modes.forEach((m) => {
        const osc = ctx.createOscillator();
        osc.type = m.type;
        osc.frequency.setValueAtTime(m.freq, h.t);
        osc.frequency.exponentialRampToValueAtTime(m.freq * 0.86, h.t + 0.11);

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, h.t);
        env.gain.linearRampToValueAtTime(m.gain, h.t + 0.0025);
        env.gain.exponentialRampToValueAtTime(0.0001, h.t + 0.13);

        osc.connect(env);
        env.connect(lp);
        osc.start(h.t);
        osc.stop(h.t + 0.15);
      });
    });
  }
}

class SoundFxEngine {
  private enabled: boolean = true;
  private audio = new JarvisCinematicAudio({ volume: 0.85, reverbMix: 0.48 });

  constructor() {
    try {
      const savedEnabled = localStorage.getItem('jarvis_sfx_enabled');
      if (savedEnabled !== null) {
        this.enabled = savedEnabled === 'true';
      }
      const savedVol = localStorage.getItem('jarvis_sfx_volume');
      if (savedVol !== null) {
        const v = Math.max(0, Math.min(1, parseFloat(savedVol)));
        if (Number.isFinite(v)) this.audio.setVolume(v);
      }
    } catch {
      // fallback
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
    return this.audio.volume;
  }

  public setVolume(val: number) {
    this.audio.setVolume(val);
    try {
      localStorage.setItem('jarvis_sfx_volume', String(this.audio.volume));
    } catch {}
  }

  public setReverb(val: number) {
    this.audio.setReverb(val);
  }

  public play(effect: SoundEffectType) {
    if (!this.enabled) return;
    try {
      switch (effect) {
        case 'hud_click':
          this.audio.navClick();
          break;
        case 'chirp':
          this.audio.wakeListen();
          break;
        case 'repulsor':
          this.audio.holoOpen();
          break;
        case 'target_lock':
          this.audio.opticLock();
          break;
        case 'alert':
        case 'timer_alarm':
          this.audio.denied();
          break;
        case 'complete':
          this.audio.confirm();
          break;
        case 'gesture':
          this.audio.navShift();
          break;
      }
    } catch {
      // Ignore AudioContext blocks prior to user gesture
    }
  }

  public navClick() { if (this.enabled) this.audio.navClick(); }
  public navShift() { if (this.enabled) this.audio.navShift(); }
  public hoverTick() { if (this.enabled) this.audio.hoverTick(); }
  public backReturn() { if (this.enabled) this.audio.backReturn(); }
  public holoOpen() { if (this.enabled) this.audio.holoOpen(); }
  public holoClose() { if (this.enabled) this.audio.holoClose(); }
  public opticLock() { if (this.enabled) this.audio.opticLock(); }
  public wakeListen() { if (this.enabled) this.audio.wakeListen(); }
  public thinking() { if (this.enabled) this.audio.thinking(); }
  public confirm() { if (this.enabled) this.audio.confirm(); }
  public denied() { if (this.enabled) this.audio.denied(); }
}

export const soundFx = new SoundFxEngine();
