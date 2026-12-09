// Zero browser TTS/STT. Pure Web Audio API 16 kHz PCM capture + gapless 24 kHz PCM playback.

function int16ToBase64(int16: Int16Array): string {
  const bytes = new Uint8Array(int16.buffer, int16.byteOffset, int16.byteLength);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToInt16(base64: string): Int16Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer);
}

/**
 * Downsample Float32 mono audio from native browser rate (e.g. 44100/48000 Hz)
 * to exact 16000 Hz 16-bit signed little-endian PCM using anti-aliased box averaging.
 */
export function downsampleTo16kPcm(input: Float32Array, inputSampleRate: number): Int16Array {
  const targetRate = 16000;
  if (inputSampleRate === targetRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
    }
    return out;
  }

  const ratio = inputSampleRate / targetRate;
  const outLength = Math.floor(input.length / ratio);
  const out = new Int16Array(outLength);

  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < outLength) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < input.length; i++) {
      accum += input[i];
      count++;
    }
    const sample = count > 0 ? accum / count : 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    out[offsetResult] = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }
  return out;
}

export function isUrlMuted(): boolean {
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('mute') === '1';
  } catch {
    return false;
  }
}

export class PcmAudioPlayer {
  private ctx: AudioContext | null = null;
  private inputNode: GainNode | null = null;
  private bassShelf: BiquadFilterNode | null = null;
  private trebleShelf: BiquadFilterNode | null = null;
  private metallicDelay: DelayNode | null = null;
  private metallicBandpass: BiquadFilterNode | null = null;
  private metallicWetGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private gainNode: GainNode | null = null;
  public analyserNode: AnalyserNode | null = null;
  private activeSources = new Set<AudioBufferSourceNode>();
  private activeHtmlAudio: HTMLAudioElement | null = null;
  private activeHtmlAudioUrl: string | null = null;
  private nextStartTime = 0;
  private muted: boolean;
  private voiceProfile = 'jarvis';
  private lastPlaybackEndAt = 0;
  private timeDomainBuf = new Uint8Array(256);

  public onPlaybackChange?: (playing: boolean) => void;
  public onDrained?: () => void;

  constructor() {
    this.muted = isUrlMuted();
  }

  public setVoiceProfile(persona: string) {
    const next = (persona || 'jarvis').toLowerCase();
    this.voiceProfile = next;
    this.applyVoiceProfileNodes();
  }

  private isUltronProfile(): boolean {
    return this.voiceProfile === 'ultron';
  }

  private applyVoiceProfileNodes() {
    if (!this.ctx || !this.bassShelf || !this.trebleShelf || !this.metallicWetGain) return;
    const now = this.ctx.currentTime;
    if (this.isUltronProfile()) {
      // Movie-accurate Ultron vocal weight: warm sub-bass chest boost, slightly darker top-end,
      // and subtle cybernetic 11.5ms metallic comb resonance.
      this.bassShelf.gain.setTargetAtTime(6.5, now, 0.015);
      this.trebleShelf.gain.setTargetAtTime(-2.5, now, 0.015);
      this.metallicWetGain.gain.setTargetAtTime(0.16, now, 0.015);
    } else {
      // 100% pure, unprocessed natural voice for J.A.R.V.I.S., F.R.I.D.A.Y., and E.D.I.T.H.
      this.bassShelf.gain.setTargetAtTime(0, now, 0.015);
      this.trebleShelf.gain.setTargetAtTime(0, now, 0.015);
      this.metallicWetGain.gain.setTargetAtTime(0, now, 0.015);
    }
  }

