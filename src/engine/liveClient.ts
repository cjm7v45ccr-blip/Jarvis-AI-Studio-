import type { LiveConnectionState } from '../types/jarvis';
import { MicCapture, PcmAudioPlayer } from './audioEngine';

export interface LiveToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface LiveClientCallbacks {
  onStateChange: (state: LiveConnectionState, activeModel?: string, error?: string) => void;
  onInputTranscript: (text: string) => void;
  onOutputTranscript: (text: string) => void;
  onTurnComplete: () => void;
  onToolCall: (calls: LiveToolCall[]) => Promise<Array<{ id: string; name: string; response: Record<string, unknown> }>>;
  onPlaybackChange: (playing: boolean) => void;
  onMicLevel?: (level: number) => void;
  onThinkingChange?: (isThinking: boolean) => void;
}

/**
 * Gemini Live WebSocket client with Zero-Cutoff Speech & Strict FIFO Turn Queue.
 *
 * CRITICAL INVARIANTS:
 * 1. Intermediate agent steps & 3D //@part landings NEVER flush audio or inject mid-turn messages.
 * 2. Only two actions may interrupt JARVIS: (a) user speaks (mic barge-in / Live interrupted event)
 *    or (b) user submits a typed message. Either action flushes PCM playback & clears pendingSpokenQueue.
 * 3. Queued spoken announcements drain strictly FIFO ONLY after BOTH `turnComplete` has fired
 *    AND the Web Audio playback buffer has completely finished playing.
 */
export class JarvisLiveClient {
  private ws: WebSocket | null = null;
  public readonly audioPlayer = new PcmAudioPlayer();
  public readonly mic = new MicCapture();

  private callbacks: LiveClientCallbacks;
  private state: LiveConnectionState = 'disconnected';
  private activeModel = '';
  private liveTurnInFlight = false;
  private pendingSpokenQueue: string[] = [];
  private drainScheduled = false;

  private setThinking(val: boolean) {
    if (this.liveTurnInFlight !== val) {
      this.liveTurnInFlight = val;
      this.callbacks.onThinkingChange?.(val);
    }
  }

  constructor(callbacks: LiveClientCallbacks) {
    this.callbacks = callbacks;
    this.audioPlayer.onPlaybackChange = (playing) => {
      this.callbacks.onPlaybackChange(playing);
    };
    this.audioPlayer.onDrained = () => {
      this.tryDrainSpokenQueue();
    };
  }

  public getState(): LiveConnectionState {
    return this.state;
  }

  public getActiveModel(): string {
    return this.activeModel;
  }

  public getQueueLength(): number {
    return this.pendingSpokenQueue.length;
  }

