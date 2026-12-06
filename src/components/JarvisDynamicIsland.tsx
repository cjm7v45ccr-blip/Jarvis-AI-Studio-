// J.A.R.V.I.S. Unified Audio Matrix & Dynamic Island (Merged with Top Orb)
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { LiveConnectionState } from '../types/jarvis';
import { JarvisRing } from './JarvisRing';
import { JarvisMusicVisualizerPill } from './JarvisMusicVisualizerPill';
import { mediaControl, type MediaState, type Playlist } from '../engine/mediaControl';
import { getHudTheme, type HudPersona } from '../engine/hudTheme';

interface JarvisDynamicIslandProps {
  size?: 'sm' | 'lg';
  liveState: LiveConnectionState;
  isSpeaking: boolean;
  isThinking: boolean;
  persona?: HudPersona;
  getOutputLevel: () => number;
  getInputLevel: () => number;
  onRingClick: () => void;
  title?: string;
  isHeroMode?: boolean; // when true (empty home screen), keep larger orb centered
  isTopPosition?: boolean; // dynamic island is ONLY shown when orb is in top position
  onOpenPlaylistVault?: (playlistId?: string) => void;
}

function formatTime(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

// Silky smooth fluid easing curves (Apple / Stark HUD spring-like cubic curves)
function fluidEaseOut(t: number): number {
  return 1 - Math.pow(1 - t, 4);
}

function fluidEaseInOut(t: number): number {
  return t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2;
}

export function JarvisDynamicIsland({
  size = 'sm',
  liveState,
  isSpeaking,
  isThinking,
  persona = 'jarvis',
  getOutputLevel,
  getInputLevel,
  onRingClick,
  title,
  isHeroMode = false,
  isTopPosition = false,
  onOpenPlaylistVault,
}: JarvisDynamicIslandProps) {
  const [media, setMedia] = useState<MediaState>(mediaControl.getState());
  const [playlists, setPlaylists] = useState<Playlist[]>(mediaControl.getPlaylists());
  const [isOpen, setIsOpen] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [playlistOpen, setPlaylistOpen] = useState(false);
  const [addFormOpen, setAddFormOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newArtist, setNewArtist] = useState('');
  const [editingPlaylistId, setEditingPlaylistId] = useState<string | null>(null);
  const [editPlaylistName, setEditPlaylistName] = useState('');
  const [creatingPlaylist, setCreatingPlaylist] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [isDraggingScrub, setIsDraggingScrub] = useState(false);
  const [dragProgressRatio, setDragProgressRatio] = useState<number | null>(null);

  const hoverTimeoutRef = useRef<number | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const scrubberHitRef = useRef<HTMLDivElement | null>(null);

  // Materialization Animation DOM Refs
  const cardRef = useRef<HTMLDivElement | null>(null);
  const shadowClipRef = useRef<HTMLDivElement | null>(null);
  const staticBorderRef = useRef<HTMLDivElement | null>(null);
  const perimeterSvgRef = useRef<SVGSVGElement | null>(null);
  const pTopLRef = useRef<SVGPathElement | null>(null);
  const pTopRRef = useRef<SVGPathElement | null>(null);
  const pSideLRef = useRef<SVGPathElement | null>(null);
  const pSideRRef = useRef<SVGPathElement | null>(null);
  const pBotLRef = useRef<SVGPathElement | null>(null);
  const pBotRRef = useRef<SVGPathElement | null>(null);
  const scanBeamRef = useRef<HTMLDivElement | null>(null);
  const animRafRef = useRef<number | null>(null);

  useEffect(() => {
    const unsubMedia = mediaControl.subscribe(setMedia);
    const unsubPlaylists = mediaControl.subscribePlaylists(setPlaylists);

    const onMessage = (ev: MessageEvent) => {
      if (
        typeof ev.origin !== 'string' ||
        (!ev.origin.includes('youtube.com') && !ev.origin.includes('youtube-nocookie.com'))
      ) {
        return;
      }
      try {
        const data = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data;
        if (data?.event === 'infoDelivery' && data.info) {
          const posMs = typeof data.info.currentTime === 'number' ? data.info.currentTime * 1000 : undefined;
          const durMs = typeof data.info.duration === 'number' ? data.info.duration * 1000 : undefined;
          if (posMs !== undefined || durMs !== undefined) {
            mediaControl.syncPlaybackTelemetry(posMs, durMs);
          }
          if (data.info.playerState === 0) {
            void mediaControl.nextTrack();
          }
        }
      } catch {}
    };
    window.addEventListener('message', onMessage);

    return () => {
      unsubMedia();
      unsubPlaylists();
      window.removeEventListener('message', onMessage);
      if (animRafRef.current !== null) {
        cancelAnimationFrame(animRafRef.current);
      }
    };
  }, []);

  // Sync YouTube iframe & audio element with state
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

    const audio = audioRef.current;
    if (audio) {
      audio.volume = effectiveVol / 100;
      if (media.isPlaying) {
        void audio.play().catch(() => {});
      } else {
        audio.pause();
      }
    }
  }, [media.isPlaying, media.volumePercent, media.isMuted, media.currentTrack?.id, media.currentTrack?.youtubeVideoId]);

  // Seek hidden audio YouTube iframe / audio element when seekNonce bumps
  useEffect(() => {
    if (!media.seekNonce || media.currentTrack?.isVideo) return;
    const sec = Math.max(0, Math.floor(mediaControl.getState().positionMs / 1000));
    const iframe = iframeRef.current;
    if (iframe && iframe.contentWindow) {
      iframe.contentWindow.postMessage(
        JSON.stringify({ event: 'command', func: 'seekTo', args: [sec, true] }),
        '*'
      );
      if (media.isPlaying) {
        iframe.contentWindow.postMessage(
          JSON.stringify({ event: 'command', func: 'playVideo', args: [] }),
          '*'
        );
      }
    }
    const audio = audioRef.current;
    if (audio) {
      audio.currentTime = sec;
    }
  }, [media.seekNonce, media.currentTrack?.isVideo, media.isPlaying]);

  const track = media.currentTrack;
  const hasActiveMedia = Boolean(track);

  // =======================================================================
  // TRUE TOP-TO-BOTTOM MATERIALIZATION SCAN-BEAM ANIMATION ENGINE
  // =======================================================================
  const cancelAnim = () => {
    if (animRafRef.current !== null) {
      cancelAnimationFrame(animRafRef.current);
      animRafRef.current = null;
    }
  };

  const runMaterialization = (direction: 'in' | 'out') => {
    cancelAnim();
    const isOpening = direction === 'in';

    const card = cardRef.current;
    const shadowClip = shadowClipRef.current;
    const staticBorder = staticBorderRef.current;
    const svg = perimeterSvgRef.current;
    const beam = scanBeamRef.current;
    const pTL = pTopLRef.current;
    const pTR = pTopRRef.current;
    const pSL = pSideLRef.current;
    const pSR = pSideRRef.current;
    const pBL = pBotLRef.current;
    const pBR = pBotRRef.current;

    if (!card || !shadowClip || !staticBorder || !svg || !beam || !pTL || !pTR || !pSL || !pSR || !pBL || !pBR) {
      return;
    }

    const rect = card.getBoundingClientRect();
    const w = Math.max(240, Math.round(rect.width));
    const h = Math.max(120, Math.round(rect.height));
    const r = 16;
    const o = 0.65;
    const mx = w / 2;

    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);

    pTL.setAttribute('d', `M ${mx} ${o} L ${r} ${o} Q ${o} ${o} ${o} ${r}`);
    pTR.setAttribute('d', `M ${mx} ${o} L ${w - r} ${o} Q ${w - o} ${o} ${w - o} ${r}`);
    pSL.setAttribute('d', `M ${o} ${r} L ${o} ${h - r}`);
    pSR.setAttribute('d', `M ${w - o} ${r} L ${w - o} ${h - r}`);
    pBL.setAttribute('d', `M ${o} ${h - r} Q ${o} ${h - o} ${r} ${h - o} L ${mx} ${h - o}`);
    pBR.setAttribute('d', `M ${w - o} ${h - r} Q ${w - o} ${h - o} ${w - r} ${h - o} L ${mx} ${h - o}`);

    const topLen = pTL.getTotalLength();
    const sideLen = pSL.getTotalLength();
    const botLen = pBL.getTotalLength();

    [pTL, pTR].forEach((p) => { p.style.strokeDasharray = `${topLen}`; });
    [pSL, pSR].forEach((p) => { p.style.strokeDasharray = `${sideLen}`; });
    [pBL, pBR].forEach((p) => { p.style.strokeDasharray = `${botLen}`; });

    const setPerimeterProgress = (topP: number, sideP: number, botP: number, opacity: number) => {
      const tOff = topLen * (1 - topP);
      const sOff = sideLen * (1 - sideP);
      const bOff = botLen * (1 - botP);

      pTL.style.strokeDashoffset = `${tOff}`;
      pTR.style.strokeDashoffset = `${tOff}`;
      pSL.style.strokeDashoffset = `${sOff}`;
      pSR.style.strokeDashoffset = `${sOff}`;
      pBL.style.strokeDashoffset = `${bOff}`;
      pBR.style.strokeDashoffset = `${bOff}`;
      svg.style.opacity = `${opacity}`;
    };

    const totalDuration = isOpening ? 440 : 300;
    const P1_END = 0.16;
    const P2_END = 0.86;

    if (isOpening) {
      card.style.clipPath = 'inset(0 0 100% 0)';
      card.style.opacity = '0';
      card.style.transform = 'translate3d(0, -6px, 0) scale(0.97)';
      shadowClip.style.clipPath = 'inset(-48px -48px 100% -48px)';
      staticBorder.style.opacity = '0';
      beam.style.opacity = '1';
      beam.style.width = '0%';
      beam.style.transform = 'translate3d(-50%, 0px, 0)';
      setPerimeterProgress(0, 0, 0, 1);
    } else {
      staticBorder.style.opacity = '0';
    }

    const startTime = performance.now();

    const step = (now: number) => {
      const rawT = Math.min(1, Math.max(0, (now - startTime) / totalDuration));
      const timeline = isOpening ? rawT : 1 - rawT;

      if (timeline <= P1_END) {
        // Phase 1 (0% – 16%): Symmetrical top cyan beam strike
        const p1 = fluidEaseOut(timeline / P1_END);
        card.style.clipPath = 'inset(0 0 100% 0)';
        card.style.opacity = `${(p1 * 0.25).toFixed(3)}`;
        card.style.transform = `translate3d(0, ${(-6 * (1 - p1)).toFixed(2)}px, 0) scale(${(0.97 + p1 * 0.01).toFixed(4)})`;
        shadowClip.style.clipPath = 'inset(-48px -48px 100% -48px)';

        beam.style.width = `${(p1 * 100).toFixed(2)}%`;
        beam.style.transform = 'translate3d(-50%, 0px, 0)';
        beam.style.opacity = `${Math.min(1, 0.35 + p1 * 0.65).toFixed(3)}`;

        setPerimeterProgress(p1, 0, 0, Math.min(1, 0.4 + p1 * 0.6));
      } else if (timeline <= P2_END) {
        // Phase 2 (16% – 86%): Downward scan beam in 1:1 lockstep with clip-path & borders
        const rawScan = (timeline - P1_END) / (P2_END - P1_END);
        const scanP = fluidEaseInOut(rawScan);
        const yPx = scanP * h;
        const bottomClipPct = (1 - scanP) * 100;

        card.style.clipPath = `inset(0 0 ${bottomClipPct.toFixed(3)}% 0)`;
        card.style.opacity = `${Math.min(1, 0.25 + scanP * 0.75).toFixed(3)}`;
        card.style.transform = `translate3d(0, 0, 0) scale(${(0.98 + scanP * 0.02).toFixed(4)})`;
        shadowClip.style.clipPath = `inset(-48px -48px ${bottomClipPct.toFixed(3)}% -48px)`;

        beam.style.width = '100%';
        beam.style.transform = `translate3d(-50%, ${yPx.toFixed(2)}px, 0)`;
        beam.style.opacity = '1';

        const rFrac = Math.min(0.16, 16 / h);
        const sideP = Math.max(0, Math.min(1, (scanP - rFrac * 0.45) / (1 - rFrac * 0.9)));
        setPerimeterProgress(1, sideP, 0, 1);
      } else {
        // Phase 3 (86% – 100%): Bottom corners zip closed & beam fades
        const p3 = fluidEaseOut((timeline - P2_END) / (1 - P2_END));
        card.style.clipPath = 'inset(0 0 0% 0)';
        card.style.opacity = '1';
        card.style.transform = 'translate3d(0, 0, 0) scale(1)';
        shadowClip.style.clipPath = 'inset(-48px -48px -48px -48px)';

        beam.style.transform = `translate3d(-50%, ${h.toFixed(2)}px, 0)`;
        beam.style.width = `${(100 - p3 * 18).toFixed(2)}%`;
        beam.style.opacity = `${Math.max(0, 1 - p3).toFixed(3)}`;

        setPerimeterProgress(1, 1, p3, Math.max(0, 1 - p3 * 0.72));
      }

      if (rawT < 1) {
        animRafRef.current = requestAnimationFrame(step);
      } else {
        animRafRef.current = null;
        if (isOpening) {
          card.style.clipPath = 'none';
          card.style.opacity = '1';
          card.style.transform = 'translate3d(0, 0, 0) scale(1)';
          shadowClip.style.clipPath = 'none';
          staticBorder.style.opacity = '1';
          svg.style.opacity = '0';
          beam.style.opacity = '0';
          beam.style.width = '0%';
        } else {
          setIsOpen(false);
          card.style.opacity = '0';
          beam.style.opacity = '0';
          svg.style.opacity = '0';
        }
      }
    };

    animRafRef.current = requestAnimationFrame(step);
  };

  const handleOrbMouseEnter = () => {
    if (hoverTimeoutRef.current !== null) {
      clearTimeout(hoverTimeoutRef.current);
      hoverTimeoutRef.current = null;
    }
    if (!isOpen) {
      if (cardRef.current) {
        cardRef.current.style.clipPath = 'inset(0 0 100% 0)';
        cardRef.current.style.opacity = '0';
      }
      setIsOpen(true);
      requestAnimationFrame(() => {
        runMaterialization('in');
      });
    }
  };

  const handleCardMouseLeave = () => {
    if (isDraggingScrub || playlistOpen) return;
    hoverTimeoutRef.current = window.setTimeout(() => {
      runMaterialization('out');
    }, 240);
  };

  const handleCardMouseEnter = () => {
    if (hoverTimeoutRef.current !== null) {
      clearTimeout(hoverTimeoutRef.current);
      hoverTimeoutRef.current = null;
    }
  };

  // Scrubber calculation
  const totalSeconds = track ? Math.max(1, track.durationMs / 1000) : 198;
  const currentSeconds = dragProgressRatio !== null
    ? dragProgressRatio * totalSeconds
    : media.positionMs / 1000;
  const progressPct = Math.max(0, Math.min(100, (currentSeconds / totalSeconds) * 100));

  const seekFromClientX = (clientX: number) => {
    if (!scrubberHitRef.current || !track) return;
    const rect = scrubberHitRef.current.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    setDragProgressRatio(ratio);
  };

  const commitSeek = (ratio: number) => {
    if (!track) return;
    const targetMs = ratio * track.durationMs;
    mediaControl.seek(targetMs);

    const iframe = iframeRef.current;
    if (iframe && iframe.contentWindow) {
      iframe.contentWindow.postMessage(
        JSON.stringify({ event: 'command', func: 'seekTo', args: [targetMs / 1000, true] }),
        '*'
      );
    }
    const audio = audioRef.current;
    if (audio) {
      audio.currentTime = targetMs / 1000;
    }
    setDragProgressRatio(null);
  };

  const handleScrubberMouseDown = (e: React.MouseEvent) => {
    setIsDraggingScrub(true);
    seekFromClientX(e.clientX);

    const onMouseMove = (moveEvt: MouseEvent) => {
      seekFromClientX(moveEvt.clientX);
    };

    const onMouseUp = (upEvt: MouseEvent) => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      setIsDraggingScrub(false);

      if (scrubberHitRef.current && track) {
        const rect = scrubberHitRef.current.getBoundingClientRect();
        const ratio = Math.max(0, Math.min(1, (upEvt.clientX - rect.left) / rect.width));
        commitSeek(ratio);
      }
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  const handleQuickAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    const query = newArtist.trim() ? `${newTitle.trim()} ${newArtist.trim()}` : newTitle.trim();
    const activePl = media.activePlaylistId || playlists[0]?.id || 'Stark Workshop Acoustics';
    await mediaControl.addSearchToPlaylist(activePl, query);
    setNewTitle('');
    setNewArtist('');
    setAddFormOpen(false);
  };

  const hiddenYtSrc = useMemo(() => {
    if (!track?.youtubeVideoId || track.isVideo) return '';
    const cur = mediaControl.getState();
    const startSec = Math.max(0, Math.floor(cur.positionMs / 1000));
    const startParam = startSec > 0 ? `&start=${startSec}` : '';
    const originParam = typeof window !== 'undefined' ? `&origin=${encodeURIComponent(window.location.origin)}` : '';
    return `https://www.youtube-nocookie.com/embed/${track.youtubeVideoId}?autoplay=${cur.isPlaying ? 1 : 0}&enablejsapi=1&playsinline=1${startParam}${originParam}`;
  }, [track?.id, track?.youtubeVideoId, track?.isVideo]);

  // Hidden audio background streams (keeps audio running across tabs uninterrupted; videos render in top-right MediaHud)
  const audioStreamNodes = track?.isVideo ? null : (
    <>
      {track?.youtubeVideoId ? (
        <iframe
          ref={iframeRef}
          key={track.youtubeVideoId}
          src={hiddenYtSrc}
          allow="autoplay; encrypted-media"
          title="Jarvis Audio Stream"
          onLoad={() => {
            const win = iframeRef.current?.contentWindow;
            if (!win) return;
            win.postMessage(JSON.stringify({ event: 'listening', id: 1 }), '*');
            const cur = mediaControl.getState();
            const effectiveVol = cur.isMuted ? 0 : cur.volumePercent;
            win.postMessage(JSON.stringify({ event: 'command', func: 'setVolume', args: [effectiveVol] }), '*');
            if (cur.positionMs > 0) {
              win.postMessage(
                JSON.stringify({ event: 'command', func: 'seekTo', args: [Math.floor(cur.positionMs / 1000), true] }),
                '*'
              );
            }
            win.postMessage(
              JSON.stringify({ event: 'command', func: cur.isPlaying ? 'playVideo' : 'pauseVideo', args: [] }),
              '*'
            );
          }}
          className="pointer-events-none absolute -top-4 -left-4 h-1 w-1 opacity-0"
        />
      ) : track?.previewUrl ? (
        <audio
          ref={audioRef}
          key={track.previewUrl}
          src={track.previewUrl}
          autoPlay={false}
          onLoadedMetadata={(e) => {
            const dur = e.currentTarget.duration;
            if (Number.isFinite(dur) && dur > 0) {
              mediaControl.syncPlaybackTelemetry(0, dur * 1000);
            }
          }}
          onTimeUpdate={(e) => {
            const cur = e.currentTarget.currentTime;
            const dur = e.currentTarget.duration;
            mediaControl.syncPlaybackTelemetry(
              Number.isFinite(cur) ? cur * 1000 : undefined,
              Number.isFinite(dur) && dur > 0 ? dur * 1000 : undefined
            );
          }}
          className="hidden"
        />
      ) : null}
    </>
  );

  // If in Hero mode (empty home screen), keep large centered orb with clean transparent background
  if (isHeroMode) {
    const heroTheme = getHudTheme(persona);
    return (
      <div className="relative flex flex-col items-center justify-center bg-transparent select-none">
        {audioStreamNodes}
        <div className="relative flex items-center justify-center">
          <JarvisRing
            size="lg"
            liveState={liveState}
            isSpeaking={isSpeaking}
            isThinking={isThinking}
            persona={persona}
            getOutputLevel={getOutputLevel}
            getInputLevel={getInputLevel}
            onClick={onRingClick}
            title={title}
          />
        </div>

        {/* Hero Greeting Wordmark */}
        <div className="flex flex-col items-center mt-6 pointer-events-auto">
          <h1
            style={{ textShadow: `0 0 22px ${heroTheme.glow}` }}
            className="font-display text-2xl font-light tracking-[0.38em] text-[#F1F5FB] pl-[0.38em]"
          >
            {heroTheme.label}
          </h1>
        </div>
      </div>
    );
  }

  // When NOT in top position (e.g. docked in other tabs like 3D Workshop, Galaxy, Settings):
  // Render purely the transparent circular J.A.R.V.I.S. Orb with NO background ("clear of bg")
  if (!isTopPosition) {
    return (
      <div className="relative flex items-center justify-center bg-transparent">
        {audioStreamNodes}
        <JarvisRing
          size={size}
          liveState={liveState}
          isSpeaking={isSpeaking}
          isThinking={isThinking}
          persona={persona}
          getOutputLevel={getOutputLevel}
          getInputLevel={getInputLevel}
          onClick={onRingClick}
          title={title}
        />
      </div>
    );
  }

  // When in Top Position with NO active media -> Standard Pure Hologram J.A.R.V.I.S. Orb
  if (!hasActiveMedia || !track) {
    return (
      <div className="relative flex items-center justify-center bg-transparent">
        {audioStreamNodes}
        <JarvisRing
          size="sm"
          liveState={liveState}
          isSpeaking={isSpeaking}
          isThinking={isThinking}
          persona={persona}
          getOutputLevel={getOutputLevel}
          getInputLevel={getInputLevel}
          onClick={onRingClick}
          title={title}
        />
      </div>
    );
  }

  // Active Playlist Tracks or All Playlist Tracks
  const activePlaylist = playlists.find((p) => p.id === media.activePlaylistId) || playlists[0];
  const allTracks = activePlaylist ? activePlaylist.tracks : [];

  // When in Top Position WITH active music:
  // (1) When NOT open/hovered: Collapsed cleanly into the J.A.R.V.I.S. Orb with audio badge
  // (2) When hovered: Sweeps open with the exact Top-to-Bottom Scan-Beam Materialization Animation
  return (
    <div className="relative flex items-center justify-center bg-transparent select-none transition-all duration-300">
      {audioStreamNodes}

      {/* Inline styles for the materialization scan-beam & perimeter overlay */}
      <style>{`
        .jarvis-scan-beam {
          position: absolute;
          left: 50%;
          top: 0;
          width: 0%;
          height: 2px;
          transform: translate(-50%, 0px);
          background: linear-gradient(90deg, var(--hud-accent-soft) 0%, var(--hud-accent) 18%, #ffffff 50%, var(--hud-accent) 82%, var(--hud-accent-soft) 100%);
          opacity: 0;
          will-change: transform, width, opacity;
          border-radius: 999px;
        }
        .jarvis-scan-beam::before {
          content: '';
          position: absolute;
          left: 0;
          right: 0;
          bottom: 1px;
          height: 36px;
          pointer-events: none;
          background: linear-gradient(180deg, rgba(56, 217, 245, 0) 0%, rgba(56, 217, 245, 0.05) 54%, rgba(124, 238, 255, 0.24) 100%);
        }
      `}</style>

      {/* Case 1: Resting Collapsed State (Pure J.A.R.V.I.S. Orb with smooth fade & scale) */}
      <div
        onMouseEnter={handleOrbMouseEnter}
        className={`relative flex items-center justify-center cursor-pointer transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isOpen
            ? 'opacity-0 scale-75 pointer-events-none h-0 overflow-hidden'
            : 'opacity-100 scale-100 hover:scale-105'
        }`}
        title="Hover to materialize Audio Matrix"
      >
          <JarvisRing
            size="sm"
            liveState={liveState}
            isSpeaking={isSpeaking}
            isThinking={isThinking}
            persona={persona}
            getOutputLevel={getOutputLevel}
            getInputLevel={getInputLevel}
            onClick={onRingClick}
            title={title}
          />

          {/* Spring-damped 3-bar cyan audio visualizer pill beneath the orb when streaming */}
          <JarvisMusicVisualizerPill
            isPlaying={media.isPlaying}
            variant="pill"
            className="absolute -bottom-1.5"
          />
        </div>

      {/* Case 2: Materialized Holographic Audio Matrix with Synchronized Scan Beam & Perimeter Tracing */}
      <div
        onMouseEnter={handleCardMouseEnter}
        onMouseLeave={handleCardMouseLeave}
        className={`relative w-[92vw] transition-[max-width] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          isOpen ? 'block' : 'hidden'
        } ${isExpanded ? 'max-w-[560px]' : 'max-w-[460px]'}`}
      >
        {/* Shadow clip wrapper: strictly clipped at the descending beam line so zero shadow leaks below */}
        <div
          ref={shadowClipRef}
          className="relative rounded-2xl"
          style={{ willChange: 'clip-path' }}
        >
          {/* Single Unified Translucent Obsidian Glass Card */}
          <section
            ref={cardRef}
            className="relative overflow-hidden rounded-2xl bg-[#070E18]/90 backdrop-blur-[22px] shadow-[0_24px_64px_rgba(0,0,0,0.85),0_0_32px_var(--hud-accent-soft),inset_0_1px_0_rgba(255,255,255,0.08)]"
            style={{ willChange: 'clip-path' }}
            aria-label="Jarvis Audio Matrix"
          >
            {/* Minimal Header Row */}
            <header className="flex items-center justify-between gap-2.5 px-3.5 py-2">
              <div className="flex items-center gap-2 min-w-0">
                {/* 3-Bar Smooth Spring-Damped Equalizer */}
                <JarvisMusicVisualizerPill isPlaying={media.isPlaying} variant="inline" />
                <span className="font-mono text-[10.5px] font-medium tracking-[0.12em] uppercase text-[var(--hud-accent)] whitespace-nowrap truncate">
                  Audio Matrix · {media.isPlaying ? 'Active' : 'Paused'}
                </span>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {/* Full Playlist Vault Modal Trigger */}
                <button
                  type="button"
                  onClick={() => onOpenPlaylistVault?.(activePlaylist?.id)}
                  className="h-6 px-2 rounded-md border border-[var(--hud-accent)]/35 bg-[var(--hud-accent)]/15 text-[var(--hud-accent)] hover:text-white hover:bg-[var(--hud-accent)]/30 font-sans text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer transition-all shadow-[0_0_8px_var(--hud-accent-soft)]"
                  title="Open Full Playlist Vault"
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="3" y1="6" x2="15" y2="6" />
                    <line x1="3" y1="12" x2="15" y2="12" />
                    <line x1="3" y1="18" x2="11" y2="18" />
                    <path d="M18 18V9l4-1" />
                    <circle cx="16.5" cy="18" r="1.5" />
                  </svg>
                  <span>Vault</span>
                </button>

                {/* Playlists Drawer Toggle */}
                <button
                  type="button"
                  onClick={() => setPlaylistOpen(!playlistOpen)}
                  className={`h-6 px-2 rounded-md border font-sans text-[11px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                    playlistOpen
                      ? 'text-[#F1F6FC] bg-[var(--hud-accent)]/16 border-[var(--hud-accent)]/35'
                      : 'text-[#89A0B8] border-transparent hover:text-[#F1F6FC] hover:bg-white/[0.06] hover:border-white/[0.1]'
                  }`}
                  title="Toggle Playlists"
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="3" y1="6" x2="15" y2="6" />
                    <line x1="3" y1="12" x2="15" y2="12" />
                    <line x1="3" y1="18" x2="11" y2="18" />
                    <path d="M18 18V9l4-1" />
                    <circle cx="16.5" cy="18" r="1.5" />
                  </svg>
                  <span>Playlists</span>
                </button>

                {/* Quick-Add Track Button */}
                <button
                  type="button"
                  onClick={() => {
                    if (!playlistOpen) {
                      setPlaylistOpen(true);
                      setAddFormOpen(true);
                    } else {
                      setAddFormOpen(!addFormOpen);
                    }
                  }}
                  className={`h-6 w-6 rounded-md border inline-flex items-center justify-center cursor-pointer transition-all ${
                    addFormOpen
                      ? 'text-[#F1F6FC] bg-[var(--hud-accent)]/16 border-[var(--hud-accent)]/35'
                      : 'text-[#89A0B8] border-transparent hover:text-[#F1F6FC] hover:bg-white/[0.06] hover:border-white/[0.1]'
                  }`}
                  title="Add Track to Queue"
                  aria-label="Add track to queue"
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                    <line x1="12" y1="5" x2="12" y2="19" />
                    <line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                </button>

                {/* Expand / Compact Width Toggle */}
                <button
                  type="button"
                  onClick={() => setIsExpanded(!isExpanded)}
                  className={`h-6 w-6 rounded-md border inline-flex items-center justify-center cursor-pointer transition-all ${
                    isExpanded
                      ? 'text-[#F1F6FC] bg-[var(--hud-accent)]/16 border-[var(--hud-accent)]/35'
                      : 'text-[#89A0B8] border-transparent hover:text-[#F1F6FC] hover:bg-white/[0.06] hover:border-white/[0.1]'
                  }`}
                  title="Toggle Expand"
                  aria-label="Toggle expand width"
                >
                  {isExpanded ? (
                    <svg width="11.5" height="11.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <polyline points="4 14 10 14 10 20" />
                      <polyline points="20 10 14 10 14 4" />
                      <line x1="14" y1="10" x2="21" y2="3" />
                      <line x1="3" y1="21" x2="10" y2="14" />
                    </svg>
                  ) : (
                    <svg width="11.5" height="11.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <polyline points="15 3 21 3 21 9" />
                      <polyline points="9 21 3 21 3 15" />
                      <line x1="21" y1="3" x2="14" y2="10" />
                      <line x1="3" y1="21" x2="10" y2="14" />
                    </svg>
                  )}
                </button>

                {/* Close Button: Reversely collapses back into orb */}
                <button
                  type="button"
                  onClick={() => {
                    runMaterialization('out');
                  }}
                  className="h-6 w-6 rounded-md border border-transparent text-[#89A0B8] hover:text-[#F1F6FC] hover:bg-white/[0.06] hover:border-white/[0.1] inline-flex items-center justify-center cursor-pointer transition-all"
                  title="Collapse into Orb"
                  aria-label="Collapse into orb"
                >
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>
            </header>

            {/* Sweeping Header Hairline Divider */}
            <div className="h-[1px] w-full bg-white/[0.07]" />

            {/* Main Player Body */}
            <div className="p-3 sm:px-3.5 sm:py-2.5 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-3">
                {/* Album Art (WITH REAL SONG COVER) + Track Title & Artist */}
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  {/* Real Song Cover Artwork (No mockups) */}
                  <div className="w-[44px] h-[44px] rounded-[8px] overflow-hidden shrink-0 border border-[var(--hud-accent)]/35 bg-[#040c14] shadow-[0_4px_16px_rgba(0,0,0,0.55),0_0_12px_var(--hud-accent-soft)] flex items-center justify-center">
                    {track.albumArt ? (
                      <img
                        src={track.albumArt}
                        alt={track.title}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#0c202b] to-[#04090f] text-[var(--hud-accent)]">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                          <circle cx="12" cy="12" r="10" />
                          <circle cx="12" cy="12" r="3" />
                        </svg>
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex flex-col">
                    <h1 className="m-0 text-[13.5px] font-semibold text-[#f0f6fc] tracking-tight leading-tight truncate">
                      {track.title}
                    </h1>
                    <p className="m-0 text-[11.5px] font-normal text-[#7aa2b8] leading-tight truncate mt-0.5">
                      {track.artist}
                    </p>
                  </div>
                </div>

                {/* Transport Controls + Separator + Mini 3D Orb */}
                <div className="flex items-center gap-2 shrink-0">
                  <div className="flex items-center gap-1">
                    {/* Shuffle Toggle */}
                    <button
                      type="button"
                      onClick={() => mediaControl.toggleShuffle()}
                      className={`w-6 h-6 rounded-full border inline-flex items-center justify-center cursor-pointer transition-all ${
                        media.shuffle
                          ? 'text-[var(--hud-accent)] bg-[var(--hud-accent)]/15 border-[var(--hud-accent)]/35'
                          : 'border-transparent text-[#648296] hover:text-white hover:bg-[var(--hud-accent)]/10'
                      }`}
                      title={media.shuffle ? 'Shuffle On' : 'Shuffle Off'}
                      aria-label="Toggle shuffle"
                      aria-pressed={media.shuffle}
                    >
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="16 3 21 3 21 8" />
                        <line x1="4" y1="20" x2="21" y2="3" />
                        <polyline points="21 16 21 21 16 21" />
                        <line x1="15" y1="15" x2="21" y2="21" />
                        <line x1="4" y1="4" x2="9" y2="9" />
                      </svg>
                    </button>

                    <button
                      type="button"
                      onClick={() => void mediaControl.prevTrack()}
                      className="w-7 h-7 rounded-full border border-transparent text-[#a8c7d8] hover:text-white hover:bg-[var(--hud-accent)]/10 hover:border-[var(--hud-accent)]/25 inline-flex items-center justify-center cursor-pointer transition-all active:scale-95"
                      title="Previous Track"
                      aria-label="Previous track"
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <line x1="6" y1="5" x2="6" y2="19" />
                        <polygon points="18 5 9 12 18 19 18 5" />
                      </svg>
                    </button>

                    <button
                      type="button"
                      onClick={() => mediaControl.togglePlay()}
                      className="w-9 h-9 rounded-full border border-white/40 bg-[var(--hud-accent)] text-[#03121a] inline-flex items-center justify-center cursor-pointer shadow-[0_0_18px_var(--hud-accent-glow),inset_0_1px_0_rgba(255,255,255,0.35)] hover:brightness-110 transition-all active:scale-95"
                      aria-label={media.isPlaying ? 'Pause' : 'Play'}
                      aria-pressed={media.isPlaying}
                    >
                      {media.isPlaying ? (
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                          <rect x="6" y="5" width="4" height="14" rx="1.2" />
                          <rect x="14" y="5" width="4" height="14" rx="1.2" />
                        </svg>
                      ) : (
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                          <polygon points="7.5 4.8 19.5 12 7.5 19.2 7.5 4.8" />
                        </svg>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => void mediaControl.nextTrack()}
                      className="w-7 h-7 rounded-full border border-transparent text-[#a8c7d8] hover:text-white hover:bg-[var(--hud-accent)]/10 hover:border-[var(--hud-accent)]/25 inline-flex items-center justify-center cursor-pointer transition-all active:scale-95"
                      title="Next Track"
                      aria-label="Next track"
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <polygon points="6 5 15 12 6 19 6 5" />
                        <line x1="18" y1="5" x2="18" y2="19" />
                      </svg>
                    </button>

                    {/* Repeat Mode Toggle */}
                    <button
                      type="button"
                      onClick={() => mediaControl.cycleRepeatMode()}
                      className={`relative w-6 h-6 rounded-full border inline-flex items-center justify-center cursor-pointer transition-all ${
                        media.repeatMode !== 'off'
                          ? 'text-[var(--hud-accent)] bg-[var(--hud-accent)]/15 border-[var(--hud-accent)]/35'
                          : 'border-transparent text-[#648296] hover:text-white hover:bg-[var(--hud-accent)]/10'
                      }`}
                      title={`Repeat: ${media.repeatMode}`}
                      aria-label="Cycle repeat mode"
                    >
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="17 1 21 5 17 9" />
                        <path d="M3 11V9a4 4 0 0 1 4-4h14" />
                        <polyline points="7 23 3 19 7 15" />
                        <path d="M21 13v2a4 4 0 0 1-4 4H3" />
                      </svg>
                      {media.repeatMode === 'one' && (
                        <span className="absolute -top-0.5 -right-0.5 flex h-3 w-3 items-center justify-center rounded-full bg-[var(--hud-accent)] text-[8px] font-bold text-[#03121a]">
                          1
                        </span>
                      )}
                    </button>
                  </div>

                  <div className="w-[1px] h-6 bg-gradient-to-b from-transparent via-[var(--hud-accent)]/30 to-transparent shrink-0" aria-hidden="true" />

                  {/* Live High-DPI Mini 3D J.A.R.V.I.S. Orb */}
                  <div
                    className="w-7 h-7 shrink-0 flex items-center justify-center cursor-pointer"
                    onClick={onRingClick}
                    title="Click to toggle J.A.R.V.I.S. Voice Mic"
                  >
                    <div className="scale-[0.55]">
                      <JarvisRing
                        size="sm"
                        liveState={liveState}
                        isSpeaking={isSpeaking}
                        isThinking={isThinking}
                        persona={persona}
                        getOutputLevel={getOutputLevel}
                        getInputLevel={getInputLevel}
                        title={title}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Interactive Progress Scrubber Row */}
              <div className="flex items-center gap-2.5">
                <span className="font-mono text-[9.5px] text-[#5d7c8f] min-w-[28px] tabular-nums">
                  {formatTime(currentSeconds)}
                </span>

                <div
                  ref={scrubberHitRef}
                  onMouseDown={handleScrubberMouseDown}
                  className={`relative flex-1 h-[14px] flex items-center cursor-pointer touch-none group ${
                    isDraggingScrub ? 'is-dragging' : ''
                  }`}
                  role="slider"
                  tabIndex={0}
                  aria-label="Track progress"
                  aria-valuemin={0}
                  aria-valuemax={totalSeconds}
                  aria-valuenow={Math.floor(currentSeconds)}
                >
                  <div className="relative w-full h-[2px] rounded-full bg-[#7aa2b8]/20 group-hover:h-[3px] transition-all">
                    <div
                      className="absolute left-0 top-0 bottom-0 rounded-full bg-[var(--hud-accent)] shadow-[0_0_8px_var(--hud-accent-glow)]"
                      style={{ width: `${progressPct.toFixed(2)}%` }}
                    />
                    <div
                      className={`absolute top-1/2 w-2 h-2 rounded-full bg-white border-2 border-[var(--hud-accent)] shadow-[0_0_8px_var(--hud-accent-glow)] -translate-x-1/2 -translate-y-1/2 pointer-events-none transition-transform duration-150 ${
                        isDraggingScrub ? 'scale-100 opacity-100' : 'scale-0 opacity-0 group-hover:scale-100 group-hover:opacity-100'
                      }`}
                      style={{ left: `${progressPct.toFixed(2)}%` }}
                    />
                  </div>
                </div>

                <span className="font-mono text-[9.5px] text-[#5d7c8f] min-w-[28px] text-right tabular-nums">
                  {formatTime(totalSeconds)}
                </span>

                {/* Compact Inline Volume Mute & Slider */}
                <div className="flex items-center gap-1.5 pl-1.5 border-l border-[var(--hud-accent)]/20 shrink-0">
                  <button
                    type="button"
                    onClick={() => mediaControl.toggleMute()}
                    className="w-5 h-5 rounded text-[#7aa2b8] hover:text-[var(--hud-accent)] inline-flex items-center justify-center cursor-pointer transition-colors"
                    title={media.isMuted ? 'Unmute audio' : 'Mute audio'}
                    aria-label={media.isMuted ? 'Unmute audio' : 'Mute audio'}
                  >
                    {media.isMuted || media.volumePercent === 0 ? (
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                        <line x1="23" y1="9" x2="17" y2="15" />
                        <line x1="17" y1="9" x2="23" y2="15" />
                      </svg>
                    ) : (
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                        <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                      </svg>
                    )}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={media.isMuted ? 0 : media.volumePercent}
                    onChange={(e) => mediaControl.setVolume(Number(e.target.value))}
                    aria-label="Media volume"
                    className="w-12 h-1 accent-[var(--hud-accent)] cursor-pointer opacity-80 hover:opacity-100"
                  />
                </div>
              </div>
            </div>

            {/* Expandable Playlists Drawer */}
            {playlistOpen && (
              <div className="overflow-hidden animate-in fade-in slide-in-from-top-1 duration-200">
                <div className="h-[1px] w-full bg-gradient-to-r from-[var(--hud-accent)]/25 via-[var(--hud-accent)]/10 to-transparent" />
                <div className="bg-[#03080e]/80 p-2.5 sm:px-3 flex flex-col gap-2">
                  {/* Playlist Tabs Selector + Action Controls */}
                  <div className="flex items-center justify-between gap-1.5 overflow-x-auto pb-1">
                    <div className="flex items-center gap-1 min-w-0">
                      {playlists.map((pl) => {
                        const isCurrent = (activePlaylist && activePlaylist.id === pl.id) || (!activePlaylist && pl.id === playlists[0]?.id);
                        return (
                          <button
                            key={pl.id}
                            type="button"
                            onClick={() => {
                              void mediaControl.playPlaylist(pl.id);
                            }}
                            className={`px-2 py-0.5 rounded text-[11px] font-sans font-medium whitespace-nowrap border transition-all cursor-pointer ${
                              isCurrent
                                ? 'bg-[var(--hud-accent)]/18 border-[var(--hud-accent)]/40 text-white'
                                : 'bg-transparent border-transparent text-[#7aa2b8] hover:text-[#dcebf3] hover:bg-white/[0.04]'
                            }`}
                          >
                            {pl.name}
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() => setCreatingPlaylist(!creatingPlaylist)}
                      className="px-2 py-0.5 rounded text-[11px] font-sans font-medium text-[var(--hud-accent)] border border-[var(--hud-accent)]/30 hover:bg-[var(--hud-accent)]/15 transition-all shrink-0 cursor-pointer"
                      title="Create new playlist"
                    >
                      + New
                    </button>
                  </div>

                  {/* Inline Create Playlist Form */}
                  {creatingPlaylist && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!newPlaylistName.trim()) return;
                        mediaControl.createPlaylist(newPlaylistName.trim());
                        setNewPlaylistName('');
                        setCreatingPlaylist(false);
                      }}
                      className="flex items-center gap-1.5 p-1.5 rounded-lg bg-[#06101a] border border-[#38d9f5]/25"
                    >
                      <input
                        type="text"
                        value={newPlaylistName}
                        onChange={(e) => setNewPlaylistName(e.target.value)}
                        placeholder="Playlist name..."
                        autoFocus
                        className="h-6 flex-1 px-2 rounded bg-black/40 border border-[#38d9f5]/20 text-[#f0f6fc] text-[11px] outline-none"
                      />
                      <button
                        type="submit"
                        className="h-6 px-2.5 rounded bg-[#38d9f5]/25 hover:bg-[#38d9f5]/40 text-[#dffcff] text-[10.5px] font-medium transition-all"
                      >
                        Create
                      </button>
                      <button
                        type="button"
                        onClick={() => setCreatingPlaylist(false)}
                        className="h-6 px-1.5 text-[10.5px] text-[#7aa2b8] hover:text-white"
                      >
                        Cancel
                      </button>
                    </form>
                  )}

                  {/* Active Playlist Header & Edit Controls */}
                  {activePlaylist && (
                    <div className="flex items-center justify-between gap-2 px-1 text-[11px] text-[#7aa2b8]">
                      {editingPlaylistId === activePlaylist.id ? (
                        <div className="flex items-center gap-1.5 flex-1">
                          <input
                            type="text"
                            value={editPlaylistName}
                            onChange={(e) => setEditPlaylistName(e.target.value)}
                            className="h-6 flex-1 px-2 rounded bg-black/40 border border-[#38d9f5]/30 text-white text-[11px] outline-none"
                            autoFocus
                          />
                          <button
                            type="button"
                            onClick={() => {
                              if (editPlaylistName.trim()) {
                                mediaControl.renamePlaylist(activePlaylist.id, editPlaylistName.trim());
                              }
                              setEditingPlaylistId(null);
                            }}
                            className="h-6 px-2 rounded bg-[#38d9f5]/25 text-[#dffcff] text-[10.5px] font-medium"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingPlaylistId(null)}
                            className="h-6 px-1.5 text-[10.5px] text-[#7aa2b8]"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between w-full">
                          <span className="font-medium text-[#dcebf3] truncate">
                            {activePlaylist.name} ({activePlaylist.tracks.length} tracks)
                          </span>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPlaylistId(activePlaylist.id);
                                setEditPlaylistName(activePlaylist.name);
                              }}
                              className="text-[10px] text-[#7aa2b8] hover:text-[#7ceeff] transition-colors cursor-pointer"
                              title="Rename playlist"
                            >
                              Rename
                            </button>
                            {activePlaylist.tracks.length > 0 && (
                              <button
                                type="button"
                                onClick={() => mediaControl.clearPlaylist(activePlaylist.id)}
                                className="text-[10px] text-[#7aa2b8] hover:text-[#ff8585] transition-colors cursor-pointer"
                                title="Clear all tracks"
                              >
                                Clear
                              </button>
                            )}
                            {playlists.length > 1 && (
                              <button
                                type="button"
                                onClick={() => mediaControl.deletePlaylist(activePlaylist.id)}
                                className="text-[10px] text-[#7aa2b8] hover:text-[#ff6b6b] transition-colors cursor-pointer"
                                title="Delete playlist"
                              >
                                Delete
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Inline Quick-Add Track Form */}
                  {addFormOpen && (
                    <form onSubmit={handleQuickAddSubmit} className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-1.5 p-1.5 rounded-lg bg-[#06101a] border border-[#38d9f5]/20">
                      <input
                        type="text"
                        value={newTitle}
                        onChange={(e) => setNewTitle(e.target.value)}
                        placeholder="Track title..."
                        autoFocus
                        className="h-7 px-2.5 rounded bg-black/40 border border-[#38d9f5]/20 text-[#f0f6fc] text-[11px] font-sans outline-none focus:border-[#38d9f5]/50"
                        aria-label="New track title"
                      />
                      <input
                        type="text"
                        value={newArtist}
                        onChange={(e) => setNewArtist(e.target.value)}
                        placeholder="Artist name..."
                        className="h-7 px-2.5 rounded bg-black/40 border border-[#38d9f5]/20 text-[#f0f6fc] text-[11px] font-sans outline-none focus:border-[#38d9f5]/50"
                        aria-label="New track artist"
                      />
                      <button
                        type="submit"
                        className="h-7 px-3 rounded border border-[#a5f3fc]/40 bg-[#38d9f5]/20 text-[#e6fdff] text-[11px] font-medium cursor-pointer hover:bg-[#38d9f5]/30 transition-colors"
                      >
                        Add
                      </button>
                    </form>
                  )}

                  {/* Queue Track Items */}
                  <div className="flex flex-col gap-0.5 max-h-48 overflow-y-auto pr-1">
                    {allTracks.length === 0 ? (
                      <div className="text-center py-4 text-[11px] text-[#5d7c8f]">
                        No tracks in this playlist yet. Add one above or ask J.A.R.V.I.S.!
                      </div>
                    ) : (
                      allTracks.map((t, idx) => {
                        const isActive = track.id === t.id || track.title.toLowerCase() === t.title.toLowerCase();
                        return (
                          <div
                            key={t.id || idx}
                            className={`w-full group rounded-md px-2 py-1 flex items-center justify-between gap-2.5 border transition-colors ${
                              isActive
                                ? 'bg-[var(--hud-accent)]/15 border-[var(--hud-accent)]/30 text-white'
                                : 'bg-transparent border-transparent text-[#dcebf3] hover:bg-white/[0.04]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => void mediaControl.playTrack(t)}
                              className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                              role="option"
                              aria-selected={isActive}
                            >
                              <span className={`font-mono text-[10px] w-3 text-right shrink-0 tabular-nums ${
                                isActive ? 'text-[var(--hud-accent)]' : 'text-[#5d7c8f]'
                              }`}>
                                {idx + 1}
                              </span>
                              <div className="min-w-0 flex flex-col">
                                <span className={`text-[12px] font-medium truncate ${
                                  isActive ? 'text-white' : 'text-[#dcebf3]'
                                }`}>
                                  {t.title}
                                </span>
                                <span className="text-[10.5px] text-[#7aa2b8] truncate">
                                  {t.artist}
                                </span>
                              </div>
                            </button>

                            <div className="flex items-center gap-2 shrink-0">
                              <span className={`font-mono text-[10px] tabular-nums ${
                                isActive ? 'text-[var(--hud-accent)]' : 'text-[#5d7c8f]'
                              }`}>
                                {formatTime(t.durationMs / 1000)}
                              </span>
                              {activePlaylist && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    mediaControl.removeFromPlaylist(activePlaylist.id, t.id || t.title);
                                  }}
                                  className="opacity-0 group-hover:opacity-100 text-[#5d7c8f] hover:text-[#ff8585] p-0.5 transition-opacity cursor-pointer"
                                  title="Remove track"
                                >
                                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                                    <line x1="18" y1="6" x2="6" y2="18" />
                                    <line x1="6" y1="6" x2="18" y2="18" />
                                  </svg>
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Resting Static 1px Accent-Tinted Border */}
        <div
          ref={staticBorderRef}
          className="pointer-events-none absolute inset-0 z-10 rounded-2xl border border-[var(--hud-accent)]/25 opacity-0 transition-opacity duration-200"
          aria-hidden="true"
        />

        {/* Synchronized 6-Segment SVG Perimeter Border Overlay */}
        <svg
          ref={perimeterSvgRef}
          className="pointer-events-none absolute inset-0 z-20 h-full w-full overflow-visible text-[var(--hud-accent)]"
          aria-hidden="true"
        >
          <path ref={pTopLRef} fill="none" stroke="currentColor" strokeOpacity="0.85" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
          <path ref={pTopRRef} fill="none" stroke="currentColor" strokeOpacity="0.85" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
          <path ref={pSideLRef} fill="none" stroke="currentColor" strokeOpacity="0.85" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
          <path ref={pSideRRef} fill="none" stroke="currentColor" strokeOpacity="0.85" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
          <path ref={pBotLRef} fill="none" stroke="currentColor" strokeOpacity="0.85" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
          <path ref={pBotRRef} fill="none" stroke="currentColor" strokeOpacity="0.85" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>

        {/* Descending Luminous 2px Cyan Scan Beam with Upward Glow */}
        <div className="pointer-events-none absolute inset-0 z-30 overflow-visible" aria-hidden="true">
          <div ref={scanBeamRef} className="jarvis-scan-beam" />
        </div>
      </div>
    </div>
  );
}
