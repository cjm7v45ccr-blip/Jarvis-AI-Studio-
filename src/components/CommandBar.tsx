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
    <div className="relative flex w-full max-w-[920px] flex-col gap-2">
      {/* Berto-Style File Attachment Tabs Docked Directly Above the Input */}
      {attachments.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 px-3 py-1.5 animate-in slide-in-from-bottom-2 fade-in duration-200">
          <div className="flex items-center gap-1.5 text-[11px] font-mono font-medium text-[var(--hud-accent)] mr-1">
            <span className="flex h-1.5 w-1.5 rounded-full bg-[var(--hud-accent)] shadow-[0_0_6px_var(--hud-accent)]" />
            <span>Attached ({attachments.length}):</span>
          </div>
          {attachments.map((att) => (
            <div
              key={att.id}
              className="inline-flex items-center gap-2 rounded-xl border border-[var(--hud-accent)]/50 bg-[#0d1420]/95 px-3 py-1.5 text-xs text-[#ebf8ff] shadow-[0_0_16px_var(--hud-accent-soft)] backdrop-blur-md"
            >
              {att.isImage ? (
                <ImageIcon className="h-4 w-4 text-[var(--hud-accent)] shrink-0" />
              ) : (
                <FileText className="h-4 w-4 text-[var(--hud-accent)] shrink-0" />
              )}
              <span className="max-w-[180px] truncate font-semibold text-xs text-white">
                {att.name}
              </span>
              <span className="font-mono text-[10px] text-[#76a5bf]">
                {(att.size / 1024).toFixed(1)} KB
              </span>
              {onRemoveAttachment && (
                <button
                  type="button"
                  onClick={() => onRemoveAttachment(att.id)}
                  className="ml-1 rounded-full p-1 text-[#83a8bd] hover:bg-white/[0.15] hover:text-white cursor-pointer transition-colors"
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
        style={{
          backgroundColor: 'rgba(10, 18, 28, 0.75)',
          backdropFilter: 'blur(16px)',
          WebkitBackdropFilter: 'blur(16px)',
          borderColor: 'var(--hud-accent-soft)',
        }}
        className="relative flex w-full items-center gap-2 rounded-full border px-2.5 py-2 transition-all duration-200 focus-within:border-[var(--hud-accent)]/65 focus-within:shadow-[0_0_24px_var(--hud-accent-soft)]"
      >
        {/* Left circular microphone button */}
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
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-all cursor-pointer ${
            isLiveConnected && !micMuted
              ? 'border-[var(--hud-accent)] bg-[var(--hud-accent)]/20 text-[var(--hud-accent)] shadow-[0_0_16px_var(--hud-accent-glow)]'
              : isLiveConnected && micMuted
                ? 'border-rose-400/60 bg-rose-500/15 text-rose-300'
                : 'border-[var(--hud-accent)]/35 bg-[#08101c] text-[var(--hud-accent)] hover:border-[var(--hud-accent)]/80 hover:bg-[var(--hud-accent)]/15'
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
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#6b8c9e] hover:bg-[var(--hud-accent)]/10 hover:text-[var(--hud-accent)] transition-colors cursor-pointer"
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
        <div className="h-6 w-px shrink-0 bg-[var(--hud-accent)]/15" />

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
          placeholder={isThinking ? 'J.A.R.V.I.S. is synthesizing thoughts…' : placeholder}
          className="min-w-0 flex-1 bg-transparent px-1 text-sm text-[#eef9fb] placeholder:text-[#5f8691] focus:outline-none"
        />

        {/* Animated Thinking Indicator */}
        {isThinking && !isJarvisSpeaking && (
          <div className="flex items-center gap-1.5 rounded-full border border-[var(--hud-accent)]/30 bg-[#0b1320]/90 px-2.5 py-1 text-[11px] font-mono text-[var(--hud-accent)] shadow-sm animate-in fade-in duration-200 shrink-0">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#46e8f6] opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-[#46e8f6]" />
            </span>
            <span className="tracking-tight text-[11px]">Thinking</span>
            <span className="flex items-center gap-0.5">
              <span className="h-1 w-1 rounded-full bg-[#46e8f6] animate-bounce [animation-delay:-0.3s]" />
              <span className="h-1 w-1 rounded-full bg-[#46e8f6] animate-bounce [animation-delay:-0.15s]" />
              <span className="h-1 w-1 rounded-full bg-[#46e8f6] animate-bounce" />
            </span>
          </div>
        )}

        {/* Optional Stop button only while JARVIS is actively speaking */}
        {isJarvisSpeaking && (
          <button
            type="button"
            onClick={onInterrupt}
            title="Stop speaking"
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-rose-500/40 bg-rose-500/15 px-3 text-xs font-medium text-rose-200 transition-colors hover:bg-rose-500/25 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Square className="h-3 w-3" />
            Stop
          </button>
        )}

        {/* Right cyan circular send button */}
        <button
          type="submit"
          data-jarvis-target="send-button"
          disabled={(!value.trim() && attachments.length === 0) || isChatBusy}
          aria-label="Send message"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--hud-accent)] text-[#030810] shadow-[0_0_18px_var(--hud-accent-soft)] transition-all hover:brightness-110 disabled:opacity-40 disabled:shadow-none cursor-pointer"
        >
          <Send className="h-4 w-4 -translate-x-[0.5px] translate-y-[0.5px]" />
        </button>
      </form>
    </div>
  );
}
