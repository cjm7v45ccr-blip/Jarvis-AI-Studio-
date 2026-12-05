// Top-Right Floating 16:9 YouTube Video HUD for J.A.R.V.I.S. (Expandable & Minimizable)
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ExternalLink,
  Maximize2,
  Minimize2,
  Minus,
  Pause,
  Play,
  Send,
  SkipBack,
  SkipForward,
  Sparkles,
  X,
} from 'lucide-react';
import { mediaControl, type MediaState, type MediaTrack } from '../engine/mediaControl';

interface MediaHudProps {
  drawerOpen?: boolean;
  onAnalyzeVideo?: (track: MediaTrack, prompt?: string) => void;
}

export function MediaHud({ drawerOpen = false, onAnalyzeVideo }: MediaHudProps) {
  const [media, setMedia] = useState<MediaState>(mediaControl.getState());
  const [minimized, setMinimized] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const [askInput, setAskInput] = useState('');
  const [dismissedTrackId, setDismissedTrackId] = useState<string | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    return mediaControl.subscribe(setMedia);
  }, []);

  useEffect(() => {
    const handler = (ev: Event) => {
      const action = String((ev as CustomEvent)?.detail?.action || '').toLowerCase();
      if (action === 'fullscreen') {
        setMinimized(false);
        setExpanded(true);
        setFullscreen(true);
      } else if (action === 'expand' || action === 'maximize') {
        setMinimized(false);
        setFullscreen(false);
        setExpanded(true);
      } else if (action === 'minimize') {
        setFullscreen(false);
        setMinimized(true);
      } else if (action === 'restore') {
        setMinimized(false);
        setExpanded(false);
        setFullscreen(false);
      }
    };
    window.addEventListener('jarvis-media-hud-control', handler);
    return () => window.removeEventListener('jarvis-media-hud-control', handler);
  }, []);

  // Automatically restore & expand from minimized when a new YouTube video track loads
  useEffect(() => {
    if (media.currentTrack?.isVideo) {
      setMinimized(false);
      setDismissedTrackId(null);
    }
  }, [media.currentTrack?.id, media.currentTrack?.isVideo]);

  // Sync play/pause & volume with YouTube IFrame
  useEffect(() => {
    const effectiveVol = media.isMuted ? 0 : media.volumePercent;
    const iframe = iframeRef.current;
    if (iframe && iframe.contentWindow) {
      const cmd = media.isPlaying ? 'playVideo' : 'pauseVideo';
      iframe.contentWindow.postMessage(
        JSON.stringify({ event: 'command', func: cmd, args: [] }),
        '*'
      );
      iframe.contentWindow.postMessage(
        JSON.stringify({ event: 'command', func: 'setVolume', args: [effectiveVol] }),
        '*'
      );
    }
  }, [media.isPlaying, media.volumePercent, media.isMuted, media.currentTrack?.id, media.currentTrack?.youtubeVideoId]);

  // Seek YouTube IFrame ONLY when seekVideo() / seek() bumps seekNonce
  useEffect(() => {
    if (!media.seekNonce) return;
    const iframe = iframeRef.current;
    if (iframe && iframe.contentWindow) {
      const sec = Math.max(0, Math.floor(mediaControl.getState().positionMs / 1000));
      iframe.contentWindow.postMessage(
        JSON.stringify({ event: 'command', func: 'seekTo', args: [sec, true] }),
        '*'
      );
      iframe.contentWindow.postMessage(
        JSON.stringify({ event: 'command', func: 'playVideo', args: [] }),
        '*'
      );
    }
  }, [media.seekNonce]);

  const track = media.currentTrack;
  const hasYouTube = Boolean(track?.youtubeVideoId);
  const youtubeEmbedSrc = useMemo(() => {
    if (!track?.youtubeVideoId) return '';
    const cur = mediaControl.getState();
    const originParam =
      typeof window !== 'undefined' ? `&origin=${encodeURIComponent(window.location.origin)}` : '';
    const sec = Math.max(0, Math.floor(cur.positionMs / 1000));
    const startParam = sec > 0 ? `&start=${sec}` : '';
    const autoParam = cur.isPlaying ? 1 : 0;
    return `https://www.youtube-nocookie.com/embed/${track.youtubeVideoId}?autoplay=${autoParam}&controls=1&mute=0&enablejsapi=1&playsinline=1&rel=0&modestbranding=1${startParam}${originParam}`;
  }, [track?.id, track?.youtubeVideoId]);

  if (!track || !track.isVideo || dismissedTrackId === track.id) return null;

  const handleClose = () => {
    mediaControl.pause();
    setDismissedTrackId(track.id);
  };

  return (
    <div
      className={`fixed z-50 transition-all duration-300 ease-out ${
        fullscreen
          ? 'inset-4 flex items-center justify-center bg-black/80 backdrop-blur-md rounded-2xl'
          : `top-4 ${drawerOpen ? 'right-[412px]' : 'right-4'} ${
              minimized
                ? 'w-72 sm:w-80'
                : expanded
                  ? 'w-[92vw] sm:w-[620px]'
                  : 'w-[340px] sm:w-[400px]'
            }`
      }`}
    >
      <div className={`relative overflow-hidden rounded-2xl border border-[#38d9f5]/25 bg-[#060C16]/95 p-3 shadow-2xl shadow-black/70 backdrop-blur-md ${fullscreen ? 'w-full max-w-6xl' : ''}`}>
        {/* Header Bar */}
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/[0.08]">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex items-center gap-0.5 h-3 shrink-0">
              <span className={`w-0.5 bg-[#38d9f5] rounded-full transition-all ${media.isPlaying ? 'h-3 animate-pulse' : 'h-1'}`} />
              <span className={`w-0.5 bg-[#38d9f5] rounded-full transition-all ${media.isPlaying ? 'h-2 animate-bounce' : 'h-1.5'}`} />
              <span className={`w-0.5 bg-[#38d9f5] rounded-full transition-all ${media.isPlaying ? 'h-3.5 animate-pulse' : 'h-1'}`} />
            </div>
            <span className="font-mono text-[10px] font-semibold text-[#38d9f5] tracking-wider truncate">
              {minimized ? track.title : 'YOUTUBE VIDEO HUD'}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {onAnalyzeVideo && !minimized && (
              <button
                type="button"
                onClick={() => setAskOpen((v) => !v)}
                title="Ask J.A.R.V.I.S. about this video"
                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-mono tracking-wider uppercase border transition-colors cursor-pointer ${
                  askOpen
                    ? 'text-slate-950 bg-[#38d9f5] border-[#38d9f5]'
                    : 'text-[#38d9f5] bg-[#38d9f5]/10 border-[#38d9f5]/25 hover:bg-[#38d9f5]/20'
                }`}
              >
                <Sparkles className="h-3 w-3" />
                <span>Ask</span>
              </button>
            )}
            {!minimized && (
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                title={expanded ? 'Restore Size' : 'Expand Video'}
                className="rounded p-1 text-slate-400 hover:bg-white/[0.06] hover:text-[#38d9f5] transition-colors cursor-pointer"
              >
                {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
              </button>
            )}
            <button
              type="button"
              onClick={() => setMinimized((v) => !v)}
              title={minimized ? 'Restore Video HUD' : 'Minimize Video HUD'}
              className="rounded p-1 text-slate-400 hover:bg-white/[0.06] hover:text-[#38d9f5] transition-colors cursor-pointer"
            >
              {minimized ? <ChevronDown className="h-3.5 w-3.5" /> : <Minus className="h-3.5 w-3.5" />}
            </button>
            {track.uri && (
              <a
                href={
                  track.youtubeVideoId
                    ? `https://www.youtube.com/watch?v=${track.youtubeVideoId}`
                    : track.uri
                }
                target="_blank"
                rel="noreferrer"
                title="Open on YouTube"
                className="rounded p-1 text-slate-400 hover:bg-white/[0.06] hover:text-[#38d9f5] transition-colors"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
            <button
              type="button"
              onClick={handleClose}
              title="Close Video HUD"
              className="rounded p-1 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300 transition-colors cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* True 16:9 YouTube Player (stays mounted when minimized so playback never drops) */}
        {hasYouTube ? (
          <div
            className={
              !minimized
                ? 'relative mt-2.5 w-full overflow-hidden rounded-xl border border-white/[0.08] bg-black pt-[56.25%]'
                : 'pointer-events-none absolute -top-4 -left-4 h-1 w-1 opacity-0'
            }
          >
            <iframe
              ref={iframeRef}
              key={track.youtubeVideoId}
              src={youtubeEmbedSrc}
              allow="autoplay; encrypted-media; picture-in-picture"
              allowFullScreen
              title={track.title || 'Jarvis YouTube HUD'}
              onLoad={() => {
                const win = iframeRef.current?.contentWindow;
                if (!win) return;
                win.postMessage(JSON.stringify({ event: 'listening', id: 1 }), '*');
                const cur = mediaControl.getState();
                const effectiveVol = cur.isMuted ? 0 : cur.volumePercent;
                win.postMessage(
                  JSON.stringify({ event: 'command', func: 'setVolume', args: [effectiveVol] }),
                  '*'
                );
                if (cur.positionMs > 0) {
                  const sec = Math.max(0, Math.floor(cur.positionMs / 1000));
                  win.postMessage(
                    JSON.stringify({ event: 'command', func: 'seekTo', args: [sec, true] }),
                    '*'
                  );
                }
                if (cur.isPlaying) {
                  win.postMessage(
                    JSON.stringify({ event: 'command', func: 'playVideo', args: [] }),
                    '*'
                  );
                } else {
                  win.postMessage(
                    JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }),
                    '*'
                  );
                }
              }}
              className={!minimized ? 'absolute inset-0 h-full w-full border-0' : 'h-full w-full border-0'}
            />
          </div>
        ) : !minimized ? (
          <div className="relative mt-2.5 w-full overflow-hidden rounded-xl border border-white/[0.08] bg-[#040810] pt-[56.25%]">
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 p-4 text-center">
              <div className="font-mono text-[11px] text-slate-300">
                Could not resolve an embeddable YouTube video ID for "{track.title}".
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void mediaControl.playYouTubeVideo(track.title)}
                  className="rounded-lg border border-[#38d9f5]/40 bg-[#38d9f5]/15 px-3 py-1.5 text-xs font-medium text-[#7ceeff] hover:bg-[#38d9f5]/25 cursor-pointer"
                >
                  Retry Resolve
                </button>
                <a
                  href={`https://www.youtube.com/results?search_query=${encodeURIComponent(track.title)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-lg border border-white/[0.1] bg-white/[0.05] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-[#38d9f5]/40"
                >
                  Open YouTube Search
                </a>
              </div>
            </div>
          </div>
        ) : null}

        {/* Bottom Track & Playback Controls */}
        {!minimized && (
          <div className="mt-2.5 flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="truncate font-display text-xs font-semibold text-slate-100">{track.title}</div>
              <div className="truncate font-mono text-[10.5px] text-slate-400">{track.artist}</div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => mediaControl.prevTrack()}
                className="rounded p-1.5 text-slate-400 hover:text-white transition-colors cursor-pointer"
              >
                <SkipBack className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => mediaControl.togglePlay()}
                className="rounded-full bg-[#38d9f5] p-1.5 text-slate-950 hover:bg-[#67e4f9] transition-transform hover:scale-105 cursor-pointer"
              >
                {media.isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 fill-current" />}
              </button>
              <button
                type="button"
                onClick={() => mediaControl.nextTrack()}
                className="rounded p-1.5 text-slate-400 hover:text-white transition-colors cursor-pointer"
              >
                <SkipForward className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Inline Gemini-Style Ask Box & Quick Action Pills */}
        {!minimized && askOpen && onAnalyzeVideo && (
          <div className="mt-2.5 pt-2.5 border-t border-white/[0.08] space-y-2">
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: 'Summarize', prompt: 'Summarize this video and give the key takeaways with [M:SS] timestamps.' },
                { label: 'Study Notes', prompt: 'Create structured study notes from this video with key concepts and [M:SS] timestamps.' },
                { label: 'Visual & Pacing', prompt: 'Analyze the visual footage, editing, pacing, and delivery of this video with [M:SS] timestamps.' },
                { label: 'Key Moments', prompt: 'List the key moments and topic transitions in this video with clickable [M:SS] timestamps.' },
              ].map((pill) => (
                <button
                  key={pill.label}
                  type="button"
                  onClick={() => {
                    onAnalyzeVideo(track, pill.prompt);
                    setAskOpen(false);
                  }}
                  className="rounded-md border border-[#38d9f5]/25 bg-[#38d9f5]/10 px-2 py-0.5 font-mono text-[10px] text-[#7ceeff] hover:bg-[#38d9f5]/20 transition-colors cursor-pointer"
                >
                  {pill.label}
                </button>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const q = askInput.trim();
                if (!q) return;
                onAnalyzeVideo(track, q);
                setAskInput('');
                setAskOpen(false);
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="text"
                value={askInput}
                onChange={(e) => setAskInput(e.target.value)}
                placeholder="Ask or find a moment in this video..."
                className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-[#040810] px-2.5 py-1.5 text-[11px] text-slate-100 placeholder:text-slate-500 focus:border-[#38d9f5]/50 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!askInput.trim()}
                title="Ask J.A.R.V.I.S."
                className="rounded-lg bg-[#38d9f5] p-1.5 text-slate-950 hover:bg-[#67e4f9] disabled:opacity-40 transition-colors cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