  private ensureContext(): AudioContext {
    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = new AudioContext({ sampleRate: 24000 });

      this.inputNode = this.ctx.createGain();
      this.inputNode.gain.value = 1;

      this.bassShelf = this.ctx.createBiquadFilter();
      this.bassShelf.type = 'lowshelf';
      this.bassShelf.frequency.value = 155;
      this.bassShelf.gain.value = 0;

      this.trebleShelf = this.ctx.createBiquadFilter();
      this.trebleShelf.type = 'highshelf';
      this.trebleShelf.frequency.value = 3600;
      this.trebleShelf.gain.value = 0;

      // Parallel subtle cybernetic comb resonance (active ONLY when voiceProfile === 'ultron')
      this.metallicDelay = this.ctx.createDelay(0.05);
      this.metallicDelay.delayTime.value = 0.0115;

      this.metallicBandpass = this.ctx.createBiquadFilter();
      this.metallicBandpass.type = 'bandpass';
      this.metallicBandpass.frequency.value = 920;
      this.metallicBandpass.Q.value = 1.5;

      this.metallicWetGain = this.ctx.createGain();
      this.metallicWetGain.gain.value = 0;

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 12;
      this.compressor.ratio.value = 3.5;
      this.compressor.attack.value = 0.005;
      this.compressor.release.value = 0.14;

      this.analyserNode = this.ctx.createAnalyser();
      this.analyserNode.fftSize = 256;
      this.analyserNode.smoothingTimeConstant = 0.78;

      this.gainNode = this.ctx.createGain();
      this.gainNode.gain.value = this.muted ? 0 : 1;

      // Dry path: input -> bassShelf -> trebleShelf -> compressor -> analyser -> gain -> destination
      this.inputNode.connect(this.bassShelf);
      this.bassShelf.connect(this.trebleShelf);
      this.trebleShelf.connect(this.compressor);

      // Parallel metallic resonance path: input -> delay -> bandpass -> wetGain -> compressor
      this.inputNode.connect(this.metallicDelay);
      this.metallicDelay.connect(this.metallicBandpass);
      this.metallicBandpass.connect(this.metallicWetGain);
      this.metallicWetGain.connect(this.compressor);

      this.compressor.connect(this.analyserNode);
      this.analyserNode.connect(this.gainNode);
      this.gainNode.connect(this.ctx.destination);
      this.nextStartTime = this.ctx.currentTime;
      this.applyVoiceProfileNodes();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public getAudioState(): AudioContextState | 'uninitialized' {
    return this.ctx ? this.ctx.state : 'uninitialized';
  }

  public async unlock(timeoutMs = 50): Promise<boolean> {
    try {
      const ctx = this.ensureContext();
      const isRunning = () => ctx.state === 'running';
      if (isRunning()) return true;
      if (ctx.state === 'suspended') {
        const resumed = await Promise.race<boolean>([
          ctx.resume().then(isRunning).catch(() => false),
          new Promise<boolean>((resolve) => {
            window.setTimeout(() => resolve(isRunning()), timeoutMs);
          }),
        ]);
        return resumed || isRunning();
      }
      return isRunning();
    } catch {
      return false;
    }
  }

  public setMuted(muted: boolean) {
    // ?mute=1 strictly silences output
    this.muted = isUrlMuted() ? true : muted;
    if (this.gainNode && this.ctx) {
      this.gainNode.gain.setTargetAtTime(this.muted ? 0 : 1, this.ctx.currentTime, 0.01);
    }
    if (this.activeHtmlAudio) {
      this.activeHtmlAudio.muted = this.muted;
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public isPlaying(): boolean {
    return this.activeSources.size > 0 || this.activeHtmlAudio !== null;
  }

  /**
   * True while playback is active OR within the 60ms echo tail window.
   */
  public isWithinEchoGuardWindow(): boolean {
    if (this.activeSources.size > 0 || this.activeHtmlAudio !== null) return true;
    return performance.now() - this.lastPlaybackEndAt < 60;
  }

  private clearHtmlAudio() {
    if (this.activeHtmlAudio) {
      try {
        this.activeHtmlAudio.onended = null;
        this.activeHtmlAudio.onerror = null;
        this.activeHtmlAudio.pause();
        this.activeHtmlAudio.src = '';
      } catch {
        // ignore
      }
      this.activeHtmlAudio = null;
    }
    if (this.activeHtmlAudioUrl) {
      try {
        URL.revokeObjectURL(this.activeHtmlAudioUrl);
      } catch {
        // ignore
      }
      this.activeHtmlAudioUrl = null;
    }
  }

  /**
   * Play a base64-encoded WAV (or raw 24kHz PCM) clip immediately.
   * Note: Boot WAV clips already have persona mastering baked in server-side, so WAV buffers
   * route directly to analyserNode without double-processing.
   */
  public async playEncodedAudioBase64(
    base64: string,
    mimeType = 'audio/wav',
    onEnded?: () => void
  ): Promise<boolean> {
    if (!base64) return false;

    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }

    const unlocked = await this.unlock(45);
    if (unlocked && this.ctx && this.analyserNode) {
      const ctx = this.ctx;
      const isRawPcm = /pcm|l16/i.test(mimeType) && !/wav/i.test(mimeType);
      if (isRawPcm) {
        this.enqueuePcm24kBase64(base64);
        return true;
      }

      let audioBuffer: AudioBuffer;
      try {
        audioBuffer = await ctx.decodeAudioData(bytes.buffer.slice(0));
      } catch {
        this.enqueuePcm24kBase64(base64);
        return true;
      }

      if (ctx.state === 'running') {
        const source = ctx.createBufferSource();
        source.buffer = audioBuffer;
        // Boot WAV clips are already server-mastered per persona; connect straight to analyser
        source.connect(this.analyserNode);

        const wasEmpty = !this.isPlaying();
        const now = ctx.currentTime;
        const startAt = Math.max(now + 0.005, this.nextStartTime);
        this.nextStartTime = startAt + audioBuffer.duration;

        this.activeSources.add(source);
        if (wasEmpty) {
          this.onPlaybackChange?.(true);
        }

        source.onended = () => {
          this.activeSources.delete(source);
          try {
            source.disconnect();
          } catch {
            // ignore
          }
          if (!this.isPlaying()) {
            this.lastPlaybackEndAt = performance.now();
            this.onPlaybackChange?.(false);
            this.onDrained?.();
          }
          onEnded?.();
        };

        source.start(startAt);
        return true;
      }
    }

    // Fallback: standalone HTMLAudioElement (succeeds instantly if Chrome MEI / iframe allows autoplay)
    if (!/wav|mp3|mpeg|ogg|webm|audio/i.test(mimeType)) return false;
    try {
      this.clearHtmlAudio();
      const blob = new Blob([bytes], { type: mimeType || 'audio/wav' });
      const url = URL.createObjectURL(blob);
      const audioEl = new Audio(url);
      audioEl.muted = this.muted;
      audioEl.preload = 'auto';

      this.activeHtmlAudio = audioEl;
      this.activeHtmlAudioUrl = url;

      const finish = () => {
        if (this.activeHtmlAudio !== audioEl) return;
        this.clearHtmlAudio();
        if (!this.isPlaying()) {
          this.lastPlaybackEndAt = performance.now();
          this.onPlaybackChange?.(false);
          this.onDrained?.();
        }
        onEnded?.();
      };

      audioEl.onended = finish;
      audioEl.onerror = finish;

      await audioEl.play();
      this.onPlaybackChange?.(true);
      return true;
    } catch {
      this.clearHtmlAudio();
      return false;
    }
  }

  public enqueuePcm24kBase64(base64: string) {
    if (!base64) return;
    const ctx = this.ensureContext();
    const int16 = base64ToInt16(base64);
    if (int16.length === 0) return;

    const float32 = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i++) {
      float32[i] = int16[i] / 32768;
    }

    const audioBuffer = ctx.createBuffer(1, float32.length, 24000);
    audioBuffer.copyToChannel(float32, 0);

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    const rate = this.isUltronProfile() ? 0.89 : 1.0;
    source.playbackRate.value = rate;
    source.connect(this.inputNode ?? this.analyserNode!);

    const wasEmpty = !this.isPlaying();
    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.012, this.nextStartTime);
    const effectiveDuration = audioBuffer.duration / rate;
    this.nextStartTime = startAt + effectiveDuration;

    this.activeSources.add(source);
    if (wasEmpty) {
      this.onPlaybackChange?.(true);
    }

    source.onended = () => {
      this.activeSources.delete(source);
      try {
        source.disconnect();
      } catch {
        // ignore
      }
      if (!this.isPlaying()) {
        this.lastPlaybackEndAt = performance.now();
        this.onPlaybackChange?.(false);
        this.onDrained?.();
      }
    };

    source.start(startAt);
  }

