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
 * Gemini Live WebSocket client with Zero-Cutoff Speech, Strict FIFO Turn Queue,
 * Gemini Live sessionResumption handles, and exponential backoff auto-reconnect.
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
  private activePersona = 'jarvis';
  private connSeq = 0;
  private liveTurnInFlight = false;
  private pendingSpokenQueue: string[] = [];
  private drainScheduled = false;
  private resumptionHandle: string | null = null;
  private reconnectAttempts = 0;
  private reconnectTimer: number | null = null;
  private intentionalDisconnect = false;
  private lastConnectParams: {
    vaultSummary: string;
    startMic: boolean;
    chatHistory?: string;
    userContext?: string;
    voiceName?: string;
    persona?: string;
  } | null = null;

  private setThinking(val: boolean) {
    if (this.liveTurnInFlight !== val) {
      this.liveTurnInFlight = val;
      this.callbacks.onThinkingChange?.(val);
    }
  }

  private clearReconnectTimer() {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private scheduleAutoReconnect() {
    if (this.intentionalDisconnect || !this.lastConnectParams) return;
    if (this.reconnectAttempts >= 5) return;
    this.clearReconnectTimer();
    const delayMs = Math.min(1000 * Math.pow(2, this.reconnectAttempts), 15000);
    this.reconnectAttempts += 1;
    const params = this.lastConnectParams;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.intentionalDisconnect) return;
      void this.connect(
        params.vaultSummary,
        params.startMic,
        params.chatHistory,
        params.userContext,
        params.voiceName,
        params.persona,
        true
      ).catch(() => {
        this.scheduleAutoReconnect();
      });
    }, delayMs);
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

  public getActivePersona(): string {
    return this.activePersona;
  }

  public getQueueLength(): number {
    return this.pendingSpokenQueue.length;
  }

  public isActiveOrConnecting(): boolean {
    return this.state === 'connected' || this.state === 'connecting' || this.ws !== null;
  }

  public async connect(
    vaultSummary: string,
    startMic = true,
    chatHistory?: string,
    userContext?: string,
    voiceName?: string,
    persona?: string,
    forceReconnect = false
  ): Promise<void> {
    const requestedPersona = persona || 'jarvis';
    if (requestedPersona !== this.activePersona) {
      this.resumptionHandle = null;
    }
    this.clearReconnectTimer();
    this.intentionalDisconnect = false;
    this.lastConnectParams = {
      vaultSummary,
      startMic,
      chatHistory,
      userContext,
      voiceName,
      persona: requestedPersona,
    };

    if (this.state === 'connected' || this.state === 'connecting') {
      if (!forceReconnect && requestedPersona === this.activePersona) {
        return;
      }
      // Different persona or forced reconnect: cleanly tear down old socket first
      this.disconnect(true);
      this.intentionalDisconnect = false;
    }

    const myConnSeq = ++this.connSeq;
    this.activePersona = requestedPersona;
    this.audioPlayer.setVoiceProfile(requestedPersona);
    this.setState('connecting');

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws/live`;

    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;
      let settled = false;

      const isStale = () => myConnSeq !== this.connSeq || this.ws !== ws;

      ws.onopen = () => {
        if (isStale()) {
          try {
            ws.close();
          } catch {
            // ignore
          }
          if (!settled) {
            settled = true;
            resolve();
          }
          return;
        }
        ws.send(
          JSON.stringify({
            type: 'init',
            vaultSummary,
            chatHistory,
            userContext,
            voiceName,
            persona: requestedPersona,
            resumptionHandle: this.resumptionHandle || undefined,
          })
        );
      };

      ws.onmessage = async (event) => {
        if (isStale()) return;

        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data));
        } catch {
          return;
        }

        if (msg.type === 'sessionResumption') {
          if (isStale()) return;
          if (msg.resumable && typeof msg.handle === 'string' && msg.handle) {
            this.resumptionHandle = msg.handle;
          } else {
            this.resumptionHandle = null;
          }
          return;
        }

        if (msg.type === 'ready') {
          if (isStale()) return;
          this.reconnectAttempts = 0;
          this.activeModel = String(msg.model ?? '');
          if (typeof msg.persona === 'string' && msg.persona) {
            this.activePersona = msg.persona;
            this.audioPlayer.setVoiceProfile(msg.persona);
          }
          this.setThinking(false);
          this.setState('connected', this.activeModel);

          if (startMic) {
            try {
              await this.startMicCapture();
            } catch (micErr) {
              console.warn('[Live] Mic unavailable, staying connected for audio output & text:', micErr);
            }
          }

          if (isStale()) {
            if (!settled) {
              settled = true;
              resolve();
            }
            return;
          }

          if (!settled) {
            settled = true;
            resolve();
          }
          this.tryDrainSpokenQueue();
          return;
        }

        if (msg.type === 'audio' && typeof msg.data === 'string') {
          if (isStale()) return;
          this.setThinking(false);
          this.audioPlayer.enqueuePcm24kBase64(msg.data);
          return;
        }

        if (msg.type === 'inputTranscript' && typeof msg.text === 'string') {
          if (isStale()) return;
          this.setThinking(true);
          this.callbacks.onInputTranscript(msg.text);
          return;
        }

        if (msg.type === 'outputTranscript' && typeof msg.text === 'string') {
          if (isStale()) return;
          this.setThinking(false);
          this.callbacks.onOutputTranscript(msg.text);
          return;
        }

        if (msg.type === 'interrupted') {
          if (isStale()) return;
          // Live detected user speech barge-in: immediately flush playback & clear pendingSpokenQueue
          this.interruptForUserAction();
          return;
        }

        if (msg.type === 'turnComplete') {
          if (isStale()) return;
          this.setThinking(false);
          this.callbacks.onTurnComplete();
          this.tryDrainSpokenQueue();
          return;
        }

        if (msg.type === 'toolCall' && Array.isArray(msg.functionCalls)) {
          if (isStale()) return;
          const calls = msg.functionCalls as LiveToolCall[];
          this.setThinking(true);
          try {
            const functionResponses = await this.callbacks.onToolCall(calls);
            if (!isStale() && this.ws && this.ws.readyState === WebSocket.OPEN) {
              this.ws.send(JSON.stringify({ type: 'toolResponse', functionResponses }));
            }
          } catch (err) {
            if (!isStale() && this.ws && this.ws.readyState === WebSocket.OPEN) {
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
          if (isStale()) return;
          const errMsg = String(msg.message ?? 'Live session error');
          this.setState('error', this.activeModel, errMsg);
          if (!settled) {
            settled = true;
            reject(new Error(errMsg));
          }
          return;
        }

        if (msg.type === 'closed') {
          if (isStale()) return;
          const shouldRetry = !this.intentionalDisconnect;
          this.teardownSocket(false);
          if (shouldRetry) {
            this.scheduleAutoReconnect();
          }
        }
      };

      ws.onerror = () => {
        if (isStale()) {
          if (!settled) {
            settled = true;
            resolve();
          }
          return;
        }
        if (!settled) {
          settled = true;
          this.setState('error', this.activeModel, 'WebSocket connection error');
          reject(new Error('WebSocket connection error'));
        }
      };

      ws.onclose = () => {
        if (isStale()) {
          if (!settled) {
            settled = true;
            resolve();
          }
          return;
        }
        const shouldRetry = !this.intentionalDisconnect && this.state === 'connected';
        if (this.state !== 'disconnected') {
          this.teardownSocket(false);
        }
        if (shouldRetry) {
          this.scheduleAutoReconnect();
        }
        if (!settled) {
          settled = true;
          resolve();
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

  private teardownSocket(sendCloseFrame: boolean) {
    // Immediately invalidate any in-flight callbacks/audio from the previous WebSocket
    this.connSeq++;
    this.mic.stop();
    this.audioPlayer.stopAndFlush();
    this.pendingSpokenQueue.length = 0;
    this.setThinking(false);
    if (this.ws) {
      const oldWs = this.ws;
      this.ws = null;
      oldWs.onopen = null;
      oldWs.onmessage = null;
      oldWs.onerror = null;
      oldWs.onclose = null;
      if (sendCloseFrame && oldWs.readyState === WebSocket.OPEN) {
        try {
          oldWs.send(JSON.stringify({ type: 'close' }));
        } catch {
          // ignore
        }
      }
      try {
        oldWs.close();
      } catch {
        // ignore
      }
    }
    this.setState('disconnected');
  }

  public disconnect(sendCloseFrame = true) {
    this.intentionalDisconnect = true;
    this.clearReconnectTimer();
    this.reconnectAttempts = 0;
    if (sendCloseFrame) {
      this.resumptionHandle = null;
    }
    this.teardownSocket(sendCloseFrame);
  }

  private setState(state: LiveConnectionState, model?: string, error?: string) {
    this.state = state;
    this.callbacks.onStateChange(state, model ?? this.activeModel, error);
  }
}
