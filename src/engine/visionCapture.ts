export type VisionSourceKind = 'none' | 'screen' | 'webcam';

export class VisionCapture {
  private stream: MediaStream | null = null;
  private videoEl: HTMLVideoElement | null = null;
  private canvas: HTMLCanvasElement;
  private timer: number | null = null;
  private kind: VisionSourceKind = 'none';
  private latestFrameBase64: string | null = null;

  constructor() {
    this.canvas = document.createElement('canvas');
  }

  public getKind(): VisionSourceKind {
    return this.kind;
  }

  public getStream(): MediaStream | null {
    return this.stream;
  }

  public getLatestFrameBase64(): string | null {
    return this.latestFrameBase64;
  }

  public async start(
    kind: 'screen' | 'webcam',
    onFrame: (jpegBase64: string) => void,
    onEnded?: () => void
  ): Promise<MediaStream> {
    this.stop();

    const stream =
      kind === 'screen'
        ? await navigator.mediaDevices.getDisplayMedia({
            video: { width: { ideal: 1280 }, frameRate: { ideal: 5, max: 10 } },
            audio: false,
          })
        : await navigator.mediaDevices.getUserMedia({
            video: { width: { ideal: 1024 }, facingMode: 'user' },
            audio: false,
          });

    this.stream = stream;
    this.kind = kind;

    const video = document.createElement('video');
    video.srcObject = stream;
    video.muted = true;
    video.playsInline = true;
    await video.play();
    this.videoEl = video;

    const track = stream.getVideoTracks()[0];
    if (track) {
      track.onended = () => {
        this.stop();
        onEnded?.();
      };
    }

    const captureNow = () => {
      const frame = this.captureFrameBase64();
      if (frame) {
        this.latestFrameBase64 = frame;
        onFrame(frame);
      }
    };

    // Capture initial frame shortly after stream stabilizes, then throttle to ~0.85 FPS (1180ms)
    window.setTimeout(captureNow, 250);
    this.timer = window.setInterval(captureNow, 1180);

    return stream;
  }

  public captureFrameBase64(): string | null {
    if (!this.videoEl || this.videoEl.videoWidth === 0 || this.videoEl.videoHeight === 0) {
      return this.latestFrameBase64;
    }
    const maxWidth = 1024;
    const scale = Math.min(1, maxWidth / this.videoEl.videoWidth);
    const w = Math.max(1, Math.round(this.videoEl.videoWidth * scale));
    const h = Math.max(1, Math.round(this.videoEl.videoHeight * scale));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(this.videoEl, 0, 0, w, h);
    const dataUrl = this.canvas.toDataURL('image/jpeg', 0.78);
    const base64 = dataUrl.split(',')[1] ?? null;
    if (base64) this.latestFrameBase64 = base64;
    return base64;
  }

  public stop() {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
    if (this.stream) {
      for (const t of this.stream.getTracks()) {
        t.stop();
      }
      this.stream = null;
    }
    if (this.videoEl) {
      this.videoEl.srcObject = null;
      this.videoEl = null;
    }
    this.kind = 'none';
  }
}
