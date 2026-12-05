import { useState, useRef } from 'react';
import { Mic, MicOff, Send, Square, Paperclip, X, FileText, Image as ImageIcon } from 'lucide-react';
import type { LiveConnectionState } from '../types/jarvis';
import { ACCEPTED_UPLOAD_EXTENSIONS } from '../vault/fileProcessor';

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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = value.trim();
    if (!text && attachments.length === 0) return;
    setValue('');
    onSubmit(text, attachments);
  };

  const isLiveConnected = liveState === 'connected';

  return (
    <div className="relative flex w-full max-w-[820px] flex-col gap-2">
      {/* File Attachment Chips Docked Above the Input */}
      {attachments.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 px-2 py-1 animate-in slide-in-from-bottom-2 fade-in duration-200">
          <div className="flex items-center gap-1.5 text-[11px] font-mono text-[#89A2BE] mr-0.5">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--hud-accent)]" />
            <span>Attached ({attachments.length})</span>
          </div>
          {attachments.map((att) => (
            <div
              key={att.id}
              className="inline-flex items-center gap-2 rounded-xl border border-white/[0.11] bg-[#0A1322]/92 px-2.5 py-1.5 text-xs text-[#E8F2FC] backdrop-blur-md shadow-md"
            >
              {att.isImage ? (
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
        className="jarvis-input-glow relative flex w-full items-center gap-2 rounded-2xl border border-white/[0.1] bg-[#080F1C]/86 backdrop-blur-2xl px-2.5 py-2 transition-all duration-200 hover:border-white/[0.16] focus-within:border-[var(--hud-accent)]/55 focus-within:bg-[#0A1322]/92"
      >
        {/* Left microphone button */}
        <button
          type="button"
          data-jarvis-target="voice-mic"
          onClick={onToggleVoiceOrMic}
          title={
            isLiveConnected
              ? micMuted
                ? 'Unmute microphone'
                : 'Mute microphone'
              : 'Connect Gemini Live voice'
          }
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-all cursor-pointer ${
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
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[#7F96B0] hover:bg-white/[0.06] hover:text-[#E5F0FA] transition-colors cursor-pointer"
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
        <div className="h-5 w-px shrink-0 bg-white/[0.08]" />

        {/* Center prompt input with Paste Support */}
        <input
          type="text"
          data-jarvis-target="command-input"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onPaste={(e) => {
            const files = e.clipboardData?.files;
            if (files && files.length > 0 && onAddAttachments) {
              e.preventDefault();
              onAddAttachments(files);
            }
          }}
          placeholder={isThinking ? 'J.A.R.V.I.S. is thinking…' : placeholder}
          className="min-w-0 flex-1 bg-transparent px-1.5 text-[14px] text-[#F0F6FD] placeholder:text-[#6B819B] focus:outline-none"
        />

        {/* Calm Thinking Indicator */}
        {isThinking && !isJarvisSpeaking && (
          <div className="flex items-center gap-2 px-2.5 py-1 text-[11.5px] font-mono text-[var(--hud-accent)] animate-in fade-in duration-200 shrink-0">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--hud-accent)] opacity-70" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-[var(--hud-accent)]" />
            </span>
            <span>Thinking…</span>
          </div>
        )}

        {/* Stop button while speaking */}
        {isJarvisSpeaking && (
          <button
            type="button"
            onClick={onInterrupt}
            title="Stop speaking"
            className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/14 px-3 text-xs font-medium text-rose-200 transition-colors hover:bg-rose-500/24 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Square className="h-3 w-3" />
            Stop
          </button>
        )}

        {/* Primary send button */}
        <button
          type="submit"
          data-jarvis-target="send-button"
          disabled={(!value.trim() && attachments.length === 0) || isChatBusy}
          aria-label="Send message"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--hud-accent)] text-[#04070D] shadow-[0_0_16px_var(--hud-accent-soft)] transition-all hover:brightness-110 disabled:opacity-35 disabled:shadow-none cursor-pointer"
        >
          <Send className="h-4 w-4 -translate-x-[0.5px] translate-y-[0.5px]" />
        </button>
      </form>
    </div>
  );
}
