import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Eye,
  Mic,
  MicOff,
  Monitor,
  MonitorOff,
  Send,
  Square,
  Volume2,
  VolumeX,
  VideoOff,
} from 'lucide-react';
import type {
  ChatMessage,
  LiveConnectionState,
  VaultItem,
  VisionPrecheckResult,
} from '../types/jarvis';
import type { VisionSourceKind } from '../engine/visionCapture';
import type { SmartUIWidget } from '../types/jarvis';
import {
  extractSmartUIWidgets,
  FormattedMessageText,
} from './smart-ui/SmartUIRenderer';
import { SmartUIChip } from './smart-ui/SmartUIChip';

interface AssistantDrawerProps {
  liveState: LiveConnectionState;
  activeLiveModel: string;
  isJarvisSpeaking: boolean;
  micMuted: boolean;
  speakerMuted: boolean;
  urlMuted: boolean;
  visionKind: VisionSourceKind;
  visionStream: MediaStream | null;
  lastVisionPrecheck: VisionPrecheckResult | null;
  messages: ChatMessage[];
  liveInputTranscript: string;
  liveOutputTranscript: string;
  isChatBusy: boolean;
  isThinking?: boolean;
  activityStatus?: string | null;
  vaultItems: VaultItem[];
  getOutputLevel: () => number;
  getInputLevel: () => number;
  onToggleMicMute: () => void;
  onToggleSpeakerMute: () => void;
  onToggleScreenShare: () => void;
  onToggleWebcam: () => void;
  onInspectVisionFrame: () => void;
  onInterrupt: () => void;
  onSubmitTypedMessage: (text: string) => void;
  onOpenSourceItem: (item: VaultItem) => void;
  onWidgetAction?: (action: string, payload: any) => void;
  onOpenWidgetModal?: (widget: SmartUIWidget) => void;
}

