import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Send, Square, Paperclip, X, FileText, Image as ImageIcon } from 'lucide-react';
import type { LiveConnectionState } from '../types/jarvis';
import { soundFx } from '../engine/soundFx';

export interface PromptAttachment {
  id: string;
  name: string;
  size: number;
  type: string;
  content: string;
  isImage?: boolean;
  previewUrl?: string;
}

interface CommandBarProps {
  liveState: LiveConnectionState;
  isJarvisSpeaking: boolean;
  micMuted: boolean;
  isChatBusy: boolean;
  isThinking?: boolean;
  personaLabel?: string;
  onToggleVoiceOrMic: () => void;
  onInterrupt: () => void;
  onSubmit: (text: string, attachments?: PromptAttachment[]) => void;
  placeholder?: string;
  attachments?: PromptAttachment[];
  onRemoveAttachment?: (id: string) => void;
  onAddAttachments?: (files: FileList | File[]) => void;
}

export function CommandBar({
  liveState,
  isJarvisSpeaking,
  micMuted,
  isChatBusy,
  isThinking = false,
  personaLabel,
  onToggleVoiceOrMic,
  onInterrupt,
  onSubmit,
  placeholder = 'Ask me anything...',
  attachments = [],
  onRemoveAttachment,
  onAddAttachments,
}: CommandBarProps) {
  const [value, setValue] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, [value]);

  const submitCurrent = () => {
    const text = value.trim();
    if ((!text && attachments.length === 0) || isChatBusy) return;
    soundFx.play('hud_click');
    setValue('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
    onSubmit(text, attachments);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitCurrent();
  };

  const isLiveConnected = liveState === 'connected';
  const canSend = Boolean(value.trim() || attachments.length > 0) && !isChatBusy;

  return (
    <div className="relative flex w-full max-w-[820px] flex-col gap-2">
      {/* File Attachment Chips Docked Above the Input */}
      {attachments.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 px-1.5 py-1 animate-in slide-in-from-bottom-2 fade-in duration-200">
          <div className="flex items-center gap-1.5 text-[11px] font-mono text-[#89A2BE] mr-0.5 tabular-nums">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--hud-accent)]" />
            <span>Attached ({attachments.length})</span>
          </div>
          {attachments.map((att) => (
            <div
              key={att.id}
              className="inline-flex items-center gap-2 rounded-xl border border-white/[0.11] bg-[#0A1322]/92 px-2 py-1.5 text-xs text-[#E8F2FC] backdrop-blur-md shadow-md"
            >
              {att.isImage && att.previewUrl ? (
                <img
                  src={att.previewUrl}
                  alt={att.name}
                  className="h-6 w-6 rounded-md object-cover border border-white/[0.12] shrink-0"
                />
              ) : att.isImage ? (
                <ImageIcon className="h-3.5 w-3.5 text-[var(--hud-accent)] shrink-0" />
              ) : (
                <FileText className="h-3.5 w-3.5 text-[var(--hud-accent)] shrink-0" />
              )}
              <span className="max-w-[170px] truncate font-medium text-xs text-[#F0F6FD]">
                {att.name}
              </span>
              <span className="font-mono text-[10px] text-[#7A94B0] tabular-nums">
                {(att.size / 1024).toFixed(1)} KB
              </span>
              {onRemoveAttachment && (
                <button
                  type="button"
                  onClick={() => onRemoveAttachment(att.id)}
                  className="ml-0.5 rounded-md p-0.5 text-[#83A1BE] hover:bg-white/[0.1] hover:text-white cursor-pointer transition-colors"
                  title="Remove attachment"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Main Command Input Capsule */}
      <form
        onSubmit={handleSubmit}
        className="group/composer jarvis-input-glow relative flex w-full items-end gap-2 overflow-hidden rounded-2xl border border-white/[0.1] bg-[#080F1C]/88 backdrop-blur-2xl px-2.5 py-2 transition-all duration-200 hover:border-white/[0.17] focus-within:border-[var(--hud-accent)]/60 focus-within:bg-[#0A1322]/94 focus-within:shadow-[0_0_0_1px_var(--hud-accent-soft),0_22px_52px_-16px_rgba(0,0,0,0.88)]"
      >
        {/* Subtle top specular hairline on focus */}
        <div
          aria-hidden="true"
          className="jarvis-specular pointer-events-none absolute inset-x-4 top-0 h-px opacity-0 transition-opacity duration-200 group-focus-within/composer:opacity-80"
        />

        {/* Left microphone button */}
        <button
          type="button"
          data-jarvis-target="voice-mic"
          onClick={() => {
            soundFx.play('hud_click');
            onToggleVoiceOrMic();
          }}
          title={
            isLiveConnected
              ? micMuted
                ? 'Unmute microphone'
                : 'Mute microphone'
              : 'Connect Gemini Live voice'
          }
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-all active:scale-95 cursor-pointer ${
            isLiveConnected && !micMuted
              ? 'border-[var(--hud-accent)]/60 bg-[var(--hud-accent)]/18 text-[var(--hud-accent)] shadow-[0_0_16px_var(--hud-accent-soft)]'
              : isLiveConnected && micMuted
                ? 'border-rose-400/50 bg-rose-500/14 text-rose-300'
                : 'border-white/[0.08] bg-white/[0.03] text-[#9EB4CC] hover:border-[var(--hud-accent)]/45 hover:bg-[var(--hud-accent)]/10 hover:text-[var(--hud-accent)]'
          }`}
        >
          {isLiveConnected && micMuted ? (
            <MicOff className="h-4 w-4" />
          ) : (
            <Mic className="h-4 w-4" />
          )}
        </button>

        {/* Paperclip File Upload Button */}
        {onAddAttachments && (
          <>
            <button
              type="button"
              data-jarvis-target="attach-files"
              onClick={() => fileInputRef.current?.click()}
              title="Attach files (.pdf, .csv, .py, images, code, docs)"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[#7F96B0] hover:bg-white/[0.06] hover:text-[#E5F0FA] active:scale-95 transition-all cursor-pointer"
            >
              <Paperclip className="h-4 w-4" />
            </button>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  onAddAttachments(e.target.files);
                  e.target.value = '';
                }
              }}
              className="hidden"
            />
          </>
        )}

        {/* Hairline divider */}
        <div className="mb-2 h-5 w-px shrink-0 bg-white/[0.08]" />

        {/* Auto-Resizing Multi-Line Prompt Composer with Paste Support */}
        <textarea
          ref={textareaRef}
          rows={1}
          data-jarvis-target="command-input"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submitCurrent();
            }
          }}
          onPaste={(e) => {
            const files = e.clipboardData?.files;
            if (files && files.length > 0 && onAddAttachments) {
              e.preventDefault();
              onAddAttachments(files);
            }
          }}
          placeholder={
            isThinking
              ? `${personaLabel || 'Assistant'} is thinking…`
              : placeholder
          }
          className="min-w-0 flex-1 resize-none bg-transparent px-1.5 py-[7px] text-[14px] leading-[1.45] text-[#F0F6FD] placeholder:text-[#6B819B] focus:outline-none max-h-[132px] overflow-y-auto"
        />

        {/* Calm Thinking Indicator */}
        {isThinking && !isJarvisSpeaking && (
          <div className="mb-1 flex items-center gap-2 px-2 py-1 text-[11.5px] font-mono text-[var(--hud-accent)] animate-in fade-in duration-200 shrink-0">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--hud-accent)] opacity-70" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-[var(--hud-accent)]" />
            </span>
            <span>Thinking…</span>
          </div>
        )}

        {/* Quiet Shortcut Hint when Idle */}
        {!value && !isThinking && !isJarvisSpeaking && (
          <span
            className="hidden sm:inline-flex mb-2 items-center gap-1 pr-1 font-mono text-[10px] text-[#5B728C] select-none shrink-0"
            title="Press Shift+Enter for a new line"
          >
            <span>⇧↵ newline</span>
          </span>
        )}

        {/* Stop button while speaking */}
        {isJarvisSpeaking && (
          <button
            type="button"
            onClick={() => {
              soundFx.play('hud_click');
              onInterrupt();
            }}
            title="Stop speaking"
            className="mb-0.5 inline-flex h-8 items-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/14 px-3 text-xs font-medium text-rose-200 transition-all hover:bg-rose-500/24 active:scale-95 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Square className="h-3 w-3" />
            Stop
          </button>
        )}

        {/* Primary send button */}
        <button
          type="submit"
          data-jarvis-target="send-button"
          disabled={!canSend}
          aria-label="Send message"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--hud-accent)] text-[#04070D] shadow-[0_0_16px_var(--hud-accent-soft)] transition-all hover:brightness-110 active:scale-95 disabled:opacity-30 disabled:shadow-none cursor-pointer"
        >
          <Send className="h-4 w-4 -translate-x-[0.5px] translate-y-[0.5px]" />
        </button>
      </form>
    </div>
  );
}