  public async connect(
    vaultSummary: string,
    startMic = true,
    chatHistory?: string,
    userContext?: string,
    voiceName?: string,
    persona?: string
  ): Promise<void> {
    if (this.state === 'connected' || this.state === 'connecting') return;
    this.setState('connecting');

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws/live`;

    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;
      let settled = false;

      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'init', vaultSummary, chatHistory, userContext, voiceName, persona }));
      };

      ws.onmessage = async (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data));
        } catch {
          return;
        }

        if (msg.type === 'ready') {
          this.activeModel = String(msg.model ?? '');
          this.setThinking(false);
          this.setState('connected', this.activeModel);

          if (startMic) {
            try {
              await this.startMicCapture();
            } catch (micErr) {
              console.warn('[Live] Mic unavailable, staying connected for audio output & text:', micErr);
            }
          }

          if (!settled) {
            settled = true;
            resolve();
          }
          this.tryDrainSpokenQueue();
          return;
        }

        if (msg.type === 'audio' && typeof msg.data === 'string') {
          this.setThinking(false);
          this.audioPlayer.enqueuePcm24kBase64(msg.data);
          return;
        }

        if (msg.type === 'inputTranscript' && typeof msg.text === 'string') {
          this.setThinking(true);
          this.callbacks.onInputTranscript(msg.text);
          return;
        }

        if (msg.type === 'outputTranscript' && typeof msg.text === 'string') {
          this.setThinking(false);
          this.callbacks.onOutputTranscript(msg.text);
          return;
        }

        if (msg.type === 'interrupted') {
          // Live detected user speech barge-in: immediately flush playback & clear pendingSpokenQueue
          this.interruptForUserAction();
          return;
        }

        if (msg.type === 'turnComplete') {
          this.setThinking(false);
          this.callbacks.onTurnComplete();
          this.tryDrainSpokenQueue();
          return;
        }

        if (msg.type === 'toolCall' && Array.isArray(msg.functionCalls)) {
          const calls = msg.functionCalls as LiveToolCall[];
          this.setThinking(true);
          try {
            const functionResponses = await this.callbacks.onToolCall(calls);
            if (this.ws && this.ws.readyState === WebSocket.OPEN) {
              this.ws.send(JSON.stringify({ type: 'toolResponse', functionResponses }));
            }
          } catch (err) {
            if (this.ws && this.ws.readyState === WebSocket.OPEN) {
              this.ws.send(
                JSON.stringify({
                  type: 'toolResponse',
                  functionResponses: calls.map((c) => ({
                    id: c.id,
                    name: c.name,
                    response: { ok: false, error: String(err) },
                  })),
                })
              );
            }
          }
          return;
        }

        if (msg.type === 'error') {
          const errMsg = String(msg.message ?? 'Live session error');
          this.setState('error', this.activeModel, errMsg);
          if (!settled) {
            settled = true;
            reject(new Error(errMsg));
          }
          return;
        }

        if (msg.type === 'closed') {
          this.disconnect(false);
        }
      };

      ws.onerror = () => {
        if (!settled) {
          settled = true;
          this.setState('error', this.activeModel, 'WebSocket connection error');
          reject(new Error('WebSocket connection error'));
        }
      };

      ws.onclose = () => {
        if (this.state !== 'disconnected') {
          this.disconnect(false);
        }
      };
    });
  }

  public async startMicCapture(): Promise<void> {
    await this.mic.start({
      onPcm16kBase64: (base64) => {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ type: 'audio', data: base64 }));
        }
      },
      shouldSuppressForEchoGuard: () => this.audioPlayer.isWithinEchoGuardWindow(),
      onUserBargeIn: () => {
        this.interruptForUserAction();
      },
      onLevel: (level) => {
        this.callbacks.onMicLevel?.(level);
      },
    });
  }

  public sendVideoFrame(jpegBase64: string) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.state === 'connected') {
      this.ws.send(JSON.stringify({ type: 'video', data: jpegBase64 }));
    }
  }

  public setMicMuted(muted: boolean) {
    this.mic.setMuted(muted, () => this.startMicCapture());
  }

  /**
   * User typed message submission:
   * Immediately flushes PCM playback buffer and clears pendingSpokenQueue before sending.
   */
  public sendUserTypedMessage(text: string): boolean {
    this.interruptForUserAction();
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || this.state !== 'connected') {
      return false;
    }
    this.setThinking(true);
    this.ws.send(JSON.stringify({ type: 'text', text }));
    return true;
  }

  public isConnected(): boolean {
    return this.state === 'connected' && Boolean(this.ws && this.ws.readyState === WebSocket.OPEN);
  }

  /**
   * Enqueue a spoken completion announcement into the strict FIFO turn queue.
   * NEVER flushes active audio and NEVER injects mid-turn.
   */
  public enqueueSpokenAnnouncement(line: string) {
    const clean = line.trim();
    if (!clean) return;
    if (this.state !== 'connected') return;
    this.pendingSpokenQueue.push(clean);
    this.tryDrainSpokenQueue();
  }

  /**
   * Deliver an immediate spoken startup greeting right after Live connects during boot.
   */
  public sendBootGreeting(promptText: string): boolean {
    const clean = promptText.trim();
    if (!clean) return false;
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || this.state !== 'connected') {
      return false;
    }
    this.setThinking(true);
    this.ws.send(JSON.stringify({ type: 'text', text: clean }));
    return true;
  }

  /**
   * ONLY called on:
   * (1) User speaks (mic barge-in / Live interrupted event)
   * (2) User submits a typed message
   */
  public interruptForUserAction() {
    this.audioPlayer.stopAndFlush();
    this.pendingSpokenQueue.length = 0;
    this.setThinking(false);
  }

  private tryDrainSpokenQueue() {
    if (this.drainScheduled) return;
    if (this.state !== 'connected') return;
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    if (this.liveTurnInFlight) return;
    if (this.audioPlayer.isPlaying()) return;
    if (this.pendingSpokenQueue.length === 0) return;

    // Schedule micro-delay so both turnComplete and audio buffer drain settle cleanly
    this.drainScheduled = true;
    window.setTimeout(() => {
      this.drainScheduled = false;
      if (
        this.state !== 'connected' ||
        !this.ws ||
        this.ws.readyState !== WebSocket.OPEN ||
        this.liveTurnInFlight ||
        this.audioPlayer.isPlaying() ||
        this.pendingSpokenQueue.length === 0
      ) {
        return;
      }
      const nextAnnouncement = this.pendingSpokenQueue.shift()!;
      this.setThinking(true);
      this.ws.send(
        JSON.stringify({
          type: 'text',
          text: `[System Completion Update — deliver this update aloud concisely in 1-2 sentences in your active AI persona voice without repeating system brackets]: ${nextAnnouncement}`,
        })
      );
    }, 120);
  }

  public disconnect(sendCloseFrame = true) {
    this.mic.stop();
    this.audioPlayer.stopAndFlush();
    this.pendingSpokenQueue.length = 0;
    this.setThinking(false);
    if (this.ws) {
      if (sendCloseFrame && this.ws.readyState === WebSocket.OPEN) {
        try {
          this.ws.send(JSON.stringify({ type: 'close' }));
        } catch {
          // ignore
        }
      }
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.setState('disconnected');
  }

  private setState(state: LiveConnectionState, model?: string, error?: string) {
    this.state = state;
    this.callbacks.onStateChange(state, model ?? this.activeModel, error);
  }
}
