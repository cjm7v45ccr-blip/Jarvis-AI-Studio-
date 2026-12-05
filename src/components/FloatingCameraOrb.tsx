import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2, RotateCcw, VideoOff } from 'lucide-react';
import type { ActiveWorkspaceView } from '../types/jarvis';

export interface FloatingCameraOrbProps {
  stream: MediaStream | null;
  visible: boolean;
  activeView: ActiveWorkspaceView;
  hasConversation: boolean;
  drawerOpen: boolean;
  hasActiveOverlay: boolean;
  onStopCamera: () => void;
}

export function FloatingCameraOrb({
  stream,
  visible,
  activeView,
  hasConversation,
  drawerOpen,
  hasActiveOverlay,
  onStopCamera,
}: FloatingCameraOrbProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [customPos, setCustomPos] = useState<{ x: number; y: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 850,
  }));
  const [parallax, setParallax] = useState({ dx: 0, dy: 0 });

  const dragStartRef = useRef<{
    pointerX: number;
    pointerY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);

  const diameter = expanded ? 140 : 104;

  // Bind live MediaStream to video element
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (visible && stream) {
      if (video.srcObject !== stream) {
        video.srcObject = stream;
      }
      void video.play().catch(() => {});
    } else {
      video.srcObject = null;
    }
  }, [stream, visible]);

  // Track viewport resizes so orb stays inside bounds
  useEffect(() => {
    const onResize = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Subtle organic micro-movement with UI cursor
  useEffect(() => {
    if (!visible) return;
    const onMouseMove = (e: MouseEvent) => {
      if (dragStartRef.current) return;
      const nx = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 8;
      const ny = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 8;
      setParallax({ dx: nx, dy: ny });
    };
    window.addEventListener('mousemove', onMouseMove, { passive: true });
    return () => window.removeEventListener('mousemove', onMouseMove);
  }, [visible]);

  if (!visible) return null;

  // Compute UI-reactive anchor position so the circle camera moves cleanly with the UI
  const computeAutoPos = () => {
    const drawerOffset = drawerOpen ? 396 : 0;
    const margin = 24;
    const safeRightX = Math.max(228, viewport.w - drawerOffset - diameter - margin);

    if (activeView === 'home') {
      if (hasActiveOverlay) {
        // Tuck neatly in upper-right clear of overlay close button
        return { x: safeRightX - 44, y: 16 };
      }
      if (hasConversation) {
        // Sit beside upper-right of the open chat canvas
        return { x: safeRightX, y: 20 };
      }
      // Hero view: clean upper-right
      return { x: safeRightX, y: 24 };
    }

    // Non-home views (Workshop, Galaxy, Hardware, Files, Tasks, Settings):
    // Move cleanly above the docked mini JarvisRing at bottom-right
    return {
      x: safeRightX,
      y: Math.max(24, viewport.h - diameter - 96),
    };
  };

  const autoPos = computeAutoPos();
  const rawX = (customPos ? customPos.x : autoPos.x) + (isDragging ? 0 : parallax.dx);
  const rawY = (customPos ? customPos.y : autoPos.y) + (isDragging ? 0 : parallax.dy);

  const clampedX = Math.max(12, Math.min(viewport.w - diameter - 12, rawX));
  const clampedY = Math.max(12, Math.min(viewport.h - diameter - 12, rawY));

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const startX = customPos ? customPos.x : autoPos.x;
    const startY = customPos ? customPos.y : autoPos.y;
    dragStartRef.current = {
      pointerX: e.clientX,
      pointerY: e.clientY,
      originX: startX,
      originY: startY,
      moved: false,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStartRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.pointerX;
    const dy = e.clientY - drag.pointerY;
    if (Math.hypot(dx, dy) > 3) {
      drag.moved = true;
    }
    setCustomPos({
      x: Math.max(12, Math.min(viewport.w - diameter - 12, drag.originX + dx)),
      y: Math.max(12, Math.min(viewport.h - diameter - 12, drag.originY + dy)),
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragStartRef.current = null;
    setIsDragging(false);
  };

  return (
    <div
      data-jarvis-target="camera-orb"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onDoubleClick={() => setCustomPos(null)}
      title={customPos ? 'Drag to move · Double-click to auto-follow UI' : 'Live camera · Drag anywhere'}
      style={{
        width: `${diameter}px`,
        height: `${diameter}px`,
        transform: `translate3d(${clampedX.toFixed(1)}px, ${clampedY.toFixed(1)}px, 0)`,
        transition: isDragging
          ? 'width 260ms ease, height 260ms ease'
          : 'transform 650ms cubic-bezier(0.19, 1, 0.22, 1), width 260ms ease, height 260ms ease',
      }}
      className={`group fixed top-0 left-0 z-40 rounded-full select-none touch-none ${
        isDragging ? 'cursor-grabbing scale-105' : 'cursor-grab'
      }`}
    >
      {/* Subtle rotating holographic HUD arc ring */}
      <svg
        viewBox="0 0 120 120"
        className="pointer-events-none absolute -inset-1.5 h-[calc(100%+12px)] w-[calc(100%+12px)] opacity-70"
      >
        <circle
          cx="60"
          cy="60"
          r="57"
          fill="none"
          stroke="#78ffe2"
          strokeOpacity="0.45"
          strokeWidth="1.2"
          strokeDasharray="24 12 6 12"
          className="origin-center"
          style={{ animation: 'jarvis-spin-slow 18s linear infinite' }}
        />
      </svg>

      {/* Circular Live Camera Feed */}
      <div className="relative h-full w-full overflow-hidden rounded-full border border-[#78ffe2]/45 bg-[#040914] shadow-[0_12px_36px_rgba(0,0,0,0.65),0_0_24px_rgba(120,255,226,0.22)]">
        <video
          ref={videoRef}
          autoPlay
          muted
          playsInline
          className="h-full w-full object-cover scale-x-[-1]"
        />

        {/* Subtle edge vignette */}
        <div className="pointer-events-none absolute inset-0 rounded-full shadow-[inset_0_0_18px_rgba(3,6,11,0.55)]" />

        {/* Minimal live camera dot */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 flex h-2 w-2"
        >
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_6px_#34d399]" />
        </span>

        {/* Hover micro controls */}
        <div className="absolute inset-0 flex items-center justify-center gap-1.5 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity duration-150">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            title={expanded ? 'Compact size' : 'Larger view'}
            className="flex h-7 w-7 items-center justify-center rounded-full border border-white/20 bg-[#05101c]/85 text-[#c9eff8] hover:border-[#78ffe2] hover:text-[#78ffe2] transition-colors cursor-pointer"
          >
            {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>

          {customPos && (
            <button
              type="button"
              onClick={() => setCustomPos(null)}
              title="Re-attach to UI auto-follow"
              className="flex h-7 w-7 items-center justify-center rounded-full border border-white/20 bg-[#05101c]/85 text-[#c9eff8] hover:border-[#78ffe2] hover:text-[#78ffe2] transition-colors cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={onStopCamera}
            title="Turn off camera"
            className="flex h-7 w-7 items-center justify-center rounded-full border border-rose-400/40 bg-[#1a0a10]/85 text-rose-300 hover:border-rose-400 hover:bg-rose-500/30 hover:text-white transition-colors cursor-pointer"
          >
            <VideoOff className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