  /**
   * Immediately flush all scheduled PCM audio buffers.
   * ONLY invoked on user barge-in, Live `interrupted` event, or user typed message submission.
   */
  public stopAndFlush() {
    const hadAudio = this.isPlaying();
    this.clearHtmlAudio();
    for (const src of this.activeSources) {
      src.onended = null;
      try {
        src.stop();
        src.disconnect();
      } catch {
        // ignore
      }
    }
    this.activeSources.clear();
    if (this.ctx) {
      this.nextStartTime = this.ctx.currentTime;
    }
    this.lastPlaybackEndAt = 0;
    if (hadAudio) {
      this.onPlaybackChange?.(false);
    }
  }

  public getOutputLevel(): number {
    if (!this.analyserNode || this.activeSources.size === 0 || this.muted) return 0;
    this.analyserNode.getByteTimeDomainData(this.timeDomainBuf);
    let sumSq = 0;
    for (let i = 0; i < this.timeDomainBuf.length; i++) {
      const v = (this.timeDomainBuf[i] - 128) / 128;
      sumSq += v * v;
    }
    return Math.min(1, Math.sqrt(sumSq / this.timeDomainBuf.length) * 3.2);
  }

  public dispose() {
    this.stopAndFlush();
    if (this.ctx && this.ctx.state !== 'closed') {
      void this.ctx.close();
    }
    this.ctx = null;
    this.analyserNode = null;
    this.gainNode = null;
  }
}