export function AssistantDrawer({
  liveState,
  activeLiveModel,
  isJarvisSpeaking,
  micMuted,
  speakerMuted,
  urlMuted,
  visionKind,
  visionStream,
  lastVisionPrecheck,
  messages,
  liveInputTranscript,
  liveOutputTranscript,
  isChatBusy,
  isThinking = false,
  activityStatus = null,
  vaultItems,
  getOutputLevel,
  getInputLevel,
  onToggleMicMute,
  onToggleSpeakerMute,
  onToggleScreenShare,
  onToggleWebcam,
  onInspectVisionFrame,
  onInterrupt,
  onSubmitTypedMessage,
  onOpenSourceItem,
  onWidgetAction,
  onOpenWidgetModal,
}: AssistantDrawerProps) {
  const [input, setInput] = useState('');
  const [audioBars, setAudioBars] = useState<number[]>([0.08, 0.08, 0.08, 0.08, 0.08, 0.08, 0.08, 0.08]);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const videoPreviewRef = useRef<HTMLVideoElement | null>(null);

  // Reactive audio bars driven by real Web Audio AnalyserNode / mic RMS
  useEffect(() => {
    let rafId = 0;
    let lastUpdate = 0;
    const sample = (t: number) => {
      if (t - lastUpdate > 55) {
        lastUpdate = t;
        const level = isJarvisSpeaking ? getOutputLevel() : getInputLevel();
        const next = Array.from({ length: 8 }, (_, idx) => {
          const shape = Math.sin(((idx + 1) / 9) * Math.PI);
          const jitter = 0.72 + ((Math.sin(t * 0.015 + idx * 1.7) + 1) * 0.28);
          return Math.max(0.08, Math.min(1, level * shape * jitter * 1.35));
        });
        setAudioBars(next);
      }
      rafId = requestAnimationFrame(sample);
    };
    rafId = requestAnimationFrame(sample);
    return () => cancelAnimationFrame(rafId);
  }, [isJarvisSpeaking, getOutputLevel, getInputLevel]);

  // Bind live vision MediaStream preview
  useEffect(() => {
    const v = videoPreviewRef.current;
    if (!v) return;
    if (visionStream) {
      v.srcObject = visionStream;
      void v.play().catch(() => {});
    } else {
      v.srcObject = null;
    }
  }, [visionStream]);

  // Auto-scroll transcript
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, liveInputTranscript, liveOutputTranscript]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text) return;
    setInput('');
    onSubmitTypedMessage(text);
  };

  return (
    <aside className="flex h-full w-96 shrink-0 flex-col border-l border-white/[0.07] bg-[#050912]">
      {/* Audio / Sight Controls Bar */}
      <div className="border-b border-white/[0.07] bg-[#060B15]/90 p-4 pt-5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-display text-xs font-semibold text-[#EEF5FD]">
                {isJarvisSpeaking
                  ? 'Speaking'
                  : isThinking
                    ? activityStatus || 'Thinking…'
                    : liveState === 'connected'
                      ? 'Listening'
                      : liveState === 'connecting'
                        ? 'Connecting Live…'
                        : 'Text Mode'}
              </span>
              {isThinking && !isJarvisSpeaking && (
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--hud-accent)] opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-[var(--hud-accent)]" />
                </span>
              )}
            </div>
            <div className="mt-0.5 truncate font-mono text-[10.5px] text-[#6F86A1]">
              {liveState === 'connected' && activeLiveModel
                ? activeLiveModel
                : 'gemini-3.5-flash-lite'}
              {urlMuted ? ' · muted via ?mute=1' : ''}
            </div>
          </div>

          {/* Real AnalyserNode Audio-Level Bars */}
          <div className="flex h-6 items-end gap-1" aria-label="Audio level">
            {audioBars.map((bar, idx) => (
              <div
                key={idx}
                className={`w-1 rounded-full transition-transform duration-75 ${
                  isJarvisSpeaking ? 'bg-[var(--hud-accent)]' : 'bg-[#4E647E]'
                }`}
                style={{
                  height: '24px',
                  transform: `scaleY(${bar.toFixed(2)})`,
                  transformOrigin: 'bottom',
                }}
              />
            ))}
          </div>
        </div>

        <div className="mt-3.5 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={liveState !== 'connected'}
            onClick={onToggleMicMute}
            title={micMuted ? 'Unmute microphone' : 'Mute microphone'}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-40 whitespace-nowrap cursor-pointer ${
              micMuted
                ? 'border-rose-500/35 bg-rose-500/12 text-rose-300'
                : 'border-white/[0.08] bg-white/[0.03] text-[#B8CAE0] hover:border-white/[0.16] hover:text-white'
            }`}
          >
            {micMuted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
            {micMuted ? 'Mic Off' : 'Mic'}
          </button>

          <button
            type="button"
            disabled={urlMuted}
            onClick={onToggleSpeakerMute}
            title={urlMuted ? 'Silenced via ?mute=1' : speakerMuted ? 'Unmute audio output' : 'Mute audio output'}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-40 whitespace-nowrap cursor-pointer ${
              speakerMuted || urlMuted
                ? 'border-amber-500/35 bg-amber-500/12 text-amber-300'
                : 'border-white/[0.08] bg-white/[0.03] text-[#B8CAE0] hover:border-white/[0.16] hover:text-white'
            }`}
          >
            {speakerMuted || urlMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            {speakerMuted || urlMuted ? 'Muted' : 'Audio'}
          </button>

          <button
            type="button"
            onClick={onToggleScreenShare}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              visionKind === 'screen'
                ? 'border-[var(--hud-accent)]/45 bg-[var(--hud-accent)]/15 text-[var(--hud-accent)]'
                : 'border-white/[0.08] bg-white/[0.03] text-[#B8CAE0] hover:border-white/[0.16] hover:text-white'
            }`}
          >
            {visionKind === 'screen' ? <MonitorOff className="h-3.5 w-3.5" /> : <Monitor className="h-3.5 w-3.5" />}
            Screen
          </button>

          <button
            type="button"
            onClick={onToggleWebcam}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              visionKind === 'webcam'
                ? 'border-[var(--hud-accent)]/45 bg-[var(--hud-accent)]/15 text-[var(--hud-accent)]'
                : 'border-white/[0.08] bg-white/[0.03] text-[#B8CAE0] hover:border-white/[0.16] hover:text-white'
            }`}
          >
            {visionKind === 'webcam' ? <VideoOff className="h-3.5 w-3.5" /> : <Camera className="h-3.5 w-3.5" />}
            Cam
          </button>

          {isJarvisSpeaking && (
            <button
              type="button"
              onClick={onInterrupt}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/14 px-2.5 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/24 whitespace-nowrap cursor-pointer"
            >
              <Square className="h-3 w-3" />
              Stop
            </button>
          )}
        </div>

        {/* Active Sight Preview + Vision Pre-Check */}
        {visionKind !== 'none' && (
          <div className="mt-3 overflow-hidden rounded-xl border border-white/[0.08] bg-[#040811]">
            <div className="relative aspect-video w-full bg-black">
              <video
                ref={videoPreviewRef}
                muted
                playsInline
                className="h-full w-full object-contain"
              />
              {lastVisionPrecheck && lastVisionPrecheck.kind !== 'nothing' && (
                <div
                  className="pointer-events-none absolute border border-[var(--hud-accent)]"
                  style={{
                    left: `${Math.max(0, Math.min(95, lastVisionPrecheck.bbox.x / 10))}%`,
                    top: `${Math.max(0, Math.min(95, lastVisionPrecheck.bbox.y / 10))}%`,
                    width: `${Math.max(5, Math.min(100, lastVisionPrecheck.bbox.w / 10))}%`,
                    height: `${Math.max(5, Math.min(100, lastVisionPrecheck.bbox.h / 10))}%`,
                  }}
                />
              )}
            </div>
            <div className="flex items-center justify-between gap-2 px-3 py-2 text-[11px] text-[#8AA2BD]">
              <span className="truncate">
                {lastVisionPrecheck
                  ? `${lastVisionPrecheck.kind} · ${lastVisionPrecheck.title}`
                  : `${visionKind === 'screen' ? 'Screen' : 'Webcam'} streaming ~0.85 FPS`}
              </span>
              <button
                type="button"
                onClick={onInspectVisionFrame}
                className="inline-flex items-center gap-1 text-[var(--hud-accent)] hover:brightness-110 whitespace-nowrap cursor-pointer"
              >
                <Eye className="h-3 w-3" />
                Pre-check
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Conversation Transcript */}
      <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto p-4">
        {messages.map((m) => {
          const sources = (m.sourceIds ?? [])
            .map((id) => vaultItems.find((v) => v.id === id))
            .filter((v): v is VaultItem => Boolean(v));

          return (
            <div
              key={m.id}
              className={`space-y-1.5 ${m.role === 'user' ? 'pl-6 text-right' : 'pr-4 text-left'}`}
            >
              <div className="flex items-center gap-2 text-[11px] text-[#6E85A0] justify-between">
                <span className={m.role === 'user' ? 'ml-auto font-medium text-[#9EB4CC]' : 'font-medium text-[var(--hud-accent)]'}>
                  {m.role === 'user' ? 'You' : m.role === 'jarvis' ? 'J.A.R.V.I.S.' : 'System'}
                </span>
                <span className="font-mono text-[10px] tabular-nums">
                  {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
              {(() => {
                const { cleanText, extractedWidgets } = extractSmartUIWidgets(m.text);
                const allWidgets = [
                  ...(m.uiWidget ? [m.uiWidget] : []),
                  ...extractedWidgets,
                ];

                return (
                  <>
                    {cleanText && (
                      <div
                        className={`inline-block rounded-2xl px-3.5 py-2 text-xs leading-relaxed whitespace-pre-wrap text-left ${
                          m.role === 'user'
                            ? 'border border-white/[0.09] bg-[#0D1729] text-[#EEF5FD]'
                            : m.role === 'system'
                              ? 'border border-white/[0.07] bg-[#060B15] text-[#8EA4BE]'
                              : 'border border-white/[0.08] bg-[#09111F] text-[#DCE8F6]'
                        }`}
                      >
                        <FormattedMessageText text={cleanText} />
                      </div>
                    )}

                    {allWidgets.map((w) => (
                      <SmartUIChip
                        key={w.id}
                        widget={w}
                        onClick={() => onOpenWidgetModal?.(w)}
                      />
                    ))}
                  </>
                );
              })()}

              {m.toolReceipts && m.toolReceipts.length > 0 && (
                <div className="space-y-1 pt-0.5 text-left">
                  {m.toolReceipts.map((r, i) => (
                    <div
                      key={i}
                      className="font-mono text-[10px] text-[#7D94AF]"
                    >
                      <span className={r.ok ? 'text-emerald-400' : 'text-rose-400'}>
                        [{r.ok ? 'ok' : 'err'}]
                      </span>{' '}
                      <span>{r.tool}</span> — <span className="font-sans">{r.summary}</span>
                    </div>
                  ))}
                </div>
              )}

              {sources.length > 0 && (
                <div className="flex flex-wrap gap-x-3 gap-y-1 pt-0.5 text-left text-[11px]">
                  {sources.slice(0, 4).map((src) => (
                    <button
                      key={src.id}
                      type="button"
                      onClick={() => onOpenSourceItem(src)}
                      className="font-mono text-[var(--hud-accent)] underline decoration-current/35 underline-offset-4 hover:brightness-110 cursor-pointer"
                    >
                      {src.path}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}

        {liveInputTranscript && (
          <div className="pl-6 text-right">
            <div className="inline-block rounded-2xl border border-white/[0.08] bg-[#0D1729]/80 px-3.5 py-2 text-xs text-slate-300 italic">
              {liveInputTranscript}
            </div>
          </div>
        )}

        {liveOutputTranscript && (
          <div className="pr-4 text-left">
            <div className="inline-block rounded-2xl border border-[var(--hud-accent)]/25 bg-[#09111F] px-3.5 py-2 text-xs text-[#E4EFFA]">
              {liveOutputTranscript}
            </div>
          </div>
        )}

        {isThinking && !isJarvisSpeaking && !liveOutputTranscript && (
          <div className="pr-4 text-left animate-in fade-in duration-200">
            <div className="inline-flex items-center gap-2 rounded-xl border border-white/[0.08] bg-[#09111F] px-3 py-2 text-xs text-[#DCE8F6]">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--hud-accent)] opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-[var(--hud-accent)]" />
              </span>
              <span className="font-mono text-[11px] text-[var(--hud-accent)]">{activityStatus || 'Thinking…'}</span>
            </div>
          </div>
        )}
      </div>

      {/* Typed Message Input */}
      <form onSubmit={handleSubmit} className="border-t border-white/[0.07] bg-[#060B15]/80 p-3">
        <div className="flex items-center gap-2 rounded-xl border border-white/[0.1] bg-[#080F1C] px-3 py-1.5 focus-within:border-[var(--hud-accent)]/55 transition-colors">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask me anything…"
            className="min-w-0 flex-1 bg-transparent px-1 py-1 text-xs text-[#EEF5FD] placeholder:text-[#68809B] focus:outline-none"
          />
          <button
            type="submit"
            disabled={!input.trim() || isChatBusy}
            aria-label="Send message"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--hud-accent)] text-[#04070D] transition-all hover:brightness-110 disabled:opacity-35 cursor-pointer"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </div>
      </form>
    </aside>
  );
}
