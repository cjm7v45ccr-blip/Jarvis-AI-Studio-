import { useState, useEffect, useRef } from 'react';
import { X, Sparkles, Terminal } from 'lucide-react';
import type { SmartUIWidget } from '../../types/jarvis';
import { SmartUIRenderer } from './SmartUIRenderer';

export interface HolographicProjectorCardProps {
  widget: SmartUIWidget;
  onClose: () => void;
  onAction?: (action: string, payload: any) => void;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

export function HolographicProjectorCard({
  widget,
  onClose,
  onAction,
}: HolographicProjectorCardProps) {
  const holoShellRef = useRef<HTMLDivElement>(null);
  const holoShadowClipRef = useRef<HTMLDivElement>(null);
  const holoCardRef = useRef<HTMLDivElement>(null);
  const drawBeamRef = useRef<HTMLDivElement>(null);
  const borderLeftRef = useRef<SVGPathElement>(null);
  const borderRightRef = useRef<SVGPathElement>(null);
  const borderSvgRef = useRef<SVGSVGElement>(null);

  const [isClosing, setIsClosing] = useState(false);
  const rafIdRef = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Run the 3-phase top-to-bottom materialization engine
  useEffect(() => {
    const holoCard = holoCardRef.current;
    const holoShadowClip = holoShadowClipRef.current;
    const drawBeam = drawBeamRef.current;
    const borderLeft = borderLeftRef.current;
    const borderRight = borderRightRef.current;
    const borderSvg = borderSvgRef.current;

    if (!holoCard || !holoShadowClip || !drawBeam || !borderLeft || !borderRight || !borderSvg) {
      return;
    }

    if (rafIdRef.current) {
      cancelAnimationFrame(rafIdRef.current);
    }

    // Measure geometry
    const rect = holoCard.getBoundingClientRect();
    const w = Math.max(200, rect.width || 680);
    const h = Math.max(160, rect.height || 420);
    const r = 16;
    const p = 0.7;
    const midX = w / 2;

    borderSvg.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const leftD = [
      `M ${midX} ${p}`,
      `L ${r + p} ${p}`,
      `A ${r} ${r} 0 0 0 ${p} ${r + p}`,
      `L ${p} ${h - r - p}`,
      `A ${r} ${r} 0 0 0 ${r + p} ${h - p}`,
      `L ${midX} ${h - p}`,
    ].join(' ');

    const rightD = [
      `M ${midX} ${p}`,
      `L ${w - r - p} ${p}`,
      `A ${r} ${r} 0 0 1 ${w - p} ${r + p}`,
      `L ${w - p} ${h - r - p}`,
      `A ${r} ${r} 0 0 1 ${w - r - p} ${h - p}`,
      `L ${midX} ${h - p}`,
    ].join(' ');

    borderLeft.setAttribute('d', leftD);
    borderRight.setAttribute('d', rightD);

    const totalLen = borderLeft.getTotalLength() || (w + h) * 1.8;
    const topStraight = Math.max(0, midX - r - p);
    const geom = {
      totalLen,
      topHalfLen: topStraight,
      bottomHalfLen: topStraight,
    };

    borderLeft.style.strokeDasharray = `${totalLen}`;
    borderRight.style.strokeDasharray = `${totalLen}`;

    const setBorderDrawn = (drawnLen: number, opacity: number) => {
      const offset = Math.max(0, geom.totalLen - drawnLen);
      borderLeft.style.strokeDashoffset = `${offset}`;
      borderRight.style.strokeDashoffset = `${offset}`;
      borderLeft.style.opacity = `${opacity}`;
      borderRight.style.opacity = `${opacity}`;
    };

    // Initial state before frame 0
    holoCard.style.clipPath = 'inset(0 0 100% 0)';
    holoShadowClip.style.clipPath = 'inset(-48px -48px 100% -48px)';
    drawBeam.style.opacity = '0';
    drawBeam.style.transform = 'translateY(-44px) scaleX(0)';
    setBorderDrawn(0, 1);

    const duration = isClosing ? 360 : 880;
    const startTime = performance.now();

    const P1_END = 0.12;
    const P2_END = 0.92;

    const step = (now: number) => {
      const rawT = Math.min(1, Math.max(0, (now - startTime) / duration));
      const timeline = isClosing ? 1 - easeInOutCubic(rawT) : easeInOutCubic(rawT);

      if (timeline <= P1_END) {
        // Phase 1 (0% -> 12%): Beam expands symmetrically from top-center
        const p1 = easeOutCubic(timeline / P1_END);
        holoCard.style.clipPath = 'inset(0 0 100% 0)';
        holoShadowClip.style.clipPath = 'inset(-48px -48px 100% -48px)';
        drawBeam.style.opacity = `${Math.min(1, p1 * 1.4)}`;
        drawBeam.style.transform = `translateY(-42px) scaleX(${p1})`;
        setBorderDrawn(geom.topHalfLen * p1, Math.min(1, p1 * 1.5));
      } else if (timeline <= P2_END) {
        // Phase 2 (12% -> 92%): Beam descends 1:1 with card unmasking and SVG side trace
        const scanP = (timeline - P1_END) / (P2_END - P1_END);
        const bottomClipPct = (1 - scanP) * 100;

        holoCard.style.clipPath = `inset(0 0 ${bottomClipPct}% 0)`;
        holoShadowClip.style.clipPath = `inset(-48px -48px ${bottomClipPct}% -48px)`;

        const beamY = scanP * h - 44;
        drawBeam.style.opacity = '1';
        drawBeam.style.transform = `translateY(${beamY.toFixed(2)}px) scaleX(1)`;

        const sideSpanLen = geom.totalLen - geom.topHalfLen - geom.bottomHalfLen;
        const drawnLen = geom.topHalfLen + sideSpanLen * scanP;
        setBorderDrawn(drawnLen, 0.95);
      } else {
        // Phase 3 (92% -> 100%): Bottom border zips closed, beam fades out smoothly
        const p3 = (timeline - P2_END) / (1 - P2_END);
        const easedP3 = easeOutCubic(p3);

        holoCard.style.clipPath = 'inset(0 0 0% 0)';
        holoShadowClip.style.clipPath = 'inset(-48px -48px -48px -48px)';

        const beamY = h - 44;
        drawBeam.style.transform = `translateY(${beamY.toFixed(2)}px) scaleX(1)`;
        drawBeam.style.opacity = `${Math.max(0, 1 - easedP3)}`;

        const drawnLen = geom.totalLen - geom.bottomHalfLen * (1 - easedP3);
        setBorderDrawn(drawnLen, Math.max(0, (1 - easedP3) * 0.95));
      }

      if (rawT < 1) {
        rafIdRef.current = requestAnimationFrame(step);
      } else {
        rafIdRef.current = null;
        if (!isClosing) {
          holoCard.style.clipPath = 'none';
          holoShadowClip.style.clipPath = 'none';
          drawBeam.style.opacity = '0';
          setBorderDrawn(geom.totalLen, 0);
        } else {
          onCloseRef.current();
        }
      }
    };

    rafIdRef.current = requestAnimationFrame(step);

    return () => {
      if (rafIdRef.current) {
        cancelAnimationFrame(rafIdRef.current);
      }
      if (!isClosing) {
        holoCard.style.clipPath = 'none';
        holoShadowClip.style.clipPath = 'none';
      }
    };
  }, [widget.id, isClosing]);

  const handleDismiss = () => {
    setIsClosing(true);
  };

  return (
    <div
      ref={holoShellRef}
      className="relative flex flex-col items-center my-3 w-full max-w-xl lg:max-w-3xl"
    >
      {/* Holographic Projection Ray Lines Emanating Downward From The Orb at the Top */}
      <div className="pointer-events-none absolute -top-8 inset-x-0 z-20 flex justify-center h-8 overflow-visible">
        <svg
          viewBox="0 0 480 32"
          className="w-full max-w-[480px] h-8 overflow-visible jarvis-holo-beam"
          fill="none"
        >
          <defs>
            <linearGradient id="holoRayGradTop" x1="50%" y1="0%" x2="50%" y2="100%">
              <stop offset="0%" stopColor="#38d4e0" stopOpacity="0.95" />
              <stop offset="60%" stopColor="#06b6d4" stopOpacity="0.5" />
              <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.15" />
            </linearGradient>
            <linearGradient id="holoBeamCenterGrad" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#eefcff" stopOpacity="1" />
              <stop offset="30%" stopColor="#46e8f6" stopOpacity="0.95" />
              <stop offset="100%" stopColor="#38d4e0" stopOpacity="0.75" />
            </linearGradient>
            <filter id="holoApexGlow" x="-50%" y="-50%" width="200%" height="200%">
              <feDropShadow dx="0" dy="0" stdDeviation="2.5" floodColor="#46e8f6" floodOpacity="0.9" />
            </filter>
          </defs>
          {/* Left ray spreading down to top-left */}
          <line
            x1="240"
            y1="0"
            x2="40"
            y2="32"
            stroke="url(#holoRayGradTop)"
            strokeWidth="1.5"
            strokeDasharray="4 2"
          />
          {/* Center focal beam - locked directly 1:1 to Orb center */}
          <line
            x1="240"
            y1="0"
            x2="240"
            y2="32"
            stroke="url(#holoBeamCenterGrad)"
            strokeWidth="2"
            filter="url(#holoApexGlow)"
          />
          {/* Right ray spreading down to top-right */}
          <line
            x1="240"
            y1="0"
            x2="440"
            y2="32"
            stroke="url(#holoRayGradTop)"
            strokeWidth="1.5"
            strokeDasharray="4 2"
          />
          {/* Top focal emitter node connecting 1:1 to Orb base */}
          <circle cx="240" cy="0" r="3" fill="#eefcff" filter="url(#holoApexGlow)" />
          <circle cx="240" cy="0" r="6" stroke="#46e8f6" strokeWidth="1" opacity="0.6" />
        </svg>
      </div>

      {/* Outer shadow clip wrapper (clips strictly at beam Y so ZERO glow leaks below) */}
      <div
        ref={holoShadowClipRef}
        className="relative w-full rounded-2xl will-change-[clip-path]"
        style={{
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.76), 0 0 36px rgba(56, 212, 224, 0.12)',
        }}
      >
        {/* SVG Perimeter Border Trace (Traces in 1:1 lockstep with the beam) */}
        <svg
          ref={borderSvgRef}
          className="pointer-events-none absolute inset-0 h-full w-full z-30 overflow-visible"
          preserveAspectRatio="none"
        >
          <defs>
            <filter id="cyanGlow" x="-20%" y="-20%" width="140%" height="140%">
              <feDropShadow dx="0" dy="0" stdDeviation="3" floodColor="#46e8f6" floodOpacity="0.7" />
            </filter>
          </defs>
          <path
            ref={borderLeftRef}
            fill="none"
            stroke="rgba(70, 232, 246, 0.9)"
            strokeWidth="1.5"
            strokeLinecap="round"
            filter="url(#cyanGlow)"
          />
          <path
            ref={borderRightRef}
            fill="none"
            stroke="rgba(70, 232, 246, 0.9)"
            strokeWidth="1.5"
            strokeLinecap="round"
            filter="url(#cyanGlow)"
          />
        </svg>

        {/* Laser Drawing Sweep Beam Container */}
        <div className="pointer-events-none absolute inset-0 z-40 overflow-hidden rounded-2xl">
          <div
            ref={drawBeamRef}
            className="absolute inset-x-0 top-0 h-[44px] pointer-events-none will-change-transform"
            style={{ transformOrigin: 'center bottom' }}
          >
            {/* Upward-only soft cyan bloom gradient */}
            <div
              className="absolute inset-x-0 top-0 bottom-[2px]"
              style={{
                background:
                  'linear-gradient(180deg, rgba(56, 212, 224, 0) 0%, rgba(56, 212, 224, 0.06) 48%, rgba(56, 212, 224, 0.22) 86%, rgba(128, 244, 255, 0.45) 100%)',
              }}
            />
            {/* Crisp 2px luminous cyan horizontal core line */}
            <div
              className="absolute inset-x-0 bottom-0 h-[2px]"
              style={{
                background:
                  'linear-gradient(90deg, rgba(56, 212, 224, 0.15) 0%, rgba(120, 244, 255, 0.95) 18%, #d8feff 50%, rgba(120, 244, 255, 0.95) 82%, rgba(56, 212, 224, 0.15) 100%)',
                boxShadow: '0 -2px 10px rgba(70, 232, 246, 0.85)',
              }}
            />
          </div>
        </div>

        {/* Unified Translucent Obsidian Glass Card */}
        <div
          ref={holoCardRef}
          className="relative w-full overflow-hidden rounded-2xl border border-[#38d4e0]/25 bg-[#030914]/90 p-4 sm:p-5 backdrop-blur-xl will-change-[clip-path]"
        >
          {/* Subtle Holographic Grid Pattern Overlay */}
          <div
            className="pointer-events-none absolute inset-0 opacity-[0.06]"
            style={{
              backgroundImage: 'radial-gradient(rgba(56, 212, 224, 0.8) 1px, transparent 1px)',
              backgroundSize: '18px 18px',
            }}
          />

          {/* Tactical Corner HUD Reticles */}
          <div className="pointer-events-none absolute left-2 top-2 h-3.5 w-3.5 border-l-2 border-t-2 border-[#46e8f6]" />
          <div className="pointer-events-none absolute right-2 top-2 h-3.5 w-3.5 border-r-2 border-t-2 border-[#46e8f6]" />
          <div className="pointer-events-none absolute bottom-2 left-2 h-3.5 w-3.5 border-b-2 border-l-2 border-[#46e8f6]" />
          <div className="pointer-events-none absolute right-2 bottom-2 h-3.5 w-3.5 border-b-2 border-r-2 border-[#46e8f6]" />

          {/* Holographic Header Bar */}
          <div className="relative z-10 flex items-center justify-between border-b border-[#38d4e0]/20 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#38d4e0]/40 bg-[#38d4e0]/15 text-[#46e8f6] shadow-[0_0_10px_rgba(56,212,224,0.35)]">
                <Terminal className="h-3.5 w-3.5" />
              </div>

              <div>
                <div className="flex items-center gap-2">
                  <span className="flex items-center gap-1 font-mono text-[9px] font-bold tracking-[0.22em] text-[#46e8f6] uppercase">
                    <span className="relative flex h-1.5 w-1.5">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#46e8f6] opacity-75" />
                      <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-[#46e8f6]" />
                    </span>
                    // PROJECTION ACTIVE
                  </span>
                  <span className="inline-flex items-center gap-1 rounded border border-[#38d4e0]/30 bg-[#38d4e0]/15 px-1.5 py-0.2 font-mono text-[8px] font-semibold tracking-wider text-[#dffaff] uppercase">
                    <Sparkles className="h-2 w-2 text-[#46e8f6]" />
                    {widget.type}
                  </span>
                </div>
                <h3 className="font-semibold text-sm tracking-wide text-[#eef9fb]">
                  {widget.title}
                </h3>
              </div>
            </div>

            {/* Close Hologram Button */}
            <button
              type="button"
              onClick={handleDismiss}
              title="Dismiss Holographic Projection"
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-700/80 bg-slate-900/80 text-slate-300 transition-colors hover:border-rose-400 hover:bg-rose-500/20 hover:text-rose-200 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Interactive Holographic Content Body */}
          <div className="relative z-10 mt-3 max-h-[520px] overflow-y-auto pr-1">
            <SmartUIRenderer widget={widget} onAction={onAction} />
          </div>

          {/* Bottom Ambient Status Footer */}
          <div className="relative z-10 mt-3 flex items-center justify-between border-t border-[#38d4e0]/15 pt-2 font-mono text-[9px] text-[#5f8691]">
            <span>EMITTER: MK-VII HOLO MATRIX</span>
            <span>LATENCY: 0.8ms · STABLE</span>
          </div>
        </div>
      </div>
    </div>
  );
}