export interface MicCaptureCallbacks {
  onPcm16kBase64: (base64: string) => void;
  shouldSuppressForEchoGuard: () => boolean;
  onUserBargeIn?: () => void;
  onLevel?: (level: number) => void;
}

export class MicCapture {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private zeroGain: GainNode | null = null;
  private active = false;
  private muted = false;
  private highEnergyFramesDuringEcho = 0;
  private lastLevel = 0;

  public async start(callbacks: MicCaptureCallbacks): Promise<void> {
    if (this.active) return;

    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    // Capture at native browser sample rate (44.1 / 48 kHz) and downsample cleanly to true 16 kHz PCM
    this.ctx = new AudioContext();
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    this.source = this.ctx.createMediaStreamSource(this.stream);
    this.processor = this.ctx.createScriptProcessor(4096, 1, 1);

    // CRITICAL: Route mic processor through a zero-gain GainNode so it NEVER feeds back into speakers
    this.zeroGain = this.ctx.createGain();
    this.zeroGain.gain.value = 0;

    this.source.connect(this.processor);
    this.processor.connect(this.zeroGain);
    this.zeroGain.connect(this.ctx.destination);

    const nativeRate = this.ctx.sampleRate;
    this.active = true;
    this.highEnergyFramesDuringEcho = 0;

    this.processor.onaudioprocess = (ev) => {
      if (!this.active || this.muted) {
        this.lastLevel = 0;
        callbacks.onLevel?.(0);
        return;
      }

      const input = ev.inputBuffer.getChannelData(0);
      let sumSq = 0;
      for (let i = 0; i < input.length; i++) {
        sumSq += input[i] * input[i];
      }
      const rms = Math.sqrt(sumSq / input.length);
      this.lastLevel = Math.min(1, rms * 5.5);
      callbacks.onLevel?.(this.lastLevel);

      // Self-Echo Guard: pause mic transmission ONLY while JARVIS's audio playback is actively playing
      if (callbacks.shouldSuppressForEchoGuard()) {
        // Detect vocal barge-in if user speaks loudly during JARVIS speech
        if (rms > 0.08) {
          this.highEnergyFramesDuringEcho++;
          if (this.highEnergyFramesDuringEcho >= 2) {
            this.highEnergyFramesDuringEcho = 0;
            callbacks.onUserBargeIn?.();
            const pcm = downsampleTo16kPcm(input, nativeRate);
            callbacks.onPcm16kBase64(int16ToBase64(pcm));
          }
        } else {
          this.highEnergyFramesDuringEcho = 0;
        }
        return;
      }

      this.highEnergyFramesDuringEcho = 0;
      const pcm = downsampleTo16kPcm(input, nativeRate);
      callbacks.onPcm16kBase64(int16ToBase64(pcm));
    };
  }

  public setMuted(muted: boolean, onUnmutedStartCapture?: () => Promise<void>) {
    this.muted = muted;
    if (muted) {
      // Complete hardware release so macOS orange dot indicator turns OFF immediately
      this.stop();
    } else {
      if (!this.active && onUnmutedStartCapture) {
        void onUnmutedStartCapture();
      }
    }
  }

  public isActive(): boolean {
    return this.active;
  }

  public getInputLevel(): number {
    return this.lastLevel;
  }

  public stop() {
    this.active = false;
    this.lastLevel = 0;
    if (this.processor) {
      this.processor.onaudioprocess = null;
      try {
        this.processor.disconnect();
      } catch {
        // ignore
      }
      this.processor = null;
    }
    if (this.source) {
      try {
        this.source.disconnect();
      } catch {
        // ignore
      }
      this.source = null;
    }
    if (this.zeroGain) {
      try {
        this.zeroGain.disconnect();
      } catch {
        // ignore
      }
      this.zeroGain = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    if (this.ctx && this.ctx.state !== 'closed') {
      void this.ctx.close();
    }
    this.ctx = null;
  }
}
