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
    <aside className="flex h-full w-96 shrink-0 flex-col border-l border-white/[0.08] bg-[#050911]">
      {/* Audio / Sight Controls Bar */}
      <div className="border-b border-white/[0.08] p-4 pt-14">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-slate-200">
                {isJarvisSpeaking
                  ? 'Speaking'
                  : isThinking
                    ? activityStatus || 'Thinking…'
                    : liveState === 'connected'
                      ? 'Listening'
                      : liveState === 'connecting'
                        ? 'Connecting Live…'
                        : 'Text Fallback Active'}
              </span>
              {isThinking && !isJarvisSpeaking && (
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-sky-400 opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-sky-400" />
                </span>
              )}
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-slate-500">
              {liveState === 'connected' && activeLiveModel
                ? activeLiveModel
                : 'gemini-3.5-flash-lite'}
              {urlMuted ? ' · muted via ?mute=1' : ''}
            </div>
          </div>

          {/* Real AnalyserNode Audio-Level Bars */}
          <div className="flex h-7 items-end gap-1" aria-label="Audio level">
            {audioBars.map((bar, idx) => (
              <div
                key={idx}
                className={`w-1 rounded-sm transition-transform duration-75 ${
                  isJarvisSpeaking ? 'bg-sky-400' : 'bg-slate-500'
                }`}
                style={{
                  height: '26px',
                  transform: `scaleY(${bar.toFixed(2)})`,
                  transformOrigin: 'bottom',
                }}
              />
            ))}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={liveState !== 'connected'}
            onClick={onToggleMicMute}
            title={micMuted ? 'Unmute microphone' : 'Mute microphone'}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-40 whitespace-nowrap ${
              micMuted
                ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                : 'border-slate-800 bg-[#0B0D12] text-slate-300 hover:border-slate-700'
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
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-40 whitespace-nowrap ${
              speakerMuted || urlMuted
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                : 'border-slate-800 bg-[#0B0D12] text-slate-300 hover:border-slate-700'
            }`}
          >
            {speakerMuted || urlMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            {speakerMuted || urlMuted ? 'Muted' : 'Audio'}
          </button>

          <button
            type="button"
            onClick={onToggleScreenShare}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              visionKind === 'screen'
                ? 'border-sky-500 bg-sky-500/20 text-sky-200'
                : 'border-slate-800 bg-[#0B0D12] text-slate-300 hover:border-slate-700'
            }`}
          >
            {visionKind === 'screen' ? <MonitorOff className="h-3.5 w-3.5" /> : <Monitor className="h-3.5 w-3.5" />}
            Screen
          </button>

          <button
            type="button"
            onClick={onToggleWebcam}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              visionKind === 'webcam'
                ? 'border-sky-500 bg-sky-500/20 text-sky-200'
                : 'border-slate-800 bg-[#0B0D12] text-slate-300 hover:border-slate-700'
            }`}
          >
            {visionKind === 'webcam' ? <VideoOff className="h-3.5 w-3.5" /> : <Camera className="h-3.5 w-3.5" />}
            Cam
          </button>

          {isJarvisSpeaking && (
            <button
              type="button"
              onClick={onInterrupt}
              className="inline-flex items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/15 px-2.5 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/25 whitespace-nowrap"
            >
              <Square className="h-3 w-3" />
              Stop
            </button>
          )}
        </div>

        {/* Active Sight Preview + Vision Pre-Check */}
        {visionKind !== 'none' && (
          <div className="mt-3 overflow-hidden rounded-lg border border-slate-800 bg-[#0B0D12]">
            <div className="relative aspect-video w-full bg-black">
              <video
                ref={videoPreviewRef}
                muted
                playsInline
                className="h-full w-full object-contain"
              />
              {lastVisionPrecheck && lastVisionPrecheck.kind !== 'nothing' && (
                <div
                  className="pointer-events-none absolute border border-sky-400/90"
                  style={{
                    left: `${Math.max(0, Math.min(95, lastVisionPrecheck.bbox.x / 10))}%`,
                    top: `${Math.max(0, Math.min(95, lastVisionPrecheck.bbox.y / 10))}%`,
                    width: `${Math.max(5, Math.min(100, lastVisionPrecheck.bbox.w / 10))}%`,
                    height: `${Math.max(5, Math.min(100, lastVisionPrecheck.bbox.h / 10))}%`,
                  }}
                />
              )}
            </div>
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px] text-slate-400">
              <span className="truncate">
                {lastVisionPrecheck
                  ? `${lastVisionPrecheck.kind} · ${lastVisionPrecheck.title}`
                  : `${visionKind === 'screen' ? 'Screen' : 'Webcam'} streaming ~0.85 FPS`}
              </span>
              <button
                type="button"
                onClick={onInspectVisionFrame}
                className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300 whitespace-nowrap"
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
              <div className="flex items-center gap-2 text-[11px] text-slate-500 justify-between">
                <span className={m.role === 'user' ? 'ml-auto font-medium text-slate-400' : 'font-medium text-sky-400'}>
                  {m.role === 'user' ? 'You' : m.role === 'jarvis' ? 'J.A.R.V.I.S.' : 'Engine'}
                </span>
                <span className="font-mono tabular-nums">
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
                        className={`inline-block rounded-lg px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap text-left ${
                          m.role === 'user'
                            ? 'bg-slate-800 text-slate-100'
                            : m.role === 'system'
                              ? 'border border-slate-800/80 bg-[#0B0D12] text-slate-400'
                              : 'border border-slate-800 bg-[#151A26] text-slate-200'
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
                      className="font-mono text-[10px] text-slate-400"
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
                      className="font-mono text-sky-400 underline decoration-sky-500/40 underline-offset-4 hover:text-sky-300"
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
            <div className="inline-block rounded-lg bg-slate-800/70 px-3 py-2 text-xs text-slate-300 italic">
              {liveInputTranscript}
            </div>
          </div>
        )}

        {liveOutputTranscript && (
          <div className="pr-4 text-left">
            <div className="inline-block rounded-lg border border-sky-500/30 bg-[#151A26] px-3 py-2 text-xs text-slate-200">
              {liveOutputTranscript}
            </div>
          </div>
        )}

        {isThinking && !isJarvisSpeaking && !liveOutputTranscript && (
          <div className="pr-4 text-left animate-in fade-in duration-200">
            <div className="inline-flex items-center gap-2 rounded-lg border border-sky-400/30 bg-[#0B1220] px-3 py-2 text-xs text-slate-200 shadow-sm">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-sky-400 opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-sky-400" />
              </span>
              <span className="font-mono text-xs text-[#52CBFF]">{activityStatus || 'Thinking…'}</span>
              <span className="flex items-center gap-1 pl-1">
                <span className="h-1.5 w-1.5 rounded-full bg-sky-400 animate-bounce [animation-delay:-0.3s]" />
                <span className="h-1.5 w-1.5 rounded-full bg-sky-400 animate-bounce [animation-delay:-0.15s]" />
                <span className="h-1.5 w-1.5 rounded-full bg-sky-400 animate-bounce" />
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Typed Message Input (Submitting immediately interrupts JARVIS & clears pendingSpokenQueue) */}
      <form onSubmit={handleSubmit} className="border-t border-white/[0.07] p-3">
        <div className="flex items-center gap-2 rounded-full border border-[#38d9f5]/25 bg-[#060E1B]/90 px-3 py-1.5 shadow-[0_0_20px_rgba(56,217,245,0.06)] focus-within:border-[#38d9f5]/50 transition-colors">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask me anything…"
            className="min-w-0 flex-1 bg-transparent px-1 py-1 text-xs text-slate-100 placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!input.trim() || isChatBusy}
            aria-label="Send message"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#38d9f5]/20 text-[#38d9f5] transition-colors hover:bg-[#38d9f5] hover:text-slate-950 disabled:opacity-40 cursor-pointer"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </div>
      </form>
    </aside>
  );
}
